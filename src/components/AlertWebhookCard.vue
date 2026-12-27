<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { ConnectError, Code } from '@connectrpc/connect'
import { alertWebhookClient } from '../api'
import { errorMessage, versionConflict } from '../api/errors'
import Icon from './ui/Icon.vue'
import Spinner from './ui/Spinner.vue'
import { useToast } from '../composables/useToast'
import { useConfirm } from '../composables/useConfirm'
import { useRoleStore } from '../stores/role'

// The workspace's failure webhook: one address the workspace itself POSTs
// failed pipeline, transformation and workflow runs to (Slack-compatible
// JSON). It needs nothing outside the workspace, so a self-hosted workspace
// gets failure alerts too; on a hosted one it runs beside the email.
//
// The address is write-only (a chat webhook's path is its credential): the
// API returns only its origin, so replacing it means entering it again.
// Setting, removing and testing it are an administrator's; any member sees
// whether one is set.

// Reports whether the card applies here, so the host page can show one empty
// state when every card hid itself.
const emit = defineEmits<{ state: [state: 'ready' | 'hidden'] }>()

const { t } = useI18n()
const toast = useToast()
const { confirm } = useConfirm()
const roleStore = useRoleStore()

// Offered unless the workspace said this person is not an administrator:
// the server decides on every call (see stores/role.ts).
const canManage = computed(() => roleStore.role !== 'member')

type CardState = 'loading' | 'hidden' | 'ready'
const cardState = ref<CardState>('loading')

const configured = ref(false)
const origin = ref('')
const updatedAt = ref('')
// The webhook's version as last read, sent back with every save and
// removal: one made against a webhook someone changed since is refused.
const version = ref('')

const formOpen = ref(false)
const formUrl = ref('')
const busy = ref(false)
const testing = ref(false)

const canSave = computed(() => !!formUrl.value.trim() && !busy.value)

function show(state: { configured: boolean; urlOrigin: string; updatedAt: string; version: string }) {
  configured.value = state.configured
  origin.value = state.urlOrigin
  updatedAt.value = state.updatedAt
  version.value = state.version
}

async function loadStatus() {
  try {
    show(await alertWebhookClient.getAlertWebhook({}))
    cardState.value = 'ready'
  } catch (err) {
    // Unimplemented: an older workspace-api without the service. The
    // feature does not exist there; hide the card without a toast.
    if (!(err instanceof ConnectError && err.code === Code.Unimplemented)) {
      toast.error(errorMessage(err, t('alertWebhook.toast.loadFailed')))
    }
    cardState.value = 'hidden'
  }
  emit('state', cardState.value === 'ready' ? 'ready' : 'hidden')
}

async function save() {
  if (!canSave.value) return
  busy.value = true
  try {
    const resp = await alertWebhookClient.setAlertWebhook({ url: formUrl.value.trim(), expectedVersion: version.value })
    toast.success(t('alertWebhook.toast.saved'))
    formOpen.value = false
    formUrl.value = ''
    // The answer is the stored state: no second read that could fail and
    // hide the card right after a save.
    if (resp.webhook) show(resp.webhook)
    else await loadStatus()
  } catch (err) {
    if (await reloadOnConflict(err)) formOpen.value = false
    toast.error(errorMessage(err, t('alertWebhook.toast.saveFailed')))
  } finally {
    busy.value = false
  }
}

async function sendTest() {
  if (testing.value) return
  testing.value = true
  try {
    const resp = await alertWebhookClient.testAlertWebhook({})
    if (resp.delivered) {
      toast.success(t('alertWebhook.toast.testDelivered'))
    } else {
      toast.error(t('alertWebhook.toast.testRefused', { error: resp.error }))
    }
  } catch (err) {
    // FAILED_PRECONDITION: removed meanwhile; show what is there now.
    if (err instanceof ConnectError && err.code === Code.FailedPrecondition) await loadStatus()
    toast.error(errorMessage(err, t('alertWebhook.toast.testFailed')))
  } finally {
    testing.value = false
  }
}

async function remove() {
  const ok = await confirm({
    title: t('alertWebhook.removeConfirm.title'),
    body: t('alertWebhook.removeConfirm.body', { origin: origin.value }),
    confirmLabel: t('alertWebhook.removeConfirm.confirm'),
    danger: true,
  })
  if (!ok || busy.value) return
  busy.value = true
  try {
    await alertWebhookClient.deleteAlertWebhook({ expectedVersion: version.value })
    toast.success(t('alertWebhook.toast.removed'))
    show({ configured: false, urlOrigin: '', updatedAt: '', version: '0' })
  } catch (err) {
    await reloadOnConflict(err)
    toast.error(errorMessage(err, t('alertWebhook.toast.removeFailed')))
  } finally {
    busy.value = false
  }
}

// A write refused because the webhook changed meanwhile: show it as it is
// now, so the next try is made against that. Reports whether it was one.
async function reloadOnConflict(err: unknown): Promise<boolean> {
  if (!versionConflict(err)) return false
  await loadStatus()
  return true
}

function openForm() {
  formUrl.value = ''
  formOpen.value = true
}

function formatTime(rfc3339: string): string {
  if (!rfc3339) return ''
  const d = new Date(rfc3339)
  return Number.isNaN(d.getTime()) ? rfc3339 : d.toLocaleString()
}

onMounted(() => {
  void roleStore.ensureLoaded()
  void loadStatus()
})
</script>

