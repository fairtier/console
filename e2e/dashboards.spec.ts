/**
 * The dashboard editor after a save, against a faked workspace API
 * (./fixtures/workspaceApi): the strip says what Rill did with the file —
 * loaded, rejected with Rill's own path:line message, or just "Saved" from an
 * API that cannot tell.
 */

import { test, expect, type Page } from '@playwright/test'
import { PUT_COMMIT, fakeWorkspaceApi } from './fixtures/workspaceApi'

const PATH = 'metrics/orders.yaml'
const FILES = { [PATH]: 'version: 1\ntype: metrics_view\nmodel: orders\nmeasures:\n  - name: total\n' }
const OTHER = 'dashboards/orders.yaml'

async function editAndSave(page: Page) {
    await page.goto('/rill')
    await page.getByRole('button', { name: 'orders.yaml', exact: true }).click()
    const editor = page.locator('.cm-content')
    await expect(editor).toContainText('metrics_view')
    await editor.click()
    await page.keyboard.press('ControlOrMeta+End')
    await page.keyboard.type('    expression: count(*)\n')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
}

test('a save Rill loads says so', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, {
        rillFiles: FILES,
        changeStatus: [{ state: 'CHANGE_STATE_PENDING_SYNC' }, { state: 'CHANGE_STATE_LOADED' }],
    })
    await editAndSave(page)

    const strip = page.getByTestId('rill-save-status')
    await expect(strip).toHaveAttribute('data-state', 'loaded')
    await expect(strip).toContainText('Saved, and Rill loaded it.')
    // No "Rill reloads it" toast promising what nobody checked.
    await expect(page.getByText('Rill reloads it within a minute')).toHaveCount(0)

    const ask = api.bodies['DashboardService/GetChangeStatus']![0]!
    expect(ask).toMatchObject({ commitSha: PUT_COMMIT, files: [{ path: PATH, sha: 'e2e-sha' }], target: 'TARGET_EDITOR', waitSeconds: 20 })
    expect(api.bodies['DashboardService/GetChangeStatus']!.length).toBe(2)
})

test('a rejection shows Rill’s message at its line, and the next edit clears it', async ({ page }) => {
    await fakeWorkspaceApi(page, {
        rillFiles: FILES,
        changeStatus: [
            {
                state: 'CHANGE_STATE_REJECTED',
                problems: [{ path: PATH, line: 3, message: 'model "orders" not found <b>here</b>' }],
                affected: [
                    { kind: 'rill.runtime.v1.MetricsView', name: 'orders', path: PATH, state: 'CHANGE_STATE_REJECTED', own: true },
                    { kind: 'rill.runtime.v1.Explore', name: 'orders_explore', path: 'dashboards/orders.yaml', state: 'CHANGE_STATE_REJECTED' },
                ],
            },
        ],
    })
    await editAndSave(page)

    const strip = page.getByTestId('rill-save-status')
    await expect(strip).toHaveAttribute('data-state', 'rejected')
    await expect(strip).toContainText('Saved, but Rill rejected it.')
    // Rill's words as text: the markup in the message is not rendered.
    await expect(page.getByTestId('rill-save-problems')).toContainText(`${PATH}:3 model "orders" not found <b>here</b>`)
    await expect(page.getByTestId('rill-save-affected')).toContainText('orders_explore (Explore: rejected)')
    await expect(page.getByTestId('rill-save-affected')).not.toContainText('MetricsView')

    // The reported line is marked in the open file.
    const marked = page.locator('.cm-rill-problem-line')
    await expect(marked).toHaveCount(1)
    await expect(marked).toHaveText('model: orders')

    await marked.click()
    await page.keyboard.type('x')
    await expect(strip).toHaveCount(0)
    await expect(marked).toHaveCount(0)
})

test('an API without the check says only that it saved', async ({ page }) => {
    await fakeWorkspaceApi(page, { rillFiles: FILES, changeStatus: 'unimplemented' })
    await editAndSave(page)

    const strip = page.getByTestId('rill-save-status')
    await expect(strip).toHaveAttribute('data-state', 'saved')
    await expect(strip).toHaveText('Saved.')
})

test('Rill that is not configured is reported at once, with the server’s reason', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, {
        rillFiles: FILES,
        changeStatus: [{ state: 'CHANGE_STATE_UNAVAILABLE', unavailableReason: 'UNAVAILABLE_REASON_NOT_CONFIGURED', detail: 'No Rill address is configured.' }],
    })
    await editAndSave(page)

    const strip = page.getByTestId('rill-save-status')
    await expect(strip).toHaveAttribute('data-state', 'unchecked')
    await expect(strip).toContainText('couldn’t check whether Rill loaded it')
    await expect(strip).toContainText('No Rill address is configured.')
    expect(api.bodies['DashboardService/GetChangeStatus']!.length).toBe(1)
})

