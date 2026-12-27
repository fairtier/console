/**
 * The pipeline wizard's rest_api form against a faked workspace API
 * (./fixtures/workspaceApi): the guided form writes a dlt RESTAPIConfig whose
 * secrets are `{"$secret": <name>}` references, the value goes only into the
 * credentials, the paginator is never chosen for the user, and a pipeline in
 * the old flat format opens in JSON with a note instead of being converted.
 */

import { test, expect } from '@playwright/test'
import { ARCHIVED_PIPELINE, OLD_REST_PIPELINE, PIPELINES, POSTGRES_PIPELINE, POSTGRES_SPLIT_PIPELINE, fakeWorkspaceApi } from './fixtures/workspaceApi'

test.use({ viewport: { width: 1360, height: 1400 } })

test('a guided rest_api pipeline saves a $secret reference and sends the value as a secret', async ({ page }) => {
    const api = await fakeWorkspaceApi(page)
    await page.goto('/pipelines/new')
    await page.getByRole('button', { name: 'Set it up manually instead' }).click()

    await page.getByPlaceholder('github-issues').fill('Orders API (účty)')
    // The name in files follows the display name, transliterated.
    await expect(page.getByTestId('pipeline-slug')).toHaveValue('orders-api-ucty')
    await page.getByPlaceholder('https://api.example.com').fill('https://api.example.com/v1/')

    await page.getByRole('combobox', { name: 'Authentication' }).click()
    await page.getByRole('option', { name: 'Bearer token', exact: true }).click()

    await page.getByPlaceholder('add a resource…').fill('orders')
    await page.getByPlaceholder('add a resource…').press('Enter')
    await page.getByPlaceholder('raw_github').fill('raw_orders')

    // No paginator was chosen, so the save is refused, naming why.
    await page.getByRole('button', { name: 'Create pipeline' }).click()
    await expect(page.getByText('Choose how the API pages its results.')).toBeVisible()
    await expect(page.getByText('Enter a value for the secret "token".')).toBeVisible()
    expect(api.calls).not.toContain('PipelineService/CreatePipeline')

    await page.getByRole('combobox', { name: 'Pagination' }).click()
    await page.getByRole('option', { name: 'No pagination (one request)' }).click()

    // The Credentials card asks for the one secret the config refers to.
    const token = page.getByLabel('token', { exact: true })
    await expect(token).toHaveAttribute('type', 'password')
    await token.fill('tok-e2e-VALUE')

    // Edit as JSON shows the config the form would save, reference and all.
    await page.getByRole('button', { name: 'Advanced JSON' }).click()
    const editor = page.locator('textarea').first()
    const shown = JSON.parse(await editor.inputValue())
    expect(shown.client.auth).toEqual({ type: 'bearer', token: { $secret: 'token' } })
    expect(JSON.stringify(shown)).not.toContain('tok-e2e-VALUE')
    await page.getByRole('button', { name: 'Guided' }).click()

    await page.getByRole('button', { name: 'Create pipeline' }).click()
    await expect.poll(() => api.calls).toContain('PipelineService/CreatePipeline')
    const body = api.bodies['PipelineService/CreatePipeline']!.at(-1) as {
        sourceConfig: string
        sourceCredentials: string
        displayName: string
        slug?: string
    }
    // A proposed name is left to the server, which also makes it free.
    // (An empty string is the proto default, so it is not on the wire.)
    expect(body.displayName).toBe('Orders API (účty)')
    expect(body.slug ?? '').toBe('')
    expect(JSON.parse(body.sourceConfig)).toEqual({
        client: {
            base_url: 'https://api.example.com/v1/',
            auth: { type: 'bearer', token: { $secret: 'token' } },
            paginator: { type: 'single_page' },
        },
        resources: [{ name: 'orders', endpoint: { path: 'orders' } }],
    })
    expect(body.sourceConfig).not.toContain('tok-e2e-VALUE')
    expect(JSON.parse(body.sourceCredentials)).toEqual({ secrets: { token: 'tok-e2e-VALUE' } })
})

test('a pipeline in the old rest_api format opens in JSON, unconverted, with a note', async ({ page }) => {
    await fakeWorkspaceApi(page)
    await page.goto(`/pipelines/new?id=${String(OLD_REST_PIPELINE.id)}`)

    await expect(page.getByRole('note')).toContainText('old REST API configuration format')
    const editor = page.locator('textarea').first()
    expect(JSON.parse(await editor.inputValue())).toEqual(JSON.parse(String(OLD_REST_PIPELINE.sourceConfig)))

    // The guided form cannot hold it, so switching is refused with a reason.
    await page.getByRole('button', { name: 'Guided' }).click()
    await expect(page.getByText("The guided form can't show this configuration")).toBeVisible()
    await expect(page.getByRole('note')).toBeVisible()
})

