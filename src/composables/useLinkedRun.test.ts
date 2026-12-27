import { beforeEach, describe, expect, test } from 'bun:test'
import { Code, ConnectError } from '@connectrpc/connect'
import { useLinkedRun, type LinkedRun } from './useLinkedRun'
import { useToast } from './useToast'

interface Run extends LinkedRun {
    ownerId: string
}

const run = (id: string, min: number, ownerId = 'p1'): Run => ({ id, ownerId, startedAt: new Date(Date.UTC(2026, 11, 27, 10, min)).toISOString() })

function linked(runId: string, fetch: (id: string) => Promise<Run | undefined>) {
    const fetched: string[] = []
    const l = useLinkedRun<Run>({
        runId: () => current.id || runId,
        fetch: (id) => {
            fetched.push(id)
            return fetch(id)
        },
        belongsTo: (r, owner) => r.ownerId === owner,
        notFoundText: () => 'not found',
        failedText: () => 'failed',
    })
    return { ...l, fetched }
}

const toast = useToast()
// What the URL names now, when a test moves it during a lookup.
const current = { id: '' }
beforeEach(() => {
    toast.toasts.value = []
    current.id = ''
})

describe('useLinkedRun.place', () => {
    const recent = [run('c', 30), run('b', 20)]

    test('no linked run, or one already listed: no lookup', async () => {
        const none = linked('', async () => run('x', 0))
        expect(await none.place(() => recent, 'p1')).toBe(recent)
        const listed = linked('b', async () => run('x', 0))
        expect(await listed.place(() => recent, 'p1')).toBe(recent)
        expect([...none.fetched, ...listed.fetched]).toEqual([])
    })

    test('an older run is fetched by id and placed by its start', async () => {
        const l = linked('a', async () => run('a', 10))
        expect((await l.place(() => recent, 'p1')).map((r) => r.id)).toEqual(['c', 'b', 'a'])
        expect(l.fetched).toEqual(['a'])
        expect(toast.toasts.value).toEqual([])
    })

    test("another owner's run is not shown, and it says so", async () => {
        const l = linked('a', async () => run('a', 10, 'p2'))
        expect(await l.place(() => recent, 'p1')).toBe(recent)
        expect(toast.toasts.value.map((x) => x.message)).toEqual(['not found'])
    })

    test('a missing run says so; an API without the lookup stays quiet', async () => {
        const missing = linked('a', async () => {
            throw new ConnectError('run not found', Code.NotFound)
        })
        expect(await missing.place(() => recent, 'p1')).toBe(recent)
        const old = linked('a', async () => {
            throw new ConnectError('not implemented', Code.Unimplemented)
        })
        expect(await old.place(() => recent, 'p1')).toBe(recent)
        expect(toast.toasts.value.map((x) => x.message)).toEqual(['not found'])
    })

    test('a lookup superseded by another link changes nothing and says nothing', async () => {
        const l = linked('a', async () => {
            current.id = 'b'
            return run('a', 10)
        })
        expect(await l.place(() => recent, 'p1')).toBe(recent)
        const gone = linked('a', async () => {
            current.id = 'b'
            throw new ConnectError('run not found', Code.NotFound)
        })
        expect(await gone.place(() => recent, 'p1')).toBe(recent)
        expect(toast.toasts.value).toEqual([])
    })

    test('the run is added to the list as it is when the answer comes', async () => {
        let shown = recent
        const l = linked('a', async () => {
            shown = [run('d', 40), ...recent]
            return run('a', 10)
        })
        expect((await l.place(() => shown, 'p1')).map((r) => r.id)).toEqual(['d', 'c', 'b', 'a'])
    })

    test('another failure shows the server text', async () => {
        const l = linked('a', async () => {
            throw new ConnectError('database is down', Code.Unavailable)
        })
        expect(await l.place(() => recent, 'p1')).toBe(recent)
        expect(toast.toasts.value.map((x) => x.message)).toEqual(['database is down'])
    })
})
