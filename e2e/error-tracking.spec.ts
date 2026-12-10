/**
 * What an error report says about the person who hit the error. The SDK
 * collects more by default than it used to, and a default can change again in
 * an upgrade, so this reads a real report off the wire instead of trusting the
 * options in src/lib/sentry.ts.
 *
 * The suite's server has no DSN (reporting is off there); this spec supplies
 * one through /config.json and answers the ingest endpoint itself.
 */

import { test, expect } from '@playwright/test'

const INGEST = 'http://localhost:9097'

test('an error report carries no personal data or credentials', async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'session', value: 'cookie-value', url: baseURL! }])

    await page.route('**/config.json', async (route) => {
        const config = await (await route.fetch()).json()
        await route.fulfill({ json: { ...config, sentryDsn: `${INGEST.replace('//', '//key@')}/1` } })
    })
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
    await page.route('http://localhost:9098/**', (route) =>
        route.fulfill({ status: 500, headers: cors, body: 'response-body-value' }),
    )
    const envelopes: string[] = []
    await page.route(`${INGEST}/**`, (route) => {
        envelopes.push(route.request().postData() ?? '')
        return route.fulfill({ headers: cors, json: {} })
    })

    // The sign-in redirect is the URL with the most to lose.
    await page.goto('/callback?code=code-value&state=state-value')
    // Reporting starts after /config.json, which the load event does not wait for.
    await expect(page.getByRole('button')).toBeVisible()
    await page.evaluate(async () => {
        await fetch('http://localhost:9098/rpc?token=token-value', {
            method: 'POST',
            headers: { Authorization: 'Bearer header-value' },
            body: 'request-body-value',
        })
        setTimeout(() => {
            throw new Error('FT e2e: uncaught error')
        })
    })

    const report = () => envelopes.find((e) => e.includes('FT e2e: uncaught error')) ?? ''
    await expect.poll(report).not.toBe('')

    // The report is a useful one: the failed call is in its breadcrumbs.
    expect(report()).toContain('http://localhost:9098/rpc')
    // The receiving side is told not to infer the reporter's address.
    expect(report()).toContain('"infer_ip":"never"')
    for (const envelope of envelopes) {
        expect(envelope).not.toContain('ip_address')
        expect(envelope).not.toMatch(/"user":/)
        expect(envelope).not.toMatch(/(cookie|code|state|token|header|request-body|response-body)-value/)
    }
})
