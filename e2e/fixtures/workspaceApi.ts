/**
 * A fake workspace API at the network layer, for specs that need the app past
 * the login: `page.route` answers the Connect (JSON) calls the Console makes,
 * and an init script seeds a session in localStorage so the router lets the
 * page in. No backend, no identity provider — still hermetic.
 *
 * The data is invented and deliberately small. Only the RPCs the specs touch
 * are implemented; everything else answers `unimplemented`, which the
 * Console treats as an unavailable feature, the way an older box would.
 */

import type { Page, Route } from '@playwright/test'

/** The dummy API origin playwright.config.ts hands server.ts. */
export const API = 'http://localhost:9098'

type Json = Record<string, unknown>

const now = Date.now()
const ago = (min: number) => new Date(now - min * 60_000).toISOString()

// --- Targets ----------------------------------------------------------------

/** The orders pipeline's last run's warnings: one known code, one not. */
const ORDERS_WARNINGS: Json[] = [
    { code: 'paginator_fallback', message: 'resource orders: only the first page was loaded', params: { resource: 'orders' } },
    { code: 'brand_new_code', message: 'Something a newer worker noticed.', params: {} },
]

export const PIPELINES: Json[] = [
    // Its last run (PIPELINE_RUNS) succeeded with two warnings; the list says so.
    { id: '11111111-0000-4000-8000-000000000001', name: 'orders', sourceType: 'rest_api', sourceConfig: '{}', datasetName: 'raw_orders', schedule: '0 6 * * *', enabled: true, version: '3', lastRunStatus: 'success', lastRunAt: ago(300), lastRunWarnings: ORDERS_WARNINGS },
    { id: '11111111-0000-4000-8000-000000000002', name: 'customers', sourceType: 'rest_api', sourceConfig: '{}', datasetName: 'raw_customers', schedule: '', writeDisposition: 'merge', mergeStrategy: 'upsert', enabled: true, version: '7', lastRunStatus: 'success', lastRunAt: ago(130) },
    { id: '11111111-0000-4000-8000-000000000003', name: 'web_events', sourceType: 'duckdb', sourceConfig: '{}', datasetName: 'raw_events', schedule: '0 * * * *', enabled: false, version: '12' },
]
/**
 * Recent runs by pipeline id, as GetPipeline serves them. The orders pipeline's
 * last run succeeded with warnings: one this build translates, one it does
 * not know (a newer worker), which must show the box's own message.
 */
export const PIPELINE_RUNS: Record<string, Json[]> = {
    '11111111-0000-4000-8000-0000000000a1': [
        { id: 'prun-old', pipelineId: '11111111-0000-4000-8000-0000000000a1', status: 'success', startedAt: ago(90000), completedAt: ago(89990), rowsLoaded: '4242', warnings: [] },
    ],
    '11111111-0000-4000-8000-000000000001': [
        {
            id: 'prun-2',
            pipelineId: '11111111-0000-4000-8000-000000000001',
            status: 'success',
            startedAt: ago(300),
            completedAt: ago(290),
            rowsLoaded: '100',
            warnings: ORDERS_WARNINGS,
        },
        {
            id: 'prun-1',
            pipelineId: '11111111-0000-4000-8000-000000000001',
            status: 'success',
            startedAt: ago(90000),
            completedAt: ago(89990),
            rowsLoaded: '250',
        },
    ],
}

/** A deleted pipeline: archived, listed apart, still readable by id. */
export const ARCHIVED_PIPELINE: Json = {
    id: '11111111-0000-4000-8000-0000000000a1',
    name: 'Old orders',
    displayName: 'Old orders',
    // A connection deleted while it was archived (workspace-api keeps the name).
    unresolvedConnection: 'old@example.com',
    slug: 'old-orders',
    sourceType: 'rest_api',
    sourceConfig: '{}',
    datasetName: 'raw_orders',
    schedule: '0 6 * * *',
    enabled: true,
    lastRunStatus: 'success',
    lastRunAt: ago(90000),
    archivedAt: ago(3600),
    version: '9',
}

/**
 * A PostgreSQL pipeline saved before the split form: no connection in the
 * config, a whole connection_string as its stored credential. Served by
 * GetPipeline only, like OLD_REST_PIPELINE, so no list assertion moves.
 */
export const POSTGRES_PIPELINE: Json = {
    id: '11111111-0000-4000-8000-00000000000a',
    name: 'shop-orders',
    displayName: 'Shop orders',
    slug: 'shop-orders',
    sourceType: 'sql_database',
    sourceConfig: JSON.stringify({ backend: 'pyarrow', tables: ['orders', 'customers'] }),
    datasetName: 'raw_shop',
    schedule: '',
    writeDisposition: 'append',
    enabled: true,
    version: '4',
}

/**
 * A PostgreSQL pipeline in the split form: the connection in the config, the
 * password its stored credential. GetPipeline only.
 */
export const POSTGRES_SPLIT_PIPELINE: Json = {
    id: '11111111-0000-4000-8000-00000000000b',
    name: 'shop-payments',
    displayName: 'Shop payments',
    slug: 'shop-payments',
    sourceType: 'sql_database',
    sourceConfig: JSON.stringify({
        host: 'db.example.com',
        database: 'shop',
        username: 'readonly',
        sslmode: 'require',
        backend: 'pyarrow',
        tables: ['payments'],
    }),
    datasetName: 'raw_shop',
    // Paused on a schedule: an edit must leave it paused, not start it.
    schedule: '0 5 * * *',
    writeDisposition: 'append',
    enabled: false,
    version: '2',
}

/**
 * A rest_api pipeline still in the pre-RESTAPIConfig flat format. Served by
 * GetPipeline only — it is not in the list, so no list assertion moves.
 */
export const OLD_REST_PIPELINE: Json = {
    id: '11111111-0000-4000-8000-000000000009',
    name: 'legacy-posts',
    sourceType: 'rest_api',
    sourceConfig: JSON.stringify({
        base_url: 'https://api.example.com',
        resources: [{ name: 'posts', endpoint: '/posts' }],
        auth_method: 'bearer',
        pagination: 'none',
    }),
    datasetName: 'raw_posts',
    schedule: '',
    writeDisposition: 'replace',
    enabled: true,
    version: '5',
}

export const TRANSFORMATIONS: Json[] = [
    { id: '22222222-0000-4000-8000-000000000001', name: 'stg_orders', repoRef: 'main', dbtSelector: 'stg_orders', schedule: '', enabled: true, version: '6', triggerAfterPipelineId: PIPELINES[0]!.id },
    { id: '22222222-0000-4000-8000-000000000002', name: 'marts', repoRef: 'main', dbtSelector: 'marts', schedule: '', enabled: true, version: '8', triggerAfterPipelineId: '', schemas: ['staging', 'marts'] },
]
const [orders, customers, webEvents] = PIPELINES as [Json, Json, Json, ...Json[]]
const [stgOrders, marts] = TRANSFORMATIONS as [Json, Json, ...Json[]]

// A read always sets a step's failure options (workspace-api from workflow Phase 2).
const step = (kind: 'pipeline' | 'transformation', target: Json, position: number, options: Json = {}) => ({
    kind,
    refId: target.id,
    name: target.name,
    position,
    retries: 0,
    retryDelaySeconds: 0,
    onFailure: 'stop',
    ...options,
})

// --- Workflows --------------------------------------------------------------

export const NIGHTLY = '33333333-0000-4000-8000-000000000001'
export const EVENTS = '33333333-0000-4000-8000-000000000002'
export const BACKFILL = '33333333-0000-4000-8000-000000000003'

const DBT_ERROR = `Database Error in model stg_orders (models/stg_orders.sql)
  Binder Error: Referenced column "order_total" not found in FROM clause!
  Candidate bindings: "total_amount", "order_id"
  compiled code at target/run/fairtier/models/stg_orders.sql`

function initialWorkflows(): Json[] {
    return [
        {
            id: NIGHTLY,
            name: 'nightly_orders',
            description: 'Load orders and customers, then rebuild the order models and marts.',
            schedule: '0 5 * * *',
            enabled: true,
            // stg_orders is retried twice, a minute apart at first; customers
            // does not hold the run up when it fails.
            steps: [
                step('pipeline', orders, 0),
                step('pipeline', customers, 1, { onFailure: 'continue' }),
                step('transformation', stgOrders, 2, { retries: 2, retryDelaySeconds: 60 }),
                step('transformation', marts, 3),
            ],
            lastRunAt: ago(125),
            lastRunStatus: 'failed',
            // workspace-api's failure summary (first line, failed step).
            lastRunError: DBT_ERROR.split('\n')[0],
            lastFailedStepPosition: 2,
            lastFailedStepName: 'stg_orders',
            // That run's orders step loaded a single page only (initialRuns).
            lastRunWarnedSteps: 1,
            lastRunWarningCodes: ['paginator_fallback'],
        },
        {
            id: EVENTS,
            name: 'hourly_events',
            description: '',
            schedule: '0 * * * *',
            enabled: true,
            steps: [step('pipeline', webEvents, 0), step('transformation', marts, 1)],
            lastRunAt: ago(2),
            lastRunStatus: 'running',
        },
        {
            id: BACKFILL,
            name: 'adhoc_backfill',
            description: '',
            schedule: '',
            enabled: false,
            steps: [step('pipeline', customers, 0)],
        },
    ]
}

// --- Drift from git (FakeOptions.drift) -------------------------------------

/** The blob of a git edit the workspace refused (refused_blob_sha). */
export const REFUSED_BLOB = '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b'

/**
 * With `drift`, items say how they and their files disagree: the orders
 * pipeline and the stg_orders transformation had a git edit refused, the
 * customers pipeline's file is gone but two workflows still run it, and the
 * adhoc_backfill workflow's file went missing with others (the guard holds it).
 * The web_events and orders pipelines' files name a connection the workspace
 * does not have (unresolved_connection).
 */
