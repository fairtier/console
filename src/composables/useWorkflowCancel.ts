// Cancelling a workflow run, shared by the workflow list's row button and the
// run list in the open row: the same confirm, the same toasts, the same
// handling of a refusal. One instance per Workflows page (provided by the
// view, injected by the detail), so a workspace-api without CancelWorkflowRun
// hides every Cancel button on the page once one of them was refused as
// Unimplemented.
import { inject, ref, type InjectionKey, type Ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Code, ConnectError } from '@connectrpc/connect'
import { workflowClient } from '../api'
import { errorMessage } from '../api/errors'
import type { WorkflowRun } from '../api/gen/workflow_pb.js'
import { useConfirm } from './useConfirm'
import { useToast } from './useToast'

/** What a cancel came to, for the caller to show. */
export type CancelOutcome =
    /** Not asked: the confirm was declined, or a cancel of it is under way. */
    | { kind: 'skipped' }
    /** Answered: the run as the server now has it (cancelled, or running with cancel_requested_at). */
    | { kind: 'done'; run: WorkflowRun | undefined }
    /** Refused or failed (finished meanwhile, an older API, the network): read it again. */
    | { kind: 'failed' }

export interface WorkflowCancel {
    /** Run ids whose cancel is in flight. */
    cancelling: Ref<Set<string>>
    /** The API answered Unimplemented: no Cancel button can work. */
    unsupported: Ref<boolean>
    cancel(workflowId: string, run: { id: string; status: string }): Promise<CancelOutcome>
}

export const WORKFLOW_CANCEL: InjectionKey<WorkflowCancel> = Symbol('workflow-cancel')

export function useWorkflowCancel(): WorkflowCancel {
    const { t } = useI18n()
    const toast = useToast()
    const { confirm } = useConfirm()
    const cancelling = ref<Set<string>>(new Set())
    const unsupported = ref(false)

    // A pending run comes back cancelled at once; a running one comes back
    // still running with cancel_requested_at set ("Cancelling…") and the
    // poll shows how it ends.
    async function cancel(workflowId: string, run: { id: string; status: string }): Promise<CancelOutcome> {
        if (cancelling.value.has(run.id)) return { kind: 'skipped' }
        const ok = await confirm({
            title: t('workflowsUi.cancelConfirm.title'),
            body: t(run.status === 'pending' ? 'workflowsUi.cancelConfirm.bodyPending' : 'workflowsUi.cancelConfirm.bodyRunning'),
            confirmLabel: t('workflowsUi.cancelConfirm.confirm'),
            cancelLabel: t('workflowsUi.cancelConfirm.keep'),
            danger: true,
        })
        if (!ok) return { kind: 'skipped' }
        cancelling.value = new Set([...cancelling.value, run.id])
        try {
            const resp = await workflowClient.cancelWorkflowRun({ workflowId, runId: run.id })
            toast.success(t(resp.run?.status === 'cancelled' ? 'workflowsUi.toast.cancelled' : 'workflowsUi.toast.cancelRequested'))
            return { kind: 'done', run: resp.run }
        } catch (err) {
            toast.error(errorMessage(err, t('workflowsUi.toast.cancelFailed')))
            // A workspace-api from before cancel: the buttons go, they cannot
            // work. Refused as finished (FAILED_PRECONDITION) or anything
            // else: the caller reads the run again to show it as it is now.
            if (err instanceof ConnectError && err.code === Code.Unimplemented) unsupported.value = true
            return { kind: 'failed' }
        } finally {
            const next = new Set(cancelling.value)
            next.delete(run.id)
            cancelling.value = next
        }
    }

    return { cancelling, unsupported, cancel }
}

/** The page's instance when a Workflows page provides one, else a new one. */
export function useInjectedWorkflowCancel(): WorkflowCancel {
    return inject(WORKFLOW_CANCEL, null) ?? useWorkflowCancel()
}
