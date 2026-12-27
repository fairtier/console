// A link to one run of a pipeline or transformation (`&run=<id>`, from a
// workflow step run): the page that lists the owner's recent runs shows that
// run among them, highlighted and scrolled to, and fetches it by id
// (GetPipelineRun / GetTransformationRun) when it is older than the runs the
// page loaded. The page owns its list; this owns the lookup and the reveal.
import { nextTick } from 'vue'
import { Code, ConnectError } from '@connectrpc/connect'
import { errorMessage } from '../api/errors'
import { useToast } from './useToast'
import { withLinkedRun } from '../lib/workflow'

export interface LinkedRun {
    id: string
    startedAt: string
}

export interface LinkedRunOptions<T extends LinkedRun> {
    /** The run the URL names, empty for none. */
    runId: () => string
    /** One run by id; undefined when the answer carries none. */
    fetch: (id: string) => Promise<T | undefined>
    /** Whether a fetched run belongs to the open row (its pipeline / transformation). */
    belongsTo: (run: T, ownerId: string) => boolean
    /** Said when the run does not exist (any more) or is another one's. */
    notFoundText: () => string
    /** The fallback when the lookup fails otherwise. */
    failedText: () => string
}

export function useLinkedRun<T extends LinkedRun>(opts: LinkedRunOptions<T>) {
    const toast = useToast()

    /**
     * The runs to show for ownerId: `runs`, plus the linked run when it was
     * not among them. Pass a getter for the list as it is when the lookup
     * answers, not a copy from before it. A workspace-api older than the lookup (Unimplemented)
     * shows the runs as they are, without a word: the run history is still
     * the right page.
     */
    async function place(current: () => T[], ownerId: string): Promise<T[]> {
        const id = opts.runId()
        if (!id || current().some((r) => r.id === id)) return current()
        const runs = () => current()
        try {
            const run = await opts.fetch(id)
            // Superseded: the URL names another run by now.
            if (opts.runId() !== id) return runs()
            if (run && opts.belongsTo(run, ownerId)) return withLinkedRun(runs(), run)
            toast.error(opts.notFoundText())
        } catch (err) {
            if (opts.runId() !== id) return runs()
            if (err instanceof ConnectError && err.code === Code.NotFound) toast.error(opts.notFoundText())
            else if (!(err instanceof ConnectError && err.code === Code.Unimplemented)) toast.error(errorMessage(err, opts.failedText()))
        }
        return runs()
    }

    /**
     * Scrolls the linked run's row into view once it is rendered, and moves
     * focus to it (the row is focusable with tabindex="-1"), so a screen
     * reader says where the link landed, not only the highlight shows it.
     */
    async function reveal() {
        const id = opts.runId()
        if (!id) return
        await nextTick()
        const row = document.querySelector<HTMLElement>(`[data-run-id="${CSS.escape(id)}"]`)
        if (!row) return
        row.focus({ preventScroll: true })
        row.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }

    return { place, reveal }
}
