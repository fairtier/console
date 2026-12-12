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
    await page.locator('.cm-content').fill('select 1 as id')
    await schemas.fill('marts, finance')
    await page.getByRole('button', { name: 'Create transformation' }).click()

    await expect.poll(() => api.bodies['TransformationService/CreateTransformation']?.length ?? 0).toBe(1)
    const put = api.bodies['BoxRepoService/PutFile']![0]!
    expect(put.path).toBe('models/marts/daily_revenue.sql')
    expect(api.bodies['TransformationService/CreateTransformation']![0]!.schemas).toEqual(['marts', 'finance'])
})

test('an edit sends the list, an empty field clears it, a pause keeps it', async ({ page }) => {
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
    await expect.poll(() => api.bodies['TransformationService/UpdateTransformation']?.length ?? 0).toBe(2)
    // Not sent: the server keeps the list.
    expect(api.bodies['TransformationService/UpdateTransformation']![1]!).not.toHaveProperty('schemas')
})
