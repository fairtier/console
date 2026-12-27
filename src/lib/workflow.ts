// The logic behind the Workflows view, kept out of the SFCs so it is testable:
// the step builder's list operations, the one-line chain summary, the editor's
// double-run warnings, a step's failure options (retries, delay, on failure),
// run-status helpers (cancel included), the links from a step run to the run
// it produced, and where a server FieldViolation belongs on the form.
//
// A workflow is a linear list of steps, each running an existing pipeline or
// transformation (workspace-api `workflow.v1`): 1..MAX_WORKFLOW_STEPS steps, a
// target at most once. A failed step is retried `retries` times; after that
// it stops the run (later steps skipped) unless its on_failure is "continue".

export type StepKind = 'pipeline' | 'transformation'

/** Mirrors the server's MaxWorkflowSteps. */
export const MAX_WORKFLOW_STEPS = 20

/** What a step runs: its identity in the list (a target appears once). */
export interface StepTarget {
    kind: StepKind
    refId: string
}

/** What a failed step does to the run once its retries are spent. */
export type OnFailure = 'stop' | 'continue'

/** A step's failure policy (workspace-api WorkflowStep.retries & co.). */
export interface StepOptions {
    retries: number
    retryDelaySeconds: number
    onFailure: OnFailure
}

/** One step as the editor holds it — what Create/UpdateWorkflow read. */
export interface StepDraft extends StepTarget, StepOptions {}

/** Mirrors the server's bounds on WorkflowStep.retries. */
export const MAX_STEP_RETRIES = 5
/** Mirrors the server's bounds on WorkflowStep.retry_delay_seconds. */
export const MAX_RETRY_DELAY_SECONDS = 3600

/** A new step's options: the server's defaults. */
export const DEFAULT_STEP_OPTIONS: Readonly<StepOptions> = Object.freeze({ retries: 0, retryDelaySeconds: 0, onFailure: 'stop' })

/** The fields of a pipeline the editor needs (a subset of `Pipeline`). */
export interface PipelineRef {
    id: string
    name: string
    schedule: string
    enabled: boolean
}

/** The fields of a transformation the editor needs (a subset of `Transformation`). */
export interface TransformationRef extends PipelineRef {
    triggerAfterPipelineId: string
}

// --- Step builder --------------------------------------------------------------

/** Stable identity of a step target: a target may appear once per workflow. */
export function stepKey(step: StepTarget): string {
    return `${step.kind}:${step.refId}`
}

/** Parses a picker value produced by stepKey back into a draft. */
export function parseStepKey(key: string): StepTarget | null {
    const i = key.indexOf(':')
    if (i < 0) return null
    const kind = key.slice(0, i)
    const refId = key.slice(i + 1)
    if ((kind !== 'pipeline' && kind !== 'transformation') || !refId) return null
    return { kind, refId }
}

/** The step keys already in the list — the picker disables these. */
export function usedStepKeys(steps: readonly StepTarget[]): Set<string> {
    return new Set(steps.map(stepKey))
}

export function canAddStep(steps: readonly StepTarget[]): boolean {
    return steps.length < MAX_WORKFLOW_STEPS
}

/**
 * Appends a step, with the default options unless it brings its own. A target
 * already present, or a full list, returns the list unchanged — the server
 * would refuse either, so the builder never builds it.
 */
export function addStep(steps: readonly StepDraft[], step: StepTarget & Partial<StepOptions>): StepDraft[] {
    if (!canAddStep(steps) || usedStepKeys(steps).has(stepKey(step))) return [...steps]
    return [...steps, { ...DEFAULT_STEP_OPTIONS, ...step }]
}

/** Removes the step at index; an out-of-range index is a no-op. */
export function removeStep(steps: readonly StepDraft[], index: number): StepDraft[] {
    if (index < 0 || index >= steps.length) return [...steps]
    return steps.filter((_, i) => i !== index)
}

/**
 * Moves the step at index one place up (-1) or down (+1). Moving past either
 * end is a no-op, so the up button on the first step needs no special case.
 */
export function moveStep(steps: readonly StepDraft[], index: number, delta: -1 | 1): StepDraft[] {
    const target = index + delta
    if (index < 0 || index >= steps.length || target < 0 || target >= steps.length) return [...steps]
    const next = [...steps]
    const a = next[index]!
    next[index] = next[target]!
    next[target] = a
    return next
}

