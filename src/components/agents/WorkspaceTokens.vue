<script setup lang="ts">
// Every access token of the workspace, for a workspace administrator
// (access_token.v1 ListWorkspaceAccessTokens / RevokeWorkspaceAccessToken).
// The parent shows this only when ListAccessTokens answered can_administer;
// the server refuses everyone else anyway.
//
// A token the workspace owns (owner_kind WORKSPACE) is shown as the
// workspace's, with who created it; it does not end when they leave.
//
// A token whose owner has left the workspace comes back revoked with reason
// "owner removed" and no owner name: the server checks every owner against
// the workspace's identity provider while listing.
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { accessTokenClient } from '../../api'
import { errorMessage } from '../../api/errors'
import { AccessTokenOwner, type AccessToken } from '../../api/gen/access_token_pb.js'
import Icon from '../ui/Icon.vue'
import Spinner from '../ui/Spinner.vue'
import ActivityFeed from '../activity/ActivityFeed.vue'
import { useAuditTrail } from '../../composables/useAuditTrail'
import TokenActivityToggle from '../activity/TokenActivityToggle.vue'
import { useConfirm } from '../../composables/useConfirm'
import { useToast } from '../../composables/useToast'
import { revokeReasonKey, scopeChanges, scopeLabel, sortTokens, tokenState } from '../../lib/agents'
import { formatRelative } from '../../lib/workflow'

const emit = defineEmits<{ revoked: [] }>()

const { t, locale } = useI18n()
const toast = useToast()
const { confirm } = useConfirm()

const loading = ref(true)
const tokens = ref<AccessToken[]>([])
const now = ref(Date.now())
const sorted = computed(() => sortTokens(tokens.value, now.value))
// The token whose audit-trail events show under its row (by credential_id).
const activityTokenId = ref('')
// The clock buttons only where the trail is served (useAuditTrail).
const trail = useAuditTrail()

async function load() {
  try {
    const resp = await accessTokenClient.listWorkspaceAccessTokens({})
    tokens.value = resp.tokens
    now.value = Date.now()
  } catch (err) {
    toast.error(errorMessage(err, t('agentsUi.admin.loadFailed')))
  } finally {
    loading.value = false
  }
}
onMounted(load)

function workspaceOwned(tok: AccessToken): boolean {
  return tok.ownerKind === AccessTokenOwner.WORKSPACE
}
function ownerLabel(tok: AccessToken): string {
  if (workspaceOwned(tok)) return t('agentsUi.admin.workspaceOwner')
  return tok.ownerName || t('agentsUi.admin.formerMember')
}

const revoking = ref<string | null>(null)
async function revoke(tok: AccessToken) {
  const ok = await confirm({
    title: t('agentsUi.admin.confirmRevoke.title'),
    body: t('agentsUi.admin.confirmRevoke.body', { name: tok.name, owner: ownerLabel(tok) }),
    confirmLabel: t('agentsUi.admin.confirmRevoke.confirm'),
    danger: true,
  })
  if (!ok) return
  revoking.value = tok.id
  try {
    await accessTokenClient.revokeWorkspaceAccessToken({ id: tok.id })
    toast.success(t('agentsUi.toast.revoked'))
    await load()
    emit('revoked')
  } catch (err) {
    toast.error(errorMessage(err, t('agentsUi.toast.revokeFailed')))
  } finally {
    revoking.value = null
  }
}

function formatDate(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleDateString(locale.value, { year: 'numeric', month: 'short', day: 'numeric' })
}
function rowState(tok: AccessToken) {
  return tokenState(tok, now.value)
}
const COLS = '1.6fr 1.3fr 1fr 0.9fr 1fr 112px'
</script>

