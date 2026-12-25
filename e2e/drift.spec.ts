/**
 * A definition and its file in git disagree (workspace-api refused_blob_sha,
 * deletion_pending), and a delete that something still in use refuses,
 * against a faked workspace API (./fixtures/workspaceApi, `drift` and
 * `deleteRace`): the list marks the item, the detail says what happened and
 * what to do next, and an in-use delete is refused before the dialog, naming
 * the dependants in the UI's language.
 */

import { test, expect } from '@playwright/test'
import { ARCHIVED_PIPELINE, PIPELINES, fakeWorkspaceApi } from './fixtures/workspaceApi'

test.use({ viewport: { width: 1360, height: 1400 } })

const ORDERS = String(PIPELINES[0]!.id)
const CUSTOMERS = String(PIPELINES[1]!.id)

test('a refused git edit and a held deletion are marked on pipelines and explained in the detail', async ({ page }) => {
    await fakeWorkspaceApi(page, { drift: true })
    await page.goto('/pipelines')

    await expect(page.getByTestId('drift-badge-refused')).toHaveCount(1)
    await expect(page.getByTestId('drift-badge-refused')).toHaveText('Git edit refused')
    await expect(page.getByTestId('drift-badge-pending')).toHaveCount(1)

    // The refused edit: the short sha, the file, and where to go.
    await page.getByText('orders', { exact: true }).first().click()
    const refused = page.getByTestId('drift-refused')
    await expect(refused).toContainText('A git edit was refused: 9f86d081')
    await expect(refused).toContainText('pipelines/orders.yaml')
    await expect(refused).toContainText('Fix the file in git and push again')
    await refused.getByTestId('drift-refused-link').click()
    await expect(page).toHaveURL(new RegExp(`/pipelines/new\\?id=${ORDERS}`))
    // The edit page says it too, above the form a save would write back.
    await expect(page.getByTestId('drift-refused')).toContainText('9f86d081')

    // The held deletion names what it waits for.
    await page.goto(`/pipelines?pipeline=${CUSTOMERS}`)
    const pending = page.getByTestId('drift-pending')
    await expect(pending).toContainText('File removed in git; deletion held')
    await expect(pending).toContainText(
        'pipelines/customers.yaml is gone from git, but the pipeline is kept because it is still used by workflows adhoc_backfill and nightly_orders.',
    )
})

test('a pipeline whose file names a connection the workspace lacks is marked and explained', async ({ page }) => {
    await fakeWorkspaceApi(page, { drift: true })
    await page.goto('/pipelines')
    // orders also had an edit refused: both badges, side by side.
    await expect(page.getByTestId('needs-connection-badge')).toHaveCount(2)
    await expect(page.getByTestId('needs-connection-badge').first()).toHaveText('Needs connection')
    const refusedBox = await page.getByTestId('drift-badge-refused').boundingBox()
    const needsBox = await page.getByTestId('needs-connection-badge').first().boundingBox()
    expect(refusedBox && needsBox && (needsBox.x >= refusedBox.x + refusedBox.width + 4 || needsBox.y >= refusedBox.y + refusedBox.height)).toBe(true)

    await page.goto(`/pipelines?pipeline=${String(PIPELINES[2]!.id)}`)
    const notice = page.getByTestId('needs-connection')
    await expect(notice).toContainText('Needs the connection finance@example.com')
    await expect(notice).toContainText('Connect a Google account named finance@example.com')
    await notice.getByRole('link', { name: 'Connect in Integrations' }).click()
    await expect(page).toHaveURL(/\/integrations/)
})

test('a deleted pipeline that kept a connection name is not marked as waiting', async ({ page }) => {
    await fakeWorkspaceApi(page, { drift: true })
    await page.goto(`/pipelines?pipeline=${String(ARCHIVED_PIPELINE.id)}`)
    await expect(page.getByText('Old orders').first()).toBeVisible()
    await expect(page.getByTestId('needs-connection-badge')).toHaveCount(0)
    await expect(page.getByTestId('needs-connection')).toHaveCount(0)
})

test('a held deletion of a pipeline that is also in use says it is held, not what to remove', async ({ page }) => {
    await fakeWorkspaceApi(page, { drift: true, driftHeld: true })
    await page.goto(`/pipelines?pipeline=${CUSTOMERS}`)
    const pending = page.getByTestId('drift-pending')
    await expect(pending).toContainText('pipelines/customers.yaml went missing from git together with other definition files, so the deletion is held as a safeguard.')
    await expect(pending).not.toContainText('still used by')
})