test('looking at a half-filled guided form as JSON does not trap it there', async ({ page }) => {
    // A new MySQL pipeline with no host or tables is not a config the guided
    // form would accept from outside; its own unchanged JSON must still go back.
    await fakeWorkspaceApi(page)
    await page.goto('/pipelines/new')
    await page.getByRole('button', { name: 'Set it up manually instead' }).click()
    await page.getByRole('combobox').first().click()
    await page.getByRole('option', { name: 'MySQL', exact: true }).click()
    await page.getByRole('button', { name: 'Advanced JSON' }).click()
    await page.getByRole('button', { name: 'Guided' }).click()
    await expect(page.getByRole('button', { name: 'Advanced JSON' })).toBeVisible()
    await expect(page.getByText("The guided form can't show this configuration")).toHaveCount(0)
})

test('a guided PostgreSQL pipeline saves its connection in the config and only the password as the credential', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { testable: ['duckdb', 'sql_database', 'rest_api'] })
    await page.goto('/pipelines/new')
    await page.getByRole('button', { name: 'Set it up manually instead' }).click()
    await page.getByPlaceholder('github-issues').fill('Shop orders')
    await page.getByRole('combobox').first().click()
    await page.getByRole('option', { name: 'PostgreSQL', exact: true }).click()

    await page.getByPlaceholder('add a table…').fill('orders')
    await page.getByPlaceholder('add a table…').press('Enter')
    await page.getByPlaceholder('add a table…').fill('customers')
    await page.getByRole('button', { name: '+ Add' }).click()
    await page.getByPlaceholder('raw_github').fill('raw_shop')

    // Nothing of the connection yet: the save names what is missing.
    await page.getByRole('button', { name: 'Create pipeline' }).click()
    await expect(page.getByText('Host is required.')).toBeVisible()
    await expect(page.getByText('Password is required.')).toBeVisible()
    expect(api.calls).not.toContain('PipelineService/CreatePipeline')

    await expect(page.getByLabel('Port')).toHaveValue('5432')
    await page.getByLabel('Host').fill('db.example.com')
    await page.getByLabel('Database', { exact: true }).fill('shop')
    await page.getByLabel('User', { exact: true }).fill('readonly')
    const password = page.getByLabel('Password')
    await expect(password).toHaveAttribute('type', 'password')
    await password.fill('pg-e2e@VALUE')
    await page.getByRole('combobox', { name: 'SSL mode' }).click()
    await page.getByRole('option', { name: 'require', exact: true }).click()

    const config = {
        host: 'db.example.com',
        port: 5432,
        database: 'shop',
        username: 'readonly',
        sslmode: 'require',
        backend: 'pyarrow',
        tables: ['orders', 'customers'],
    }

    // "Test connection" probes with exactly what the save would send.
    await page.getByRole('button', { name: 'Test connection' }).click()
    await expect(page.getByText('It works')).toBeVisible()
    await expect(page.getByText('orders: found')).toBeVisible()
    const probe = api.bodies['PipelineService/TestSourceConnection']!.at(-1) as { sourceType: string; sourceConfig: string; sourceCredentials: string }
    expect(probe.sourceType).toBe('sql_database')
    expect(JSON.parse(probe.sourceConfig)).toEqual(config)
    expect(JSON.parse(probe.sourceCredentials)).toEqual({ password: 'pg-e2e@VALUE' })

    await page.getByRole('button', { name: 'Create pipeline' }).click()
    await expect.poll(() => api.calls).toContain('PipelineService/CreatePipeline')
    const body = api.bodies['PipelineService/CreatePipeline']!.at(-1) as { sourceType: string; sourceConfig: string; sourceCredentials: string }
    expect(body.sourceType).toBe('sql_database')
    expect(JSON.parse(body.sourceConfig)).toEqual(config)
    expect(body.sourceConfig).not.toContain('pg-e2e')
    expect(JSON.parse(body.sourceCredentials)).toEqual({ password: 'pg-e2e@VALUE' })
})

