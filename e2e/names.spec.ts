/**
 * Warehouses and connections have two names: the display name a rename
 * changes, and the fixed one files and query engines use (the API's slug).
 * Against a faked workspace API (./fixtures/workspaceApi).
 */

import { test, expect } from '@playwright/test'
import { fakeWorkspaceApi } from './fixtures/workspaceApi'

test('a new warehouse proposes its name in the catalog and leaves it to the server', async ({ page }) => {
    const api = await fakeWorkspaceApi(page)
    await page.goto('/catalog')

    // A warehouse shows its display name, and its catalog name when it differs.
    await expect(page.getByText('Sales team')).toBeVisible()

    await page.getByRole('button', { name: 'Create', exact: true }).click()
    await page.getByTestId('warehouse-display-name').fill('Sales team EU')
    await expect(page.getByTestId('warehouse-slug')).toHaveValue('sales-team-eu')
    await page.getByRole('button', { name: 'Create warehouse' }).click()

    await expect.poll(() => api.bodies['WarehouseService/CreateWarehouse']?.length ?? 0).toBe(1)
    const created = api.bodies['WarehouseService/CreateWarehouse']![0]!
    expect(created.displayName).toBe('Sales team EU')
    // Proposed, not typed: the server derives it (and makes it free).
    expect(created.slug ?? '').toBe('')
    expect(created.name ?? '').toBe('')
    await expect(page.getByText('Sales team EU')).toBeVisible()
})

test('a typed warehouse name is sent, and a taken one is said at the field', async ({ page }) => {
    const api = await fakeWorkspaceApi(page)
    await page.goto('/catalog')

    await page.getByRole('button', { name: 'Create', exact: true }).click()
    await page.getByTestId('warehouse-display-name').fill('Sales again')
    await page.getByTestId('warehouse-slug').fill('sales')
    await page.getByRole('button', { name: 'Create warehouse' }).click()

    await expect(page.getByText('The catalog already has a warehouse of this name')).toBeVisible()
    const created = api.bodies['WarehouseService/CreateWarehouse']![0]!
    expect(created).toMatchObject({ slug: 'sales', name: 'sales', displayName: 'Sales again' })
})

test('renaming a warehouse changes its display name and sends its name as a precondition', async ({ page }) => {
    const api = await fakeWorkspaceApi(page)
    await page.goto('/catalog')

    await page.getByRole('button', { name: 'Rename' }).nth(1).click()
    await page.getByTestId('warehouse-rename').fill('Sales')
    await page.getByRole('button', { name: 'Save', exact: true }).click()

    await expect.poll(() => api.bodies['WarehouseService/UpdateWarehouse']?.length ?? 0).toBe(1)
    expect(api.bodies['WarehouseService/UpdateWarehouse']![0]!).toMatchObject({ id: 'wh-sales', displayName: 'Sales', slug: 'sales' })
})

test('a connection shows the name pipeline files use and renames its display name only', async ({ page }) => {
    const api = await fakeWorkspaceApi(page)
    await page.goto('/integrations')

    await expect(page.getByTestId('connection-slug-shown')).toContainText('connection: finance-example-com')
    // The new connection's name in files is proposed from its name.
    await page.getByTestId('connection-display-name').fill('Účetnictví')
    await expect(page.getByTestId('connection-slug')).toHaveValue('ucetnictvi')

    await page.getByRole('button', { name: 'Rename' }).click()
    await page.getByTestId('connection-rename').fill('Finance team')
    await page.getByRole('button', { name: 'Save', exact: true }).click()

    await expect.poll(() => api.bodies['ConnectionService/UpdateConnection']?.length ?? 0).toBe(1)
    expect(api.bodies['ConnectionService/UpdateConnection']![0]!).toMatchObject({ id: 'conn-1', displayName: 'Finance team', slug: 'finance-example-com' })
    await expect(page.getByText('Finance team')).toBeVisible()
})

// JavaScript's trim() keeps U+0085, which workspace-api counts as whitespace:
// the browser refuses it by the workspace's own rule, at the field, sending
// nothing.
test('a warehouse or connection name the workspace refuses for its spaces is said at the field', async ({ page }) => {
    const api = await fakeWorkspaceApi(page)
    await page.goto('/catalog')
    await page.getByRole('button', { name: 'Rename' }).nth(1).click()
    await page.getByTestId('warehouse-rename').fill('Sales\u0085')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByTestId('warehouse-rename-error')).toHaveText("The name can't start or end with a space.")

    await page.goto('/integrations')
    await page.getByRole('button', { name: 'Rename' }).click()
    await page.getByTestId('connection-rename').fill('Finance\u0085')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByTestId('connection-rename-error')).toHaveText("The name can't start or end with a space.")
    // While renaming, the row shows the input, not the old name too.
    await page.getByTestId('connection-rename').fill('Finance')
    await expect(page.getByTestId('connection-rename-error')).toHaveCount(0)
    expect(api.bodies['WarehouseService/UpdateWarehouse']).toBeUndefined()
    expect(api.bodies['ConnectionService/UpdateConnection']).toBeUndefined()
})

test('a new warehouse whose name the workspace refuses for its spaces is said at the field', async ({ page }) => {
    const api = await fakeWorkspaceApi(page)
    await page.goto('/catalog')
    await page.getByRole('button', { name: 'Create', exact: true }).click()
    await page.getByTestId('warehouse-display-name').fill('Sales\u0085')
    await page.getByRole('button', { name: 'Create warehouse' }).click()
    await expect(page.getByTestId('warehouse-display-name-error')).toHaveText("The name can't start or end with a space.")
    await expect(page.getByTestId('warehouse-display-name')).toHaveAttribute('aria-describedby', 'warehouse-display-name-error')
    expect(api.bodies['WarehouseService/CreateWarehouse']).toBeUndefined()
})

// Checked in the browser by the workspace's own rule, before anything is
// sent: a refused connection would otherwise cost a second Google consent.
test('a new connection whose name would be refused opens no consent popup', async ({ page }) => {
    const api = await fakeWorkspaceApi(page)
    let popups = 0
    page.on('popup', () => popups++)
    await page.goto('/integrations')

    await page.getByTestId('connection-display-name').fill('Finance\u0085')
    await page.getByRole('button', { name: 'Connect Google', exact: true }).click()

    const error = page.getByTestId('connection-display-name-error')
    await expect(error).toHaveText("The name can't start or end with a space.")
    await expect(error).toHaveAttribute('role', 'alert')
    await expect(page.getByTestId('connection-display-name')).toHaveAttribute('aria-describedby', 'connection-display-name-error')
    expect(popups).toBe(0)
    expect(api.bodies['ConnectionService/CreateConnection']).toBeUndefined()
})

test('a new connection name with spaces around it passes the check and opens the consent popup', async ({ page }) => {
    const api = await fakeWorkspaceApi(page)
    await page.goto('/integrations')
    await page.getByTestId('connection-display-name').fill(' Finance')
    const popup = page.waitForEvent('popup')
    await page.getByRole('button', { name: 'Connect Google', exact: true }).click()
    // The trimmed name passes the check: the consent popup opens.
    await (await popup).close()
    await expect(page.getByTestId('connection-display-name-error')).toHaveCount(0)
    expect(api.bodies['ConnectionService/CreateConnection']).toBeUndefined()
})