const DRIFT: Record<string, Json> = {
    [String(PIPELINES[0]!.id)]: { refusedBlobSha: REFUSED_BLOB, unresolvedConnection: 'ops@example.com' },
    [String(PIPELINES[1]!.id)]: { deletionPending: true, deletionRefused: true },
    [String(TRANSFORMATIONS[0]!.id)]: { refusedBlobSha: REFUSED_BLOB },
    [BACKFILL]: { deletionPending: true },
    [String(PIPELINES[2]!.id)]: { unresolvedConnection: 'finance@example.com' },
}

/** Files of the "transformations" repo served with `drift`. */
const DRIFT_FILES: Record<string, string> = {
    'transformations/stg_orders.yaml': 'name: stg_orders\nschedule: not a cron\n',
    'workflows/adhoc_backfill.yaml': 'name: adhoc_backfill\n',
}

/** A pipeline nothing uses (FakeOptions.deleteRace). */
export const SCRATCH_PIPELINE: Json = {
    id: '11111111-0000-4000-8000-000000000004',
    name: 'scratch',
    sourceType: 'rest_api',
    sourceConfig: '{}',
    datasetName: 'raw_scratch',
    schedule: '',
    enabled: true,
    version: '2',
}

/**
 * A finished run of nightly_orders; `fail` stops it at stg_orders after its
 * two retries (attempt 3), `cancel` stops it during customers. Each step run
 * carries the attempts it was allowed (max_attempts), except in a `legacy`
 * run, recorded by a workspace-api before 0.94.0 (0: not known).
 */
function nightlyRun(id: string, startedMin: number, fail: boolean, trigger = 'schedule', cancel = false, legacy = false): Json {
    const at = (m: number) => ago(startedMin - m)
    // stg_orders has two retries (step(), initialWorkflows).
    const allowed = (pos: number) => (legacy ? {} : { maxAttempts: pos === 2 ? 3 : 1 })
    const ok = (target: Json, kind: 'pipeline' | 'transformation', pos: number, from: number, to: number) => ({
        position: pos, kind, refId: target.id, name: target.name, status: 'success', attempt: 1, ...allowed(pos),
        pipelineRunId: kind === 'pipeline' ? `${id}-p${pos}` : '',
        transformationRunId: kind === 'transformation' ? `${id}-t${pos}` : '',
        startedAt: at(from), completedAt: at(to),
    })
    const skipped = (target: Json, pos: number) => ({ position: pos, kind: 'transformation', refId: target.id, name: target.name, status: 'skipped' })
    if (cancel) {
        return {
            id, workflowId: NIGHTLY, status: 'cancelled', trigger,
            startedAt: at(0), completedAt: at(2.9), createdAt: at(0), cancelRequestedAt: at(2.8),
            stepRuns: [
                ok(orders, 'pipeline', 0, 0, 2.4),
                { ...ok(customers, 'pipeline', 1, 2.4, 2.9), status: 'cancelled', errorMessage: 'cancelled' },
                skipped(stgOrders, 2),
                skipped(marts, 3),
            ],
        }
    }
    const steps: Json[] = [ok(orders, 'pipeline', 0, 0, 2.4), ok(customers, 'pipeline', 1, 2.4, 3.1)]
    if (fail) {
        steps.push(
            { ...ok(stgOrders, 'transformation', 2, 3.1, 3.6), status: 'failed', errorMessage: DBT_ERROR, attempt: 3 },
            skipped(marts, 3),
        )
    } else {
        steps.push(ok(stgOrders, 'transformation', 2, 3.1, 3.9), ok(marts, 'transformation', 3, 3.9, 4.6))
    }
    return {
        id, workflowId: NIGHTLY, status: fail ? 'failed' : 'success', trigger,
        startedAt: at(0), completedAt: at(fail ? 3.6 : 4.6), createdAt: at(0),
        errorMessage: fail ? 'step 3 (stg_orders) failed' : '',
        stepRuns: steps,
    }
}

function initialRuns(): Record<string, Json[]> {
    const nightly: Json[] = [nightlyRun('run-n-1', 125, true)]
    // The failed run of six days before (run-n-7) predates max_attempts.
    for (let d = 1; d <= 14; d++) nightly.push(nightlyRun(`run-n-${d + 1}`, 125 + d * 1440, d === 6, d === 3 ? 'manual' : 'schedule', d === 4, d === 6))
    // The failed run and the one before it (which succeeded): their orders
    // step loaded a single page only, so the step run carries that pipeline
    // run's warning.
    for (const run of nightly.slice(0, 2)) {
        const steps = run.stepRuns as Json[]
        steps[0] = { ...steps[0], warnings: [ORDERS_WARNINGS[0]] }
    }
    return {
        [NIGHTLY]: nightly,
        [EVENTS]: [
            {
                id: 'run-e-1', workflowId: EVENTS, status: 'running', trigger: 'schedule', startedAt: ago(2), createdAt: ago(2),
                stepRuns: [
                    { position: 0, kind: 'pipeline', refId: webEvents.id, name: webEvents.name, status: 'running', startedAt: ago(2), pipelineRunId: 'run-e-1-p0', attempt: 1, maxAttempts: 1 },
                    { position: 1, kind: 'transformation', refId: marts.id, name: marts.name, status: 'pending' },
                ],
            },
        ],
        [BACKFILL]: [],
    }
}

// --- Access tokens ----------------------------------------------------------

const inDays = (d: number) => new Date(now + d * 86_400_000).toISOString()

/** Other people's tokens, as ListWorkspaceAccessTokens adds them. */
function othersTokens(): Json[] {
    return [
        { id: 'tok-b1', name: "bob's notebook", prefix: 'ftw_b0b0b0b0', scopes: ['workspace:read'], createdAt: ago(60 * 24 * 3), expiresAt: inDays(87), lastUsedAt: ago(30), owner: 'u-bob', ownerName: 'Bob Builder' },
        { id: 'tok-c1', name: 'carol ci', prefix: 'ftw_ca401ca4', scopes: ['workspace:read', 'workspace:write'], createdAt: ago(60 * 24 * 40), expiresAt: inDays(50), revokedAt: ago(60), revokedReason: 'REVOKE_REASON_OWNER_REMOVED', owner: 'u-carol' },
    ]
}

function initialTokens(): Json[] {
    return [
        { id: 'tok-1', name: 'laptop claude code', prefix: 'ftw_1a2b3c4d', scopes: ['workspace:read'], createdAt: ago(60 * 24 * 20), expiresAt: inDays(70), lastUsedAt: ago(180) },
        { id: 'tok-2', name: 'cursor on the build box', prefix: 'ftw_9f8e7d6c', scopes: ['workspace:read', 'workspace:write'], createdAt: ago(60 * 24 * 85), expiresAt: inDays(5), lastUsedAt: ago(60 * 24 * 2) },
        { id: 'tok-3', name: 'old experiment', prefix: 'ftw_0badcafe', scopes: ['workspace:read', 'workspace:write'], createdAt: ago(60 * 24 * 60), expiresAt: inDays(30), revokedAt: ago(60 * 24 * 10) },
    ]
}

// --- Audit trail ------------------------------------------------------------

/** The signed-in person's subject, as WhoAmI answers it. */
export const ME = 'customer-acme/e2e'
/** A commit the trail lists, in full: the page shows its first 8. */
export const AUDIT_COMMIT = '0123456789abcdef0123456789abcdef01234567'
const GIT_COMMITS = ['89abcdef0123456789abcdef0123456789abcdef', 'fedcba9876543210fedcba9876543210fedcba98']

const person = (id: string, label: string, extra: Json = {}): Json => ({
    kind: 'person', id, label, credentialKind: 'sign_in', client: 'console', userAgent: 'Mozilla/5.0 (e2e)', ...extra,
})

/**
 * A small trail, newest first, as ListAuditEvents serves it: one event of
 * each shape the page draws (a change with a secret field sent, a git edit
 * taken in, an agent's read, a refusal, a credential change by someone
 * else, a statement, an unfinished change), then enough older runs to need
 * a second page. Every value is invented; like the real trail, nothing in
 * it is a secret: fields are names, the secret is a name and a fingerprint.
 */