// --- Step options --------------------------------------------------------------

/** The fields of a stored step the editor reads (a subset of `WorkflowStep`). */
export interface StoredStep {
    kind: string
    refId: string
    retries?: number
    retryDelaySeconds?: number
    onFailure?: string
}

/**
 * A stored step as the editor holds it. A read always sets the options; an
 * API that predates them leaves them absent, which reads as the defaults.
 */
export function draftFromStep(s: StoredStep): StepDraft {
    return {
        kind: s.kind === 'transformation' ? 'transformation' : 'pipeline',
        refId: s.refId,
        retries: s.retries ?? DEFAULT_STEP_OPTIONS.retries,
        retryDelaySeconds: s.retryDelaySeconds ?? DEFAULT_STEP_OPTIONS.retryDelaySeconds,
        onFailure: s.onFailure === 'continue' ? 'continue' : 'stop',
    }
}

/**
 * The step as Create/UpdateWorkflow take it. All three options always go: on
 * update an absent one keeps the stored step's value, so leaving one out
 * would make the form's value not the one saved.
 */
export function stepInput(s: StepDraft): { kind: StepKind; refId: string; retries: number; retryDelaySeconds: number; onFailure: OnFailure } {
    return { kind: s.kind, refId: s.refId, retries: s.retries, retryDelaySeconds: s.retryDelaySeconds, onFailure: s.onFailure }
}

export interface StepOptionErrors {
    retries?: true
    retryDelaySeconds?: true
}

function inRange(n: number, max: number): boolean {
    return Number.isInteger(n) && n >= 0 && n <= max
}

/** The server's bounds, checked before it is asked: whole numbers in range. */
export function stepOptionErrors(o: StepOptions): StepOptionErrors {
    const out: StepOptionErrors = {}
    if (!inRange(o.retries, MAX_STEP_RETRIES)) out.retries = true
    if (!inRange(o.retryDelaySeconds, MAX_RETRY_DELAY_SECONDS)) out.retryDelaySeconds = true
    return out
}

export function stepOptionsValid(steps: readonly StepOptions[]): boolean {
    return steps.every((s) => Object.keys(stepOptionErrors(s)).length === 0)
}

/**
 * The waits before each retry: the delay, doubled before each further one
 * (60 with 3 retries: 60, 120, 240), as the worker does it.
 */
export function retryDelays(delaySeconds: number, retries: number): number[] {
    if (!inRange(retries, MAX_STEP_RETRIES) || delaySeconds < 0) return []
    return Array.from({ length: retries }, (_, i) => delaySeconds * 2 ** i)
}

/** A span of seconds, compact: `0s`, `45s`, `1m 30s`, `2m`, `1h`, `1h 05m`. */
export function formatSeconds(total: number): string {
    if (!Number.isFinite(total) || total < 0) return ''
    const sec = Math.floor(total)
    if (sec < 60) return `${sec}s`
    const min = Math.floor(sec / 60)
    const s = sec % 60
    if (min < 60) return s ? `${min}m ${String(s).padStart(2, '0')}s` : `${min}m`
    const hr = Math.floor(min / 60)
    const m = min % 60
    return m ? `${hr}h ${String(m).padStart(2, '0')}m` : `${hr}h`
}

/** Whether a step's options differ from the defaults: the detail names those. */
export function hasCustomOptions(o: { retries?: number; onFailure?: string }): boolean {
    return (o.retries ?? 0) > 0 || o.onFailure === 'continue'
}

// --- Chain summary -----------------------------------------------------------

export const CHAIN_SEPARATOR = ' → '

/**
 * One line of step names for a list row: `orders → stg_orders → marts`.
 * Past `max` names the tail collapses to `+N`, so a long workflow still reads
 * as a chain rather than an ellipsis that hides how long it is.
 */
export function chainSummary(names: readonly string[], max = 4): string {
    if (names.length <= max) return names.join(CHAIN_SEPARATOR)
    const shown = names.slice(0, Math.max(1, max - 1))
    return `${shown.join(CHAIN_SEPARATOR)}${CHAIN_SEPARATOR}+${names.length - shown.length}`
}

// --- Editor warnings ---------------------------------------------------------