<template>
  <section
    data-testid="agents-workspace-tokens"
    class="mb-[18px] overflow-hidden rounded-2xl"
    style="background: var(--surface); border: 1px solid var(--line); box-shadow: var(--shadow)"
  >
    <div class="px-[22px] pb-4 pt-[20px]">
      <h2 class="m-0 mb-1 flex items-center gap-2 text-[16px] font-bold">
        <Icon name="lock" :size="16" :style="{ color: 'var(--ink-3)' }" />{{ t('agentsUi.admin.title') }}
      </h2>
      <div class="text-[13px] leading-[1.5]" style="color: var(--ink-2)">{{ t('agentsUi.admin.intro') }}</div>
    </div>

    <div
      class="grid gap-[14px] px-[22px] py-[10px] text-[11.5px] font-bold uppercase"
      :style="{
        gridTemplateColumns: COLS,
        borderTop: '1px solid var(--line)',
        borderBottom: '1px solid var(--line)',
        letterSpacing: '0.04em',
        color: 'var(--ink-3)',
      }"
    >
      <div>{{ t('agentsUi.tokens.cols.name') }}</div>
      <div>{{ t('agentsUi.admin.owner') }}</div>
      <div>{{ t('agentsUi.tokens.cols.scopes') }}</div>
      <div>{{ t('agentsUi.tokens.cols.created') }}</div>
      <div>{{ t('agentsUi.tokens.cols.lastUsed') }}</div>
      <div></div>
    </div>

    <div v-if="loading" class="flex justify-center py-8" style="color: var(--ink-3)"><Spinner :size="18" /></div>
    <div v-else-if="tokens.length === 0" class="px-[22px] py-10 text-center text-[13px]" style="color: var(--ink-3)">
      {{ t('agentsUi.admin.empty') }}
    </div>
    <div
      v-for="tok in sorted"
      v-else
      :key="tok.id"
      data-testid="agents-workspace-token-row"
      :data-state="rowState(tok)"
      class="grid items-center gap-[14px] px-[22px] py-[13px]"
      :style="{ gridTemplateColumns: COLS, borderTop: '1px solid var(--line-2)' }"
    >
      <div class="min-w-0" :style="{ opacity: rowState(tok) === 'revoked' || rowState(tok) === 'expired' ? 0.6 : 1 }">
        <div class="truncate text-[13.5px] font-semibold" :title="tok.name">{{ tok.name }}</div>
        <div class="truncate font-mono text-[11.5px]" style="color: var(--ink-3)">{{ tok.prefix }}…</div>
      </div>
      <div class="min-w-0">
        <div
          class="truncate text-[12.5px]"
          :style="{ color: tok.ownerName || workspaceOwned(tok) ? 'var(--ink)' : 'var(--ink-3)' }"
          :title="tok.owner"
        >
          {{ ownerLabel(tok) }}
        </div>
        <div v-if="workspaceOwned(tok)" data-testid="agents-workspace-token-creator" class="truncate text-[11.5px]" style="color: var(--ink-3)">
          {{ t('agentsUi.admin.createdBy', { name: tok.ownerName || t('agentsUi.admin.formerMember') }) }}
        </div>
        <span
          v-if="rowState(tok) === 'revoked'"
          data-testid="agents-workspace-token-revoked"
          class="mt-1 inline-block rounded-full px-[9px] py-[1px] text-[11px] font-bold"
          style="background: var(--surface-2); color: var(--ink-3); border: 1px solid var(--line)"
          :title="tok.revokedAt"
          >{{ t(`agentsUi.tokens.revokedBy.${revokeReasonKey(tok)}`) }}</span
        >
        <span
          v-else-if="rowState(tok) === 'expired'"
          class="mt-1 inline-block rounded-full px-[9px] py-[1px] text-[11px] font-bold"
          style="background: var(--err-soft); color: var(--err-ink)"
          :title="tok.expiresAt"
          >{{ t('agentsUi.tokens.expired') }}</span
        >
      </div>
      <div class="flex flex-wrap gap-1">
        <span
          v-for="s in tok.scopes"
          :key="s"
          class="rounded-full px-[9px] py-[2px] text-[11.5px] font-bold"
          :style="scopeChanges(s)
            ? { background: 'var(--clay-soft)', color: 'var(--clay-soft-ink)' }
            : { background: 'var(--info-soft)', color: 'var(--info-ink)' }"
          :title="s"
          >{{ scopeLabel(s) }}</span
        >
      </div>
      <div class="text-[12.5px]" style="color: var(--ink-2)" :title="tok.createdAt">{{ formatDate(tok.createdAt) }}</div>
      <div class="truncate text-[12.5px]" style="color: var(--ink-3)" :title="tok.lastUsedAt">
        {{ tok.lastUsedAt ? formatRelative(tok.lastUsedAt, now, locale) : t('agentsUi.tokens.neverUsed') }}
      </div>
      <div class="flex justify-end gap-1.5">
        <TokenActivityToggle v-if="trail.shown.value" v-model="activityTokenId" :token-id="tok.id" />
        <button
          v-if="rowState(tok) === 'active' || rowState(tok) === 'expiring'"
          type="button"
          data-testid="agents-workspace-token-revoke"
          class="flex h-[30px] cursor-pointer items-center gap-1.5 rounded-lg bg-transparent px-2.5 text-[12.5px] font-semibold disabled:opacity-50"
          style="border: 1px solid var(--line); color: var(--err)"
          :disabled="revoking === tok.id"
          @click="revoke(tok)"
        >
          <Spinner v-if="revoking === tok.id" :size="12" />
          {{ t('agentsUi.tokens.revoke') }}
        </button>
      </div>
      <!-- The token's events, beside it: the row's full width. -->
      <ActivityFeed v-if="activityTokenId === tok.id" :credential-id="tok.id" :heading="false" style="grid-column: 1 / -1" />
    </div>
  </section>
</template>
