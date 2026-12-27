<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { ConnectError, Code } from '@connectrpc/connect'
import { useConnectionsStore, connectionLabel } from '../stores/connections'
import { deriveResourceName, isValidResourceName } from '../lib/pipelineName'
import type { Connection } from '../api'
import { connectGoogle, OAuthUnavailableError, OAuthClientNotConfiguredError } from '../api/googleOAuth'
import { displayNameRefused, errorMessage, versionConflict } from '../api/errors'
import { displayNameRefusedLocally } from '../lib/displayName'
import Icon from './ui/Icon.vue'
import Spinner from './ui/Spinner.vue'
import ActivityFeed from './activity/ActivityFeed.vue'
import { useAuditTrail } from '../composables/useAuditTrail'
import { useToast } from '../composables/useToast'
import { useConfirm } from '../composables/useConfirm'

// Workspace-level Google connections: the customer signs in with Google ONCE
// and everything that needs that access consumes the connection — Sheets
// pipelines reference it, and live queries in the SQL editor read sheets
// through it. Distinct from GoogleOAuthCard below it, which registers the
// customer's own OAuth *application* (the prerequisite for connecting).

const emit = defineEmits<{ state: [state: 'ready' | 'hidden'] }>()

const { t } = useI18n()
const toast = useToast()
const { confirm } = useConfirm()
const store = useConnectionsStore()

type CardState = 'loading' | 'hidden' | 'ready'
const cardState = ref<CardState>('loading')
const busy = ref(false)
// Set when Connect failed because the workspace has no Google app yet — the
// fix is on this same page, one card down.
const needsApp = ref(false)

const googleConnections = computed(() => store.connections.filter((c) => c.type === 'google'))
// The connection whose activity is shown under its row (audit trail, by slug).
const activityId = ref('')
// The clock buttons only where the trail is served (useAuditTrail).
const trail = useAuditTrail()

// The names a new connection gets, both optional: the display name defaults
// to the account's email, and the name pipeline files use (`connection:
// <slug>`, fixed once created) derives from the display name, as the server
// derives it. The server stays the judge and adds -2 … when it is taken.
const newDisplayName = ref('')
const newSlug = ref('')
const slugTouched = ref(false)
const slugError = ref('')
// The server's refusal of the new connection's name (spaces around it).
const displayNameError = ref('')
function onDisplayNameInput(value: string) {
  newDisplayName.value = value
  displayNameError.value = ''
  if (!slugTouched.value) newSlug.value = deriveResourceName(value)
}
function onSlugInput(value: string) {
  newSlug.value = value.trim().toLowerCase()
  slugTouched.value = newSlug.value !== ''
  slugError.value = ''
}
const slugInvalid = computed(() => !!newSlug.value && !isValidResourceName(newSlug.value))

// An older workspace plane has no slug: show what it has.
const hasSlugs = computed(() => googleConnections.value.some((c) => !!c.slug))

async function loadStatus() {
  try {
    await store.load(true)
    cardState.value = store.availability === 'ready' ? 'ready' : 'hidden'
  } catch (err) {
    toast.error(errorMessage(err, t('connections.toast.loadFailed')))
    cardState.value = 'hidden'
  }
  emit('state', cardState.value === 'ready' ? 'ready' : 'hidden')
}