export function auditEvents(): Json[] {
    const orders = PIPELINES[0]!
    const events: Json[] = [
        {
            id: 'ev-001', occurredAt: ago(5), finishedAt: ago(5), category: 'change', action: 'pipeline.update',
            procedure: '/pipeline.v1.PipelineService/UpdatePipeline', outcome: 'ok', actor: person(ME, 'Test User'),
            resource: { kind: 'pipeline', name: 'orders', uid: orders.id }, versionBefore: '3', versionAfter: '4', commits: [AUDIT_COMMIT],
            detail: {
                fields: ['display_name', 'schedule', 'source_credentials'], secrets: [{ field: 'source_credentials', fingerprint: 'a1b2c3d4e5f60718293a4b5c' }],
                files: [{ repo: 'pipelines', path: 'pipelines/orders.yaml', commit: AUDIT_COMMIT }],
            },
            traceId: '4bf92f3577b34da6a3ce929d0e0e4736',
        },
        {
            id: 'ev-002', occurredAt: ago(40), category: 'system', action: 'git.adopt', procedure: 'adopt', outcome: 'ok',
            actor: { kind: 'git', id: 'git', label: 'git push', credentialKind: 'git_push', client: 'git' },
            resource: { kind: 'pipeline', name: 'orders', uid: orders.id }, versionBefore: '2', versionAfter: '3', commits: GIT_COMMITS,
            detail: { claimedAuthor: 'Dana Developer <dana@example.com>', pusher: 'mallory', pusherSource: 'webhook',
                // mallory's push, undone, then pushed again by erin.
                pushes: [{ pusher: 'mallory', source: 'webhook', ref: 'refs/heads/main', receivedAt: ago(45) }, { pusher: 'erin', source: 'webhook', ref: 'refs/heads/main', receivedAt: ago(41) }],
                commitsTotal: 3, files: [{ repo: 'pipelines', path: 'pipelines/orders.yaml' }] },
        },
        {
            id: 'ev-003', occurredAt: ago(60), category: 'access', action: 'mcp.run_query', procedure: 'run_query', outcome: 'ok',
            actor: person(ME, 'Test User', { credentialKind: 'access_token', credentialId: 'tok-1', credentialLabel: 'access token ftw_1a2b3c4d… (laptop claude code)', client: 'mcp' }),
            resource: {}, detail: { tool: 'run_query', sql: { kind: 'SELECT', bytes: 88 } },
        },
        {
            id: 'ev-004', occurredAt: ago(90), category: 'change', action: 'transformation.trigger', procedure: '/transformation.v1.TransformationService/TriggerTransformation', outcome: 'ok',
            actor: person(ME, 'Test User'), resource: { kind: 'transformation', name: 'stg_orders', uid: TRANSFORMATIONS[0]!.id }, detail: { runId: 'trun-42' },
        },
        {
            id: 'ev-005', occurredAt: ago(120), category: 'change', action: 'workflow.update', procedure: '/workflow.v1.WorkflowService/UpdateWorkflow', outcome: 'denied', errorCode: 'permission_denied',
            actor: person('u-bob', 'Bob Builder', { credentialKind: 'access_token', credentialId: 'tok-b1', credentialLabel: "access token ftw_b0b0b0b0… (bob's notebook)", client: 'api' }),
            resource: { kind: 'workflow', name: 'nightly_orders', uid: NIGHTLY }, versionBefore: '1', detail: { fields: ['steps'] },
        },
        {
            id: 'ev-006', occurredAt: ago(200), category: 'change', action: 'connection.update', procedure: '/connection.v1.ConnectionService/UpdateConnection', outcome: 'ok',
            actor: person(ME, 'Test User'), resource: { kind: 'connection', name: 'finance-example-com', uid: 'conn-1' }, detail: { fields: ['display_name'] },
        },
        {
            id: 'ev-007', occurredAt: ago(300), category: 'change', action: 'warehouse.update', procedure: '/warehouse.v1.WarehouseService/UpdateWarehouse', outcome: 'conflict', errorCode: 'aborted',
            actor: person(ME, 'Test User'), resource: { kind: 'warehouse', name: 'sales', uid: 'wh-sales' }, detail: { fields: ['display_name'] },
        },
        {
            id: 'ev-008', occurredAt: ago(400), category: 'credential', action: 'access_token.create', procedure: '/access_token.v1.AccessTokenService/CreateAccessToken', outcome: 'ok',
            actor: person(ME, 'Test User'), resource: { kind: 'access_token', name: 'tok-1', uid: 'tok-1' },
            detail: { fields: ['name', 'scopes'], scopes: ['workspace:read'], expiresAt: inDays(70), mintedBy: ME },
        },
        {
            id: 'ev-009', occurredAt: ago(500), category: 'credential', action: 'oauth_client.set', procedure: '/oauthclient.v1.OAuthClientService/SetOAuthClient', outcome: 'ok',
            actor: person('u-bob', 'Bob Builder'), resource: { kind: 'oauth_client', name: 'google' }, detail: { fields: ['client_id', 'client_secret'], secrets: [{ field: 'client_secret' }] },
        },
        {
            id: 'ev-010', occurredAt: ago(600), category: 'change', action: 'query.execute', procedure: '/query.v1.QueryService/ExecuteQuery', outcome: 'failed', errorCode: 'internal',
            actor: person(ME, 'Test User'), resource: { kind: 'query' }, detail: { sql: { kind: 'CREATE', bytes: 1536 } },
        },
        {
            id: 'ev-011', occurredAt: ago(700), category: 'change', action: 'pipeline.set_enabled', procedure: '/pipeline.v1.PipelineService/SetPipelineEnabled', outcome: 'unknown',
            actor: person(ME, 'Test User'), resource: { kind: 'pipeline', name: 'customers', uid: PIPELINES[1]!.id }, versionBefore: '6', detail: { fields: ['enabled'] },
        },
    ]
    // Older scheduled runs started by the workspace itself: a second page.
    for (let i = 0; i < 55; i++) {
        events.push({
            id: `ev-${String(100 + i)}`, occurredAt: ago(1000 + i * 60), category: 'system', action: 'converge.heal', procedure: 'converge', outcome: 'ok',
            actor: { kind: 'system', id: 'converge', credentialKind: 'none', client: 'system' },
            resource: { kind: 'pipeline', name: 'customers', uid: PIPELINES[1]!.id },
        })
    }
    return events
}

/** The secret CreateAccessToken hands out: "ftw_" + 64 hex characters. */
export const NEW_SECRET = `ftw_${'5e'.repeat(32)}`

// --- Wire helpers -----------------------------------------------------------

const CORS = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*',
    'access-control-allow-methods': 'POST, GET, OPTIONS',
    'access-control-expose-headers': '*',
}

function ok(route: Route, body: Json) {
    return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(body) })
}

// The whitespace workspace-api refuses around a display name (Go's
// unicode.IsSpace: JavaScript's trim() leaves U+0085 alone).
const DISPLAY_NAME_SPACE = '[\\t\\n\\v\\f\\r \\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]'
const PADDED_DISPLAY_NAME = new RegExp(`^${DISPLAY_NAME_SPACE}|${DISPLAY_NAME_SPACE}$`)

/** workspace-api's refusal of a display name with whitespace around it (0.87.0), or null. */
function refuseDisplayName(route: Route, displayName: unknown) {
    const v = String(displayName ?? '')
    if (!PADDED_DISPLAY_NAME.test(v)) return null
    const msg = new RegExp(`^${DISPLAY_NAME_SPACE}+$`).test(v)
        ? 'a display name cannot be only spaces: write a name, or leave it empty for the default'
        : `display name ${JSON.stringify(v)} starts or ends with a space: remove it`
    return fail(route, 'invalid_argument', msg, [{ field: 'display_name', description: msg }])
}

/**
 * A Connect error; `violations` become a pipeline.v1.ValidationErrors detail,
 * `inUse` a pipeline.v1.InUse detail.
 */
function fail(
    route: Route,
    code: string,
    message: string,
    violations: { field: string; description: string }[] = [],
    inUse: Dependant[] = [],
) {
    const status = { invalid_argument: 400, not_found: 404, already_exists: 409, failed_precondition: 400, permission_denied: 403, unimplemented: 501 }[code] ?? 500
    const body: Json = { code, message }
    const details: Json[] = []
    if (violations.length) details.push({ type: 'pipeline.v1.ValidationErrors', value: encodeViolations(violations) })
    if (inUse.length) details.push({ type: 'pipeline.v1.InUse', value: encodeInUse(inUse) })
    if (details.length) body.details = details
    return route.fulfill({ status, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(body) })
}

/** pipeline.v1.Dependant, as the JSON wire carries it. */
interface Dependant {
    kind: string
    id: string
    slug: string
    displayName: string
}

/**
 * What still names a pipeline or a transformation, worked out from the
 * fake's own lists the way workspace-api's query does: workflows with a step
 * that runs it, and (a pipeline) transformations triggered after it; sorted
 * by kind, then slug.
 */
function dependantsOf(kind: 'pipeline' | 'transformation', id: unknown, workflows: Json[]): Dependant[] {
    const wf = workflows
        .filter((w) => ((w.steps as Json[] | undefined) ?? []).some((s) => s.kind === kind && s.refId === id))
        .map((w) => ({ kind: 'workflow', id: String(w.id), slug: String(w.slug ?? w.name), displayName: String(w.displayName ?? w.name) }))
    const tr =
        kind === 'pipeline'
            ? TRANSFORMATIONS.filter((t) => t.triggerAfterPipelineId === id).map((t) => ({
                  kind: 'transformation',
                  id: String(t.id),
                  slug: String(t.slug ?? t.name),
                  displayName: String(t.displayName ?? t.name),
              }))
            : []
    return [...tr, ...wf.sort((a, b) => a.slug.localeCompare(b.slug))]
}

// Hand-rolled protobuf for one tiny message, so the fixture needs no generated
// code: ValidationErrors{ repeated FieldViolation violations = 1 } and
// FieldViolation{ string field = 1; string description = 2 }.
function encodeViolations(vs: { field: string; description: string }[]): string {
    const varint = (n: number) => {
        const out: number[] = []
        while (n > 0x7f) {
            out.push((n & 0x7f) | 0x80)
            n >>>= 7
        }
        out.push(n)
        return out
    }
    const str = (tag: number, s: string) => {
        const b = [...Buffer.from(s, 'utf8')]
        return [tag, ...varint(b.length), ...b]
    }
    const bytes: number[] = []
    for (const v of vs) {
        const inner = [...str(0x0a, v.field), ...str(0x12, v.description)]
        bytes.push(0x0a, ...varint(inner.length), ...inner)
    }
    // Connect's JSON error details are unpadded base64.
    return Buffer.from(bytes).toString('base64').replace(/=+$/, '')
}

// VersionConflict{ string current_version = 1; string kind = 2 }.
function encodeVersionConflict(current: string, kind: string): string {
    const str = (tag: number, s: string) => {
        const b = [...Buffer.from(s, 'utf8')]
        return [tag, b.length, ...b]
    }
    return Buffer.from([...str(0x0a, current), ...str(0x12, kind)]).toString('base64').replace(/=+$/, '')
}