test('a split PostgreSQL pipeline opens filled in and asks for the password only when the connection changes', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { testable: ['sql_database'] })
    await page.goto(`/pipelines/new?id=${String(POSTGRES_SPLIT_PIPELINE.id)}`)

    await expect(page.getByLabel('Host')).toHaveValue('db.example.com')
    await expect(page.getByLabel('Database', { exact: true })).toHaveValue('shop')
    await expect(page.getByLabel('User', { exact: true })).toHaveValue('readonly')
    // No port was saved: blank (5432), not written in on save.
    await expect(page.getByLabel('Port')).toHaveValue('')
    await expect(page.getByRole('combobox', { name: 'SSL mode' })).toContainText('require')
    await expect(page.getByLabel('Password')).toHaveValue('')
    await expect(page.getByLabel('Password')).toHaveAttribute('placeholder', 'unchanged')

    // Test connection on an untouched edit: the stored password, by pipeline.
    await page.getByRole('button', { name: 'Test connection' }).click()
    await expect(page.getByText('It works')).toBeVisible()
    const probe = api.bodies['PipelineService/TestSourceConnection']!.at(-1) as { sourceConfig: string; sourceCredentials?: string; pipelineId: string }
    expect(probe.pipelineId).toBe(POSTGRES_SPLIT_PIPELINE.id)
    expect(probe.sourceCredentials ?? '').toBe('')
    expect(JSON.parse(probe.sourceConfig)).toEqual(JSON.parse(String(POSTGRES_SPLIT_PIPELINE.sourceConfig)))

    // A bound field moves: the password is asked for again.
    await page.getByLabel('Host').fill('db2.example.com')
    await expect(page.getByTestId('pg-password-again')).toBeVisible()
    await expect(page.getByLabel('Password')).toHaveAttribute('placeholder', '')
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(page.getByText('Password is required.')).toBeVisible()
    expect(api.calls).not.toContain('PipelineService/UpdatePipeline')

    // Back as it was: nothing to ask for, and the save keeps the password.
    await page.getByLabel('Host').fill('db.example.com')
    await expect(page.getByTestId('pg-password-again')).toHaveCount(0)
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect.poll(() => api.calls).toContain('PipelineService/UpdatePipeline')
    const body = api.bodies['PipelineService/UpdatePipeline']!.at(-1) as { sourceConfig: string; sourceCredentials?: string }
    expect(JSON.parse(body.sourceConfig)).toEqual(JSON.parse(String(POSTGRES_SPLIT_PIPELINE.sourceConfig)))
    expect(body.sourceCredentials ?? '').toBe('')
})

test('an edit keeps the pipeline paused or on as it was, against the version it was read at', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { testable: ['sql_database'] })

    // Paused (and scheduled): the save says so, rather than switching it on.
    await page.goto(`/pipelines/new?id=${String(POSTGRES_SPLIT_PIPELINE.id)}`)
    await expect(page.getByLabel('Host')).toHaveValue('db.example.com')
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect.poll(() => api.bodies['PipelineService/UpdatePipeline']?.length ?? 0).toBe(1)
    const paused = api.bodies['PipelineService/UpdatePipeline']![0]! as { enabled?: boolean; expectedVersion?: string }
    // A plain bool: false is the default, absent on the wire.
    expect(paused.enabled ?? false).toBe(false)
    expect(paused.expectedVersion).toBe(POSTGRES_SPLIT_PIPELINE.version)

    // On: stays on.
    await page.goto(`/pipelines/new?id=${String(POSTGRES_PIPELINE.id)}`)
    await expect(page.getByTestId('pg-stored-url')).toBeVisible()
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect.poll(() => api.bodies['PipelineService/UpdatePipeline']?.length ?? 0).toBe(2)
    const on = api.bodies['PipelineService/UpdatePipeline']![1]! as { enabled?: boolean; expectedVersion?: string }
    expect(on.enabled).toBe(true)
    expect(on.expectedVersion).toBe(POSTGRES_PIPELINE.version)
})

test('a PostgreSQL pipeline with a stored connection string keeps it, and converts to fields only when asked', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { testable: ['sql_database'] })
    await page.goto(`/pipelines/new?id=${String(POSTGRES_PIPELINE.id)}`)

    // Tables and backend come back; the string is write-only and says so.
    await expect(page.getByText('customers', { exact: true })).toBeVisible()
    await expect(page.getByRole('combobox', { name: 'Read rows with' })).toContainText('PyArrow')
    await expect(page.getByTestId('pg-stored-url')).toBeVisible()
    await expect(page.getByLabel('Host')).toHaveCount(0)

    // Test connection with the stored string: no connection in the config,
    // no credentials sent, the pipeline named.
    await page.getByRole('button', { name: 'Test connection' }).click()
    await expect(page.getByText('It works')).toBeVisible()
    const probe = api.bodies['PipelineService/TestSourceConnection']!.at(-1) as { sourceConfig: string; sourceCredentials?: string; pipelineId: string }
    expect(probe.pipelineId).toBe(POSTGRES_PIPELINE.id)
    expect(JSON.parse(probe.sourceConfig)).toEqual({ backend: 'pyarrow', tables: ['orders', 'customers'] })
    expect(probe.sourceCredentials ?? '').toBe('')

    await page.getByRole('button', { name: 'Delete customers' }).click()
    await page.getByPlaceholder('add a table…').fill('payments')
    await page.getByPlaceholder('add a table…').press('Enter')

    // Converting, then changing one's mind: back to the stored string.
    await page.getByRole('button', { name: 'Convert to fields' }).click()
    await page.getByLabel('Host').fill('db.example.com')
    await page.getByRole('button', { name: 'Keep the connection string' }).click()
    await expect(page.getByTestId('pg-stored-url')).toBeVisible()

    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect.poll(() => api.calls).toContain('PipelineService/UpdatePipeline')
    const kept = api.bodies['PipelineService/UpdatePipeline']!.at(-1) as { sourceConfig: string; sourceCredentials?: string }
    expect(JSON.parse(kept.sourceConfig)).toEqual({ backend: 'pyarrow', tables: ['orders', 'payments'] })
    // Empty = keep (the proto default, so absent on the wire).
    expect(kept.sourceCredentials ?? '').toBe('')

    // Converting for real needs everything, password included. (The save
    // went back to the list; the fake keeps the definition as it was, at a
    // new version the form reads again.)
    await page.goto(`/pipelines/new?id=${String(POSTGRES_PIPELINE.id)}`)
    await expect(page.getByTestId('pg-stored-url')).toBeVisible()
    await page.getByRole('button', { name: 'Convert to fields' }).click()
    await expect(page.getByLabel('Password')).toHaveAttribute('placeholder', '')
    await page.getByLabel('Host').fill('db.example.com')
    await page.getByLabel('User', { exact: true }).fill('readonly')
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(page.getByText('Password is required.')).toBeVisible()
    await page.getByLabel('Password').fill('pg-e2e@VALUE')
    const before = api.bodies['PipelineService/UpdatePipeline']!.length
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect.poll(() => api.bodies['PipelineService/UpdatePipeline']!.length).toBe(before + 1)
    const converted = api.bodies['PipelineService/UpdatePipeline']!.at(-1) as { sourceConfig: string; sourceCredentials: string }
    expect(JSON.parse(converted.sourceConfig)).toEqual({
        host: 'db.example.com',
        port: 5432,
        username: 'readonly',
        backend: 'pyarrow',
        tables: ['orders', 'customers'],
    })
    expect(JSON.parse(converted.sourceCredentials)).toEqual({ password: 'pg-e2e@VALUE' })
})