async function connect() {
  if (busy.value || slugInvalid.value) return
  // Checked by the server's rule before the consent popup opens: refused
  // after it, the sign-in would have to be given again.
  // The value the store sends (trimmed).
  const displayName = newDisplayName.value.trim()
  if (displayNameRefusedLocally(displayName)) {
    displayNameError.value = t('common.displayNameSpaces')
    return
  }
  busy.value = true
  needsApp.value = false
  slugError.value = ''
  displayNameError.value = ''
  try {
    // Popup must open inside the click gesture; connectGoogle handles that.
    //
    // The base consent only: connecting an account here says nothing about
    // what it will be used for, and a Drive permission asked of someone who
    // came to connect Sheets is a permission they have every reason to
    // refuse. A Drive pipeline widens it from the wizard, on the same account.
    const grant = await connectGoogle()
    await store.createFromGoogleGrant(grant.grant_id, {
      displayName,
      // Sent only when typed: a derived preview is the server's to derive
      // (and to make free).
      slug: slugTouched.value ? newSlug.value : '',
    })
    newDisplayName.value = ''
    newSlug.value = ''
    slugTouched.value = false
    toast.success(t('connections.toast.connected', { email: grant.email }))
  } catch (err) {
    if (err instanceof ConnectError && err.code === Code.AlreadyExists && slugTouched.value) {
      // The server does not say which name clashed: either one, or a typed
      // name in files on a reconnect (which keeps the connection's own).
      slugError.value = t('connections.names.slugTaken')
    } else if (displayNameRefused(err)) {
      // The server's own refusal, should its rule ever differ from the check
      // above: fix the name and connect again.
      displayNameError.value = t('common.displayNameSpaces')
    } else if (err instanceof OAuthClientNotConfiguredError) {
      needsApp.value = true
    } else if (err instanceof OAuthUnavailableError) {
      toast.error(t('connections.toast.flowUnavailable'))
    } else {
      toast.error(errorMessage(err, t('connections.toast.connectFailed')))
    }
  } finally {
    busy.value = false
  }
}

async function remove(c: Connection, name: string) {
  const ok = await confirm({
    title: t('connections.removeConfirm.title', { name }),
    body: t('connections.removeConfirm.body'),
    confirmLabel: t('connections.removeConfirm.confirm'),
    danger: true,
  })
  if (!ok || busy.value) return
  busy.value = true
  try {
    await store.remove(c)
    toast.success(t('connections.toast.removed'))
  } catch (err) {
    // FailedPrecondition = pipelines still reference it; name the fix.
    if (err instanceof ConnectError && err.code === Code.FailedPrecondition) {
      toast.error(t('connections.toast.inUse'))
    } else {
      toast.error(errorMessage(err, t('connections.toast.removeFailed')))
    }
  } finally {
    busy.value = false
  }
}

// Renaming changes the display name only; the slug stays.
const renamingId = ref('')
const renameValue = ref('')
// The version the rename started from: a rename made meanwhile is not
// overwritten by one typed over the old name.
const renameVersion = ref('')
// The server's refusal of the name (spaces around it), shown under the input.
const renameError = ref('')
watch(renameValue, () => (renameError.value = ''))
function startRename(c: Connection) {
  renamingId.value = c.id
  renameVersion.value = c.version
  renameValue.value = connectionLabel(c)
}
function cancelRename() {
  renamingId.value = ''
  renameValue.value = ''
}
async function saveRename(c: Connection) {
  const value = renameValue.value.trim()
  if (busy.value || !value) return
  if (value === connectionLabel(c)) {
    cancelRename()
    return
  }
  if (displayNameRefusedLocally(value)) {
    renameError.value = t('common.displayNameSpaces')
    return
  }
  busy.value = true
  try {
    await store.rename({ ...c, version: renameVersion.value }, value)
    cancelRename()
    toast.success(t('connections.toast.renamed'))
  } catch (err) {
    // Renamed meanwhile: close the field, so the name it has now shows.
    if (versionConflict(err)) cancelRename()
    if (err instanceof ConnectError && err.code === Code.AlreadyExists) {
      toast.error(t('connections.toast.nameTaken'))
    } else if (displayNameRefused(err)) {
      renameError.value = t('common.displayNameSpaces')
    } else {
      toast.error(errorMessage(err, t('connections.toast.renameFailed')))
    }
  } finally {
    busy.value = false
  }
}

function formatTime(rfc3339: string): string {
  if (!rfc3339) return ''
  const d = new Date(rfc3339)
  return Number.isNaN(d.getTime()) ? rfc3339 : d.toLocaleDateString()
}

onMounted(loadStatus)
</script>

