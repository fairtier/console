/**
 * The AI agents page against a faked workspace API (./fixtures/workspaceApi):
 * the calm state when neither access tokens nor MCP are enabled on the box,
 * tokens without MCP (API tokens, no agent guides), the token list, creating
 * a token whose secret is shown once and fills the setup snippets, and
 * revoking one; and the Claude guide with and without OAuth sign-in.
 *
 * Set FT_E2E_SCREENSHOTS=<dir> to also write screenshots there (agents-*.png).
 */

import { join } from 'node:path'
import { test, expect, type Page } from '@playwright/test'
import { API, NEW_SECRET, fakeWorkspaceApi } from './fixtures/workspaceApi'

const SHOTS = process.env.FT_E2E_SCREENSHOTS
const ENDPOINT = `${API}/mcp`
const CLAUDE_CLIENT = 'https://claude.ai/oauth/mcp-oauth-client-metadata'

async function shot(page: Page, name: string) {
    if (!SHOTS) return
    await page.screenshot({ path: join(SHOTS, `${name}.png`) })
    await page.emulateMedia({ colorScheme: 'dark' })
    // Let colour transitions (copy buttons) finish before the capture.
    await page.waitForTimeout(400)
    await page.screenshot({ path: join(SHOTS, `${name}-dark.png`) })
    await page.emulateMedia({ colorScheme: 'light' })
}

test.use({ viewport: { width: 1360, height: SHOTS ? 1700 : 900 } })

test('with neither tokens nor MCP on the box, the page explains what they are and how they are enabled', async ({ page }) => {
    // A current box says so in the bootstrap document: no probe.
    const api = await fakeWorkspaceApi(page)
    await page.goto('/agents')

    const disabled = page.getByTestId('agents-disabled')
    await expect(disabled).toBeVisible()
    await expect(disabled).toContainText('MCP_ENABLED=true')
    await expect(disabled).toContainText('ACCESS_TOKENS_ENABLED=true')
    // Calm, not an error: no toast, no token UI.
    await expect(page.getByText('Could not load access tokens.')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Create token' })).toHaveCount(0)
    // What the operator would be turning on is still described.
    await expect(page.getByTestId('agents-capabilities')).toBeVisible()
    expect(api.calls).not.toContain('AccessTokenService/ListAccessTokens')

    // It sits in the Workspace group of the sidebar.
    await expect(page.getByRole('link', { name: 'AI agents' })).toBeVisible()
    await shot(page, 'agents-disabled')
})

test('access tokens without MCP: API tokens and the list, no agent guides', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { tokens: true })
    await page.goto('/agents')

    await expect(page.getByTestId('agents-disabled')).toHaveCount(0)
    const off = page.getByTestId('agents-mcp-off')
    await expect(off).toBeVisible()
    await expect(off).toContainText('MCP_ENABLED=true')
    await expect(page.getByTestId('agents-connect')).toHaveCount(0)
    expect(api.calls).toContain('AccessTokenService/ListAccessTokens')
    await expect(page.getByTestId('agents-token-row').first()).toBeVisible()

    const section = page.getByTestId('agents-api')
    await section.getByRole('button', { name: 'Create token' }).click()
    const form = section.getByTestId('agents-create')
    await form.getByLabel('Name').fill('terraform')
    await form.getByRole('button', { name: 'Create token' }).click()
    await expect(section.getByTestId('agents-secret-value')).toHaveText(NEW_SECRET)
    expect(api.bodies['AccessTokenService/CreateAccessToken']!.at(-1)).toEqual({ name: 'terraform', scopes: ['workspace:manage'], expiresInDays: 90 })
    await shot(page, 'agents-tokens-without-mcp')
})

test("access tokens without MCP: an admin sees everyone's tokens", async ({ page }) => {
    await fakeWorkspaceApi(page, { tokens: true, admin: true })
    await page.goto('/agents')
    await expect(page.getByTestId('agents-mcp-off')).toBeVisible()
    await expect(page.getByTestId('agents-workspace-tokens')).toBeVisible()
})

test('a box older than access_tokens: MCP on stands in for it', async ({ page }) => {
    await fakeWorkspaceApi(page, { mcp: true, bootstrapTokens: 'omit' })
    await page.goto('/agents')
    await expect(page.getByTestId('agents-disabled')).toHaveCount(0)
    await expect(page.getByTestId('agents-mcp-off')).toHaveCount(0)
    await expect(page.getByTestId('agents-connect')).toBeVisible()
    await expect(page.getByTestId('agents-api')).toBeVisible()
})

