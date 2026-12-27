// Shared visual language for async / lifecycle states across the console.
// Colours reference the design tokens defined in style.css.

export type LifecycleStatus =
    | 'active'
    | 'success'
    | 'running'
    | 'provisioning'
    | 'pending'
    | 'failed'
    | 'skipped'
    | 'cancelled'
    | 'cancelling'
    | 'off'
    | 'deprovisioning'
    | 'destroyed'

export interface ChipStyle {
    /** i18n key for the label, resolved by the component. */
    labelKey: string
    bg: string
    fg: string
    dot: string
}

const CHIPS: Record<LifecycleStatus, ChipStyle> = {
    active: { labelKey: 'status.active', bg: 'var(--ok-soft)', fg: 'var(--ok-ink)', dot: 'var(--ok)' },
    success: { labelKey: 'status.success', bg: 'var(--ok-soft)', fg: 'var(--ok-ink)', dot: 'var(--ok)' },
    running: { labelKey: 'status.running', bg: 'var(--info-soft)', fg: 'var(--info-ink)', dot: 'var(--info)' },
    provisioning: { labelKey: 'status.provisioning', bg: 'var(--warn-soft)', fg: 'var(--warn-ink)', dot: 'var(--warn)' },
    pending: { labelKey: 'status.pending', bg: 'var(--warn-soft)', fg: 'var(--warn-ink)', dot: 'var(--warn)' },
    failed: { labelKey: 'status.failed', bg: 'var(--err-soft)', fg: 'var(--err-ink)', dot: 'var(--err)' },
    // A workflow step not run because an earlier step failed.
    skipped: { labelKey: 'status.skipped', bg: 'var(--inset)', fg: 'var(--ink-3)', dot: 'var(--ink-3)' },
    // A run (or step) stopped by a cancel: neutral, not a failure, and apart
    // from skipped (a step that never ran).
    cancelled: { labelKey: 'status.cancelled', bg: 'var(--inset)', fg: 'var(--ink-2)', dot: 'var(--ink-2)' },
    // A running workflow run whose cancel was asked for: the worker has not
    // stopped it yet (WorkflowRun.cancel_requested_at).
    cancelling: { labelKey: 'status.cancelling', bg: 'var(--inset)', fg: 'var(--ink-2)', dot: 'var(--info)' },
    off: { labelKey: 'status.off', bg: 'var(--inset)', fg: 'var(--ink-3)', dot: 'var(--ink-3)' },
    deprovisioning: { labelKey: 'status.tearingDown', bg: 'var(--inset)', fg: 'var(--ink-3)', dot: 'var(--ink-3)' },
    destroyed: { labelKey: 'status.destroyed', bg: 'var(--inset)', fg: 'var(--ink-3)', dot: 'var(--ink-3)' },
}

export function chipFor(status: string): ChipStyle {
    return CHIPS[status as LifecycleStatus] ?? CHIPS.off
}
