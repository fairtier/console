import { ref, shallowRef } from 'vue'

export interface ConfirmOptions {
    title: string
    body: string
    /** Confirm button label. */
    confirmLabel: string
    /**
     * Dismiss button label (default "Cancel"). For a confirm whose action is
     * itself a cancel, where "Cancel" would read as the action.
     */
    cancelLabel?: string
    /** When true, the confirm button is styled destructively (default true). */
    danger?: boolean
    /**
     * When true, the dialog only informs: no Cancel button, and the one
     * button (confirmLabel) resolves false like a dismissal, since there is
     * nothing to go ahead with.
     */
    notice?: boolean
}

interface PendingConfirm extends ConfirmOptions {
    resolve: (ok: boolean) => void
}

// Module-level singleton so a single <ConfirmHost> mounted in the layout serves
// the whole app, and any view can `await confirm({...})`.
const current = shallowRef<PendingConfirm | null>(null)
const open = ref(false)

export function useConfirm() {
    function confirm(opts: ConfirmOptions): Promise<boolean> {
        return new Promise((resolve) => {
            current.value = { danger: true, ...opts, resolve }
            open.value = true
        })
    }

    function resolveWith(ok: boolean) {
        current.value?.resolve(ok)
        open.value = false
        current.value = null
    }

    return { confirm, resolveWith, current, open }
}
