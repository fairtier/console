import { expect, test, type Page } from '@playwright/test'
import { fakeWorkspaceApi } from './fixtures/workspaceApi'

// Rotating a service account's secret (workspace-api 0.96+) sends the
// version the Console read, shows the new secret once, and a rotation made
// against an account changed meanwhile is refused and reloaded. A name that
// is no DNS label is refused before anything is sent.

const STALE = 'This was changed since it was loaded, so nothing was saved.'
const confirmWith = (page: Page, label: string) => page.getByRole('button', { name: label, exact: true }).last().click()

test('a rotation shows the new secret once', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { settings: true })
    await page.goto('/service-accounts')
    await page.getByTitle('Rotate secret').click()
    await confirmWith(page, 'Rotate secret')
    await expect.poll(() => api.bodies['LakekeeperUserService/RotateUserSecret']?.at(-1)).toEqual({ userId: 'sa-1', expectedVersion: '7' })
    await expect(page.getByText('Secret of "etl-bot" rotated — copy the new secret now')).toBeVisible()
    await expect(page.getByText('rotated-secret-17')).toBeVisible()
    await expect(page.getByText('The old secret no longer works.', { exact: false })).toBeVisible()
    // While it is on screen nothing may replace it.
    await expect(page.getByTitle('Rotate secret')).toBeDisabled()
    await expect(page.getByRole('button', { name: 'New account' })).toBeDisabled()
    await page.getByRole('button', { name: "I've saved the secret" }).click()
    await expect(page.getByText('rotated-secret-17')).toHaveCount(0)
    await expect(page.getByTitle('Rotate secret')).toBeEnabled()
    expect(api.bodies['LakekeeperUserService/RotateUserSecret']).toHaveLength(1)
})

test('a create form left open cannot replace a rotated secret', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { settings: true })
    await page.goto('/service-accounts')
    await page.getByRole('button', { name: 'New account' }).click()
    await page.getByPlaceholder('etl-bot').fill('new-bot')
    await page.getByTitle('Rotate secret').click()
    await confirmWith(page, 'Rotate secret')
    await expect(page.getByText('rotated-secret-17')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Create account' })).toBeDisabled()
    await page.getByPlaceholder('etl-bot').press('Enter')
    await expect(page.getByText('rotated-secret-17')).toBeVisible()
    expect(api.bodies['LakekeeperUserService/AddUser']).toBeUndefined()
})

test('a rotation against a changed account is refused, reloaded, and goes through next', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { settings: true, settingsChangedMeanwhile: true })
    await page.goto('/service-accounts')
    await page.getByTitle('Rotate secret').click()
    await confirmWith(page, 'Rotate secret')
    await expect(page.getByText(STALE)).toBeVisible()
    await expect(page.getByText('rotated-secret', { exact: false })).toHaveCount(0)
    await expect.poll(() => api.bodies['LakekeeperUserService/ListUsers']?.length ?? 0).toBeGreaterThan(1)
    await page.getByTitle('Rotate secret').click()
    await confirmWith(page, 'Rotate secret')
    await expect.poll(() => api.bodies['LakekeeperUserService/RotateUserSecret']?.at(-1)).toEqual({ userId: 'sa-1', expectedVersion: '9' })
    await expect(page.getByText('rotated-secret-19')).toBeVisible()
})

test('a name that is no DNS label is refused before it is sent', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { settings: true })
    await page.goto('/service-accounts')
    await page.getByRole('button', { name: 'New account' }).click()
    await page.getByPlaceholder('etl-bot').fill('ETL_bot')
    await page.getByRole('button', { name: 'Create account' }).click()
    await expect(page.getByText('Use lowercase letters, digits and hyphens', { exact: false })).toBeVisible()
    expect(api.bodies['LakekeeperUserService/AddUser']).toBeUndefined()
})
