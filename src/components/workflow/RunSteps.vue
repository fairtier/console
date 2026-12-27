<script setup lang="ts">
// The step timeline of one workflow run: per step its status, attempt,
// duration, the full error, a pipeline step's run warnings, and a link to the
// exact pipeline or transformation run it produced (where that run's details
// live). The step's name links to the target's whole run history.
import { useI18n } from 'vue-i18n'
import type { WorkflowStep, WorkflowStepRun } from '../../api/gen/workflow_pb.js'
import Icon from '../ui/Icon.vue'
import Spinner from '../ui/Spinner.vue'
import StatusChip from '../ui/StatusChip.vue'
import StepKindBadge from './StepKindBadge.vue'
import { attemptLabel, formatDuration, stepRunId, stepRunLink } from '../../lib/workflow'
import { runWarningText } from '../../lib/runWarnings'

const props = defineProps<{
    stepRuns: WorkflowStepRun[]
    /**
     * The workflow's steps as defined now, for each step's retries (a step
     * run does not carry them). A step since removed shows its attempt alone.
     */
    steps?: WorkflowStep[]
    /** Step run (by position) whose error is being explained right now. */
    explainingPosition?: number | null
    explainBusy?: boolean
}>()
const emit = defineEmits<{ explain: [step: WorkflowStepRun] }>()
const { t } = useI18n()

const DOT: Record<string, string> = {
    success: 'var(--ok)',
    failed: 'var(--err)',
    running: 'var(--info)',
    pending: 'var(--ink-3)',
    skipped: 'var(--line)',
    cancelled: 'var(--ink-2)',
}

// The target's whole run history (?pipeline= / ?transformation=).
function historyLink(s: WorkflowStepRun) {
    return s.kind === 'transformation'
        ? { name: 'transformations', query: { transformation: s.refId } }
        : { name: 'pipelines', query: { pipeline: s.refId } }
}
function attempt(s: WorkflowStepRun) {
    const def = props.steps?.find((d) => d.kind === s.kind && d.refId === s.refId)
    return attemptLabel(s.attempt, def ? (def.retries ?? 0) : undefined)
}
function attemptText(s: WorkflowStepRun): string {
    const a = attempt(s)
    if (!a) return ''
    return a.of ? t('workflowsUi.detail.attemptOf', { n: a.attempt, of: a.of }) : t('workflowsUi.detail.attempt', { n: a.attempt })
}
</script>

<template>
    <ol style="list-style:none; margin:0; padding:4px 0 2px;">
        <li
            v-for="(s, i) in stepRuns"
            :key="s.position"
            data-testid="workflow-step-run"
            style="display:grid; grid-template-columns:18px 1fr; gap:10px;"
        >
            <!-- rail -->
            <div style="display:flex; flex-direction:column; align-items:center;">
                <span
                    :class="s.status === 'running' ? 'animate-pulse' : ''"
                    :style="{ width: '10px', height: '10px', marginTop: '9px', borderRadius: '50%', flex: 'none', background: DOT[s.status] ?? 'var(--ink-3)', boxShadow: '0 0 0 3px var(--inset)' }"
                />
                <span v-if="i < stepRuns.length - 1" style="flex:1; width:2px; background:var(--line); margin-top:2px;" />
            </div>

            <div :style="{ padding: '4px 0 12px', minWidth: 0, opacity: s.status === 'skipped' ? 0.6 : 1 }">
                <div style="display:flex; align-items:center; gap:9px; flex-wrap:wrap;">
                    <span style="font-size:12px; font-weight:700; color:var(--ink-3);">{{ s.position + 1 }}</span>
                    <StepKindBadge :kind="s.kind" :size="22" />
                    <RouterLink
                        :to="historyLink(s)"
                        style="font-weight:600; font-size:13.5px; color:var(--ink); text-decoration:none;"
                        class="hover:underline"
                    >{{ s.name }}</RouterLink>
                    <StatusChip :status="s.status" />
                    <span
                        v-if="attemptText(s)"
                        data-testid="step-run-attempt"
                        style="font-size:11.5px; font-weight:600; color:var(--ink-3); white-space:nowrap;"
                    >{{ attemptText(s) }}</span>
                    <span
                        v-if="s.warnings.length"
                        data-testid="step-run-warning-count"
                        style="display:inline-flex; align-items:center; gap:4px; font-size:11.5px; font-weight:600; color:var(--warn-ink);"
                    ><Icon name="info" :size="12" />{{ t('pipelinesUi.runWarnings.count', { n: s.warnings.length }, s.warnings.length) }}</span>
                    <span v-if="s.startedAt" style="display:inline-flex; align-items:center; gap:4px; white-space:nowrap; font-size:12px; color:var(--ink-3); font-variant-numeric:tabular-nums;" :title="s.startedAt">
                        <Icon name="clock" :size="12" />{{ formatDuration(s.startedAt, s.completedAt) }}
                    </span>
                    <RouterLink
                        v-if="stepRunLink(s)"
                        :to="stepRunLink(s)!"
                        :title="stepRunId(s)"
                        data-testid="step-run-link"
                        style="display:inline-flex; align-items:center; gap:3px; font-size:12px; font-weight:600; color:var(--accent); text-decoration:none; margin-left:auto;"
                    >{{ s.kind === 'transformation' ? t('workflowsUi.detail.openTransformationRun') : t('workflowsUi.detail.openPipelineRun') }}<Icon name="arrowRight" :size="12" /></RouterLink>
                </div>

                <div
                    v-if="s.errorMessage"
                    :style="s.status === 'cancelled' || s.status === 'skipped' ? { background: 'var(--inset)', color: 'var(--ink-2)' } : {}"
                    style="margin-top:7px; padding:9px 11px; border-radius:10px; background:var(--err-soft); color:var(--err-ink); font-family:'JetBrains Mono',monospace; font-size:12px; line-height:1.5; white-space:pre-wrap; word-break:break-word; max-height:220px; overflow:auto;"
                >{{ s.errorMessage }}</div>
                <!-- A step can succeed and still have loaded only part of its
                     source (one page of a paginated API). -->
                <ul
                    v-if="s.warnings.length"
                    data-testid="step-run-warnings"
                    style="margin:7px 0 0; padding:9px 11px; list-style:none; border-radius:10px; background:var(--warn-soft); color:var(--warn-ink); font-size:12.5px; line-height:1.5; word-break:break-word;"
                >
                    <li v-for="(w, wi) in s.warnings" :key="wi" :data-code="w.code">{{ runWarningText(w, t) }}</li>
                </ul>
                <button
                    v-if="s.status === 'failed' && stepRunId(s)"
                    type="button"
                    :disabled="explainBusy"
                    style="display:inline-flex; align-items:center; gap:6px; margin-top:6px; padding:3px 8px; border:1px solid var(--line); border-radius:7px; background:var(--surface); cursor:pointer; font-family:inherit; font-size:11.5px; font-weight:600; color:var(--ink-2);"
                    @click="emit('explain', s)"
                >
                    <Spinner v-if="explainBusy && explainingPosition === s.position" :size="11" />
                    <Icon v-else name="sparkle" :size="11" />
                    {{ t('explainUi.button') }}
                </button>
            </div>
        </li>
    </ol>
</template>
