import { describe, expect, test } from 'bun:test'
import { Code, ConnectError } from '@connectrpc/connect'
import activity from '../i18n/locales/views/activity'
import {
    VERBS,
    actionVerb,
    emptyFilter,
    filterFromQuery,
    filterToQuery,
    formatSize,
    fromGit,
    isCalendarDay,
    listRequest,
    matchesOutcome,
    mcpTool,
    outcomeTone,
    refName,
    refusalOf,
    resourceRoute,
    sameResource,
    shortSha,
    timeBounds,
    trailShownAfter,
} from './audit'

describe('the filter in the URL', () => {
    test('a plain page has no query, and a set filter round-trips', () => {
        expect(filterToQuery(emptyFilter())).toEqual({})
        const q = { category: 'change', kind: 'pipeline', resource: 'orders', actor: 'u-1', credential: 'tok-1', outcome: 'denied', range: '7d' }
        expect(filterToQuery(filterFromQuery(q))).toEqual(q)
    })

    test('values the page does not offer are dropped, not sent', () => {
        const f = filterFromQuery({ category: 'everything', outcome: 'meh', range: 'forever', from: '2026-01-01' })
        expect(f.category).toBe('')
        expect(f.outcome).toBe('')
        expect(f.range).toBe('all')
        // Dates only travel with the custom range.
        expect(f.from).toBe('')
    })

    test('a custom range keeps its dates, and only well-formed ones', () => {
        const f = filterFromQuery({ range: 'custom', from: '2026-12-01', to: 'yesterday' })
        expect(f.from).toBe('2026-12-01')
        expect(f.to).toBe('')
        expect(filterToQuery(f)).toEqual({ range: 'custom', from: '2026-12-01' })
    })

    test('a repeated query parameter reads as its first value', () => {
        expect(filterFromQuery({ kind: ['pipeline', 'workflow'] }).kind).toBe('pipeline')
    })
})

describe('the request a filter sends', () => {
    const now = Date.UTC(2026, 11, 27, 12, 0, 0)

    test('a preset window is since now minus the window, no until', () => {
        expect(timeBounds({ ...emptyFilter(), range: '24h' }, now)).toEqual({ since: '2026-12-26T12:00:00.000Z', until: '' })
        expect(timeBounds(emptyFilter(), now)).toEqual({ since: '', until: '' })
    })

    test('a custom "to" day is included: until is the next day', () => {
        const { since, until } = timeBounds({ ...emptyFilter(), range: 'custom', from: '2026-12-01', to: '2026-12-02' }, now)
        expect(new Date(since).getTime()).toBe(new Date(2026, 11, 1).getTime())
        expect(new Date(until).getTime()).toBe(new Date(2026, 11, 3).getTime())
    })

    test('a day the month does not have is refused, not rolled over', () => {
        const f = filterFromQuery({ range: 'custom', from: '2026-02-31', to: '2026-13-01' })
        expect(f.from).toBe('')
        expect(f.to).toBe('')
        expect(filterFromQuery({ range: 'custom', from: '2028-02-29' }).from).toBe('2028-02-29')
        expect(isCalendarDay('2027-02-29')).toBe(false)
        // Typed into the filter rather than read from the URL: no bound at all.
        expect(timeBounds({ ...emptyFilter(), range: 'custom', from: '2026-02-31', to: '2026-04-31' }, now)).toEqual({ since: '', until: '' })
    })

    test('the outcome is not a request field; the category is a one-item list', () => {
        const req = listRequest({ ...emptyFilter(), category: 'access', outcome: 'failed', resource: ' orders ' }, now)
        expect(req).toEqual({ resourceKind: '', resourceName: 'orders', actorId: '', credentialId: '', categories: ['access'], since: '', until: '' })
        expect('outcome' in req).toBe(false)
    })

    test('matchesOutcome: none set matches everything', () => {
        expect(matchesOutcome('ok', '')).toBe(true)
        expect(matchesOutcome('ok', 'denied')).toBe(false)
        expect(matchesOutcome('denied', 'denied')).toBe(true)
    })
})

