import { describe, expect, test } from 'bun:test'
import { effectScope, watch } from 'vue'
import { create } from '@bufbuild/protobuf'
import { Code, ConnectError, type CallOptions } from '@connectrpc/connect'
import {
    ChangeState,
    GetChangeStatusResponseSchema,
    Target,
    type GetChangeStatusResponse,
} from '../api/gen/dashboard_pb.js'
import { MAX_CHECK_MS, statusFromResponse, useRillFileStatus, type ChangeStatusClient } from './useRillFileStatus'

const FILE = { path: 'metrics/orders.yaml', sha: 'blob1', commitSha: 'commit1' }

function resp(state: ChangeState, extra: Record<string, unknown> = {}): GetChangeStatusResponse {
    return create(GetChangeStatusResponseSchema, {
        state,
        files: [{ path: FILE.path, sha: FILE.sha, state, ...extra }],
    })
}

type Answer = GetChangeStatusResponse | Error | (() => Promise<GetChangeStatusResponse>)

// A fake client that answers from a script, and a clock that only moves when
// the composable sleeps or a call "takes" time.
function harness(answers: Answer[], callMs = 20_000) {
    let clock = 0
    const requests: { waitSeconds?: number; target?: Target; commitSha?: string; files?: unknown }[] = []
    const signals: (AbortSignal | undefined)[] = []
    const client: ChangeStatusClient = {
        async getChangeStatus(req, options?: CallOptions) {
            requests.push(req)
            signals.push(options?.signal)
            // The last answer repeats.
            const a = answers.length > 1 ? answers.shift() : answers[0]
            if (a === undefined) throw new Error('script ran out')
            if (typeof a === 'function') return a()
            clock += callMs
            if (a instanceof Error) throw a
            return a
        },
    }
    const sleeps: number[] = []
    const s = useRillFileStatus({
        client,
        now: () => clock,
        sleep: async (ms) => {
            sleeps.push(ms)
            clock += ms
        },
    })
    return { ...s, requests, signals, sleeps, elapsed: () => clock }
}