/**
 * A write's expected_version checked as workspace-api checks it: empty is
 * refused (INVALID_ARGUMENT), an older one is stale (ABORTED). Null when it
 * goes through.
 */
function refuseVersion(route: Route, expected: unknown, current: Json, kind: string) {
    if (!expected) return fail(route, 'invalid_argument', 'expected_version is required: read the resource and send its version')
    if (String(expected) !== String(current.version)) return failStale(route, String(current.version), kind)
    return null
}

/** A write against an older version, refused as workspace-api does. */
function failStale(route: Route, current: string, kind: string) {
    const body = {
        code: 'aborted',
        message: `this ${kind} was changed since it was read: read it again and redo the change`,
        details: [{ type: 'pipeline.v1.VersionConflict', value: encodeVersionConflict(current, kind) }],
    }
    return route.fulfill({ status: 409, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(body) })
}

// InUse{ repeated Dependant dependants = 1 } and Dependant{ string kind = 1;
// string id = 2; string slug = 3; string display_name = 4 }.
function encodeInUse(ds: Dependant[]): string {
    const varint = (n: number) => {
        const out: number[] = []
        while (n > 0x7f) {
            out.push((n & 0x7f) | 0x80)
            n >>>= 7
        }
        out.push(n)
        return out
    }
    const str = (tag: number, s: string) => {
        const b = [...Buffer.from(s, 'utf8')]
        return [tag, ...varint(b.length), ...b]
    }
    const bytes: number[] = []
    for (const d of ds) {
        const inner = [...str(0x0a, d.kind), ...str(0x12, d.id), ...str(0x1a, d.slug), ...str(0x22, d.displayName)]
        bytes.push(0x0a, ...varint(inner.length), ...inner)
    }
    return Buffer.from(bytes).toString('base64').replace(/=+$/, '')
}

// --- The fake -----------------------------------------------------------------

// --- Warehouses and connections -------------------------------------------

/** Warehouses as a current workspace-api serves them: `name` repeats the slug. */
function initialWarehouses(): Json[] {
    return [
        { id: 'wh-default', name: 'default', slug: 'default', displayName: 'default' },
        { id: 'wh-sales', name: 'sales', slug: 'sales', displayName: 'Sales team' },
    ]
}

/** Google connections: `name` repeats the display name for older clients. */
function initialConnections(): Json[] {
    return [
        { id: 'conn-1', type: 'google', name: 'Finance', displayName: 'Finance', slug: 'finance-example-com', email: 'finance@example.com', status: 'active', createdAt: ago(5000), scopes: [] },
    ]
}

export interface FakeApi {
    workflows: Json[]
    warehouses: Json[]
    connections: Json[]
    /** access_token.v1 tokens; only served when `tokens` (or `mcp`) is on. */
    tokens: Json[]
    /** Other people's tokens, served to an administrator only. */
    others: Json[]
    runs: Record<string, Json[]>
    /** Every RPC the page made, as "Service/Method". */
    calls: string[]
    /** Request bodies by "Service/Method", newest last. */
    bodies: Record<string, Json[]>
    /** How many answers of a held read (FakeOptions.holdRead) were sent, by "Service/Method". */
    answered: Record<string, number>
}

export interface FakeOptions {
    /** Start with no workflows (the empty state). */
    empty?: boolean
    /**
     * Serve alertwebhook.v1 (the failure webhook), starting with none set;
     * TestAlertWebhook answers `alertWebhookTest` (default: delivered).
     * Off, the service answers unimplemented, as an older box does.
     */
    alertWebhook?: boolean
    alertWebhookTest?: Json
    /**
     * capabilities.testable_source_types: the source types this box's worker
     * can probe, which is what puts the "Test connection" card on screen.
     * Absent: a box too old to say, so no card.
     */
    testable?: string[]
    /**
     * Serve /mcp as a box with MCP_ENABLED=true does (capabilities.mcp), and
     * with it access_token.v1, which MCP turns on too.
     */
    mcp?: boolean
    /**
     * Serve access_token.v1 as a box with ACCESS_TOKENS_ENABLED=true does,
     * with or without `mcp`. Neither on, its paths answer a bare 404, as an
     * API without the token service does.
     */
    tokens?: boolean
    /**
     * Whether the bootstrap document carries capabilities.access_tokens:
     * 'advertise' (default, workspace-api 0.89.0+) or 'omit' (an older box,
     * which served tokens exactly with MCP).
     */
    bootstrapTokens?: 'advertise' | 'omit'
    /**
     * How the bootstrap document reports MCP: 'advertise' (default, a current
     * box: capabilities.mcp = mcp, plus mcp_url while on) or 'omit' (a box
     * older than the field, which the page has to probe).
     */
    bootstrapMcp?: 'advertise' | 'omit'
    /** The mcp_url to advertise (default `${API}/mcp`). */
    mcpUrl?: string
    /**
     * The caller is a workspace administrator: ListAccessTokens answers
     * can_administer, and the workspace-wide token RPCs serve the caller's
     * tokens plus `othersTokens()`. Off, those RPCs answer PermissionDenied.
     */
    admin?: boolean
    /**
     * How MemberService/WhoAmI answers: 'directory' (default, a current API:
     * ROLE_ADMIN or ROLE_MEMBER after `admin`), 'unavailable' (the member
     * directory could not be asked: ROLE_UNKNOWN, and an administrator-only
     * call answers Unavailable) or 'legacy' (an API older than WhoAmI: a bare
     * 404, which leaves the Console with ListAccessTokens.can_administer).
     */
    members?: 'directory' | 'unavailable' | 'legacy'
    /**
     * Advertise OAuth sign-in to /mcp (capabilities.mcp_oauth) with these
     * clients in mcp_oauth_clients. Unset: mcp_oauth false, no list.
     */
    mcpOAuthClients?: string[]
    /** Answer as a workspace-api from before SetWorkflowEnabled (Unimplemented). */
    legacyWorkflows?: boolean
    /**
     * CancelWorkflowRun finds the run already finished (it ended between the
     * page's last poll and the click): FAILED_PRECONDITION.
     */
    cancelTooLate?: boolean
    /** Answer CancelWorkflowRun as a workspace-api from before it (Unimplemented). */
    cancelUnimplemented?: boolean
    /**
     * Answer ListWorkflows as a workspace-api before 0.94.0: no last_run_id
     * or last_run_cancel_requested_at.
     */
    noLastRunId?: boolean
    /**
     * Holds the answer to a read: called with the RPC ('WorkflowService/ListWorkflows'
     * or 'WorkflowService/ListWorkflowRuns') after the answer is put
     * together and before it is sent. A promise returned delays it; that is
     * how a poll answered after a cancel, with the state from before it, is
     * played.
     */
    holdRead?: (rpc: string) => Promise<void> | undefined
    /** Answer as a workspace-api from before workflow.v1: no WorkflowService at all. */
    noWorkflowService?: boolean
    /** What NotificationService/ListNotifications returns (default: none). */
    notifications?: Json[]
    /** Files of the "rill" repo, path → content (default: none). */
    rillFiles?: Record<string, string>
    /**
     * DashboardService/GetChangeStatus answers, one per call, the last one
     * repeating; each is the file's FileStatus without path and sha (filled
     * in from the request). Default: every file LOADED. 'unimplemented'
     * answers as a workspace-api from before dashboard.v1.
     */
    changeStatus?: Json[] | 'unimplemented'
    /** PutFile answers only once this settles (default: at once). */
    putFileGate?: Promise<void>
    /** Serve the drift-from-git fields (see DRIFT) and the files they name. */
    drift?: boolean
    /**
     * List SCRATCH_PIPELINE too, and have its DeletePipeline lose a race: a
     * workflow starts running it just before, and the server refuses the
     * delete as workspace-api does (FailedPrecondition, an English sentence
     * and an InUse detail naming the workflow).
     */
    deleteRace?: boolean
    /**
     * Answer as a workspace-api from before 0.58: no List*Dependants RPCs
     * (Unimplemented), and a refused delete carries no InUse detail.
     */
    legacyDependants?: boolean
    /**
     * With `drift`: the held pipeline is held by the mass-deletion guard
     * (deletion_refused false), though workflows still use it.
     */
    driftHeld?: boolean
    /**
     * Workflows carry a version (workspace-api 0.62+), and a workflow is
     * changed by someone else just before the Console's first
     * SetWorkflowEnabled: that write is refused as stale (ABORTED and a
     * VersionConflict detail with the new version); the next one, made
     * against what a reload lists, goes through.
     */
    workflowChangedMeanwhile?: boolean
    /**
     * Serve a catalog service account, the workspace's Google OAuth client
     * and a push mirror on every repo, each with a version (workspace-api
     * 0.64+). With `settingsChangedMeanwhile`, each is changed by someone
     * else just before the Console's first removal of it: that removal is
     * refused as stale, the next one, made against what a reload reads,
     * goes through.
     */
    settings?: boolean
    settingsChangedMeanwhile?: boolean
    /** With `settings`: the repos start with no push mirror (version "0"). */
    noMirrors?: boolean
    /**
     * Answer as a workspace-api from before 0.88.0: no SetPipelineEnabled or
     * SetTransformationEnabled (a 404, read as Unimplemented).
     */
    noSetEnabled?: boolean
    /**
     * A pipeline and a transformation are changed by someone else just before
     * the Console's first SetPipelineEnabled / SetTransformationEnabled: that
     * write is refused as stale, the next one, made against what a reload
     * lists, goes through.
     */
    enabledChangedMeanwhile?: boolean
    /**
     * machine.v1 GetMachineStatus's answer (workspace-api 0.71+). Unset:
     * Unimplemented, as an older API answers.
     */
    machine?: Json
    /**
     * Serve audit.v1 ListAuditEvents over `auditEvents()` (or these), with
     * workspace-api's visibility rule: an administrator (`admin`) sees every
     * event, anyone else the change and system events plus their own and
     * their tokens'. 'denied' answers PermissionDenied (not a member),
     * 'unavailable' Unavailable (the member directory could not be asked).
     * Unset: Unimplemented, as an API older than the trail answers.
     */
    audit?: true | Json[] | 'denied' | 'unavailable'
    /**
     * The bootstrap document's `gitea_web_url` and `gitea_owner`
     * (workspace-api 0.90.0+), for commit links. Unset: neither is sent, as
     * an older API does.
     */
    gitWeb?: { url: string; owner: string }
}