export type StepWarning =
    /** The target also runs on its own cron: it will run twice. */
    | { type: 'ownSchedule'; schedule: string }
    /** A transformation chained after a pipeline that is also a step: it will run twice. */
    | { type: 'triggerAfter'; pipelineId: string; pipelineName: string; pipelineStep: number }
    /** A disabled target fails its step without running. */
    | { type: 'disabled' }
    /** The target no longer exists (deleted since the list was loaded). */
    | { type: 'missing' }

/**
 * The warnings for each step, index-aligned with `steps`. None of these block
 * saving — the server accepts all of them — but each one is a run the person
 * did not mean to get (or a step that cannot succeed), so the editor says so
 * next to the step.
 */
export function stepWarnings(
    steps: readonly StepTarget[],
    pipelines: readonly PipelineRef[],
    transformations: readonly TransformationRef[],
): StepWarning[][] {
    const pById = new Map(pipelines.map((p) => [p.id, p]))
    const tById = new Map(transformations.map((t) => [t.id, t]))
    const pipelineStep = new Map<string, number>()
    steps.forEach((s, i) => {
        if (s.kind === 'pipeline') pipelineStep.set(s.refId, i)
    })

    return steps.map((s) => {
        const target = s.kind === 'pipeline' ? pById.get(s.refId) : tById.get(s.refId)
        if (!target) return [{ type: 'missing' }]
        const out: StepWarning[] = []
        if (!target.enabled) out.push({ type: 'disabled' })
        if (target.schedule.trim()) out.push({ type: 'ownSchedule', schedule: target.schedule.trim() })
        if (s.kind === 'transformation') {
            const after = (target as TransformationRef).triggerAfterPipelineId
            const at = after ? pipelineStep.get(after) : undefined
            if (after && at !== undefined) {
                out.push({
                    type: 'triggerAfter',
                    pipelineId: after,
                    pipelineName: pById.get(after)?.name ?? '',
                    pipelineStep: at,
                })
            }
        }
        return out
    })
}

// --- Runs --------------------------------------------------------------------

/** A run (or a workflow's last run) that is still going: worth polling for. */
export function isActiveStatus(status: string): boolean {
    return status === 'pending' || status === 'running'
}

/** The fields of a workflow run the cancel helpers read. */
export interface RunLike {
    status: string
    cancelRequestedAt: string
}

/**
 * A running run whose cancel was asked for: the worker has not stopped it
 * yet. It stays "running" until the worker (or the stuck-run sweep) does.
 */
export function isCancelling(run: RunLike): boolean {
    return run.status === 'running' && !!run.cancelRequestedAt
}

/** A run the Cancel button is offered on: not finished, not already being cancelled. */
export function canCancel(run: RunLike): boolean {
    return isActiveStatus(run.status) && !run.cancelRequestedAt
}

/** The status a run's chip shows: `cancelling` while a cancel is under way. */
export function runChipStatus(run: RunLike): string {
    return isCancelling(run) ? 'cancelling' : run.status
}

/** The fields of a workflow its latest-run helpers read (a subset of `Workflow`). */
export interface LatestRunLike {
    lastRunId: string
    lastRunStatus: string
    lastRunCancelRequestedAt: string
}

/** A workflow's latest run as the cancel helpers read a run. */
export function latestRun(w: LatestRunLike): RunLike {
    return { status: w.lastRunStatus, cancelRequestedAt: w.lastRunCancelRequestedAt }
}

/**
 * Whether the workflow's row offers Cancel run: its latest run is pending or
 * running, nothing asked to cancel it yet, and the API names it (an API
 * older than workspace-api 0.94.0 leaves last_run_id empty).
 */
export function canCancelLatest(w: LatestRunLike): boolean {
    return !!w.lastRunId && canCancel(latestRun(w))
}

/**
 * Puts what a CancelWorkflowRun answered into the workflow's last-run fields,
 * when that run is its latest one. Returns whether it did.
 */
export function applyRunToWorkflow(w: LatestRunLike, run: { id: string } & RunLike): boolean {
    if (!run.id || run.id !== w.lastRunId) return false
    w.lastRunStatus = run.status
    w.lastRunCancelRequestedAt = run.cancelRequestedAt
    return true
}