test('a box older than access_tokens: MCP off means no tokens, no probe', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { bootstrapTokens: 'omit' })
    await page.goto('/agents')
    await expect(page.getByTestId('agents-disabled')).toBeVisible()
    expect(api.calls).not.toContain('AccessTokenService/ListAccessTokens')
})

test('the list shows scopes, expiry warnings and revoked tokens', async ({ page }) => {
    await fakeWorkspaceApi(page, { mcp: true })
    await page.goto('/agents')

    // Claude first; without OAuth sign-in it connects with a token in a header.
    await expect(page.getByTestId('agents-guide-claude-header')).toBeVisible()
    await expect(page.getByTestId('agents-guide-claude-oauth')).toHaveCount(0)
    await expect(page.getByTestId('agents-endpoint')).toHaveText(ENDPOINT)
    // Claude's Sign-in method: API key, the token alone (Send as adds Bearer).
    const headerGuide = page.getByTestId('agents-guide-claude-header')
    await expect(headerGuide).toContainText('Under Sign-in method, choose API key')
    await expect(headerGuide).toContainText('Set Send as to Authorization: Bearer')
    await expect(headerGuide).not.toContainText('Automatic registration (DCR)')
    await expect(page.getByTestId('agents-api-key')).toHaveText('<your-access-token>')
    // The other form of the dialog: No sign-in and a request header.
    await expect(headerGuide).toContainText('If your dialog has no Sign-in method menu, choose No sign-in')
    await expect(page.getByTestId('agents-header-value')).toHaveText('Bearer <your-access-token>')
    await expect(page.getByTestId('agents-team-warning')).toContainText('everyone then uses this one token')
    await shot(page, 'agents-claude-header')

    await page.getByRole('radio', { name: 'Claude Code' }).click()
    const snippet = page.getByTestId('agents-snippet')
    await expect(snippet).toContainText(`claude mcp add --transport http --scope user fairtier ${ENDPOINT} --header "Authorization: Bearer <your-access-token>"`)
    await expect(page.getByTestId('agents-guide-claude-code')).toContainText('--scope project')

    const rows = page.getByTestId('agents-token-row')
    await expect(rows).toHaveCount(3)
    // Usable first; revoked last.
    await expect(rows.nth(2)).toHaveAttribute('data-state', 'revoked')
    await expect(rows.nth(2)).toContainText('Revoked')
    await expect(rows.nth(2).getByRole('button', { name: 'Revoke' })).toHaveCount(0)

    const expiring = rows.filter({ hasText: 'cursor on the build box' })
    await expect(expiring.getByTestId('agents-expiring')).toHaveText('in 5 days')
    await expect(expiring).toContainText('read')
    await expect(expiring).toContainText('write')
    await expect(rows.filter({ hasText: 'laptop claude code' })).toContainText('3 hours ago')
    await shot(page, 'agents-list')
})

test('with OAuth sign-in for claude.ai, Claude needs no token', async ({ page }) => {
    await fakeWorkspaceApi(page, { mcp: true, mcpOAuthClients: [CLAUDE_CLIENT] })
    await page.goto('/agents')

    const guide = page.getByTestId('agents-guide-claude-oauth')
    await expect(guide).toBeVisible()
    await expect(page.getByTestId('agents-endpoint')).toHaveText(ENDPOINT)
    // claude.ai picks its client by itself: nothing to type but the URL.
    await expect(page.getByTestId('agents-client-id')).toHaveCount(0)
    // Claude's own names for the settings to keep, and the ones to avoid.
    const settings = page.getByTestId('agents-signin-settings')
    await expect(settings).toContainText('Keep Sign-in method on OAuth, marked Detected')
    await expect(settings).toContainText('OAuth client on Claude’s OAuth client (CIMD)')
    await expect(settings).toContainText('Don’t choose Automatic registration (DCR), which this workspace doesn’t allow, or Your own OAuth client')
    await expect(guide).toContainText('There is no client ID or secret to enter')
    await expect(page.getByTestId('agents-api-key')).toHaveCount(0)
    await expect(guide).toContainText('No token needed')
    await expect(guide.getByRole('button', { name: 'Create token' })).toHaveCount(0)
    await expect(guide.getByRole('link', { name: 'Open Claude connectors' })).toHaveAttribute('href', 'https://claude.ai/customize/connectors')
    await shot(page, 'agents-claude-oauth')

    // The other guides still use tokens.
    await page.getByRole('radio', { name: 'Claude Code' }).click()
    await expect(page.getByTestId('agents-snippet')).toContainText('Authorization: Bearer <your-access-token>')
})

