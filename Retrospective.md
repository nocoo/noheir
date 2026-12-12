# Retrospective

Accident narratives and original lessons. Historical instructions below describe their time; the current handbook and its local-isolation contract take precedence.

## 2026-12-12 — Audit event ordering must use append sequence, not `created_at` + random UUID

Ordering `api_audit` by `created_at DESC, id DESC` caused non-deterministic ordering whenever two audit writes fell in the same millisecond (`Date.now()`) or mixed `Date.now()` key-admin writes with 1-second-granularity `unixepoch()*1000` SQLite triggers, breaking ties by random UUID `id`. Caught by the pre-commit worker suite on `api-keys.revoke` vs `api-keys.create`.

Because `api_audit` is strictly append-only without `WITHOUT ROWID`, ordering and cursoring by SQLite's monotonic `rowid DESC` (`{ binding, revision, id, seq }`) guarantees deterministic newest-first order regardless of clock resolution or mixed timestamp writers.

## 2026-11-14 — Sidebar acceptance selectors were not verified against rendered DOM

The Basalt 3.3.4 upgrade added an avatar locator using `data-slot="avatar"`,
which the published Avatar does not emit by default. It also queried the mobile
menu opener with a role locator while the modal made the background inaccessible.
The full built-application browser run therefore produced two avatar locator
failures and one opener locator failure, independently of four genuine drawer
width failures (320px instead of the required 260px). Desktop width and email
line-height assertions passed before the invalid avatar locator, but avatar size,
vertical stability and the extended keyboard path were not verified.

Check the published component source and actual rendered attributes before
choosing acceptance locators. For modal-background attribute checks, use a stable
DOM locator rather than an accessibility-tree query that excludes hidden content.
Keep genuine geometry failures distinct from test implementation mistakes. The
upgrade stopped at the reproduced drawer blocker; the incorrect locators remain
an explicit follow-up, without relaxing geometry or existing tests.

## 2026-11-14 — Repair sidebar acceptance and local mobile header composition

The resumed upgrade verified the published Avatar token classes and corrected
its locator without changing size expectations. The modal opener query now
includes the inaccessible background solely to inspect its retained attributes;
actual opening, first Escape, dismissal and focus return are exercised normally.
A diagnostic initially matched both the shell and page `header`; scoping it to
`data-basalt-header` avoided conflating separate header roles.

The 390.234375px header overflow persisted before and after font readiness and
a one-second settle. The local environment control consumed 160.234375px in a
nonshrinking 374.234375px actions row, overlapping navigation and overflowing at
both 390px and 320px. Basalt 3.3.1 and 3.3.4 AppHeader modules were byte-identical;
the unchanged consumer composed too many local controls into the mobile row.
The application now places environment selection in the mobile drawer footer
and keeps it in the desktop header. No component CSS, size tolerance or quality
floor was changed. The full 60-case browser suite then passed, including the
original strict viewport assertions. Additional drawer cases cover 320px,
390px and 640px in both themes and verify the preserved environment server lock.
The owner-approved outer320/inner260 geometry is an acceptance amendment, not
an upstream fix or a pass against the historical outer260 requirement.

## 2026-11-14 — Preserve environment and gate isolation during the repair

Review caught that moving environment controls into SidebarDrawer made the
existing unsaved-dialog guard treat navigation as editing. Only the navigation
dialog is now excluded; actual editing dialogs and dirty fields retain their
confirmation. Real unlocked mobile checks cover clean switching plus dirty
cancel/accept, alongside the original desktop checks.

The full environment script also revealed two existing failures: navigating to
the literal route pattern `*`, and unguarded sidebar preference access when
Storage throws. The wildcard now exercises a concrete unknown URL and asserts
its error boundary. Sidebar preferences retain their current in-memory state
when persistence is unavailable; restricted-storage collapse/expand and switching
are browser-verified, without dropping those scenarios.

