// Workflow Phase 2 in the Console: a step's failure options (editor state,
// validation, what is sent), cancel and the "cancelled" status, attempts, and
// the links from a step run to the run it produced.
import { describe, expect, test } from 'bun:test'
import { chipFor } from './status'
import {
    DEFAULT_STEP_OPTIONS,
    MAX_RETRY_DELAY_SECONDS,
    MAX_STEP_RETRIES,
    addStep,
    attemptLabel,
    canCancel,
    cancelPoint,
    draftFromStep,
    failedSteps,
    formatSeconds,
    hasCustomOptions,
    isActiveStatus,
    isCancelling,
    retryDelays,
    runChipStatus,
    stepInput,
    stepOptionErrors,
    stepOptionsValid,
    stepRunId,
    stepRunLink,
    stepState,
    violationTarget,
    withLinkedRun,
} from './workflow'

describe('status mapping', () => {
    test('cancelled has its own neutral chip, not the failure one, nor skipped', () => {
        const cancelled = chipFor('cancelled')
        expect(cancelled.labelKey).toBe('status.cancelled')
        expect(cancelled).not.toEqual(chipFor('failed'))
        expect(cancelled.bg).not.toContain('err')
        expect(cancelled.fg).not.toContain('err')
        expect(cancelled).not.toEqual(chipFor('skipped'))
    })

    test('cancelling has a chip of its own', () => {
        expect(chipFor('cancelling').labelKey).toBe('status.cancelling')
    })

    test('a step stopped by a cancel is its own progress state', () => {
        expect(stepState({ status: 'cancelled', warnings: [] })).toBe('cancelled')
        expect(stepState({ status: 'skipped', warnings: [] })).toBe('skipped')
        expect(stepState({ status: 'something-new', warnings: [] })).toBe('pending')
    })

    test('a cancelled run is finished: nothing to poll for', () => {
        expect(isActiveStatus('cancelled')).toBe(false)
    })
})

describe('cancel', () => {
    const run = (status: string, cancelRequestedAt = '') => ({ status, cancelRequestedAt })

    test('offered on a pending or running run that is not being cancelled', () => {
        expect(canCancel(run('pending'))).toBe(true)
        expect(canCancel(run('running'))).toBe(true)
        expect(canCancel(run('running', '2026-12-27T10:00:00Z'))).toBe(false)
        for (const s of ['success', 'failed', 'cancelled']) expect(canCancel(run(s))).toBe(false)
    })

    test('a running run with a cancel asked for reads as cancelling until it stops', () => {
        expect(isCancelling(run('running', '2026-12-27T10:00:00Z'))).toBe(true)
        expect(runChipStatus(run('running', '2026-12-27T10:00:00Z'))).toBe('cancelling')
        expect(runChipStatus(run('running'))).toBe('running')
        // Once the worker stopped it, the result shows.
        expect(isCancelling(run('cancelled', '2026-12-27T10:00:00Z'))).toBe(false)
        expect(runChipStatus(run('cancelled', '2026-12-27T10:00:00Z'))).toBe('cancelled')
    })

    const s = (position: number, status: string) => ({ position, name: `s${position}`, status, errorMessage: '' })

    test('cancelPoint names the step it stopped in, or after, or none', () => {
        expect(cancelPoint([s(0, 'success'), s(1, 'cancelled'), s(2, 'skipped')])).toEqual({ at: 'during', step: s(1, 'cancelled') })
        expect(cancelPoint([s(0, 'success'), s(1, 'failed'), s(2, 'skipped')])).toEqual({ at: 'after', step: s(1, 'failed') })
        expect(cancelPoint([s(0, 'skipped'), s(1, 'skipped')])).toEqual({ at: 'before' })
        expect(cancelPoint([])).toEqual({ at: 'before' })
    })

    test('failedSteps finds every failure of a run whose steps continue', () => {
        expect(failedSteps([s(0, 'failed'), s(1, 'success'), s(2, 'failed')]).map((x) => x.position)).toEqual([0, 2])
    })
})