/**
 * A machine with something to look at: the backup job's last run failed, one
 * application is out of sync, the disk is nearly full, and the cluster's
 * applications were readable but its memory was not.
 */
export const MACHINE_STATUS: Json = {
    now: new Date(now).toISOString(),
    attention: ['the last box-backup run failed', 'application dlt is OutOfSync / Healthy', 'the disk is 93% full'],
    backups: { count: 7, newestAt: ago(26 * 60), newestSizeBytes: String(20 * 1024 * 1024), newestFileCount: 3 },
    jobs: [
        { name: 'box-backup', schedule: '0 2 * * *', lastScheduleTime: ago(60), lastSuccessfulTime: ago(26 * 60), lastRunFailed: true },
        { name: 'iceberg-maintenance', schedule: '0 3 * * *', lastScheduleTime: ago(30), lastSuccessfulTime: ago(25) },
    ],
    applications: {
        rootTargetRevision: '0123456789abcdef0123456789abcdef01234567',
        applications: [
            { name: 'workspace-api', syncStatus: 'Synced', healthStatus: 'Healthy', revision: '0123456789abcdef0123456789abcdef01234567' },
            { name: 'dlt', syncStatus: 'OutOfSync', healthStatus: 'Healthy', revision: '89abcdef0123456789abcdef0123456789abcdef', conditionMessage: 'one or more objects failed to apply' },
        ],
    },
    pressure: {
        memory: { unknownReason: 'not permitted' },
        disk: { totalBytes: String(40 * 1024 ** 3), availableBytes: String(Math.round(2.8 * 1024 ** 3)), usedPercent: 93 },
    },
}

/** The commit PutFile reports, as a Gitea that returns one does. */
export const PUT_COMMIT = 'e2e-commit'

/** A step run's own run, as GetPipelineRun / GetTransformationRun serve it. */
function stepRunAsRun(runs: Record<string, Json[]>, kind: 'pipeline' | 'transformation', id: string): Json | undefined {
    for (const run of Object.values(runs).flat()) {
        for (const s of (run.stepRuns as Json[] | undefined) ?? []) {
            const own = kind === 'pipeline' ? s.pipelineRunId : s.transformationRunId
            if (s.kind !== kind || own !== id) continue
            const common = { id, status: s.status, startedAt: s.startedAt ?? '', completedAt: s.completedAt ?? '', errorMessage: s.errorMessage ?? '' }
            return kind === 'pipeline'
                ? { ...common, pipelineId: s.refId, rowsLoaded: s.status === 'success' ? '120' : '0', warnings: s.warnings ?? [] }
                : { ...common, transformationId: s.refId, commitSha: 'a1b2c3d4e5f6', modelsTotal: 3, modelsFailed: s.status === 'failed' ? 1 : 0 }
        }
    }
    return undefined
}

/** What the worker does with a cancelled running run: the step in flight cancelled, the rest skipped. */
function stopRun(api: FakeApi, run: Json) {
    const stoppedAt = new Date().toISOString()
    let stopped = false
    for (const s of (run.stepRuns as Json[] | undefined) ?? []) {
        if (s.status === 'running') {
            s.status = 'cancelled'
            s.completedAt = stoppedAt
            stopped = true
        } else if (stopped || s.status === 'pending') {
            s.status = 'skipped'
        }
    }
    run.status = 'cancelled'
    run.completedAt = stoppedAt
    const wf = api.workflows.find((w) => w.id === run.workflowId)
    if (wf && (api.runs[String(wf.id)] ?? [])[0] === run) wf.lastRunStatus = 'cancelled'
}