The L1 rejection matrix initially failed its timeout probe with an operating
system permission error during process-group cleanup. Cleanup attempted signals
against completed, already reaped process leaders as well as running ones.
Completed numeric process-group IDs are not durable ownership handles and can
be reused. Cleanup now signals only groups whose own leaders are still running;
a regression self-test rejects signaling completed groups. Permission errors
are not ignored, and timeouts, thresholds and rejection assertions are unchanged.
An initial rerun passed, but a later rerun reproduced EPERM. A full traceback
showed Darwin rejecting SIGKILL for an owned group containing only zombies;
this was not proof of missing privileges or process-ID reuse. Review also caught
that polling/reaping a terminated group leader before KILL could leave children
that ignore TERM alive. Cleanup now keeps initially active leaders unreaped until
group KILL, then reaps them. On EPERM it confirms that every remaining group
member is a zombie before reaping; a live member or failed inspection still
raises. A real regression fixture proves a TERM-exited leader cannot leave its
TERM-ignoring child running; the previous implementation fails that fixture.
Mocked checks retain live-process permission rejection and completed-group safety.
Eight repeated real timeout probes and the final full matrix passed, including
timeout and interruption. No privilege, timeout budget or rejection was waived.

## Undated entries migrated from CLAUDE.md

- D1 uses SQLite syntax — use `strftime('%Y', date)` instead of `EXTRACT(YEAR FROM date)`.
- Wrangler D1 queries require `--remote` flag for production database.
- MCP server moved from Worker to Next.js API routes (`src/app/api/mcp/`). Worker now only provides SQL API.
- **Local npm links don't work in Docker builds**: `"@nocoo/base-mcp": "link:../base-mcp"` causes `FileNotFound` during Docker builds because the linked package doesn't exist in the build container. Solution: inline needed functions directly into the project (e.g., `src/lib/mcp/pkce.ts`) or publish to npm registry.
- **Middleware whitelist must include `/api/auth/`**: `src/proxy.ts` redirects unauthenticated requests to `/login`. NextAuth's own endpoints (`/api/auth/session`, `/providers`, `/csrf`, `/callback/*`, …) must be in `PUBLIC_PREFIXES`, otherwise the client receives an HTML login page instead of JSON and breaks with `Unexpected token '<'`. Marking them only as "not protected" inside `isProtectedApiRoute` is **not** enough — they fall through to the protected-page branch.
- **E2E uses `wrangler dev --local`, not a remote D1**: the previous `X-Target-DB` header + `DB_TEST` binding + `noheir-db-test` remote database is gone. `scripts/run-e2e.ts` boots wrangler locally, applies migrations into `worker/.wrangler/state-e2e/`, and runs the suite over loopback. CI does the same — no remote D1 is required.
- **Availability is derived from the latest invest log, never from `start_date`**: `computeAvailability` (`worker/lib/availability.ts`) uses `available_date_override` when set; otherwise it short-circuits to all-null when a unit has no `contribution_logs` invest row, which the tooltip renders as "状态未知". `POST /api/units` originally wrote no log, so any unit created with a product already attached was born broken (R29–R32 hit this). Creation now writes an `invest` log when `status = 已成立` and a product is attached; `计划中` deliberately writes none, since the money is not out yet.
- **Date math must be anchored to Asia/Shanghai, not the runtime's local time**: the Workers runtime is UTC, but `getLocalDateString()` (`worker/src/index.ts:49`) stamps `operation_date` in Shanghai. `computeAvailability` used `new Date()` + `setHours(0,0,0,0)`, so between 00:00 and 08:00 CST it read "today" as the previous day and inflated every `daysUntilAvailable` by 1. Fixed by parsing all calendar days as UTC-midnight and deriving today via `toLocaleDateString("en-CA", { timeZone: "Asia/Shanghai" })`. Two lessons: (1) any new date arithmetic must use the same helpers, and (2) the bug hid for months because the e2e tests built their fixtures with `toISOString().slice(0,10)` (UTC) — two mistakes cancelling out. Tests must use the _same_ timezone convention as the write path, or they validate nothing.
- **Releasing does NOT deploy the Worker**: `release.yml` only rolls the `noheir-app` container. No workflow touches the Worker — it ships solely via a manual `cd worker && bun run deploy`. At v2.6.1 the site reported `2.6.1` while `noheir.worker.hexly.ai/api/live` still reported `2.6.0`, so both Worker-side fixes in that release were live nowhere. "No migration needed" is **not** a reason to skip the Worker deploy — schema and code ship independently. After any release touching `worker/`, curl **both** `/api/live` endpoints and confirm the versions match before calling it done.

