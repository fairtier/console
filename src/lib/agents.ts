// The "AI agents" page's logic: the MCP endpoint of this workspace, the
// copy-paste setup for common MCP clients, access-token state, and the static
// table of what an agent can do there.
//
// Framework-free so it can be unit-tested in place; the view only renders.
//
// The server side is workspace-api's embedded MCP endpoint (`<api>/mcp`, off
// unless the box sets MCP_ENABLED=true) and access_token.v1. Read and write
// tokens are accepted by /mcp only; a manage token, or an inspect token (its
// read-only half), by the workspace API only (for scripts, CI and
// infrastructure as code), never by /mcp.

import { RevokeReason } from '../api/gen/access_token_pb.js'

/** What the snippets show until a freshly created token is on screen. */
export const TOKEN_PLACEHOLDER = '<your-access-token>'

/** The MCP server name the snippets register this workspace under. */
export const MCP_SERVER_NAME = 'fairtier'

export const SCOPE_READ = 'workspace:read'
export const SCOPE_WRITE = 'workspace:write'
export const SCOPE_MANAGE = 'workspace:manage'
/** The API's read-only scope (workspace-api 0.109.0+): a plan, a refresh, an import. */
export const SCOPE_INSPECT = 'workspace:inspect'

/** Presets offered for a new token's lifetime; the server caps at 365. */
export const EXPIRY_PRESETS = [30, 90, 365] as const
export type ExpiryPreset = (typeof EXPIRY_PRESETS)[number]

/** A token within this many days of expiring gets a warning chip. */
export const EXPIRY_WARNING_DAYS = 14

/**
 * The URL an MCP client connects to: the workspace API's base (the same one
 * the RPC transport uses) plus `/mcp`. Trailing slashes on the configured base
 * are tolerated, since `FT_WORKSPACE_API_URL` is typed by a person.
 */
export function mcpEndpoint(apiBase: string): string {
    return `${apiBase.trim().replace(/\/+$/, '')}/mcp`
}

/**
 * How the AI agents page learns whether a capability is on: from the
 * bootstrap document when the box sends it, and only for a box too old to
 * send it by probing `ListAccessTokens`.
 */
export type McpAvailability = 'enabled' | 'disabled' | 'probe'

export function mcpAvailability(advertised: boolean | undefined): McpAvailability {
    if (advertised === undefined) return 'probe'
    return advertised ? 'enabled' : 'disabled'
}

/**
 * Whether the workspace serves access tokens, which is what the page's token
 * management (the API section and the token lists) follows: the bootstrap
 * document's `capabilities.access_tokens`, else, on a box older than that
 * field, `capabilities.mcp` (such a box served tokens exactly with MCP), else
 * a probe. MCP itself only decides whether the agent guides are offered.
 */
export function accessTokenAvailability(accessTokens: boolean | undefined, mcp: boolean | undefined): McpAvailability {
    return mcpAvailability(accessTokens ?? mcp)
}

/**
 * Whether the page offers the agent guides (connecting an MCP client): only
 * while the box serves /mcp. A box too old to say, whose token API answered
 * the probe, served tokens only with MCP, so it does.
 */
export function agentGuidesOffered(mcp: boolean | undefined): boolean {
    return mcp !== false
}

/** The endpoint the box advertises, else the one derived from the API base. */
export function resolveMcpEndpoint(advertised: string, apiBase: string): string {
    return advertised.trim() !== '' ? advertised.trim() : mcpEndpoint(apiBase)
}

// --- Clients ----------------------------------------------------------------

/**
 * Where a person connects from. Analysts use Claude (claude.ai and the
 * desktop app share their connectors), developers Claude Code; everything
 * else gets the raw URL and header.
 */
export type ClientId = 'claude' | 'claude-code' | 'generic'
export const CLIENTS: readonly ClientId[] = ['claude', 'claude-code', 'generic']

/**
 * claude.ai's OAuth client ID: the URL of its client ID metadata document.
 * A workspace that accepts claude.ai's sign-in registers a client under
 * exactly this ID and allows it at /mcp (workspace-api docs/mcp.md, "OAuth
 * sign-in"). claude.ai presents it by itself, because the authorization
 * server metadata the workspace serves advertises client ID metadata
 * documents; the person never types it.
 */
export const CLAUDE_AI_CLIENT_ID = 'https://claude.ai/oauth/mcp-oauth-client-metadata'

/** Where a person adds a custom connector in Claude. */
export const CLAUDE_CONNECTORS_URL = 'https://claude.ai/customize/connectors'

/**
 * Whether a person can connect Claude by signing in with their workspace
 * account; otherwise Claude connects with an access token in a request
 * header. Needs both the capability (`capabilities.mcp_oauth`) and claude.ai's
 * client among the clients /mcp accepts (`mcp_oauth_clients`); a box too old
 * to send either gets false.
 */
export function claudeSignIn(oauth: boolean | undefined, clients: readonly string[] | undefined): boolean {
    return !!oauth && !!clients && clients.includes(CLAUDE_AI_CLIENT_ID)
}