test('a run that succeeded with warnings says so, translated by code', async ({ page }) => {
    await fakeWorkspaceApi(page)
    await page.goto(`/pipelines?pipeline=${String(PIPELINES[0]!.id)}`)

    const runs = page.getByTestId('pipeline-runs')
    await expect(runs.getByTestId('run-warning-count')).toHaveCount(1)
    await expect(runs.getByTestId('run-warning-count')).toHaveText('2 warnings')
    const items = runs.getByTestId('run-warnings').locator('li')
    await expect(items).toHaveCount(2)
    // A known code: this build's own text, its params filled in.
    await expect(items.nth(0)).toHaveText(
        'Only the first page of orders was loaded: no paginator was set and none could be detected. Set one in the pipeline configuration.',
    )
    // An unknown code (a newer worker): the box's own message.
    await expect(items.nth(1)).toHaveText('Something a newer worker noticed.')
})

test("the list's Last run flags a run that succeeded with warnings", async ({ page }) => {
    await fakeWorkspaceApi(page)
    await page.goto('/pipelines')

    // Only orders' last run had warnings; the badge counts them and its
    // tooltip says what each one was, translated by code.
    const badges = page.getByTestId('last-run-warning-badge')
    await expect(badges).toHaveCount(1)
    await expect(badges).toHaveText('2 warnings')
    await expect(badges).toHaveAttribute(
        'title',
        'Only the first page of orders was loaded: no paginator was set and none could be detected. Set one in the pipeline configuration.\nSomething a newer worker noticed.',
    )
})

test('deleted pipelines are listed apart, keep their runs, and only purge from there', async ({ page }) => {
    // An administrator, on a workspace without MCP: WhoAmI says so.
    const api = await fakeWorkspaceApi(page, { admin: true })
    await page.goto('/pipelines')
    await expect(page.getByText('orders', { exact: true })).toBeVisible()
    await expect(page.getByText('Old orders')).toHaveCount(0)

    await page.getByRole('button', { name: 'Deleted', exact: true }).click()
    await expect(page.getByText('Old orders')).toBeVisible()
    await expect(page.getByText('orders', { exact: true })).toHaveCount(0)
    await expect(page.getByTestId('pipeline-archived-at')).toContainText('Deleted')
    expect(api.bodies['PipelineService/ListPipelines']!.at(-1)).toMatchObject({ archived: true })
    await expect(page.getByRole('button', { name: 'New pipeline' })).toHaveCount(0)

    // Its run history is still there.
    await page.getByText('Old orders').click()
    await expect(page.getByTestId('pipeline-runs')).toContainText('4242')

    // Its menu offers no run or edit, only the permanent delete.
    await page.getByTestId('pipeline-menu').click()
    await expect(page.getByTestId('pipeline-purge')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Run now' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Edit' })).toHaveCount(0)
    await page.getByTestId('pipeline-purge').click()
    await page.getByRole('button', { name: 'Delete permanently' }).last().click()
    await expect.poll(() => api.calls).toContain('PipelineService/PurgePipeline')
    expect(api.bodies['PipelineService/PurgePipeline']!.at(-1)).toMatchObject({ id: ARCHIVED_PIPELINE.id })
    await expect(page.getByText('Pipeline deleted permanently')).toBeVisible()
    await expect(page.getByTestId('pipelines-archived-empty')).toBeVisible()

    // Back to the live ones.
    await page.getByRole('button', { name: 'Active', exact: true }).click()
    await expect(page.getByText('orders', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'New pipeline' })).toBeVisible()
})