## 2026-09-20 — Temporary D1 export URL in tool output

While checking the successful pre-migration backup, the coordinator printed the
tail of Wrangler's export log. That log contained a presigned download URL for
the financial database export. The URL entered the local task transcript; it was
not committed or sent to a third party. Cloudflare generated it at 05:00 UTC with
a one-hour lifetime. Expiry is not equivalent to revocation, and the transcript
cannot be retracted by this task.

The local log was redacted and restricted to mode 0600. The backup is mode 0600
inside a mode 0700 private directory outside the repository. Future export checks
must inspect process exit status and destination file metadata, never raw export
logs. No credential or signed URL belongs in migration evidence.

## 2026-09-20 — Existing CNAME blocked the Worker custom domain

The first v3 production workflow uploaded `noheir-web` successfully, but its
custom-domain update failed with Cloudflare error 100117. Wrangler's current
noninteractive implementation set DNS override flags; the service still required
removing the externally managed CNAME first, as the public documentation stated.
The old VPS continued serving the domain and no version tag was published.

After verifying the uploaded revision and binding, the coordinator saved the exact
DNS record, removed that one CNAME and immediately attached the Worker custom
domain, with restoration of the saved record prepared if attachment failed. The
same deployment workflow passed on attempt 2. Browser/account and public-boundary
checks passed, and all 14 D1 table fingerprints matched the pre-cutover backup.
Treat a first custom-domain cutover as an explicit infrastructure step; Wrangler
implementation flags are not evidence that an existing CNAME can be replaced.

## 2026-10-04 — Preserve HTTP suite serialization in task environments

A dependency-duty invocation set VITEST_MAX_WORKERS=4 globally. Vitest applies that environment setting after resolving fileParallelism=false, so the normally serial HTTP files ran concurrently against shared synthetic users and 74 of 183 tests failed through competing cleanup. Removing only the invocation override restored the repository configuration; all 183 HTTP tests then passed. No assertions, timeouts, thresholds or test configuration were relaxed. Keep unit resource controls scoped to their explicit command arguments and do not let them override integration-suite serialization. The original failed output and corrected run were retained with the duty evidence.

## 2026-10-08 — Verify hook registration before the first commit

The dependency-duty run omitted the explicit `bun run prepare` step after a frozen install in its isolated clone. Its first local commit therefore did not invoke the repository hook. Nothing had been pushed or submitted as a PR. After installing the normal Husky hooks, the same source tree was recommitted through the complete index-snapshot gate: both test suites, all four coverage thresholds, lint and types passed. The original local commit and both command logs were retained in the run evidence. Verify `core.hooksPath` and the executable pre-commit entrypoint before the first commit; a successful dependency install alone does not prove hooks are registered. Never bypass a hook to recover from this omission.

## 2026-09-28 — Opened the upstream URL for manual development

After starting Vite, the agent opened its printed loopback URL in Chrome without
checking the existing Caddy development origin. The owner corrected the choice.
The active Caddy mapping and HTTPS health endpoint confirmed that
`https://noheir.dev.hexly.ai` already worked. The project handbook now explicitly
requires that origin for normal development and manual browser verification.
Check the project's browser entrypoint before treating a server's listen address
as the URL to open.

## 2026-09-28 — Health check missed the development origin mismatch

After switching Chrome to the Caddy HTTPS origin, the agent checked only the
public `/api/live` endpoint and reported success. The local `SITE_URL` still
pointed to the HTTP upstream. Identity resolution succeeded, but POST-based
data queries failed the same-origin check with 403 and the UI showed
`Unauthorized`. Reproducing the same query with each Origin header isolated
the mismatch. Local `SITE_URL` now matches the Caddy browser origin. Verify
authenticated data loading and rejection of foreign origins before declaring
a browser-origin change complete.

## 2026-09-28 — Persistence verification caught a Miniflare option mismatch