/**
 * What Claude's API key field takes: the token alone. With Send as set to
 * Authorization: Bearer, Claude adds the scheme itself. The placeholder
 * stands in until a token is on screen.
 */
export function apiKeyValue(token: string): string {
    return token || TOKEN_PLACEHOLDER
}

/** The Authorization header's value, with the placeholder until a token is on screen. */
export function bearerValue(token: string): string {
    return `Bearer ${token || TOKEN_PLACEHOLDER}`
}

/**
 * The setup snippet for a client configured by text. `token` is the secret
 * while it is on screen, otherwise empty — the placeholder stands in for it.
 *
 * Claude Code's line pins `--scope user` (the default, `local`, is fine too;
 * `project` writes the token into the repository's .mcp.json) and stays on one
 * line so it pastes the same into a POSIX shell and PowerShell.
 */
export function clientSnippet(client: Exclude<ClientId, 'claude'>, endpoint: string, token: string): string {
    const bearer = bearerValue(token)
    switch (client) {
        case 'claude-code':
            return `claude mcp add --transport http --scope user ${MCP_SERVER_NAME} ${endpoint} --header "Authorization: ${bearer}"`
        case 'generic':
            return `URL:       ${endpoint}\nTransport: Streamable HTTP (POST)\nHeader:    Authorization: ${bearer}`
    }
}

/** A sensible default name for a token created from a client's steps. */
export function defaultTokenName(client: ClientId): string {
    switch (client) {
        case 'claude':
            return 'Claude'
        case 'claude-code':
            return 'Claude Code'
        case 'generic':
            return ''
    }
}

// --- Scopes -----------------------------------------------------------------

/**
 * The choices the create form offers, rather than raw scope strings: read and
 * operate for an agent, manage and inspect (read only) for a machine calling
 * the API.
 */
export type Access = 'read' | 'operate' | 'manage' | 'inspect'

/**
 * Scopes to request for a choice. The server stores write as read+write
 * anyway; asking for both makes the request say what it means.
 */
export function scopesFor(access: Access): string[] {
    switch (access) {
        case 'operate':
            return [SCOPE_READ, SCOPE_WRITE]
        case 'manage':
            return [SCOPE_MANAGE]
        case 'inspect':
            return [SCOPE_INSPECT]
        case 'read':
            return [SCOPE_READ]
    }
}

/** What the create form asks the page to mint. */
export interface CreateTokenRequest {
    name: string
    scopes: string[]
    expiresInDays: number
    /** The workspace owns the token rather than the person creating it. */
    workspaceOwned: boolean
}

/**
 * A first call against the workspace API with a manage token, to check it
 * works: list the pipelines. `token` is the secret while it is on screen,
 * otherwise empty.
 */
export function apiSnippet(apiBase: string, token: string): string {
    const base = apiBase.trim().replace(/\/+$/, '')
    return [
        `curl -sS ${base}/pipeline.v1.PipelineService/ListPipelines \\`,
        `  -H "Content-Type: application/json" \\`,
        `  -H "Authorization: ${bearerValue(token)}" \\`,
        `  -d '{}'`,
    ].join('\n')
}

/** Whether a token can use the write tools (write implies read). */
export function canOperate(scopes: readonly string[]): boolean {
    return scopes.includes(SCOPE_WRITE)
}

/**
 * Whether a scope lets its token change the workspace (write, manage), which
 * the token lists mark in the warning colour; read and inspect only look.
 */
export function scopeChanges(scope: string): boolean {
    return scope === SCOPE_WRITE || scope === SCOPE_MANAGE
}

/** Short chip label for a scope: `workspace:write` → `write`. */
export function scopeLabel(scope: string): string {
    return scope.replace(/^workspace:/, '')
}

// --- Token state ------------------------------------------------------------

export type TokenState = 'active' | 'expiring' | 'expired' | 'revoked'

export interface TokenTimes {
    expiresAt: string
    revokedAt: string
}

const DAY_MS = 86_400_000

/**
 * Where a token stands at `now`. Revoked wins over expired (it is the act a
 * person took); "expiring" is active with fewer than EXPIRY_WARNING_DAYS left.
 * An unparseable expiry is treated as active — the server owns the truth and
 * a bad timestamp is not a reason to scare anyone.
 */
export function tokenState(t: TokenTimes, now: number = Date.now()): TokenState {
    if (t.revokedAt) return 'revoked'
    const exp = Date.parse(t.expiresAt)
    if (Number.isNaN(exp)) return 'active'
    if (exp <= now) return 'expired'
    if (exp - now < EXPIRY_WARNING_DAYS * DAY_MS) return 'expiring'
    return 'active'
}

/** Whole days until expiry, rounded up (0 when expired or unparseable). */
export function daysLeft(expiresAt: string, now: number = Date.now()): number {
    const exp = Date.parse(expiresAt)
    if (Number.isNaN(exp) || exp <= now) return 0
    return Math.ceil((exp - now) / DAY_MS)
}