<template>
  <div
    v-if="cardState === 'ready'"
    style="margin-top:18px; background:var(--surface); border:1px solid var(--line); border-radius:16px; box-shadow:var(--shadow); padding:20px 22px;"
  >
    <div style="display:flex; align-items:flex-start; justify-content:space-between; gap:16px;">
      <div style="min-width:0;">
        <div style="display:flex; align-items:center; gap:9px; margin-bottom:4px;">
          <Icon name="link" :size="15" style="color:var(--ink-2); flex:none;" />
          <h2 style="margin:0; font-size:15px; font-weight:700; letter-spacing:-.01em;">{{ t('connections.google.title') }}</h2>
        </div>
        <div style="font-size:12.5px; color:var(--ink-2); line-height:1.5;">{{ t('connections.google.subtitle') }}</div>
      </div>
      <button
        @click="connect"
        :disabled="busy || slugInvalid"
        style="display:flex; align-items:center; gap:7px; height:36px; padding:0 14px; border:1px solid var(--line); border-radius:10px; background:var(--surface-2); color:var(--ink); font-family:inherit; font-size:13px; font-weight:600; cursor:pointer; flex:none;"
      >
        <Spinner v-if="busy" :size="13" />
        <Icon v-else name="plus" :size="14" />
        {{ t('connections.google.connect') }}
      </button>
    </div>

    <!-- The new connection's names, both optional. -->
    <div style="margin-top:14px; display:grid; grid-template-columns:1fr 1fr; gap:10px;">
      <label style="display:block;">
        <span style="display:block; font-size:12px; font-weight:600; color:var(--ink-2); margin-bottom:5px;">{{ t('connections.names.displayName') }}</span>
        <input
          :value="newDisplayName"
          data-testid="connection-display-name"
          :placeholder="t('connections.names.displayNamePlaceholder')"
          :aria-invalid="!!displayNameError"
          :aria-describedby="displayNameError ? 'connection-display-name-error' : undefined"
          style="height:34px; width:100%; box-sizing:border-box; padding:0 10px; border:1px solid var(--line); border-radius:9px; background:var(--surface-2); color:var(--ink); font-family:inherit; font-size:13px;"
          :style="displayNameError ? 'border-color:var(--err)' : ''"
          @input="onDisplayNameInput(($event.target as HTMLInputElement).value)"
        />
      </label>
      <label style="display:block;">
        <span style="display:block; font-size:12px; font-weight:600; color:var(--ink-2); margin-bottom:5px;">{{ t('connections.names.slug') }}</span>
        <input
          :value="newSlug"
          data-testid="connection-slug"
          :placeholder="t('connections.names.slugPlaceholder')"
          style="height:34px; width:100%; box-sizing:border-box; padding:0 10px; border:1px solid var(--line); border-radius:9px; background:var(--surface-2); color:var(--ink); font-family:var(--mono, monospace); font-size:12.5px;"
          :style="slugInvalid || slugError ? 'border-color:var(--err)' : ''"
          @input="onSlugInput(($event.target as HTMLInputElement).value)"
        />
      </label>
    </div>
    <div v-if="displayNameError" id="connection-display-name-error" role="alert" data-testid="connection-display-name-error" style="margin-top:6px; font-size:11.5px; line-height:1.5; color:var(--err);">{{ displayNameError }}</div>
    <div style="margin-top:6px; font-size:11.5px; line-height:1.5;" :style="slugInvalid || slugError ? 'color:var(--err)' : 'color:var(--ink-3)'">
      {{ slugError || (slugInvalid ? t('connections.names.slugInvalid') : t('connections.names.slugHint')) }}
    </div>

    <!-- Connecting needs the workspace's own Google app; it lives one card down. -->
    <div
      v-if="needsApp"
      style="margin-top:14px; display:flex; gap:9px; align-items:flex-start; border:1px solid var(--line); border-radius:12px; background:var(--surface-2); padding:11px 13px;"
    >
      <Icon name="info" :size="14" style="color:var(--warn); flex:none; margin-top:2px;" />
      <div style="font-size:12.5px; color:var(--ink-2); line-height:1.55;">{{ t('connections.google.needsApp') }}</div>
    </div>

    <!-- Connection list -->
    <div v-if="googleConnections.length" style="margin-top:14px; display:grid; gap:8px;">
      <div
        v-for="c in googleConnections"
        :key="c.id"
        data-testid="connection-row"
        style="border:1px solid var(--line); border-radius:12px; background:var(--surface-2); padding:10px 13px;"
      >
      <div style="display:flex; align-items:center; gap:12px;">
        <div style="min-width:0; flex:1;">
          <div v-if="renamingId === c.id">
            <div style="display:flex; gap:6px; align-items:center;">
              <input
                v-model="renameValue"
                data-testid="connection-rename"
                :aria-label="t('connections.names.displayName')"
                :aria-invalid="!!renameError"
                :aria-describedby="renameError ? 'connection-rename-error' : undefined"
                :style="{ height: '30px', flex: 1, minWidth: 0, padding: '0 9px', border: `1px solid ${renameError ? 'var(--err)' : 'var(--line)'}`, borderRadius: '8px', background: 'var(--surface)', color: 'var(--ink)', fontFamily: 'inherit', fontSize: '13px' }"
                @keyup.enter="saveRename(c)"
                @keyup.escape="cancelRename"
              />
              <button
                :disabled="busy || !renameValue.trim()"
                style="height:30px; padding:0 10px; border:none; border-radius:8px; background:var(--accent); color:var(--accent-ink); font-family:inherit; font-size:12px; font-weight:600; cursor:pointer;"
                @click="saveRename(c)"
              >{{ t('common.save') }}</button>
              <button
                style="height:30px; padding:0 10px; border:1px solid var(--line); border-radius:8px; background:transparent; color:var(--ink-2); font-family:inherit; font-size:12px; font-weight:600; cursor:pointer;"
                @click="cancelRename"
              >{{ t('common.cancel') }}</button>
            </div>
            <div v-if="renameError" id="connection-rename-error" role="alert" data-testid="connection-rename-error" style="margin-top:4px; font-size:12px; color:var(--err);">{{ renameError }}</div>
          </div>
          <div v-else style="font-size:13px; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">{{ connectionLabel(c) }}</div>
          <div style="margin-top:2px; font-size:12px; color:var(--ink-3);">
            <span v-if="c.slug" :title="t('connections.names.slugInFiles')" data-testid="connection-slug-shown"><code>connection: {{ c.slug }}</code> · </span>
            <span v-if="c.email && c.email !== connectionLabel(c)">{{ c.email }} · </span>{{ t('connections.google.since', { date: formatTime(c.createdAt) }) }}
          </div>
        </div>
        <button
          v-if="hasSlugs && renamingId !== c.id"
          :disabled="busy"
          style="height:32px; padding:0 12px; border:1px solid var(--line); border-radius:10px; background:transparent; color:var(--ink-2); font-family:inherit; font-size:12.5px; font-weight:600; cursor:pointer; flex:none;"
          @click="startRename(c)"
        >{{ t('connections.names.rename') }}</button>
        <button
          @click="remove(c, connectionLabel(c))"
          :disabled="busy"
          style="height:32px; padding:0 12px; border:1px solid var(--line); border-radius:10px; background:transparent; color:var(--err); font-family:inherit; font-size:12.5px; font-weight:600; cursor:pointer; flex:none;"
        >{{ t('connections.google.disconnect') }}</button>
        <button
          v-if="trail.shown.value && c.slug && renamingId !== c.id"
          type="button"
          data-testid="connection-activity-toggle"
          :aria-expanded="activityId === c.id"
          :title="activityId === c.id ? t('activityUi.hide') : t('activityUi.show')"
          :aria-label="activityId === c.id ? t('activityUi.hide') : t('activityUi.show')"
          style="height:32px; width:32px; display:flex; align-items:center; justify-content:center; border:1px solid var(--line); border-radius:10px; background:transparent; color:var(--ink-2); cursor:pointer; flex:none;"
          :style="activityId === c.id ? 'color:var(--accent); border-color:var(--accent)' : ''"
          @click="activityId = activityId === c.id ? '' : c.id"
        ><Icon name="clock" :size="14" /></button>
      </div>
      <ActivityFeed v-if="activityId === c.id" kind="connection" :name="c.slug" :uid="c.id" :heading="false" style="margin-top:6px; border-top:1px dashed var(--line); padding-top:4px;" />
      </div>
    </div>

    <div v-else-if="!needsApp" style="margin-top:14px; font-size:12.5px; color:var(--ink-3);">
      {{ t('connections.google.empty') }}
    </div>

    <!-- Trust boundary, stated where the decision is made: anyone holding the
         workspace's engine token can query the connected sheets. -->
    <div style="margin-top:12px; font-size:11.5px; color:var(--ink-3); line-height:1.55;">
      {{ t('connections.google.trustNote') }}
    </div>
  </div>
</template>