The inherited test fixture set `isolatedResourcePersistencePath`. With the
installed Miniflare 5 converter and shared storage disabled, the effective root
comes from `resourcePersistencePath`; a same-process CRUD check did not prove
persistence. The new close/reopen test caught the missing marker table before
acceptance. The native fixture now uses the correct option, and the test checks
that both the catalog and an edited product survive a new runtime. The initial
Demo marker directory was preserved separately; the original `.wrangler/state`
was never changed. Test state ownership must be checked in both the filesystem
and the database, and persistence must be proved across runtime destruction.

A second check caught the browser server reserving its port before installing a
request handler. An early Playwright readiness request could hang even though
later probes passed. The server now returns 503 during initialization and only
exposes the fixture after setup. The capture harness also caught duplicate
cleanup of one owned fixture; controller ownership now performs that cleanup
once. Successful page captures alone are not successful runner lifecycle evidence.

The storage-disabled browser scenario exposed another lifecycle issue: navigating
from `/` to a fragment only changes browser history and does not rerun bootstrap.
The accepted instance handoff now replaces the fragment and explicitly reloads.
The regression verifies disabled storage, the selected E2E mode after reload,
and removal of the one-time fragment. A hosted fixture check also preserves the
original request method/body; static-only forwarding would falsely report a
business API failure in the test harness.

## 2026-09-28 — Local Prod authentication prerequisite

The initial local Prod proxy was delivered without exercising real Access login.
Selecting Prod failed because this machine had no cached application token, while
the UI only showed a generic startup failure. The proxy also supplied only the
origin assertion header rather than the documented Access authorization cookie.

The proxy now supplies the application cookie server-side, replaces browser
identity headers, strips upstream compression metadata after Node fetch decoding,
and gives an explicit login command when credentials are unavailable. Header
regression tests cover credential replacement. Real login was attempted but the
Access transfer service timed out; live acceptance remains pending. Fixture tests
prove isolation, not the availability of a real identity provider or login session.

## 2026-10-20 — Prove effects, snapshots and complete reads during API retirement

The scoped REST refactor initially treated insertion of a mutation context as
proof that a capital commit succeeded. A concurrent change to the swap target
could instead make the guarded business update affect zero rows while leaving a
successful replay receipt. Review reproduced the race before publication. The
context now carries the complete source-and-target CAS predicate, and a focused
regression proves that neither an audit nor a success receipt survives failure.

The UI also held old draft values while reading a new version from refreshed
loader props. This could authorize overwriting data the editor had never seen.
Drafts now retain their original base version/revision until explicitly reloaded;
rerender tests cover the financial forms and report edits. Mutation completion
reloads real versions rather than guessing a version increment.

Native acceptance then expected two matching audit events in the first 500 rows.
Immutable history from earlier tests exceeded that page; the second event was on
the next page. SQLite proved exactly two effects, and the HTTP check was corrected
to traverse opaque cursors without deleting audit history or raising the cap.
Retiring MCP tests also removed incidental availability coverage, exposing a
94.58% branch result. Direct domain boundary tests restored the unchanged 95%
gate. Always distinguish a complete dataset from one page, and replace accidental
coverage with focused behavior checks when deleting an old integration.

## 2026-10-20 — Check the repository's commit vocabulary

The permission-layout change initially invoked a commit with `style:`, which is
not in this repository's allowed type list. Git was interrupted before creating
the commit; the staged changes remained intact. The corrected `fix:` commit ran
the normal hook again without amending history or bypassing checks. Read the
local commit rules before choosing a conventional prefix, even for UI-only work.

## 2026-10-20 - Verify drawer focus, not only visibility

Dependency acceptance in Chrome found that Escape closed the mobile navigation
but left keyboard focus outside its opener. The application controls the Sheet
from a header button outside its Trigger, so the library cannot restore that
reference automatically. Route-rendering and overflow checks had missed this
existing integration gap. A native browser regression first reproduced the lost
focus; the Sheet close callback now restores the explicit opener reference.
Overlay acceptance must check keyboard focus, navigation dismissal and scroll
unlocking as well as a visible open/closed state.

## 2026-10-20 - Verify token names and visible header bounds

