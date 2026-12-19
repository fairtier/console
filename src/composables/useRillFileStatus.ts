import { getCurrentScope, onScopeDispose, shallowRef, type ShallowRef } from 'vue'
import { Code, ConnectError, type CallOptions } from '@connectrpc/connect'
import { errorMessage } from '../api/errors'
import type { MessageInitShape } from '@bufbuild/protobuf'
import {
    ChangeState,
    Target,
    UnavailableReason,
    type AffectedResource,
    type GetChangeStatusRequestSchema,
    type GetChangeStatusResponse,
    type Problem,
} from '../api/gen/dashboard_pb.js'

// What happened to a saved Rill file, asked of workspace-api's
// DashboardService.GetChangeStatus. A save is a commit; Rill's own clone picks
// it up seconds later and may still reject it, so "saved" says nothing about
// whether the dashboard works. This composable long-polls until Rill gives a
// final answer or ~3 minutes pass (a model refresh can take minutes).

/** The part of the generated DashboardService client this needs. */
export interface ChangeStatusClient {
    getChangeStatus(
        request: MessageInitShape<typeof GetChangeStatusRequestSchema>,
        options?: CallOptions,
    ): Promise<GetChangeStatusResponse>
}

/** A file as PutFile left it. */
export interface SavedFile {
    path: string
    /** Blob sha after the save (PutFileResponse.sha). */
    sha: string
    /** PutFileResponse.commit_sha; empty from an API that does not report it. */
    commitSha: string
}

export type RillFileStatusKind =
    | 'idle'
    // The request is out, or Rill's clone has not pulled the commit yet.
    | 'checking'
    | 'loaded'
    | 'rejected'
    // Rill is parsing or reconciling (RECONCILING).
    | 'loading'
    // Rill's clone has edits of its own (or diverged history); detail says which.
    | 'blocked'
    // Rill has the file and loads nothing from it.
    | 'notLoaded'
    | 'superseded'
    // Rill could not be asked (not configured, unreachable, or still starting
    // when the check ran out of time), or the check failed; detail says why
    // when known.
    | 'unchecked'
    // An API older than DashboardService: the save worked, nothing more is known.
    | 'saved'

export interface RillFileStatus {
    kind: RillFileStatusKind
    path: string
    /** Rill's messages the save caused or left, as Rill wrote them (errors and warnings). */
    problems: Problem[]
    /** Resources the change touched that do not come from the file itself. */
    alsoAffected: AffectedResource[]
    /**
     * Errors of resources depending on the file that they already had before
     * the save: not caused by it, and they do not make the file rejected (a
     * loaded file can carry them).
     */
    preExistingProblems: Problem[]
    /** The resources behind preExistingProblems. */
    preExistingAffected: AffectedResource[]
    /** The server's sentence for a person (BLOCKED, UNAVAILABLE), or an error. */
    detail: string
    /** True once nothing more will be asked: the answer is final or the check gave up. */
    done: boolean
}

export interface RillFileStatusOptions {
    /** Absent: check() reports 'saved' and asks nothing. */
    client?: ChangeStatusClient
    /** Test seams; real timers by default. */
    now?: () => number
    sleep?: (ms: number, signal: AbortSignal) => Promise<void>
}

/** How long one call asks the server to hold (it caps at 25). */
export const WAIT_SECONDS = 20
/** How long a save is followed in total. */
export const MAX_CHECK_MS = 3 * 60_000
/** Pause between calls that come back unfinished, so a fast "not yet" is not a busy loop. */
export const REPOLL_MS = 1_000
/** Pause after a failed call before trying again. */
export const RETRY_MS = 3_000
/** Consecutive failed calls before the check gives up. */
export const MAX_ERRORS = 3

const NONE = { problems: [], alsoAffected: [], preExistingProblems: [], preExistingAffected: [], detail: '' }

const IDLE: RillFileStatus = { ...NONE, kind: 'idle', path: '', done: true }

// UNAVAILABLE reasons that clear up on their own: Rill is starting, or the
// server is limiting concurrent checks. Every other reason (not configured,
// unreachable, or one this Console does not know) is answered at once.
const TRANSIENT = new Set([UnavailableReason.STARTING, UnavailableReason.BUSY])

const FINAL = new Set([ChangeState.LOADED, ChangeState.REJECTED, ChangeState.SUPERSEDED, ChangeState.NOT_LOADED])

function realSleep(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
        if (signal.aborted) return resolve()
        const t = setTimeout(done, ms)
        function done() {
            clearTimeout(t)
            signal.removeEventListener('abort', done)
            resolve()
        }
        signal.addEventListener('abort', done)
    })
}

