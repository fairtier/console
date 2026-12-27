/**
 * The Workflows page against a faked workspace API (./fixtures/workspaceApi):
 * list, deep link into a failed run, the editor's step builder and warnings,
 * server field errors, Run now. Hermetic like the smoke suite — the API is
 * answered at the network layer and the session is seeded in localStorage.
 *
 * Set FT_E2E_SCREENSHOTS=<dir> to also write full-page screenshots there.
 */

import { join } from 'node:path'
import { test, expect, type Page } from '@playwright/test'
import { BACKFILL, EVENTS, NIGHTLY, fakeWorkspaceApi } from './fixtures/workspaceApi'

const SHOTS = process.env.FT_E2E_SCREENSHOTS

async function shot(page: Page, name: string) {
    // The page scrolls inside <main>, so fullPage would capture nothing more;
    // the tall viewport is what fits the detail and the editor.
    if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`) })
}

test.use({ viewport: { width: 1360, height: SHOTS ? 1500 : 900 } })

test('the list reads at a glance: chain, schedule, enabled, last run', async ({ page }) => {
    await fakeWorkspaceApi(page)
    await page.goto('/workflows')

    const rows = page.getByTestId('workflow-row')
    await expect(rows).toHaveCount(3)

    const nightly = rows.filter({ hasText: 'nightly_orders' })
    await expect(nightly.getByTestId('workflow-chain')).toHaveText('orders → customers → stg_orders → marts')
    await expect(nightly).toContainText('Failed')
    // The row says where it broke, with the error's first line on hover.
    const failed = nightly.getByTestId('workflow-failed-step')
    await expect(failed).toHaveText('Step 3 · stg_orders')
    await expect(failed).toHaveAttribute('title', /^Database Error in model stg_orders/)
    // Only a failed last run gets one.
    await expect(rows.getByTestId('workflow-failed-step')).toHaveCount(1)
    await expect(nightly).toContainText('Daily at 05:00')
    await expect(nightly.getByRole('switch')).toHaveAttribute('aria-checked', 'true')

    const backfill = rows.filter({ hasText: 'adhoc_backfill' })
    await expect(backfill).toContainText('Manual only')
    await expect(backfill).toContainText('Never run')
    await expect(backfill.getByRole('switch')).toHaveAttribute('aria-checked', 'false')

    // The sidebar entry is there and active.
    await expect(page.getByRole('link', { name: 'Workflows' })).toBeVisible()
    await shot(page, 'workflows-list')
})

test('?workflow= opens the detail on the failed run, with the failing step and why', async ({ page }) => {
    await fakeWorkspaceApi(page)
    await page.goto(`/workflows?workflow=${NIGHTLY}`)

    const detail = page.getByTestId('workflow-detail')
    await expect(detail).toBeVisible()

    // Collapsed row already names the step and the error's first line.
    const newest = detail.getByTestId('workflow-run').first()
    await expect(newest).toContainText('Failed at step 3 · stg_orders')
    await expect(newest).toContainText('Database Error in model stg_orders')

    // …and the newest failed run opens on its timeline.
    const steps = newest.getByTestId('workflow-step-run')
    await expect(steps).toHaveCount(4)
    await expect(steps.nth(2)).toContainText('Failed')
    await expect(steps.nth(2)).toContainText('order_total')
    await expect(steps.nth(3)).toContainText('Skipped')
    await expect(steps.nth(2).getByRole('link', { name: 'stg_orders' })).toHaveAttribute(
        'href',
        /\/transformations\?transformation=/,
    )
    await shot(page, 'workflows-detail')
    if (SHOTS) {
        await page.emulateMedia({ colorScheme: 'dark' })
        await page.reload()
        await expect(detail.getByTestId('workflow-step-run')).toHaveCount(4)
        await shot(page, 'workflows-detail-dark')
        await page.emulateMedia({ colorScheme: 'light' })
    }

    // Paging: 15 runs, 10 per page.
    await expect(detail.getByTestId('workflow-run')).toHaveCount(10)
    await detail.getByRole('button', { name: 'Load older runs' }).click()
    await expect(detail.getByTestId('workflow-run')).toHaveCount(15)
    await expect(detail.getByRole('button', { name: 'Load older runs' })).toHaveCount(0)
})

test("a run whose pipeline step succeeded with warnings says so, and the step says what", async ({ page }) => {
    await fakeWorkspaceApi(page)
    await page.goto(`/workflows?workflow=${NIGHTLY}`)

    const detail = page.getByTestId('workflow-detail')
    const warned = detail.getByTestId('workflow-run').nth(1)
    await expect(warned).toContainText('All 4 steps succeeded, with warnings')
    // A clean successful run reads as before.
    await expect(detail.getByTestId('workflow-run').nth(2)).toContainText('All 4 steps succeeded')
    await expect(detail.getByTestId('workflow-run').nth(2)).not.toContainText('with warnings')

    await warned.getByRole('button').first().click()
    const steps = warned.getByTestId('workflow-step-run')
    await expect(steps).toHaveCount(4)
    await expect(steps.nth(0).getByTestId('step-run-warning-count')).toHaveText('1 warning')
    await expect(steps.nth(0).getByTestId('step-run-warnings')).toHaveText(
        'Only the first page of orders was loaded: no paginator was set and none could be detected. Set one in the pipeline configuration.',
    )
    await expect(warned.getByTestId('step-run-warnings')).toHaveCount(1)
})

test("the list's Last run flags steps that had warnings, and the run's bar marks them", async ({ page }) => {
    await fakeWorkspaceApi(page)
    await page.goto('/workflows')

    // Only nightly_orders' last run had a warned step; it failed too, and
    // the row says both.
    const badges = page.getByTestId('workflow-warned-steps')
    await expect(badges).toHaveCount(1)
    const nightly = page.getByTestId('workflow-row').filter({ hasText: 'nightly_orders' })
    await expect(nightly.getByTestId('workflow-warned-steps')).toHaveText('1 step with warnings')
    await expect(nightly.getByTestId('workflow-warned-steps')).toHaveAttribute(
        'title',
        'Only the first page of a resource was loaded\nTables they loaded may be incomplete. Open the workflow to see the steps.',
    )
    await expect(nightly.getByTestId('workflow-failed-step')).toHaveText('Step 3 · stg_orders')

    // In the run history, a step that succeeded with warnings is its own
    // state (amber, striped), not a plain success.
    await page.goto(`/workflows?workflow=${NIGHTLY}`)
    const runs = page.getByTestId('workflow-detail').getByTestId('workflow-run')
    const warned = runs.nth(1).getByTestId('step-progress-segment')
    await expect(warned).toHaveCount(4)
    await expect(warned.nth(0)).toHaveAttribute('data-state', 'warned')
    await expect(warned.nth(0)).toHaveAttribute('title', '1 · orders: Success, 1 warning')
    await expect(warned.nth(1)).toHaveAttribute('data-state', 'success')
    await expect(runs.nth(2).getByTestId('step-progress-segment').nth(0)).toHaveAttribute('data-state', 'success')
    const failed = runs.nth(0).getByTestId('step-progress-segment')
    await expect(failed.nth(0)).toHaveAttribute('data-state', 'warned')
    await expect(failed.nth(2)).toHaveAttribute('data-state', 'failed')
    await expect(failed.nth(3)).toHaveAttribute('data-state', 'skipped')
})

test('Run now clears the warned-steps badge: the queued run is the last run now', async ({ page }) => {
    await fakeWorkspaceApi(page)
    await page.goto('/workflows')
    const row = page.getByTestId('workflow-row').filter({ hasText: 'nightly_orders' })
    await expect(row.getByTestId('workflow-warned-steps')).toHaveCount(1)
    await row.getByTestId('workflow-run-now').click()
    // Before the list's next poll (every 4 s): the Console's own reset.
    await expect(row).toContainText('Pending', { timeout: 2000 })
    await expect(row.getByTestId('workflow-warned-steps')).toHaveCount(0, { timeout: 2000 })
})

test('the editor builds a step list and warns about double runs', async ({ page }) => {
    const api = await fakeWorkspaceApi(page)
    await page.goto('/workflows')
    await page.getByRole('button', { name: 'New workflow' }).click()

    const editor = page.getByTestId('workflow-editor')
    await editor.getByRole('textbox').first().fill('orders_daily')
    await expect(editor.getByTestId('workflow-slug')).toHaveValue('orders-daily')
    await editor.getByTestId('workflow-slug').fill('orders-every-day')
    await editor.getByPlaceholder('Empty = manual runs only').fill('0 7 * * *')

    const picker = editor.getByRole('combobox', { name: 'Add a step…' })
    for (const name of ['stg_orders', 'orders']) {
        await picker.click()
        await page.getByRole('option', { name, exact: true }).click()
    }
    const stepRows = editor.getByTestId('workflow-step')
    await expect(stepRows).toHaveCount(2)

    // orders has its own schedule; stg_orders is chained after orders.
    await expect(stepRows.nth(1)).toContainText('also runs on its own schedule “0 6 * * *”')
    await expect(stepRows.nth(0)).toContainText('also set to run after pipeline “orders” (step 2 here)')

    // A target already used is offered disabled. (Scrolled to first: the
    // steps' options make the form taller, and the list closes on a scroll.)
    await picker.scrollIntoViewIfNeeded()
    await picker.click()
    await expect(page.getByRole('option', { name: /^orders/ })).toHaveAttribute('aria-disabled', 'true')
    await page.keyboard.press('Escape')

    // Reorder: orders first.
    await stepRows.nth(1).getByRole('button', { name: 'Move up' }).click()
    await expect(stepRows.nth(0)).toContainText('orders')
    await expect(stepRows.nth(1)).toContainText('step 1 here')
    await shot(page, 'workflows-editor')

    // Created paused: on by default, switched off here.
    const enabled = editor.getByRole('switch', { name: 'Enabled' })
    await expect(enabled).toHaveAttribute('aria-checked', 'true')
    await enabled.click()

    await editor.getByRole('button', { name: 'Create workflow' }).click()
    const created = page.getByTestId('workflow-row').filter({ hasText: 'orders_daily' })
    await expect(created).toBeVisible()
    await expect(created.getByRole('switch')).toHaveAttribute('aria-checked', 'false')
    const sent = api.bodies['WorkflowService/CreateWorkflow']!.at(-1)!
    expect(sent).toMatchObject({
        name: 'orders_daily',
        displayName: 'orders_daily',
        slug: 'orders-every-day',
        schedule: '0 7 * * *',
        enabled: false,
        // Every step says all three failure options, defaults included.
        steps: [
            { kind: 'pipeline', retries: 0, retryDelaySeconds: 0, onFailure: 'stop' },
            { kind: 'transformation', retries: 0, retryDelaySeconds: 0, onFailure: 'stop' },
        ],
    })
})

test('server field errors land on their fields', async ({ page }) => {
    await fakeWorkspaceApi(page)
    await page.goto('/workflows')
    await page.getByRole('button', { name: 'New workflow' }).click()
    const editor = page.getByTestId('workflow-editor')
    const picker = editor.getByRole('combobox', { name: 'Add a step…' })
    await picker.click()
    await page.getByRole('option', { name: 'customers', exact: true }).click()

    // Duplicate name → AlreadyExists → under the name field.
    await editor.getByRole('textbox').first().fill('nightly_orders')
    await editor.getByRole('button', { name: 'Create workflow' }).click()
    await expect(editor).toContainText('a workflow named "nightly_orders" already exists')

    // A FieldViolation on steps[0].ref_id → under that step.
    await editor.getByRole('textbox').first().fill('invalid')
    await editor.getByRole('button', { name: 'Create workflow' }).click()
    await expect(editor.getByTestId('workflow-step').first()).toContainText('pipeline not found')
})

test('Run now queues a run and shows it pending', async ({ page }) => {
    const api = await fakeWorkspaceApi(page)
    await page.goto('/workflows')
    const row = page.getByTestId('workflow-row').filter({ hasText: 'adhoc_backfill' })
    await row.getByTestId('workflow-run-now').click()
    await expect(row).toContainText('Pending')
    expect(api.bodies['WorkflowService/TriggerWorkflow']!.at(-1)).toEqual({ id: BACKFILL })
})

for (const legacy of [false, true]) {
    test(`the enabled switch pauses a workflow${legacy ? ' (API without SetWorkflowEnabled)' : ''}`, async ({ page }) => {
        const api = await fakeWorkspaceApi(page, { legacyWorkflows: legacy })
        await page.goto('/workflows')
        const row = page.getByTestId('workflow-row').filter({ hasText: 'nightly_orders' })
        const toggle = row.getByRole('switch')
        await toggle.click()
        await expect(toggle).toHaveAttribute('aria-checked', 'false')
        // The switch flips optimistically; wait for the request(s) behind it.
        await expect.poll(() => api.bodies['WorkflowService/SetWorkflowEnabled']?.at(-1)).toEqual({ id: NIGHTLY })
        if (legacy) {
            // Fell back to the full-definition update, steps intact.
            await expect.poll(() => api.bodies['WorkflowService/UpdateWorkflow']?.length ?? 0).toBe(1)
            const sent = api.bodies['WorkflowService/UpdateWorkflow']!.at(-1)!
            expect(sent).toMatchObject({ id: NIGHTLY, name: 'nightly_orders' })
            expect((sent.steps as unknown[]).length).toBe(4)
        } else {
            expect(api.bodies['WorkflowService/UpdateWorkflow']).toBeUndefined()
        }
    })
}

test('a switch flipped on a workflow changed meanwhile is refused, says so, and works once reloaded', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { workflowChangedMeanwhile: true })
    await page.goto('/workflows')
    const row = page.getByTestId('workflow-row').filter({ hasText: 'nightly_orders' })
    const toggle = row.getByRole('switch')
    await toggle.click()
    // Sent against the version it listed; refused, rolled back, explained.
    await expect.poll(() => api.bodies['WorkflowService/SetWorkflowEnabled']?.at(-1)).toEqual({ id: NIGHTLY, expectedVersion: '5' })
    await expect(page.getByText('This was changed since it was loaded, so nothing was saved.')).toBeVisible()
    await expect(toggle).toHaveAttribute('aria-checked', 'true')
    // The list was read again: the next try is made against the new version.
    await expect.poll(() => api.bodies['WorkflowService/ListWorkflows']?.length ?? 0).toBeGreaterThan(1)
    await toggle.click()
    await expect.poll(() => api.bodies['WorkflowService/SetWorkflowEnabled']?.at(-1)).toEqual({ id: NIGHTLY, expectedVersion: '6' })
    await expect(toggle).toHaveAttribute('aria-checked', 'false')
})

test('the empty state explains workflows and offers to create one', async ({ page }) => {
    await fakeWorkspaceApi(page, { empty: true })
    await page.goto('/workflows')
    const empty = page.getByTestId('workflows-empty')
    await expect(empty).toContainText('A workflow runs your pipelines and transformations in a fixed order')
    await expect(empty.getByRole('button', { name: 'Create workflow' })).toBeVisible()
    await shot(page, 'workflows-empty')
})

test('a workspace-api without WorkflowService: a calm state, the rest of the app unaffected', async ({ page }) => {
    // Images roll independently: a new Console can meet a box older than workflow.v1.
    await fakeWorkspaceApi(page, { noWorkflowService: true })
    await page.goto(`/workflows?workflow=${NIGHTLY}`)

    const unavailable = page.getByTestId('workflows-unavailable')
    await expect(unavailable).toContainText('Workflows are not available on this workspace yet')
    // Not an error: no toast, no create affordance, no empty-state CTA.
    await expect(page.getByText('Could not load workflows')).toHaveCount(0)
    await expect(page.getByText('That workflow no longer exists.')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'New workflow' })).toHaveCount(0)
    await expect(page.getByTestId('workflows-empty')).toHaveCount(0)
    await shot(page, 'workflows-unavailable')

    // The other pages still work from the same session.
    await page.getByRole('link', { name: 'Pipelines' }).first().click()
    await expect(page).toHaveURL(/\/pipelines$/)
    await expect(page.getByText('raw_orders').first()).toBeVisible()
})

// --- Phase 2: failure options, cancel, attempts, links to a step's run --------

test("the editor sets a step's retries, delay and on-failure, checks them, and sends all of them", async ({ page }) => {
    const api = await fakeWorkspaceApi(page)
    await page.goto(`/workflows?workflow=${NIGHTLY}`)
    const detail = page.getByTestId('workflow-detail')
    // The detail names the options that are not the defaults.
    await expect(detail.getByTestId('workflow-step-options-summary')).toHaveText(['· continues on failure', '· 2 retries from 1m'])

    await detail.getByRole('button', { name: 'Edit' }).click()
    const editor = page.getByTestId('workflow-editor')
    const rows = editor.getByTestId('workflow-step')
    await expect(rows).toHaveCount(4)
    // The stored options, read back.
    await expect(rows.nth(2).getByTestId('workflow-step-retries')).toHaveValue('2')
    await expect(rows.nth(2).getByTestId('workflow-step-retry-delay')).toHaveValue('60')
    await expect(rows.nth(2)).toContainText('Waits 1m, 2m before the retries.')
    await expect(rows.nth(1)).toContainText('Later steps run anyway; the run still ends failed.')
    // No retries: the delay has nothing to wait for.
    await expect(rows.nth(0).getByTestId('workflow-step-retry-delay')).toBeDisabled()

    // Out of the server's bounds: said on the step, and nothing is sent.
    await rows.nth(0).getByTestId('workflow-step-retries').fill('9')
    await expect(rows.nth(0).getByTestId('workflow-step-options-error')).toHaveText('Retries must be a whole number from 0 to 5.')
    await expect(editor.getByRole('button', { name: 'Save changes' })).toBeDisabled()
    await rows.nth(0).getByTestId('workflow-step-retries').fill('1')
    await rows.nth(0).getByTestId('workflow-step-retry-delay').fill('4000')
    await expect(rows.nth(0).getByTestId('workflow-step-options-error')).toHaveText('The delay must be a whole number of seconds from 0 to 3600.')
    // Both out of bounds: both said, and each input is described by its own.
    await rows.nth(0).getByTestId('workflow-step-retries').fill('9')
    await expect(rows.nth(0).getByTestId('workflow-step-options-error')).toHaveText('Retries must be a whole number from 0 to 5. The delay must be a whole number of seconds from 0 to 3600.')
    await expect(rows.nth(0).getByTestId('workflow-step-retries')).toHaveAccessibleDescription('Retries must be a whole number from 0 to 5.')
    await expect(rows.nth(0).getByTestId('workflow-step-retry-delay')).toHaveAccessibleDescription('The delay must be a whole number of seconds from 0 to 3600.')
    await rows.nth(0).getByTestId('workflow-step-retries').fill('1')
    // Back to no retries with the delay still out of bounds: the disabled
    // delay goes back to none rather than blocking the save.
    await rows.nth(0).getByTestId('workflow-step-retries').fill('0')
    await expect(rows.nth(0).getByTestId('workflow-step-options-error')).toHaveCount(0)
    await expect(rows.nth(0).getByTestId('workflow-step-retry-delay')).toHaveValue('0')
    await expect(editor.getByRole('button', { name: 'Save changes' })).toBeEnabled()
    await rows.nth(0).getByTestId('workflow-step-retries').fill('1')
    await rows.nth(0).getByTestId('workflow-step-retry-delay').fill('90')
    await expect(rows.nth(0)).toContainText('Waits 1m 30s before the retries.')
    await rows.nth(3).getByTestId('workflow-step-on-failure').getByRole('radio', { name: 'Continue' }).click()
    await shot(page, 'workflows-editor-options')

    await editor.getByRole('button', { name: 'Save changes' }).click()
    await expect(editor).toHaveCount(0)
    const sent = api.bodies['WorkflowService/UpdateWorkflow']!.at(-1)!
    expect(sent.steps).toEqual([
        expect.objectContaining({ kind: 'pipeline', retries: 1, retryDelaySeconds: 90, onFailure: 'stop' }),
        expect.objectContaining({ kind: 'pipeline', retries: 0, retryDelaySeconds: 0, onFailure: 'continue' }),
        expect.objectContaining({ kind: 'transformation', retries: 2, retryDelaySeconds: 60, onFailure: 'stop' }),
        expect.objectContaining({ kind: 'transformation', retries: 0, retryDelaySeconds: 0, onFailure: 'continue' }),
    ])
})

test('a failed step says which attempt it ended on; a step without a run has no link to one', async ({ page }) => {
    await fakeWorkspaceApi(page)
    await page.goto(`/workflows?workflow=${NIGHTLY}`)
    const steps = page.getByTestId('workflow-detail').getByTestId('workflow-run').first().getByTestId('workflow-step-run')
    await expect(steps).toHaveCount(4)
    await expect(steps.nth(2).getByTestId('step-run-attempt')).toHaveText('attempt 3 of 3')
    // A first attempt of a step without retries says nothing about attempts.
    await expect(steps.nth(0).getByTestId('step-run-attempt')).toHaveCount(0)
    await expect(steps.nth(0).getByTestId('step-run-link')).toHaveText('Open pipeline run')
    await expect(steps.nth(2).getByTestId('step-run-link')).toHaveText('Open transformation run')
    // marts was skipped: no run, no link.
    await expect(steps.nth(3).getByTestId('step-run-link')).toHaveCount(0)
})

test('a cancelled run reads as cancelled, not failed, and says where it stopped', async ({ page }) => {
    await fakeWorkspaceApi(page)
    await page.goto(`/workflows?workflow=${NIGHTLY}`)
    const run = page.getByTestId('workflow-detail').locator('[data-testid="workflow-run"][data-status="cancelled"]')
    await expect(run).toHaveCount(1)
    await expect(run).toContainText('Cancelled')
    await expect(run).toContainText('Cancelled during step 2 · customers')
    await expect(run).not.toContainText('Failed')
    await expect(run.getByTestId('step-progress-segment').nth(1)).toHaveAttribute('data-state', 'cancelled')
    await expect(run.getByTestId('workflow-run-cancel')).toHaveCount(0)
})

test('cancelling a running run: Cancelling… until the worker stops it, then Cancelled', async ({ page }) => {
    const api = await fakeWorkspaceApi(page)
    await page.goto(`/workflows?workflow=${EVENTS}`)
    const run = page.getByTestId('workflow-detail').getByTestId('workflow-run').first()
    await expect(run).toContainText('Running step 1 · web_events')
    // The button names its run: several may be offered in the list.
    await expect(run.getByTestId('workflow-run-cancel')).toHaveAccessibleName(/^Cancel the run started /)

    // Asked first; keeping it running sends nothing.
    await run.getByTestId('workflow-run-cancel').click()
    await page.getByRole('button', { name: "Don't cancel" }).click()
    expect(api.bodies['WorkflowService/CancelWorkflowRun']).toBeUndefined()

    await run.getByTestId('workflow-run-cancel').click()
    await expect(page.getByText('The step that is running now is stopped')).toBeVisible()
    await page.getByRole('button', { name: 'Cancel run', exact: true }).last().click()
    expect(api.bodies['WorkflowService/CancelWorkflowRun']!.at(-1)).toEqual({ workflowId: EVENTS, runId: 'run-e-1' })
    await expect(run).toContainText('Cancelling…')
    await expect(run).toContainText('Cancelling — step 1 · web_events is being stopped')
    await expect(run.getByTestId('workflow-run-cancel')).toHaveCount(0)
    await shot(page, 'workflows-cancelling')

    // The next poll (every 4 s) finds it stopped.
    await expect(run).toContainText('Cancelled during step 1 · web_events', { timeout: 10_000 })
    const steps = run.getByTestId('workflow-step-run')
    await expect(steps.nth(0)).toContainText('Cancelled')
    await expect(steps.nth(1)).toContainText('Skipped')
    // The list row follows.
    await expect(page.getByTestId('workflow-row').filter({ hasText: 'hourly_events' })).toContainText('Cancelled', { timeout: 10_000 })
})

test('cancelling a queued run ends it at once', async ({ page }) => {
    const api = await fakeWorkspaceApi(page)
    await page.goto(`/workflows?workflow=${BACKFILL}`)
    const detail = page.getByTestId('workflow-detail')
    await detail.getByTestId('workflow-detail-run').click()
    const run = detail.getByTestId('workflow-run').first()
    await expect(run).toContainText('Pending')
    await run.getByTestId('workflow-run-cancel').click()
    await expect(page.getByText('The run has not started yet.')).toBeVisible()
    await page.getByRole('button', { name: 'Cancel run', exact: true }).last().click()
    await expect(run).toContainText('Cancelled before it started')
    await expect(page.getByText('Run cancelled')).toBeVisible()
    expect(api.bodies['WorkflowService/CancelWorkflowRun']!.at(-1)).toMatchObject({ workflowId: BACKFILL })
})

test('a cancel that comes too late says why and shows the run as it is', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { cancelTooLate: true })
    await page.goto(`/workflows?workflow=${EVENTS}`)
    const run = page.getByTestId('workflow-detail').getByTestId('workflow-run').first()
    await run.getByTestId('workflow-run-cancel').click()
    await page.getByRole('button', { name: 'Cancel run', exact: true }).last().click()
    await expect(page.getByText('workflow run run-e-1 has already finished (running)')).toBeVisible()
    // Read again rather than guessed.
    await expect.poll(() => api.bodies['WorkflowService/ListWorkflowRuns']?.length ?? 0).toBeGreaterThan(1)
})

// --- Follow-ups: attempts from the run, cancel from the row, overlapping polls --

test("a step run's attempts come from the run, and an older run that did not record them says the attempt alone", async ({ page }) => {
    await fakeWorkspaceApi(page)
    await page.goto(`/workflows?workflow=${NIGHTLY}`)
    const runs = page.getByTestId('workflow-detail').getByTestId('workflow-run')
    await expect(runs.first().getByTestId('workflow-step-run').nth(2).getByTestId('step-run-attempt')).toHaveText('attempt 3 of 3')
    // run-n-7 failed the same way, recorded before max_attempts: no "of".
    const older = runs.nth(6)
    await older.getByRole('button', { expanded: false }).click()
    await expect(older.getByTestId('workflow-step-run').nth(2).getByTestId('step-run-attempt')).toHaveText('attempt 3')
    await expect(older.getByTestId('workflow-step-run').nth(0).getByTestId('step-run-attempt')).toHaveCount(0)
})

test('the workflow row cancels its running run without opening it: Cancelling…, then Cancelled', async ({ page }) => {
    const api = await fakeWorkspaceApi(page)
    await page.goto('/workflows')
    const row = page.getByTestId('workflow-row').filter({ hasText: 'hourly_events' })
    // Only the workflow whose latest run is in flight offers it.
    await expect(page.getByTestId('workflow-row-cancel')).toHaveCount(1)

    await row.getByTestId('workflow-row-cancel').click()
    await expect(page.getByText('The step that is running now is stopped')).toBeVisible()
    await page.getByRole('button', { name: 'Cancel run', exact: true }).last().click()
    expect(api.bodies['WorkflowService/CancelWorkflowRun']!.at(-1)).toEqual({ workflowId: EVENTS, runId: 'run-e-1' })
    await expect(row).toContainText('Cancelling…')
    await expect(row.getByTestId('workflow-row-cancel')).toHaveCount(0)
    // The row did not open.
    await expect(page.getByTestId('workflow-detail')).toHaveCount(0)
    await shot(page, 'workflows-row-cancelling')
    // A poll finds it stopped.
    await expect(row).toContainText('Cancelled', { timeout: 10_000 })
})

test('the workflow row cancels a queued run at once', async ({ page }) => {
    await fakeWorkspaceApi(page)
    await page.goto('/workflows')
    const row = page.getByTestId('workflow-row').filter({ hasText: 'adhoc_backfill' })
    await row.getByTestId('workflow-run-now').click()
    await expect(row).toContainText('Pending')
    await row.getByTestId('workflow-row-cancel').click()
    await expect(page.getByText('The run has not started yet.')).toBeVisible()
    await page.getByRole('button', { name: 'Cancel run', exact: true }).last().click()
    await expect(row).toContainText('Cancelled')
    await expect(row.getByTestId('workflow-row-cancel')).toHaveCount(0)
})

test('a row cancel the API does not know hides every Cancel button', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { cancelUnimplemented: true })
    await page.goto('/workflows')
    const row = page.getByTestId('workflow-row').filter({ hasText: 'hourly_events' })
    await row.getByTestId('workflow-row-cancel').click()
    await page.getByRole('button', { name: 'Cancel run', exact: true }).last().click()
    await expect(row.getByTestId('workflow-row-cancel')).toHaveCount(0)
    expect(api.bodies['WorkflowService/CancelWorkflowRun']).toHaveLength(1)
    // The run list of the open row offers none either.
    await row.click()
    const run = page.getByTestId('workflow-detail').getByTestId('workflow-run').first()
    await expect(run).toContainText('Running step 1 · web_events')
    await expect(run.getByTestId('workflow-run-cancel')).toHaveCount(0)
})

test('an API that does not name the latest run offers no Cancel on the row', async ({ page }) => {
    await fakeWorkspaceApi(page, { noLastRunId: true })
    await page.goto('/workflows')
    await expect(page.getByTestId('workflow-row').filter({ hasText: 'hourly_events' })).toContainText('Running')
    await expect(page.getByTestId('workflow-row-cancel')).toHaveCount(0)
})

/**
 * A gate for FakeOptions.holdRead: once armed, holds the next call of one
 * read until released.
 */
function holdNext(rpc: string) {
    let release = () => {}
    const gate = new Promise<void>((r) => (release = r))
    let armed = false
    return {
        arm: () => (armed = true),
        release: () => release(),
        holdRead: (r: string) => {
            if (r !== rpc || !armed) return undefined
            armed = false
            return gate
        },
    }
}

/** Every call of a read is answered except the held one, or all are. */
const sent = (api: { bodies: Record<string, unknown[]> }, rpc: string) => api.bodies[rpc]?.length ?? 0

test('a poll of the runs sent before a cancel and answered after it does not bring the Cancel button back', async ({ page }) => {
    const rpc = 'WorkflowService/ListWorkflowRuns'
    const hold = holdNext(rpc)
    const api = await fakeWorkspaceApi(page, { holdRead: hold.holdRead })
    // The page's clock, so exactly one poll goes out.
    await page.clock.install()
    await page.goto(`/workflows?workflow=${EVENTS}`)
    const run = page.getByTestId('workflow-detail').getByTestId('workflow-run').first()
    await expect(run).toContainText('Running step 1 · web_events')
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 50))
    // The first poll (every 4 s) goes out and is held: read while the run was running.
    const before = sent(api, rpc)
    hold.arm()
    await page.clock.runFor(4_000)
    await expect.poll(() => sent(api, rpc)).toBe(before + 1)

    await run.getByTestId('workflow-run-cancel').click()
    await page.getByRole('button', { name: 'Cancel run', exact: true }).last().click()
    await expect(run).toContainText('Cancelling…')
    await expect.poll(() => api.answered[rpc] ?? 0).toBe(sent(api, rpc) - 1)

    // Its answer lands after the cancel's.
    hold.release()
    await expect.poll(() => api.answered[rpc] ?? 0).toBe(sent(api, rpc))
    // Let the page take the answer in (no timers: the clock is paused).
    for (let i = 0; i < 3; i++) await page.evaluate(() => 0)
    await expect(run.getByTestId('workflow-run-cancel')).toHaveCount(0)
    await expect(run).toContainText('Cancelling…')
    await expect(run).not.toContainText('Running step 1')
})

test('a poll of the list sent before a row cancel and answered after it does not bring the Cancel button back', async ({ page }) => {
    const rpc = 'WorkflowService/ListWorkflows'
    const hold = holdNext(rpc)
    const api = await fakeWorkspaceApi(page, { holdRead: hold.holdRead })
    await page.clock.install()
    await page.goto('/workflows')
    const row = page.getByTestId('workflow-row').filter({ hasText: 'hourly_events' })
    await expect(row.getByTestId('workflow-row-cancel')).toHaveCount(1)
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 50))
    await expect.poll(() => api.answered[rpc] ?? 0).toBe(sent(api, rpc))
    const before = sent(api, rpc)
    hold.arm()
    await page.clock.runFor(4_000)
    await expect.poll(() => sent(api, rpc)).toBe(before + 1)

    await row.getByTestId('workflow-row-cancel').click()
    await page.getByRole('button', { name: 'Cancel run', exact: true }).last().click()
    await expect(row).toContainText('Cancelling…')
    // The read after the cancel is in; the held poll is not.
    await expect.poll(() => sent(api, rpc)).toBeGreaterThan(before + 1)
    await expect.poll(() => api.answered[rpc] ?? 0).toBe(sent(api, rpc) - 1)

    hold.release()
    await expect.poll(() => api.answered[rpc] ?? 0).toBe(sent(api, rpc))
    for (let i = 0; i < 3; i++) await page.evaluate(() => 0)
    await expect(row.getByTestId('workflow-row-cancel')).toHaveCount(0)
    await expect(row).toContainText('Cancelling…')
})

test('a poll that lands while the row cancel is being confirmed does not lose its answer', async ({ page }) => {
    const rpc = 'WorkflowService/ListWorkflows'
    const hold = holdNext(rpc)
    const api = await fakeWorkspaceApi(page, { holdRead: hold.holdRead })
    await page.clock.install()
    await page.goto('/workflows')
    const row = page.getByTestId('workflow-row').filter({ hasText: 'hourly_events' })
    await expect(row.getByTestId('workflow-row-cancel')).toHaveAccessibleName('Cancel run: hourly_events')
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 50))

    await row.getByTestId('workflow-row-cancel').click()
    await expect(page.getByText('The step that is running now is stopped')).toBeVisible()
    // A poll answers while the confirm is open: every row object is replaced.
    const before = api.answered[rpc] ?? 0
    await page.clock.runFor(4_000)
    await expect.poll(() => api.answered[rpc] ?? 0).toBeGreaterThan(before)

    // The read after the cancel is held: what shows is the answer's doing.
    hold.arm()
    await page.getByRole('button', { name: 'Cancel run', exact: true }).last().click()
    await expect(row).toContainText('Cancelling…')
    await expect(row.getByTestId('workflow-row-cancel')).toHaveCount(0)
    hold.release()
})

test('the on-failure choice is a labelled radio group that moves with the arrow keys', async ({ page }) => {
    await fakeWorkspaceApi(page)
    await page.goto(`/workflows?workflow=${NIGHTLY}`)
    await page.getByTestId('workflow-detail').getByRole('button', { name: 'Edit' }).click()
    const step = page.getByTestId('workflow-editor').getByTestId('workflow-step').nth(0)
    const group = step.getByRole('radiogroup', { name: 'On failure' })
    await expect(group).toBeVisible()
    const stop = group.getByRole('radio', { name: 'Stop the run' })
    const cont = group.getByRole('radio', { name: 'Continue' })
    await expect(stop).toHaveAttribute('aria-checked', 'true')
    await expect(cont).toHaveAttribute('aria-checked', 'false')
    // One tab stop: the selected segment.
    await expect(stop).toHaveAttribute('tabindex', '0')
    await expect(cont).toHaveAttribute('tabindex', '-1')
    await stop.focus()
    await page.keyboard.press('ArrowRight')
    await expect(cont).toHaveAttribute('aria-checked', 'true')
    await expect(cont).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await expect(stop).toHaveAttribute('aria-checked', 'true')

    // An options error is tied to the input it is about.
    const retries = step.getByTestId('workflow-step-retries')
    await retries.fill('9')
    await expect(retries).toHaveAttribute('aria-invalid', 'true')
    const describedBy = await retries.getAttribute('aria-describedby')
    expect(describedBy).toBeTruthy()
    await expect(page.locator(`[id="${describedBy}"]`)).toHaveText('Retries must be a whole number from 0 to 5.')
    await retries.fill('1')
    await expect(retries).not.toHaveAttribute('aria-describedby', /.+/)
})