test('OAuth for other clients only: Claude falls back to the header', async ({ page }) => {
    await fakeWorkspaceApi(page, { mcp: true, mcpOAuthClients: ['some-other-client'] })
    await page.goto('/agents')
    await expect(page.getByTestId('agents-guide-claude-header')).toBeVisible()
    await expect(page.getByTestId('agents-guide-claude-oauth')).toHaveCount(0)
})

test('create: validation, the secret once, guides filled, gone on reload; revoke', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { mcp: true })
    await page.goto('/agents')

    await page.getByRole('radio', { name: 'Claude Code' }).click()
    await page.getByTestId('agents-connect').getByRole('button', { name: 'Create token' }).click()
    const form = page.getByTestId('agents-create')
    // Named after the client it is created for.
    await expect(form.getByLabel('Name')).toHaveValue('Claude Code')
    // An agent's guide offers the agent scopes only: /mcp refuses API tokens.
    await expect(form).toContainText('Read only')
    await expect(form).not.toContainText('Read through the API')
    await expect(form).not.toContainText('Manage through the API')

    // Client-side: a name is required.
    await form.getByLabel('Name').fill('')
    await form.getByRole('button', { name: 'Create token' }).click()
    await expect(form).toContainText('Give the token a name.')
    expect(api.calls).not.toContain('AccessTokenService/CreateAccessToken')

    // Server-side: a FieldViolation lands on its field.
    await form.getByLabel('Name').fill('taken')
    await form.getByRole('button', { name: 'Create token' }).click()
    await expect(form).toContainText('pick another name')

    await form.getByLabel('Name').fill('ci agent')
    await form.getByText('Read and operate', { exact: true }).click()
    await form.getByRole('radio', { name: '30 days' }).click()
    await shot(page, 'agents-create')
    await form.getByRole('button', { name: 'Create token' }).click()

    const reveal = page.getByTestId('agents-secret')
    await expect(reveal).toBeVisible()
    await expect(reveal).toContainText("You won't see this token again")
    await expect(page.getByTestId('agents-secret-value')).toHaveText(NEW_SECRET)
    const sent = api.bodies['AccessTokenService/CreateAccessToken']!.at(-1)!
    expect(sent).toEqual({ name: 'ci agent', scopes: ['workspace:read', 'workspace:write'], expiresInDays: 30 })

    // Every guide now carries the secret.
    await expect(page.getByTestId('agents-snippet')).toContainText(`--header "Authorization: Bearer ${NEW_SECRET}"`)
    await shot(page, 'agents-reveal')
    await page.getByRole('radio', { name: 'Other MCP clients' }).click()
    await expect(page.getByTestId('agents-snippet')).toContainText(`Authorization: Bearer ${NEW_SECRET}`)
    await page.getByRole('radio', { name: 'Claude Desktop & claude.ai' }).click()
    await expect(page.getByTestId('agents-api-key')).toHaveText(NEW_SECRET)
    await expect(page.getByTestId('agents-header-value')).toHaveText(`Bearer ${NEW_SECRET}`)

    const rows = page.getByTestId('agents-token-row')
    await expect(rows).toHaveCount(4)
    await expect(rows.first()).toContainText('ci agent')

    // Dismissing puts the placeholder back.
    await page.getByRole('button', { name: "I've saved the token" }).click()
    await expect(page.getByTestId('agents-api-key')).toHaveText('<your-access-token>')
    await expect(page.getByTestId('agents-header-value')).toHaveText('Bearer <your-access-token>')

    // The secret lives in the page only: a reload shows the placeholder again.
    await page.reload()
    await expect(page.getByTestId('agents-token-row')).toHaveCount(4)
    await expect(page.getByTestId('agents-secret')).toHaveCount(0)
    await expect(page.getByTestId('agents-header-value')).toHaveText('Bearer <your-access-token>')
    await expect(page.getByText(NEW_SECRET)).toHaveCount(0)

    // Revoke goes through the app's confirm dialog.
    const row = page.getByTestId('agents-token-row').filter({ hasText: 'ci agent' })
    await row.getByRole('button', { name: 'Revoke' }).click()
    await page.getByRole('button', { name: 'Revoke token' }).click()
    await expect(page.getByText('Access token revoked.')).toBeVisible()
    expect(api.bodies['AccessTokenService/RevokeAccessToken']!.at(-1)).toEqual({ id: 'tok-4' })
    await expect(page.getByTestId('agents-token-row').filter({ hasText: 'ci agent' })).toHaveAttribute('data-state', 'revoked')
})

