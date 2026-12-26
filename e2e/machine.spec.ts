/**
 * The Machine page against a faked workspace API (./fixtures/workspaceApi):
 * backups, the nightly jobs, the applications that need a look, memory and
 * disk with a part that is unknown, and the calm state of an API that does
 * not serve machine.v1.
 */

import { test, expect } from '@playwright/test'
import { MACHINE_STATUS, fakeWorkspaceApi } from './fixtures/workspaceApi'

test('shows backups, jobs, applications that need a look, and memory and disk', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { machine: MACHINE_STATUS })
    await page.goto('/overview')
    await page.getByRole('link', { name: 'Machine' }).click()
    await expect(page).toHaveURL(/\/machine$/)

    const attention = page.getByTestId('machine-attention')
    await expect(attention).toContainText('the last box-backup run failed')
    await expect(attention).toContainText('the disk is 93% full')

    await expect(page.getByTestId('machine-backup-count')).toHaveText('7')
    await expect(page.getByTestId('machine-backup-size')).toHaveText('20 MB')
    await expect(page.getByTestId('machine-backups')).toContainText('3 files')

    await expect(page.getByTestId('machine-job-box-backup')).toContainText('Last run failed')
    await expect(page.getByTestId('machine-job-iceberg-maintenance')).toContainText('OK')

    const apps = page.getByTestId('machine-apps')
    await expect(page.getByTestId('machine-pinned')).toHaveText('0123456')
    await expect(apps).toContainText('1 of 2 applications are not synced and healthy')
    await expect(page.getByTestId('machine-app-dlt')).toContainText('OutOfSync')
    await expect(page.getByTestId('machine-app-dlt')).toContainText('one or more objects failed to apply')
    await expect(page.getByTestId('machine-app-workspace-api')).toHaveCount(0)

    // Memory could not be read: it says why instead of a meter.
    await expect(page.getByTestId('machine-memory')).toContainText('Unknown: not permitted to read it')
    await expect(page.getByTestId('machine-memory').getByRole('meter')).toHaveCount(0)
    const disk = page.getByTestId('machine-disk').getByRole('meter')
    await expect(disk).toHaveAttribute('aria-valuenow', '93')
    await expect(page.getByTestId('machine-disk')).toContainText('2.8 GB free')

    await page.getByTestId('machine-refresh').click()
    await expect.poll(() => api.calls.filter((c) => c === 'MachineService/GetMachineStatus').length).toBe(2)
})

test('in Czech', async ({ page }) => {
    // After the fake: its session seeding sets the locale too.
    await fakeWorkspaceApi(page, { machine: MACHINE_STATUS })
    await page.addInitScript(() => localStorage.setItem('ft_locale', 'cs'))
    await page.goto('/machine')
    await expect(page.getByRole('heading', { name: 'Stroj', exact: true })).toBeVisible()
    await expect(page.getByTestId('machine-job-box-backup')).toContainText('Poslední běh selhal')
    await expect(page.getByTestId('machine-memory')).toContainText('Neznámé: chybí oprávnění ke čtení')
})

test('an API without machine status gets a calm notice', async ({ page }) => {
    await fakeWorkspaceApi(page)
    await page.goto('/machine')
    await expect(page.getByTestId('machine-unavailable')).toBeVisible()
    await expect(page.getByTestId('machine-refresh')).toHaveCount(0)
})
