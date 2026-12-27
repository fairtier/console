/**
 * Deep links into a run history (?pipeline= / ?transformation=) must work when
 * the page is already open: following a notification there is a query change
 * on the same route, so the view is reused and onMounted does not run again.
 */

import { test, expect } from '@playwright/test'
import { NIGHTLY, PIPELINES, TRANSFORMATIONS, fakeWorkspaceApi } from './fixtures/workspaceApi'

const [orders, customers] = PIPELINES as [{ id: string }, { id: string }]
const [stgOrders, marts] = TRANSFORMATIONS as [{ id: string }, { id: string }]

const note = (id: string, title: string, link: string) => ({
    id,
    type: 'pipeline_run',
    title,
    body: '',
    link,
    read: false,
    createdAt: new Date().toISOString(),
})

test('a notification for another pipeline opens it while /pipelines is open', async ({ page }) => {
    await fakeWorkspaceApi(page, {
        notifications: [note('n1', 'customers failed', `/pipelines?pipeline=${customers.id}`)],
    })
    await page.goto(`/pipelines?pipeline=${orders.id}`)
    const open = page.getByTestId('pipeline-runs')
    await expect(open).toHaveAttribute('data-pipeline-id', orders.id)

    await page.getByRole('button', { name: 'Notifications' }).click()
    await page.getByRole('button', { name: /customers failed/ }).click()

    await expect(page).toHaveURL(new RegExp(`pipeline=${customers.id}`))
    await expect(open).toHaveAttribute('data-pipeline-id', customers.id)
})

test('a notification for another transformation opens it while /transformations is open', async ({ page }) => {
    await fakeWorkspaceApi(page, {
        notifications: [note('n1', 'marts failed', `/transformations?transformation=${marts.id}`)],
    })
    await page.goto(`/transformations?transformation=${stgOrders.id}`)
    const open = page.getByTestId('transformation-runs')
    await expect(open).toHaveAttribute('data-transformation-id', stgOrders.id)

    await page.getByRole('button', { name: 'Notifications' }).click()
    await page.getByRole('button', { name: /marts failed/ }).click()

    await expect(open).toHaveAttribute('data-transformation-id', marts.id)
})

test('collapsing a row drops it from the URL, so the same link opens it again', async ({ page }) => {
    await fakeWorkspaceApi(page, {
        notifications: [note('n1', 'orders failed', `/pipelines?pipeline=${orders.id}`)],
    })
    await page.goto(`/pipelines?pipeline=${orders.id}`)
    await expect(page.getByTestId('pipeline-runs')).toHaveCount(1)

    // Row click toggles it shut; the query follows.
    await page.locator(`[data-pipeline-id="${orders.id}"]`).waitFor()
    await page.getByText('orders', { exact: true }).first().click()
    await expect(page.getByTestId('pipeline-runs')).toHaveCount(0)
    await expect(page).not.toHaveURL(/pipeline=/)

    await page.getByRole('button', { name: 'Notifications' }).click()
    await page.getByRole('button', { name: /orders failed/ }).click()
    await expect(page.getByTestId('pipeline-runs')).toHaveAttribute('data-pipeline-id', orders.id)
})

test("a workflow step's link opens the exact pipeline run, fetched by id when it is not a recent one", async ({ page }) => {
    const api = await fakeWorkspaceApi(page)
    await page.goto(`/workflows?workflow=${NIGHTLY}`)
    const steps = page.getByTestId('workflow-detail').getByTestId('workflow-run').first().getByTestId('workflow-step-run')
    await steps.nth(0).getByTestId('step-run-link').click()

    await expect(page).toHaveURL(new RegExp(`/pipelines\\?pipeline=${orders.id}&run=run-n-1-p0$`))
    const open = page.getByTestId('pipeline-runs')
    await expect(open).toHaveAttribute('data-pipeline-id', orders.id)
    // Not among GetPipeline's recent runs: looked up, listed by its start, marked.
    const linked = open.locator('[data-run-id="run-n-1-p0"]')
    await expect(linked).toHaveAttribute('data-linked', 'true')
    await expect(linked).toHaveAttribute('aria-current', 'true')
    // Focus lands on it, so a screen reader says where the link went.
    await expect(linked).toBeFocused()
    await expect(open.getByTestId('pipeline-run')).toHaveCount(3)
    expect(api.bodies['PipelineService/GetPipelineRun']!.at(-1)).toEqual({ id: 'run-n-1-p0' })
    // A recent run is not looked up again.
    await page.goto(`/pipelines?pipeline=${orders.id}&run=prun-2`)
    await expect(page.locator('[data-run-id="prun-2"]')).toHaveAttribute('data-linked', 'true')
    expect(api.bodies['PipelineService/GetPipelineRun']).toHaveLength(1)
})

