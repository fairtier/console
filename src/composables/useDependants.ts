import { useI18n } from 'vue-i18n'
import { ConnectError, Code } from '@connectrpc/connect'
import { transformationClient, workflowClient } from '../api'
import { dependantsOf, dependantsText, hasDependants, type Dependants, type UseTarget } from '../lib/drift'

// What still uses a pipeline or a transformation, read from the workflow and
// transformation lists (workspace-api checks the same references before a
// delete, but its refusal carries the names only in an English sentence).
//
// loadDependants answers null when it could not find out: the caller then
// goes ahead as if nothing did, and the server's own check still holds.
export async function loadDependants(target: UseTarget): Promise<Dependants | null> {
    try {
        const [wf, tr] = await Promise.all([
            workflowClient.listWorkflows({}).catch((err: unknown) => {
                // An API from before workflow.v1 has no workflows to name it.
                if (err instanceof ConnectError && err.code === Code.Unimplemented) return { workflows: [] }
                throw err
            }),
            target.kind === 'pipeline' ? transformationClient.listTransformations({}) : Promise.resolve({ transformations: [] }),
        ])
        return dependantsOf(target, wf.workflows, tr.transformations)
    } catch {
        return null
    }
}

/**
 * useInUse words what loadDependants found, in the UI's language: the
 * sentence for the refusal dialog or toast, the unnamed variant when the
 * lookup found nothing (the server refused for a reference added since).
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
     * in-use sentence when the re-read finds dependants or the server's
     * message is its in-use one ("used by …"), otherwise null (some other
     * precondition: show the server's own message).
     */
    function refusedDelete(kind: UseTarget['kind'], name: string, d: Dependants | null, raw: string): string | null {
        if (d && hasDependants(d)) return refusal(kind, name, d)
        if (raw.startsWith('used by ')) return refusal(kind, name, null)
        return null
    }

    return { names, refusal, refusedDelete }
}
