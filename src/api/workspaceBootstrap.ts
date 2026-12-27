// The workspace's unauthenticated bootstrap document.
//
// Everything here has to be readable BEFORE the Console can authenticate,
// because it is what tells the Console which Casdoor to authenticate against.
// That is why it is plain HTTP rather than an RPC, and why it carries only
// public facts: the issuer is a public DNS name, the slug is in the hostname
// the request was sent to, and an OAuth public-client id is public by design
// (PKCE, no secret). Same disclosure class as an OIDC discovery document.
//
// It is the Console's only discovery path, which is why the capabilities
// travel with it.

import { workspaceApiBase } from './transport'

export interface WorkspaceCapabilities {
    /**
     * Served by the API but always false here: a workspace deployment has no
     * billing, provisioning or central identity. Kept so the interface
     * matches the wire document; nothing reads it.
     */
    control_plane: boolean
    rill: boolean
    cube: boolean
    duckflight: boolean
    filedrop: boolean
    google_oauth: boolean
    /**
     * The DuckDB extensions a `duckdb` pipeline may name here (workspace-api
     * v0.34+). The source picker offers one tile per system it has a form for
     * whose extension is in this list.
     *
     * Optional because an older box omits it, and the honest reading of an
     * absent list is "this box did not say", not "this box accepts nothing":
     * the picker then offers everything, as it did before the field existed.
     */
    duckdb_extensions?: string[]
    /**
     * Source types whose connection the box's worker can probe. Absent on a
     * box that predates source tests — the wizard then shows no Test button.
     */
    testable_source_types?: string[]
    /**
     * Whether this workspace serves the access-token API and accepts
     * `workspace:manage` tokens on its API (workspace-api 0.89.0+:
     * `ACCESS_TOKENS_ENABLED`, or `MCP_ENABLED`, which needs them). The AI
     * agents page shows token management from this, not from `mcp`. A box
     * older than the field omits it and served tokens exactly while it
     * served MCP, so its absence reads as the value of `mcp`.
     */
    access_tokens?: boolean
    /**
     * Whether this workspace serves the MCP endpoint (`MCP_ENABLED=true`),
     * which implies `access_tokens`. Optional because a box older than the
     * field omits it; the AI agents page then probes `ListAccessTokens`
     * instead.
     */
    mcp?: boolean
    /**
     * Whether `/mcp` also accepts OAuth sign-in through the workspace's own
     * identity provider (workspace-api docs/mcp.md, "OAuth sign-in"), so a
     * hosted client such as claude.ai connects without an access token.
     * Absent on a box older than the field: treated as "tokens only".
     */
    mcp_oauth?: boolean
}

export interface WorkspaceBootstrap {
    slug: string
    customer_domain: string
    casdoor_issuer: string
    casdoor_org: string
    console_client_id: string
    /**
     * Public endpoints of the workspace's sibling services (workspace-api
     * v0.18+). Older deployments omit them; the views degrade to not
     * offering the link.
     */
    lakekeeper_url?: string
    lakekeeper_warehouse?: string
    /** Present only while the app is enabled. */
    rill_url?: string
    /** Present only while the app is enabled. */
    cube_url?: string
    duckflight_url?: string
    /**
     * The browser-facing address of the workspace's Gitea and the user its
     * repositories belong to (workspace-api 0.90.0+), for links to
     * `<gitea_web_url>/<gitea_owner>/<repo>/commit/<sha>`. An older API omits
     * both, and a commit then reads as its sha (lib/gitLinks.ts).
     */
    gitea_web_url?: string
    gitea_owner?: string
    /** The MCP endpoint; present only while `capabilities.mcp` is true. */
    mcp_url?: string
    /**
     * The OAuth client IDs `/mcp` accepts tokens from; present only while
     * `capabilities.mcp_oauth` is true.
     */
    mcp_oauth_clients?: string[]
    capabilities: WorkspaceCapabilities
}

let cached: WorkspaceBootstrap | null = null
let inFlight: Promise<WorkspaceBootstrap | null> | null = null

/**
 * Fetches the workspace's bootstrap document, or null if the API is
 * unreachable. Cached for the session — the document only changes when the
 * workspace is redeployed.
 */
export async function loadWorkspaceBootstrap(): Promise<WorkspaceBootstrap | null> {
    if (cached) return cached
    if (!inFlight) {
        inFlight = fetchBootstrap().catch(() => null)
    }
    const doc = await inFlight
    if (doc) cached = doc
    return doc
}

async function fetchBootstrap(): Promise<WorkspaceBootstrap | null> {
    const base = workspaceApiBase()
    const resp = await fetch(`${base}/.well-known/fairtier-workspace`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(5000),
    })
    if (!resp.ok) return null
    return (await resp.json()) as WorkspaceBootstrap
}

/** Drops the cached document, e.g. after the workspace target changes. */
export function resetWorkspaceBootstrap(): void {
    cached = null
    inFlight = null
}