test('a member who is not an administrator is not offered the permanent delete', async ({ page }) => {
    // No MCP: WhoAmI answers whatever the workspace serves.
    const api = await fakeWorkspaceApi(page)
    await page.goto('/pipelines')
    await page.getByRole('button', { name: 'Deleted', exact: true }).click()
    await expect(page.getByText('Old orders')).toBeVisible()
    await expect.poll(() => api.calls).toContain('MemberService/WhoAmI')

    await page.getByTestId('pipeline-menu').click()
    await expect(page.getByTestId('pipeline-purge-admin-only')).toContainText('Only a workspace administrator')
    await expect(page.getByTestId('pipeline-purge')).toHaveCount(0)
    expect(api.calls).not.toContain('PipelineService/PurgePipeline')
    expect(api.calls.filter((c) => c.startsWith('AccessTokenService/'))).toEqual([])

    // A definite answer is kept: the next view does not ask again.
    await page.keyboard.press('Escape')
    await page.getByRole('link', { name: 'Machine' }).click()
    await page.getByRole('link', { name: 'Pipelines' }).click()
    await expect(page.getByText('orders', { exact: true })).toBeVisible()
    expect(api.calls.filter((c) => c === 'MemberService/WhoAmI')).toHaveLength(1)
})

test('an administrator is offered the permanent delete', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { admin: true })
    await page.goto('/pipelines')
    await page.getByRole('button', { name: 'Deleted', exact: true }).click()
    await expect(page.getByText('Old orders')).toBeVisible()
    await expect.poll(() => api.calls).toContain('MemberService/WhoAmI')

    await page.getByTestId('pipeline-menu').click()
    await expect(page.getByTestId('pipeline-purge-admin-only')).toHaveCount(0)
    await page.getByTestId('pipeline-purge').click()
    await page.getByRole('button', { name: 'Delete permanently' }).last().click()
    await expect(page.getByText('Pipeline deleted permanently')).toBeVisible()
})

test('while the member directory cannot be asked, the permanent delete stays on offer', async ({ page }) => {
    // ROLE_UNKNOWN is not "member": nobody is locked out, and workspace-api
    // decides on the call itself (here: a member, while it cannot tell).
    const api = await fakeWorkspaceApi(page, { members: 'unavailable' })
    await page.goto('/pipelines')
    await page.getByRole('button', { name: 'Deleted', exact: true }).click()
    await expect(page.getByText('Old orders')).toBeVisible()
    await expect.poll(() => api.calls).toContain('MemberService/WhoAmI')

    await page.getByTestId('pipeline-menu').click()
    await expect(page.getByTestId('pipeline-purge-admin-only')).toHaveCount(0)
    await page.getByTestId('pipeline-purge').click()
    await page.getByRole('button', { name: 'Delete permanently' }).last().click()
    await expect.poll(() => api.calls).toContain('PipelineService/PurgePipeline')
    // The server's own refusal is what the person sees.
    await expect(page.getByText("the workspace's member list is unavailable")).toBeVisible()
    await expect(page.getByText('Pipeline deleted permanently')).toHaveCount(0)

    // Not settled: the next view asks again.
    await page.getByRole('link', { name: 'Machine' }).click()
    await page.getByRole('link', { name: 'Pipelines' }).click()
    await expect.poll(() => api.calls.filter((c) => c === 'MemberService/WhoAmI').length).toBe(2)
})

test('an API older than WhoAmI falls back to can_administer', async ({ page }) => {
    // MCP on, so ListAccessTokens answers can_administer: false.
    const api = await fakeWorkspaceApi(page, { mcp: true, members: 'legacy' })
    await page.goto('/pipelines')
    await page.getByRole('button', { name: 'Deleted', exact: true }).click()
    await expect(page.getByText('Old orders')).toBeVisible()
    await expect.poll(() => api.calls).toContain('AccessTokenService/ListAccessTokens')
    expect(api.calls).toContain('MemberService/WhoAmI')

    await page.getByTestId('pipeline-menu').click()
    await expect(page.getByTestId('pipeline-purge-admin-only')).toContainText('Only a workspace administrator')
    await expect(page.getByTestId('pipeline-purge')).toHaveCount(0)
})

test('a link to a deleted pipeline opens it in the Deleted list', async ({ page }) => {
    await fakeWorkspaceApi(page)
    await page.goto(`/pipelines?pipeline=${String(ARCHIVED_PIPELINE.id)}`)
    await expect(page.getByText('Old orders')).toBeVisible()
    await expect(page.getByTestId('pipeline-runs')).toContainText('4242')
    await expect(page.getByRole('button', { name: 'Deleted', exact: true })).toBeVisible()
    await expect(page.getByText('orders', { exact: true })).toHaveCount(0)
})