During the Basalt cleanup, the first logo-layout change used Tailwind spacing
names as if they were CSS custom properties. The browser ignored the undefined
calculation and the logo shifted 14 pixels on collapse. A Chrome geometry check
caught this before commit. The calculation now uses the actual published
`--basalt-size-rail` and `--basalt-space-nav-inset` tokens, and a browser regression
checks both themes and rail modes. Utility names are not evidence of variable
names; read the installed stylesheet before using a custom-property expression.

The same pass found a header whose action strip extended beyond the mobile
viewport despite `scrollWidth` reporting no overflow, because its parent clipped
the excess. Year selection now has a bounded native Select, breadcrumbs use the
package's shrinking region, and narrow-screen project links remain available in
the navigation drawer. Check visible action bounds and keyboard reachability,
not just the document's scroll width, when accepting a responsive shell.

The first full browser run also compared the permission groups using two separate
geometry reads during the desktop-to-mobile re-render. It combined the old narrow
card height with the new lower card position and reported an overlap. A fresh
mobile inspection showed a correctly stacked single-column grid. The assertion
now reads both rectangles in one browser layout snapshot and retries that actual
relationship; no fixed delay, relaxed overlap tolerance or layout workaround was
added to make the test pass.

Settled mobile screenshots then exposed a real migration regression: the old
domain Badge kept labels on one line, while the native Badge permits wrapping.
Strategy labels became vertical strings even inside an overflow container. The
domain wrapper now explicitly retains `whitespace-nowrap`; a red/green component
test and a real-browser table check cover it. Search fields also flex instead of
squeezing short action labels. Preserve meaningful domain layout contracts when
replacing primitives, and inspect rendered content rather than overflow alone.

## 2026-10-20 - Mount application chrome at the route boundary

The Basalt control migration preserved a page-owned AppShell wrapper on every
business route. Each page rendered correctly in isolation, but navigation replaced
the entire sidebar DOM: Chrome measured scrollTop dropping from 663 to zero, and
a collapsed rail expanded again. Mobile navigation also lost restored focus when
its header trigger was removed. The existing route-rendering and hover tests did
not check cross-route component identity or persistent local state.

The application now inherits one shared workspace layout using the installed
Basalt template tree. Login stays outside; child-loader errors remain inside the
island. A pathname key resets only the content island, while the layout loader
refreshes available years after navigation and import revalidation. Browser
regressions reproduce the old failures and check DOM identity, scroll, collapsed
groups, history, error recovery and mobile focus. Shell acceptance must exercise
navigation between pages, not just direct page loads. Scroll assertions also wait
for a disclosure's exit animation before recording its final scroll range.
Read its `aria-controls` ID before closing: this Radix version removes the
attribute when closed, so checking a selector built afterward can silently
target a nonexistent element rather than the animated content.
Route checks and screenshots wait for the destination heading as well as its
URL; concurrent React navigation can update history before painting the new page.

## 2026-10-22 - Bound concurrency across parallel quality gates

The v3.1.2 release commit passed its index-snapshot checks with four workers per
Vitest suite, but pre-push failed before any remote update: one API-key interaction
test took 5,143 ms and exceeded its unchanged 5,000 ms timeout. The same test and
all 934 frontend tests had just passed in the commit hook. Pre-push launched the
frontend and Worker suites, native HTTP checks and security scans together, while
both Vitest configurations independently defaulted to the 18-core machine's
available parallelism. The commit hook's worker limit did not carry over.

Both test configurations now cap their workers at four so direct runs, pre-push
and CI share the bounded concurrency already used by the index-snapshot gate.
No timeout, assertion, retry policy, test selection or coverage floor changed.
Validate concurrency at the composed gate, not only one successful test command;
independently reasonable parallel defaults can contend when combined.

The production smoke probe also reused a global `getByText("已撤销")` assertion
from the first key issuance check. Issuance, scope enforcement and revocation all
succeeded, but the final assertion matched historical revoked keys as well as
this run's key. The probe now scopes the status assertion to the uniquely named
key row. Persistent production history is not an empty fixture: identify the
resource created by the current probe instead of assuming globally unique status
text. The temporary key was already revoked, and no financial writes occurred.
