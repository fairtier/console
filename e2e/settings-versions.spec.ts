import { expect, test, type Page } from '@playwright/test'
import { fakeWorkspaceApi } from './fixtures/workspaceApi'

// A service account's removal, the Google OAuth client's and a push
// mirror's send the version the Console read (workspace-api 0.64+). One
// made against something changed meanwhile is refused, says so, and the
// next try, made against what a reload reads, goes through.

const STALE = 'This was changed since it was loaded, so nothing was saved.'

// The confirm dialog's own button: the dialog is teleported to the end of
// the page, after the button that opened it, which may share its label.
const confirmWith = (page: Page, label: string) => page.getByRole('button', { name: label, exact: true }).last().click()

test('a service account removed after it changed is refused, reloaded, and removed on the next try', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { settings: true, settingsChangedMeanwhile: true, admin: true })
    await page.goto('/service-accounts')
    const remove = page.getByTitle('Delete account')
    await remove.click()
    await confirmWith(page, 'Delete account')
    await expect.poll(() => api.bodies['LakekeeperUserService/RemoveUser']?.at(-1)).toEqual({ userId: 'sa-1', expectedVersion: '7' })
    await expect(page.getByText(STALE)).toBeVisible()
    await expect.poll(() => api.bodies['LakekeeperUserService/ListUsers']?.length ?? 0).toBeGreaterThan(1)
    await remove.click()
    await confirmWith(page, 'Delete account')
    await expect.poll(() => api.bodies['LakekeeperUserService/RemoveUser']?.at(-1)).toEqual({ userId: 'sa-1', expectedVersion: '8' })
    await expect(page.getByText('etl-bot')).toHaveCount(0)
})

test('the Google OAuth client disconnected after it changed is refused, reloaded, and disconnected on the next try', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { settings: true, settingsChangedMeanwhile: true })
    await page.goto('/integrations')
    // The OAuth client card's, beside its Replace (a connection has one too).
    const disconnect = page.getByRole('button', { name: 'Replace…' }).locator('xpath=following-sibling::button')
    await disconnect.click()
    await confirmWith(page, 'Disconnect')
    await expect.poll(() => api.bodies['OAuthClientService/DeleteOAuthClient']?.at(-1)).toEqual({ provider: 'google', expectedVersion: '3' })
    await expect(page.getByText(STALE)).toBeVisible()
    await expect.poll(() => api.bodies['OAuthClientService/GetOAuthClient']?.length ?? 0).toBeGreaterThan(1)
    await disconnect.click()
    await confirmWith(page, 'Disconnect')
    await expect.poll(() => api.bodies['OAuthClientService/DeleteOAuthClient']?.at(-1)).toEqual({ provider: 'google', expectedVersion: '4' })
    await expect(page.getByRole('button', { name: 'Connect a Google app' })).toBeVisible()
})

test('a push mirror removed after it changed is refused, reloaded, and removed on the next try', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { settings: true, settingsChangedMeanwhile: true })
    await page.goto('/git')
    const remove = page.getByRole('button', { name: 'Remove', exact: true }).first()
    await remove.click()
    await confirmWith(page, 'Remove')
    await expect.poll(() => api.bodies['BoxRepoService/DeletePushMirror']?.at(-1)).toEqual({ repo: 'rill', expectedVersion: '11' })
    await expect(page.getByText(STALE)).toBeVisible()
    await remove.click()
    await confirmWith(page, 'Remove')
    await expect.poll(() => api.bodies['BoxRepoService/DeletePushMirror']?.at(-1)).toEqual({ repo: 'rill', expectedVersion: '12' })
    await expect(page.getByRole('button', { name: 'Start mirroring' }).first()).toBeVisible()
})

test('a mirror started where none is set sends "0", the version of none', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { settings: true, noMirrors: true })
    await page.goto('/git')
    await page.getByRole('button', { name: 'Start mirroring' }).first().click()
    await page.getByPlaceholder('https://github.com/your-org/your-repo.git').fill('https://git.example.com/acme/rill.git')
    await page.locator('label', { hasText: 'Username' }).locator('xpath=following-sibling::input').fill('oauth2')
    await page.locator('input[type="password"]').fill('tok')
    // The open form's submit: its card's own button is hidden meanwhile.
    await page.getByRole('button', { name: 'Start mirroring' }).first().click()
    await expect.poll(() => api.bodies['BoxRepoService/SetPushMirror']?.at(-1)).toMatchObject({ repo: 'rill', expectedVersion: '0' })
    await expect(page.getByRole('button', { name: 'Remove', exact: true }).first()).toBeVisible()
})

test('a Google app replaced after it changed is refused, the form closes on what is there, and the next save goes through', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { settings: true, settingsChangedMeanwhile: true })
    await page.goto('/integrations')
    const replace = page.getByRole('button', { name: 'Replace…' })
    const fill = async () => {
        await replace.click()
        await page.locator('input[type="password"]').fill('new-secret')
        await page.getByRole('button', { name: 'Save', exact: true }).click()
    }
    await fill()
    await expect.poll(() => api.bodies['OAuthClientService/SetOAuthClient']?.at(-1)).toMatchObject({ expectedVersion: '3' })
    await expect(page.getByText(STALE)).toBeVisible()
    await expect(page.locator('input[type="password"]')).toHaveCount(0)
    await fill()
    await expect.poll(() => api.bodies['OAuthClientService/SetOAuthClient']?.at(-1)).toMatchObject({ expectedVersion: '4' })
    await expect(page.locator('input[type="password"]')).toHaveCount(0)
})