test('an API older than WhoAmI still offers an administrator the permanent delete', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { mcp: true, admin: true, members: 'legacy' })
    await page.goto('/pipelines')
    await page.getByRole('button', { name: 'Deleted', exact: true }).click()
    await expect(page.getByText('Old orders')).toBeVisible()
    await expect.poll(() => api.calls).toContain('AccessTokenService/ListAccessTokens')

    await page.getByTestId('pipeline-menu').click()
    await expect(page.getByTestId('pipeline-purge-admin-only')).toHaveCount(0)
    await expect(page.getByTestId('pipeline-purge')).toBeVisible()
})

// The guided form and Advanced JSON are one credential: the toggle carries the
// password to the credentials editor and back, a credential the form has no
// field for keeps the editor, and nothing left in the editor is sent from the
// guided form.
for (const form of [
    { label: 'MySQL', shape: (p: string) => ({ attach_params: { password: p } }) },
    { label: 'SQL Server', shape: (p: string) => ({ attach_params: { password: p } }) },
]) {
    test(`${form.label}: the password moves between the guided form and Advanced JSON, and nothing stale is sent`, async ({ page }) => {
        const api = await fakeWorkspaceApi(page)
        await page.goto('/pipelines/new')
        await page.getByRole('button', { name: 'Set it up manually instead' }).click()
        await page.getByPlaceholder('github-issues').fill('Shop orders')
        await page.getByRole('combobox').first().click()
        await page.getByRole('option', { name: form.label, exact: true }).click()
        await page.getByPlaceholder('db.internal').fill('db.example.com')
        await page.getByPlaceholder('shop', { exact: true }).fill('shop')
        await page.getByPlaceholder('add a table…').fill('orders')
        await page.getByPlaceholder('add a table…').press('Enter')
        await page.getByPlaceholder('raw_github').fill('raw_shop')

        const password = page.getByLabel('Password', { exact: true })
        const editor = page.getByLabel('Source Credentials (JSON)')
        await password.fill('guided-pw')

        // To JSON: the editor holds what the form would send.
        await page.getByRole('button', { name: 'Advanced JSON' }).click()
        expect(JSON.parse(await editor.inputValue())).toEqual(form.shape('guided-pw'))

        // Back: what the editor says is the form's password.
        await editor.fill(JSON.stringify(form.shape('json-pw')))
        await page.getByRole('button', { name: 'Guided' }).click()
        await expect(password).toHaveValue('json-pw')

        // A credential the form has no field for keeps the editor.
        await page.getByRole('button', { name: 'Advanced JSON' }).click()
        expect(JSON.parse(await editor.inputValue())).toEqual(form.shape('json-pw'))
        await editor.fill(JSON.stringify({ attach_params: { password: 'json-pw', user: 'other' } }))
        await page.getByRole('button', { name: 'Guided' }).click()
        await expect(page.getByText('The guided form has a field for the password only')).toBeVisible()
        await expect(page.getByRole('button', { name: 'Guided' })).toBeVisible()
        await editor.fill(JSON.stringify(form.shape('json-pw')))
        await page.getByRole('button', { name: 'Guided' }).click()
        await expect(password).toHaveValue('json-pw')

        // Cleared in the form: nothing of the editor's text is sent.
        await password.fill('')
        await page.getByRole('button', { name: 'Create pipeline' }).click()
        await expect.poll(() => api.calls).toContain('PipelineService/CreatePipeline')
        const body = api.bodies['PipelineService/CreatePipeline']!.at(-1) as { sourceType: string; sourceCredentials: string }
        expect(body.sourceType).toBe('duckdb')
        expect(JSON.parse(body.sourceCredentials)).toEqual({})
        expect(body.sourceCredentials).not.toContain('json-pw')
    })
}

test('PostgreSQL: the password moves between the guided form and Advanced JSON', async ({ page }) => {
    const api = await fakeWorkspaceApi(page)
    await page.goto('/pipelines/new')
    await page.getByRole('button', { name: 'Set it up manually instead' }).click()
    await page.getByPlaceholder('github-issues').fill('Shop orders')
    await page.getByRole('combobox').first().click()
    await page.getByRole('option', { name: 'PostgreSQL', exact: true }).click()
    await page.getByPlaceholder('add a table…').fill('orders')
    await page.getByPlaceholder('add a table…').press('Enter')
    await page.getByPlaceholder('raw_github').fill('raw_shop')
    await page.getByLabel('Host').fill('db.example.com')
    await page.getByLabel('User', { exact: true }).fill('readonly')
    await page.getByLabel('Password').fill('guided-pw')

    const editor = page.getByLabel('Source Credentials (JSON)')
    await page.getByRole('button', { name: 'Advanced JSON' }).click()
    expect(JSON.parse(await editor.inputValue())).toEqual({ password: 'guided-pw' })
    await expect(editor).toHaveAttribute('placeholder', '{"password": "…"}')

    await editor.fill('{"password": "json-pw"}')
    await page.getByRole('button', { name: 'Guided' }).click()
    await expect(page.getByLabel('Password')).toHaveValue('json-pw')

    await page.getByRole('button', { name: 'Create pipeline' }).click()
    await expect.poll(() => api.calls).toContain('PipelineService/CreatePipeline')
    const body = api.bodies['PipelineService/CreatePipeline']!.at(-1) as { sourceConfig: string; sourceCredentials: string }
    expect(JSON.parse(body.sourceConfig)).toEqual({
        host: 'db.example.com',
        port: 5432,
        username: 'readonly',
        backend: 'pyarrow',
        tables: ['orders'],
    })
    expect(JSON.parse(body.sourceCredentials)).toEqual({ password: 'json-pw' })
})

