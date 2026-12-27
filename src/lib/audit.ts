// Pure helpers for the workspace's audit trail (workspace-api
// audit.v1.AuditService): how an event reads, how the Activity page's filters
// travel in the URL and in a request, and what a refused list means. Kept out
// of the views so they are unit-tested.
//
// What an event carries is decided by workspace-api, and it never carries a
// secret: request fields are their names, a secret field is its name and a
// fingerprint, SQL is its kind and size. Nothing here may add a value to it.

import { Code, ConnectError } from '@connectrpc/connect'

/** The categories ListAuditEvents filters on, in the order the page offers them. */
export const CATEGORIES = ['change', 'credential', 'access', 'system'] as const
export type Category = (typeof CATEGORIES)[number]

/** The outcomes an event can end in (workspace-api AuditOutcome). */
export const OUTCOMES = ['ok', 'denied', 'invalid', 'conflict', 'failed', 'pending', 'unknown'] as const
export type Outcome = (typeof OUTCOMES)[number]

/**
 * The resource kinds the page offers as a filter. The trail has more (a
 * snapshot, the demo project, the failure webhook...); those still list, and
 * still read, under "any kind".
 */
export const RESOURCE_KINDS = [
    'pipeline',
    'transformation',
    'workflow',
    'connection',
    'warehouse',
    'repo_file',
    'access_token',
    'lakekeeper_user',
    'oauth_client',
    'push_mirror',
    // push_webhook.create / .replace: the workspace keeping its push webhook
    // on a repository (workspace-api 0.101.0).
    'push_webhook',
    'alert_webhook',
    'query',
] as const

/** The time windows the page offers; `custom` reads the from/to dates. */
export const RANGES = ['all', '24h', '7d', '30d', 'custom'] as const
export type Range = (typeof RANGES)[number]

/** What the Activity page filters on. Empty strings mean "any". */
export interface ActivityFilter {
    category: '' | Category
    kind: string
    resource: string
    actor: string
    credential: string
    outcome: '' | Outcome
    range: Range
    /** yyyy-mm-dd, local time; only with range `custom`. */
    from: string
    to: string
}

export function emptyFilter(): ActivityFilter {
    return { category: '', kind: '', resource: '', actor: '', credential: '', outcome: '', range: 'all', from: '', to: '' }
}

type Query = Record<string, unknown>

function str(v: unknown): string {
    if (Array.isArray(v)) return str(v[0])
    return typeof v === 'string' ? v : ''
}