test('a box too old to advertise MCP is probed: off', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { bootstrapMcp: 'omit' })
    await page.goto('/agents')
    await expect(page.getByTestId('agents-disabled')).toBeVisible()
    await expect(page.getByText('Could not load access tokens.')).toHaveCount(0)
    expect(api.calls).toContain('AccessTokenService/ListAccessTokens')
})

test('a box too old to advertise MCP is probed: on, endpoint from the API base', async ({ page }) => {
    await fakeWorkspaceApi(page, { mcp: true, bootstrapMcp: 'omit' })
    await page.goto('/agents')
    await expect(page.getByTestId('agents-disabled')).toHaveCount(0)
    await expect(page.getByTestId('agents-endpoint')).toHaveText(ENDPOINT)
})

test('the advertised MCP endpoint is the one the snippets use', async ({ page }) => {
    const advertised = 'https://data.example.test/mcp'
    await fakeWorkspaceApi(page, { mcp: true, mcpUrl: advertised })
    await page.goto('/agents')
    await expect(page.getByTestId('agents-endpoint')).toHaveText(advertised)
    await page.getByRole('radio', { name: 'Claude Code' }).click()
    await expect(page.getByTestId('agents-snippet')).toContainText(`claude mcp add --transport http --scope user fairtier ${advertised}`)
})

test('switching guides while a token is being created keeps its secret', async ({ page }) => {
    await fakeWorkspaceApi(page, { mcp: true })
    // Hold CreateAccessToken back so the switch lands mid-request.
    let release: () => void = () => {}
    const held = new Promise<void>((r) => (release = r))
    await page.route('**/CreateAccessToken', async (route) => {
        await held
        await route.fallback()
    })
    await page.goto('/agents')

    await page.getByRole('radio', { name: 'Claude Code' }).click()
    await page.getByTestId('agents-connect').getByRole('button', { name: 'Create token' }).click()
    await page.getByTestId('agents-create').getByRole('button', { name: 'Create token' }).click()
    await page.getByRole('radio', { name: 'Claude Desktop & claude.ai' }).click()
    release()

    await expect(page.getByTestId('agents-header-value')).toHaveText(`Bearer ${NEW_SECRET}`)
    await expect(page.getByTestId('agents-secret-value')).toHaveText(NEW_SECRET)
    await expect(page.getByTestId('agents-token-row').first()).toContainText('Claude Code')
})

test('a member sees only their own tokens: no workspace-wide list', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { mcp: true })
    await page.goto('/agents')
    await expect(page.getByTestId('agents-token-row')).toHaveCount(3)
    await expect(page.getByTestId('agents-workspace-tokens')).toHaveCount(0)
    expect(api.calls).not.toContain('AccessTokenService/ListWorkspaceAccessTokens')
})

test("an admin sees everyone's tokens, why one stopped working, and revokes another person's", async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { mcp: true, admin: true })
    await page.goto('/agents')

    const section = page.getByTestId('agents-workspace-tokens')
    await expect(section).toBeVisible()
    const rows = section.getByTestId('agents-workspace-token-row')
    await expect(rows).toHaveCount(5)

    // A former member's token: no name to show, revoked because they left.
    const carol = rows.filter({ hasText: 'carol ci' })
    await expect(carol).toContainText('Former member')
    await expect(carol).toContainText('Owner removed')
    await expect(carol).toHaveAttribute('data-state', 'revoked')
    await expect(carol.getByRole('button', { name: 'Revoke' })).toHaveCount(0)
    await shot(page, 'agents-admin')

    const bob = rows.filter({ hasText: "bob's notebook" })
    await expect(bob).toContainText('Bob Builder')
    await bob.getByRole('button', { name: 'Revoke' }).click()
    await expect(page.getByText('Agents using the token "bob\'s notebook" of Bob Builder lose access')).toBeVisible()
    await page.getByRole('button', { name: 'Revoke token' }).click()
    await expect(page.getByText('Access token revoked.')).toBeVisible()
    expect(api.bodies['AccessTokenService/RevokeWorkspaceAccessToken']!.at(-1)).toEqual({ id: 'tok-b1' })
    await expect(rows.filter({ hasText: "bob's notebook" })).toContainText('Revoked by an admin')

    // The admin's own token revoked from the workspace list shows in their list too.
    await rows.filter({ hasText: 'laptop claude code' }).getByRole('button', { name: 'Revoke' }).click()
    await page.getByRole('button', { name: 'Revoke token' }).click()
    await expect(page.getByTestId('agents-token-row').filter({ hasText: 'laptop claude code' })).toContainText('Revoked by an admin')
})