test('PostgreSQL: a password left in Advanced JSON and cleared in the form keeps the stored one', async ({ page }) => {
    const api = await fakeWorkspaceApi(page)
    await page.goto(`/pipelines/new?id=${String(POSTGRES_SPLIT_PIPELINE.id)}`)
    await expect(page.getByLabel('Host')).toHaveValue('db.example.com')

    const editor = page.getByLabel('Source Credentials (JSON)')
    await page.getByRole('button', { name: 'Advanced JSON' }).click()
    await expect(editor).toHaveValue('')
    await editor.fill('{"password": "json-pw"}')
    await page.getByRole('button', { name: 'Guided' }).click()
    await expect(page.getByLabel('Password')).toHaveValue('json-pw')
    await page.getByLabel('Password').fill('')

    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect.poll(() => api.calls).toContain('PipelineService/UpdatePipeline')
    const body = api.bodies['PipelineService/UpdatePipeline']!.at(-1) as { sourceConfig: string; sourceCredentials?: string }
    expect(JSON.parse(body.sourceConfig)).toEqual(JSON.parse(String(POSTGRES_SPLIT_PIPELINE.sourceConfig)))
    // Empty = keep (the proto default, so absent on the wire).
    expect(body.sourceCredentials ?? '').toBe('')
})

test('PostgreSQL with a stored connection string: Advanced JSON asks for that shape, and keeps it', async ({ page }) => {
    const api = await fakeWorkspaceApi(page)
    await page.goto(`/pipelines/new?id=${String(POSTGRES_PIPELINE.id)}`)
    await expect(page.getByTestId('pg-stored-url')).toBeVisible()

    const editor = page.getByLabel('Source Credentials (JSON)')
    await page.getByRole('button', { name: 'Advanced JSON' }).click()
    await expect(editor).toHaveValue('')
    await expect(editor).toHaveAttribute('placeholder', /"connection_string"/)

    // A new connection string has no field in the guided form: it stays here.
    const url = 'postgresql://readonly:pg-e2e@db2.example.com:5432/shop'
    await editor.fill(JSON.stringify({ connection_string: url }))
    await page.getByRole('button', { name: 'Guided' }).click()
    await expect(page.getByText('The guided form has a field for the password only')).toBeVisible()

    // Nor does a password: the kept string shows no field for it, so it
    // would be sent unseen.
    await editor.fill('{"password": "pg-e2e"}')
    await page.getByRole('button', { name: 'Guided' }).click()
    await expect(page.getByText('This pipeline keeps its stored connection string')).toBeVisible()
    // Cleared: back to the kept string, and nothing is sent.
    await editor.fill('')
    await page.getByRole('button', { name: 'Guided' }).click()
    await expect(page.getByTestId('pg-stored-url')).toBeVisible()
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect.poll(() => api.calls).toContain('PipelineService/UpdatePipeline')
    const keptBody = api.bodies['PipelineService/UpdatePipeline']!.at(-1) as { sourceCredentials?: string }
    expect(keptBody.sourceCredentials ?? '').toBe('')

    await page.goto(`/pipelines/new?id=${String(POSTGRES_PIPELINE.id)}`)
    await expect(page.getByTestId('pg-stored-url')).toBeVisible()
    await page.getByRole('button', { name: 'Advanced JSON' }).click()
    await editor.fill(JSON.stringify({ connection_string: url }))
    const before = api.bodies['PipelineService/UpdatePipeline']!.length
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect.poll(() => api.bodies['PipelineService/UpdatePipeline']!.length).toBe(before + 1)
    const body = api.bodies['PipelineService/UpdatePipeline']!.at(-1) as { sourceConfig: string; sourceCredentials: string }
    expect(JSON.parse(body.sourceConfig)).toEqual({ backend: 'pyarrow', tables: ['orders', 'customers'] })
    expect(JSON.parse(body.sourceCredentials)).toEqual({ connection_string: url })
})

test('a password typed for one database type does not follow a switch to another', async ({ page }) => {
    await fakeWorkspaceApi(page)
    await page.goto('/pipelines/new')
    await page.getByRole('button', { name: 'Set it up manually instead' }).click()
    await page.getByRole('combobox').first().click()
    await page.getByRole('option', { name: 'MySQL', exact: true }).click()
    await page.getByLabel('Password', { exact: true }).fill('mysql-pw')
    await page.getByRole('combobox').first().click()
    await page.getByRole('option', { name: 'PostgreSQL', exact: true }).click()
    await expect(page.getByLabel('Password')).toHaveValue('')
    await page.getByRole('button', { name: 'Advanced JSON' }).click()
    await expect(page.getByLabel('Source Credentials (JSON)')).toHaveValue('')
})

