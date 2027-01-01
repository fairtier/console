<script setup lang="ts">
// AI agents: connect a person's own MCP client to this workspace's /mcp
// endpoint, and manage the access tokens it uses (workspace-api
// access_token.v1). Task-first: one guide per kind of client —
//
//   Claude (claude.ai and the desktop app share connectors): a custom
//     connector. Where the workspace accepts claude.ai's OAuth sign-in
//     (bootstrap capabilities.mcp_oauth with claude.ai's client listed) the
//     person signs in with their workspace account and needs no token;
//     otherwise the connector sends an access token as a request header.
//   Claude Code: one `claude mcp add` line with the token filled in.
//   Anything else: URL, transport and header.
//
// Two switches on the box, both in the bootstrap document. Access tokens
// (capabilities.access_tokens: ACCESS_TOKENS_ENABLED, or MCP_ENABLED) decide
// the token management — the API section and the token lists; MCP
// (capabilities.mcp, with the endpoint in mcp_url) decides only whether the
// agent guides are offered. A box older than access_tokens served tokens
// exactly with MCP, so its mcp stands in; only a box too old to send either
// is probed: ListAccessTokens answering Unimplemented/NotFound means "not
// enabled here". Either way that is a calm explanatory state, not an error.
//
// The secret of a freshly created token lives in this component only: shown
// once, filled into the guides, gone on reload or dismissal.
//
// A workspace administrator (ListAccessTokens can_administer) also gets the
// list of everyone's tokens, with revoke (WorkspaceTokens).
//
// The API section mints workspace:manage tokens, or workspace:inspect ones
// (read only: a plan on a pull request), which the workspace API accepts and
// /mcp refuses: for scripts, CI and infrastructure as code. Its
// secret is kept apart from the guides' one, so an API token is never filled
// into an MCP client's setup. An administrator can make it the workspace's
// (CreateWorkspaceAccessToken), so that it keeps working after they leave.
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Code, ConnectError } from '@connectrpc/connect'
import { accessTokenClient, workspaceApiBase } from '../api'
import { useWorkspaceStore } from '../stores/workspace'
import { errorMessage } from '../api/errors'
import type { AccessToken } from '../api/gen/access_token_pb.js'
import Icon from '../components/ui/Icon.vue'
import CodeSnippet from '../components/ui/CodeSnippet.vue'
import CopyButton from '../components/ui/CopyButton.vue'
import Segmented from '../components/ui/Segmented.vue'
import Spinner from '../components/ui/Spinner.vue'
import AgentTokenStep from '../components/agents/AgentTokenStep.vue'
import CopyRow from '../components/agents/CopyRow.vue'
import GuideStep from '../components/agents/GuideStep.vue'
import WorkspaceTokens from '../components/agents/WorkspaceTokens.vue'
import ActivityFeed from '../components/activity/ActivityFeed.vue'
import { useAuditTrail } from '../composables/useAuditTrail'
import TokenActivityToggle from '../components/activity/TokenActivityToggle.vue'
import { useConfirm } from '../composables/useConfirm'
import { useToast } from '../composables/useToast'
import {
  CLAUDE_CONNECTORS_URL,
  CLIENTS,
  apiKeyValue,
  apiSnippet,
  bearerValue,
  capabilitiesByScope,
  claudeSignIn,
  clientSnippet,
  daysLeft,
  accessTokenAvailability,
  agentGuidesOffered,
  defaultTokenName,
  resolveMcpEndpoint,
  revokeReasonKey,
  scopeLabel,
  sortTokens,
  tokenState,
  type ClientId,
  type CreateTokenRequest,
} from '../lib/agents'
import { formatRelative } from '../lib/workflow'

const { t, locale } = useI18n()
const toast = useToast()
const { confirm } = useConfirm()

// --- Availability + list ---------------------------------------------------------
const loading = ref(true)
const unavailable = ref(false)
const tokens = ref<AccessToken[]>([])
const canAdminister = ref(false)
// Bumped after the person's own create or revoke, so the administrator's
// workspace-wide list (a separate request) shows it too.
const workspaceListKey = ref(0)
const now = ref(Date.now())
const sorted = computed(() => sortTokens(tokens.value, now.value))
// The token whose audit-trail events show under its row (by credential_id).
const activityTokenId = ref('')
// The clock buttons only where the trail is served (useAuditTrail).
const trail = useAuditTrail()

