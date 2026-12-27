import { expect, test } from '@playwright/test'
import { fakeWorkspaceApi } from './fixtures/workspaceApi'

// The failure webhook card on Integrations: an administrator sets the
// address, which is never shown back (its origin is), sends a test, and
// removes it; a member sees whether one is set and nothing to change.

const URL_ = 'https://hooks.example.com/services/T000/B000/secret'

test('an administrator sets the failure webhook, sends a test and removes it', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { alertWebhook: true, admin: true })
    await page.goto('/integrations')
    const card = page.getByTestId('alert-webhook-card')
    await expect(card.getByRole('heading', { name: 'Failure webhook' })).toBeVisible()

    await card.getByRole('button', { name: 'Set webhook' }).click()
    await card.getByLabel('Webhook URL').fill(URL_)
    await card.getByRole('button', { name: 'Save' }).click()
    await expect.poll(() => api.bodies['AlertWebhookService/SetAlertWebhook']?.at(-1)).toEqual({ url: URL_, expectedVersion: '0' })
    await expect(card.getByText('https://hooks.example.com/…')).toBeVisible()
    await expect(card.getByText('secret')).toHaveCount(0)

    await card.getByRole('button', { name: 'Send test' }).click()
    await expect(page.getByText('Test message delivered.')).toBeVisible()

    await card.getByRole('button', { name: 'Remove' }).click()
    await page.getByRole('button', { name: 'Remove', exact: true }).last().click()
    await expect.poll(() => api.bodies['AlertWebhookService/DeleteAlertWebhook']?.at(-1)).toEqual({ expectedVersion: '5' })
    await expect(card.getByRole('button', { name: 'Set webhook' })).toBeVisible()
})

test('a refused test says what the receiver answered', async ({ page }) => {
    await fakeWorkspaceApi(page, { alertWebhook: true, admin: true, alertWebhookTest: { delivered: false, httpStatus: 404, error: 'the receiver answered HTTP 404: no_service' } })
    await page.goto('/integrations')
    const card = page.getByTestId('alert-webhook-card')
    await card.getByRole('button', { name: 'Set webhook' }).click()
    await card.getByLabel('Webhook URL').fill(URL_)
    await card.getByRole('button', { name: 'Save' }).click()
    await card.getByRole('button', { name: 'Send test' }).click()
    await expect(page.getByText('Test not delivered: the receiver answered HTTP 404: no_service')).toBeVisible()
})

test('a member is not offered the webhook settings', async ({ page }) => {
    await fakeWorkspaceApi(page, { alertWebhook: true })
    await page.goto('/integrations')
    const card = page.getByTestId('alert-webhook-card')
    await expect(card.getByText('Only an administrator can set it.')).toBeVisible()
    await expect(card.getByRole('button', { name: 'Set webhook' })).toHaveCount(0)
})
