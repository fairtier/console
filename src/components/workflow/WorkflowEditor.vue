<script setup lang="ts">
// Create/edit form for one workflow: name, description, schedule, enabled and
// the ordered step builder, each step with its failure options (retries, the
// delay before the first retry, and whether a failure stops the run). Saves through WorkflowService itself and emits the
// stored workflow; the list owns everything else.
import { computed, reactive, ref, useId, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { ConnectError, Code } from '@connectrpc/connect'
import { workflowClient } from '../../api'
import { displayNameRefused, errorMessage, fieldViolations } from '../../api/errors'
import { displayNameRefusedLocally } from '../../lib/displayName'
import type { Workflow } from '../../api/gen/workflow_pb.js'
import type { Pipeline } from '../../api/gen/pipeline_pb.js'
import type { Transformation } from '../../api/gen/transformation_pb.js'
import Icon from '../ui/Icon.vue'
import Segmented from '../ui/Segmented.vue'
import Select from '../ui/Select.vue'
import Spinner from '../ui/Spinner.vue'
import Toggle from '../ui/Toggle.vue'
import ScheduleField from '../ui/ScheduleField.vue'
import StepKindBadge from './StepKindBadge.vue'
import { useToast } from '../../composables/useToast'
import { useCronText } from '../../composables/useCronText'
import type { SelectOption } from '../../lib/select'
import { deriveResourceName, isValidResourceName } from '../../lib/pipelineName'
import {
  MAX_RETRY_DELAY_SECONDS,
  MAX_STEP_RETRIES,
  MAX_WORKFLOW_STEPS,
  addStep,
  draftFromStep,
  formatSeconds,
  retryDelays,
  stepInput,
  stepOptionErrors,
  stepOptionsValid,
  type OnFailure,
  canAddStep,
  moveStep,
  parseStepKey,
  removeStep,
  stepKey,
  stepWarnings,
  usedStepKeys,
  violationTarget,
  type FormField,
  type StepDraft,
  type StepWarning,
} from '../../lib/workflow'

const props = defineProps<{
  /** The workflow being edited; null creates a new one. */
  workflow: Workflow | null
  pipelines: Pipeline[]
  transformations: Transformation[]
}>()

const emit = defineEmits<{
  saved: [workflow: Workflow]
  cancel: []
}>()

const { t } = useI18n()
// Ids that tie a step's labels and errors to its controls (aria-labelledby,
// aria-describedby): unique per editor, per step.
const uid = useId()
const optionsErrorId = (i: number) => `${uid}-step-${i}-options-error`
// Each invalid option's own message, so the input it is about names it even
// when both are invalid at once.
const retriesErrorId = (i: number) => `${optionsErrorId(i)}-retries`
const retryDelayErrorId = (i: number) => `${optionsErrorId(i)}-delay`
const onFailureLabelId = (i: number) => `${uid}-step-${i}-on-failure`
const toast = useToast()
const cronText = useCronText()

const form = reactive({
  name: props.workflow?.displayName || props.workflow?.name || '',
  // The name in files (the API's slug): workflows/<slug>.yaml. Fixed once the
  // workflow exists.
  slug: props.workflow?.slug ?? '',
  description: props.workflow?.description ?? '',
  schedule: props.workflow?.schedule ?? '',
  enabled: props.workflow?.enabled ?? true,
})
const steps = ref<StepDraft[]>((props.workflow?.steps ?? []).map(draftFromStep))
const saving = ref(false)

// Server-side validation, placed on the field it names (see violationTarget).
const fieldErrors = reactive<Record<FormField, string>>({ name: '', slug: '', description: '', schedule: '', steps: '' })
const stepErrors = ref<Record<number, string>>({})
watch(() => form.name, () => {
  fieldErrors.name = ''
  fieldErrors.slug = ''
})

// As in the pipeline wizard: the name in files follows the name while
// creating until the user types one of their own; emptying it hands it back.
const slugTouched = ref(false)
watch(
  () => form.name,
  (name) => {
    if (!props.workflow && !slugTouched.value) form.slug = deriveResourceName(name)
  },
  { immediate: true },
)
function onSlugInput(value: string) {
  form.slug = value.trim().toLowerCase()
  slugTouched.value = form.slug !== ''
  fieldErrors.slug = ''
}
const slugInvalid = computed(() => !props.workflow && !!form.slug && !isValidResourceName(form.slug))
watch(() => form.description, () => (fieldErrors.description = ''))
watch(() => form.schedule, () => (fieldErrors.schedule = ''))
watch(steps, () => {
  fieldErrors.steps = ''
  stepErrors.value = {}
}, { deep: true })

// --- Step targets -------------------------------------------------------------

// Names the definition carried when it was loaded: a target deleted since the
// lists were fetched still shows what it was.
const loadedNames = new Map((props.workflow?.steps ?? []).map((s) => [`${s.kind}:${s.refId}`, s.name]))

function targetName(step: StepDraft): string {
  const list = step.kind === 'pipeline' ? props.pipelines : props.transformations
  const target = list.find((x) => x.id === step.refId)
  return (target && (target.displayName || target.name)) || loadedNames.get(stepKey(step)) || step.refId
}
function targetSchedule(step: StepDraft): string {
  const list = step.kind === 'pipeline' ? props.pipelines : props.transformations
  return list.find((x) => x.id === step.refId)?.schedule ?? ''
}

const used = computed(() => usedStepKeys(steps.value))
const full = computed(() => !canAddStep(steps.value))

const pickerOptions = computed<SelectOption<string>[]>(() => {
  const opt = (kind: 'pipeline' | 'transformation', id: string, name: string, group: string) => {
    const key = stepKey({ kind, refId: id })
    const taken = used.value.has(key)
    return { value: key, label: taken ? `${name} — ${t('workflowsUi.form.alreadyUsed')}` : name, disabled: taken, group }
  }
  return [
    ...props.pipelines.map((p) => opt('pipeline', p.id, p.displayName || p.name, t('workflowsUi.form.groupPipelines'))),
    ...props.transformations.map((x) => opt('transformation', x.id, x.displayName || x.name, t('workflowsUi.form.groupTransformations'))),
  ]
})
// The picker is an "add" action, not a field: choosing appends the step and
// the control goes back to its placeholder.
const picked = ref('')
watch(picked, (key) => {
  if (!key) return
  const step = parseStepKey(key)
  if (step) steps.value = addStep(steps.value, step)
  picked.value = ''
})

function move(i: number, delta: -1 | 1) {
  steps.value = moveStep(steps.value, i, delta)
}
function remove(i: number) {
  steps.value = removeStep(steps.value, i)
}

// --- Failure options (per step) ---------------------------------------------------

// A number input gives '' while it is being cleared: NaN, which the range
// check refuses until a number is typed.
function setNumber(i: number, field: 'retries' | 'retryDelaySeconds', raw: string) {
  const step = steps.value[i]
  if (!step) return
  step[field] = raw.trim() === '' ? Number.NaN : Number(raw)
  // No retries disables the delay input: a delay left invalid there would
  // block the save with no way to fix it, so it goes back to none.
  if (field === 'retries' && step.retries === 0 && stepOptionErrors(step).retryDelaySeconds) step.retryDelaySeconds = 0
}
function setOnFailure(i: number, value: OnFailure) {
  const step = steps.value[i]
  if (step) step.onFailure = value
}
const onFailureOptions = computed<{ value: OnFailure; label: string }[]>(() => [
  { value: 'stop', label: t('workflowsUi.form.onFailureStop') },
  { value: 'continue', label: t('workflowsUi.form.onFailureContinue') },
])
function delayHint(step: StepDraft): string {
  if (!(step.retries > 0) || Object.keys(stepOptionErrors(step)).length) return ''
  if (step.retryDelaySeconds === 0) return t('workflowsUi.form.retryAtOnce')
  return t('workflowsUi.form.retryWaits', { waits: retryDelays(step.retryDelaySeconds, step.retries).map(formatSeconds).join(', ') })
}

// --- Warnings -------------------------------------------------------------------

const warnings = computed(() => stepWarnings(steps.value, props.pipelines, props.transformations))

function warningText(step: StepDraft, w: StepWarning): string {
  switch (w.type) {
    case 'ownSchedule':
      return t(step.kind === 'pipeline' ? 'workflowsUi.warn.ownSchedulePipeline' : 'workflowsUi.warn.ownScheduleTransformation', {
        schedule: w.schedule,
        human: cronText.summarize(w.schedule) || w.schedule,
      })
    case 'triggerAfter':
      return t('workflowsUi.warn.triggerAfter', { pipeline: w.pipelineName, step: w.pipelineStep + 1 })
    case 'disabled':
      return t(step.kind === 'pipeline' ? 'workflowsUi.warn.disabledPipeline' : 'workflowsUi.warn.disabledTransformation')
    case 'missing':
      return t('workflowsUi.warn.missing')
  }
}
// Where the fix lives: the pipeline's edit page, or the transformations list
// opened on that transformation. A new tab, so the half-built workflow stays.
function fixLink(step: StepDraft) {
  return step.kind === 'pipeline'
    ? { name: 'pipeline-new', query: { id: step.refId } }
    : { name: 'transformations', query: { transformation: step.refId } }
}

// --- Save -----------------------------------------------------------------------

const scheduleInvalid = computed(() => !!cronText.error(form.schedule))
const optionsInvalid = computed(() => !stepOptionsValid(steps.value))
const submitDisabled = computed(
  () => saving.value || !form.name.trim() || slugInvalid.value || steps.value.length === 0 || scheduleInvalid.value || optionsInvalid.value,
)

function applyServerErrors(err: unknown) {
  let placed = false
  for (const v of fieldViolations(err)) {
    const target = violationTarget(v.field)
    if (!target) continue
    placed = true
    // The server's text is English; a refused display name has its own.
    const text = v.field === 'display_name' ? t('common.displayNameSpaces') : v.description
    if ('step' in target) stepErrors.value = { ...stepErrors.value, [target.step]: text }
    else if (!fieldErrors[target.field]) fieldErrors[target.field] = text
  }
  // A duplicate comes back as AlreadyExists without a field: the name, or the
  // name in files when the user typed one.
  if (!placed && err instanceof ConnectError && err.code === Code.AlreadyExists) {
    if (!props.workflow && slugTouched.value) fieldErrors.slug = t('workflowsUi.form.slugTaken')
    else fieldErrors.name = err.rawMessage
  }
}

async function submit() {
  if (submitDisabled.value) return
  // The server's rule, on the name it will be sent.
  if (displayNameRefusedLocally(form.name.trim())) {
    fieldErrors.name = t('common.displayNameSpaces')
    return
  }
  saving.value = true
  // name is the same label for an API that predates display_name.
  const body = {
    name: form.name.trim(),
    displayName: form.name.trim(),
    description: form.description.trim(),
    schedule: form.schedule.trim(),
    steps: steps.value.map(stepInput),
  }
  try {
    let saved: Workflow | undefined
    if (props.workflow) {
      // The slug is a precondition (the workflow's own), never a change.
      const resp = await workflowClient.updateWorkflow({ id: props.workflow.id, expectedVersion: props.workflow.version, enabled: form.enabled, slug: form.slug, ...body })
      saved = resp.workflow
      toast.success(t('workflowsUi.toast.updated'))
    } else {
      // enabled is optional on create (absent = on); an API older than the
      // field ignores it and creates the workflow enabled.
      // Only a name the user typed: a proposed one is the server's to derive,
      // which also makes it free (-2, -3 …) when it is taken.
      const resp = await workflowClient.createWorkflow({ ...body, slug: slugTouched.value ? form.slug : '', enabled: form.enabled })
      saved = resp.workflow
      toast.success(t('workflowsUi.toast.created'))
    }
    if (saved) emit('saved', saved)
  } catch (err) {
    applyServerErrors(err)
    // A refused name is said on its input alone.
    if (!displayNameRefused(err)) toast.error(errorMessage(err, t('workflowsUi.toast.saveFailed')))
  } finally {
    saving.value = false
  }
}

const inputStyle = (error: string) => ({
  width: '100%', height: '40px', padding: '0 13px', borderRadius: '11px',
  border: `1px solid ${error ? 'var(--err)' : 'var(--line)'}`,
  background: 'var(--surface-2)', color: 'var(--ink)', fontFamily: 'inherit', fontSize: '14px', outline: 'none',
})
const numberStyle = (error: boolean) => ({
  width: '64px', height: '34px', padding: '0 9px', borderRadius: '9px',
  border: `1px solid ${error ? 'var(--err)' : 'var(--line)'}`,
  background: 'var(--surface)', color: 'var(--ink)', fontFamily: 'inherit', fontSize: '13px', outline: 'none',
})
const iconBtn = (disabled: boolean) => ({
  width: '28px', height: '28px', border: 'none', borderRadius: '8px', background: 'transparent',
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  color: disabled ? 'var(--line)' : 'var(--ink-3)', cursor: disabled ? 'default' : 'pointer',
})
</script>

<template>
  <div
    data-testid="workflow-editor"
    style="background:var(--surface); border:1px solid var(--line); border-radius:18px; box-shadow:var(--shadow); padding:26px; margin-bottom:22px;"
  >
    <h2 style="margin:0 0 16px; font-size:18px; font-weight:700; letter-spacing:-.01em;">
      {{ workflow ? t('workflowsUi.form.editTitle') : t('workflowsUi.form.createTitle') }}
    </h2>

    <div style="display:grid; grid-template-columns:1fr 1fr; gap:16px;">
      <div>
        <label style="display:block;">
          <span style="display:block; font-size:12.5px; font-weight:700; color:var(--ink-2); margin-bottom:6px;">{{ t('workflowsUi.form.name') }}</span>
          <input
            v-model="form.name"
            type="text"
            :placeholder="t('workflowsUi.form.namePlaceholder')"
            data-testid="workflow-name"
            :aria-invalid="!!fieldErrors.name"
            :aria-describedby="fieldErrors.name ? 'workflow-name-error' : undefined"
            :style="inputStyle(fieldErrors.name)"
          />
        </label>
        <span v-if="fieldErrors.name" id="workflow-name-error" role="alert" data-testid="workflow-name-error" style="display:block; margin-top:6px; font-size:12px; color:var(--err);">{{ fieldErrors.name }}</span>
        <label style="display:block; margin-top:12px;">
          <span style="display:block; font-size:12.5px; font-weight:700; color:var(--ink-2); margin-bottom:6px;">{{ t('workflowsUi.form.slug') }}</span>
          <input
            :value="form.slug"
            type="text"
            :disabled="!!workflow"
            :placeholder="t('workflowsUi.form.slugPlaceholder')"
            data-testid="workflow-slug"
            spellcheck="false"
            autocapitalize="off"
            :aria-invalid="!!fieldErrors.slug || slugInvalid"
            :aria-describedby="fieldErrors.slug || slugInvalid ? 'workflow-slug-error' : undefined"
            :style="{ ...inputStyle(fieldErrors.slug || (slugInvalid ? 'invalid' : '')), fontFamily: `'JetBrains Mono',monospace`, opacity: workflow ? 0.7 : 1 }"
            @input="onSlugInput(($event.target as HTMLInputElement).value)"
          />
        </label>
        <span v-if="fieldErrors.slug || slugInvalid" id="workflow-slug-error" style="display:block; margin-top:6px; font-size:12px; color:var(--err);">{{ fieldErrors.slug || t('workflowsUi.form.slugInvalid') }}</span>
        <span v-else style="display:block; margin-top:6px; font-size:12px; color:var(--ink-3);">{{ workflow ? (form.slug ? t('workflowsUi.form.slugFixed', { path: `workflows/${form.slug}.yaml` }) : '') : t('workflowsUi.form.slugHint', { path: `workflows/${form.slug || '…'}.yaml` }) }}</span>
      </div>
      <div>
        <ScheduleField
          v-model="form.schedule"
          :label="t('workflowsUi.form.schedule')"
          :placeholder="t('workflowsUi.form.schedulePlaceholder')"
          :empty-hint="t('workflowsUi.form.scheduleManual')"
          :error="fieldErrors.schedule"
        />
      </div>
    </div>

    <label style="display:block; margin-top:14px;">
      <span style="display:block; font-size:12.5px; font-weight:700; color:var(--ink-2); margin-bottom:6px;">{{ t('workflowsUi.form.description') }}</span>
      <textarea
        v-model="form.description"
        rows="2"
        :placeholder="t('workflowsUi.form.descriptionPlaceholder')"
        :aria-invalid="!!fieldErrors.description"
        :aria-describedby="fieldErrors.description ? 'workflow-description-error' : undefined"
        :style="{ ...inputStyle(fieldErrors.description), height: 'auto', padding: '10px 13px', lineHeight: 1.5, resize: 'vertical' }"
      ></textarea>
    </label>
    <span v-if="fieldErrors.description" id="workflow-description-error" role="alert" style="display:block; margin-top:6px; font-size:12px; color:var(--err);">{{ fieldErrors.description }}</span>

    <div style="display:flex; align-items:center; gap:12px; margin-top:14px;">
      <Toggle v-model="form.enabled" :aria-label="t('workflowsUi.form.enabled')" />
      <div>
        <div style="font-size:13px; font-weight:700; color:var(--ink-2);">{{ t('workflowsUi.form.enabled') }}</div>
        <div style="font-size:12px; color:var(--ink-3);">{{ t(workflow ? 'workflowsUi.form.enabledHint' : 'workflowsUi.form.enabledOnCreate') }}</div>
      </div>
    </div>

    <!-- Step builder -->
    <div style="margin-top:20px;">
      <div style="display:flex; align-items:baseline; justify-content:space-between; gap:12px; margin-bottom:4px;">
        <span style="font-size:12.5px; font-weight:700; color:var(--ink-2);">{{ t('workflowsUi.form.steps') }}</span>
        <span style="font-size:11.5px; color:var(--ink-3);">{{ steps.length }} / {{ MAX_WORKFLOW_STEPS }}</span>
      </div>
      <div style="font-size:12px; color:var(--ink-3); margin-bottom:10px; line-height:1.5;">{{ t('workflowsUi.form.stepsHint') }}</div>

      <div
        :style="{ border: `1px solid ${fieldErrors.steps ? 'var(--err)' : 'var(--line)'}`, borderRadius: '13px', overflow: 'hidden', background: 'var(--surface-2)' }"
      >
        <div v-if="steps.length === 0" style="padding:16px; font-size:13px; color:var(--ink-3);">{{ t('workflowsUi.form.stepsEmpty') }}</div>
        <div
          v-for="(step, i) in steps"
          :key="stepKey(step)"
          data-testid="workflow-step"
          :style="{ padding: '10px 12px', borderTop: i === 0 ? 'none' : '1px solid var(--line-2)' }"
        >
          <div style="display:flex; align-items:center; gap:10px;">
            <span style="width:20px; text-align:right; font-size:12px; font-weight:700; color:var(--ink-3); flex:none;">{{ i + 1 }}</span>
            <StepKindBadge :kind="step.kind" :size="26" />
            <div style="flex:1; min-width:0;">
              <div style="font-weight:600; font-size:13.5px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">{{ targetName(step) }}</div>
              <div style="font-size:11.5px; color:var(--ink-3);">
                {{ step.kind === 'pipeline' ? t('workflowsUi.kind.pipeline') : t('workflowsUi.kind.transformation') }}
                <template v-if="targetSchedule(step)"> · {{ cronText.summarize(targetSchedule(step)) || targetSchedule(step) }}</template>
              </div>
            </div>
            <button type="button" :title="t('workflowsUi.form.moveUp')" :aria-label="t('workflowsUi.form.moveUp')" :disabled="i === 0" :style="iconBtn(i === 0)" @click="move(i, -1)">
              <Icon name="chevronUp" :size="16" />
            </button>
            <button type="button" :title="t('workflowsUi.form.moveDown')" :aria-label="t('workflowsUi.form.moveDown')" :disabled="i === steps.length - 1" :style="iconBtn(i === steps.length - 1)" @click="move(i, 1)">
              <Icon name="chevronDown" :size="16" />
            </button>
            <button type="button" :title="t('workflowsUi.form.remove')" :aria-label="t('workflowsUi.form.remove')" :style="iconBtn(false)" @click="remove(i)">
              <Icon name="x" :size="15" />
            </button>
          </div>

          <!-- Failure options: what happens when this step fails. -->
          <div
            data-testid="workflow-step-options"
            style="display:flex; align-items:flex-start; flex-wrap:wrap; gap:10px 18px; margin:8px 0 0 30px;"
          >
            <label style="display:flex; flex-direction:column; gap:4px;">
              <span style="font-size:11.5px; font-weight:700; color:var(--ink-3);">{{ t('workflowsUi.form.retries') }}</span>
              <input
                type="number"
                min="0"
                :max="MAX_STEP_RETRIES"
                step="1"
                inputmode="numeric"
                data-testid="workflow-step-retries"
                :value="Number.isNaN(step.retries) ? '' : step.retries"
                :aria-invalid="!!stepOptionErrors(step).retries"
                :aria-describedby="stepOptionErrors(step).retries ? retriesErrorId(i) : undefined"
                :style="numberStyle(!!stepOptionErrors(step).retries)"
                @input="setNumber(i, 'retries', ($event.target as HTMLInputElement).value)"
              />
            </label>
            <label style="display:flex; flex-direction:column; gap:4px;">
              <span style="font-size:11.5px; font-weight:700; color:var(--ink-3);">{{ t('workflowsUi.form.retryDelay') }}</span>
              <span style="display:flex; align-items:center; gap:6px;">
                <input
                  type="number"
                  min="0"
                  :max="MAX_RETRY_DELAY_SECONDS"
                  step="1"
                  inputmode="numeric"
                  data-testid="workflow-step-retry-delay"
                  :value="Number.isNaN(step.retryDelaySeconds) ? '' : step.retryDelaySeconds"
                  :disabled="step.retries === 0"
                  :aria-invalid="!!stepOptionErrors(step).retryDelaySeconds"
                  :aria-describedby="stepOptionErrors(step).retryDelaySeconds ? retryDelayErrorId(i) : undefined"
                  :style="{ ...numberStyle(!!stepOptionErrors(step).retryDelaySeconds), width: '84px', opacity: step.retries === 0 ? 0.55 : 1 }"
                  @input="setNumber(i, 'retryDelaySeconds', ($event.target as HTMLInputElement).value)"
                />
                <span style="font-size:12px; color:var(--ink-3);">{{ t('workflowsUi.form.seconds') }}</span>
              </span>
            </label>
            <div style="display:flex; flex-direction:column; gap:4px;">
              <span :id="onFailureLabelId(i)" style="font-size:11.5px; font-weight:700; color:var(--ink-3);">{{ t('workflowsUi.form.onFailure') }}</span>
              <Segmented
                :aria-labelledby="onFailureLabelId(i)"
                :model-value="step.onFailure"
                :options="onFailureOptions"
                data-testid="workflow-step-on-failure"
                @update:model-value="(v: OnFailure) => setOnFailure(i, v)"
              />
            </div>
          </div>
          <div
            v-if="stepOptionErrors(step).retries || stepOptionErrors(step).retryDelaySeconds"
            :id="optionsErrorId(i)"
            data-testid="workflow-step-options-error"
            role="alert"
            style="margin:6px 0 0 30px; font-size:12px; color:var(--err);"
          ><span v-if="stepOptionErrors(step).retries" :id="retriesErrorId(i)">{{ t('workflowsUi.form.retriesInvalid', { max: MAX_STEP_RETRIES }) }}</span><template v-if="stepOptionErrors(step).retries && stepOptionErrors(step).retryDelaySeconds">{{ ' ' }}</template><span v-if="stepOptionErrors(step).retryDelaySeconds" :id="retryDelayErrorId(i)">{{ t('workflowsUi.form.retryDelayInvalid', { max: MAX_RETRY_DELAY_SECONDS }) }}</span></div>
          <div
            v-else-if="delayHint(step) || step.onFailure === 'continue'"
            data-testid="workflow-step-options-hint"
            style="margin:6px 0 0 30px; font-size:12px; color:var(--ink-3); line-height:1.5;"
          >{{ [delayHint(step), step.onFailure === 'continue' ? t('workflowsUi.form.onFailureContinueHint') : ''].filter(Boolean).join(' ') }}</div>

          <div v-if="stepErrors[i]" style="margin:6px 0 0 30px; font-size:12px; color:var(--err);">{{ stepErrors[i] }}</div>

          <div
            v-for="(w, wi) in warnings[i] ?? []"
            :key="wi"
            data-testid="workflow-step-warning"
            :style="{
              display: 'flex', alignItems: 'flex-start', gap: '8px', margin: '8px 0 0 30px', padding: '8px 11px',
              borderRadius: '10px', fontSize: '12.5px', lineHeight: 1.5,
              background: w.type === 'missing' ? 'var(--err-soft)' : 'var(--warn-soft)',
              color: w.type === 'missing' ? 'var(--err-ink)' : 'var(--warn-ink)',
            }"
          >
            <Icon name="danger" :size="14" :style="{ flex: 'none', marginTop: '2px' }" />
            <div>
              {{ warningText(step, w) }}
              <RouterLink
                v-if="w.type !== 'missing'"
                :to="fixLink(step)"
                target="_blank"
                style="margin-left:4px; font-weight:700; color:inherit; text-decoration:underline; white-space:nowrap;"
              >{{ step.kind === 'pipeline' ? t('workflowsUi.warn.openPipeline') : t('workflowsUi.warn.openTransformation') }}</RouterLink>
            </div>
          </div>
        </div>
      </div>
      <span v-if="fieldErrors.steps" style="display:block; margin-top:6px; font-size:12px; color:var(--err);">{{ fieldErrors.steps }}</span>

      <div style="margin-top:10px; max-width:380px;">
        <Select
          v-model="picked"
          :options="pickerOptions"
          :placeholder="t('workflowsUi.form.addStep')"
          :aria-label="t('workflowsUi.form.addStep')"
          :disabled="full"
        />
        <span v-if="full" style="display:block; margin-top:6px; font-size:12px; color:var(--ink-3);">{{ t('workflowsUi.form.stepsFull', { max: MAX_WORKFLOW_STEPS }) }}</span>
      </div>
    </div>

    <div style="display:flex; justify-content:flex-end; align-items:center; gap:12px; margin-top:22px;">
      <button
        type="button"
        @click="emit('cancel')"
        style="border:none; background:transparent; color:var(--ink-2); font-family:inherit; font-size:13px; font-weight:700; cursor:pointer;"
      >{{ t('workflowsUi.form.cancel') }}</button>
      <button
        type="button"
        @click="submit"
        :disabled="submitDisabled"
        :style="{
          display: 'flex', alignItems: 'center', gap: '8px', height: '42px', padding: '0 20px',
          border: 'none', borderRadius: '11px', background: 'var(--accent)', color: 'var(--accent-ink)',
          fontFamily: 'inherit', fontSize: '14px', fontWeight: 600, boxShadow: 'var(--shadow)',
          opacity: submitDisabled ? 0.5 : 1,
          cursor: submitDisabled ? 'not-allowed' : 'pointer',
        }"
      >
        <Spinner v-if="saving" :size="16" />
        {{ workflow ? t('workflowsUi.form.save') : t('workflowsUi.form.create') }}
      </button>
    </div>
  </div>
</template>
