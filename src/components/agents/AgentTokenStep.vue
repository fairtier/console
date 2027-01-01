<script setup lang="ts">
// The "create an access token" step of the AI agents page's setup guides.
// Three states: a button (with a word about reusing an existing token), the
// create form, and the freshly created secret, shown once.
//
// `accesses` picks the access choices it offers (read and operate for an
// agent's guide, manage and inspect for the API section), and `workspaceOwnable` lets a
// workspace administrator make the token the workspace's rather than their
// own (it then outlives them; workspace-api CreateWorkspaceAccessToken).
//
// The page makes the create call (`create`), not this component: each guide
// mounts its own instance, and a person who switches guides while the request
// is in flight unmounts this one. An event emitted after that is dropped, and
// the secret with it; the page's own handler still runs.
import { computed, nextTick, reactive, ref, useId, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { errorMessage, fieldViolations } from '../../api/errors'
import Icon from '../ui/Icon.vue'
import CopyButton from '../ui/CopyButton.vue'
import Segmented from '../ui/Segmented.vue'
import Spinner from '../ui/Spinner.vue'
import {
  EXPIRY_PRESETS,
  MAX_NAME_LENGTH,
  TOKEN_PLACEHOLDER,
  scopesFor,
  tokenViolationField,
  validateTokenName,
  type Access,
  type CreateTokenRequest,
  type ExpiryPreset,
  type TokenField,
} from '../../lib/agents'

const props = withDefaults(
  defineProps<{
    /** The secret on screen, or '' when none is. */
    secret: string
    /** What the name field starts with. */
    defaultName: string
    /** Creates the token and puts its secret on screen; rejects with the server's error. */
    create: (req: CreateTokenRequest) => Promise<void>
    /** The access choices offered, the first preselected. */
    accesses?: readonly Access[]
    /** Offer "owned by the workspace" (administrators only). */
    workspaceOwnable?: boolean
    /** Offer to paste an existing token instead (only where one would work). */
    reuseHint?: boolean
  }>(),
  { accesses: () => ['read', 'operate'] as const, workspaceOwnable: false, reuseHint: true },
)
const emit = defineEmits<{
  dismiss: []
}>()

const { t } = useI18n()
// Two of these can be open at once (an agent guide and API access).
const nameId = useId()
const expiryLabelId = useId()

const creating = ref(false)
const submitting = ref(false)
const form = reactive({ name: '', access: 'read' as Access, days: 90 as ExpiryPreset, workspaceOwned: false })
const ACCESS_LABEL: Record<Access, { label: string; hint: string }> = {
  read: { label: 'agentsUi.form.accessRead', hint: 'agentsUi.form.accessReadHint' },
  operate: { label: 'agentsUi.form.accessOperate', hint: 'agentsUi.form.accessOperateHint' },
  manage: { label: 'agentsUi.form.accessManage', hint: 'agentsUi.form.accessManageHint' },
  inspect: { label: 'agentsUi.form.accessInspect', hint: 'agentsUi.form.accessInspectHint' },
}
const errors = reactive<Record<TokenField, string>>({ name: '', scopes: '', expiresInDays: '' })
const formError = ref('')
const nameInput = ref<HTMLInputElement | null>(null)

const expiryOptions = computed(() => EXPIRY_PRESETS.map((d) => ({ value: String(d), label: t('agentsUi.form.days', { n: d }) })))
const expiryModel = computed({
  get: () => String(form.days),
  set: (v: string) => (form.days = Number(v) as ExpiryPreset),
})

// A server error describes the value that was sent; editing it clears that.
watch(() => form.name, () => (errors.name = ''))
watch(() => form.access, () => (errors.scopes = ''))
watch(() => form.days, () => (errors.expiresInDays = ''))

function clearErrors() {
  errors.name = ''
  errors.scopes = ''
  errors.expiresInDays = ''
  formError.value = ''
}

async function start() {
  clearErrors()
  form.name = props.defaultName
  form.access = props.accesses[0] ?? 'read'
  form.days = 90
  form.workspaceOwned = false
  creating.value = true
  await nextTick()
  nameInput.value?.focus()
  nameInput.value?.select()
}

function cancel() {
  creating.value = false
  clearErrors()
}

async function submit() {
  clearErrors()
  const invalid = validateTokenName(form.name)
  if (invalid) {
    errors.name = t(`agentsUi.validation.${invalid}`, { n: MAX_NAME_LENGTH })
    return
  }
  submitting.value = true
  try {
    await props.create({
      name: form.name.trim(),
      scopes: scopesFor(form.access),
      expiresInDays: form.days,
      workspaceOwned: props.workspaceOwnable && form.workspaceOwned,
    })
    creating.value = false
  } catch (err) {
    let placed = false
    for (const v of fieldViolations(err)) {
      const field = tokenViolationField(v.field)
      if (field) {
        errors[field] = v.description
        placed = true
      }
    }
    if (!placed) formError.value = errorMessage(err, t('agentsUi.toast.createFailed'))
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <!-- The secret, once -->
  <div
    v-if="secret"
    data-testid="agents-secret"
    class="rounded-xl p-4"
    style="background: var(--surface); border: 1.5px solid var(--clay); box-shadow: var(--shadow)"
  >
    <div class="mb-2 flex items-center gap-2 text-[14px] font-bold">
      <Icon name="lock" :size="16" :style="{ color: 'var(--clay)' }" />{{ t('agentsUi.reveal.title') }}
    </div>
    <div class="mb-3 text-[12.5px] leading-[1.5]" style="color: var(--clay-soft-ink)">{{ t('agentsUi.reveal.warning') }}</div>
    <div class="flex items-center gap-[10px]">
      <span
        data-testid="agents-secret-value"
        class="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap rounded-lg px-[11px] py-2 font-mono text-[13px]"
        style="color: var(--ink); background: var(--inset)"
        >{{ secret }}</span
      >
      <CopyButton :value="secret" :size="34" />
    </div>
    <button
      type="button"
      class="mt-3 h-[34px] cursor-pointer rounded-[9px] bg-transparent px-3 text-[12.5px] font-semibold"
      style="border: 1px solid var(--line); color: var(--ink-2)"
      @click="emit('dismiss')"
    >
      {{ t('agentsUi.reveal.dismiss') }}
    </button>
  </div>

  <!-- The form -->
  <form
    v-else-if="creating"
    data-testid="agents-create"
    class="rounded-xl p-4"
    style="background: var(--surface-2); border: 1px solid var(--line)"
    novalidate
    @submit.prevent="submit"
  >
    <label :for="nameId" class="mb-[6px] block text-[12.5px] font-semibold" style="color: var(--ink-2)">{{
      t('agentsUi.form.name')
    }}</label>
    <input
      :id="nameId"
      ref="nameInput"
      v-model="form.name"
      type="text"
      :maxlength="MAX_NAME_LENGTH + 20"
      :placeholder="t('agentsUi.form.namePlaceholder')"
      :aria-invalid="!!errors.name"
      class="h-10 w-full max-w-[420px] rounded-[10px] px-[13px] text-[13.5px] outline-none"
      :style="{ border: `1px solid ${errors.name ? 'var(--err)' : 'var(--line)'}`, background: 'var(--surface)', color: 'var(--ink)' }"
    />
    <div class="mt-1 text-[12px]" :style="{ color: errors.name ? 'var(--err)' : 'var(--ink-3)' }">
      {{ errors.name || t('agentsUi.form.nameHint') }}
    </div>

    <div class="mb-[6px] mt-4 text-[12.5px] font-semibold" style="color: var(--ink-2)">{{ t('agentsUi.form.access') }}</div>
    <div role="radiogroup" :aria-label="t('agentsUi.form.access')" class="grid gap-[10px]" style="grid-template-columns: repeat(auto-fit, minmax(220px, 1fr))">
      <label
        v-for="opt in accesses"
        :key="opt"
        class="flex cursor-pointer gap-[10px] rounded-[11px] p-[13px]"
        :style="{ background: 'var(--surface)', border: `1.5px solid ${form.access === opt ? 'var(--accent)' : 'var(--line)'}` }"
      >
        <input v-model="form.access" type="radio" name="agent-token-access" :value="opt" class="mt-[3px] flex-none self-start accent-[var(--accent)]" />
        <span>
          <span class="block text-[13.5px] font-semibold">{{ t(ACCESS_LABEL[opt].label) }}</span>
          <span class="mt-[3px] block text-[12.5px] leading-[1.45]" style="color: var(--ink-3)">{{ t(ACCESS_LABEL[opt].hint) }}</span>
        </span>
      </label>
    </div>
    <div v-if="errors.scopes" class="mt-1 text-[12px]" style="color: var(--err)">{{ errors.scopes }}</div>

    <div :id="expiryLabelId" class="mb-[6px] mt-4 text-[12.5px] font-semibold" style="color: var(--ink-2)">{{ t('agentsUi.form.expiry') }}</div>
    <div class="inline-block">
      <Segmented v-model="expiryModel" :options="expiryOptions" :aria-labelledby="expiryLabelId" />
    </div>
    <div v-if="errors.expiresInDays" class="mt-1 text-[12px]" style="color: var(--err)">{{ errors.expiresInDays }}</div>

    <label v-if="workspaceOwnable" data-testid="agents-workspace-owned" class="mt-4 flex cursor-pointer gap-[10px]">
      <input v-model="form.workspaceOwned" type="checkbox" class="mt-[3px] flex-none self-start accent-[var(--accent)]" />
      <span>
        <span class="block text-[13px] font-semibold">{{ t('agentsUi.form.workspaceOwned') }}</span>
        <span class="mt-[3px] block text-[12.5px] leading-[1.45]" style="color: var(--ink-3)">{{ t('agentsUi.form.workspaceOwnedHint') }}</span>
      </span>
    </label>

    <p v-if="formError" class="mb-0 mt-3 text-[13px]" style="color: var(--err)">{{ formError }}</p>

    <div class="mt-4 flex gap-[10px]">
      <button
        type="submit"
        class="flex h-[38px] cursor-pointer items-center gap-2 rounded-[10px] border-none px-4 text-[13px] font-semibold disabled:opacity-60"
        style="background: var(--accent); color: var(--accent-ink)"
        :disabled="submitting"
      >
        <Spinner v-if="submitting" :size="14" />
        {{ submitting ? t('agentsUi.form.creating') : t('agentsUi.form.create') }}
      </button>
      <button
        type="button"
        class="h-[38px] cursor-pointer rounded-[10px] bg-transparent px-[14px] text-[13px] font-semibold"
        style="border: 1px solid var(--line); color: var(--ink-2)"
        :disabled="submitting"
        @click="cancel"
      >
        {{ t('agentsUi.form.cancel') }}
      </button>
    </div>
  </form>

  <!-- Not started -->
  <div v-else class="flex flex-wrap items-center gap-3">
    <button
      type="button"
      class="flex h-[38px] cursor-pointer items-center gap-[7px] rounded-[10px] border-none px-4 text-[13px] font-semibold"
      style="background: var(--accent); color: var(--accent-ink); box-shadow: var(--shadow)"
      @click="start"
    >
      <Icon name="plus" :size="15" />
      {{ t('agentsUi.tokenStep.create') }}
    </button>
    <span v-if="reuseHint" class="text-[12.5px]" style="color: var(--ink-3)">{{ t('agentsUi.tokenStep.reuse', { placeholder: TOKEN_PLACEHOLDER }) }}</span>
  </div>
</template>