describe('a refused list', () => {
    test('maps to what the page says', () => {
        expect(refusalOf(new ConnectError('', Code.Unimplemented))).toBe('unserved')
        expect(refusalOf(new ConnectError('', Code.PermissionDenied))).toBe('denied')
        expect(refusalOf(new ConnectError('', Code.NotFound))).toBe('denied')
        expect(refusalOf(new ConnectError('', Code.Unavailable))).toBe('unavailable')
        expect(refusalOf(new ConnectError('', Code.Internal))).toBe('error')
        expect(refusalOf(new Error('network'))).toBe('error')
    })
})

describe('how an event reads', () => {
    test('verbs this build knows, and the action itself otherwise', () => {
        expect(actionVerb('pipeline.update')).toBe('update')
        expect(actionVerb('git.adopt')).toBe('adopt')
        expect(actionVerb('workflow.cancel_run')).toBe('cancel_run')
        expect(actionVerb('demo.seed_file')).toBe('seed_file')
        expect(actionVerb('demo.prune_file')).toBe('prune_file')
        expect(actionVerb('access_token.create_workspace')).toBe('create_workspace')
        expect(actionVerb('something.brand_new')).toBeNull()
    })

    test('every verb this build knows has a label in both languages', () => {
        const en = activity.en.activityUi.verb as Record<string, string>
        const cs = activity.cs.activityUi.verb as Record<string, string>
        for (const v of VERBS) {
            expect(en[v]).toBeTruthy()
            expect(cs[v]).toBeTruthy()
        }
    })

    test('an MCP call names its tool', () => {
        expect(mcpTool('mcp.run_query', '')).toBe('run_query')
        expect(mcpTool('mcp.run_query', 'run_query')).toBe('run_query')
        expect(mcpTool('pipeline.update', '')).toBe('')
    })

    test('outcomes have a tone; a newer one is muted', () => {
        expect(outcomeTone('ok')).toBe('ok')
        expect(outcomeTone('denied')).toBe('err')
        expect(outcomeTone('unknown')).toBe('warn')
        expect(outcomeTone('later')).toBe('muted')
    })

    test('a resource links to the page that shows it, by id', () => {
        expect(resourceRoute('pipeline', 'p-1')).toEqual({ name: 'pipelines', query: { pipeline: 'p-1' } })
        expect(resourceRoute('workflow', 'w-1')).toEqual({ name: 'workflows', query: { workflow: 'w-1' } })
        // No id (an edit pushed to git that named the file only): no link.
        expect(resourceRoute('pipeline', '')).toBeNull()
        expect(resourceRoute('repo_file', 'x')).toBeNull()
        expect(resourceRoute('connection', '')).toEqual({ name: 'integrations' })
    })

    test('git events, commit and size forms', () => {
        expect(fromGit({ actor: { kind: 'git', client: 'git' } })).toBe(true)
        expect(fromGit({ actor: { kind: 'person', client: 'console' } })).toBe(false)
        expect(shortSha('0123456789abcdef0123456789abcdef01234567')).toBe('01234567')
        expect(formatSize(512)).toBe('512 B')
        expect(formatSize(1536)).toBe('1.5 KB')
        expect(refName('refs/heads/main')).toBe('main')
        expect(refName('refs/tags/v1')).toBe('v1')
        expect(refName('refs/pull/1/head')).toBe('refs/pull/1/head')
    })
})

describe("a resource's own events", () => {
    test('an event carrying a uid must carry this one; one without is kept by its slug', () => {
        expect(sameResource({ resource: { uid: 'p-1' } }, 'p-1')).toBe(true)
        expect(sameResource({ resource: { uid: 'p-2' } }, 'p-1')).toBe(false)
        expect(sameResource({ resource: { uid: '' } }, 'p-1')).toBe(true)
        expect(sameResource({}, 'p-1')).toBe(true)
        expect(sameResource({ resource: { uid: 'p-2' } }, '')).toBe(true)
    })
})

describe('the clock buttons', () => {
    test('stay away from an API without the trail and from a caller it refuses', () => {
        expect(trailShownAfter(null)).toBe(true)
        expect(trailShownAfter(new ConnectError('', Code.Unimplemented))).toBe(false)
        expect(trailShownAfter(new ConnectError('', Code.PermissionDenied))).toBe(false)
        // Worth another try: the section says so.
        expect(trailShownAfter(new ConnectError('', Code.Unavailable))).toBe(true)
    })
})
