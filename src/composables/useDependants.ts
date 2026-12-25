import { useI18n } from 'vue-i18n'
import type { ConnectError } from '@connectrpc/connect'
import { pipelineClient, transformationClient } from '../api'
import { InUseSchema } from '../api/gen/pipeline_pb'
import { dependantsFrom, dependantsText, hasDependants, type Dependants, type UseTarget } from '../lib/drift'

// What still uses a pipeline or a transformation, as workspace-api answers
// it: ListPipelineDependants / ListTransformationDependants read the very
// references a delete is refused for, and a refused delete carries the same
// list as an InUse detail. The Console keeps no copy of the rules.
//
// loadDependants answers null when it could not find out (a workspace-api
// from before 0.58 has no such RPC, or the call failed): the caller then
// goes ahead as if nothing did, and the server's own check still holds.
export async function loadDependants(target: UseTarget): Promise<Dependants | null> {
    try {
        const resp =
            target.kind === 'pipeline'
                ? await pipelineClient.listPipelineDependants({ id: target.id })
                : await transformationClient.listTransformationDependants({ id: target.id })
        return dependantsFrom(resp.dependants)
    } catch {
        return null
    }
}

/**
 * refusedDependants is what a delete refused with FailedPrecondition says
 * still uses the target: its InUse detail, or null when it carries none (some
 * other precondition, or a workspace-api from before the detail).
 */
export function refusedDependants(err: ConnectError): Dependants | null {
    const detail = err.findDetails(InUseSchema)[0]
    return detail ? dependantsFrom(detail.dependants) : null
}

/**
 * useInUse words the dependants in the UI's language: the sentence for the
 * refusal dialog or toast, the unnamed variant when they are not known.
 */
export function useInUse() {
    const { t, locale } = useI18n()

    function names(d: Dependants): string {
        return dependantsText(d, (k, p, n) => (n === undefined ? t(k, p ?? {}) : t(k, p ?? {}, n)), locale.value)
    }

    function refusal(kind: UseTarget['kind'], name: string, d: Dependants | null): string {
        if (d && hasDependants(d)) return t(`driftUi.inUse.${kind}`, { name, dependants: names(d) })
        return t(`driftUi.inUse.unknown.${kind}`, { name })
    }

    /**
     * The text for a delete the server refused with FailedPrecondition: the
     * in-use sentence naming the dependants of its InUse detail, the unnamed
     * one when an older server words it only in its English message ("used
     * by …"), otherwise null (some other precondition: show the server's own
     * message).
     */
    function refusedDelete(kind: UseTarget['kind'], name: string, err: ConnectError): string | null {
        const d = refusedDependants(err)
        if (d && hasDependants(d)) return refusal(kind, name, d)
        if (err.rawMessage.startsWith('used by ')) return refusal(kind, name, null)
        return null
    }

    return { names, refusal, refusedDelete }
}