function isUnavailable(err: unknown): boolean {
  return err instanceof ConnectError && (err.code === Code.Unimplemented || err.code === Code.NotFound)
}

async function loadTokens(initial = false) {
  try {
    const resp = await accessTokenClient.listAccessTokens({})
    tokens.value = resp.tokens
    canAdminister.value = resp.canAdminister
    unavailable.value = false
    now.value = Date.now()
  } catch (err) {
    if (isUnavailable(err)) unavailable.value = true
    else toast.error(errorMessage(err, t('agentsUi.toast.loadFailed')))
  } finally {
    if (initial) loading.value = false
  }
}
const workspace = useWorkspaceStore()
onMounted(async () => {
  await workspace.ensureLoaded()
  if (accessTokenAvailability(workspace.accessTokensEnabled, workspace.mcpEnabled) === 'disabled') {
    unavailable.value = true
    loading.value = false
    return
  }
  // Enabled: the list is the page's data. Not advertised: the same call is
  // also the probe.
  await loadTokens(true)
})

// --- Guides -----------------------------------------------------------------------------
// Offered only while the box serves /mcp; tokens alone get the API section.
const guides = computed(() => agentGuidesOffered(workspace.mcpEnabled))
const endpoint = computed(() => resolveMcpEndpoint(workspace.mcpUrl, workspaceApiBase()))
const signIn = computed(() => claudeSignIn(workspace.mcpOAuth, workspace.mcpOAuthClients))
const client = ref<ClientId>('claude')
const clientOptions = computed(() => CLIENTS.map((c) => ({ value: c, label: t(`agentsUi.connect.clients.${c}`) })))
const secret = ref('')
const claudeCodeSnippet = computed(() => clientSnippet('claude-code', endpoint.value, secret.value))
const genericSnippet = computed(() => clientSnippet('generic', endpoint.value, secret.value))
const apiKey = computed(() => apiKeyValue(secret.value))
const header = computed(() => bearerValue(secret.value))

// Here rather than in AgentTokenStep, so a guide switched away from while the
// request is in flight cannot lose the secret (see AgentTokenStep).
async function createToken(req: CreateTokenRequest) {
  secret.value = await mint(req)
}

// --- API access ----------------------------------------------------------------------
const apiSecret = ref('')
const apiCurl = computed(() => apiSnippet(workspaceApiBase(), apiSecret.value))
async function createApiToken(req: CreateTokenRequest) {
  apiSecret.value = await mint(req)
}

// mint creates the token and returns its secret. A person's own token joins
// their list; a workspace-owned one appears only in the administrator's.
async function mint(req: CreateTokenRequest): Promise<string> {
  const body = { name: req.name, scopes: req.scopes, expiresInDays: req.expiresInDays }
  const resp = req.workspaceOwned
    ? await accessTokenClient.createWorkspaceAccessToken(body)
    : await accessTokenClient.createAccessToken(body)
  const tok = resp.token
  if (tok && !req.workspaceOwned) tokens.value = [tok, ...tokens.value.filter((x) => x.id !== tok.id)]
  now.value = Date.now()
  workspaceListKey.value++
  return resp.secret
}

// --- Revoke -----------------------------------------------------------------------------
const revoking = ref<string | null>(null)
async function revoke(tok: AccessToken) {
  const ok = await confirm({
    title: t('agentsUi.confirmRevoke.title'),
    body: t('agentsUi.confirmRevoke.body', { name: tok.name }),
    confirmLabel: t('agentsUi.confirmRevoke.confirm'),
    danger: true,
  })
  if (!ok) return
  revoking.value = tok.id
  try {
    await accessTokenClient.revokeAccessToken({ id: tok.id })
    toast.success(t('agentsUi.toast.revoked'))
    await loadTokens()
    workspaceListKey.value++
  } catch (err) {
    toast.error(errorMessage(err, t('agentsUi.toast.revokeFailed')))
  } finally {
    revoking.value = null
  }
}

// --- Row presentation ----------------------------------------------------------------
function formatDate(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleDateString(locale.value, { year: 'numeric', month: 'short', day: 'numeric' })
}
function rowState(tok: AccessToken) {
  return tokenState(tok, now.value)
}

// --- Static copy --------------------------------------------------------------------
const capabilityGroups = capabilitiesByScope()
const PROMPTS = ['failed', 'workflow', 'profile'] as const
</script>

