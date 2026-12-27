/**
 * Activity: the workspace's audit trail (audit.v1 ListAuditEvents) against a
 * faked workspace API (./fixtures/workspaceApi): the page with its filters
 * and paging, what a member sees, a refused list, and the Activity sections
 * beside a pipeline, a transformation, a workflow, a connection, a warehouse
 * and a token.
 */

import { test, expect, type Page } from '@playwright/test'
import { AUDIT_COMMIT, ME, NIGHTLY, PIPELINES, TRANSFORMATIONS, auditEvents, fakeWorkspaceApi } from './fixtures/workspaceApi'

const ORDERS = String(PIPELINES[0]!.id)

function listBodies(api: { bodies: Record<string, Record<string, unknown>[]> }) {
    return api.bodies['AuditService/ListAuditEvents'] ?? []
}

async function openActivity(page: Page) {
    await page.goto('/overview')
    await page.getByRole('link', { name: 'Activity' }).click()
    await expect(page).toHaveURL(/\/activity$/)
}

test('an administrator sees every event, newest first, and pages through the trail', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { audit: true, admin: true })
    await openActivity(page)

    const rows = page.getByTestId('activity-list').getByTestId('activity-event')
    await expect(rows).toHaveCount(50)
    await expect(page.getByTestId('activity-member-note')).toHaveCount(0)

    const first = rows.first()
    await expect(first.getByTestId('activity-actor')).toHaveText('Test User')
    await expect(first.getByTestId('activity-what')).toHaveText('Updated')
    await expect(first).toContainText('Pipeline')
    await expect(first.getByTestId('activity-outcome')).toHaveText('Done')
    // Someone else's credential change is an administrator's to see.
    await expect(page.locator('[data-event-id="ev-009"]')).toHaveCount(1)
    // An agent's tool call says which tool.
    await expect(page.locator('[data-event-id="ev-003"]').getByTestId('activity-what')).toHaveText('Agent called run_query')
    // An unfinished change is not called done.
    await expect(page.locator('[data-event-id="ev-011"]').getByTestId('activity-outcome')).toHaveText('Unknown')

    await page.getByTestId('activity-load-more').click()
    await expect(rows).toHaveCount(66)
    await expect(page.getByTestId('activity-load-more')).toHaveCount(0)
    expect(listBodies(api).at(-1)?.pageToken).toBeTruthy()
})

test('details carry field names and never a value; a git edit lists its commits', async ({ page }) => {
    await fakeWorkspaceApi(page, { audit: true, admin: true })
    await page.goto('/activity')

    const change = page.locator('[data-event-id="ev-001"]')
    await change.getByTestId('activity-what').click()
    const detail = change.getByTestId('activity-detail')
    await expect(detail).toContainText('display_name, schedule, source_credentials')
    await expect(detail.getByTestId('activity-secrets')).toContainText('source_credentials')
    await expect(detail.getByTestId('activity-secrets')).toContainText('name only, value not recorded')
    await expect(detail).toContainText('3 → 4')
    await expect(detail.getByTestId('activity-commit')).toHaveText(AUDIT_COMMIT.slice(0, 8))
    await expect(detail.getByTestId('activity-commit')).toHaveAttribute('data-sha', AUDIT_COMMIT)
    // The workspace does not say where its git is: the sha, with a copy button.
    await expect(detail.getByTestId('commit-link')).toHaveCount(0)

    const adopt = page.locator('[data-event-id="ev-002"]')
    await expect(adopt).toContainText('Taken in from git')
    await expect(adopt).toContainText('git')
    await adopt.getByTestId('activity-what').click()
    await expect(adopt.getByTestId('activity-commit')).toHaveCount(2)
    await expect(adopt.getByTestId('activity-commits')).toContainText('1 more')
    await expect(adopt.getByTestId('activity-detail')).toContainText('Dana Developer <dana@example.com>')
    // Who pushed is the account Gitea names, not the commit's claim.
    await expect(adopt.getByTestId('activity-detail')).toContainText('Pushed by')
    await expect(adopt.getByTestId('activity-detail')).toContainText('mallory')
    // Every push of the commit, a repeat by someone else too.
    await expect(adopt.getByTestId('activity-detail')).toContainText('Every push')
    await expect(adopt.getByTestId('activity-detail')).toContainText('erin → main')
    await expect(adopt.getByTestId('activity-detail')).toContainText('pipelines:pipelines/orders.yaml')

    // A statement is its kind and size.
    const sql = page.locator('[data-event-id="ev-010"]')
    await sql.getByTestId('activity-what').click()
    await expect(sql.getByTestId('activity-detail')).toContainText('CREATE · 1.5 KB')

    // The resource links to the pipeline's own row.
    await change.getByTestId('activity-resource-link').click()
    await expect(page).toHaveURL(new RegExp(`/pipelines\\?pipeline=${ORDERS}$`))
})

