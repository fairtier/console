/**
 * The Transformations form's Schemas setting against a faked workspace API
 * (./fixtures/workspaceApi): the default for a new hosted transformation, the
 * model file that matches it, and what an edit and a pause send.
 */

import { test, expect } from '@playwright/test'
import { TRANSFORMATIONS, fakeWorkspaceApi } from './fixtures/workspaceApi'

test('a new hosted transformation writes its model to marts and lists marts', async ({ page }) => {
    const api = await fakeWorkspaceApi(page)
    await page.goto('/transformations')

    await page.getByRole('button', { name: 'New transformation' }).click()
    const schemas = page.getByTestId('transformation-schemas')
    await expect(schemas).toHaveValue('marts')
    await expect(page.getByText('Every model needs a schema of its own')).toBeVisible()

    await page.getByLabel('Name', { exact: true }).fill('Daily revenue')
    // The name in files is proposed from the name, and left to the server.
    await expect(page.getByTestId('transformation-slug')).toHaveValue('daily-revenue')
    await page.locator('.cm-content').fill('select 1 as id')
    await schemas.fill('marts, finance')
    await page.getByRole('button', { name: 'Create transformation' }).click()

    await expect.poll(() => api.bodies['TransformationService/CreateTransformation']?.length ?? 0).toBe(1)
    const put = api.bodies['BoxRepoService/PutFile']![0]!
    expect(put.path).toBe('models/marts/daily_revenue.sql')
    // The Rill save check is the dashboards editor's alone.
    expect(api.calls).not.toContain('DashboardService/GetChangeStatus')
    const created = api.bodies['TransformationService/CreateTransformation']![0]!
    expect(created.schemas).toEqual(['marts', 'finance'])
    expect(created).toMatchObject({ name: 'Daily revenue', displayName: 'Daily revenue' })
    expect(created.slug ?? '').toBe('')
})

test('an edit sends the list, an empty field clears it, a pause sends the flag alone', async ({ page }) => {
    const api = await fakeWorkspaceApi(page)
    await page.goto('/transformations')

    const marts = TRANSFORMATIONS[1]!
    await page.getByTestId('transformation-menu').nth(1).click()
    await page.getByRole('button', { name: 'Edit', exact: true }).click()
    const schemas = page.getByTestId('transformation-schemas')
    await expect(schemas).toHaveValue('staging, marts')

    await schemas.fill('')
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect.poll(() => api.bodies['TransformationService/UpdateTransformation']?.length ?? 0).toBe(1)
    const update = api.bodies['TransformationService/UpdateTransformation']![0]!
    expect(update.id).toBe(marts.id)
    // Sent and empty: the server clears the list.
    expect(update.schemas).toEqual({})

    await page.getByTestId('transformation-menu').nth(1).click()
    await page.getByRole('button', { name: 'Disable', exact: true }).click()
    // SetTransformationEnabled: no definition is resent, so neither is a name
    // stored before the workspace refused spaces around one.
    await expect.poll(() => api.bodies['TransformationService/SetTransformationEnabled']?.length ?? 0).toBe(1)
    // Against the version the edit left it at: the list was read again.
    expect(api.bodies['TransformationService/SetTransformationEnabled']![0]!).toEqual({ id: marts.id, expectedVersion: String(Number(marts.version) + 1) })
    expect(api.bodies['TransformationService/UpdateTransformation']).toHaveLength(1)
})

test('a transformation changed since it was listed is not switched: the list reloads and the next try goes through', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { enabledChangedMeanwhile: true })
    await page.goto('/transformations')
    const stgOrders = TRANSFORMATIONS[0]!

    await page.getByTestId('transformation-menu').nth(0).click()
    await page.getByRole('button', { name: 'Disable', exact: true }).click()
    await expect(page.getByText('This was changed since it was loaded, so nothing was saved.')).toBeVisible()
    await expect.poll(() => api.calls.filter((c) => c === 'TransformationService/ListTransformations').length).toBe(2)

    await page.getByTestId('transformation-menu').nth(0).click()
    await page.getByRole('button', { name: 'Disable', exact: true }).click()
    await expect.poll(() => api.bodies['TransformationService/SetTransformationEnabled']?.length ?? 0).toBe(2)
    await page.getByTestId('transformation-menu').nth(0).click()
    await expect(page.getByRole('button', { name: 'Enable', exact: true })).toBeVisible()
    const sent = api.bodies['TransformationService/SetTransformationEnabled']!
    expect(sent.map((b) => b.expectedVersion)).toEqual([stgOrders.version, String(Number(stgOrders.version) + 1)])
})