function oneOf<T extends string>(v: string, allowed: readonly T[]): T | '' {
    return (allowed as readonly string[]).includes(v) ? (v as T) : ''
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

/**
 * Whether a yyyy-mm-dd names a day of the calendar. 2026-02-31 does not, and
 * is refused rather than read as the 3rd of March, as Date would.
 */
export function isCalendarDay(day: string): boolean {
    return localDay(day) !== null
}

/** The filter a URL names (a deep link from a resource, a token, a reload). */
export function filterFromQuery(q: Query): ActivityFilter {
    const range = oneOf(str(q.range), RANGES) || 'all'
    const from = isCalendarDay(str(q.from)) ? str(q.from) : ''
    const to = isCalendarDay(str(q.to)) ? str(q.to) : ''
    return {
        category: oneOf(str(q.category), CATEGORIES),
        kind: str(q.kind),
        resource: str(q.resource),
        actor: str(q.actor),
        credential: str(q.credential),
        outcome: oneOf(str(q.outcome), OUTCOMES),
        range,
        from: range === 'custom' ? from : '',
        to: range === 'custom' ? to : '',
    }
}

/** The URL query for a filter: only what is set, so a plain page has none. */
export function filterToQuery(f: ActivityFilter): Record<string, string> {
    const q: Record<string, string> = {}
    if (f.category) q.category = f.category
    if (f.kind) q.kind = f.kind
    if (f.resource) q.resource = f.resource
    if (f.actor) q.actor = f.actor
    if (f.credential) q.credential = f.credential
    if (f.outcome) q.outcome = f.outcome
    if (f.range !== 'all') q.range = f.range
    if (f.range === 'custom') {
        if (f.from) q.from = f.from
        if (f.to) q.to = f.to
    }
    return q
}

const HOUR = 3_600_000
const RANGE_MS: Record<'24h' | '7d' | '30d', number> = { '24h': 24 * HOUR, '7d': 7 * 24 * HOUR, '30d': 30 * 24 * HOUR }

/**
 * A local yyyy-mm-dd as the start of that day, or null for none / nonsense.
 * A day the month does not have is nonsense: Date rolls it over into the next
 * month, so the parts are checked against what it made of them.
 */
function localDay(day: string): Date | null {
    if (!DATE.test(day)) return null
    const [y, m, d] = day.split('-').map(Number) as [number, number, number]
    const date = new Date(y, m - 1, d)
    if (Number.isNaN(date.getTime())) return null
    if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null
    return date
}

/** The RFC 3339 bounds of a filter's window: since inclusive, until exclusive. */
export function timeBounds(f: ActivityFilter, now: number = Date.now()): { since: string; until: string } {
    if (f.range === 'all') return { since: '', until: '' }
    if (f.range !== 'custom') return { since: new Date(now - RANGE_MS[f.range]).toISOString(), until: '' }
    const from = localDay(f.from)
    const to = localDay(f.to)
    // "To" is the whole of that day: the bound is the next day's start.
    if (to) to.setDate(to.getDate() + 1)
    return { since: from ? from.toISOString() : '', until: to ? to.toISOString() : '' }
}

/** The ListAuditEvents fields a filter sends. The outcome is not one of them. */
export interface ListFilter {
    resourceKind: string
    resourceName: string
    actorId: string
    credentialId: string
    categories: string[]
    since: string
    until: string
}

export function listRequest(f: ActivityFilter, now: number = Date.now()): ListFilter {
    return {
        resourceKind: f.kind.trim(),
        resourceName: f.resource.trim(),
        actorId: f.actor.trim(),
        credentialId: f.credential.trim(),
        categories: f.category ? [f.category] : [],
        ...timeBounds(f, now),
    }
}

/**
 * Why a list was refused, as the page explains it:
 *
 * - `unserved`: an API older than audit.v1 (a bare 404, read as
 *   Unimplemented): nothing is recorded there to show.
 * - `denied`: the caller is not a member of this workspace (PERMISSION_DENIED,
 *   or NOT_FOUND for a caller of no workspace).
 * - `unavailable`: the workspace could not ask its member directory, or could
 *   not list the caller's tokens (UNAVAILABLE); worth trying again.
 * - `error`: anything else.
 */
export type Refusal = 'unserved' | 'denied' | 'unavailable' | 'error'

export function refusalOf(err: unknown): Refusal {
    if (!(err instanceof ConnectError)) return 'error'
    switch (err.code) {
        case Code.Unimplemented:
            return 'unserved'
        case Code.PermissionDenied:
        case Code.NotFound:
            return 'denied'
        case Code.Unavailable:
            return 'unavailable'
        default:
            return 'error'
    }
}

/** How an outcome looks: a tone for the chip, from the design tokens. */
export type Tone = 'ok' | 'warn' | 'err' | 'muted'

export function outcomeTone(outcome: string): Tone {
    switch (outcome) {
        case 'ok':
            return 'ok'
        case 'pending':
        case 'conflict':
        case 'unknown':
            return 'warn'
        case 'denied':
        case 'invalid':
        case 'failed':
            return 'err'
        default:
            return 'muted'
    }
}

export const TONE_STYLE: Record<Tone, { bg: string; fg: string; dot: string }> = {
    ok: { bg: 'var(--ok-soft)', fg: 'var(--ok-ink)', dot: 'var(--ok)' },
    warn: { bg: 'var(--warn-soft)', fg: 'var(--warn-ink)', dot: 'var(--warn)' },
    err: { bg: 'var(--err-soft)', fg: 'var(--err-ink)', dot: 'var(--err)' },
    muted: { bg: 'var(--inset)', fg: 'var(--ink-3)', dot: 'var(--ink-3)' },
}

/** Whether this build has a label for an outcome (a newer API may add one). */
export function knownOutcome(outcome: string): outcome is Outcome {
    return (OUTCOMES as readonly string[]).includes(outcome)
}

/**
 * The verbs this build names, by the last part of an action
 * ("pipeline.update" → "update"). Anything else reads as the action itself.
 */
export const VERBS = [
    'create',
    'create_workspace',
    'update',
    'set_enabled',
    'delete',
    'purge',
    'trigger',
    // workflow.cancel_run (CancelWorkflowRun)
    'cancel_run',
    'restore_version',
    'delete_file',
    'revoke',
    'revoke_workspace',
    'put',
    'set',
    'sync',
    'test',
    'add',
    'remove',
    'execute',
    'adopt',
    'import',
    'restore',
    'move',
    'refused',
    'import_refused',
    'delete_held',
    'heal',
    'load',
    'upload',
    'upload_file',
    // demo.seed_file / demo.prune_file: the events of the files LoadDemoProject
    // writes and RemoveDemoProject removes, under its demo.load / demo.remove.
    'seed_file',
    'prune_file',
    'replace',
] as const
export type Verb = (typeof VERBS)[number]

/** An action's verb, when this build has a label for it. */
export function actionVerb(action: string): Verb | null {
    const dot = action.lastIndexOf('.')
    const verb = dot >= 0 ? action.slice(dot + 1) : action
    return (VERBS as readonly string[]).includes(verb) ? (verb as Verb) : null
}

/** Whether this build has a label for a resource kind. */
export function knownKind(kind: string): boolean {
    return (RESOURCE_KINDS as readonly string[]).includes(kind) || kind === 'snapshot' || kind === 'demo'
}

/** An MCP tool call: "mcp.run_query" → "run_query". */
export function mcpTool(action: string, tool: string): string {
    if (tool) return tool
    return action.startsWith('mcp.') ? action.slice(4) : ''
}

/**
 * The Console page that shows an event's resource, as a route location, or
 * null when it has none (a repository file, a token, a deleted thing whose id
 * the event does not carry).
 */
export function resourceRoute(kind: string, uid: string): { name: string; query?: Record<string, string> } | null {
    switch (kind) {
        case 'pipeline':
            return uid ? { name: 'pipelines', query: { pipeline: uid } } : null
        case 'transformation':
            return uid ? { name: 'transformations', query: { transformation: uid } } : null
        case 'workflow':
            return uid ? { name: 'workflows', query: { workflow: uid } } : null
        case 'connection':
            return { name: 'integrations' }
        case 'warehouse':
        case 'lakekeeper_user':
            return { name: kind === 'warehouse' ? 'catalog' : 'service-accounts' }
        case 'access_token':
            return { name: 'agents' }
        default:
            return null
    }
}

/** A commit's short form, as git shows it. */
export function shortSha(sha: string): string {
    return sha.slice(0, 8)
}

/** A ref's short name, as git shows it: refs/heads/main is main. */
export function refName(ref: string): string {
    return ref.replace(/^refs\/(heads|tags)\//, '')
}

/**
 * Whether an event came from git: a commit pushed to the workspace's
 * repository and taken in, rather than a change made through the API.
 */
export function fromGit(ev: { actor?: { kind: string; client: string } }): boolean {
    return ev.actor?.kind === 'git' || ev.actor?.client === 'git'
}

/** "1234" → "1.2 KB": the size of a statement, never its text. */
export function formatSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`
    const kb = bytes / 1024
    if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`
    const mb = kb / 1024
    return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`
}

/**
 * The outcome filter is the Console's own: ListAuditEvents has no outcome
 * field, so it is applied to the pages read. With one set, the page reads
 * on until it has `want` matches or the trail ends, at most `maxPages` pages
 * a step, so one click never walks the whole trail.
 */
export function matchesOutcome(outcome: string, wanted: string): boolean {
    return !wanted || outcome === wanted
}

/**
 * Whether an event is about the resource with this uid. A slug can name two
 * resources in turn (a pipeline archived, then one re-created under its slug),
 * so where the event carries a uid it decides; an event without one (a file
 * git changed before the workspace took it in) is matched by its slug alone,
 * which the list request already did. No uid to match: every event is kept.
 */
export function sameResource(ev: { resource?: { uid: string } }, uid: string): boolean {
    if (!uid) return true
    const evUid = ev.resource?.uid ?? ''
    return !evUid || evUid === uid
}

/**
 * Whether the trail's controls beside a resource or a token (the clock
 * buttons) are worth showing, after a first read of the trail: not on an API
 * without it, nor to a caller it refuses, since they would open nothing. A
 * read that failed for another reason may work next time, and the section
 * then says so with a retry, so the controls stay.
 */
export function trailShownAfter(err: unknown): boolean {
    if (err === null || err === undefined) return true
    const r = refusalOf(err)
    return r !== 'unserved' && r !== 'denied'
}