/**
 * Orders the answers of reads that overlap a local write. A read is issued
 * (`issue()`), and its answer applied only if `accept(token)` says so: not
 * when a newer read's answer was applied already, and not when the state was
 * written locally since the read was sent (`supersede()`, called when, say,
 * CancelWorkflowRun answered). Without it a poll sent before a cancel and
 * answered after it would show the run as it was before, Cancel button and
 * all, until the next poll.
 */
export interface ResponseGuard {
    issue(): number
    accept(token: number): boolean
    supersede(): void
}

export function createResponseGuard(): ResponseGuard {
    let issued = 0
    let floor = 0
    return {
        issue: () => ++issued,
        accept(token) {
            if (token <= floor) return false
            floor = token
            return true
        },
        supersede() {
            floor = issued
        },
    }
}

/** The fields of a step run the helpers below read (a subset of `WorkflowStepRun`). */
export interface StepRunLike {
    position: number
    name: string
    status: string
    errorMessage: string
}

/**
 * The state a step run's progress segment shows: its status, except that a
 * step that succeeded with warnings (its pipeline run loaded with a warning,
 * such as only the first page of an API) is `warned`, not a plain success.
 */
export type StepState = 'success' | 'warned' | 'failed' | 'running' | 'pending' | 'skipped' | 'cancelled'

export function stepState(s: { status: string; warnings: readonly unknown[] }): StepState {
    if (s.status === 'success') return s.warnings.length > 0 ? 'warned' : 'success'
    if (s.status === 'failed' || s.status === 'running' || s.status === 'skipped' || s.status === 'cancelled') return s.status
    return 'pending'
}

/** The step that failed a run, if any — the one thing a failed row must say. */
export function failedStep<T extends StepRunLike>(stepRuns: readonly T[]): T | undefined {
    return stepRuns.find((s) => s.status === 'failed')
}

/** Every step that failed: more than one when a failed step continues the run. */
export function failedSteps<T extends StepRunLike>(stepRuns: readonly T[]): T[] {
    return stepRuns.filter((s) => s.status === 'failed')
}

/**
 * Where a cancelled run stopped: in a step (the one that ran when the worker
 * stopped it), after the last step that finished, or before any step ran.
 */
export type CancelPoint<T> = { at: 'during'; step: T } | { at: 'after'; step: T } | { at: 'before' }

export function cancelPoint<T extends StepRunLike>(stepRuns: readonly T[]): CancelPoint<T> {
    const during = stepRuns.find((s) => s.status === 'cancelled')
    if (during) return { at: 'during', step: during }
    const finished = stepRuns.filter((s) => s.status === 'success' || s.status === 'failed')
    const last = finished[finished.length - 1]
    return last ? { at: 'after', step: last } : { at: 'before' }
}

// --- Attempts and links to a step's own run ---------------------------------

/**
 * What a step run says about its attempts: `attempt N of M` when the step was
 * allowed more than one attempt or was retried, M being the attempts the run
 * allowed it (`WorkflowStepRun.max_attempts`, a snapshot taken when the run
 * executed). A run that does not know it (0: recorded before workspace-api
 * 0.94.0) shows `attempt N` alone once it was retried, never an M read from
 * the definition as it is now, which may have changed since. Nothing for a
 * single first attempt, or a step that has not started (attempt 0).
 */
export function attemptLabel(attempt: number, maxAttempts: number): { attempt: number; of?: number } | null {
    if (attempt <= 0) return null
    if (maxAttempts > 0) {
        if (attempt === 1 && maxAttempts === 1) return null
        return attempt <= maxAttempts ? { attempt, of: maxAttempts } : { attempt }
    }
    return attempt > 1 ? { attempt } : null
}

/** The fields of a step run the link reads (a subset of `WorkflowStepRun`). */
export interface StepRunRef {
    kind: string
    refId: string
    pipelineRunId: string
    transformationRunId: string
}

/** The run a step produced, by id: empty while it has none. */
export function stepRunId(s: StepRunRef): string {
    return s.kind === 'transformation' ? s.transformationRunId : s.pipelineRunId
}

/**
 * The route to the exact run a step produced, on its pipeline's or
 * transformation's page (`/pipelines?pipeline=<id>&run=<run id>`, the shape
 * of the failure notifications' links plus the run). Null while the step has
 * no run.
 */