<template>
  <div class="mx-auto px-[34px] pb-20 pt-[34px]" style="max-width: 920px">
    <!-- header -->
    <div class="mb-[22px]">
      <h1 class="m-0 mb-[5px] text-[25px] font-bold" style="letter-spacing: -0.02em">{{ t('agentsUi.title') }}</h1>
      <div class="text-[13.5px]" style="color: var(--ink-2)">{{ t('agentsUi.intro') }}</div>
    </div>

    <div v-if="loading" class="flex items-center justify-center py-24" style="color: var(--ink-3)">
      <Spinner :size="24" />
    </div>

    <!-- Not enabled on this workspace -->
    <div
      v-else-if="unavailable"
      data-testid="agents-disabled"
      class="mb-[18px] rounded-2xl px-[34px] py-[40px]"
      style="background: var(--surface); border: 1px solid var(--line); box-shadow: var(--shadow)"
    >
      <div
        class="mb-4 flex h-12 w-12 items-center justify-center rounded-[13px]"
        style="background: var(--accent-soft); color: var(--accent-soft-ink)"
      >
        <Icon name="agent" :size="24" />
      </div>
      <h2 class="m-0 mb-[6px] text-[18px] font-bold" style="letter-spacing: -0.01em">{{ t('agentsUi.disabled.title') }}</h2>
      <p class="m-0 mb-5 max-w-[620px] text-[13.5px] leading-[1.55]" style="color: var(--ink-2)">
        {{ t('agentsUi.disabled.body') }}
      </p>
      <div class="mb-2 text-[13px] font-semibold" style="color: var(--ink-2)">{{ t('agentsUi.disabled.howTo') }}</div>
      <div class="flex max-w-[420px] flex-col gap-2">
        <CodeSnippet code="ACCESS_TOKENS_ENABLED=true" filename="workspace-api" />
        <CodeSnippet code="MCP_ENABLED=true" filename="workspace-api" />
      </div>
      <div class="mt-3 text-[12.5px]" style="color: var(--ink-3)">{{ t('agentsUi.disabled.hosted') }}</div>
    </div>

    <template v-else>
      <!-- Tokens are on, MCP is not: no agent guides -->
      <section
        v-if="!guides"
        data-testid="agents-mcp-off"
        class="mb-[18px] rounded-2xl p-[22px]"
        style="background: var(--surface); border: 1px solid var(--line); box-shadow: var(--shadow)"
      >
        <h2 class="m-0 mb-1 text-[16px] font-bold">{{ t('agentsUi.mcpOff.title') }}</h2>
        <p class="m-0 mb-4 max-w-[620px] text-[13px] leading-[1.5]" style="color: var(--ink-2)">{{ t('agentsUi.mcpOff.body') }}</p>
        <div class="mb-2 text-[13px] font-semibold" style="color: var(--ink-2)">{{ t('agentsUi.mcpOff.howTo') }}</div>
        <div class="max-w-[420px]">
          <CodeSnippet code="MCP_ENABLED=true" filename="workspace-api" />
        </div>
        <div class="mt-3 text-[12.5px]" style="color: var(--ink-3)">{{ t('agentsUi.disabled.hosted') }}</div>
      </section>

      <!-- Connect -->
      <section
        v-else
        data-testid="agents-connect"
        class="mb-[18px] rounded-2xl p-[22px]"
        style="background: var(--surface); border: 1px solid var(--line); box-shadow: var(--shadow)"
      >
        <h2 id="agents-connect-title" class="m-0 mb-3 text-[16px] font-bold">{{ t('agentsUi.connect.title') }}</h2>
        <div class="mb-2 flex">
          <Segmented v-model="client" :options="clientOptions" aria-labelledby="agents-connect-title" />
        </div>
        <div class="mb-5 text-[12.5px]" style="color: var(--ink-3)">{{ t(`agentsUi.connect.for.${client}`) }}</div>

        <!-- Claude, signing in with the workspace account -->
        <div v-if="client === 'claude' && signIn" data-testid="agents-guide-claude-oauth">
          <ol class="m-0 flex list-none flex-col gap-5 p-0">
            <GuideStep :n="1" :title="t('agentsUi.claude.open')">
              <a
                :href="CLAUDE_CONNECTORS_URL"
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex h-[34px] items-center gap-[7px] rounded-[9px] px-3 text-[12.5px] font-semibold no-underline"
                style="border: 1px solid var(--line); color: var(--ink); background: var(--surface)"
              >
                {{ t('agentsUi.claude.openLink') }}<Icon name="launch" :size="13" />
              </a>
              <div class="mt-2 text-[12.5px] leading-[1.5]" style="color: var(--ink-3)">{{ t('agentsUi.claude.teamOAuth') }}</div>
            </GuideStep>
            <GuideStep :n="2" :title="t('agentsUi.claude.url')">
              <CopyRow :label="t('agentsUi.connect.url')" :value="endpoint" testid="agents-endpoint" />
            </GuideStep>
            <GuideStep :n="3" :title="t('agentsUi.claude.keepSignIn')">
              <div class="text-[12.5px] leading-[1.5]" style="color: var(--ink-3)" data-testid="agents-signin-settings">{{ t('agentsUi.claude.detected') }}</div>
            </GuideStep>
            <GuideStep :n="4" :title="t('agentsUi.claude.signIn')" />
          </ol>
          <div
            class="mt-5 flex items-start gap-2 rounded-[10px] px-3 py-[9px] text-[12.5px] leading-[1.5]"
            style="background: var(--info-soft); color: var(--info-ink)"
          >
            <Icon name="info" :size="15" :style="{ flex: 'none', marginTop: '1px' }" />
            <span>{{ t('agentsUi.claude.oauthNote') }}</span>
          </div>
        </div>

        <!-- Claude, with an access token in a request header -->
        <div v-else-if="client === 'claude'" data-testid="agents-guide-claude-header">
          <ol class="m-0 flex list-none flex-col gap-5 p-0">
            <GuideStep :n="1" :title="t('agentsUi.step.token')">
              <AgentTokenStep :secret="secret" :default-name="defaultTokenName('claude')" :create="createToken" @dismiss="secret = ''" />
            </GuideStep>
            <GuideStep :n="2" :title="t('agentsUi.claude.openAndUrl')">
              <a
                :href="CLAUDE_CONNECTORS_URL"
                target="_blank"
                rel="noopener noreferrer"
                class="mb-3 inline-flex h-[34px] items-center gap-[7px] rounded-[9px] px-3 text-[12.5px] font-semibold no-underline"
                style="border: 1px solid var(--line); color: var(--ink); background: var(--surface)"
              >
                {{ t('agentsUi.claude.openLink') }}<Icon name="launch" :size="13" />
              </a>
              <CopyRow :label="t('agentsUi.connect.url')" :value="endpoint" testid="agents-endpoint" />
            </GuideStep>
            <GuideStep :n="3" :title="t('agentsUi.claude.apiKey')">
              <CopyRow :label="t('agentsUi.claude.apiKeyLabel')" :value="apiKey" testid="agents-api-key" />
              <div class="mt-2 text-[12.5px] leading-[1.5]" style="color: var(--ink-3)">{{ t('agentsUi.claude.apiKeyHint') }}</div>
              <div class="mt-3 mb-2 text-[12.5px] leading-[1.5]" style="color: var(--ink-3)">{{ t('agentsUi.claude.header') }}</div>
              <div class="flex flex-col gap-2" data-testid="agents-header">
                <CopyRow :label="t('agentsUi.claude.headerName')" value="authorization" />
                <CopyRow :label="t('agentsUi.claude.headerValue')" :value="header" testid="agents-header-value" />
              </div>
            </GuideStep>
            <GuideStep :n="4" :title="t('agentsUi.claude.addConnect')" />
          </ol>
          <div
            data-testid="agents-team-warning"
            class="mt-5 flex items-start gap-2 rounded-[10px] px-3 py-[9px] text-[12.5px] leading-[1.5]"
            style="background: var(--warn-soft); color: var(--warn-ink)"
          >
            <Icon name="danger" :size="15" :style="{ flex: 'none', marginTop: '1px' }" />
            <span>{{ t('agentsUi.claude.teamToken') }}</span>
          </div>
          <div class="mt-2 text-[12.5px] leading-[1.5]" style="color: var(--ink-3)">{{ t('agentsUi.claude.noSignIn') }}</div>
        </div>

        <!-- Claude Code -->
        <div v-else-if="client === 'claude-code'" data-testid="agents-guide-claude-code">
          <ol class="m-0 flex list-none flex-col gap-5 p-0">
            <GuideStep :n="1" :title="t('agentsUi.step.token')">
              <AgentTokenStep :secret="secret" :default-name="defaultTokenName('claude-code')" :create="createToken" @dismiss="secret = ''" />
            </GuideStep>
            <GuideStep :n="2" :title="t('agentsUi.code.run')">
              <div data-testid="agents-snippet">
                <CodeSnippet :code="claudeCodeSnippet" filename="terminal" />
              </div>
              <div
                class="mt-2 flex items-start gap-2 rounded-[10px] px-3 py-[9px] text-[12.5px] leading-[1.5]"
                style="background: var(--warn-soft); color: var(--warn-ink)"
              >
                <Icon name="danger" :size="15" :style="{ flex: 'none', marginTop: '1px' }" />
                <span>{{ t('agentsUi.code.scope') }}</span>
              </div>
            </GuideStep>
            <GuideStep :n="3" :title="t('agentsUi.code.check')" />
          </ol>
        </div>

        <!-- Any other MCP client -->
        <div v-else data-testid="agents-guide-generic">
          <ol class="m-0 flex list-none flex-col gap-5 p-0">
            <GuideStep :n="1" :title="t('agentsUi.step.token')">
              <AgentTokenStep :secret="secret" :default-name="defaultTokenName('generic')" :create="createToken" @dismiss="secret = ''" />
            </GuideStep>
            <GuideStep :n="2" :title="t('agentsUi.generic.configure')">
              <div data-testid="agents-snippet">
                <CodeSnippet :code="genericSnippet" filename="MCP" />
              </div>
              <div class="mt-2 text-[12.5px] leading-[1.5]" style="color: var(--ink-3)">{{ t('agentsUi.generic.hint') }}</div>
            </GuideStep>
          </ol>
        </div>

        <div
          v-if="secret && !(client === 'claude' && signIn)"
          class="mt-5 flex items-start gap-2 rounded-[10px] px-3 py-[9px] text-[12.5px] leading-[1.5]"
          style="background: var(--clay-soft); color: var(--clay-soft-ink)"
        >
          <Icon name="danger" :size="15" :style="{ flex: 'none', marginTop: '1px' }" />
          <span>{{ t('agentsUi.connect.tokenFilled') }}</span>
        </div>
      </section>

      <!-- API access: workspace:manage and workspace:inspect tokens -->
      <section
        data-testid="agents-api"
        class="mb-[18px] rounded-2xl p-[22px]"
        style="background: var(--surface); border: 1px solid var(--line); box-shadow: var(--shadow)"
      >
        <h2 class="m-0 mb-1 text-[16px] font-bold">{{ t('agentsUi.api.title') }}</h2>
        <div class="mb-4 text-[13px] leading-[1.5]" style="color: var(--ink-2)">{{ t('agentsUi.api.intro') }}</div>
        <ol class="m-0 flex list-none flex-col gap-5 p-0">
          <GuideStep :n="1" :title="t('agentsUi.step.token')">
            <AgentTokenStep
              :secret="apiSecret"
              :default-name="t('agentsUi.api.defaultName')"
              :create="createApiToken"
              :accesses="['manage', 'inspect']"
              :workspace-ownable="canAdminister"
              :reuse-hint="false"
              @dismiss="apiSecret = ''"
            />
          </GuideStep>
          <GuideStep :n="2" :title="t('agentsUi.api.try')">
            <div data-testid="agents-api-snippet">
              <CodeSnippet :code="apiCurl" filename="terminal" />
            </div>
            <div class="mt-2 text-[12.5px] leading-[1.5]" style="color: var(--ink-3)">{{ t('agentsUi.api.refused') }}</div>
          </GuideStep>
        </ol>
      </section>

      <!-- Tokens -->
      <section
        class="mb-[18px] overflow-hidden rounded-2xl"
        style="background: var(--surface); border: 1px solid var(--line); box-shadow: var(--shadow)"
      >
        <div class="px-[22px] pb-4 pt-[20px]">
          <h2 class="m-0 mb-1 text-[16px] font-bold">{{ t('agentsUi.tokens.title') }}</h2>
          <div class="text-[13px] leading-[1.5]" style="color: var(--ink-2)">{{ t('agentsUi.tokens.intro') }}</div>
        </div>

        <!-- list -->
        <div
          class="grid gap-[14px] px-[22px] py-[10px] text-[11.5px] font-bold uppercase"
          style="
            grid-template-columns: 2fr 1.1fr 0.9fr 1fr 1fr 112px;
            border-top: 1px solid var(--line);
            border-bottom: 1px solid var(--line);
            letter-spacing: 0.04em;
            color: var(--ink-3);
          "
        >
          <div>{{ t('agentsUi.tokens.cols.name') }}</div>
          <div>{{ t('agentsUi.tokens.cols.scopes') }}</div>
          <div>{{ t('agentsUi.tokens.cols.created') }}</div>
          <div>{{ t('agentsUi.tokens.cols.expires') }}</div>
          <div>{{ t('agentsUi.tokens.cols.lastUsed') }}</div>
          <div></div>
        </div>

        <div v-if="tokens.length === 0" class="px-[22px] py-10 text-center text-[13px]" style="color: var(--ink-3)">
          {{ t('agentsUi.tokens.empty') }}
        </div>
        <div
          v-for="tok in sorted"
          v-else
          :key="tok.id"
          data-testid="agents-token-row"
          :data-state="rowState(tok)"
          class="grid items-center gap-[14px] px-[22px] py-[13px]"
          style="grid-template-columns: 2fr 1.1fr 0.9fr 1fr 1fr 112px; border-top: 1px solid var(--line-2)"
        >
          <div class="flex min-w-0 items-center gap-[10px]" :style="{ opacity: rowState(tok) === 'revoked' || rowState(tok) === 'expired' ? 0.6 : 1 }">
            <div
              class="flex h-[30px] w-[30px] flex-none items-center justify-center rounded-lg"
              style="background: var(--surface-2); border: 1px solid var(--line); color: var(--ink-3)"
            >
              <Icon name="agent" :size="15" />
            </div>
            <div class="min-w-0">
              <div class="truncate text-[13.5px] font-semibold" :title="tok.name">{{ tok.name }}</div>
              <div class="truncate font-mono text-[11.5px]" style="color: var(--ink-3)">{{ tok.prefix }}…</div>
            </div>
          </div>
          <div class="flex flex-wrap gap-1">
            <span
              v-for="s in tok.scopes"
              :key="s"
              class="rounded-full px-[9px] py-[2px] text-[11.5px] font-bold"
              :style="s === 'workspace:write' || s === 'workspace:manage'
                ? { background: 'var(--clay-soft)', color: 'var(--clay-soft-ink)' }
                : { background: 'var(--info-soft)', color: 'var(--info-ink)' }"
              :title="s"
              >{{ scopeLabel(s) }}</span
            >
          </div>
          <div class="text-[12.5px]" style="color: var(--ink-2)" :title="tok.createdAt">{{ formatDate(tok.createdAt) }}</div>
          <div class="min-w-0">
            <span
              v-if="rowState(tok) === 'revoked'"
              class="rounded-full px-[9px] py-[2px] text-[11.5px] font-bold"
              style="background: var(--surface-2); color: var(--ink-3); border: 1px solid var(--line)"
              :title="tok.revokedAt"
              >{{ t(`agentsUi.tokens.revokedBy.${revokeReasonKey(tok)}`) }}</span
            >
            <span
              v-else-if="rowState(tok) === 'expired'"
              class="rounded-full px-[9px] py-[2px] text-[11.5px] font-bold"
              style="background: var(--err-soft); color: var(--err-ink)"
              :title="tok.expiresAt"
              >{{ t('agentsUi.tokens.expired') }}</span
            >
            <span
              v-else-if="rowState(tok) === 'expiring'"
              data-testid="agents-expiring"
              class="rounded-full px-[9px] py-[2px] text-[11.5px] font-bold"
              style="background: var(--warn-soft); color: var(--warn-ink)"
              :title="formatDate(tok.expiresAt)"
              >{{ t('agentsUi.tokens.expiresIn', daysLeft(tok.expiresAt, now)) }}</span
            >
            <span v-else class="text-[12.5px]" style="color: var(--ink-2)" :title="tok.expiresAt">{{ formatDate(tok.expiresAt) }}</span>
          </div>
          <div class="truncate text-[12.5px]" style="color: var(--ink-3)" :title="tok.lastUsedAt">
            {{ tok.lastUsedAt ? formatRelative(tok.lastUsedAt, now, locale) : t('agentsUi.tokens.neverUsed') }}
          </div>
          <div class="flex justify-end gap-1.5">
            <TokenActivityToggle v-if="trail.shown.value" v-model="activityTokenId" :token-id="tok.id" />
            <button
              v-if="rowState(tok) === 'active' || rowState(tok) === 'expiring'"
              type="button"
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

      <WorkspaceTokens v-if="canAdminister" :key="workspaceListKey" @revoked="loadTokens()" />
    </template>

    <!-- What the agent can do + prompts + safety (also shown when disabled: it is what the operator would be turning on) -->
    <div v-if="!loading" class="grid gap-[18px]" style="grid-template-columns: repeat(auto-fit, minmax(320px, 1fr))">
      <section
        data-testid="agents-capabilities"
        class="rounded-2xl p-[22px]"
        style="background: var(--surface); border: 1px solid var(--line); box-shadow: var(--shadow)"
      >
        <h2 class="m-0 mb-3 text-[16px] font-bold">{{ t('agentsUi.can.title') }}</h2>
        <div v-for="group in capabilityGroups" :key="group.scope" class="mb-4">
          <div class="mb-2 flex items-center gap-2 text-[12px] font-bold uppercase" style="letter-spacing: 0.04em; color: var(--ink-3)">
            <span
              class="rounded-full px-[9px] py-[2px] text-[11px] normal-case"
              :style="group.scope === 'write'
                ? { background: 'var(--clay-soft)', color: 'var(--clay-soft-ink)', letterSpacing: 0 }
                : { background: 'var(--info-soft)', color: 'var(--info-ink)', letterSpacing: 0 }"
              >{{ group.scope }}</span
            >
            {{ t(group.scope === 'read' ? 'agentsUi.can.read' : 'agentsUi.can.write') }}
          </div>
          <ul class="m-0 list-none p-0">
            <li
              v-for="c in group.items"
              :key="c.key"
              class="flex gap-2 py-[3px] text-[13px] leading-[1.45]"
              :title="t('agentsUi.can.tools', { tools: c.tools.join(', ') })"
            >
              <Icon name="check" :size="14" :style="{ flex: 'none', marginTop: '2px', color: 'var(--ok)' }" />
              <span>{{ t(`agentsUi.can.items.${c.key}`) }}</span>
            </li>
          </ul>
        </div>
        <div class="text-[12.5px] leading-[1.5]" style="color: var(--ink-3)">{{ t('agentsUi.can.never') }}</div>
      </section>

      <div class="flex flex-col gap-[18px]">
        <section
          class="rounded-2xl p-[22px]"
          style="background: var(--surface); border: 1px solid var(--line); box-shadow: var(--shadow)"
        >
          <h2 class="m-0 mb-3 text-[16px] font-bold">{{ t('agentsUi.prompts.title') }}</h2>
          <div
            v-for="p in PROMPTS"
            :key="p"
            class="mb-2 flex items-center gap-2 rounded-[10px] py-[7px] pl-3 pr-[6px] last:mb-0"
            style="background: var(--inset)"
          >
            <span class="flex-1 text-[13px] leading-[1.45]" style="color: var(--ink)">{{ t(`agentsUi.prompts.items.${p}`) }}</span>
            <CopyButton :value="t(`agentsUi.prompts.items.${p}`)" :size="28" />
          </div>
        </section>

        <section
          data-testid="agents-safety"
          class="rounded-2xl p-[22px]"
          style="background: var(--surface); border: 1px solid var(--line); box-shadow: var(--shadow)"
        >
          <h2 class="m-0 mb-3 flex items-center gap-2 text-[16px] font-bold">
            <Icon name="lock" :size="16" :style="{ color: 'var(--ink-3)' }" />{{ t('agentsUi.safety.title') }}
          </h2>
          <ul class="m-0 flex list-none flex-col gap-2 p-0 text-[13px] leading-[1.5]" style="color: var(--ink-2)">
            <li>{{ t('agentsUi.safety.actsAsYou') }}</li>
            <li>{{ t('agentsUi.safety.injection') }}</li>
            <li>{{ t('agentsUi.safety.revoke') }}</li>
          </ul>
        </section>
      </div>
    </div>
  </div>
</template>
