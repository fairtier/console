// Error tracking.
//
// The SDK is Sentry's; the destination is whatever the DSN names — anything
// that speaks the Sentry envelope protocol works, so nothing here is
// vendor-specific and the destination is one config value away from changing.
//
// Off unless a DSN is configured. That is what keeps every non-production
// build silent without a mode check: no DSN is baked into the bundle
// (`.env.production` is deliberately empty), so `bun dev`, a dev build and
// the Playwright suite never ship an event. A deployment turns reporting on
// at runtime through `FT_SENTRY_DSN` (empty = off) — a self-hosted Console
// has no business reporting into anyone else's project.

import type { App } from 'vue'
import * as Sentry from '@sentry/vue'
// @sentry/vue does not re-export it; @sentry/core is declared beside it at
// the same version so that this is the type the SDK in use checks against.
import type { ExhaustiveDataCollection } from '@sentry/core'
import { runtimeConfig } from '../config/runtime'

/**
 * What a report may say about the person who hit the error. Every category is
 * spelled out because the SDK collects whatever is left unset: since v11 an
 * omitted field means "yes" (v10's `sendDefaultPii` defaulted to "no").
 *
 * `satisfies ExhaustiveDataCollection` makes that hold over time: an SDK
 * release (a minor one included) that adds a category fails `type-check`
 * until it is decided here, instead of arriving switched on.
 *
 * `userInfo: false` is also what tells the receiving side not to store the IP
 * address the report came from. URLs keep their query string, minus anything
 * the SDK recognises as a credential and the terms listed here — `code` and
 * `state` are what the sign-in redirect carries.
 *
 * `stackFrameVariables: false`: no local variable values. The browser SDK
 * captures none today; this keeps it that way if it starts. And
 * `frameContextLines: 0`: only `contextLinesIntegration` reads it (not
 * enabled here), and it cuts its lines from the page's live `innerHTML`,
 * which in this SPA is the rendered app — table contents, query results —
 * not source code. Frames into the bundle get their context on the
 * receiving side, from the published JS, either way.
 *
 * e2e/error-tracking.spec.ts checks a real report against this.
 */
const errorReportDataCollection = {
    userInfo: false,
    cookies: false,
    httpHeaders: {
        request: { deny: ['forwarded', '-ip', 'remote-', 'via', '-user'] },
        response: false,
    },
    httpBodies: [],
    urlQueryParams: { deny: ['forwarded', '-ip', 'remote-', 'via', '-user', 'code', 'state'] },
    graphQL: { document: false, variables: false },
    genAI: { inputs: false, outputs: false },
    mcp: { inputs: false, outputs: false },
    databaseQueryData: false,
    queues: false,
    stackFrameVariables: false,
    frameContextLines: 0,
} satisfies ExhaustiveDataCollection

/**
 * Installs the error handler on a Vue app. Call before `mount()` — Sentry
 * hooks `app.config.errorHandler`, and a component that throws during the
 * first render would otherwise go unreported.
 *
 * A no-op when no DSN is configured.
 */
export function initErrorTracking(app: App): void {
    const dsn = runtimeConfig().sentryDsn
    if (!dsn) return

    Sentry.init({
        app,
        dsn,
        environment: import.meta.env.MODE,
        // Errors only. The default integrations already give us the breadcrumbs
        // that make a stack trace readable (navigation, fetch/XHR, console),
        // and browser tracing would add both bundle weight and a stream of
        // transaction envelopes for a dashboard nobody profiles. Add
        // `tracesSampleRate` + `Sentry.browserTracingIntegration()` if that
        // ever stops being true.
        //
        // Stack traces arrive minified: the production build emits no source
        // maps and we upload none. Fixing that needs a source-map upload step
        // in CI (an authenticated one — a real secret), not a change here.
        dataCollection: errorReportDataCollection,
    })
}