test('the list pauses and resumes a pipeline with the flag alone, against the version listed', async ({ page }) => {
    const api = await fakeWorkspaceApi(page)
    await page.goto('/pipelines')
    const [orders, , webEvents] = PIPELINES as [(typeof PIPELINES)[number], unknown, (typeof PIPELINES)[number]]

    // A paused pipeline says so, and its schedule reads as not running.
    await expect(page.getByTestId('pipeline-state').nth(2)).toHaveText('Paused')
    await expect(page.getByTestId('pipeline-schedule').nth(2)).toHaveAttribute('data-paused', 'true')
    await expect(page.getByTestId('pipeline-schedule').nth(2)).toHaveAttribute('title', /^Paused: does not run on this schedule until enabled\./)
    await expect(page.getByTestId('pipeline-state').nth(0)).toHaveText('On')
    await expect(page.getByTestId('pipeline-schedule').nth(0)).not.toHaveAttribute('data-paused')

    await page.getByTestId('pipeline-menu').nth(0).click()
    await page.getByRole('button', { name: 'Disable', exact: true }).click()
    await expect(page.getByText('Pipeline paused')).toBeVisible()
    await expect(page.getByTestId('pipeline-state').nth(0)).toHaveText('Paused')
    await expect(page.getByTestId('pipeline-schedule').nth(0)).toHaveAttribute('data-paused', 'true')
    // enabled false is the proto default, absent on the wire.
    expect(api.bodies['PipelineService/SetPipelineEnabled']![0]!).toEqual({ id: orders.id, expectedVersion: orders.version })

    // Again, against the version the pause left it at.
    await page.getByTestId('pipeline-menu').nth(0).click()
    await page.getByRole('button', { name: 'Enable', exact: true }).click()
    await expect(page.getByTestId('pipeline-state').nth(0)).toHaveText('On')
    expect(api.bodies['PipelineService/SetPipelineEnabled']![1]!).toEqual({ id: orders.id, enabled: true, expectedVersion: String(Number(orders.version) + 1) })

    await page.getByTestId('pipeline-menu').nth(2).click()
    await page.getByRole('button', { name: 'Enable', exact: true }).click()
    await expect(page.getByTestId('pipeline-state').nth(2)).toHaveText('On')
    expect(api.bodies['PipelineService/SetPipelineEnabled']![2]!).toEqual({ id: webEvents.id, enabled: true, expectedVersion: webEvents.version })
    // No definition resent.
    expect(api.calls).not.toContain('PipelineService/UpdatePipeline')
})

test('a pipeline changed since it was listed is not switched: the list reloads and the next try goes through', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { enabledChangedMeanwhile: true })
    await page.goto('/pipelines')
    const orders = PIPELINES[0]!

    await page.getByTestId('pipeline-menu').nth(0).click()
    await page.getByRole('button', { name: 'Disable', exact: true }).click()
    await expect(page.getByText('This was changed since it was loaded, so nothing was saved.')).toBeVisible()
    await expect(page.getByTestId('pipeline-state').nth(0)).toHaveText('On')
    await expect.poll(() => api.calls.filter((c) => c === 'PipelineService/ListPipelines').length).toBe(2)

    await page.getByTestId('pipeline-menu').nth(0).click()
    await page.getByRole('button', { name: 'Disable', exact: true }).click()
    await expect(page.getByTestId('pipeline-state').nth(0)).toHaveText('Paused')
    const sent = api.bodies['PipelineService/SetPipelineEnabled']!
    expect(sent.map((b) => b.expectedVersion)).toEqual([orders.version, String(Number(orders.version) + 1)])
})

test('an API before SetPipelineEnabled gets the full update, with the stored definition and the listed version', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { noSetEnabled: true })
    await page.goto('/pipelines')
    const customers = PIPELINES[1]!

    await page.getByTestId('pipeline-menu').nth(1).click()
    await page.getByRole('button', { name: 'Disable', exact: true }).click()
    await expect(page.getByTestId('pipeline-state').nth(1)).toHaveText('Paused')
    const update = api.bodies['PipelineService/UpdatePipeline']![0]! as Record<string, unknown>
    expect(update.id).toBe(customers.id)
    expect(update.expectedVersion).toBe(customers.version)
    expect(update.enabled ?? false).toBe(false)
    expect(update.sourceType).toBe(customers.sourceType)
    expect(update.sourceConfig).toBe(customers.sourceConfig)
    expect(update.datasetName).toBe(customers.datasetName)
    expect(update.schedule ?? '').toBe(customers.schedule)
    // How it writes is kept: merge, upsert.
    expect(update.writeDisposition).toBe(customers.writeDisposition)
    expect(update.mergeStrategy).toBe(customers.mergeStrategy)
    expect(update.name).toBe(customers.name)
    expect(update.displayName).toBe(customers.name)
    // Empty = keep the stored credentials.
    expect(update.sourceCredentials ?? '').toBe('')
})