describe('step options', () => {
    test('a new step gets the server defaults', () => {
        const [step] = addStep([], { kind: 'pipeline', refId: 'a' })
        expect(step).toEqual({ kind: 'pipeline', refId: 'a', retries: 0, retryDelaySeconds: 0, onFailure: 'stop' })
    })

    test('a stored step reads into the editor; absent options are the defaults', () => {
        expect(draftFromStep({ kind: 'transformation', refId: 't', retries: 3, retryDelaySeconds: 60, onFailure: 'continue' })).toEqual({
            kind: 'transformation', refId: 't', retries: 3, retryDelaySeconds: 60, onFailure: 'continue',
        })
        expect(draftFromStep({ kind: 'pipeline', refId: 'p' })).toEqual({ kind: 'pipeline', refId: 'p', ...DEFAULT_STEP_OPTIONS })
        // An unknown policy is not sent back as itself.
        expect(draftFromStep({ kind: 'pipeline', refId: 'p', onFailure: 'retry-forever' }).onFailure).toBe('stop')
    })

    test('stepInput always sends all three options, defaults included', () => {
        const sent = stepInput({ kind: 'pipeline', refId: 'p', ...DEFAULT_STEP_OPTIONS })
        expect(sent).toEqual({ kind: 'pipeline', refId: 'p', retries: 0, retryDelaySeconds: 0, onFailure: 'stop' })
        expect(Object.keys(sent).sort()).toEqual(['kind', 'onFailure', 'refId', 'retries', 'retryDelaySeconds'])
        expect(stepInput(draftFromStep({ kind: 'transformation', refId: 't', retries: 2, retryDelaySeconds: 30, onFailure: 'continue' }))).toEqual({
            kind: 'transformation', refId: 't', retries: 2, retryDelaySeconds: 30, onFailure: 'continue',
        })
    })

    test('validation mirrors the server: whole numbers, retries 0..5, delay 0..3600', () => {
        const o = (retries: number, retryDelaySeconds: number) => ({ retries, retryDelaySeconds, onFailure: 'stop' as const })
        expect(stepOptionErrors(o(0, 0))).toEqual({})
        expect(stepOptionErrors(o(MAX_STEP_RETRIES, MAX_RETRY_DELAY_SECONDS))).toEqual({})
        expect(stepOptionErrors(o(6, 0))).toEqual({ retries: true })
        expect(stepOptionErrors(o(-1, 0))).toEqual({ retries: true })
        expect(stepOptionErrors(o(1.5, 0))).toEqual({ retries: true })
        expect(stepOptionErrors(o(Number.NaN, 0))).toEqual({ retries: true })
        expect(stepOptionErrors(o(1, 3601))).toEqual({ retryDelaySeconds: true })
        expect(stepOptionErrors(o(1, -5))).toEqual({ retryDelaySeconds: true })
        expect(stepOptionErrors(o(1, Number.NaN))).toEqual({ retryDelaySeconds: true })
        expect(stepOptionsValid([o(1, 10), o(0, 0)])).toBe(true)
        expect(stepOptionsValid([o(1, 10), o(9, 0)])).toBe(false)
    })

    test('a server FieldViolation on a step option lands on that step', () => {
        expect(violationTarget('steps[2].retries')).toEqual({ step: 2 })
        expect(violationTarget('steps[0].retry_delay_seconds')).toEqual({ step: 0 })
        expect(violationTarget('steps[1].on_failure')).toEqual({ step: 1 })
    })

    test('retry delays double before each further retry', () => {
        expect(retryDelays(60, 3)).toEqual([60, 120, 240])
        expect(retryDelays(0, 2)).toEqual([0, 0])
        expect(retryDelays(60, 0)).toEqual([])
        expect(retryDelays(60, 9)).toEqual([])
    })

    test('formatSeconds reads as a duration', () => {
        expect(formatSeconds(0)).toBe('0s')
        expect(formatSeconds(45)).toBe('45s')
        expect(formatSeconds(90)).toBe('1m 30s')
        expect(formatSeconds(120)).toBe('2m')
        expect(formatSeconds(3600)).toBe('1h')
        expect(formatSeconds(3900)).toBe('1h 05m')
        expect(formatSeconds(-1)).toBe('')
        expect(formatSeconds(Number.NaN)).toBe('')
    })

    test('only non-default options are worth showing on the detail', () => {
        expect(hasCustomOptions({ retries: 0, onFailure: 'stop' })).toBe(false)
        expect(hasCustomOptions({})).toBe(false)
        expect(hasCustomOptions({ retries: 2, onFailure: 'stop' })).toBe(true)
        expect(hasCustomOptions({ retries: 0, onFailure: 'continue' })).toBe(true)
    })
})