export function stepRunLink(s: StepRunRef): { name: 'pipelines' | 'transformations'; query: Record<string, string> } | null {
    const run = stepRunId(s)
    if (!run || !s.refId) return null
    return s.kind === 'transformation'
        ? { name: 'transformations', query: { transformation: s.refId, run } }
        : { name: 'pipelines', query: { pipeline: s.refId, run } }
}

/**
 * The runs a pipeline's or transformation's page lists, with a linked run
 * that was not among them put where its start time places it (newest first).
 * A run already listed leaves the list as it is.
 */
export function withLinkedRun<T extends { id: string; startedAt: string }>(runs: readonly T[], linked: T): T[] {
    if (runs.some((r) => r.id === linked.id)) return [...runs]
    const at = Date.parse(linked.startedAt)
    const i = Number.isNaN(at) ? -1 : runs.findIndex((r) => Date.parse(r.startedAt) < at)
    const next = [...runs]
    next.splice(i < 0 ? next.length : i, 0, linked)
    return next
}

/** First line of an error, for a one-line row; the expanded view shows all of it. */
export function firstLine(text: string): string {
    const line = text.trim().split('\n', 1)[0] ?? ''
    return line.trim()
}

/**
 * Elapsed time between two RFC 3339 stamps, compact (`850ms`, `42s`,
 * `3m 05s`, `1h 02m`). An unfinished span runs to `now`; an unstarted or
 * unparseable one is empty.
 */
export function formatDuration(startedAt: string, completedAt: string, now: number = Date.now()): string {
    if (!startedAt) return ''
    const start = new Date(startedAt).getTime()
    const end = completedAt ? new Date(completedAt).getTime() : now
    if (Number.isNaN(start) || Number.isNaN(end)) return ''
    const ms = Math.max(0, end - start)
    if (ms < 1000) return `${ms}ms`
    const sec = Math.floor(ms / 1000)
    if (sec < 60) return `${sec}s`
    const min = Math.floor(sec / 60)
    if (min < 60) return `${min}m ${String(sec % 60).padStart(2, '0')}s`
    const hr = Math.floor(min / 60)
    return `${hr}h ${String(min % 60).padStart(2, '0')}m`
}

/** Relative time ("5 minutes ago") — the same buckets the other run lists use. */
export function formatRelative(iso: string, now: number = Date.now(), locale?: string): string {
    if (!iso) return ''
    const then = new Date(iso).getTime()
    if (Number.isNaN(then)) return ''
    const sec = Math.round((now - then) / 1000)
    const min = Math.round(sec / 60)
    const hr = Math.round(min / 60)
    const day = Math.round(hr / 24)
    const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
    if (Math.abs(sec) < 60) return rtf.format(-sec, 'second')
    if (Math.abs(min) < 60) return rtf.format(-min, 'minute')
    if (Math.abs(hr) < 24) return rtf.format(-hr, 'hour')
    return rtf.format(-day, 'day')
}

/**
 * Merges a freshly polled first page into the runs already shown: polled runs
 * replace their stale copies and new ones go on top, while older pages the
 * person loaded with "load more" stay where they are. Newest first throughout.
 */
export function mergeRuns<T extends { id: string }>(shown: readonly T[], fresh: readonly T[]): T[] {
    const freshIds = new Set(fresh.map((r) => r.id))
    return [...fresh, ...shown.filter((r) => !freshIds.has(r.id))]
}

// --- Server validation -------------------------------------------------------

export type FormField = 'name' | 'slug' | 'description' | 'schedule' | 'steps'

/**
 * Where a server FieldViolation goes on the form. The server names fields in
 * proto terms: `name`, `slug`, `description`, `schedule`, `steps`, and
 * `steps[<i>].ref_id` / `steps[<i>].kind` for one step. `display_name` (a
 * name with spaces around it, refused since workspace-api 0.87.0) is the
 * form's name input too.
 */
export function violationTarget(field: string): { field: FormField } | { step: number } | null {
    const m = /^steps\[(\d+)\]/.exec(field)
    if (m) return { step: Number(m[1]) }
    if (field === 'display_name') return { field: 'name' }
    if (field === 'name' || field === 'slug' || field === 'description' || field === 'schedule' || field === 'steps') {
        return { field }
    }
    return null
}