export async function fakeWorkspaceApi(page: Page, opts: FakeOptions = {}): Promise<FakeApi> {
    const tokensServed = !!opts.mcp || !!opts.tokens
    const api: FakeApi = {
        workflows: opts.empty ? [] : initialWorkflows(),
        warehouses: initialWarehouses(),
        connections: initialConnections(),
        runs: opts.empty ? {} : initialRuns(),
        tokens: tokensServed ? initialTokens() : [],
        others: tokensServed && opts.admin ? othersTokens() : [],
        calls: [],
        bodies: {},
        answered: {},
    }
    if (opts.workflowChangedMeanwhile) for (const w of api.workflows) w.version = '5'
    // Running runs whose cancel was asked for, stopped on the next read.
    const stopping = new Set<Json>()
    // An answer FakeOptions.holdRead may delay; counted once sent.
    const held = async (rpc: string, route: Route, body: Json) => {
        const hold = opts.holdRead?.(rpc)
        if (hold) await hold
        await ok(route, body)
        api.answered[rpc] = (api.answered[rpc] ?? 0) + 1
    }
    let changedMeanwhile = !!opts.workflowChangedMeanwhile
    const settings = {
        users: opts.settings ? [{ id: 'sa-1', name: 'etl-bot', role: 'writer', warehouse: 'default', clientId: 'etl-bot', version: '7' }] : [],
        oauth: { configured: !!opts.settings, clientId: opts.settings ? 'app.apps.googleusercontent.com' : '', version: opts.settings ? '3' : '0' },
        mirrors: {} as Record<string, { configured: boolean; version: string }>,
    }
    // workspace-api 0.98+: a change to a service account is an
    // administrator's, asked of the member directory as WhoAmI is.
    const refuseServiceAccountChange = (route: Route) => {
        if (opts.members === 'unavailable') return fail(route, 'unavailable', "the workspace's member list is unavailable")
        if (!opts.admin) return fail(route, 'permission_denied', 'only a workspace administrator can add, change, remove or rotate a catalog service account')
        return null
    }
    const staleOnce = new Set(opts.settingsChangedMeanwhile ? ['user', 'user-rotate', 'oauth', 'mirror', 'oauth-set'] : [])
    // The first removal of each kind finds it changed (its version moved).
    const changedFirst = (kind: string, bump: () => void) => {
        if (staleOnce.delete(kind)) bump()
    }
    let hook: Json = { configured: false, version: '0' }
    const mirrorOf = (repo: string) => (settings.mirrors[repo] ??= { configured: !!opts.settings && !opts.noMirrors, version: opts.settings && !opts.noMirrors ? '11' : '0' })

    // Every item as served: with `drift`, the fields DRIFT gives it, and a
    // slug (the name) so the notices can name its file.
    const served = (x: Json): Json => {
        // The trail names resources by slug: with `audit`, every item has one.
        if (!opts.drift) return opts.audit ? { slug: x.name, ...x } : x
        const drift = DRIFT[String(x.id)]
        return { slug: x.name, ...x, ...drift, ...(opts.driftHeld && drift?.deletionRefused ? { deletionRefused: false } : {}) }
    }
    // Pipelines and transformations as this fake stores them after a write
    // (enabled, version), by id; the fixtures themselves are never changed,
    // so one test's write is not the next one's starting point.
    const written = new Map<string, Json>()
    const stored = (x: Json): Json => written.get(String(x.id)) ?? x
    const write = (x: Json, change: Json): Json => {
        const next = { ...stored(x), ...change, version: String(Number(stored(x).version ?? 0) + 1) }
        written.set(String(x.id), next)
        return next
    }
    const staleEnabled = new Set(opts.enabledChangedMeanwhile ? ['pipeline', 'transformation'] : [])
    // Someone else's change: the version moves, nothing the Console sees else.
    const changedEnabledFirst = (kind: string, x: Json) => {
        if (staleEnabled.delete(kind)) write(x, {})
    }
    const livePipelines = () => [...PIPELINES, ...(opts.deleteRace ? [SCRATCH_PIPELINE] : [])].map(stored).map(served)
    const liveTransformations = () => TRANSFORMATIONS.map(stored).map(served)
    const anyPipeline = (id: unknown) => [...livePipelines(), ...[OLD_REST_PIPELINE, ARCHIVED_PIPELINE, POSTGRES_PIPELINE, POSTGRES_SPLIT_PIPELINE].map(stored)].find((p) => p.id === id)

    await page.addInitScript(() => {
        localStorage.setItem('ft_access_token', 'e2e-token')
        localStorage.setItem(
            'ft_user',
            JSON.stringify({ id: 'e2e', name: 'e2e', displayName: 'Test User', email: 'test@example.com', avatar: '', organization: 'smoke' }),
        )
        localStorage.setItem('ft_locale', 'en')
    })

    await page.route(`${API}/**`, async (route) => {
        const req = route.request()
        if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
        const path = new URL(req.url()).pathname

        if (path === '/.well-known/fairtier-workspace') {
            const capabilities: Json = { control_plane: false, rill: false, cube: false, duckflight: false, filedrop: false, google_oauth: false }
            if (opts.testable) capabilities.testable_source_types = opts.testable
            const doc: Json = { slug: 'demo', customer_domain: 'example.com', casdoor_issuer: '', casdoor_org: 'smoke', console_client_id: 'smoke-e2e', capabilities }
            if ((opts.bootstrapMcp ?? 'advertise') === 'advertise') {
                capabilities.mcp = !!opts.mcp
                if ((opts.bootstrapTokens ?? 'advertise') === 'advertise') capabilities.access_tokens = tokensServed
                if (opts.mcp) doc.mcp_url = opts.mcpUrl ?? `${API}/mcp`
                capabilities.mcp_oauth = !!opts.mcp && !!opts.mcpOAuthClients
                if (opts.mcp && opts.mcpOAuthClients) doc.mcp_oauth_clients = opts.mcpOAuthClients
            }
            if (opts.gitWeb) {
                doc.gitea_web_url = opts.gitWeb.url
                doc.gitea_owner = opts.gitWeb.owner
            }
            return ok(route, doc)
        }

        const rpc = path.replace(/^\/[a-z_]+\.v1\./, '')
        api.calls.push(rpc)
        let body: Json = {}
        try {
            body = (req.postDataJSON() as Json) ?? {}
        } catch {
            body = {}
        }
        ;(api.bodies[rpc] ??= []).push(body)

        // Without the token service the service is not mounted at all: the Go mux
        // answers a plain 404, which Connect clients read as Unimplemented.
        if (opts.noWorkflowService && rpc.startsWith('WorkflowService/')) {
            return route.fulfill({ status: 404, headers: { ...CORS, 'content-type': 'text/plain' }, body: '404 page not found\n' })
        }
        if (!tokensServed && rpc.startsWith('AccessTokenService/')) {
            return route.fulfill({ status: 404, headers: { ...CORS, 'content-type': 'text/plain' }, body: '404 page not found\n' })
        }
        if (opts.noSetEnabled && (rpc === 'PipelineService/SetPipelineEnabled' || rpc === 'TransformationService/SetTransformationEnabled')) {
            return route.fulfill({ status: 404, headers: { ...CORS, 'content-type': 'text/plain' }, body: '404 page not found\n' })
        }
        if (opts.members === 'legacy' && rpc.startsWith('MemberService/')) {
            return route.fulfill({ status: 404, headers: { ...CORS, 'content-type': 'text/plain' }, body: '404 page not found\n' })
        }

        switch (rpc) {
            case 'PipelineService/ListPipelines':
                return ok(route, { pipelines: body.archived ? (api.calls.includes('PipelineService/PurgePipeline') ? [] : [ARCHIVED_PIPELINE]) : livePipelines() })
            case 'PipelineService/PurgePipeline':
                // workspace-api asks the member directory, as WhoAmI does.
                if (opts.members === 'unavailable') return fail(route, 'unavailable', "the workspace's member list is unavailable")
                if (!opts.admin) return fail(route, 'permission_denied', 'only a workspace administrator can purge an archived pipeline')
                return ok(route, {})
            case 'MemberService/WhoAmI':
                return ok(route, {
                    subject: 'customer-acme/e2e',
                    displayName: 'E2E Person',
                    email: 'e2e@example.com',
                    ...(opts.members === 'unavailable'
                        ? { role: 'ROLE_UNKNOWN', unknownReason: 'unavailable' }
                        : { role: opts.admin ? 'ROLE_ADMIN' : 'ROLE_MEMBER' }),
                })
            case 'MachineService/GetMachineStatus':
                if (!opts.machine) break
                return ok(route, opts.machine)
            case 'TransformationService/ListTransformations':
                return ok(route, { transformations: liveTransformations() })
            case 'PipelineService/DeletePipeline': {
                if (opts.deleteRace && body.id === SCRATCH_PIPELINE.id) {
                    const late = 'late_loader'
                    if (!api.workflows.some((w) => w.name === late)) {
                        api.workflows.push({ id: '33333333-0000-4000-8000-0000000000aa', name: late, slug: 'late-loader', schedule: '', enabled: true, steps: [step('pipeline', SCRATCH_PIPELINE, 0)] })
                    }
                    return fail(route, 'failed_precondition', `used by workflow ${late}; remove it there first`, [], opts.legacyDependants ? [] : dependantsOf('pipeline', body.id, api.workflows))
                }
                return ok(route, {})
            }
            case 'PipelineService/ListPipelineDependants':
                if (opts.legacyDependants) break
                return ok(route, { dependants: dependantsOf('pipeline', body.id, api.workflows) })
            case 'TransformationService/ListTransformationDependants':
                if (opts.legacyDependants) break
                return ok(route, { dependants: dependantsOf('transformation', body.id, api.workflows) })
            case 'NotificationService/ListNotifications': {
                const notifications = opts.notifications ?? []
                return ok(route, { notifications, unreadCount: notifications.filter((n) => !n.read).length })
            }
            case 'PipelineService/GetPipeline': {
                const pipeline = anyPipeline(body.id)
                if (!pipeline) return fail(route, 'not_found', 'pipeline not found')
                return ok(route, {
                    pipeline,
                    recentRuns: PIPELINE_RUNS[String(pipeline.id)] ?? [],
                    ...(pipeline.id === POSTGRES_PIPELINE.id || pipeline.id === POSTGRES_SPLIT_PIPELINE.id ? { hasCredentials: true } : {}),
                })
            }
            case 'PipelineService/CreatePipeline':
                return refuseDisplayName(route, body.displayName) ?? ok(route, { pipeline: { id: '11111111-0000-4000-8000-0000000000ff', ...body } })
            case 'PipelineService/UpdatePipeline': {
                const pipeline = anyPipeline(body.id)
                if (!pipeline) return fail(route, 'not_found', 'pipeline not found')
                const refused = refuseDisplayName(route, body.displayName) ?? refuseVersion(route, body.expectedVersion, pipeline, 'pipeline')
                if (refused) return refused
                // enabled is a plain bool: absent in the JSON means false.
                const saved = write(pipeline, { enabled: !!body.enabled })
                return ok(route, { pipeline: { ...body, enabled: saved.enabled, version: saved.version } })
            }
            case 'PipelineService/SetPipelineEnabled': {
                const pipeline = livePipelines().find((x) => x.id === body.id)
                if (!pipeline) return fail(route, 'not_found', 'pipeline not found')
                changedEnabledFirst('pipeline', pipeline)
                const refused = refuseVersion(route, body.expectedVersion, stored(pipeline), 'pipeline')
                if (refused) return refused
                return ok(route, { pipeline: served(write(pipeline, { enabled: !!body.enabled })) })
            }
            // The worker answers at once: the first poll finds it done.
            case 'PipelineService/TestSourceConnection':
                return ok(route, { test: { id: 'st-1', sourceType: body.sourceType, status: 'pending' } })
            case 'PipelineService/GetSourceTest':
                return ok(route, {
                    test: { id: body.id, status: 'success', message: 'Connected. All 2 configured table(s) found', details: ['orders: found', 'customers: found'] },
                })
            case 'TransformationService/GetTransformation': {
                const transformation = liveTransformations().find((x) => x.id === body.id)
                if (!transformation) return fail(route, 'not_found', 'transformation not found')
                return ok(route, { transformation, recentRuns: [] })
            }
            case 'TransformationService/CreateTransformation':
                return refuseDisplayName(route, body.displayName) ?? ok(route, { transformation: { id: '22222222-0000-4000-8000-0000000000ff', ...body } })
            case 'TransformationService/UpdateTransformation': {
                const transformation = liveTransformations().find((x) => x.id === body.id)
                if (!transformation) return fail(route, 'not_found', 'transformation not found')
                const refused = refuseDisplayName(route, body.displayName) ?? refuseVersion(route, body.expectedVersion, transformation, 'transformation')
                if (refused) return refused
                const saved = write(transformation, { enabled: !!body.enabled })
                // The request wraps the list in SchemaList; the message is a plain list.
                const { schemas, ...rest } = body as Json & { schemas?: { names?: string[] } }
                return ok(route, { transformation: { ...rest, enabled: saved.enabled, version: saved.version, schemas: schemas?.names ?? [] } })
            }
            case 'TransformationService/SetTransformationEnabled': {
                // The flag alone: no name is sent, so none is checked.
                const transformation = liveTransformations().find((x) => x.id === body.id)
                if (!transformation) return fail(route, 'not_found', 'transformation not found')
                changedEnabledFirst('transformation', transformation)
                const refused = refuseVersion(route, body.expectedVersion, stored(transformation), 'transformation')
                if (refused) return refused
                return ok(route, { transformation: served(write(transformation, { enabled: !!body.enabled })) })
            }
            case 'BoxRepoService/ListFiles': {
                const repoFiles = repoFilesOf(String(body.repo))
                const files = Object.keys(repoFiles).map((path) => ({ path, sha: `sha-${path}` }))
                return ok(route, { files })
            }
            case 'BoxRepoService/ListFileHistory': {
                if (repoFilesOf(String(body.repo))[String(body.path)] === undefined) return ok(route, { commits: [] })
                return ok(route, { commits: [{ sha: 'c0ffee0123456789c0ffee0123456789c0ffee01', message: 'Edit in git', authorName: 'Someone', date: ago(30) }] })
            }
            case 'BoxRepoService/GetFile': {
                const content = repoFilesOf(String(body.repo))[String(body.path)]
                if (content === undefined) return fail(route, 'not_found', 'file not found')
                return ok(route, { content, sha: `sha-${String(body.path)}` })
            }
            case 'BoxRepoService/PutFile':
                await opts.putFileGate
                return ok(route, { sha: 'e2e-sha', commitSha: PUT_COMMIT })
            case 'DashboardService/GetChangeStatus': {
                const script = opts.changeStatus ?? [{ state: 'CHANGE_STATE_LOADED' }]
                if (script === 'unimplemented') break
                const n = api.bodies[rpc]!.length - 1
                const answer = script[Math.min(n, script.length - 1)]!
                const files = ((body.files as Json[] | undefined) ?? []).map((f) => ({ path: f.path, sha: f.sha, ...answer }))
                return ok(route, { state: answer.state, files })
            }
            case 'DemoService/GetDemoStatus':
                return ok(route, { status: { available: false } })

            case 'WorkflowService/ListWorkflows': {
                // The worker takes a moment to stop a run (a poll of the open
                // row's runs finds it stopped at once): the row shows
                // Cancelling… first.
                for (const run of [...stopping]) {
                    if (Date.now() - Date.parse(String(run.cancelRequestedAt)) < 2000) continue
                    stopping.delete(run)
                    stopRun(api, run)
                }
                const workflows = api.workflows.map((w) => {
                    if (opts.noLastRunId) return served(w)
                    const latest = (api.runs[String(w.id)] ?? [])[0]
                    return served({ ...w, lastRunId: latest?.id ?? '', lastRunCancelRequestedAt: latest?.cancelRequestedAt ?? '' })
                })
                return held(rpc, route, { workflows: JSON.parse(JSON.stringify(workflows)) as Json[] })
            }

            case 'WorkflowService/ListWorkflowRuns': {
                const all = api.runs[String(body.workflowId)] ?? []
                // The worker has acted on the cancels asked for since.
                for (const run of all) if (stopping.delete(run)) stopRun(api, run)
                const start = body.pageToken ? Number(body.pageToken) : 0
                const size = Number(body.pageSize) || 20
                const slice = all.slice(start, start + size)
                const next = start + size < all.length ? String(start + size) : ''
                // A copy: a held answer keeps the state it was read in.
                return held(rpc, route, { runs: JSON.parse(JSON.stringify(slice)) as Json[], nextPageToken: next })
            }

            case 'WorkflowService/CreateWorkflow':
            case 'WorkflowService/UpdateWorkflow': {
                const refused = refuseDisplayName(route, body.displayName)
                if (refused) return refused
                const name = String(body.name ?? '').trim()
                const steps = (body.steps as Json[] | undefined) ?? []
                if (api.workflows.some((w) => w.name === name && w.id !== body.id)) {
                    return fail(route, 'already_exists', `a workflow named "${name}" already exists`)
                }
                if (name === 'invalid') {
                    return fail(route, 'invalid_argument', 'steps[0].ref_id: pipeline not found', [
                        { field: 'steps[0].ref_id', description: 'pipeline not found' },
                    ])
                }
                const named = steps.map((s, i) => {
                    const list = s.kind === 'pipeline' ? PIPELINES : TRANSFORMATIONS
                    return { ...s, position: i, name: list.find((x) => x.id === s.refId)?.name ?? '' }
                })
                const existing = api.workflows.find((w) => w.id === body.id)
                const wf: Json = {
                    ...(existing ?? { id: `33333333-0000-4000-8000-${String(api.workflows.length + 1).padStart(12, '0')}`, enabled: true, slug: String(body.slug || name.toLowerCase().replace(/[^a-z0-9]+/g, '-')) }),
                    name,
                    displayName: name,
                    description: body.description ?? '',
                    schedule: body.schedule ?? '',
                    // Optional on create: absent means enabled.
                    enabled: existing ? !!body.enabled : body.enabled !== false,
                    steps: named,
                }
                if (existing) api.workflows.splice(api.workflows.indexOf(existing), 1, wf)
                else api.workflows.push(wf)
                api.runs[String(wf.id)] ??= []
                return ok(route, { workflow: wf })
            }

            case 'WorkflowService/SetWorkflowEnabled': {
                if (opts.legacyWorkflows) break
                const wf = api.workflows.find((w) => w.id === body.id)
                if (!wf) return fail(route, 'not_found', 'workflow not found')
                if (changedMeanwhile) {
                    changedMeanwhile = false
                    wf.version = '6'
                }
                if (body.expectedVersion && body.expectedVersion !== wf.version) return failStale(route, String(wf.version), 'workflow')
                wf.enabled = !!body.enabled
                if (wf.version) wf.version = String(Number(wf.version) + 1)
                return ok(route, { workflow: wf })
            }

            case 'WorkflowService/TriggerWorkflow': {
                const wf = api.workflows.find((w) => w.id === body.id)
                if (!wf) return fail(route, 'not_found', 'workflow not found')
                const run = { id: `run-manual-${api.calls.length}`, workflowId: wf.id, status: 'pending', trigger: 'manual', createdAt: new Date().toISOString(), stepRuns: [] }
                ;(api.runs[String(wf.id)] ??= []).unshift(run)
                wf.lastRunStatus = 'pending'
                wf.lastRunAt = run.createdAt
                wf.lastRunWarnedSteps = 0
                wf.lastRunWarningCodes = []
                return ok(route, { run })
            }

            // A pending run is cancelled at once; a running one is marked, and
            // the "worker" stops it before the next ListWorkflowRuns answers.
            case 'WorkflowService/CancelWorkflowRun': {
                if (opts.cancelUnimplemented) break
                const run = (api.runs[String(body.workflowId)] ?? []).find((r) => r.id === body.runId)
                if (!run) return fail(route, 'not_found', 'workflow run not found')
                if (opts.cancelTooLate || !['pending', 'running'].includes(String(run.status))) {
                    return fail(route, 'failed_precondition', `workflow run ${String(body.runId)} has already finished (${String(run.status)})`)
                }
                run.cancelRequestedAt ||= new Date().toISOString()
                if (run.status === 'pending') {
                    run.status = 'cancelled'
                    run.completedAt = run.cancelRequestedAt
                    const wf = api.workflows.find((w) => w.id === body.workflowId)
                    if (wf && (api.runs[String(wf.id)] ?? [])[0] === run) wf.lastRunStatus = 'cancelled'
                } else {
                    stopping.add(run)
                }
                return ok(route, { run })
            }

            // The run a step produced, by id: any pipeline run this fake
            // knows, recent or one a workflow step names.
            case 'PipelineService/GetPipelineRun': {
                const run = Object.values(PIPELINE_RUNS).flat().find((r) => r.id === body.id) ?? stepRunAsRun(api.runs, 'pipeline', String(body.id))
                if (!run) return fail(route, 'not_found', 'pipeline run not found')
                return ok(route, { run })
            }
            case 'TransformationService/GetTransformationRun': {
                const run = stepRunAsRun(api.runs, 'transformation', String(body.id))
                if (!run) return fail(route, 'not_found', 'transformation run not found')
                return ok(route, { run })
            }

            case 'WorkflowService/DeleteWorkflow':
                api.workflows = api.workflows.filter((w) => w.id !== body.id)
                return ok(route, {})

            case 'AccessTokenService/ListAccessTokens':
                return ok(route, { tokens: api.tokens, canAdminister: !!opts.admin })

            case 'AccessTokenService/ListWorkspaceAccessTokens':
                if (!opts.admin) return fail(route, 'permission_denied', "only a workspace administrator can manage other people's access tokens")
                return ok(route, { tokens: [...api.tokens.map((t) => ({ ...t, owner: 'u-me', ownerName: 'Me' })), ...api.others] })

            case 'AccessTokenService/RevokeWorkspaceAccessToken': {
                if (!opts.admin) return fail(route, 'permission_denied', "only a workspace administrator can manage other people's access tokens")
                const tok = [...api.tokens, ...api.others].find((x) => x.id === body.id)
                if (!tok) return fail(route, 'not_found', 'access token not found')
                if (!tok.revokedAt) {
                    tok.revokedAt = new Date().toISOString()
                    tok.revokedReason = 'REVOKE_REASON_ADMIN'
                }
                return ok(route, {})
            }

            case 'AccessTokenService/CreateAccessToken': {
                const name = String(body.name ?? '').trim()
                if (name === 'taken') {
                    return fail(route, 'invalid_argument', 'name: pick another name', [{ field: 'name', description: 'pick another name' }])
                }
                const token: Json = {
                    id: `tok-${api.tokens.length + 1}`,
                    name,
                    prefix: NEW_SECRET.slice(0, 12),
                    scopes: (body.scopes as string[] | undefined) ?? [],
                    createdAt: new Date().toISOString(),
                    expiresAt: inDays(Number(body.expiresInDays) || 90),
                }
                api.tokens.unshift(token)
                return ok(route, { token, secret: NEW_SECRET })
            }

            case 'AccessTokenService/CreateWorkspaceAccessToken': {
                if (!opts.admin) return fail(route, 'permission_denied', "only a workspace administrator can manage other people's access tokens")
                const token: Json = {
                    id: `tok-w${api.others.length + 1}`,
                    name: String(body.name ?? '').trim(),
                    prefix: NEW_SECRET.slice(0, 12),
                    scopes: (body.scopes as string[] | undefined) ?? [],
                    createdAt: new Date().toISOString(),
                    expiresAt: inDays(Number(body.expiresInDays) || 90),
                    ownerKind: 'ACCESS_TOKEN_OWNER_WORKSPACE',
                    owner: 'u-me',
                    ownerName: 'Me',
                }
                api.others.unshift(token)
                return ok(route, { token, secret: NEW_SECRET })
            }

            case 'WarehouseService/ListWarehouses':
                return ok(route, { warehouses: api.warehouses })

            case 'WarehouseService/CreateWarehouse': {
                const refusedName = refuseDisplayName(route, body.displayName)
                if (refusedName) return refusedName
                // As workspace-api: the slug given (`name` for older
                // clients), else derived from the display name and made free.
                const display = String(body.displayName ?? '').trim()
                let slug = String(body.slug || body.name || '')
                if (slug && api.warehouses.some((w) => w.slug === slug)) return fail(route, 'already_exists', `warehouse "${slug}" already exists`)
                if (!slug) {
                    const base = display.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'warehouse'
                    slug = base
                    for (let n = 2; api.warehouses.some((w) => w.slug === slug); n++) slug = `${base}-${n}`
                }
                const wh: Json = { id: `wh-${slug}`, name: slug, slug, displayName: display || slug }
                api.warehouses.push(wh)
                return ok(route, { warehouse: wh })
            }

            case 'WarehouseService/UpdateWarehouse': {
                const wh = api.warehouses.find((w) => w.id === body.id)
                if (!wh) return fail(route, 'not_found', 'warehouse not found')
                if (body.slug && body.slug !== wh.slug) return fail(route, 'invalid_argument', 'the slug of a warehouse cannot be changed')
                const refused = refuseDisplayName(route, body.displayName)
                if (refused) return refused
                // Empty keeps the current one, as workspace-api does.
                wh.displayName = String(body.displayName ?? '').trim() || wh.displayName
                return ok(route, { warehouse: wh })
            }

            case 'ConnectionService/ListConnections':
                return ok(route, { connections: api.connections })

            case 'ConnectionService/UpdateConnection': {
                const c = api.connections.find((x) => x.id === body.id)
                if (!c) return fail(route, 'not_found', 'connection not found')
                if (body.slug && body.slug !== c.slug) return fail(route, 'invalid_argument', 'the slug of a connection cannot be changed')
                const refused = refuseDisplayName(route, body.displayName)
                if (refused) return refused
                const display = String(body.displayName ?? '').trim()
                if (api.connections.some((x) => x !== c && x.displayName === display)) return fail(route, 'already_exists', 'a connection with this name already exists')
                c.displayName = display
                c.name = display
                return ok(route, { connection: c })
            }

            case 'LakekeeperUserService/ListUsers':
                if (!opts.settings) break
                return ok(route, { users: settings.users })
            case 'LakekeeperUserService/RotateUserSecret': {
                if (!opts.settings) break
                {
                    const refused = refuseServiceAccountChange(route)
                    if (refused) return refused
                }
                const u = settings.users.find((x) => x.id === body.userId)
                if (!u) return fail(route, 'not_found', 'service account not found')
                changedFirst('user-rotate', () => (u.version = '9'))
                if (body.expectedVersion !== u.version) return failStale(route, u.version, 'service_account')
                u.version = String(Number(u.version) + 10)
                return ok(route, { user: u, clientId: u.clientId, clientSecret: 'rotated-secret-' + u.version })
            }
            case 'LakekeeperUserService/AddUser': {
                if (!opts.settings) break
                const refused = refuseServiceAccountChange(route)
                if (refused) return refused
                // Slow enough that a second Enter lands while it is under way.
                await new Promise((r) => setTimeout(r, 400))
                const name = String(body.name)
                const u = { id: 'sa-' + name, name, role: String(body.role), warehouse: String(body.warehouseName), clientId: name, version: '1' }
                settings.users.push(u)
                return ok(route, { user: u, clientId: u.clientId, clientSecret: 'new-secret-' + name })
            }
            case 'LakekeeperUserService/RemoveUser': {
                if (!opts.settings) break
                {
                    const refused = refuseServiceAccountChange(route)
                    if (refused) return refused
                }
                const u = settings.users.find((x) => x.id === body.userId)
                if (!u) return fail(route, 'not_found', 'service account not found')
                changedFirst('user', () => (u.version = '8'))
                if (body.expectedVersion && body.expectedVersion !== u.version) return failStale(route, u.version, 'service_account')
                settings.users = settings.users.filter((x) => x !== u)
                return ok(route, {})
            }
            case 'AlertWebhookService/GetAlertWebhook':
                if (!opts.alertWebhook) break
                return ok(route, hook)
            case 'AlertWebhookService/SetAlertWebhook': {
                if (!opts.alertWebhook) break
                if (!opts.admin) return fail(route, 'permission_denied', 'only a workspace administrator can change or test the failure webhook')
                if (body.expectedVersion !== hook.version) return failStale(route, String(hook.version), 'alert_webhook')
                const origin = new URL(String(body.url)).origin
                hook = { configured: true, urlOrigin: origin, urlFingerprint: 'fp', version: String(Number(hook.version) + 5), updatedAt: new Date(now).toISOString() }
                return ok(route, { webhook: hook })
            }
            case 'AlertWebhookService/DeleteAlertWebhook':
                if (!opts.alertWebhook) break
                if (!opts.admin) return fail(route, 'permission_denied', 'only a workspace administrator can change or test the failure webhook')
                if (body.expectedVersion !== hook.version) return failStale(route, String(hook.version), 'alert_webhook')
                hook = { configured: false, version: '0' }
                return ok(route, {})
            case 'AlertWebhookService/TestAlertWebhook':
                if (!opts.alertWebhook) break
                if (!opts.admin) return fail(route, 'permission_denied', 'only a workspace administrator can change or test the failure webhook')
                return ok(route, opts.alertWebhookTest ?? { delivered: true, httpStatus: 200 })
            case 'OAuthClientService/GetOAuthClient':
                if (!opts.settings) break
                return ok(route, { ...settings.oauth, redirectUri: `${API}/oauth/google/callback`, requiredScopes: [], flowAvailable: settings.oauth.configured })
            case 'OAuthClientService/DeleteOAuthClient': {
                if (!opts.settings) break
                changedFirst('oauth', () => (settings.oauth.version = '4'))
                if (body.expectedVersion && body.expectedVersion !== settings.oauth.version) return failStale(route, settings.oauth.version, 'oauth_client')
                settings.oauth = { configured: false, clientId: '', version: '0' }
                return ok(route, {})
            }
            case 'OAuthClientService/SetOAuthClient': {
                if (!opts.settings) break
                changedFirst('oauth-set', () => (settings.oauth.version = String(Number(settings.oauth.version) + 1)))
                if (body.expectedVersion && body.expectedVersion !== settings.oauth.version) return failStale(route, settings.oauth.version, 'oauth_client')
                settings.oauth = { configured: true, clientId: String(body.clientId), version: String(Number(settings.oauth.version) + 10) }
                return ok(route, { client: { ...settings.oauth } })
            }
            case 'BoxRepoService/SetPushMirror': {
                if (!opts.settings) break
                const m = mirrorOf(String(body.repo))
                if (body.expectedVersion && body.expectedVersion !== m.version) return failStale(route, m.version, 'push_mirror')
                settings.mirrors[String(body.repo)] = { configured: true, version: String(Number(m.version) + 10) }
                return ok(route, { mirror: { configured: true, version: settings.mirrors[String(body.repo)]!.version } })
            }
            case 'BoxRepoService/GetPushMirror': {
                if (!opts.settings) break
                const m = mirrorOf(String(body.repo))
                return ok(route, m.configured ? { configured: true, remoteUrl: `https://git.example.com/acme/${String(body.repo)}.git`, version: m.version } : { version: '0' })
            }
            case 'BoxRepoService/DeletePushMirror': {
                if (!opts.settings) break
                const m = mirrorOf(String(body.repo))
                changedFirst('mirror', () => (m.version = '12'))
                if (body.expectedVersion && body.expectedVersion !== m.version) return failStale(route, m.version, 'push_mirror')
                settings.mirrors[String(body.repo)] = { configured: false, version: '0' }
                return ok(route, {})
            }

            case 'AuditService/ListAuditEvents': {
                if (!opts.audit) break
                if (opts.audit === 'denied') return fail(route, 'permission_denied', 'not a member of this workspace')
                if (opts.audit === 'unavailable') return fail(route, 'unavailable', "the workspace's member list is unavailable")
                const all = opts.audit === true ? auditEvents() : opts.audit
                const own = new Set(api.tokens.map((x) => String(x.id)))
                const str = (v: unknown) => (typeof v === 'string' ? v : '')
                const cats = (body.categories as string[] | undefined) ?? []
                const since = str(body.since) ? new Date(str(body.since)).getTime() : -Infinity
                const until = str(body.until) ? new Date(str(body.until)).getTime() : Infinity
                const matching = all.filter((e) => {
                    const actor = (e.actor ?? {}) as Json
                    const res = (e.resource ?? {}) as Json
                    const visible = opts.admin || e.category === 'change' || e.category === 'system' || actor.id === ME || own.has(str(actor.credentialId))
                    const at = new Date(str(e.occurredAt)).getTime()
                    return (
                        visible &&
                        (!str(body.resourceKind) || res.kind === body.resourceKind) &&
                        (!str(body.resourceName) || res.name === body.resourceName) &&
                        (!str(body.resourceUid) || res.uid === body.resourceUid) &&
                        (!str(body.actorId) || actor.id === body.actorId) &&
                        (!str(body.credentialId) || actor.credentialId === body.credentialId) &&
                        (!cats.length || cats.includes(str(e.category))) &&
                        at >= since &&
                        at < until
                    )
                })
                const size = Math.min(Number(body.pageSize) || 50, 200)
                const start = str(body.pageToken) ? Number(atob(str(body.pageToken))) : 0
                const page = matching.slice(start, start + size)
                const next = start + size < matching.length ? btoa(String(start + size)) : ''
                return ok(route, { events: page, ...(next ? { nextPageToken: next } : {}) })
            }

            case 'AccessTokenService/RevokeAccessToken': {
                const tok = api.tokens.find((x) => x.id === body.id)
                if (!tok) return fail(route, 'not_found', 'access token not found')
                tok.revokedAt ??= new Date().toISOString()
                return ok(route, {})
            }
        }
        return fail(route, 'unimplemented', `${rpc} is not faked`)
    })

    return api

    function repoFilesOf(repo: string): Record<string, string> {
        if (repo === 'rill') return opts.rillFiles ?? {}
        if (repo === 'transformations' && opts.drift) return DRIFT_FILES
        return {}
    }
}