describe('useRillFileStatus', () => {
    test('asks the editor instance about the saved blob and stops at LOADED', async () => {
        const h = harness([resp(ChangeState.PENDING_SYNC), resp(ChangeState.RECONCILING), resp(ChangeState.LOADED)])
        await h.check(FILE)
        expect(h.status.value.kind).toBe('loaded')
        expect(h.status.value.done).toBe(true)
        expect(h.requests).toHaveLength(3)
        expect(h.requests[0]).toMatchObject({
            commitSha: 'commit1',
            files: [{ path: FILE.path, sha: 'blob1' }],
            target: Target.EDITOR,
            waitSeconds: 20,
        })
    })

    test('a rejection carries Rill’s problems and the other resources it broke', async () => {
        const h = harness([
            resp(ChangeState.REJECTED, {
                problems: [{ path: FILE.path, line: 7, message: 'yaml: line 7: did not find expected key' }],
                affected: [
                    { kind: 'rill.runtime.v1.MetricsView', name: 'orders', path: FILE.path, state: ChangeState.REJECTED, own: true },
                    { kind: 'rill.runtime.v1.Explore', name: 'orders_explore', path: 'dashboards/orders.yaml', state: ChangeState.REJECTED, own: false },
                ],
            }),
        ])
        await h.check(FILE)
        const s = h.status.value
        expect(s.kind).toBe('rejected')
        expect(s.problems.map((p) => [p.line, p.message])).toEqual([[7, 'yaml: line 7: did not find expected key']])
        // Only the resources that come from other files are "also affected".
        expect(s.alsoAffected.map((r) => r.name)).toEqual(['orders_explore'])
    })

    test('shows each intermediate state while it polls', async () => {
        const seen: string[] = []
        const h = harness([resp(ChangeState.PENDING_SYNC), resp(ChangeState.BLOCKED, { detail: 'Rill has edits of its own' }), resp(ChangeState.LOADED)])
        const stop = watch(h.status, (s) => {
            if (seen[seen.length - 1] !== s.kind) seen.push(s.kind)
        }, { flush: 'sync' })
        await h.check(FILE)
        stop()
        expect(seen).toEqual(['checking', 'blocked', 'loaded'])
    })

    test('a model refresh that outlasts the check ends as still loading', async () => {
        const h = harness([resp(ChangeState.RECONCILING)])
        await h.check(FILE)
        expect(h.status.value.kind).toBe('loading')
        expect(h.status.value.done).toBe(true)
        // About three minutes, and never a call asking past the deadline.
        expect(h.elapsed()).toBeGreaterThanOrEqual(MAX_CHECK_MS)
        expect(h.elapsed()).toBeLessThan(MAX_CHECK_MS + 25_000)
        expect(h.requests.every((r) => (r.waitSeconds ?? 0) <= 20 && (r.waitSeconds ?? 0) > 0)).toBe(true)
    })

    test('a commit Rill never pulls ends as could not check', async () => {
        const h = harness([resp(ChangeState.PENDING_SYNC)])
        await h.check(FILE)
        expect(h.status.value.kind).toBe('unchecked')
        expect(h.status.value.done).toBe(true)
    })

    test('an API older than DashboardService degrades to a plain saved', async () => {
        const h = harness([new ConnectError('not implemented', Code.Unimplemented)])
        await h.check(FILE)
        expect(h.status.value.kind).toBe('saved')
        expect(h.requests).toHaveLength(1)
    })

    test('no client: saved, and nothing is asked', async () => {
        const s = useRillFileStatus({})
        await s.check(FILE)
        expect(s.status.value.kind).toBe('saved')
    })

    test('a passing network error is retried; repeated ones give up', async () => {
        const flaky = harness([new ConnectError('upstream reset', Code.Unavailable), resp(ChangeState.LOADED)])
        await flaky.check(FILE)
        expect(flaky.status.value.kind).toBe('loaded')

        const down = harness([new ConnectError('upstream reset', Code.Unavailable)])
        await down.check(FILE)
        expect(down.status.value.kind).toBe('unchecked')
        expect(down.status.value.detail).toBe('upstream reset')
        expect(down.requests).toHaveLength(3)
    })

    test('clear aborts the call in flight and drops its late answer', async () => {
        let release: (r: GetChangeStatusResponse) => void = () => {}
        const h = harness([() => new Promise((r) => (release = r))])
        const running = h.check(FILE)
        expect(h.status.value.kind).toBe('checking')
        h.clear()
        expect(h.signals[0]?.aborted).toBe(true)
        expect(h.status.value.kind).toBe('idle')
        release(resp(ChangeState.LOADED))
        await running
        expect(h.status.value.kind).toBe('idle')
    })

    test('a newer save replaces the check of the older one', async () => {
        let release: (r: GetChangeStatusResponse) => void = () => {}
        const h = harness([() => new Promise((r) => (release = r)), resp(ChangeState.REJECTED)])
        const first = h.check(FILE)
        const second = h.check({ ...FILE, sha: 'blob2' })
        expect(h.signals[0]?.aborted).toBe(true)
        release(resp(ChangeState.LOADED))
        await Promise.all([first, second])
        expect(h.status.value.kind).toBe('rejected')
    })

    test('Rill that cannot be asked reads as checking, with its reason, then gives up', async () => {
        const seen: string[] = []
        const h = harness([resp(ChangeState.UNAVAILABLE, { detail: 'Rill is starting' })])
        const stop = watch(h.status, (s) => {
            if (seen[seen.length - 1] !== s.kind) seen.push(s.kind)
        }, { flush: 'sync' })
        await h.check(FILE)
        stop()
        expect(seen).toEqual(['checking', 'unchecked'])
        expect(h.status.value).toMatchObject({ kind: 'unchecked', detail: 'Rill is starting', done: true })
    })

    test('SUPERSEDED and NOT_LOADED are final', async () => {
        for (const [state, kind] of [
            [ChangeState.SUPERSEDED, 'superseded'],
            [ChangeState.NOT_LOADED, 'notLoaded'],
        ] as const) {
            const h = harness([resp(state)])
            await h.check(FILE)
            expect(h.status.value).toMatchObject({ kind, done: true })
            expect(h.requests).toHaveLength(1)
        }
    })

    test('a response naming another path falls back to its first file', () => {
        const r = create(GetChangeStatusResponseSchema, {
            state: ChangeState.REJECTED,
            files: [{ path: 'metrics/other.yaml', state: ChangeState.REJECTED }],
        })
        expect(statusFromResponse(FILE.path, r)).toMatchObject({ kind: 'rejected', path: FILE.path })
    })

    test('clear during the pause between calls asks nothing more', async () => {
        let wake: () => void = () => {}
        let calls = 0
        const s = useRillFileStatus({
            client: {
                async getChangeStatus() {
                    calls++
                    return resp(ChangeState.RECONCILING)
                },
            },
            sleep: (_ms, signal) =>
                new Promise<void>((r) => {
                    wake = r
                    signal.addEventListener('abort', () => r())
                }),
        })
        const running = s.check(FILE)
        await Promise.resolve()
        await Promise.resolve()
        expect(s.status.value.kind).toBe('loading')
        s.clear()
        await running
        wake()
        expect(calls).toBe(1)
        expect(s.status.value.kind).toBe('idle')
    })

    test('disposing the owning scope (unmount) aborts the call in flight', async () => {
        let signal: AbortSignal | undefined
        const scope = effectScope()
        const s = scope.run(() =>
            useRillFileStatus({
                client: {
                    getChangeStatus: (_req, options) => {
                        signal = options?.signal
                        return new Promise(() => {})
                    },
                },
            }),
        )!
        void s.check(FILE)
        scope.stop()
        expect(signal?.aborted).toBe(true)
        expect(s.status.value.kind).toBe('idle')
    })
})