test("a commit links to its page in the workspace's git when the workspace says where that is", async ({ page }) => {
    await fakeWorkspaceApi(page, { audit: true, admin: true, gitWeb: { url: 'https://git.example.com/', owner: 'owner' } })
    await page.goto('/activity')

    // A change made through the API: its commit is in the repository of the
    // file it wrote.
    const change = page.locator('[data-event-id="ev-001"]')
    await change.getByTestId('activity-what').click()
    await expect(change.getByTestId('commit-link')).toHaveText(AUDIT_COMMIT.slice(0, 8))
    await expect(change.getByTestId('commit-link')).toHaveAttribute('href', `https://git.example.com/owner/pipelines/commit/${AUDIT_COMMIT}`)

    // A git edit's commits are all in its one file's repository.
    const adopt = page.locator('[data-event-id="ev-002"]')
    await adopt.getByTestId('activity-what').click()
    const links = adopt.getByTestId('commit-link')
    await expect(links).toHaveCount(2)
    await expect(links.first()).toHaveAttribute('href', 'https://git.example.com/owner/pipelines/commit/89abcdef0123456789abcdef0123456789abcdef')
    await expect(links.first()).toHaveAttribute('target', '_blank')
})

test("a pipeline's section shows its own events, not those of another pipeline under its slug", async ({ page }) => {
    const events = auditEvents()
    const ev1 = events.find((e) => e.id === 'ev-001')!
    // A pipeline created later under the same slug, and an edit git made to
    // the file before the workspace took it in (no uid at all).
    events.unshift(
        { ...ev1, id: 'ev-new', resource: { kind: 'pipeline', name: 'orders', uid: 'another-pipeline' } },
        { ...ev1, id: 'ev-nouid', resource: { kind: 'pipeline', name: 'orders', uid: '' } },
    )
    await fakeWorkspaceApi(page, { audit: events, admin: true })
    await page.goto(`/pipelines?pipeline=${ORDERS}`)

    const feed = page.getByTestId('pipeline-runs').getByTestId('activity-feed')
    await expect(feed.locator('[data-event-id="ev-nouid"]')).toHaveCount(1)
    await expect(feed.locator('[data-event-id="ev-001"]')).toHaveCount(1)
    await expect(feed.locator('[data-event-id="ev-new"]')).toHaveCount(0)
})

