<script setup lang="ts">
// One segment per step, coloured by the step's state: a run's shape at a
// glance — how far it got and where it stopped — without expanding it. A
// step that succeeded with warnings is amber and striped, so it reads apart
// from a clean success without relying on colour; its title says why.
import { useI18n } from 'vue-i18n'
import type { WorkflowStepRun } from '../../api/gen/workflow_pb.js'
import { stepState, type StepState } from '../../lib/workflow'

defineProps<{ stepRuns: WorkflowStepRun[] }>()
const { t } = useI18n()

const BACKGROUNDS: Record<StepState, string> = {
    success: 'var(--ok)',
    warned: 'repeating-linear-gradient(135deg, var(--warn) 0 3px, var(--warn-ink) 3px 4.5px)',
    failed: 'var(--err)',
    running: 'var(--info)',
    pending: 'var(--line)',
    skipped: 'var(--line-2)',
    // Stopped by a cancel: neutral, not a failure.
    cancelled: 'var(--ink-3)',
}

function title(s: WorkflowStepRun): string {
    const head = `${s.position + 1} · ${s.name}: ${t(`status.${s.status}`)}`
    if (stepState(s) !== 'warned') return head
    return `${head}, ${t('pipelinesUi.runWarnings.count', { n: s.warnings.length }, s.warnings.length)}`
}
</script>

<template>
    <div style="display:flex; gap:3px; align-items:center; min-width:0;" aria-hidden="true">
        <span
            v-for="s in stepRuns"
            :key="s.position"
            :title="title(s)"
            :data-state="stepState(s)"
            data-testid="step-progress-segment"
            :class="s.status === 'running' ? 'animate-pulse' : ''"
            :style="{
                flex: '1 1 0', maxWidth: '28px', minWidth: '6px', height: '7px', borderRadius: '4px',
                background: BACKGROUNDS[stepState(s)],
                outline: s.status === 'skipped' ? '1px dashed var(--line)' : 'none',
                outlineOffset: '-1px',
            }"
        />
    </div>
</template>