/**
 * Why a revoked token was revoked, as the key of its label. `null` when it is
 * not revoked. A revocation the server reports without a reason (an older
 * workspace-api) was the owner's: until reasons existed only the owner could.
 */
export type RevokeReasonKey = 'owner' | 'admin' | 'ownerRemoved'

export function revokeReasonKey(t: TokenTimes & { revokedReason?: RevokeReason }): RevokeReasonKey | null {
    if (!t.revokedAt) return null
    switch (t.revokedReason) {
        case RevokeReason.ADMIN:
            return 'admin'
        case RevokeReason.OWNER_REMOVED:
            return 'ownerRemoved'
        default:
            return 'owner'
    }
}

/** Usable tokens first (newest first, as the server sends them), then the rest. */
export function sortTokens<T extends TokenTimes>(tokens: readonly T[], now: number = Date.now()): T[] {
    const usable = (t: T) => {
        const s = tokenState(t, now)
        return s === 'active' || s === 'expiring'
    }
    return [...tokens.filter(usable), ...tokens.filter((t) => !usable(t))]
}

// --- Form -------------------------------------------------------------------

/** The server's limit on a token name. */
export const MAX_NAME_LENGTH = 100

export type TokenField = 'name' | 'scopes' | 'expiresInDays'

/** Client-side check, mirroring the server's; returns the failing field. */
export function validateTokenName(name: string): 'required' | 'tooLong' | null {
    const trimmed = name.trim()
    if (!trimmed) return 'required'
    if (trimmed.length > MAX_NAME_LENGTH) return 'tooLong'
    return null
}

/**
 * Where a server FieldViolation goes on the form. The server names fields in
 * proto terms (`name`, `scopes`, `expires_in_days`).
 */
export function tokenViolationField(field: string): TokenField | null {
    switch (field) {
        case 'name':
            return 'name'
        case 'scopes':
            return 'scopes'
        case 'expires_in_days':
            return 'expiresInDays'
        default:
            return null
    }
}

// --- What the agent can do --------------------------------------------------

export interface McpTool {
    /** The tool's name as the agent sees it. */
    name: string
    scope: 'read' | 'write'
}

/**
 * The tools workspace-api's /mcp serves (docs/mcp.md there). Static: the list
 * is descriptive copy for people deciding what to grant, not a capability
 * probe — the agent itself discovers the real list with tools/list.
 */
export const MCP_TOOLS: readonly McpTool[] = [
    { name: 'workspace_status', scope: 'read' },
    { name: 'list_tables', scope: 'read' },
    { name: 'describe_table', scope: 'read' },
    { name: 'run_query', scope: 'read' },
    { name: 'list_pipelines', scope: 'read' },
    { name: 'get_pipeline', scope: 'read' },
    { name: 'list_transformations', scope: 'read' },
    { name: 'get_transformation', scope: 'read' },
    { name: 'list_workflows', scope: 'read' },
    { name: 'get_workflow', scope: 'read' },
    { name: 'list_workflow_runs', scope: 'read' },
    { name: 'list_repo_files', scope: 'read' },
    { name: 'read_repo_file', scope: 'read' },
    { name: 'list_notifications', scope: 'read' },
    { name: 'trigger_pipeline', scope: 'write' },
    { name: 'trigger_transformation', scope: 'write' },
    { name: 'trigger_workflow', scope: 'write' },
    { name: 'create_workflow', scope: 'write' },
    { name: 'update_workflow', scope: 'write' },
    { name: 'write_repo_file', scope: 'write' },
]

/**
 * What the page lists, in plain words: a handful of capabilities per scope,
 * each backed by one or more tools (shown on hover).
 */
export interface Capability {
    key: string
    scope: 'read' | 'write'
    tools: string[]
}

export const CAPABILITIES: readonly Capability[] = [
    { key: 'status', scope: 'read', tools: ['workspace_status', 'list_notifications'] },
    { key: 'tables', scope: 'read', tools: ['list_tables', 'describe_table'] },
    { key: 'query', scope: 'read', tools: ['run_query'] },
    {
        key: 'runs',
        scope: 'read',
        tools: [
            'list_pipelines',
            'get_pipeline',
            'list_transformations',
            'get_transformation',
            'list_workflows',
            'get_workflow',
            'list_workflow_runs',
        ],
    },
    { key: 'repos', scope: 'read', tools: ['list_repo_files', 'read_repo_file'] },
    { key: 'trigger', scope: 'write', tools: ['trigger_pipeline', 'trigger_transformation', 'trigger_workflow'] },
    { key: 'workflows', scope: 'write', tools: ['create_workflow', 'update_workflow'] },
    { key: 'commit', scope: 'write', tools: ['write_repo_file'] },
]

/** Capabilities grouped by scope, read first. */
export function capabilitiesByScope(): { scope: 'read' | 'write'; items: Capability[] }[] {
    return (['read', 'write'] as const).map((scope) => ({
        scope,
        items: CAPABILITIES.filter((c) => c.scope === scope),
    }))
}