test('errors a dependent already had show as such under a load, unmarked', async ({ page }) => {
    await fakeWorkspaceApi(page, {
        rillFiles: FILES,
        changeStatus: [
            {
                state: 'CHANGE_STATE_LOADED',
                problems: [{ path: OTHER, line: 2, message: 'measure "old" not found', resourceKind: 'rill.runtime.v1.Explore', resourceName: 'orders_explore', preExisting: true }],
                affected: [
                    { kind: 'rill.runtime.v1.MetricsView', name: 'orders', path: PATH, state: 'CHANGE_STATE_LOADED', own: true },
                    { kind: 'rill.runtime.v1.Explore', name: 'orders_explore', path: OTHER, state: 'CHANGE_STATE_REJECTED', preExisting: true },
                ],
            },
        ],
    })
    await editAndSave(page)

    const strip = page.getByTestId('rill-save-status')
    await expect(strip).toHaveAttribute('data-state', 'loaded')
    await expect(strip).toContainText('Saved, and Rill loaded it.')
    const before = page.getByTestId('rill-save-preexisting')
    await expect(before).toContainText('Already broken before this save')
    await expect(before).toContainText('orders_explore (Explore)')
    await expect(before).toContainText(`${OTHER}:2 measure "old" not found`)
    await expect(page.getByTestId('rill-save-problems')).toHaveCount(0)
    await expect(page.getByTestId('rill-save-affected')).toHaveCount(0)
    await expect(page.locator('.cm-rill-problem-line')).toHaveCount(0)
})

test('text typed while a save is in flight stays unsaved, and saves next time', async ({ page }) => {
    let release: () => void = () => {}
    const api = await fakeWorkspaceApi(page, { rillFiles: FILES, putFileGate: new Promise<void>((r) => (release = r)) })
    await editAndSave(page)
    await expect.poll(() => api.bodies['BoxRepoService/PutFile']?.length ?? 0).toBe(1)

    await page.locator('.cm-content').click()
    await page.keyboard.press('ControlOrMeta+End')
    await page.keyboard.type('    format_preset: humanize\n')
    release()
    const save = page.getByRole('button', { name: 'Save', exact: true })
    await expect(page.getByTestId('rill-save-status')).toHaveAttribute('data-state', 'loaded')
    await expect(save).toBeEnabled()

    await save.click()
    await expect.poll(() => api.bodies['BoxRepoService/PutFile']?.length ?? 0).toBe(2)
    const second = api.bodies['BoxRepoService/PutFile']![1]!
    expect(second.content).toContain('format_preset: humanize')
    // Guarded by the blob the first save wrote, so it is not a conflict.
    expect(second.sha).toBe('e2e-sha')
    await expect(save).toBeDisabled()
})

test('switching tabs and reloading do not mark a file unsaved', async ({ page }) => {
    await fakeWorkspaceApi(page, { rillFiles: { ...FILES, [OTHER]: 'type: explore\nmetrics_view: orders\n' } })
    await page.goto('/rill')
    const save = page.getByRole('button', { name: 'Save', exact: true })
    await page.getByRole('button', { name: 'orders.yaml', exact: true }).first().click()
    await expect(page.locator('.cm-content')).toContainText('metrics_view')
    await page.getByRole('button', { name: 'orders.yaml', exact: true }).last().click()
    await expect(page.locator('.cm-content')).toContainText('type: explore')
    await expect(save).toBeDisabled()

    await page.getByText(PATH, { exact: true }).click()
    await expect(page.locator('.cm-content')).toContainText('type: metrics_view')
    await expect(save).toBeDisabled()

    await page.getByRole('button', { name: 'Reload', exact: true }).click()
    await expect(page.locator('.cm-content')).toContainText('type: metrics_view')
    await expect(save).toBeDisabled()
})

test('undo right after a tab switch does not bring the other file’s text in', async ({ page }) => {
    await fakeWorkspaceApi(page, { rillFiles: { ...FILES, [OTHER]: 'type: explore\nmetrics_view: orders\n' } })
    await page.goto('/rill')
    const save = page.getByRole('button', { name: 'Save', exact: true })
    const editor = page.locator('.cm-content')
    await page.getByRole('button', { name: 'orders.yaml', exact: true }).first().click()
    await expect(editor).toContainText('metrics_view')
    await editor.click()
    await page.keyboard.press('ControlOrMeta+End')
    await page.keyboard.type('# mine')

    await page.getByRole('button', { name: 'orders.yaml', exact: true }).last().click()
    await expect(editor).toContainText('type: explore')
    await editor.click()
    await page.keyboard.press('ControlOrMeta+z')
    await expect(editor).toContainText('type: explore')
    await expect(editor).not.toContainText('measures')
    await expect(save).toBeDisabled()

    // Each file keeps its own history: back on the first, undo takes the typing out.
    await page.getByText(PATH, { exact: true }).click()
    await expect(editor).toContainText('# mine')
    await editor.click()
    await page.keyboard.press('ControlOrMeta+z')
    await expect(editor).not.toContainText('# mine')
})