test('filters travel in the URL and reach the request', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { audit: true, admin: true })
    await page.goto('/activity?kind=pipeline&resource=orders')

    const rows = page.getByTestId('activity-list').getByTestId('activity-event')
    await expect(rows).toHaveCount(2)
    expect(listBodies(api).at(-1)).toMatchObject({ resourceKind: 'pipeline', resourceName: 'orders' })
    await expect(page.getByTestId('activity-filter-resource')).toHaveValue('orders')

    // Clear, then narrow by who: a click on a person filters to them.
    await page.getByTestId('activity-clear').first().click()
    await expect(page).toHaveURL(/\/activity$/)
    await page.locator('[data-event-id="ev-005"]').getByTestId('activity-actor').click()
    await expect(page).toHaveURL(/actor=u-bob/)
    await expect(rows).toHaveCount(2)
    expect(listBodies(api).at(-1)).toMatchObject({ actorId: 'u-bob' })

    // A credential, typed.
    await page.getByTestId('activity-clear').first().click()
    await page.getByTestId('activity-filter-credential').fill('tok-1')
    await page.getByTestId('activity-filter-credential').press('Enter')
    await expect(page).toHaveURL(/credential=tok-1/)
    await expect(rows).toHaveCount(1)
    expect(listBodies(api).at(-1)).toMatchObject({ credentialId: 'tok-1' })

    // A time window is sent as since.
    await page.goto('/activity?range=24h')
    await expect(rows).toHaveCount(19)
    const since = String(listBodies(api).at(-1)?.since ?? '')
    expect(Date.now() - new Date(since).getTime()).toBeGreaterThan(23 * 3_600_000)

    // The type is a category; the outcome is matched among what was read.
    await page.goto('/activity?category=credential')
    await expect(rows).toHaveCount(2)
    expect(listBodies(api).at(-1)?.categories).toEqual(['credential'])
    await page.goto('/activity?outcome=denied')
    await expect(rows).toHaveCount(1)
    await expect(rows.first()).toHaveAttribute('data-outcome', 'denied')
    await expect(page.getByText('Outcome is matched among the events read so far.')).toBeVisible()
    expect('outcome' in (listBodies(api).at(-1) ?? {})).toBe(false)

    // Nothing matches: say so, and offer the way back.
    await page.goto('/activity?resource=nothing-here')
    await expect(page.getByTestId('activity-empty')).toContainText('No events match these filters.')
})

test('a member sees the changes and their own events, and is told so', async ({ page }) => {
    await fakeWorkspaceApi(page, { audit: true, mcp: true })
    await page.goto('/activity')

    await expect(page.getByTestId('activity-member-note')).toContainText('Administrators see everything.')
    await expect(page.locator('[data-event-id="ev-001"]')).toHaveCount(1)
    // Their own agent read and token: theirs to see.
    await expect(page.locator('[data-event-id="ev-003"]')).toHaveCount(1)
    await expect(page.locator('[data-event-id="ev-008"]')).toHaveCount(1)
    // Someone else's credential change is not.
    await expect(page.locator('[data-event-id="ev-009"]')).toHaveCount(0)
    expect(ME).toBe('customer-acme/e2e')
})

test('a refused list is a calm state, never a broken page', async ({ page }) => {
    await fakeWorkspaceApi(page, { audit: 'denied' })
    await page.goto('/activity')
    await expect(page.getByTestId('activity-refused')).toHaveAttribute('data-refusal', 'denied')
    await expect(page.getByTestId('activity-refused')).toContainText("You can't see this workspace's activity.")
    await expect(page.getByTestId('activity-retry')).toHaveCount(0)
})

test('a member directory that could not be asked offers to try again', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { audit: 'unavailable' })
    await page.goto('/activity')
    await expect(page.getByTestId('activity-refused')).toHaveAttribute('data-refusal', 'unavailable')
    const before = listBodies(api).length
    await page.getByTestId('activity-retry').click()
    await expect.poll(() => listBodies(api).length).toBe(before + 1)
})

test('an API older than the trail says so, and the sections beside resources stay away', async ({ page }) => {
    await fakeWorkspaceApi(page)
    await page.goto('/activity')
    await expect(page.getByTestId('activity-refused')).toHaveAttribute('data-refusal', 'unserved')

    await page.goto(`/pipelines?pipeline=${ORDERS}`)
    await expect(page.getByTestId('pipeline-runs')).toBeVisible()
    await expect(page.getByTestId('activity-feed')).toHaveCount(0)

    // Nor do the clock buttons beside a connection or a warehouse, which
    // would open nothing.
    await page.goto('/integrations')
    await expect(page.getByTestId('connection-row').first()).toBeVisible()
    await expect(page.getByTestId('connection-activity-toggle')).toHaveCount(0)
    await page.goto('/catalog')
    await expect(page.getByTestId('warehouse-row').first()).toBeVisible()
    await expect(page.getByTestId('warehouse-activity-toggle')).toHaveCount(0)
})

test('without the trail, a token has no clock button', async ({ page }) => {
    await fakeWorkspaceApi(page, { mcp: true, admin: true })
    await page.goto('/agents')
    await expect(page.getByTestId('agents-token-row').first()).toBeVisible()
    await expect(page.getByTestId('token-activity-toggle')).toHaveCount(0)
})