/** Maps one response to a status for `path`; exported for tests. */
export function statusFromResponse(path: string, resp: GetChangeStatusResponse): RillFileStatus {
    const file = resp.files.find((f) => f.path === path) ?? resp.files[0]
    const state = file?.state ?? resp.state
    const problems = file?.problems ?? []
    const others = (file?.affected ?? []).filter((r) => !r.own)
    const base = {
        path,
        problems: problems.filter((p) => !p.preExisting),
        alsoAffected: others.filter((r) => !r.preExisting),
        preExistingProblems: problems.filter((p) => p.preExisting),
        preExistingAffected: others.filter((r) => r.preExisting),
        detail: file?.detail ?? '',
        done: FINAL.has(state),
    }
    switch (state) {
        case ChangeState.LOADED:
            return { ...base, kind: 'loaded' }
        case ChangeState.REJECTED:
            return { ...base, kind: 'rejected' }
        case ChangeState.SUPERSEDED:
            return { ...base, kind: 'superseded' }
        case ChangeState.NOT_LOADED:
            return { ...base, kind: 'notLoaded' }
        case ChangeState.PENDING_SYNC:
            return { ...base, kind: 'checking' }
        case ChangeState.RECONCILING:
            return { ...base, kind: 'loading' }
        case ChangeState.BLOCKED:
            return { ...base, kind: 'blocked' }
        case ChangeState.UNAVAILABLE:
            // Starting or busy: keep asking, with the server's sentence shown.
            // Not configured or unreachable: asking again will not change the
            // answer, so it is final.
            if (TRANSIENT.has(file?.unavailableReason ?? UnavailableReason.UNSPECIFIED)) {
                return { ...base, kind: 'checking' }
            }
            return { ...base, kind: 'unchecked', done: true }
        default:
            // A state this Console does not know yet. Still checking while
            // asking; the check gives up as 'unchecked'.
            return { ...base, kind: 'checking' }
    }
}

export function useRillFileStatus(opts: RillFileStatusOptions = {}): {
    status: ShallowRef<RillFileStatus>
    check: (file: SavedFile) => Promise<void>
    clear: () => void
} {
    const status = shallowRef<RillFileStatus>(IDLE)
    const now = opts.now ?? Date.now
    const sleep = opts.sleep ?? realSleep
    let current: AbortController | null = null

    function clear() {
        current?.abort()
        current = null
        status.value = IDLE
    }

    async function check(file: SavedFile): Promise<void> {
        current?.abort()
        const ctl = new AbortController()
        current = ctl
        const { signal } = ctl
        const set = (s: Omit<RillFileStatus, 'path'>) => {
            if (current === ctl) status.value = { ...s, path: file.path }
        }
        const empty = NONE

        if (!opts.client) {
            set({ ...empty, kind: 'saved', done: true })
            return
        }
        set({ ...empty, kind: 'checking', done: false })

        const deadline = now() + MAX_CHECK_MS
        let errors = 0
        let last: RillFileStatus | null = null
        for (;;) {
            const remaining = deadline - now()
            if (remaining <= 0) {
                set(gaveUp(last))
                break
            }
            const req: MessageInitShape<typeof GetChangeStatusRequestSchema> = {
                commitSha: file.commitSha,
                files: [{ path: file.path, sha: file.sha }],
                target: Target.EDITOR,
                waitSeconds: Math.min(WAIT_SECONDS, Math.ceil(remaining / 1000)),
            }
            let resp: GetChangeStatusResponse
            try {
                resp = await opts.client.getChangeStatus(req, { signal })
            } catch (err) {
                if (signal.aborted) return
                if (ConnectError.from(err).code === Code.Unimplemented) {
                    set({ ...empty, kind: 'saved', done: true })
                    return
                }
                errors++
                if (errors >= MAX_ERRORS) {
                    set({ ...empty, kind: 'unchecked', detail: errorMessage(err, ''), done: true })
                    return
                }
                await sleep(RETRY_MS, signal)
                if (signal.aborted) return
                continue
            }
            if (signal.aborted) return
            errors = 0
            last = statusFromResponse(file.path, resp)
            if (last.done) {
                set(last)
                break
            }
            set(last)
            await sleep(REPOLL_MS, signal)
            if (signal.aborted) return
        }
        if (current === ctl) current = null
    }

    // When the check runs out of time: what the last answer means once nobody
    // is asking any more.
    function gaveUp(last: RillFileStatus | null): Omit<RillFileStatus, 'path'> {
        if (!last || last.kind === 'checking') {
            return { ...NONE, detail: last?.detail ?? '', kind: 'unchecked', done: true }
        }
        return { ...last, done: true }
    }

    if (getCurrentScope()) onScopeDispose(clear)

    return { status, check, clear }
}