test('a pipeline still in use is refused before the delete dialog, naming what uses it', async ({ page }) => {
    const api = await fakeWorkspaceApi(page)
    await page.goto('/pipelines')

    await page.getByTestId('pipeline-menu').first().click()
    await page.getByRole('button', { name: 'Delete', exact: true }).click()
    const dialog = page.getByRole('heading', { name: 'Still in use' }).locator('xpath=ancestor::div[contains(@class,"max-w-")]')
    await expect(dialog).toContainText(
        "The pipeline orders can't be deleted yet: it is still used by workflow nightly_orders and transformation stg_orders. Remove it there first.",
    )
    // Nothing to go ahead with: one button, and no delete is sent.
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toHaveCount(0)
    await dialog.getByRole('button', { name: 'OK' }).click()
    await expect(page.getByRole('heading', { name: 'Still in use' })).toHaveCount(0)
    // A delete sent after the notice would be asynchronous: give it time.
    await page.waitForTimeout(500)
    expect(api.calls).not.toContain('PipelineService/DeletePipeline')
})

test('a delete that loses a race is explained in Czech, naming the new dependant', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { deleteRace: true })
    await page.addInitScript(() => localStorage.setItem('ft_locale', 'cs'))
    await page.goto('/pipelines')

    // scratch: nothing uses it when the dialog opens.
    await page.getByTestId('pipeline-menu').nth(3).click()
    await page.getByRole('button', { name: 'Smazat', exact: true }).click()
    await page.getByRole('button', { name: 'Smazat pipeline' }).click()
    await expect.poll(() => api.calls).toContain('PipelineService/DeletePipeline')
    // The server's sentence is English; the toast is not, and names the
    // dependant from the refusal's InUse detail.
    await expect(page.getByText('Pipeline scratch zatím smazat nejde: závisí na něm workflow late_loader. Nejdřív ho odtamtud odeberte.')).toBeVisible()
    await expect(page.getByText('used by workflow')).toHaveCount(0)
})

test('against a workspace-api without the dependants, the delete goes to the server and its refusal is still worded', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { deleteRace: true, legacyDependants: true })
    await page.goto('/pipelines')

    // This server cannot say what uses scratch beforehand: the dialog opens,
    // and its refusal, which carries no detail, gets the unnamed sentence.
    await page.getByTestId('pipeline-menu').nth(3).click()
    await page.getByRole('button', { name: 'Delete', exact: true }).click()
    await page.getByRole('button', { name: 'Delete pipeline' }).click()
    await expect.poll(() => api.calls).toContain('PipelineService/DeletePipeline')
    expect(api.calls).toContain('PipelineService/ListPipelineDependants')
    await expect(page.getByText("The pipeline scratch can't be deleted yet: a workflow or a transformation still depends on it. Remove it there first.")).toBeVisible()
    await expect(page.getByText('used by workflow')).toHaveCount(0)
})

test('a transformation: refused edit links to its file and history; in use, the delete is refused first', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { drift: true })
    await page.goto('/transformations')

    await expect(page.getByTestId('drift-badge-refused')).toHaveCount(1)
    await page.getByText('stg_orders', { exact: true }).first().click()
    const refused = page.getByTestId('drift-refused')
    await expect(refused).toContainText('transformations/stg_orders.yaml')
    await refused.getByTestId('drift-refused-link').click()
    await expect(page).toHaveURL(/file=transformations(%2F|\/)stg_orders\.yaml/)
    // The files panel opens on that file with the commits that touched it.
    const files = page.getByTestId('transformation-files')
    await expect(files.locator('.cm-content')).toContainText('schedule: not a cron')
    await expect(files.getByText('Edit in git')).toBeVisible()
    expect(api.bodies['BoxRepoService/ListFileHistory']!.at(-1)).toMatchObject({ repo: 'transformations', path: 'transformations/stg_orders.yaml' })

    // marts runs in two workflows.
    await page.getByTestId('transformation-menu').nth(1).click()
    await page.getByRole('button', { name: 'Delete', exact: true }).click()
    await expect(page.getByText("The transformation marts can't be deleted yet: it is still used by workflows hourly_events and nightly_orders.")).toBeVisible()
    await page.getByRole('button', { name: 'OK' }).click()
    await page.waitForTimeout(500)
    expect(api.calls).not.toContain('TransformationService/DeleteTransformation')
})

test('a workflow whose file went missing with others says the deletion is held and how to settle it', async ({ page }) => {
    await fakeWorkspaceApi(page, { drift: true })
    await page.goto('/workflows')

    const row = page.getByTestId('workflow-row').filter({ hasText: 'adhoc_backfill' })
    await expect(row.getByTestId('drift-badge-pending')).toHaveText('Deletion held')
    await row.click()
    await expect(page.getByTestId('drift-pending')).toContainText(
        'workflows/adhoc_backfill.yaml went missing from git together with other definition files, so the deletion is held as a safeguard. Restore the files to keep them, or delete it here to confirm the deletion.',
    )
})