test('an API before SetTransformationEnabled gets the full update, against the listed version', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { noSetEnabled: true })
    await page.goto('/transformations')
    const stgOrders = TRANSFORMATIONS[0]!

    await page.getByTestId('transformation-menu').nth(0).click()
    await page.getByRole('button', { name: 'Disable', exact: true }).click()
    await expect.poll(() => api.bodies['TransformationService/UpdateTransformation']?.length ?? 0).toBe(1)
    const update = api.bodies['TransformationService/UpdateTransformation']![0]!
    expect(update.id).toBe(stgOrders.id)
    expect(update.expectedVersion).toBe(stgOrders.version)
    expect(update.enabled ?? false).toBe(false)
    await page.getByTestId('transformation-menu').nth(0).click()
    await expect(page.getByRole('button', { name: 'Enable', exact: true })).toBeVisible()
})

test('the dbt files editor still toasts a save, keeps the editor, and asks Rill nothing', async ({ page }) => {
    const api = await fakeWorkspaceApi(page)
    await page.goto('/transformations')

    await page.getByRole('button', { name: /Advanced: dbt project files/ }).click()
    await page.getByRole('button', { name: 'New file' }).click()
    await page.getByPlaceholder('models/marts/revenue.sql').fill('models/marts/x.sql')
    await page.getByRole('button', { name: 'Create', exact: true }).click()
    await page.locator('.cm-content').click()
    await page.keyboard.type('select 1')
    await page.getByRole('button', { name: 'Save', exact: true }).click()

    await expect(page.getByText('Saved — the next transformation run will build it')).toBeVisible()
    await expect(page.getByTestId('rill-save-status')).toHaveCount(0)
    // The post-save refresh is silent: the editor is still there with the text.
    await expect(page.locator('.cm-content')).toContainText('select 1')
    expect(api.calls).not.toContain('DashboardService/GetChangeStatus')
})

test("a name the workspace refuses for its spaces is said at the name input, not in a toast", async ({ page }) => {
    const api = await fakeWorkspaceApi(page)
    await page.goto('/transformations')

    await page.getByTestId('transformation-menu').nth(1).click()
    await page.getByRole('button', { name: 'Edit', exact: true }).click()
    // The form trims; JavaScript's trim() keeps U+0085, which the workspace
    // counts as whitespace.
    await page.getByTestId('transformation-name').fill('Marts\u0085')
    await page.getByRole('button', { name: 'Save changes' }).click()

    // Refused in the browser, by the workspace's own rule: nothing is sent.
    await expect(page.getByTestId('transformation-name-error')).toHaveText("The name can't start or end with a space.")
    await expect(page.getByTestId('transformation-name-error')).toHaveAttribute('role', 'alert')
    await expect(page.getByTestId('transformation-name')).toHaveAttribute('aria-invalid', 'true')
    await expect(page.getByTestId('transformation-name')).toHaveAttribute('aria-describedby', 'transformation-name-error')
    expect(api.bodies['TransformationService/UpdateTransformation']).toBeUndefined()
    await expect(page.getByText('starts or ends with a space: remove it')).toHaveCount(0)
    // Typing clears it.
    await page.getByTestId('transformation-name').fill('Marts')
    await expect(page.getByTestId('transformation-name-error')).toHaveCount(0)
})

test('a name is sent without the spaces typed around it', async ({ page }) => {
    const api = await fakeWorkspaceApi(page)
    await page.goto('/transformations')
    await page.getByTestId('transformation-menu').nth(1).click()
    await page.getByRole('button', { name: 'Edit', exact: true }).click()
    await page.getByTestId('transformation-name').fill('  Marts ')
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect.poll(() => api.bodies['TransformationService/UpdateTransformation']?.length ?? 0).toBe(1)
    expect(api.bodies['TransformationService/UpdateTransformation']![0]!).toMatchObject({ name: 'Marts', displayName: 'Marts' })
})

test('a new inline transformation whose name would be refused commits no model file', async ({ page }) => {
    const api = await fakeWorkspaceApi(page)
    await page.goto('/transformations')

    await page.getByRole('button', { name: 'New transformation' }).click()
    await page.getByLabel('Name', { exact: true }).fill('Daily revenue\u0085')
    await page.locator('.cm-content').fill('select 1 as id')
    await page.getByRole('button', { name: 'Create transformation' }).click()

    await expect(page.getByTestId('transformation-name-error')).toHaveText("The name can't start or end with a space.")
    expect(api.bodies['BoxRepoService/PutFile']).toBeUndefined()
    expect(api.bodies['TransformationService/CreateTransformation']).toBeUndefined()
})