<template>
  <div
    v-if="cardState === 'ready'"
    data-testid="alert-webhook-card"
    style="margin-top:18px; background:var(--surface); border:1px solid var(--line); border-radius:16px; box-shadow:var(--shadow); padding:20px 22px;"
  >
    <div style="display:flex; align-items:flex-start; justify-content:space-between; gap:16px;">
      <div style="min-width:0;">
        <div style="display:flex; align-items:center; gap:9px; margin-bottom:4px;">
          <Icon name="bell" :size="15" style="color:var(--ink-2); flex:none;" />
          <h2 style="margin:0; font-size:15px; font-weight:700; letter-spacing:-.01em;">{{ t('alertWebhook.title') }}</h2>
        </div>
        <div style="font-size:12.5px; color:var(--ink-2); line-height:1.5;">{{ t('alertWebhook.subtitle') }}</div>
      </div>
      <button
        v-if="!configured && !formOpen && canManage"
        @click="openForm"
        style="display:flex; align-items:center; gap:7px; height:36px; padding:0 14px; border:1px solid var(--line); border-radius:10px; background:var(--surface-2); color:var(--ink); font-family:inherit; font-size:13px; font-weight:600; cursor:pointer; flex:none;"
      >
        <Icon name="plus" :size="14" />{{ t('alertWebhook.set') }}
      </button>
    </div>

    <div v-if="!configured && !formOpen && !canManage" style="margin-top:12px; font-size:12.5px; color:var(--ink-3);">
      {{ t('alertWebhook.notSet') }} · {{ t('alertWebhook.adminOnly') }}
    </div>

    <!-- Configured status -->
    <div v-if="configured && !formOpen" style="margin-top:14px; display:flex; align-items:center; gap:14px; flex-wrap:wrap;">
      <div style="min-width:0; flex:1;">
        <div style="font-size:12px; color:var(--ink-3); margin-bottom:2px;">{{ t('alertWebhook.sendingTo') }}</div>
        <div style="font-family:'JetBrains Mono',monospace; font-size:12.5px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">{{ origin }}/…</div>
        <div v-if="formatTime(updatedAt)" style="margin-top:4px; font-size:12px; color:var(--ink-3);">
          {{ t('alertWebhook.updatedAt', { time: formatTime(updatedAt) }) }}
        </div>
      </div>
      <div v-if="canManage" style="display:flex; gap:8px; flex:none;">
        <button
          @click="sendTest"
          :disabled="testing || busy"
          style="display:flex; align-items:center; gap:6px; height:34px; padding:0 12px; border:1px solid var(--line); border-radius:10px; background:var(--surface-2); color:var(--ink); font-family:inherit; font-size:12.5px; font-weight:600; cursor:pointer;"
        >
          <Spinner v-if="testing" :size="13" />
          <Icon v-else name="play" :size="13" />{{ t('alertWebhook.sendTest') }}
        </button>
        <button
          @click="openForm"
          style="height:34px; padding:0 12px; border:1px solid var(--line); border-radius:10px; background:var(--surface-2); color:var(--ink-2); font-family:inherit; font-size:12.5px; font-weight:600; cursor:pointer;"
        >{{ t('alertWebhook.edit') }}</button>
        <button
          @click="remove"
          :disabled="busy"
          style="height:34px; padding:0 12px; border:1px solid var(--line); border-radius:10px; background:transparent; color:var(--err); font-family:inherit; font-size:12.5px; font-weight:600; cursor:pointer;"
        >{{ t('alertWebhook.remove') }}</button>
      </div>
    </div>

    <!-- Set / replace form -->
    <div v-if="formOpen" style="margin-top:14px; display:grid; gap:12px; max-width:560px;">
      <div>
        <label for="alert-webhook-url" style="display:block; font-size:12px; font-weight:600; color:var(--ink-2); margin-bottom:5px;">{{ t('alertWebhook.url') }}</label>
        <input
          id="alert-webhook-url"
          v-model="formUrl"
          type="url"
          autocomplete="off"
          spellcheck="false"
          placeholder="https://hooks.slack.com/services/…"
          @keydown.enter="save"
          style="width:100%; height:38px; padding:0 12px; border:1px solid var(--line); border-radius:10px; background:var(--surface-2); color:var(--ink); font-family:'JetBrains Mono',monospace; font-size:12.5px; outline:none;"
        />
        <div style="margin-top:4px; font-size:11.5px; color:var(--ink-3);">{{ t('alertWebhook.urlHint') }}</div>
      </div>
      <div style="display:flex; gap:10px;">
        <button
          @click="save"
          :disabled="!canSave"
          :style="{
            display: 'flex', alignItems: 'center', gap: '7px', height: '38px', padding: '0 16px',
            border: 'none', borderRadius: '10px', background: 'var(--accent)', color: 'var(--accent-ink)',
            fontFamily: 'inherit', fontSize: '13px', fontWeight: 600,
            opacity: canSave ? 1 : 0.5,
            cursor: canSave ? 'pointer' : 'not-allowed',
          }"
        >
          <Spinner v-if="busy" :size="13" />{{ t('alertWebhook.save') }}
        </button>
        <button
          @click="formOpen = false; formUrl = ''"
          style="height:38px; padding:0 14px; border:1px solid var(--line); border-radius:10px; background:var(--surface-2); color:var(--ink-2); font-family:inherit; font-size:13px; font-weight:600; cursor:pointer;"
        >{{ t('alertWebhook.cancel') }}</button>
      </div>
    </div>
  </div>
</template>