test("an admin's own new token shows in the workspace list too", async ({ page }) => {
    await fakeWorkspaceApi(page, { mcp: true, admin: true })
    await page.goto('/agents')
    const rows = page.getByTestId('agents-workspace-tokens').getByTestId('agents-workspace-token-row')
    await expect(rows).toHaveCount(5)
    await page.getByRole('radio', { name: 'Claude Code' }).click()
    await page.getByTestId('agents-connect').getByRole('button', { name: 'Create token' }).click()
    await page.getByTestId('agents-create').getByRole('button', { name: 'Create token' }).click()
    await expect(page.getByTestId('agents-secret')).toBeVisible()
    await expect(rows).toHaveCount(6)
})

test('API access: a manage token, kept apart from the agent guides', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { mcp: true })
    await page.goto('/agents')

    const section = page.getByTestId('agents-api')
    // Agent tokens do not work here, so the section does not offer one.
    await expect(section.getByRole('button', { name: 'Create token' })).toBeVisible()
    await expect(section).not.toContainText('one you already have')
    await expect(page.getByTestId('agents-connect')).toContainText('one you already have')
    await section.getByRole('button', { name: 'Create token' }).click()
    const form = section.getByTestId('agents-create')
    await expect(form).toContainText('Manage through the API')
    await expect(form).toContainText('Read through the API')
    await expect(form).not.toContainText('Read only')
    // A member cannot make it the workspace's.
    await expect(form.getByTestId('agents-workspace-owned')).toHaveCount(0)
    await form.getByLabel('Name').fill('github actions')
    await form.getByRole('button', { name: 'Create token' }).click()

    await expect(section.getByTestId('agents-secret-value')).toHaveText(NEW_SECRET)
    await expect(section.getByTestId('agents-api-snippet')).toContainText(`Authorization: Bearer ${NEW_SECRET}`)
    expect(api.bodies['AccessTokenService/CreateAccessToken']!.at(-1)).toEqual({ name: 'github actions', scopes: ['workspace:manage'], expiresInDays: 90 })
    // The agent guides keep the placeholder: /mcp refuses a manage token.
    await expect(page.getByTestId('agents-api-key')).toHaveText('<your-access-token>')
    await expect(page.getByTestId('agents-token-row').first()).toContainText('github actions')
    await shot(page, 'agents-api')
})

test('API access: a read-only token for a plan', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { mcp: true, admin: true })
    await page.goto('/agents')

    const section = page.getByTestId('agents-api')
    await section.getByRole('button', { name: 'Create token' }).click()
    const form = section.getByTestId('agents-create')
    await expect(form).toContainText('Manage through the API')
    await form.getByText('Read through the API').click()
    await form.getByLabel('Name').fill('terraform plan')
    await form.getByTestId('agents-workspace-owned').click()
    await form.getByRole('button', { name: 'Create token' }).click()

    await expect(section.getByTestId('agents-secret-value')).toHaveText(NEW_SECRET)
    expect(api.bodies['AccessTokenService/CreateWorkspaceAccessToken']!.at(-1)).toEqual({ name: 'terraform plan', scopes: ['workspace:inspect'], expiresInDays: 90 })
    await expect(page.getByTestId('agents-workspace-token-row').filter({ hasText: 'terraform plan' })).toContainText('inspect')
})

test("API access: an administrator can make the token the workspace's", async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { mcp: true, admin: true })
    await page.goto('/agents')

    const section = page.getByTestId('agents-api')
    await section.getByRole('button', { name: 'Create token' }).click()
    const form = section.getByTestId('agents-create')
    await form.getByLabel('Name').fill('terraform')
    await form.getByTestId('agents-workspace-owned').click()
    await form.getByRole('button', { name: 'Create token' }).click()

    await expect(section.getByTestId('agents-secret-value')).toHaveText(NEW_SECRET)
    expect(api.bodies['AccessTokenService/CreateWorkspaceAccessToken']!.at(-1)).toEqual({ name: 'terraform', scopes: ['workspace:manage'], expiresInDays: 90 })
    expect(api.calls).not.toContain('AccessTokenService/CreateAccessToken')
    // Not the creator's own: it shows in the workspace list, as the workspace's.
    await expect(page.getByTestId('agents-token-row').filter({ hasText: 'terraform' })).toHaveCount(0)
    const row = page.getByTestId('agents-workspace-token-row').filter({ hasText: 'terraform' })
    await expect(row).toContainText('The workspace')
    await expect(row.getByTestId('agents-workspace-token-creator')).toContainText('Created by Me')
})
