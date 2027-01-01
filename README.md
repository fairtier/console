# FairTier Workspace Console

The web console of a [FairTier](https://fairtier.com) data workspace — a Vue 3
SPA for the product itself: pipelines, transformations, workflows (ordered
pipeline/transformation steps on one schedule), SQL, the Iceberg catalog, dashboards, service accounts,
and AI agents (connecting a person's own MCP client to the workspace — see
[below](#ai-agents-mcp)). It is served next to the workspace it
manages, talks only to that workspace's own
[workspace-api](https://github.com/fairtier/workspace-api), and authenticates
against the workspace's own identity provider (Casdoor).

This is deliberately **not** where accounts, billing or provisioning live —
those belong to whoever hosts the workspace (on FairTier's hosted service,
the central console; self-hosted, nobody). The workspace console runs the
same everywhere, which is FairTier's exit story: a customer who leaves keeps
their UI along with their data.

Everything deployment-specific is **runtime** configuration served as
`/config.json`; see [Environment variables](#environment-variables). Nothing
is baked into the image.

See [CLAUDE.md](./CLAUDE.md) for the design guide and coding standards.

## Tech stack

- [Bun](https://bun.sh/) 1.3+ — runtime, package manager, production server
- [Vue 3.5](https://vuejs.org/) with `<script setup>` and Composition API
- [Vite + Rolldown](https://vite.dev/) — Rust-powered bundler
- [Pinia](https://pinia.vuejs.org/) — store-per-feature state
- [Tailwind CSS 4](https://tailwindcss.com/) — utility-first styles
- [Vue Router 4](https://router.vuejs.org/) + [Vue I18n](https://vue-i18n.intlify.dev/)
- [Connect-RPC](https://connectrpc.com/) for typed API calls (generated client in [`src/api/gen/`](./src/api/))

## Commands

```bash
bun install           # install dependencies
bun dev               # Vite dev server (hot reload) — see .env.local.example
bun run type-check    # vue-tsc strict type check (app + tests + node + e2e configs)
bun test              # unit tests (src/**/*.test.ts, bun:test)
bun run test:e2e      # hermetic browser smoke tests (Playwright)
bun run build         # production build → ./dist
bun run server.ts     # serve ./dist + server routes (production entry point)
```

## Testing

Two tiers, and the split is enforced by config rather than habit:

- **Unit** — `bun test`, files at `src/**/*.test.ts` using `bun:test`.
  `bunfig.toml` scopes the runner with `[test] root = "src"`, because Bun
  discovers `*.spec.*` too and would otherwise sweep up the Playwright specs
  and choke on their imports.
- **Smoke** — `bun run test:e2e`, files at `e2e/*.spec.ts`. Hermetic: Playwright
  builds the app and starts [`server.ts`](./server.ts) with dummy `FT_*`
  values, then asserts what a fresh deployment serves before anyone signs in.
  No backend and no identity provider. Specs that need a page past the login
  (`e2e/workflows.spec.ts`, `e2e/agents.spec.ts`, `e2e/deeplinks.spec.ts`,
  `e2e/dashboards.spec.ts`, …)
  seed a session in localStorage and answer the Connect calls at the network
  layer with [`e2e/fixtures/workspaceApi.ts`](./e2e/fixtures/workspaceApi.ts)
  — a fake, so the real API contract is still tested against a live
  workspace. `FT_E2E_SMOKE_URL=http://localhost:<port>` moves the suite (and
  the server it starts) off `:3000`; `FT_E2E_SCREENSHOTS=<dir>` makes the
  page specs also write screenshots there.

Playwright ships no Bun-native runner, but it is still invoked through Bun:
`bun run test:e2e` resolves `node_modules/.bin/playwright`, whose
`#!/usr/bin/env node` shebang hands execution to Node. Since Bun 1.4 the suite
*also* runs under Bun's own runtime (`bun --bun run test:e2e`, verified green
2026-08-25). Node stays the default and is what CI runs — it is the runtime
Playwright supports upstream, so a failure there is a real failure rather than
a runtime question.

## Updating dependencies

Routine workflow:

```bash
bun outdated          # what's behind?
bun update            # bump to latest compatible (respects ^ ~ ranges in package.json)
bun update --latest   # bump to absolute latest (rewrites ranges; breaking changes possible)
bun update <pkg>      # bump a single package
bun audit             # check the result for known CVEs
bun run type-check && bun run build   # sanity check before committing
```

Versions forced via `overrides` in [`package.json`](./package.json) are bumped
there by hand, then `bun install`. Avoid pinning a package through an npm alias
(`"x": "npm:y@…"`): neither Dependabot nor `bun audit` sees advisories filed
against the original name.

### Supply-chain delay

[`bunfig.toml`](./bunfig.toml) sets `minimumReleaseAge = 86400` (1 day). Bun
refuses to install any package version published less than 24 h ago. Most
compromised npm releases are detected and yanked within hours, so a small
delay catches them at zero cost to normal work. If a CVE fix genuinely cannot
wait, add the package to `minimumReleaseAgeExcludes` rather than removing the
global delay.

CI fails on `bun audit --audit-level=high`.

## Environment variables

All deployment configuration is **runtime**: [`server.ts`](./server.ts) reads
`FT_*` env and serves it to the SPA as `/config.json`
([`src/config/runtime.ts`](./src/config/runtime.ts)). The `VITE_*` build-time
values exist for the dev server ([`.env.local.example`](./.env.local.example));
[`.env.production`](./.env.production) is deliberately empty, so the published
image is neutral.

| Variable | Purpose |
|---|---|
| `PORT` | HTTP port (default `3000`) |
| `FT_WORKSPACE_API_URL` | **required** — workspace-api base URL |
| `FT_AUTH_URL`, `FT_AUTH_CLIENT_ID`, `FT_AUTH_REDIRECT_URI`, `FT_AUTH_ORGANIZATION` | **required** — the OIDC (Casdoor) client this workspace authenticates against |
| `FT_AUTH_CLIENT_APP` | Casdoor application name for the password-reset deep link (default `console`) |
| `FT_ACCOUNT_URL` | where "Account & Billing" lives when a hosting provider manages this workspace; leave unset (the self-host default) to hide the link |
| `FT_SENTRY_DSN` | error-tracking DSN (Sentry envelope format); unset or empty = reporting off |
| `FT_AUTH_PROVIDER_HINT` | optional. The name of a provider on the workspace's Casdoor application (on a FairTier-managed workspace, `fairtier-central`). Set, the login page shows two buttons: **Sign in with FairTier**, which sends `provider_hint=<name>` so Casdoor goes straight to that provider, and **Sign in with a password**, which opens Casdoor's own page. Unset or empty, one button. Casdoor ignores an unknown name and shows its page |

The Casdoor application behind `FT_AUTH_CLIENT_ID` has to accept two
redirect URIs: `FT_AUTH_REDIRECT_URI` for signing in, and the Console's own
origin (`https://console.example.com`, no path) for signing out. Write them as
anchored regular expressions, `^https://console\.example\.com/callback$` and
`^https://console\.example\.com$`: Casdoor matches a plain URL entry against
any subdomain of its host and ignores the query. Signing out posts the ID
token to Casdoor's `/api/logout` in a form ([`src/auth/logout.ts`](./src/auth/logout.ts)),
so no token appears in a URL.

**The server refuses to start unconfigured**: the image ships neutral, so a
missing required `FT_*` does not mean "use a default" — `server.ts` exits, naming the
missing variables, rather than serving a bundle that points nowhere.

## Error tracking

Uncaught errors go to an error tracker spoken to with the **Sentry SDK**
(`@sentry/vue`). Initialisation lives in [`src/lib/sentry.ts`](./src/lib/sentry.ts)
and runs from [`src/main.ts`](./src/main.ts) before `mount()`. The SDK is
inert without a DSN, and that is the whole on/off mechanism: only a deployment
that sets `FT_SENTRY_DSN` reports. Dev servers, CI and the smoke suite set
nothing and stay silent. A DSN is a public write-only ingest endpoint, not a
credential — every browser that loads the page can see it.

Self-hosted deployments should leave it unset unless they point it at their
own project — a self-hoster's browser errors are nobody else's to collect.

A report carries the error, the page URL, the browser's user agent, locale and
time zone, and the last navigation, request and console entries. It carries no
cookies, request or response bodies, user identity, IP address, local variable
values or context lines, and credentials in
query strings (the sign-in `code` included) are masked. The SDK's own defaults
collect more than that, so `dataCollection` in `src/lib/sentry.ts` sets every
category explicitly, `satisfies ExhaustiveDataCollection` fails `type-check`
when an SDK upgrade adds a category nobody decided on, and
[`e2e/error-tracking.spec.ts`](./e2e/error-tracking.spec.ts) checks a real
report; keep all three when upgrading it.

### Smoke-testing a deployment

There is deliberately no `window.Sentry` global (the SDK is an ES-module
import scoped to a chunk), so paste-in `Sentry.captureMessage(...)` snippets
fail with `Sentry is not defined` — that says nothing about whether reporting
works. Trigger a real uncaught error instead:

```js
setTimeout(() => { throw new Error("FT smoke: uncaught error") })
```

The `setTimeout` is the load-bearing part: a bare `throw` at the console
prompt is caught by devtools' own eval and `window.onerror` never fires.
Throwing from a fresh task escapes to the global handler — the same route a
real bug takes. If nothing reports, check `/config.json` for the DSN before
suspecting the SDK.

Two deliberate omissions, both a config change away: no tracing (errors only),
and no source maps (production stack traces are minified; un-minifying them
would need a CI upload step and an API token — a real secret).

## Dashboards (Rill): what a save did

The **Dashboards** page (`/rill`) edits the workspace's `rill` git repo. A
save is a commit; Rill's own project clone pulls it seconds later and may
still reject it. So after a save the editor asks workspace-api's
`dashboard.v1.DashboardService.GetChangeStatus` (target `EDITOR`, long-polling
20 s per call, for up to about three minutes in all) and keeps a status strip
under the tabs: checking, loaded, rejected (Rill's messages as `path:line
message`, the line marked in the open file, plus the other resources the
change broke), still loading (a model refresh can take minutes), blocked
(Rill's clone holds uncommitted edits made in Rill's own editor, or has
diverged), not loaded by Rill, superseded, or "couldn't check". The strip
clears on the next edit. Rill's messages are shown as text, never as HTML.

"Couldn't check" comes at once, with the server's reason, when Rill is not
configured for the workspace or does not answer; only "Rill is starting" and
"too many checks at once" are asked again, still within the three minutes.
An error a dependent resource already had before the save is listed apart,
muted, as "already broken before this save": it is not the save's fault, does
not make the file rejected (a loaded file can carry such notes), and is never
marked in the editor.

Text typed while a save is in flight stays unsaved (the save records what it
sent, not what the buffer holds when it returns), and Reload and loading a
version wait until the save is done. Each open file keeps its own editor
state and undo history, so a tab switch or Reload never marks a file unsaved
and Ctrl+Z cannot bring another file's text in.

An API from before `dashboard.v1` answers Unimplemented, and the strip just
says "Saved." The logic lives in
[`src/composables/useRillFileStatus.ts`](./src/composables/useRillFileStatus.ts);
the transformations editor, which shares `BoxRepoEditor`, does not use it.

## Definitions and their files in git

Pipelines, transformations and workflows each have a definition file in the
workspace's git repositories (`pipelines/<name>.yaml`,
`transformations/<name>.yaml`, `workflows/<name>.yaml`), and workspace-api
says when the two disagree. Each list marks such an item, and its detail
(the expanded row, and the pipeline's edit page) says what happened and what
to do next ([`src/components/DriftNotice.vue`](./src/components/DriftNotice.vue)):

- **A git edit was refused** (`refused_blob_sha`): the last change to the file
  could not be applied, so the item keeps the configuration shown. The notice
  shows the refused blob's short sha and links to the file's history: the
  pipeline's edit page (with its version history) or, for transformations and
  workflows, `/transformations?file=<path>`, which opens the dbt files panel on
  that file with its commits. The sha is a blob's, not a commit's, so the link
  is to the file's history rather than to one commit.
- **File removed in git; deletion held** (`deletion_pending`): when something
  still uses the pipeline or transformation, the notice names it; otherwise it
  is the mass-deletion guard (several definition files went missing at once).

Deleting a pipeline or a transformation that a workflow step or a
transformation trigger still names is refused by workspace-api. The Console
checks the same references first, from the workflow and transformation lists
([`src/lib/drift.ts`](./src/lib/drift.ts)), and says what uses it instead of
opening the delete dialog. When the delete still loses a race, the
`FailedPrecondition` is read again the same way and shown translated (any
other `FailedPrecondition` keeps the server's message): the
server's message is an English sentence with no structured detail.

### Saving over someone else's change

Every update and delete of a pipeline, transformation, workflow, connection
or warehouse sends the `version` the Console read as `expected_version`
(workspace-api 0.62+). When the item changed since (another tab, an agent
over MCP, a push to git), workspace-api writes nothing and answers `ABORTED`
with a `VersionConflict` detail; `errorMessage`
([`src/api/errors.ts`](./src/api/errors.ts)) says so in the UI's language
(`common.versionConflict`). A one-click action from a list (the enabled
switch, delete, purge, an inline rename) then reloads the list, so the next
try is made against what it shows. A form (the pipeline wizard, the
transformation and workflow editors, a restore from the version history)
keeps what was typed and stays on the version it opened:
saving it again is refused until it is opened again, so a stale form never
overwrites the newer change. An inline rename sends the version it started
from and closes on a conflict, so the name it has now shows. The wizard's
own file uploads and deletes move the pipeline's version: before each it
reads the version, and only if nobody else moved it does it take the new
version and files list afterwards, so its save is not refused for its own
upload but still is for someone else's change. A workspace-api older than 0.62 ignores the field.

Pausing and resuming is the list's job: a pipeline's or a transformation's
Enable/Disable (row menu) and a workflow's switch send the flag alone
(`SetPipelineEnabled`, `SetTransformationEnabled`, `SetWorkflowEnabled`,
workspace-api 0.88.0 for the first two) with the listed version; an API
older than that answers `Unimplemented`, and the Console falls back to the
full update against the same version. The pipeline and transformation
edit forms have no enabled control and send the stored value back unchanged
(the field is a plain bool), so editing a paused pipeline never resumes it. The list marks a
paused pipeline's schedule as not running.

A repository's push mirror, the workspace's Google OAuth client and a
catalog service account's removal send theirs too (workspace-api 0.64+,
where `"0"` means "none is set yet"). Their forms always ask for the token
or the secret again (neither is ever read back), so on a conflict the card
reloads and closes its form, to be opened again on what is there now; a
removal reloads the card or the list. A workspace-api older than 0.64
ignores the field. Since 0.65 workspace-api refuses an update or delete of
a pipeline, transformation, workflow, connection or warehouse that sends
none, and the release after this Console refuses these too.

A catalog service account's **Rotate secret** (workspace-api 0.96+,
`RotateUserSecret`) sends the version listed too. The new secret is shown
once, in the same panel a new account's is, and while that panel is up (or
a create or a rotation is under way) neither Rotate secret nor New account
starts another, since its answer would replace a secret nobody has saved
yet, whose predecessor no longer works. Any failed rotation reloads the
list: a conflict, or an answer lost after the secret was already replaced.
A create runs once: Enter pressed again while one is under way is ignored,
as the disabled button is.
A new account's name is checked as workspace-api checks it, a DNS label
(lowercase letters, digits and hyphens, at most 63), before it is sent.

## Workflow runs: cancel, retries, links to a step's run

A workflow's open row lists its runs (`ListWorkflowRuns`, polled every 4 s
while one is pending or running). What the Console does with them, against
workspace-api's `workflow.v1` (see its `docs/workflows.md`):

- **Cancel.** A pending or running run has a **Cancel run** button, behind a
  confirm. `CancelWorkflowRun` ends a pending run at once (`cancelled`); a
  running one comes back still `running` with `cancel_requested_at` set,
  shown as **Cancelling…** until the worker stops it and the poll brings the
  result: the step in flight `cancelled`, the steps after it `skipped`, the
  run `cancelled`. A run that finished meanwhile is refused
  (`FailedPrecondition`); the Console says so and reads the runs again.
- **Cancel from the list.** The workflow's row offers the same button for
  its latest run, without opening it, from `last_run_id`, `last_run_status`
  and `last_run_cancel_requested_at` (workspace-api 0.94.0+; an API that does
  not name the latest run gets no row button): when that run is pending or
  running and no cancel was asked, and the row's chip says **Cancelling…**
  while it is running with one asked. It is the same action as the run
  list's (`src/composables/useWorkflowCancel.ts`, one per page): the same
  confirm and refusals, and an `Unimplemented` answer (an API before cancel)
  hides every Cancel button on the page. The answer goes to the row as it
  is rendered then (a poll during the confirm replaces the rows), and the
  list is read again.
- **Polls that overlap a cancel.** A poll sent before `CancelWorkflowRun`
  answered can land after it, with the run as it was. Its answer is dropped
  (`createResponseGuard` in `src/lib/workflow.ts`), as is any answer older
  than one already shown, for the open row's runs and for the list alike, so
  the run does not flip back to running with its Cancel button until the
  next poll.
- **`cancelled`** is a status of workflow runs, their step runs, and pipeline
  and transformation runs (a step stopped mid-run). It has its own neutral
  chip and progress segment everywhere a run status shows, apart from
  `failed` and `skipped`; a cancelled pipeline or dbt run offers no Explain.
- **Failure options per step**, in the editor: `retries` (0–5),
  `retry_delay_seconds` (0–3600, the wait before the first retry, doubled
  before each further one; the form shows the waits) and `on_failure`
  (`stop`, the default, or `continue`: later steps run anyway and the run
  still ends `failed`). The form checks the server's bounds before saving
  and sends **all three for every step**, on create and on update: on update
  an absent option keeps the stored step's value, so leaving one out would
  save something other than what the form shows. The workflow's open row
  names a step's options when they are not the defaults. A step run shows
  `attempt N of M` when the step was allowed more than one attempt or was
  retried. M is the step run's `max_attempts`, the attempts that run allowed
  it (a snapshot, workspace-api 0.94.0+), so a later edit of the step's
  retries does not change what an old run says. A run recorded before it
  (`max_attempts` 0) shows `attempt N` alone once retried: M is not read from
  the definition as it is now.
- **A step run links to the run it produced**:
  `/pipelines?pipeline=<id>&run=<pipeline run id>` or
  `/transformations?transformation=<id>&run=<transformation run id>`. The
  page opens that row and highlights and scrolls to the run; when it is not
  among the recent runs `GetPipeline` / `GetTransformation` serve, it is
  fetched by id (`GetPipelineRun` / `GetTransformationRun`) and listed where
  its start time puts it. Focus moves to that run's row (`aria-current`,
  focusable with `tabindex="-1"`), so a screen reader says where the link
  landed. A run that does not exist (or is another
  pipeline's) is said in a toast over the history; a workspace-api without
  the lookup shows the history alone. A step without a run yet has no link.
  Opening another row or collapsing it drops `run` from the URL.

## AI agents (MCP)

The **AI agents** page (`/agents`) connects a person's own agent — Claude
Code, Cursor, any MCP client — to the workspace-api's MCP endpoint
(`<FT_WORKSPACE_API_URL>/mcp`) and manages the **access tokens** it
authenticates with (`access_token.v1`: `ftw_…`, scope `workspace:read` or
`workspace:write`, shown once at creation, revocable). The page fills this
workspace's endpoint (the bootstrap document's `mcp_url`, else
`<FT_WORKSPACE_API_URL>/mcp`) and a freshly created token into copy-paste
setup for each client; the secret lives only in the page and is gone on
reload.

Two switches on the workspace-api, both reported by the bootstrap document.
The **token service** (`capabilities.access_tokens`: `ACCESS_TOKENS_ENABLED=true`,
or `MCP_ENABLED=true`, which needs it; workspace-api 0.89.0+) decides the
token management: the API section (`workspace:manage` tokens for scripts, CI
and the Terraform provider) and the token lists. **MCP** (`capabilities.mcp`,
`MCP_ENABLED=true`) decides only whether the agent guides are offered; with
tokens on and MCP off the page says agent access is off and how to turn it
on. With neither, the page shows what the features are and how a self-hoster
turns them on, without calling the token API. A workspace-api older than
`access_tokens` served tokens exactly with MCP, so its `capabilities.mcp`
stands in; one too old to send either is probed instead: `ListAccessTokens`
answering Unimplemented/NotFound gives the same calm state rather than an
error. The
threat model (tokens act as their owner; data can contain text that steers an
agent) is in workspace-api's `docs/mcp.md`.

A **workspace administrator** — `ListAccessTokens` answers `can_administer`
(workspace-api 0.46.0 and later: Casdoor's "Is admin" on a user of the
workspace's organization) — also gets **All tokens in this workspace**: every
person's tokens with their owner, and revoke on any of them
(`ListWorkspaceAccessTokens`, `RevokeWorkspaceAccessToken`). A token whose
owner left the workspace shows as revoked with the reason *Owner removed* and
the owner as *Former member*; the server stops such tokens itself, the list
only shows why. Revoked tokens in a person's own list name the reason too.

**API access** (workspace-api 0.52.0 and later) is a separate section of the
same page: a token with the scope `workspace:manage`, for scripts, CI and
IaC calling the ConnectRPC API directly, with a `curl` example. `/mcp`
refuses such a token and the API refuses read and write tokens, so the agent
guides never show it; what it may not call (tokens, catalog users, setting a
push mirror or the OAuth client, the assistant) is in workspace-api's
`docs/mcp.md`. An administrator can make it **the workspace's** rather than
their own (`CreateWorkspaceAccessToken`, 0.53.0): it acts as itself, survives
its creator leaving, is not in their own list, and shows in *All tokens in
this workspace* as owned by *The workspace*, created by its creator. The
section also offers **Read through the API**, a `workspace:inspect` token
(workspace-api 0.109.0 and later): it reads the pipelines,
transformations, workflows, connections and warehouses and the catalog's
tables and columns, and nothing else, which is what `terraform plan`,
refresh and import on a pull request need (from workspace-api 0.111.0;
0.109.0 and 0.110.0 let it make every read a manage token makes). Manage stays preselected. A workspace-api older than the scope
refuses it at create ("unknown scope"), and the form shows that error.

## Administrator-only actions

workspace-api decides who administers a workspace (Casdoor's "Is admin" on a
user of its organization) and refuses the administrator-only calls to anyone
else. The Console only decides what to offer, from `MemberService.WhoAmI`
(`src/stores/role.ts`; workspace-api 0.74+, served whether or not MCP is on),
which answers from the same lookup the administrator-only calls make. The
role is one of *administrator*, *member* (also a person the directory no
longer lists) or *unknown* (the API could not ask its member directory, or
the call failed). An action is hidden only for a known member; while the role
is unknown it stays on offer and the server's refusal is shown, so an
administrator is never locked out of it. An API older than WhoAmI answers
Unimplemented, and the Console falls back to `ListAccessTokens.can_administer`,
served only with `MCP_ENABLED=true` and `false` also during a directory
outage, so there a *member* answer is asked again by the next view (an
*administrator* one, or a workspace that serves neither signal, is kept).

Gated this way: **Delete permanently** on a deleted pipeline
(`PurgePipeline`), which a member sees as a note instead, and the **Failure
webhook** card's Set, Send test, Replace and Remove (below), and on
**Service accounts** New account, Rotate secret and Delete account
(workspace-api 0.98+: each hands out catalog credentials, an admin-role
account's included), which a member sees as a note under the title while
the list stays readable. The AI agents
page's administrator section (above) reads `can_administer` from its own
token list. A WhoAmI *administrator* or *member* answer is kept until the
page is reloaded (someone promoted meanwhile reloads to see the action); an
*unknown* one is asked again by the next view that needs it. Every other destructive action in the
Console is open to every member server-side (deleting a pipeline,
transformation, workflow, Google connection, uploaded file or repo file;
the Google OAuth client, a push mirror
or the demo project; revoking one's own access token), so the Console offers
it to every member.

## Failure webhook

The **Integrations** page's *Failure webhook* card (workspace-api's
`alertwebhook.v1.AlertWebhookService`, 0.81.0 and later) sets the one
address the workspace POSTs failed pipeline, transformation and workflow
runs to, as Slack-compatible JSON; workspace-api's README, § "Failure alerts:
in the app, by email, to a webhook", has the body and the rules. The address
is write-only: the card shows its origin (`https://hooks.example.com/…`),
never its path, so *Replace…* asks for the whole address again. *Send test*
asks the workspace to send one test message now and toasts what the
receiver answered. Saves and removals send the version read, like the other
settings above. Only an administrator is offered the buttons (a member sees
whether one is set); an API without the service answers Unimplemented and
the card hides.

## Machine status

The **Machine** page (`/machine`, workspace-api 0.71.0 and later) shows what
`machine.v1.MachineService/GetMachineStatus` reads about the machine the
workspace runs on: the backups in its bucket (how many, the newest one's age,
size and file count), its nightly jobs (box-backup, iceberg-maintenance: last
success, last run, failed), the applications its Argo CD reports that are not
Synced and Healthy, with the workspace-gitops commit the machine is pinned to,
and memory and disk as meters. The *Needs a look* lines are the API's own
(English) sentences. Each part may be unknown on its own (the API is not
permitted to read the cluster, is not on Kubernetes, ...): that part says why
and the rest still shows. An older API answers Unimplemented and the page
says the workspace does not report its machine. It reads only; refresh asks
again.

## Activity (the audit trail)

The **Activity** page (`/activity`) lists the workspace's audit trail,
`audit.v1.AuditService/ListAuditEvents` (workspace-api README, § "The audit
trail"): every change made through the API, by a person, a token, an agent
or git, newest first, 50 a page. Each row says when, who and through what
(the Console, the API, an AI agent, git; the credential by its label, such
as `access token ftw_1a2b3c4d… (laptop)`), what, and the outcome; *Details*
shows the rest the event carries: the action and the call, the version
before and after, the fields sent, the commits, the statement's kind and
size. The trail never holds a value, and the page shows none: a field sent
is its name, a secret field its name and a fingerprint ("name only, value
not recorded"). A commit is its short sha with a copy button, linked to
`<gitea_web_url>/<gitea_owner>/<repo>/commit/<sha>` when the bootstrap
document advertises both (workspace-api 0.90.0+, `src/lib/gitLinks.ts`); the
repository is the one of the file the commit wrote, or of a git event's one
file. Without the two fields, or with no repository to name, the sha stays
plain text. The pipeline version history and the repository editors' file
history (Dashboards, the dbt project) link their commits the same way.

Filters live in the URL (`src/lib/audit.ts`), so a reload keeps them and
other pages link in: type (`category`: change, credentials, agent read,
system), resource type and name (`kind`, `resource`, the slug as the trail
records it), who (`actor`, a person's subject or `ftw-token:<id>`), the
credential (`credential`, a token's or OAuth client's id), the time
(`range`: 24 hours, 7 or 30 days, or `from`/`to` dates, the "to" day
included; a day the month does not have, such as `2026-02-31`, is
dropped, not rolled over) and the outcome. ListAuditEvents has no outcome field, so the
outcome filter is the Console's: it matches among the pages read, reading
on (up to five pages a step) until a page's worth matched, and says so.
Clicking a person, a credential or a resource's filter icon in a row
narrows to it.

An edit pushed to git shows the author its commit claims and, beside it,
"Pushed by": the Gitea account that pushed it (workspace-api 0.101.0 and
later). Where the activity feed filled in a missed delivery it says so,
and where the feed hides the account it says unverified; where no push
is known (an older API, or a push the workspace never saw) the row says
"not recorded". When the commit was pushed more than once (a push repeated
after it was undone, perhaps by someone else, or a push to another branch
first), "Every push" lists each one oldest first, with its account, its
branch and when the workspace received it (workspace-api 0.104.0 and later).

What a caller sees is workspace-api's rule, not the Console's: an
administrator sees every event; anyone else the change and system events
plus their own (their sign-ins' and their tokens'), which a member is told.
A refused list is a calm state: Unimplemented (an API older than the
trail, workspace-api before 0.63.0) says the workspace does not record
activity, PermissionDenied or NotFound says the caller cannot see it,
Unavailable (its member directory could not be asked) offers to try again.

The same list, five events and a link to the page filtered the same way
(`src/components/activity/ActivityFeed.vue`), sits beside a resource: in a
pipeline's, a transformation's and a workflow's open row, and under a Google
connection's and a warehouse's row (the clock button), all by kind and slug,
which also catches an edit pushed to git (a resource's section lists its change
and system events, so an agent polling it does not push its changes out). An
event that carries a resource id must carry this resource's: a slug can name
an archived pipeline and one re-created under it, and each sees its own
(`sameResource`); an event without an id is matched by the slug alone. The
section's link to the Activity page filters by kind and slug only, so the
page shows both. Beside
each access token on the AI agents page, in the person's list and the
administrator's, the list is by the token's id (`credential_id`). An API
without the trail, or a refusal, hides the section rather than taking the
page with it, and the clock buttons stay hidden until one small read
(`src/composables/useAuditTrail.ts`, once a session) says the trail is
served to the caller: on an older API they would open nothing.

## Server routes

[`server.ts`](./server.ts) is a minimal Bun.serve handler:

- Serves static files from `./dist`
- `GET /config.json` — the runtime configuration, `Cache-Control: no-store`
- `GET /healthz`, `GET /readyz` — liveness/readiness probes
- `GET /.well-known/change-password` — W3C redirect to the workspace Casdoor's
  password-reset flow (used by password managers)
- All other paths fall back to `index.html` so Vue Router can take over

## Protobuf stubs

`src/api/gen/*_pb.ts` is generated, committed, and never hand-edited. The
stubs come from the public
[workspace-api](https://github.com/fairtier/workspace-api) protos at the tag
pinned in the [Makefile](./Makefile) (`make proto`, drift-checked in CI). See
[CONTRIBUTING.md](./CONTRIBUTING.md).

## Deployment

Released images (amd64 and arm64) are published to `ghcr.io/fairtier/console` (semver tags, from
[release.yml](./.github/workflows/release.yml)). The
[`Dockerfile`](./Dockerfile) is a multi-stage `oven/bun:<minor>-slim` build; the
container serves plain HTTP on `:3000` and expects TLS termination in front of
it. The Bun minor is pinned twice, in the Dockerfile's two `FROM`s and in every
workflow's `setup-bun` `bun-version`; move them together in one PR (Dependabot
proposes only the `FROM`s) so CI tests the Bun the image ships. Configure entirely via the `FT_*` variables above.

## Directory layout

- [`src/views/`](./src/views/) — top-level pages
- [`src/components/`](./src/components/) — reusable UI widgets
- [`src/composables/`](./src/composables/) — shared business logic hooks
- [`src/lib/`](./src/lib/) — framework-free helpers, unit-tested in place
- [`src/stores/`](./src/stores/) — Pinia stores (one per feature)
- [`src/api/`](./src/api/) — Connect-RPC client; `gen/` is generated, do not edit
- [`src/auth/`](./src/auth/) — PKCE and claim mapping
- [`src/i18n/`](./src/i18n/) — translations (`en`/`cs`)
- [`src/router/`](./src/router/), [`src/layouts/`](./src/layouts/) — routing and shell
- [`e2e/`](./e2e/) — hermetic Playwright smoke tests
- [`server.ts`](./server.ts) — production entry point

## License

[Apache-2.0](./LICENSE)