describe('attempts', () => {
    test('attempt N of M when the step has retries or was retried', () => {
        expect(attemptLabel(1, 2)).toEqual({ attempt: 1, of: 3 })
        expect(attemptLabel(3, 2)).toEqual({ attempt: 3, of: 3 })
        expect(attemptLabel(2, 0)).toEqual({ attempt: 2 })
    })

    test('nothing for a first attempt without retries, or a step not started', () => {
        expect(attemptLabel(1, 0)).toBeNull()
        expect(attemptLabel(1, undefined)).toBeNull()
        expect(attemptLabel(0, 3)).toBeNull()
    })

    test('the attempt alone when the definition no longer covers it or is gone', () => {
        // Retries lowered since the run.
        expect(attemptLabel(4, 1)).toEqual({ attempt: 4 })
        // The step was removed from the workflow.
        expect(attemptLabel(2, undefined)).toEqual({ attempt: 2 })
    })
})

describe('deep links to a step run', () => {
    const step = (kind: string, pipelineRunId = '', transformationRunId = '') => ({ kind, refId: 'ref-1', pipelineRunId, transformationRunId })

    test('a pipeline step links to its run on the pipelines page', () => {
        expect(stepRunLink(step('pipeline', 'prun-9'))).toEqual({ name: 'pipelines', query: { pipeline: 'ref-1', run: 'prun-9' } })
        expect(stepRunId(step('pipeline', 'prun-9'))).toBe('prun-9')
    })

    test('a transformation step links to its run on the transformations page', () => {
        expect(stepRunLink(step('transformation', '', 'trun-4'))).toEqual({ name: 'transformations', query: { transformation: 'ref-1', run: 'trun-4' } })
    })

    test('a step without a run yet has no link', () => {
        expect(stepRunLink(step('pipeline'))).toBeNull()
        expect(stepRunLink(step('transformation', 'prun-of-the-wrong-kind'))).toBeNull()
    })

    test('withLinkedRun places a fetched run by its start, newest first, once', () => {
        const r = (id: string, min: number) => ({ id, startedAt: new Date(Date.UTC(2026, 11, 27, 10, min)).toISOString() })
        const recent = [r('c', 30), r('b', 20)]
        expect(withLinkedRun(recent, r('a', 10)).map((x) => x.id)).toEqual(['c', 'b', 'a'])
        expect(withLinkedRun(recent, r('m', 25)).map((x) => x.id)).toEqual(['c', 'm', 'b'])
        expect(withLinkedRun(recent, r('n', 40)).map((x) => x.id)).toEqual(['n', 'c', 'b'])
        expect(withLinkedRun(recent, r('b', 20)).map((x) => x.id)).toEqual(['c', 'b'])
        // Not started (no time): last.
        expect(withLinkedRun(recent, { id: 'p', startedAt: '' }).map((x) => x.id)).toEqual(['c', 'b', 'p'])
        expect(recent.map((x) => x.id)).toEqual(['c', 'b'])
    })
})