test("a workflow step's link opens the exact transformation run", async ({ page }) => {
    const api = await fakeWorkspaceApi(page)
    await page.goto(`/workflows?workflow=${NIGHTLY}`)
    const steps = page.getByTestId('workflow-detail').getByTestId('workflow-run').first().getByTestId('workflow-step-run')
    await steps.nth(2).getByTestId('step-run-link').click()

    const open = page.getByTestId('transformation-runs')
    await expect(open).toHaveAttribute('data-transformation-id', stgOrders.id)
    const linked = open.locator('[data-run-id="run-n-1-t2"]')
    await expect(linked).toHaveAttribute('data-linked', 'true')
    await expect(linked).toContainText('Failed')
    await expect(linked).toBeFocused()
    expect(api.bodies['TransformationService/GetTransformationRun']!.at(-1)).toEqual({ id: 'run-n-1-t2' })
})

test('another run of the transformation already open is shown without reopening it, and focused', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, {
        notifications: [note('n1', 'an older stg_orders run', `/transformations?transformation=${stgOrders.id}&run=run-n-7-t2`)],
    })
    await page.goto(`/transformations?transformation=${stgOrders.id}&run=run-n-1-t2`)
    const open = page.getByTestId('transformation-runs')
    await expect(open.locator('[data-run-id="run-n-1-t2"]')).toHaveAttribute('data-linked', 'true')
    const opened = api.bodies['TransformationService/GetTransformation']!.length
    await page.getByRole('button', { name: 'Notifications' }).click()
    await page.getByRole('button', { name: /an older stg_orders run/ }).click()
    const older = open.locator('[data-run-id="run-n-7-t2"]')
    await expect(older).toHaveAttribute('data-linked', 'true')
    await expect(older).toBeFocused()
    await expect(open.locator('[data-run-id="run-n-1-t2"]')).not.toHaveAttribute('data-linked', 'true')
    expect(api.bodies['TransformationService/GetTransformation']!.length).toBe(opened)
    expect(api.bodies['TransformationService/GetTransformationRun']!.at(-1)).toEqual({ id: 'run-n-7-t2' })
})

test('another run of the row already open is shown without reopening it; collapsing drops the run from the URL', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, {
        notifications: [note('n1', 'an older orders run', `/pipelines?pipeline=${orders.id}&run=run-n-1-p0`)],
    })
    await page.goto(`/pipelines?pipeline=${orders.id}&run=prun-2`)
    await expect(page.locator('[data-run-id="prun-2"]')).toHaveAttribute('data-linked', 'true')
    const opened = api.bodies['PipelineService/GetPipeline']!.length
    // Same row, another run: a link followed while the row is open.
    await page.getByRole('button', { name: 'Notifications' }).click()
    await page.getByRole('button', { name: /an older orders run/ }).click()
    await expect(page.locator('[data-run-id="run-n-1-p0"]')).toHaveAttribute('data-linked', 'true')
    await expect(page.locator('[data-run-id="prun-2"]')).not.toHaveAttribute('data-linked', 'true')
    expect(api.bodies['PipelineService/GetPipeline']!.length).toBe(opened)

    await page.getByText('orders', { exact: true }).first().click()
    await expect(page.getByTestId('pipeline-runs')).toHaveCount(0)
    await expect(page).not.toHaveURL(/run=/)
})

test('a link to a run that does not exist says so and still opens the history', async ({ page }) => {
    await fakeWorkspaceApi(page)
    await page.goto(`/pipelines?pipeline=${orders.id}&run=no-such-run`)
    await expect(page.getByTestId('pipeline-runs')).toHaveAttribute('data-pipeline-id', orders.id)
    await expect(page.getByText('The linked run of this pipeline was not found.')).toBeVisible()
    await expect(page.getByTestId('pipeline-run')).toHaveCount(2)
})