test('a pipeline, a transformation and a workflow show their own activity', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { audit: true, admin: true })

    await page.goto(`/pipelines?pipeline=${ORDERS}`)
    const feed = page.getByTestId('pipeline-runs').getByTestId('activity-feed')
    await expect(feed.getByTestId('activity-event')).toHaveCount(2)
    // Its changes only: an agent's reads of it would push them out.
    expect(listBodies(api).at(-1)).toMatchObject({ resourceKind: 'pipeline', resourceName: 'orders', pageSize: 5, categories: ['change', 'system'] })
    await feed.getByTestId('activity-feed-all').click()
    await expect(page).toHaveURL(/\/activity\?kind=pipeline&resource=orders$/)
    await expect(page.getByTestId('activity-list').getByTestId('activity-event')).toHaveCount(2)

    await page.goto(`/transformations?transformation=${String(TRANSFORMATIONS[0]!.id)}`)
    const trFeed = page.getByTestId('transformation-runs').getByTestId('activity-feed')
    await expect(trFeed.getByTestId('activity-event')).toHaveCount(1)
    await expect(trFeed).toContainText('Run started')

    await page.goto(`/workflows?workflow=${NIGHTLY}`)
    const wfFeed = page.getByTestId('workflow-detail').getByTestId('activity-feed')
    await expect(wfFeed.getByTestId('activity-event')).toHaveCount(1)
    await expect(wfFeed.getByTestId('activity-outcome')).toHaveText('Denied')
    expect(listBodies(api).at(-1)).toMatchObject({ resourceKind: 'workflow', resourceName: 'nightly_orders' })
})

test('a connection and a warehouse show their activity under their row', async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { audit: true, admin: true })

    await page.goto('/integrations')
    const conn = page.getByTestId('connection-row').first()
    await conn.getByTestId('connection-activity-toggle').click()
    await expect(conn.getByTestId('activity-feed').getByTestId('activity-event')).toHaveCount(1)
    expect(listBodies(api).at(-1)).toMatchObject({ resourceKind: 'connection', resourceName: 'finance-example-com' })
    await conn.getByTestId('connection-activity-toggle').click()
    await expect(conn.getByTestId('activity-feed')).toHaveCount(0)

    await page.goto('/catalog')
    const sales = page.getByTestId('warehouse-row').filter({ hasText: 'Sales team' })
    await sales.getByTestId('warehouse-activity-toggle').click()
    await expect(sales.getByTestId('activity-feed').getByTestId('activity-outcome')).toHaveText('Conflict')
    expect(listBodies(api).at(-1)).toMatchObject({ resourceKind: 'warehouse', resourceName: 'sales' })
})

test("a token's events show beside it", async ({ page }) => {
    const api = await fakeWorkspaceApi(page, { audit: true, mcp: true, admin: true })
    await page.goto('/agents')

    const row = page.getByTestId('agents-token-row').filter({ hasText: 'laptop claude code' })
    await row.getByTestId('token-activity-toggle').click()
    const feed = row.getByTestId('activity-feed')
    await expect(feed.getByTestId('activity-event')).toHaveCount(1)
    await expect(feed).toContainText('Agent called run_query')
    expect(listBodies(api).at(-1)).toMatchObject({ credentialId: 'tok-1' })
    // Every category: its reads too (an empty list is not sent).
    expect(listBodies(api).at(-1)?.categories ?? []).toEqual([])

    // The administrator's list of everyone's tokens has the same.
    const bob = page.getByTestId('agents-workspace-token-row').filter({ hasText: "bob's notebook" })
    await bob.getByTestId('token-activity-toggle').click()
    await expect(bob.getByTestId('activity-feed').getByTestId('activity-event')).toHaveCount(1)
    expect(listBodies(api).at(-1)).toMatchObject({ credentialId: 'tok-b1' })
    // Beside a token, each event says what it changed.
    await expect(bob.getByTestId('activity-feed')).toContainText('nightly_orders')
    await bob.getByTestId('activity-feed-all').click()
    await expect(page).toHaveURL(/\/activity\?credential=tok-b1$/)
})
