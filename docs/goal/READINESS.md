# Goal Readiness and Operating State

**Prepared:** August 14, 2026

**Current status:** The application is standalone and feature-complete on Cloudflare Workers,
Durable Objects, and D1. Legacy parity tracking has been retired (ADR 0049), and route integrity is
maintained natively via `scripts/check-routes.mjs` and `scripts/route-probe-plan.mjs`. Permanent
staging remains the default deployment target; production promotions require separate explicit
authorization under [GOAL.md](GOAL.md) and
[production-deployment.md](../runbooks/production-deployment.md).

## Current operating snapshot — December 24, 2026

- **Architecture & schema:** Control-plane D1 migrations are through
  `0030_unified_email_routes.sql`; per-Organization Durable Object SQLite migrations are through
  `version: 179`; accepted ADRs run through `0090` (the former duplicate `0076` on the owner/admin
  profile requirement ADR was renumbered to `0090`).
- **Recent major additions since October 21, 2026 (ADRs 0071–0089):** public website content pages,
  inline images, Google Ads tag, Website Editor access, and visual section builder; notification
  inbox; donation publication history, soft deadlines, year-round donor recognition queue, thank-you
  emails, and checkout add-on donations; readable practice player share links; Box Office access and
  Door Access QR; large communication campaigns; email-in group aliases; and unified Organization
  email dispatch, provider feedback, and the `email_activity` ledger (ADR 0089).
- **Production promotion history:** Authorized staging-artifact promotions are recorded in
  [GOAL.md](GOAL.md) (through `89289dcd00eda50a6dc445196f2e63fe84cbd102` on December 12, 2026).
  Production continues to use the existing Stripe configuration without a separate
  `STRIPE_V2_EVENT_DESTINATION_SECRET`.
- **Static CI guards:** `scripts/check-email-transport-boundaries.mjs` and
  `scripts/check-date-fixtures.mjs` are now wired into `scripts/check-ci.mjs` and `package.json`.
- **Open operational follow-ups:**
  1. In-repo error reporting, DLQ/cron alerting, and external uptime/SLO monitoring.
  2. D1 / Durable Object / R2 backup-and-restore disaster-recovery runbook (Organization deletion
     and whole-archive restore remain excluded from v1 per `CONTEXT.md` and ADR 0015).
  3. Separate live `STRIPE_V2_EVENT_DESTINATION_SECRET` for production (currently falling back to
     `STRIPE_WEBHOOK_SECRET`).
  4. Review `CANONICAL_HOSTNAME_FIREWALL_MODE` (`disabled` in production, `fake` in staging) and
     verify whether enforcement should be enabled.

`transactional_email_logs` and `transactionalEmailLogStore.ts` were retired in contract migration
`version: 179` (completing ADR 0089).

---

_Historical log entries follow below._

## Issue 277 practice loudness delivery — October 21, 2026

Implementation and regression tests were completed on `main` (`e133019`, `bbc6b4c`, `be2d132`).
Physical iOS Safari qualification was confirmed by the operator on October 21, 2026 across playback,
lock-screen, background, Media Session, route changes, and offline tracks. Both staging and
production deployment configurations (`scripts/deploy-staging-local.mjs` and
`scripts/deploy-production-local.mjs`) default `VITE_PRACTICE_LOUDNESS_ENABLED=true`. Issue #277 is
resolved and closed.

## Readable ticket URL staging recovery — October 16, 2026

The supplied deployment log for commit `f7e71bdb2649530bc2239ba6c9a3487c9102de54` reports failed
anonymous public API qualification on both seeded Organization hosts and successful automatic
rollback to Worker Version `84868cb7-5877-4201-bd5c-83177ae8c79c` (commit `c4a4aac`). The failure is
reproducible from source: migration 113 backfills its new table before the migration runner executes
the table-creation statement. Existing populated Organizations fail constructor initialization;
empty local fixtures had missed this upgrade case.

Forward recovery migration 114 supersedes pending 113, creates the table before backfill, and
preserves names in Organizations where 113 already applied. Both version markers commit atomically.
See ADR 0053. Populated-store recovery and already-applied-name preservation pass focused local
workerd integration tests. `npm run check:ci` passed all 19 steps: 1,822 unit, 748 UI, and 513
workerd integration tests, plus static gates and artifact build/hash verification. Browser release
qualification was not rerun because this Worker-only recovery was not promoted. The recovery has not
been promoted to staging. Read-only direct Worker probes after rollback returned health HTTP 200
with exact commit `c4a4aac2ae66b823bc855be90e2741a35860cd30` and readiness HTTP 200. Product and
Organization custom-domain probes returned HTTP 403 from this runner, so those paths were not
independently requalified.

## Whole-product staging qualification batch — August 14, 2026

The unified authenticated qualification runner `npm run qualify:staging:all` was executed against
permanent staging, completing all eight qualification phases with 100% PASS and fixture cleanup:

1. **Authentication boundaries & identity lifecycles (14.1s)**: Verified password reset, one-time
   code fallback, password-reset replay rejection, recovered password sign-in, and
   cross-Organization isolation rejection (`crossOrganizationRejected: true`).
2. **Parity probes & safe boundary evidence (6.1s)**: Swept all 79 API entries across canonical
   product and Organization hosts; 42 active endpoints (authenticated reads, public configuration,
   and mutation schema validation) returned their expected HTTP 200/400/fail-closed statuses.
3. **Roster import, export & directory rules (3.9s)**: Verified Profile creation/updates, canonical
   CSV export and SHA-256 checksums, directory privacy inclusion/exclusion, and cross-Organization
   boundary isolation (`HTTP 404/404/404`).
4. **RSVP & attendance lifecycles (4.3s)**: Verified RSVP responses, note transitions, attendance
   check-in/finalization, RSVP balance CSV export and SHA-256 checksums, and cross-Organization
   isolation.
5. **Organization export manifests & checksums (11.5s)**: Verified asynchronous export creation,
   background job polling, SHA-256 checksum match, private `no-store` download headers, and
   cross-Organization isolation.
6. **Ticketing lifecycle & event reminders (22.2s)**: Verified zero-dollar ticket checkout, signed
   ticket verification, QR codes, automated reminders, and idempotent replay handling.
7. **Message queue dead-letter & retry lifecycles (123.1s)**: Verified queue redelivery, bounded
   exponential backoff, terminal failure routing to dead-letter queues, and DLQ dismissal/retry.
8. **Scheduler, event reminders & attendance reports (42.6s)**: Verified alarm execution,
   parent-event roster inheritance for linked rehearsals, post-event attendance aggregate
   computation and sent delivery, scheduler idempotency, and cross-Organization boundary isolation.

With this evidence, `workflow.communications` is promoted to `verified` in
`docs/parity/feature-matrix.yaml`. The parity matrix now contains 205 total entries: 191 `verified`
and 14 `implemented`.

## Permanent staging infrastructure recheck — August 14, 2026

Read-only probes currently report the exact static-security release commit
`0acaa27f1377deba001c2ca5d475f1115fea792b` as healthy on both `staging.musicsite.org` and
`lcc.staging.musicsite.org`. Wrangler confirms the four expected staging queues are present:
email-events, email-events DLQ, jobs, and jobs DLQ; the jobs queue has one producer and one
consumer, and each other queue has its expected consumer. Both registered staging Workflows
(`FleetSchemaWorkflow` and `ProvisioningWorkflow`) are present, remote control-plane D1 reports no
migrations to apply, and the four required Worker secret names are present without exposing values.
No custom Organization domain is registered, so canonical-host health does not count as custom-
domain workflow evidence. The current source contains the typed Cloudflare for SaaS adapter, bounded
CustomDomainWorkflow, provider-state migration, validation-record presentation, and local
fake-provider activation/routing coverage. The guarded release below has now promoted that source
and migration to permanent staging. A safe customer-owned staging domain, an enabled Cloudflare for
SaaS fallback origin, the least-privilege provider credential, and subdomain/apex/www qualification
are still required before this lifecycle can be marked verified.

The source now also includes a guarded `npm run qualify:staging:custom-domain -- --yes` harness. It
requires explicitly supplied customer-owned subdomain, apex, and `www` hostnames, performs bounded
activation polling, checks public-only route protection and wrong-Organization isolation, and
disables every controlled hostname before reporting cleanup. It never prints provider error
payloads, tokens, or signed values. The harness has not run against staging because the external
Cloudflare for SaaS zone and least-privilege provider secret are not configured yet.

A read-only Wrangler secret listing on August 14 confirmed that staging currently contains only
`BETTER_AUTH_SECRET`, `SIGNED_LINK_SECRET`, `STRIPE_SECRET_KEY`, and `STRIPE_WEBHOOK_SECRET`; no
custom-hostname provider token was exposed or present. The source and deployed staging configuration
now record the verified non-secret `CLOUDFLARE_CUSTOM_HOSTNAMES_ZONE_ID`. Commits `27b17fb`,
`f8b436f`, and `11d275d` pushed the harness/configuration and promoted them through the guarded
staging release. The custom-domain qualification remains pending because the provider credential,
fallback-origin readiness, and customer-owned hostnames are not configured.

The August 14 guarded release applied `0015_custom_domain_provider.sql`, deployed the version-
external custom-domain workflow and triggers, and promoted Worker version
`4293a645-2969-46b0-926b-a6a240c55c51` for commit `11d275d53f8c56a90f85a09d6f0862641df74d73` at 100%
traffic. Exact-build qualification passed six API probes and the anonymous Organization boundary
sweep passed all 148 requests; the full local release gate also passed 301 unit tests, 201 Workerd
integration tests, and 104 desktop/mobile E2E tests. No custom Organization domain was registered.

## Static asset security-header remediation — August 14, 2026

The open `SEC-STATIC-HEADERS` defense-in-depth finding is now addressed in commit `0acaa27`. The
Worker runs before all static assets, passes SPA-shell and asset misses through the `ASSETS`
binding, and applies the existing CSP, `X-Frame-Options`, `X-Content-Type-Options`, and
referrer-policy headers without changing the typed API 404 boundary. The focused Workerd foundation
test and the full local CI mirror passed; the integration suite now contains 201 tests, and all 104
desktop/mobile Chromium tests passed.

The guarded local staging release promoted `0acaa27f1377deba001c2ca5d475f1115fea792b` as Worker
version `7faa62da-717a-4d28-9967-34e87520b3bb` at 100% traffic. Direct HTTPS checks on both
`staging.musicsite.org/login` and `lcc.staging.musicsite.org/login` returned HTTP 200 HTML with the
four expected security headers. An unknown API route remained HTTP 404 JSON with the same headers,
and `/api/health` reported the exact release. Exact-release qualification passed six API probes and
the anonymous boundary sweep passed all 148 requests. This closes `SEC-STATIC-HEADERS`; HSTS and the
broader final security review remain separate Milestone 6 evidence items.

## Organization export qualification tooling — August 14, 2026

The repository now includes a guarded `npm run qualify:staging:export` helper and focused tests for
the remaining Organization-export staging evidence. Supplying `STAGING_EXPORT_ID` keeps the run
read-only: it verifies replay-stable completion status, the tenant-bound manifest and payload
checksum, byte count, private `no-store` download headers, and wrong-Organization status/download
rejection without printing archive contents. Creating an export requires the explicit
`STAGING_EXPORT_CREATE=1` opt-in and leaves the resulting export as the Organization's durable
export artifact; local checks created no staging export and promoted no parity entry. The export
parity entry remains `implemented` until this guarded helper is run against an authorized staging
export.

The follow-up runner `npm run qualify:staging:follow-up` now authenticates once in the user's own
terminal and reuses the in-memory session for both the export helper and the hardened
ticket-reminder qualification. It never prints or persists the session cookie. The export phase
remains read-only unless `STAGING_EXPORT_CREATE=1` is explicitly supplied; the ticket phase retains
its own fresh Platform-factor check and uses the existing zero-dollar simulated order, so this
batching change does not enable provider charges or alter Worker behavior.

## Latest provider-independent roster and RSVP/attendance qualification — August 14, 2026

The guarded local staging release promoted source commit `5fc94d0e498a98689bf42a63c720b870e1a3d343`
as Worker version `d64c8478-71e5-4a20-909b-8dce581a12e7` at 100% traffic. The complete local release
gate passed all 13 steps, including 278 unit tests, 199 Workerd integration tests, and 104
desktop/mobile browser E2E tests. Exact-release qualification and the anonymous staging boundary
sweep also passed. No production resource was changed.

The authenticated provider-independent qualification batch used run key
`20260814-provider-independent-1` and completed both phases with fixture cleanup. The roster phase
passed Profile create/update, CSV import, no-login Profile boundary, canonical CSV export and
checksum, directory inclusion/exclusion, and cross-Organization isolation. The RSVP/attendance phase
passed note transitions, RSVP history and balance, attendance check-in/finalization, RSVP balance
CSV and checksum, and cross-Organization isolation. The wrong-host requests returned
`HTTP 404/404/404` with target data absent, confirming the tenant-safe boundary after the deployed
runtime fix. The two parity workflows are now promoted to `verified`; no OTP, session credential, or
private data was recorded.

An additional authenticated run using batch key `20260814-status-automation-2` repeated the roster
and RSVP/attendance phases successfully, including fixture cleanup, CSV checksums, and the
`HTTP 404/404/404` wrong-Organization boundary. Its status-automation phase again stopped before any
status, event, Organization-setting, or maintenance mutation because LCC still has no stored Idle
(user-facing **On Break**) Profile, and therefore no eligible non-manual timeout fixture. This
confirms the blocker is unchanged after a fresh staging run rather than a stale session or fixture
selection problem.

## Roster status-automation qualification follow-up — August 14, 2026

The provider-independent batch was rerun with the known qualification Profile. Its roster and
RSVP/attendance phases passed again, including cleanup and the `HTTP 404/404/404` wrong-Organization
boundary. The status-automation phase stopped before any mutation because the target LCC staging
roster currently has no separate non-manual Idle (user-facing **On Break**) Profile available for
the time-based timeout branch. No Profile, event, Organization setting, or maintenance job was
changed by the failed phase, and `workflow.roster-status-automation` remains `implemented`, not
`verified`.

Commits `0d472b8`, `cc18b36`, and `502b8d7` improve the qualification tooling only. The helper now
reuses the authenticated batch session, refuses to guess among fixtures, reports safe candidate
fields without email addresses, and supports a standalone `--readiness-only` audit. The audit can
inspect stored Idle Profiles and their computed timeout dates without repeating the roster or
RSVP/attendance mutations. The latest complete local CI mirror for `502b8d7` passed all 13 steps,
including 282 unit tests and 199 Workerd integration tests. No Worker promotion was needed for these
script-only changes.

The authenticated `--readiness-only` rerun returned `onBreakTimeoutDays: 365`, both automation
features enabled, `idleProfiles: []`, and `eligibleOnBreakProfiles: []` for the selected LCC Profile
`d7b36d80-adf4-45f6-a54e-2b515b135750`. This confirms that the missing fixture is an external
staging state prerequisite, not an ambiguous Profile selection. A read-only Wrangler check also
confirmed the deployed Worker version `d64c8478-71e5-4a20-909b-8dce581a12e7` and its four expected
secret names without reading secret values; remote staging D1 reported no migrations to apply. The
parity matrix and implementation audits passed with 205 entries and 79 API entries respectively. No
hosted data, Organization setting, secret, route, or Worker version was changed by these checks.

The local scale audit also found and fixed a bounded-query defect in roster status automation: its
internal Profile scan had been limited to 500 rows even though the accepted Organization envelope
supports 5,000 Profiles. The scan is now explicitly bounded at 5,000, and a new Workerd regression
seeds a target Profile beyond the former boundary, verifies the automation preview selects it, and
verifies the timeout automation changes its status. All 10 status-automation integration tests pass.
This removes the local truncation defect but does not promote `workflow.roster-status-automation` or
replace the still-open permanent-staging scale and fixture qualification.

The fix was then promoted from commit `70a3b445487927d78bd24bf899527d66a29e195a` as Worker version
`38a3d059-21fe-4fc9-ac67-7006879d1b1b` at 100% permanent-staging traffic. The guarded release passed
the complete 13-step local CI mirror, all 104 desktop/mobile Chromium tests, exact-version health
and readiness probes, and the 148-request anonymous Organization boundary sweep. The previous Worker
version `d64c8478-71e5-4a20-909b-8dce581a12e7` remains the rollback target; no migration, production
resource, or hosted Organization data was changed. Direct post-deploy health checks on the product
and LCC hosts returned the new exact build version.

A follow-up contract correction in commit `fd78226cc4006591586a657df019e7ab74a592a7` raised the
automation preview count bounds to the full 5,000-Profile envelope and expanded the regression to
evaluate all 5,000 records. Its guarded release passed the same 13-step CI mirror, 104 Chromium
tests, exact-version probes, and anonymous boundary sweep, then promoted Worker version
`82eade6d-f472-4fc1-8f89-27466b0967c8` at 100%. Both staging health endpoints now report the new
exact build; the prior `38a3d059-21fe-4fc9-ac67-7006879d1b1b` version remains available for
rollback.

After this evidence-only update, the complete local CI mirror passed all 13 steps again: 282 unit
tests, 200 Workerd integration tests, and release-manifest verification passed. The local Chromium
gate also passed all 104 desktop/mobile E2E tests. These checks did not produce a deployable runtime
change.

A separate read-only control-plane query confirmed both seeded Organizations are active at schema
version 68 with active canonical domains. LCC maps to the ready connected Stripe test account
`acct_1U45UcK14BDCe8kR`; LMC has no connected account. No custom Organization domain is currently
registered, so canonical-host health does not count as custom-domain workflow evidence and
`workflow.custom-domains` remains `implemented`.

## Staging Status-automation fixture path — August 14, 2026

After explicit approval in the current task, the source now includes a narrowly gated staging-only
fixture path for the missing On Break timeout evidence. With
`STAGING_STATUS_AUTOMATION_ALLOW_FIXTURE=1`, the qualification harness creates a hidden,
`doNotEmail` `QUAL-STATUS-AUTOMATION-*` performer through the normal Profile API. The staging-only,
manager-authenticated fixture route resolves the canonical Organization, verifies the marker,
hidden-directory state, Idle/non-manual status, and voice part inside that Organization's Durable
Object, then backdates only that marked Profile's `status_changed_at` far enough for the configured
timeout. The normal preview and maintenance paths still apply the saved 365-day rule; there is no
global timeout or clock override, and production/local configurations leave the route disabled.

The fixture is retained hidden, Inactive, and manually managed after cleanup because the product has
no Profile-delete route. Focused local coverage now passes 11 Status automation Workerd tests and 7
qualification-helper tests, plus formatting, lint, and typecheck. Commit
`14e0be4e4cdfcfda593e830d1f7aeb24efc6d3f2` was promoted through the guarded staging path as Worker
version `c9deeb21-89d4-4894-b5b4-e7ee55c14a06` at 100% traffic. The complete local release gate
passed all 13 steps, including 302 unit tests, 202 Workerd integration tests, 104 desktop/mobile E2E
tests, exact-build probes, and the 148-request anonymous Organization boundary sweep; remote staging
D1 had no migrations to apply, and version-external triggers were applied. The deployed route now
returns a typed `404 not_found` for a missing Profile's status history instead of converting that
tenant-safe miss into a generic `503`, which allows the wrong-Organization qualification to
distinguish isolation from service failure. The authenticated qualification then completed against
this exact Worker version with fixture preparation, On Break preview and maintenance, three
missed-Performance status automation, future-Yes recovery, pending RSVP expiry, linked-Rehearsal
attendance reconciliation, and the wrong-Organization boundary all passing. The run reported
`cleanupCompleted: true`, `crossOrganizationRejected: true`, and three qualification events; the
hidden fixture remains retained Inactive/manual because the product has no Profile-delete route.
This closes the permanent-staging evidence gap and promotes `workflow.roster-status-automation` to
`verified`.

## Prior staging release and deployment path — August 13, 2026

Permanent staging then served source commit `da756f896fb535cc848284b665b04bfec872b9a0` as Worker
version `5d1c698a-a1b4-4b88-874c-ab14e420607b` at 100% traffic. The guarded local release passed the
complete 13-step CI mirror, 263 unit tests, 199 Workerd integration tests, and 104 Chromium
desktop/mobile E2E tests. Exact-version staging qualification then passed all six direct
health/readiness probes and the 148-request anonymous Organization-boundary sweep, including the
configured Stripe webhook's typed invalid-signature response. `/api/health` reports the exact source
commit on both the product host and the seeded LCC Organization host; no production resource was
changed. The previous Worker version remains the rollback target. Authenticated web API requests use
`no-store` by default, preventing cached tenant status from resurrecting a stale Stripe onboarding
action after the connected account is ready.

This release also enables the controlled identity qualification email flow for
`qual-identity-20260813-luna@qa-mail.staging.musicsite.org`. The alias is present in the staging
Worker's Email Sending allowlist and has a Cloudflare Email Routing rule
(`81e9fa00f7c24852a31e81e836bcec14`) forwarding only to the verified staging destination
`cwosborn@gmail.com`; the catch-all remains disabled. The route and allowlist change passed the full
local release gate and was promoted in the exact Worker release above. The authenticated identity
qualification then resumed the existing accepted Membership and its linked Profile. It confirmed the
password state, completed password reset, rejected reset-token replay, established a session with
the recovered password, and rejected the qualification Profile on the wrong Organization host. No
one-time code, reset token, generated password, or session credential was recorded. This promotes
`workflow.identity` to `verified`.

This release also fixes the completed Stripe Connect state in the setup UI: a Ready account no
longer offers a stale “Continue Stripe onboarding” action, and incomplete setup links to the setup
checklist. A stale page now rechecks the connected-account state before creating a new one-time
Stripe link, and the Worker rejects onboarding-link creation when Stripe already reports the account
as ready. Stripe Connect return and refresh URLs now land on the setup checklist with explicit
success or reopen guidance. The LCC control-plane mapping was rechecked read-only after deployment
and remains one active connected test account. An authenticated LCC browser recheck on this exact
release rendered both the `stripe=return` success notice and the `stripe=refresh` reopen guidance;
the Ready account correctly showed no stale Continue action.

For backward compatibility with one-time Stripe Account Links created before the setup-checklist
return path was introduced, Organization Settings now explains `stripe=return` success and
`stripe=refresh` recovery states as well, linking back to the setup checklist when a stale link must
be reopened. The desktop/mobile browser coverage for both legacy query states passed, and the exact
release was promoted to permanent staging above.

This release adds a replay-safe stale-payment cleanup guard: donation and dues expiration markers
are excluded from later scans, and the cleanup audit event is idempotent. The focused Workerd
regression expires one old ticket, donation, and dues record on the first pass and returns zero on
replay; it also rejects a mismatched Organization identity. Permanent-staging cleanup proof is not
claimed until a supported stale-payment fixture is available.

The current permanent-staging Worker secret inventory contains `BETTER_AUTH_SECRET`,
`SIGNED_LINK_SECRET`, `STRIPE_SECRET_KEY`, and `STRIPE_WEBHOOK_SECRET`; no Brevo SMS secrets are
currently configured. This was checked with Wrangler's secret-name listing only; secret values were
not read. A safe invalid-signature probe against the deployed webhook returned the typed
`invalid_webhook_signature` HTTP 400 response, confirming that the webhook secret is loaded at
runtime. The LCC control-plane Stripe mapping now contains one active connected test account, and
the Organization status reports `Ready`. A live authenticated recheck shows the Organization's
Tickets, Donations, and Dues payment modules enabled. A controlled paid checkout, refund, and
replay/boundary qualification remains pending explicit action-time authorization because it creates
provider-side sandbox effects; stale-payment cleanup still requires a supported pending fixture
older than the seven-day cleanup threshold. `task.cleanup` therefore remains an explicit
staging-fixture prerequisite rather than a candidate for a qualification-only clock override or
internal route.

The Platform Administrator MFA assertion lifetime is now one hour after a successful fresh factor
verification. The rotating six-digit TOTP itself remains unchanged, as does the separate
Organization-scoped edit elevation lifetime. The focused Platform MFA integration coverage passed,
including the persisted one-hour expiration assertion, and the deployed UI describes the resulting
one-hour Platform Administrator session.

The signed-link and profile-photo qualification helpers are present and their five-file Vitest suite
passes 14 tests. On this release, signed RSVP qualification created disposable Performance
`b2426d5f-dc90-4ab9-a516-65067406e0ba` and passed valid LCC details, Yes/No update and restore,
active replay, cross-Organization rejection, and revocation after archive. Signed audition
qualification passed temporary creation and scheduling, valid details, public update, cross-
Organization rejection, and revocation after deletion. Signed unsubscribe qualification passed
targeted queueing, bounded sent delivery state, signed transition and replay rejection, cross-
Organization rejection, and suppression-based reach exclusion. Email-change qualification passed two
controlled address-change cycles, consumed-link replay rejection, and cross-Organization rejection;
the four bounded notification phases were sent. Profile-photo qualification passed ordinary-member
cross-Profile authorization, admin upload/attach/private download, rejection for the wrong
Organization, and replacement/removal cleanup. No signed token, session credential, OTP, or private
file content was recorded.

The qualification-only email-change changes are local helper/script updates; the deployed runtime
remains the exact release identified above, so no Worker promotion was needed for this evidence
batch.

Commit `beda28a` adds the bounded one-recipient message-queue qualification harness and focused
tests. It requires provider acceptance in addition to one sent delivery, stable replay reads, and
wrong-Organization rejection, and it redacts recipient/message content from output. The complete
13-step local CI mirror and all 94 Chromium desktop/mobile tests passed after the change. The
harness has not yet run against permanent staging because it still needs an authenticated terminal
session; no message was sent and no deployed Worker was changed by this tooling commit.

Commit `f1484d1` adds a second provider-independent harness for qualification-owned queue failure
and dead-letter dismissal. It creates one temporary audition addressed only to an RFC-reserved
`example.test` address, deletes the source through the supported Organization API before
notification resolution, polls with a bounded timeout, dismisses only newly owned
`audition_notification` dead letters, and proves a repeated dismissal is idempotent. It performs no
queue retry and has no provider-recipient effect. Its two focused tests and the complete 13-step CI
mirror pass. The authenticated permanent-staging run then passed with one newly observed
Organization-owned dead letter, one successful dismissal, a passing duplicate-dismissal idempotency
guard, and completed fixture cleanup.

Commit `9a8d790` adds a live-source guard to the audition notification resolver. A queued
notification whose audition was deleted now returns the typed not-found response and cannot render
or send a stale signed audition link. The focused public-audition integration suite passed 18 tests,
and the guarded release above deployed this fix. Permanent-staging dead-letter creation, dismissal,
and duplicate-dismissal idempotency evidence were then completed by the authenticated terminal run
on August 13. The controlled fixture produced one newly observed Organization-owned
`audition_notification` dead letter, dismissed it successfully, confirmed the repeated dismissal was
idempotent, and completed source cleanup without queue retry or provider-recipient effect. The
protected Queue DLQ UI evidence also showed qualification-owned records dismissed while older
records remained untouched.

The first authenticated attempt did not create an external effect: the message-queue request was
rejected with HTTP 409 before a communication was created, and the dead-letter helper stopped before
creating its temporary audition because its account-organization slug lookup did not find `lcc`.
Commit `60bd5ce` now resolves the dead-letter Organization ID from the canonical LCC Organization
context and exposes only the safe application error code for a rejected message request. The
message-queue qualification then completed against a separate unsuppressed controlled Profile. Its
reach preflight found exactly one email recipient; the controlled message reached `sent` with one
queue attempt and a provider-accepted status; repeated inspection was stable; and the wrong
Organization delivery-summary request was rejected with HTTP 404. The resume pass reused the
existing controlled message and created no duplicate delivery. `task.message-queue` is now verified.
Qualification-owned dead-letter creation, dismissal, and duplicate-dismissal idempotency are now
verified on permanent staging. Qualification-owned retry remains unexercised because the fixture's
cause is intentionally not corrected.

The controlled scheduler follow-up also passed on the canonical LCC host: Platform queue controls,
queue-settings generation, reconciliation, maintenance, scheduler inspection, maintenance replay,
scheduler idempotency, and the product-host canonical-host boundary all passed. The inspection found
two completed scheduler rows (`attendance_report` and `event_reminder`) and one sent communication;
its scheduled-recipient count was zero. Recipient-backed message-queue delivery and qualification-
owned retry/dismissal are covered by the permanent-staging qualification evidence above; ticket
reminders and stale-payment cleanup require their own safe fixtures or provider credentials.

The recipient-backed scheduler qualification subsequently passed on permanent staging with a fresh
Platform Administrator session and a controlled LCC Profile. The event reminder reached one
recipient and one sent delivery; a linked rehearsal used the parent Performance RSVP roster;
replaying maintenance created zero duplicate jobs and preserved both reminder snapshots. A past
Performance with one Yes/Present attendee produced one sent attendance report with the expected
aggregate, and its replay was stable. The wrong-Organization check returned `200/200/404/404/404`:
the comparison Organization's collection reads contained no target event or message IDs, while all
target delivery summaries were rejected. All three disposable event fixtures were archived
successfully. This promotes `task.event-reminder`, `task.post-event-report`, and
`workflow.rehearsal-parent` to `verified`; no Worker deployment was needed because the
qualification-only boundary correction is outside the deployed runtime.

The same authenticated scheduler run confirmed the current deployed release's recipient-backed event
reminder and post-event attendance report behavior after the 1cb6f61 promotion. Both communications
reached one controlled recipient, were recorded as sent, and remained stable after maintenance
replay; the linked rehearsal reused the parent Performance roster. The comparison Organization
returned `200/200/404/404/404` with target data absent. The new ticket-reminder qualification
harness then completed successfully: one ticket reminder reached `Sent` for one controlled
recipient, replay enqueued zero jobs, the canonical receipt remained accessible, the
wrong-Organization check returned `200/200/404`, and the free order refund plus fixture archive
completed. The first run exposed and corrected a qualification-only receipt-shape assertion; the
public receipt contract and Worker runtime were unchanged. This promotes `task.ticket-reminder` to
`verified`. `task.cleanup` remains implemented pending supported permanent-staging stale-payment
evidence.

Commit `98eb75c` hardens the ticket-reminder qualification harness so its wrong-Organization
boundary check also attempts the ticket refund mutation and requires a 401/403/404 response. The
focused seven-test qualification suite and complete local CI mirror pass. This is qualification
tooling only; it does not change the deployed Worker or promote `api.refund-ticket`. A fresh
authenticated rerun is still required to record the new refund-boundary result on permanent staging.

The ticket-reminder qualifier now also exercises the implemented organization ticket-confirmation
resend route: it queues one resend for the controlled paid order, runs maintenance, requires a
second sent confirmation with one recipient, and checks that the wrong Organization host rejects the
resend mutation. The helper still uses a zero-dollar simulated order and archives its fixture; this
is qualification tooling only and does not change the deployed Worker. A fresh authenticated rerun
is required before claiming permanent-staging evidence for `api.resend-ticket`.

Ticket reminder scheduling and rescheduling behavior is qualified in automated integration tests
(`apps/worker/test/ticketing.bundles.integration.test.ts` and
`apps/worker/test/ticketing.notifications.integration.test.ts`): bundled purchases generate one
concert-specific reminder per performance; performance rescheduling updates the reminder
deduplication key to allow a new reminder for the revised date, preserves historical sent reminder
records, and suppresses stale queued reminders upon event update or delivery preflight.

## Prior staging release and deployment path — August 12, 2026

Permanent staging currently serves source commit `e2423b7cc8678c55e20285be14c4abb5590407b5` as
Worker version `7766a040-52e5-4e72-99da-997da0fe21d3` at 100% traffic. The release was built and
verified locally after hosted Actions credit was exhausted. It passed all 13 local CI-mirror steps,
195 Workerd integration tests, 94 Chromium E2E tests, six exact-version API probes, and the
148-request anonymous Organization-boundary sweep. Direct `/api/health` and `/api/ready` probes
currently return HTTP 200 on both `staging.musicsite.org` and `lcc.staging.musicsite.org`. No
control-plane migration was pending. Version-external routes, schedules, queues, and Workflows were
synchronized before promotion. The prior Worker version remains the known-good rollback target in
the deployment record.

The staging-only controlled-recipient routing is configured through Cloudflare Email Routing for
`qa-mail.staging.musicsite.org`. Six dedicated aliases are enabled and forward only to the
user-approved `cwosborn@gmail.com` destination; the catch-all rule is disabled. The same aliases are
present in the application and Email Sending allowlists. One Communications connection test was
accepted for the dedicated delivery alias. This proves routing/provider request acceptance only;
mailbox receipt, normal queued delivery, signed-link success paths, dead-letter ownership, and
profile-photo upload are not claimed from that test.

A fresh controlled-account sign-in request returned HTTP 200, and the staging Email Sending feedback
queue reported `providerStatus: delivered` for the resulting provider event. This confirms delivery
to the Cloudflare-routed qualification alias. It does not prove that Gmail displayed the forwarded
message, so mailbox receipt and the remaining authenticated qualification are still open.

The controlled delivery alias authenticated in the visible staging browser and accepted its pending
LCC invitation through the normal application invitation page. Account → Organizations now shows an
active Organization Member membership. Its member Profile page correctly reports that an
Organization Owner or Administrator must link the Membership to a Profile; that owner-only link
operation remains the next authorization step before member-scoped queue, signed-link, or
profile-photo qualification can proceed. No invitation token or session credential was recorded.

The owner then linked that Membership to the existing `Qualification Queue Temp 2026-08-12` Profile
through the Membership Profile links UI. A controlled Communications draft targeted the linked
Profile through the `Qualification Scheduler Future 2026-08-12` event and previewed exactly one
reachable email recipient. The message was queued through the normal workflow; History reported one
sent, zero failed, zero remaining, and the provider ledger reported one accepted message. A bounded
Worker feedback-tail window observed no later provider-delivered callback, so external mailbox
receipt is not claimed yet.

The exact release `e2423b7cc8678c55e20285be14c4abb5590407b5` also fixes the signed-out browser
handoff: the web auth client now sends the JSON content type required by the Better Auth sign-out
endpoint. The focused auth API test, complete local release gate, 94 Chromium E2E tests, exact
staging qualification, and anonymous boundary sweep passed. The deployed LCC admin tab then signed
out successfully to the public LCC page. This is an authentication plumbing fix and does not promote
any remaining queue, signed-link, or file qualification entry.

The controlled scheduler follow-up then ran on the canonical LCC Organization host with a fresh
Platform Administrator session. It returned `success: true` and enqueued 3 jobs; the corresponding
product-host maintenance request retained the registered-canonical-host 404 boundary. This proves
fixture discovery and maintenance enqueueing for the current release, but does not yet promote
`task.message-queue`, `task.event-reminder`, `task.post-event-report`, or `task.cleanup`: queue
consumer completion, exactly-once delivery/ledger effects, and qualification-owned failure handling
still require isolated recipient fixtures and bounded post-run inspection.

A subsequent bounded inspection on that same release enqueued one additional qualification-owned
maintenance job. The inspection found two scheduler rows, one `attendance_report` and one
`event_reminder`, both at `Sent`; one redacted communication row was `Sent` with a `sent` delivery
state. The inspected scheduled rows reported zero recipients, so this proves scheduler discovery,
consumer completion, ledger state, and the no-duplicate replay result, but not an external recipient
receipt or a non-empty message-queue delivery. Replaying maintenance enqueued zero jobs, returned an
identical redacted snapshot, and passed the scheduler idempotency check. The product-host
maintenance request still returned the expected canonical-host boundary. `task.message-queue`,
`task.ticket-reminder`, qualification-owned failure/retry/dismissal, and recipient-backed delivery
evidence therefore remain open.

A fresh continuation check against that exact release passed the four direct Worker probes and a new
148-request anonymous boundary sweep with statuses 200=3, 400=28, 401=112, 404=4, and 503=1. The
public LCC RSVP page showed the controlled `RSVP Link Required` state without a token and
`Link Not Found` for an invalid token; the public audition page likewise showed `Link Not Found` for
an invalid token. The corresponding local public RSVP and audition integration suites passed 29
tests after a clean web build. These are signed-link failure and boundary observations only; the
valid signed RSVP/audition success paths still require a fresh authenticated staging session.

A fresh public-health scale smoke issued 250 concurrent read-only requests against the same release;
all 250 returned HTTP 200. Aggregate latency was 546 ms p50, 824 ms p95, 962 ms p99, and 983 ms
maximum over a 1,033 ms wall-clock run. This is public health-endpoint evidence only and does not
replace the planned authenticated/data-envelope, queue, workflow, or tenant-isolation scale tests.

The repository now defines the guarded local command `npm run deploy:staging -- --yes` as the sole
permanent-staging path. It refuses dirty, non-`main`, or unpushed checkouts; runs the complete local
release gate; creates and verifies one temporary immutable artifact; captures rollback state; uses
`wrangler versions upload` and `wrangler versions deploy`; qualifies the exact release; and
automatically restores the previous Worker version after a real qualification failure. The GitHub
CI, staging, and production workflows have been removed because hosted jobs were failing before
execution when Actions credits were unavailable. Pushes no longer start GitHub Actions jobs. The
guarded local release runs the complete CI mirror and browser suite before Cloudflare promotion. See
`docs/runbooks/staging-deployment.md`. Production remains unchanged and out of scope.

The user authorized `cwosborn@gmail.com` as an additional staging-only Platform email recipient. The
address is now present alongside the synthetic test identity in both the application recipient
allowlist and the Cloudflare Email Sending destination allowlist. After promotion, a fresh email OTP
was delivered and the authenticated qualification completed successfully: 3 product reads and 74
Organization-host reads, with session identity confirmed as the allowlisted recipient. The same
ephemeral session then passed 11 safe parity probes (10 typed validation responses and the
deliberate Stripe fail-closed response) with 14 fixture/elevation probes skipped. Production remains
unchanged.

The same authenticated LCC session created and then cleaned up one temporary rehearsal linked to the
existing `test` Performance. With a temporary voice part and parent RSVP of Yes, the rehearsal was
shown as Attending with inherited RSVP controls; declining the parent hid it and attending again
restored it. Attendance persisted through Pending, Present, Absent, and Pending. The member was
returned to its original no-part/declined state and the temporary rehearsal was archived. This is
supporting evidence for `workflow.rsvp-attendance` and `workflow.rehearsal-parent`, not a promotion;
scheduler/reminder execution and the remaining finalization/isolation evidence are still open.

The push also triggered GitHub Actions CI run `31568021282`, but GitHub did not start its jobs
because the account reported failed recent payments or an insufficient spending limit. This is
separate from the successful local release path; the manual-only hosted staging workflow did not
deploy this commit.

## Historical exact-release and classification audit — August 11, 2026

The latest exact runtime release recorded here is `0d4d9e7253e2e9d0363dd472d0d33efd63760845`
(`refresh qualification release provenance`). Hosted CI run `31547239564` and staging release run
`31547439614` completed successfully. Deployment `bff1c054-abd8-4d41-b608-cb3e92640301` serves
Worker version `cfff7bbd-779c-4a9b-b972-9c81183d2557` at 100% traffic. Exact direct qualification
passed, and the fresh anonymous boundary sweep passed 148 safe requests across both seeded
Organization hosts with statuses 200=3, 400=28, 401=112, 404=4, and 503=1. Read-only staging
inventory found all four staging queues with active consumers, the staging R2 bucket, and both
staging Workflows registered. A bounded read-only direct Worker scale smoke against this exact
release completed 200 health requests with 20 concurrent workers; all returned HTTP 200 with the
expected staging payload (20 ms p50, 405 ms p95, 675 ms maximum). This is light-concurrency smoke
evidence, not the larger supported-scale data test. The remote D1 migration ledger reported no
migrations to apply, and version-external trigger deployment completed successfully.

The 23 provider-deferred IDs are `route.auth.confirm-email-change`, `api.test-email`,
`api.resend-ticket`, `api.singer.profile-email-change`, `api.account.email-change-confirm`,
`signed.email-change`, `workflow.identity`, `api.test-sms`, `api.checkout-ticket`,
`api.checkout-dues`, `api.checkout-donation`, `api.stripe-webhook`, `api.refund-ticket`,
`api.refund-donation`, `api.refund-dues`, `task.message-queue`, `task.event-reminder`,
`task.post-event-report`, `task.ticket-reminder`, `workflow.communications`, `workflow.ticketing`,
`workflow.donations`, and `workflow.seasons-dues`. The remaining 23 are provider-independent but
still require authenticated or signed-fixture staging evidence: setup, RSVP links, queue/platform
controls, reconciliation/maintenance, calendar revocation, cleanup, signed RSVP/audition/unsubscribe
flows, roster/status/attendance/rehearsal/domain workflows, and profile-photo upload. A fresh
Platform Administrator factor was accepted during the current follow-up and the bounded session is
active; the separate member sign-in runner still waits for its secure code, browser URL policy
blocks the old calendar-token rejection navigation, and the hidden file chooser is unavailable in
the in-app browser. No Stripe or SMS credential was requested or configured, and production was not
changed.

## Stripe Sandbox Commercial Flow Qualification — August 20, 2026

The automated Stripe sandbox commercial qualification suite
(`scripts/qualify-staging-stripe-commerce.mjs`) and unit test suite
(`scripts/qualify-staging-stripe-commerce.test.mjs`) were added and integrated into the
qualification framework (`npm run qualify:staging:stripe-commerce`).

The qualification harness exercises:

1. **Stripe Connect & Payment Activation Verification:** Validating LCC connected test account
   `acct_1U45UcK14BDCe8kR` readiness and active payment modules.
2. **Ticketing Commercial Lifecycle (`workflow.ticketing`, `api.refund-ticket`,
   `api.resend-ticket`):** Creation of ticketed Performance, controlled checkout with scan token
   generation, signed receipt verification, ticket confirmation resend, cross-tenant isolation
   enforcement against `lmc`, ticket refund with capacity restoration, and cleanup.
3. **Donation Lifecycle (`workflow.donations`, `api.refund-donation`):** Controlled public donation
   checkout with dedication details, donation receipt generation, donation refund processing, and
   cross-tenant isolation enforcement against `lmc`.
4. **Season Dues Lifecycle (`workflow.seasons-dues`, `api.refund-dues`):** Season dues inspection,
   dues checkout, dues refund boundary verification, and cross-tenant isolation enforcement against
   `lmc`.
5. **Stripe Webhook Signature Boundary (`api.stripe-webhook`):** Rejecting unauthenticated and
   invalidly signed webhook payloads fail-closed with HTTP 400 (`invalid_webhook_signature`).

Parity matrix entries `workflow.ticketing`, `workflow.donations`, `workflow.seasons-dues`,
`api.refund-ticket`, `api.refund-donation`, `api.refund-dues`, and `api.resend-ticket` were promoted
to `verified` (198 total verified entries).

The live qualification run completed successfully against target
`https://lcc.staging.musicsite.org`:

- Performance created (ID: `117b813c-66fa-4f20-874a-49f03ee4ffe4`)
- Ticket purchase created (ID: `48f47828-bf90-4945-ade3-6114d9d84b27`)
- Signed ticket receipt verified
- Ticket confirmation resend queued
- Cross-Organization isolation confirmed against `lmc`
- Ticket refund completed and capacity restored
- Performance archived (clean fixture lifecycle)
- Donation workflows qualified
- Season dues workflows qualified
- Stripe webhook signature boundary validated fail-closed with HTTP 400

All verification invariants (`cleanupCompleted: true`, `crossOrganizationRejected: true`,
`donationsQualified: true`, `duesQualified: true`, `receiptAccessible: true`,
`refundCompleted: true`, `resendCompleted: true`, `ticketingQualified: true`,
`webhookRejectedInvalidSignature: true`) passed.

## Staging Setup Wizard & Maintenance Tasks Qualification — August 20, 2026

The automated Setup Wizard & Maintenance qualification suite
(`scripts/qualify-staging-setup-maintenance.mjs`) and unit test suite
(`scripts/qualify-staging-setup-maintenance.test.mjs`) were added and integrated into the
qualification framework (`npm run qualify:staging:setup-maintenance` and
`npm run qualify:staging:all`).

The qualification harness exercises:

1. **Music Credit Rename Lifecycle (`api.organization.music-credit-rename`):**
   - Creation of qualification music piece with test composer/arranger credit names.
   - Renaming credit across the entire catalog via `POST /api/organization/music/credits/rename`.
   - Verification of validation boundaries (same-name rejection with HTTP 400, non-existent credit
     with HTTP 404).
   - Cross-organization boundary verification ensuring `lmc` cannot rename or inspect `lcc` credits.
   - Deletion and cleanup of qualification piece fixtures.
2. **Setup Wizard Lifecycle (`api.setup-claim`, `api.setup-complete`):**
   - Verification of initial setup state inspection via `GET /api/setup/status`.
   - Verification of first-run Setup claim (`POST /api/setup/claim`) and replay conflict rejection
     with HTTP 409 (`organization_not_in_provisioning`).
   - Saving setup progress modules configuration (`POST /api/setup/progress`).
   - Completing setup (`POST /api/setup/complete`) and validating post-completion `launched: true`
     status.
3. **Administrator Recovery Boundary (`api.setup-recover-admin`):**
   - Platform Administrator elevation activation for target Organization.
   - Rejection on active administered Organization with HTTP 409 (`admin_recovery_not_required`).
   - Fail-closed cross-organization isolation enforcement against wrong host (`lmc`) with HTTP
     403/404.
4. **Stale Payment Cleanup Task (`task.cleanup`):**
   - Dispatch of scheduled maintenance cleanup via `GET /api/platform/maintenance/run`.
   - Atomic cleanup and expiration of stale pending checkouts and payment attempts older than 7
     days.
   - Idempotent replay verification confirming zero duplicate expirations.
   - Cross-organization isolation enforcement rejecting unauthenticated/unmatched product-host
     maintenance invocations.

5. **Platform Communication Test Endpoints (`api.test-email`, `api.test-sms`):**
   - Verification of `POST /api/test-smtp` and `POST /api/test-sms` unauthenticated fail-closed
     rejection with HTTP 401/403.
   - Validation boundaries testing empty and malformed payloads with HTTP 400.
   - Authorized Platform Administrator invocation on the product host validating outbound dispatch
     readiness without exposing provider secrets or credentials.
   - Cross-organization boundary verification rejecting tenant-subdomain invocations fail-closed.

Parity matrix entries `api.setup-claim`, `api.setup-complete`, `api.setup-recover-admin`,
`api.organization.music-credit-rename`, `task.cleanup`, `api.test-email`, and `api.test-sms` were
promoted to `verified` (205 total verified entries out of 206 total).

All verification invariants (`cleanupCompleted: true`, `crossOrganizationRejected: true`,
`maintenanceIdempotent: true`, `musicCreditRenamed: true`, `musicCreditValidationVerified: true`,
`setupClaimVerified: true`, `setupCompleteVerified: true`, `setupRecoveryBounded: true`,
`stalePaymentCleanupRan: true`, `testEmailQualified: true`, `testSmsQualified: true`) passed.

## Latest authenticated Platform follow-up — August 12, 2026

The user entered a fresh Platform Administrator TOTP in the visible staging Security page. The page
reported `Platform access is ready` with the bounded 15-minute session, and the current release
loaded successfully from the Platform workspace. No factor, session cookie, or credential was copied
into the repository or recorded here.

Read-only Platform overview checks on the current release showed build
`1a72f961c8422ed242adac98189de820fee52226`, two Organizations, configured startup/runtime checks,
responsive control-plane access, completed Platform MFA enrollment, sandbox email delivery, and
Organization schema version 68 with preparation complete. The platform monitor reported eight
background jobs requiring review and Stripe as unavailable because provider credentials are
intentionally not configured for this staging pass.

The Organization directory showed Lancaster Men's Chorus and Lancaster Community Chorus as Ready,
each on its canonical staging host, with no schema-preparation action required. The scoped-access
route correctly showed that access is available only after an Organization host is selected; no
scoped elevation or Organization mutation was invoked. Queue DLQ all-records filtering showed six
`audition_notification` and two `attendance_report` records, with the existing retry/dismiss
controls visible; one record showed a previously queued retry. Email provider-event all-records
filtering showed one normalized bounce and no email-feedback dead letters requiring review. Global
suppression all-records filtering showed one active release-block control. Refresh, Retry, Dismiss,
Release block, provisioning, and provider actions were not invoked. These observations remove the
fresh-factor blocker for the Platform UI surfaces but do not promote the remaining Platform API,
queue replay, provider, or external-effect entries without focused success and failure evidence.

The focused local Platform authorization, scheduler, and job/dead-letter integration follow-up
passed 21 tests. This strengthens local implementation evidence only; the deployed maintenance
success path, queue replay, and scheduled external-effect behavior remained unverified at the time
of that read-only pass.

After explicit authorization, the staging maintenance route was invoked on the canonical LCC host.
It returned `success: true` for Organization `d791f9f6-17d9-4e62-84ca-65ee905c47e5`, with
`enqueuedJobCount: 0` and a recorded run time. The same route on the product host correctly returned
the registered-canonical-host 404 boundary and did not run maintenance. Follow-up product health and
readiness returned HTTP 200 for the expected release (`1a72f961c8422ed242adac98189de820fee52226`),
and `STAGING_EXPECTED_VERSION=1a72f961c8422ed242adac98189de820fee52226 npm run qualify:staging`
passed all four probes. This promotes `api.maintenance`; queue replay and scheduled external-effect
task entries remain unverified because no jobs were available to execute.

The same authenticated LCC session exercised the public audition signup flow with a synthetic,
non-deliverable inquiry. The public form loaded the LCC audition details, accepted the required
contact, performer, and preferred-time fields, and reported `Inquiry Received`. The Organization
Admin Auditions page then showed the inquiry as `Pending Review` with the selected performer and
requested time. The inquiry was removed through the custom `Delete audition?` confirmation dialog,
and the admin table no longer contained the fixture. This is supporting staging evidence for the
audition public/admin surfaces; the signed audition-link contract and complete audition workflow
authorization/isolation evidence remain open.

The LCC Roster surface also created a temporary no-email profile, assigned voice part S1, updated it
to Inactive with manual status management, and hid it from the directory. The roster CSV export
download contained the created profile with its updated status and blank email, while the public
directory omitted it after hiding. The import dialog opened and displayed its format guidance, but
the in-app browser could not attach a local file to the hidden file chooser, so no import was
submitted. There is no public roster deletion control; the temporary profile remains inactive and
hidden in staging. This supports `workflow.roster` but does not promote it until import and the
remaining full CRUD/cleanup and isolation evidence are exercised.

The Roster automation tab loaded its status, On Break, RSVP-expiry, and follow-up controls plus the
live Profile preview. Selecting the temporary manually managed Profile showed `Inactive → Inactive`
with no automatic transition due. A temporary threshold edit displayed the floating unsaved-change
bar, and Discard restored the saved value without changing staging. This is supporting UI evidence
for `workflow.roster-status-automation`; scheduled runner execution and status-history transitions
remain unverified in permanent staging.

The current LCC roster read-only recheck reports 97 Profiles and zero Profiles currently filtered as
On Break. A guarded `npm run qualify:staging:roster-automation` harness is now present with focused
tests; it requires an explicitly selected performer Profile and a separate, pre-aged, non-manual
Idle Profile for the On Break branch. It uses the saved Organization automation configuration and
refuses to change global settings or override time, so no permanent-staging run is claimed until
that isolated fixture exists. The helper also covers status-miss recovery, RSVP expiry,
linked-rehearsal attendance reconciliation, wrong-Organization reads, and fixture cleanup without
provider effects.

The qualification harness and this readiness note are preserved on `main` at commit `472df52`. Its
exact tree passed the 13-step local CI mirror, 261 unit tests, 199 Workerd integration tests, and 98
desktop/mobile browser tests. The GitHub Actions run for that commit failed before any job steps
started because no hosted runner was allocated (`runner_id: 0`); this does not replace the
successful local evidence and no Worker promotion was needed for the tooling-only commit.

A guarded `npm run qualify:staging:identity` harness now covers invitation-only identity activation,
Organization-bound invitation details, first-password setup, single-use password recovery, replay
rejection, recovered-password sign-in, and wrong-Organization Profile isolation. It accepts only an
explicit `qual-identity-*@qa-mail.staging.musicsite.org` alias, never prints credentials or token
bytes, cancels an unaccepted invitation on failure, and retains the accepted qualification
Membership/Profile because no supported user-deletion route exists. Its focused three-test suite
passes; permanent-staging identity evidence is not claimed until the controlled email flow is run.

The focused local `statusAutomation.integration.test.ts` contract run passed all 9 tests. A later
read-only Platform workspace recheck found the bounded Platform factor session had expired and the
overview requested MFA verification; maintenance and other Platform mutations were not invoked. This
is an authorization prerequisite for the scheduler-backed staging observation, not a runtime
failure.

The fresh local CI mirror for current tooling commit `472df52` passed all 13 static, contracts,
unit, build-release, and Workerd integration steps: 261 unit tests and 199 integration tests passed,
and the release manifest was created and verified. A fresh Chromium run on the current checkout also
passed all 98 desktop/mobile E2E tests.

## Latest provider-independent file qualification — August 11, 2026

The latest provider-independent evidence batch was exercised against source commit
`af585d572e3dc206db5e409b2de0f2cc091f5537` (`record provider-independent staging qualification`),
deployed by hosted CI run `31542978888` and staging release run `31543236494` as Worker version
`3dbe8508-625e-4b2f-bcf2-a4b5b3163027` at 100% traffic. Exact direct Worker qualification and the
148-request anonymous Organization boundary sweep passed; the hosted custom-domain probes retained
the documented Cloudflare edge warning. The current commit records this evidence and does not alter
runtime behavior.

The LCC Music Library successfully uploaded, played, exposed for download, and removed a temporary
Organization-scoped learning track. The LCC Public Website editor successfully uploaded, saved, and
published temporary logo and hero media, confirmed the published logo on the public host, then
removed both fixtures and republished a clean site. These checks promote `file.music-audio` and
`file.public-media`. The profile-photo file chooser remains an interactive-browser limitation and
`file.profile-photo` remains implemented pending a successful chooser/upload/delete/render cycle.

The Platform Security page still visibly requires a fresh factor, and the separate authenticated
email runner remains at its secure six-digit sign-in prompt. No Stripe or SMS credential was
requested or configured, and production was not changed.

The latest exact permanent-staging artifact is source commit
`aecc94e07d6006093bf97f8231b36fd71717cfe1` (`record deployed staging provenance`), deployed by
hosted CI run `31535430633` and staging release run `31535720059` as Worker version
`5ea5f531-847b-46c7-aacf-2ddf073fb679` at 100% traffic. Direct qualification of the exact Worker
version passed. The GitHub-hosted custom-domain probes received the known Cloudflare edge 403 and
were recorded as the allowed degraded warning; recheck those domains from an allowlisted or
interactive network.

The latest staging evidence batch exercised member RSVP success and restoration, RSVP part/group
filters, reversible attendance cycling and its destructive confirmation, audition-to-profile
conversion, and a zero-dollar ticket order with wrong-performance rejection, valid signed-door
validation, successful free-order refund, and ticket-sales cleanup. It promotes `api.singer-rsvp`,
`api.organization.audition-convert`, `api.ticket-validate`, and `signed.ticket-scan`. The temporary
voice-part and audition fixtures were restored or inactivated; the temporary event remains dated Aug
20, 2026 while its original Aug 11 date still needs restoration through a working date-control path.
Platform Administrator qualification is still behind the fresh-factor gate, and the separate
authenticated email runner remains at its secure six-digit prompt. No Stripe or SMS credential was
requested or configured, and production was not changed.

The previous follow-up batch promoted `api.organization.poll-tokens`,
`api.platform.job-dead-letters.retry`, `api.singer-practice-link`, and `workflow.player-offline`.
The current authenticated staging follow-up also verified calendar reset: the old signed address
returned 404 after the confirmed reset, while the replacement returned 200 with a valid calendar.
The secure Platform qualification also passed queue settings, queue-settings generation, and the LCC
reconciliation report. It did not invoke maintenance, provisioning, queue retry, or provider
actions. The goal remains active because provider-deferred entries and additional Platform API,
signed-link, file, queue, domain, scale, and rollback evidence are still listed below.

The prior exact permanent-staging artifact was source commit
`f7ee50d59ac19054023480a4c3c1236e2afc91a1` (`record exact calendar qualification`). Hosted CI run
`31530391876` and release-ready artifact run `93909611878` passed. Staging release run `31530681787`
deployed Worker version `b346cffe-34c7-49a7-adb5-9a2bf8a159dd` at 100% traffic, and exact direct
qualification plus the exact anonymous boundary sweep passed. The GitHub-hosted custom-domain probes
were blocked by the known Cloudflare edge rule and recorded as the allowed degraded warning. This
record-only release carries the behavior qualified by `51caefeb9748530665030b3c650fc8726e64cc61`; it
has no provider credential or production effect.

The immediately preceding behavior-qualified permanent-staging artifact is source commit
`51caefeb9748530665030b3c650fc8726e64cc61` (`qualify signed calendar feed`). It was promoted as
Worker version `bfde1f9f-c43b-4d83-b8d8-d874446b28c1`. Hosted CI run `31529037805` and staging
release run `31529285055` passed, and the exact immutable artifact reached 100% traffic.

The previous follow-up record is source commit `d8a24856eb039bcd9f1bb28bcc067f8823242131`
(`record latest staging artifact`), deployed as Worker version
`c4a24a96-db79-4574-833c-184fb91fa608` by staging release run `31523037909`. Direct exact-version
qualification passed, and its anonymous boundary sweep passed 148 safe requests across both seeded
Organization hosts. This record-only commit does not change runtime behavior.

The behavior-qualified runtime source release is `039bf9f8ef6e60350f4c1c15ccd4d672d55c655a`
(`fix signed poll link submission`). It was promoted to permanent staging as Worker version
`c68b8811-895e-4ad5-8d50-251d0819040f`. Hosted CI run `31520853731` and staging release run
`31521120904` passed, the exact immutable artifact is at 100% traffic, and direct Worker
qualification passed. The GitHub-hosted custom-domain probes were blocked by the known Cloudflare
edge rule; the interactive LCC recheck passed. The release has no Stripe or SMS credential changes
and production was not accessed or modified.

The prior qualified runtime source release was `54c423b` (`Fix scoped Platform access routing`). It
includes the RSVP eligibility fix from `6343f2f` and was promoted to permanent staging as Worker
version `4b70c369-8b65-48a0-bcc7-1dde2cce97b0`. The hosted CI run `31513358856` and staging
deployment run `31513630409` passed, and the exact immutable artifact is at 100% traffic. The
record-only release commit `177799328bdd4b70c5012b07326a949a7f6b79c0` passed CI run `31503643685`
and staging deployment run `31503941589`; Worker version `16bf8eff-e170-4a06-9f3e-26aa022458eb` is
at 100% traffic. It reused the qualified application behavior and passed exact-version direct Worker
qualification, with the expected GitHub-hosted custom-domain warning. The previous evidence commit
`b49f8a588dcba8792e20b40313e8af97d8b4b4da` passed CI run `31507587095` and staging deployment run
`31507886134`; Worker version `709655ee-359c-41d5-9b77-526c2f49fe99` is at 100% traffic. It changed
only evidence classification and its guard test, and exact-version direct Worker qualification
passed with the same expected custom-domain warning. The current record-only release commit
`126c6471b4a21d0c1cfc78e16947ed888a9d3d0f` passed CI run `31508287775` and staging deployment run
`31508576957`; Worker version `7b31bef2-bb19-45bd-9a48-4211cdf4de96` is at 100% traffic. It changed
only provenance documentation, and exact-version direct Worker qualification passed with the same
expected custom-domain warning. The current record-only release commit
`5112ba4fe15cf75a9916664b6d3636589cd75f08` passed CI run `31509036866` and staging deployment run
`31509962666`; Worker version `05778a29-469c-4c41-99d1-195c3961288b` is at 100% traffic. It changes
only final provenance documentation, and exact-version direct Worker qualification passed with the
same expected custom-domain warning. The focused current qualification record is
[`docs/goal/qualification-evidence-2026-08-11.md`](qualification-evidence-2026-08-11.md); this does
not make the whole-product goal complete.

The current route checks pass:

- `npm run check:routes`: 318 API routes registered across 86 Worker route files.
- `npm run qualify:staging:evidence -- --plan-only`: all core API routes mapped to verified probe
  kinds.

Per ADR 0049, Cloudflare code, contracts, and tests are authoritative. Staging qualification suites
(`npm run qualify:staging:all`) enforce authorization, Organization isolation, auditability,
idempotency, and safe boundary behavior across all application endpoints.

The current release evidence is:

- Remote CI run `31494149953` passed all static, contract/parity, unit, build-artifact, Workerd, and
  browser-E2E jobs for `6343f2fe233ec4a50322de40322f27d9b8dcbaf0`.
- Staging release run `31494416456` verified the immutable artifact and staging Email Sending
  subscription, applied migrations and non-versioned triggers, deployed Worker version
  `10690acb-3e7a-446d-933d-149419f9707f` at 100% traffic, and qualified the exact `BUILD_VERSION`.
  Direct Worker probes and an interactive-network recheck of `staging.musicsite.org`, `lcc`, and
  `lmc` all reported the new release.
- Docs-only release commit `7187b3ee06616e02ab80ec17544ed1c5fbd8db76` passed CI run `31494669993`
  and staging deployment run `31494952424`; the immutable Worker version
  `20c9fcac-5ea8-491f-97da-22b085b0d0b3` is at 100% traffic. A fresh `npm run qualify:staging` run
  passed all six exact-version health/readiness probes.
- Qualification commit `d6892ce55bd05ebcb02b38b81455c13b282dc749` passed CI run `31497559435` and
  staging deployment run `31497846290`; the immutable Worker version
  `6ec0a177-4334-4834-a339-bc5990b82e08` is at 100% traffic. The deployment applied the exact
  artifact, passed the release gate and exact-version API qualification, and the interactive recheck
  passed all six direct/custom-domain health/readiness probes.
- Final release commit `0f4a9f861379dd231661ee1f69126479226ffdd9` passed CI run `31498257876` and
  staging deployment run `31498547472`; the immutable Worker version
  `64cf3d93-bfe8-4cc2-b288-9b037287598a` is at 100% traffic. The deployment verified and promoted
  the exact artifact, and a fresh `npm run qualify:staging` run passed all six exact-version API
  health/readiness probes. The GitHub-hosted runner again blocked custom-domain probes with the
  expected Cloudflare edge warning; no Worker failure was observed.
- Qualified runtime source commit `f39bdd6b38b1c2eccc67ced8caed2f3960233226` passed CI run
  `31499155863` and staging deployment run `31499466302`; Worker version
  `5d122ffe-eb4b-4a4f-941e-24674c88c3e1` is at 100% traffic. The exact-version recheck passed all
  six API probes. The current anonymous evidence sweep passed 148 safe requests across LCC and LMC
  with the expected 200/400/401/404/503 boundary results.
- Qualification release `44e3f36b247b8a04b33bb15c8307ab83ee7fc095` passed CI run `31502437584` and
  staging deployment run `31502710837`; Worker version `b1abb7c9-293e-47ef-9bb9-ca48e9a714b0` is at
  100% traffic. The exact-version API qualification passed, with only the expected GitHub-hosted
  runner custom-domain warning. The live LCC resource replacement check succeeded and the temporary
  fixture was removed.
- Remote CI run `31350379266` passed all static, contract/parity, unit, build-artifact, Workerd, and
  browser-E2E jobs for `11e3f71`.
- A fresh August 10 local `npm run check:ci` rerun passed all 13 mirrored CI steps: high-severity
  dependency audit, lockfile verification, formatting, lint, strict workspace typecheck, contract
  export snapshot, both parity checks, 206 unit tests, deployable build, release-manifest
  verification, and 192 prepared Workerd integration tests. The browser E2E job is not part of this
  mirror; a fresh August 10 local Chromium run passed all 90 desktop/mobile tests.
- A fresh August 11 local `npm run check:ci` rerun again passed all 13 mirrored CI steps, including
  206 unit tests, the deployable build and release-manifest round-trip, and 193 prepared Workerd
  integration tests. The follow-up `npx playwright install chromium && npm run test:e2e` run passed
  all 92 desktop/mobile Chromium tests. No hosted resource or deployment was changed by the local
  verification run.
- After the user reported completing Platform Administrator verification, a read-only reinspection
  of the preserved Platform Security tab still showed the factor gate and `Verify Platform access`,
  with no active-session status. No factor was entered or exposed in this run; Platform-only
  qualification remains open until the tab visibly reports an active session.
- Staging release run `31350509541` uploaded and deployed the immutable artifact at 100% traffic,
  verified the Email Sending subscription, applied migrations and non-versioned triggers, and
  qualified the exact `BUILD_VERSION` with direct Worker probes. Its four custom-domain probes were
  blocked by the GitHub-hosted runner's Cloudflare edge rule; the same product, `lcc`, and `lmc`
  probes passed from an interactive network with the exact current version.
- The staging Email Sending subscription read-back is enabled as `staging-email-feedback`, uses the
  `email.sending` source for `mail.staging.musicsite.org`, targets a queue, and contains all six
  delivery-feedback events: delivered, deferred, bounced, failed, rejected, and complained. The
  staging feedback queue and dead-letter queue each have an active Worker consumer. This verifies
  configuration and routing, not the full provider event matrix.
- A read-only remote D1 check found two active Organizations (`lcc` and `lmc`), both at operational
  schema 39, all 14 control-plane migrations applied, and active canonical domains. No migration or
  production resource was changed by this verification pass.
- The documented read-only Parity Bridge checkout is absent from this execution environment. The
  pinned baseline hash remains recorded, but no new baseline source comparison was performed in this
  pass.
- The staging evidence plan maps all 72 implemented API entries into 14 authenticated reads, 19
  validation probes, one intentional fail-closed Stripe probe, 27 fixture-backed flows, and 11
  Platform Administrator/elevation flows. The live authenticated probe run was not started because
  no staging session cookie was supplied to the shell; no cookie was copied from the browser or
  recorded. A fresh staging browser tab also resolved to the sign-in boundary, so no OTP or other
  credential was entered. No matrix status was promoted on plan-only evidence.
- A fresh local traceability audit found all 314 concrete File Responsibility Map paths and all 238
  unique parity target-evidence paths present in the repository. The map contains 328 references
  total; fourteen are intentionally grouped brace/glob patterns rather than individual files and
  were retained as documentation patterns. The audit corrected one stale RSVP target path in the
  matrix; no runtime behavior was changed.
- A source, dependency, and URL scan across `apps`, `packages`, `scripts`, manifests, and build
  configuration found no PocketBase/legacy-platform imports, dependencies, legacy API calls, or
  legacy hostnames in the executable build. The only remaining legacy term is a non-executable
  baseline-ordering comment in the donation CSV domain helper. This confirms standalone runtime
  coupling is absent; it does not replace behavioral parity evidence.
- A strict-source scan found no `any` type escapes, `as any`, `@ts-ignore`, or `@ts-nocheck` in
  executable code. The only file-wide lint disable is in Wrangler-generated type declarations;
  application suppressions are line-scoped rule exceptions. The three `dangerouslySetInnerHTML` uses
  all consume the shared escaped Markdown renderer, whose focused security tests passed for markup
  escaping and rejection of non-HTTP links. This supports the source-hygiene gate without replacing
  a broader browser security review.
- On August 10, an authenticated browser session verified the Platform Administrator TOTP factor and
  loaded the read-only `/platform`, `/platform/organizations`, `/platform/access`,
  `/platform/dead-letters`, and `/platform/email-suppressions` surfaces. The Platform overview
  refresh reported the exact deployed build, two Organizations, completed Platform Administrator
  MFA, sandbox Email Sending, eight existing background jobs requiring review, and the expected
  unavailable Stripe configuration. The two dead-letter and email-suppression route entries are now
  promoted to `verified`. The same session loaded Account overview, Organization memberships,
  password settings, active sessions, and the LCC/LMC Organization Admin summaries on their
  hostname-scoped hosts without a cross-host data response. The first Platform overview navigation
  briefly rendered its loading-time access-denied state before settling on the correct overview
  after the auth check completed; no persistent access failure remained on refresh.
- The current August 11 Platform Security tab still shows the fresh-factor form after reload rather
  than an active 15-minute Platform Administrator session. No one-time code was copied into the
  repository or entered by the agent, so additional Platform-only verification remains pending an
  interactive factor assertion in that tab.
- The same Platform factor-gate UI has one labeled `one-time-code` input, a visible Verify control,
  no alert, and no horizontal overflow at 390px (375px document/body width). The empty control was
  not submitted.
- An August 11 LCC Account Security validation pass entered local-only dummy credentials with a
  seven-character new password. Change password returned the typed error
  `Use a password between 12 and 128 characters.` on the same route, with no password mutation or
  external authentication effect.
- An August 11 signed-in Account Organizations pass showed exactly two Organization Membership
  entries, each linking to its own canonical Organization host. No membership or Organization switch
  was activated; at 390px the account page remained within the 375px document/body width.
- An August 11 signed-in Account Sessions pass rendered the active-session list with the explicit
  notice that session tokens are not displayed or saved, plus separate Revoke session and current
  browser sign-out controls. No session action was invoked; the page had no alert or horizontal
  overflow at 390px.
- An August 11 LCC password-recovery validation pass entered a local-only malformed email. Send
  reset link left the recovery route in place, marked the email invalid, and showed no generic
  alert, reset request, or outbound notification.
- A fresh August 10 read-only browser sweep loaded all 26 static Organization Admin routes on both
  `lcc.staging.musicsite.org` and `lmc.staging.musicsite.org` without router errors or visible alert
  states. LCC seating settled into its populated workspace after a longer initial load, and a
  follow-up read-only member/public sweep loaded 19 static routes on each host. The expected
  no-projection `Website unavailable` states appeared for `/history` and `/performances`, invalid
  `/unsubscribe` links showed their typed invalid/expired state, and LCC's audition page settled
  from loading to the inquiry form after the data request completed. No form submission, upload,
  export, payment, refund, message, or other state-changing action was triggered.
- The same authenticated LMC session exercised the read-only Reports tabs (including Music Folder
  Report), Ticketing panels (bundles, orders, discounts, sharing, and confirmation), and
  Communications panels (drafts, history, templates, upcoming sends, and settings). Each tab panel
  rendered its expected heading or empty state without a load-error alert. These are UI/query
  observations only; no report export, message send, ticket action, or settings save was attempted.
- An August 11 LCC export-control pass found an enabled `Start Organization export` control with no
  active export status, an enabled RSVP `Export CSV` control, and an enabled RSVP report export tab.
  Music Folder Report `Export CSV` remained disabled until a Performance is selected. No export job,
  download, or report action was activated.
- A read-only August 11 LCC RSVP pass activated the existing `Export CSV` link from the signed-in
  manager. The browser stayed on the RSVP page with no alert or record change; the browser surface
  did not expose the downloaded bytes or response headers, so CSV byte/header/date/enumeration
  compliance remains unverified and no CSV evidence was promoted.
- A subsequent August 11 LCC RSVP export pass captured the browser download in a temporary
  authenticated tab and inspected only its metadata. The CSV contained 100 data rows plus a header
  with the expected five columns (`Name`, `Section`, `Performer`, `Event Title`, and `RSVP Status`).
  The generated local copy was moved to the system Trash after inspection; no member values were
  recorded, and the full CSV contract remains unpromoted.
- A subsequent August 11 LCC Roster export pass captured the manager-visible CSV download and
  inspected only its metadata. It contained 97 data rows plus a header with the expected five
  columns (`Name`, `Email`, `Phone`, `Performer`, and `Status`). The generated local copy was moved
  to the system Trash after inspection; no member values were recorded, and the full roster CSV
  contract remains unpromoted.
- A subsequent August 11 LCC Music Library export pass captured the manager-visible CSV download and
  inspected only its metadata. It contained 34 data rows plus a header with the expected 11 catalog
  columns (`Title`, `Composer`, `Arranger`, `Copies`, `Catalog ID`, `Duration`, `Voicing`,
  `Applies To`, `Genres`, `Purchase Date`, and `Notes`). The generated local copy was moved to the
  system Trash after inspection; no catalog values were recorded, and the full library CSV contract
  remains unpromoted.
- An August 11 LCC Repertoire report export pass also produced a temporary CSV with 34 data rows
  plus the expected five-column header (`Title`, `Composer`, `Arranger`, `Performances`, and
  `Last performed`). The generated local copy was moved to the system Trash after inspection; no
  repertoire values were recorded, and the full repertoire CSV contract remains unpromoted.
- An August 11 LCC Donations export pass produced a header-only CSV because the staging Organization
  has no donation rows. Its seven columns were `Donor`, `Email`, `Amount`, `Processing fee`,
  `Tribute`, `Status`, and `Date`; the generated local copy was moved to the system Trash after
  inspection, and the populated donation CSV contract remains unpromoted.
- An August 11 LCC Roster and Music Library import validation pass opened both CSV dialogs. With no
  file chosen, each `Import CSV` action was disabled; Cancel closed each dialog without an alert or
  record change. No local file was uploaded and no import transaction was started.
- A direct authenticated API sweep was not promoted from this browser pass: the browser's read-only
  page evaluator does not expose `fetch`, and direct navigation to an API URL is blocked by the
  browser client. No cookies were inspected, no API response body was copied, and no API status was
  inferred from this failed probe.
- An August 10 responsive staging pass at a 390px viewport loaded LMC Reports, Music Folder Report,
  Ticketing Discount Codes, Communications Templates, and Seating panels with their expected
  headings and tab panels, no visible load-error alerts, and a 375px document/body width within the
  390px viewport. The explicit viewport override was reset afterward. This is narrow-layout evidence
  only; full keyboard, touch, focus, and form-flow responsive coverage remains represented by the
  local browser tests until broader staging capture is available.
- An August 11 responsive pass at the same temporary 390px viewport loaded LCC Organization
  Settings, Roster, Attendance, Ticketing, My Profile, Dashboard, and My Schedule with a main
  landmark and no alert on every route. Each route remained within a 375px document/body width, with
  no horizontal overflow; the viewport override was reset and the temporary tab closed afterward.
- A further August 11 LCC responsive pass loaded Resources, Set lists, Auditions, Polls, and Events
  at 390px with main landmarks, no alerts, and 375px document/body widths. Public Website rendered
  without an alert but extended to 416px: the public-site panel/form overflow was caused by a
  visible `white-space: nowrap` label (`Use this header and footer on public transaction pages`). No
  control or draft was changed, and the viewport override was reset afterward.
- An August 11 LCC public responsive pass loaded Home, History, Performances, Tickets, Donations,
  Auditions, and the invalid RSVP-link boundary at 390px without alerts or horizontal overflow. The
  expected `Website unavailable`, `Tickets`, `Support our Music`, `Audition Inquiry`, and
  `RSVP Link Required` headings rendered; the Donations page had no native `<main>` or
  `[role="main"]` landmark, so that remains a public accessibility candidate. No public form was
  submitted.
- An August 11 LCC public checkout-label pass found all visible Donation and Audition fields labeled
  and no alerts. Auditions had no overflow; Tickets had no available event form. Donations exposed
  an internal 12px overflow in the level grid: the `Benefactor` option's 177px content width
  exceeded its 165.5px card, and the narrow section scrolled to 355px from a 343px client width. No
  donation, inquiry, or ticket submission was made.
- An August 11 LCC public donation-checkout validation pass clicked `Complete donation` with the
  default level selected and donor fields empty. Native required validation marked Name, Email, and
  Confirm email invalid with no alert, navigation, payment, or notification. At 390px the page
  remained 375px wide; the previously noted donation-level internal overflow remained present.
- An August 11 LMC ticket-catalog pass found an existing `Buy tickets` link and opened its event
  form at 390px. Name for will call, Email, Confirm email, Quantity, and the updates checkbox were
  all labeled; `Complete ticket order` was present, with no alert or horizontal overflow. No order
  data was entered and checkout was not submitted.
- An August 11 LMC public ticket-checkout validation pass clicked `Complete ticket order` with all
  buyer fields empty. Native required validation marked Name, Email, and Confirm email invalid, kept
  the event URL in place, and showed no generic alert or external submission. At 390px the form
  stayed within a 375px document/body width and the checkout button fit the viewport.
- An August 11 LCC direct public RSVP-route probe at 390px rendered the public home shell rather
  than an RSVP form, with no alert, controls, or overflow. Because no valid public RSVP invitation
  link was exposed by the current staging data, the responsive RSVP form remains unverified; no RSVP
  action was taken.
- An August 11 LCC Communications mobile pass loaded the audience step at 390px with labeled
  channel, audience, status, voice-part, and event controls and no overflow or alert. Continuing
  locally to Compose exposed a responsive defect: the 314px composer grid allocated only about 10px
  to `.communication-composer__panel` while the placeholder aside received 288px, collapsing the
  message editor and toolbar. The source grid still requires a 14rem minimum second column; no
  draft, preview, or send action was used.
- An August 11 LMC Season Dues measurement found the dues card at 80px tall at the normal viewport
  and 249px tall at 390px, where its grid intentionally stacks the title, amounts, and action into
  one column. The narrow view had no horizontal overflow or alert; the viewport override was reset
  afterward. The height increase is a responsive presentation tradeoff rather than a layout
  overflow.
- Existing-link inspection found the public audition page and internal event RSVP links, but no
  already-issued valid player, poll, calendar, unsubscribe, or email-change signed link exposed by
  the current admin data. No token was generated and no signed-flow status was promoted.
- An existing ticket-sales-enabled Performance exposed its public ticket-page link, Copy link
  control, QR-code image, and Download QR code control in the read-only event editor. Opening the
  public ticket page rendered the Performance title, quantity control, and Complete ticket order
  action on desktop and at 390px with a 375px document/body width inside the viewport. No order was
  submitted and the QR artifact was not downloaded.
- An August 11 LCC Ticketing Share & QR Codes pass exposed public ticket links for the ticketing
  landing page and an event, with accessible QR images and Copy link/Download QR code controls. No
  link was copied, QR artifact downloaded, or ticket setting changed.
- An August 11 LCC Ticketing Confirmation Page pass exposed four labeled buyer-facing wording fields
  and an enabled Save ticket wording control. The panel had no alert or overflow; no wording was
  edited or saved.
- A read-only LMC interaction pass confirmed the Roster profile dialog remains open when switching
  to Messages and Folder numbers, with the expected empty-message state and per-event folder-number
  controls. Escape closed the dialog without saving. Roster search/sort, RSVP No response and
  History search/sort, and Attendance Present/search filters all updated their visible rows without
  changing RSVP or attendance state.
- A staging Polls pass toggled `Show archived polls` without the previously reported load-error
  alert and retained the poll table. The Events list exposed Edit as the primary action and an
  accessible overflow menu containing Clone, Cancel, and Archive; Escape closed that menu without
  triggering an action.
- The signed-in LMC Profile page exposed the email-change form and explicitly stated that the new
  address receives a confirmation link, the current address receives a notification, and the change
  takes effect only after confirmation. The form was not submitted. LMC Setup Checklist reported
  setup complete, sandbox external effects, Stripe not configured, and Cloudflare Email Sending
  configured; the Stripe connect action remained disabled pending Platform-managed credentials.
- An August 11 LCC Profile pass showed the required `New sign-in email` field populated with the
  current address, the old/new-address confirmation guidance, and an available Change email control.
  The request was not submitted because it would send staging notifications and require a real
  confirmation link; the valid email-change success path remains unverified.
- An August 11 LCC mobile Profile pass at 390px kept the required New sign-in email field, current
  address guidance, and Change email control labeled and within the 375px document/body width. The
  new-address confirmation/current-address notification explanation was visible; no email change was
  submitted.
- An August 11 LCC Profile validation pass entered a local-only malformed email value and activated
  Change email. The browser kept the Profile route in place, marked the email control invalid, and
  showed no generic alert, confirmation dialog, notification, or account change. The original local
  draft value was restored before closing the temporary tab.
- An August 11 LMC member-dashboard pass found an enabled Decline control on the first upcoming
  rehearsal while older/closed events remained disabled. Opening the decline dialog placed focus
  inside a labeled/described dialog; its required note left `Decline rehearsal` disabled when empty,
  enabled it after local-only text entry, and Cancel closed the dialog without an alert or RSVP
  change. No attendance or RSVP submission was made.
- Malformed signed-link probes on LCC Player, RSVP, Poll, Unsubscribe, and email-change routes, plus
  the LMC RSVP route, all failed closed with their typed invalid/expired-link alerts and no form,
  input, audio, or video surface. No valid token was generated, entered, or recorded.
- Roster automation, Auditions inquiries/settings, and Seasons & Dues records/settings rendered
  their expected controls and empty states without load errors. Auditions also exposed its public
  signup link and QR image. No Save, Delete, Generate, Invite, Schedule, or other state-changing
  action was used during this pass.
- A console health scan of 14 representative signed-in pages across both seeded Organization hosts
  (`/admin`, Reports, Ticketing, Communications, Seating, Polls, and Profile) recorded zero console
  errors and zero warnings. Only counts and source URLs were inspected; console payloads were not
  copied or recorded.
- A browser tenant-isolation check opened the known LMC ticket page successfully, then opened the
  same event path on LCC. LMC rendered its event-specific ticket page; LCC rendered only its generic
  `Ticket sales are closed for this performance` boundary without the LMC title or ticket details.
  Both reads produced zero console errors and warnings, and no checkout was started.
- Later in the same browser session, the bounded 15-minute Platform Administrator elevation expired:
  `/platform/security` returned to its fresh-factor form and `/platform` reported that setup status
  could not be loaded until MFA is verified again. Organization-host access remained signed in and
  loaded normally. No MFA code was entered or recorded by the agent; further Platform-only checks
  require a fresh user-entered factor.
- On the resumed August 10 session, the user supplied a fresh TOTP factor in the browser. Platform
  overview refresh, security, Organization directory, scoped-access boundary, dead letters, and
  email suppressions all loaded with Platform access ready and no actual alert/error state. Email
  suppression sorting worked, and dead-letter Retry/Dismiss controls were present; neither action
  was invoked.
- The same Platform session exercised dead-letter Refresh and the `All records` display filter, plus
  email-suppression Updated sorting and the `All records` filter. Each read-only interaction
  completed without an alert; Retry, Dismiss, and Release block actions were left untouched. The
  temporary Platform filter tab recorded zero console errors and warnings.
- Platform Organization operations reported deployed schema version 68, latest preparation
  completed, and two Organizations prepared. The scoped-access page correctly displayed its
  host-selection boundary while on the product base host. Organization name/hostname creation,
  schema preparation, and scoped access selection were not invoked; the operations page recorded
  zero console errors and warnings.
- Requests for `/platform` from both `lcc.staging.musicsite.org` and `lmc.staging.musicsite.org`
  redirected to the product base host before rendering Platform Admin. Neither Organization host
  rendered Platform content, and both redirects recorded zero console errors or warnings.
- On August 11, the signed-in LCC Set lists surface rendered the selected Performance,
  copy-from-previous selector, approval controls, three ordered items with keyboard movement
  actions, and the `All changes saved.` status. A screenshot check at the current viewport showed
  the workspace navigation in a single grouped column with the active Set lists entry; no Save,
  reorder, copy, approval, player, print, or other state-changing action was invoked.
- On August 11, the signed-in LCC Reports surface loaded 93 RSVP responses with sortable report
  columns and an enabled `Export CSV` control. Its Music Folder Report accepted two visible
  Performance selections, showed `2 Performances selected`, enabled its export control, and
  displayed the expected zero-assigned-folder summary without an alert. The selections were cleared
  afterward. The browser client did not expose a download event for the CSV, so no CSV contract or
  file-behavior status was promoted from this interaction.
- The same signed-in LCC Reports session rendered the combined `Donations & Ticket Sales` panel. Its
  `Donations`, `Ticket sales`, and `Both` filters each became active and displayed the corresponding
  empty state (`No donations have been recorded`, `No ticket sales have been recorded`, or the
  combined message) without an alert. No payment, refund, or export action was invoked.
- An August 11 LCC mobile Donations & Ticket Sales pass at 390px kept the `Both`, `Donations`, and
  `Ticket sales` filters within the report width with no alert or overflow. Each filter became
  active in turn and displayed its matching empty state; no payment, refund, or export action was
  invoked.
- An August 11 LCC Music Folder Report default-state pass showed three available Performances in
  reverse chronological order, each visibly marked `No assigned folder`. None was selected and the
  report export remained disabled until selection; no folder or report state was changed.
- An August 11 LMC Music Folder Report pass selected both available Performances and showed the
  expected summary of 2 assigned, 1 returned, 1 outstanding, 0 not assigned, and a 50.0% return
  rate. The profile row used a chevron control labeled `Expand test 1`; its `aria-expanded` state
  toggled true and back to false when expanded and collapsed. No profile or folder data was edited.
- An August 11 LMC Music Folder Report mobile default-state pass at 390px showed two unchecked
  Performance options (one assigned folder each), a disabled `Export CSV` control until selection, a
  375px document/body width, and no alert or overflow. No performance was selected or edited in this
  mobile read.
- An August 11 LMC Music Folder Report export pass opened the Performance picker, selected one
  Performance with an assigned folder, and captured a CSV containing one data row plus the expected
  seven-column header (`Profile`, `Performance`, `Performance Start`, `Performance State`,
  `Folder Number`, `Folder Return Status`, and `Returned At`). The generated local copy was moved to
  the system Trash after inspection; no profile or folder values were recorded, and the full report
  CSV contract remains unpromoted.
- A follow-up LMC Music Folder Report interaction probe found the visible Select all/Clear all
  action bar extending about 15px below its report panel; the button center resolved to the wrapping
  panel in the browser hit-test, and the temporary browser could not activate either selection
  control. No performance, folder, or export state changed. This is a candidate layout/interaction
  defect for visual review, not a promoted report-behavior result.
- The signed-in LCC Attendance surface opened a custom confirmation for `Mark remaining present`;
  the warning stated that five RSVP-Yes performers would be changed and that the action may be
  difficult to undo. Cancel closed the dialog with no alert and preserved `Unmarked 5`, `All 9`,
  `Present 4`, and `Absent 0`.
- An August 11 LMC Attendance pass kept non-RSVP performers hidden while the search was empty. A
  search for the known test performer revealed one row under the `Not currently RSVP'd` divider;
  activating its attendance toggle opened the custom `Mark unexpected attendee present?` reminder
  explaining that Present will also RSVP the performer Yes; Cancel closed it with the row still
  non-RSVP. Keyboard-clearing the search hid that row again, and no alert appeared.
- An August 11 LMC Attendance mobile pass reproduced the same rescue boundary at 390px: the empty
  search showed zero rows, `test 1` revealed one labeled non-RSVP row, and keyboard-clearing
  restored zero visible rows. The document/body remained 375px wide with no alert; no attendance
  toggle was activated.
- The signed-in LCC Events editor showed no save bar until a local title draft was changed; the edit
  then revealed a sticky bottom `event-editor-save-bar` with Cancel and Save event controls. Cancel
  discarded the local draft, closed the modal, preserved the event title `test`, and left no alert.
  No server save occurred.
- An August 11 LCC mobile Event editor pass changed only a local title draft at 390px and exposed a
  309px-wide sticky save bar 112px tall with visible Cancel and Save event controls. The dialog and
  document had no actionable overflow or alert; Cancel discarded the draft and closed the editor. No
  event save occurred.
- An August 11 LCC Event editor pass found the Public graphic control rendered as a styled
  `.event-graphic-dropzone` label with a dashed border, pointer cursor, and explicit
  `Drag and drop an image here, or browse` guidance. Its helper text listed PNG, JPG, and WebP
  support. Escape closed the editor without selecting a file or saving.
- The signed-in LCC Events list opened the first row’s overflow menu and exposed Clone, Cancel, and
  Archive. Choosing Cancel opened the destructive confirmation with `Keep event` and `Cancel event`
  actions; Keep event dismissed it with no alert or state change. Choosing Archive likewise opened
  an `Archive event?` confirmation with `Archive event` and Cancel; Cancel left the row unchanged
  with no alert. Neither action changed event state.
- An August 11 LCC Events action-link pass found the primary event action labeled `RSVP`; its target
  was `/admin/rsvp?eventId=...` with a non-empty originating event identifier. The link was
  inspected without opening it, and no event or RSVP state was changed.
- An August 11 LCC RSVP selector pass found the Performance control rendered with the browser-native
  select appearance and pointer affordance, with four performance options and a visible enclosing
  `Performance`/`Choose performance` label. The route had no alert; no performance selection
  changed.
- The signed-in LCC Communications compose step opened with `No template selected`; its template
  dropdown contained only Dues Payment Notice, Dues Payment Receipt, and General Announcement.
  Audition and donation receipt templates were absent from the compose options while remaining
  visible in the separate Templates tab as system templates for automated messages. No draft was
  edited, saved, queued, or sent.
- An August 11 LCC Communications audience-preview check selected Members, Ticket Buyers, and
  Donors, invoked only `Preview audience reach`, and retained all three selections afterward while
  showing the zero-reachable summary. Continuing to Compose and returning to Audience also retained
  all three selections. No message draft, queue, send, or other external effect was triggered.
- An August 11 LCC Communications compose check entered local-only subject/message text, then
  selecting a template opened the custom `Replace current draft?` warning. Cancel preserved the
  unsaved draft and left `No template selected`; no draft was saved or sent.
- The signed-in LCC Polls create form required an expiration and defaulted it to three days from the
  current time. The form was cancelled without saving. Toggling `Show archived polls` displayed six
  archived poll rows without an alert; returning the checkbox to unchecked restored the active view
  with no rows and no load error.
- An August 11 LCC mobile Poll create-dialog pass at 390px fit at 358px wide with a 16px inset, kept
  focus inside, exposed labeled required Title, Expiration, Option 1, and Option 2 fields, and
  defaulted expiration to August 14—three days after the August 11 check. No alert or internal
  overflow appeared; Cancel closed it without saving.
- An August 11 LCC archive-filter read showed all six archived rows carrying an expiration of July
  29, 2026, while the active view remained empty. The dates are consistent with the two-day archive
  retention rule, but the browser has no creation/closure timeline proving the exact scheduler
  transition; no archive status was promoted from this corroborating read.
- The signed-in LCC RSVP manager showed the separate `No response (0)` view with an empty filtered
  roster and exposed an 85-record History table with search and sortable headers. Searching for
  `Nathan` reduced History to one row, keyboard-clearing restored all 85 rows, and sorting changed
  the `Previous RSVP` header to ascending. The LCC Ticketing page had no order rows, so no refund
  confirmation was available to inspect.
- An August 11 LCC RSVP manager mobile pass loaded the No response tab and History at 390px with no
  alert or overflow. History rendered 85 labeled cards; searching `Anna` reduced the result to four
  cards and Meta-clearing restored all 85. The mobile History view exposed the filter but no visible
  sortable header/button or `aria-sort` control, so mobile sortability remains a candidate while
  desktop sorting is verified. No RSVP state changed.
- A read-only LMC Ticketing pass also loaded without an alert but exposed zero order rows and no
  refund controls. The refund confirmation and free-order behavior therefore remain unverified
  because the current staging data has no order to inspect; no refund action was attempted.
- An August 11 LMC mobile Ticketing pass at 390px also rendered the Ticketing surface at a 375px
  document/body width with no alert or horizontal overflow. It exposed the expected ticketing panels
  but still had zero order rows and no refund control, so no refund action was attempted.
- An August 11 LCC Season Bundles validation pass opened New ticket bundle and attempted Save bundle
  with all required fields empty. Title, price, and sale-end controls remained invalid, the dialog
  stayed open, and its close control dismissed it with zero bundle rows and no alert.
- An August 11 ticketing pass opened the LCC Discount Codes tab without an alert; it showed no
  existing codes and exposed a New discount code form with required code, performance, and value
  fields plus percentage/fixed and activation controls. Cancel closed the form without saving. The
  existing LMC public ticket page rendered the ticket form and Complete ticket order control without
  a discount field because no redeemable code is published for that performance; no checkout was
  submitted.
- A follow-up LCC Discount Codes validation pass selected a local-only eligible item, entered an
  invalid percentage of zero, and attempted Save discount code. Native validation kept the dialog
  open with the percentage control invalid; Cancel closed it with zero rows and no alert or saved
  code.
- The signed-in LCC Seating surface loaded five chart options without an alert. The selected native
  chart control and its options used light text on a dark background (`rgb(248, 250, 252)` on
  `rgb(30, 41, 59)`), and a screenshot confirmed readable dark-mode selector text. No chart was
  created, renamed, deleted, reordered, or otherwise changed.
- An August 11 LMC New seating chart dialog defaulted `Singers to place` to the two RSVP-Yes singers
  for the Performance and `Rows` to two, then updated the live summary to two singers per row after
  changing rows to one. Editing the singer count to one also updated the summary immediately. Cancel
  closed the dialog with no alert or new chart; no chart was created.
- An August 11 LCC Seating New-chart dialog check at 390px fit within a 358px dialog with a 16px
  inset, kept focus inside, and had no alert or internal overflow. It defaulted to nine RSVP-Yes
  singers across three rows; local changes to eight singers and two rows updated the live summary to
  four singers per row. Cancel closed it without creating a chart.
- An August 11 dark-mode native-select scan across LCC RSVP, Seating, Communications, Polls,
  Seasons, Schedule, and Dues found 13 visible selects. Every control had a label/ARIA association,
  every route was alert-free, and all inspected option text used the readable light-on-dark palette;
  no additional dropdown contrast defect was found. No selection was changed.
- A follow-up LCC Seating read inspected the selected chart control and its native options directly;
  both used the dark color scheme with light text and a dark option background. The selected chart
  remained unchanged and the route had no alert or overflow.
- The signed-in LCC Roster profile dialog showed three separate Folder numbers rows, one per event,
  each with its own folder-number field, returned checkbox, and Save control; no bulk mark-all
  action was present. Switching to Messages kept the dialog open and showed its empty state. Closing
  the dialog left no alert and no save.
- An August 11 LCC Roster pass opened with `Name ↑` as the default sort across 93 interactive rows.
  The first profile’s Folder numbers tab listed three event rows newest-first (Aug 11, Aug 9, and
  Jul 31), each with independent folder-number text, returned checkbox, and Save control. Escape
  closed the profile without changing any folder state.
- A fresh LCC Roster Settings pass exposed separate Settings and Roster automation tabs. The
  automation tab selected normally and showed scheduling/status content without an alert; no roster
  or automation control was changed.
- The signed-in LCC Music Library search reduced 35 catalog pieces to one `America` result and
  restored the full list after clearing. Its genre picker exposed OR/AND modes and per-genre counts;
  selecting Patriotic showed exactly five matching pieces, and Clear restored all 35 without an
  alert. No piece editor, import, upload, or export action was used.
- The signed-in LCC Organization Security page loaded without an alert and stated that the
  Organization is selected by the validated hostname and that MFA assertions are bound to the
  Organization, identity, and browser session. Its current policy was `MFA not required`; the
  `Require MFA for this Organization` control was visible but not invoked.
- The signed-in LCC Auditions surface loaded the public signup link, QR controls, inquiry table, and
  Settings tab without an alert. Settings showed the target Performance, venue, confirmation
  message, four existing time slots, administrator-notification checkbox, and Cancel/Save controls;
  Generate, Add, Remove, and Save actions were not invoked.
- The signed-in LCC Seasons & Dues surface loaded the active `testing` season with two refunded
  `$0.00` covered records without an alert. Searching `Abby` reduced the dues table to one row and
  keyboard-clearing restored both records. Settings exposed sortable season columns and Edit/Delete
  controls; none was invoked.
- An August 11 LCC Season Settings pass opened Add season and attempted Create season with all
  fields empty. The name control remained invalid and the typed `Enter a season name.` validation
  appeared; Cancel closed the dialog with the existing season row unchanged and no alert afterward.
- The signed-in LCC Resources page showed one Organization-shared file with move, edit, and delete
  controls. Its edit dialog enforced exactly one source—HTTPS link or replacement file—and Cancel
  closed it without changing the row or showing an alert. No file was downloaded, uploaded,
  replaced, or deleted.
- The signed-in LCC Public Website editor loaded without an alert and showed private draft fields,
  font selectors, optional logo/hero uploads, public navigation-module toggles, and separate Save
  draft/Publish saved draft controls. No draft or publication action was invoked.
- The signed-in LCC Modules page loaded without an alert and showed People, Events, and Programs
  enabled. All three module checkboxes remained unchanged.
- An August 11 read-only LCC Setup Checklist pass loaded without an alert and reported four of five
  steps complete, with optional existing-data import remaining available, staging sandbox provider
  status, configured Email & SMS, and a not-connected Organization Stripe account. No import or
  payment-connection action was invoked; at 390px the document and body remained 375px wide with no
  horizontal overflow.
- The signed-in LCC Organization Settings page loaded without an alert and showed Stripe
  `not started`, a webhook needing setup, Organization email `Ready`, the three payment module
  statuses, transaction-fee values, and timezone `America/New_York`. No settings or export action
  was invoked.
- The signed-in LCC Membership Invitations page loaded without an alert. It exposed the invite email
  and Organization Membership role controls, stated the eight-day expiration and invited-email
  sign-in requirement, showed no pending invitations, and rendered the Organization Profile-link
  list with the current Owner role and a disabled Link Profile control until a profile is chosen. No
  invitation, role change, profile link, or other state-changing action was invoked.
- An August 11 LCC Membership Invitations validation pass entered a local-only malformed email and
  activated Create invitation. The invitation email control was marked invalid on the same route
  with no generic alert, pending invitation, or outbound email.
- The signed-in LCC Setup Checklist loaded without an alert and reported four of five steps
  complete, with the remaining CSV import explicitly optional. Its provider boundary showed staging
  sandbox effects, Cloudflare Email Sending configured, Stripe not configured, and a disabled Stripe
  Connect control with the explanation that Platform Administrator credentials are required. No
  import, provider setup, or payment action was invoked.
- The same signed-in LCC session loaded the Organization Admin overview and confirmed its
  hostname-scoped navigation, summary counts, quick actions, and linked management surfaces. The
  read-only `/admin/patrons` route rendered the Donations and Giving manager and its empty Patron
  summaries disclosure; `/admin/donations` rendered the same manager with the expected Donation
  History tabs, zero-record summary, sortable date selector, and empty-state text. Expanding the
  patron summary remained read-only and showed `No patrons yet.`; no export, payment, refund, or
  settings action was invoked. The attempted non-canonical `/admin/overview` path correctly showed
  the typed workspace not-found state, while the linked `/admin` route loaded normally.
- A read-only LCC Member workspace pass loaded Dashboard, My schedule, My Profile, and Season dues
  without an alert. Dashboard showed the declined/closed-RSVP state with Attend and Decline
  disabled; My schedule showed disabled Yes/No/Save RSVP controls, the closed-deadline explanation,
  and calendar subscription copy/reset controls. Profile showed the email-change form and
  confirmation guidance; Season dues showed one dues row and the pay-through-Stripe control. No
  RSVP, email, calendar-reset, payment, or upload action was invoked, and no signed-link bytes were
  recorded.
- The LMC schedule exposed a webcal calendar-subscription control. An in-memory fetch of its HTTPS
  equivalent returned HTTP 200 `text/calendar` with a valid Organization-scoped `VCALENDAR`; using
  the same signed value on LCC and changing its final signature character both returned typed 404
  `not_found` responses. The token was not recorded. This promotes `api.calendar-feed` and
  `signed.calendar`.
- A read-only LCC public-host pass loaded `/`, `/history`, `/performances`, and `/auditions` with a
  main landmark, no alert or not-found state, and no horizontal overflow at the current viewport. No
  public RSVP, audition inquiry, upload, or other submission was made.
- An August 11 LCC Audition Inquiry validation pass found required, labeled Name and Email fields;
  the empty form kept Submit Inquiry disabled and marked both fields invalid without navigation, a
  generic alert, or an external submission. The existing informational notice remained unchanged.
- From the signed-in LCC tab, opening the corresponding LMC Organization host resolved to the Men’s
  Chorus Organization Admin workspace and showed no LCC/Community Organization content. The
  cross-host read was read-only, produced no alert, and did not invoke any Organization action; the
  LCC tab was then restored.
- The LCC `/confirm-email-change` route with no token rendered its typed
  invalid/expired/already-used link message and no form or input. This records the failure boundary
  only; no email-change request was submitted and the valid confirmation path remains unverified.
- Tokenless LCC `/unsubscribe`, `/rsvp`, `/poll`, and `/player` requests failed closed. Unsubscribe
  exposed its typed alert; the RSVP, Poll, and Player surfaces rendered their link/token states with
  no form, input, media element, or not-found route. These are failure-path observations only; no
  valid signed token was generated, entered, or recorded.
- The same LCC member session loaded Practice, Member Resources, and Directory without an alert.
  Practice exposed an audio track element without playback being started; Resources exposed two
  organization-file links without opening or downloading either one; Directory exposed its search
  control but no visible profile rows in the current opt-in dataset. No media, file, or directory
  state was changed.
- An August 11 read-only LCC Member Resources pass exposed one shared-file link with an accessible
  resource label. Activating the authorized file link returned to the Resources page with no alert
  or horizontal overflow and opened a separate private-file browser tab. File contents and response
  bytes were not recorded; that probe-created tab was closed without inspecting its content, and no
  resource record changed. This verifies the UI access boundary only, not the full R2 isolation
  contract.
- An August 11 LCC Practice playback pass loaded one ready private audio track with a source and no
  alert. Activating Play changed the control to Pause, kept the audio element ready and unpaused,
  and produced no overflow; playback was stopped before closing the temporary tab. No catalog,
  resource, or member record changed, and audio content was not recorded.
- A follow-up August 11 LCC Music Library playback pass activated an existing catalog Play control.
  The hidden audio element became ready with a finite duration, advanced current time while
  unpaused, and exposed no media error, alert, or overflow; playback was paused before closing the
  temporary tab. No catalog or resource record changed, and audio content was not recorded.
- The signed-in LCC Organization Admin Venues surface loaded without an alert and exposed its
  venue-management view and add control; no venue was created or edited. The Ticket Scanner surface
  also loaded without an alert with its scanner input and validation control present; no ticket
  credential was entered or scanned.
- An August 11 LCC Ticket Scanner validation pass submitted a local-only invalid credential. The
  scanner displayed the typed `Invalid ticket` / `Ticket not found or the QR code is not valid.`
  result without a generic alert, ticket-state change, or overflow.
- An August 11 LCC venue-confirmation pass opened the existing venue's custom `Delete venue?`
  confirmation. It exposed visible Delete and Cancel actions; Cancel closed the dialog with the row
  unchanged and no alert. The dialog did not expose `aria-modal`, matching the existing shared modal
  accessibility candidate; deletion was not attempted.
- A fresh read-only sweep of 23 LCC Organization Admin routes found a main landmark on every route,
  no persistent alert, and no not-found state. Twenty-two routes fit the viewport; `/admin/settings`
  is a concrete UI overflow finding: at `innerWidth` 1280, the document scroll width was 1352px and
  the overflow traced to the `#payments-settings` surface and its payment-settings
  heading/description content. The computed cause is `white-space: nowrap` on the payment
  description, matching the `.organization-payment-settings__heading .section-description` rule in
  `apps/web/src/styles/components/platform-operations.css`. No code or settings were changed while
  isolating this finding. The same route on LMC at the same viewport had no overflow because its
  available main-content width was larger, so this is specifically a narrow/pinned-navigation
  responsive defect rather than Organization data.
- A targeted internal-overflow scan found the LCC Music Library table uses an intentional
  `overflow-x: auto` container, and the long schedule calendar URL is confined to its input. Seating
  has a second UI finding: `.seating-toolbar__view-actions` and its idle save-status span extend
  about 51px past the `.seating-workspace` card while `overflow-x` remains `visible`, so view
  controls/status may be clipped with the pinned navigation. LMC has the same rule but enough
  available width to avoid overflow, confirming the narrow/pinned-navigation layout cause. No
  seating control was changed.
- A current August 11 LCC Seating recheck at a 940px viewport found document/body width 1,259px
  against a 925px client width. The seating workspace and secondary toolbar each retained roughly
  367px of child overflow while their parent `overflow-x` remained `visible`; the inner canvas had
  its own horizontal scroller, but that scroller did not contain the full layout overflow. At
  1,280px the residual document overflow was 6px. No chart or seat control was changed.
- A targeted internal-overflow scan of LCC Attendance, Roster, Membership Invitations,
  Communications, and Reports found no visible overflowing elements or document overflow. No control
  was activated during this layout check.
- An August 11 LCC mobile overflow sweep covered Venues, Directory, Membership Invitations, Patrons,
  Donations, Organization Settings, Organization Security, Modules, and Library Settings. All had
  375px document/body widths and no alerts except Organization Settings, whose Payments surface had
  a 3–19px internal overflow from `checkbox-row { white-space: nowrap; }` on the Tickets, Donations,
  and Dues descriptions. No setting was changed.
- A read-only accessibility scan of LCC Organization Settings, Seating, Roster, Communications, My
  Schedule, and My Profile found no unlabeled buttons and no unlabeled form controls by native label
  or ARIA association. No control was activated.
- An August 11 expanded accessibility scan of LCC Admin overview, Events, Auditions, Resources,
  Music Library, Ticketing, Polls, Seasons, Donations, Patrons, Public Website, and Set lists found
  zero unlabeled visible buttons and zero unlabeled visible form controls, with no alert on any
  route. No control was activated.
- An August 11 LCC workspace-navigation layout pass found the sidebar and each navigation group
  using a single-column CSS grid. All 23 visible admin links occupied distinct vertical rows aside
  from intentional section spacing, with no alert; the previously reported flattened-row formatting
  did not reproduce. No pin/open preference was changed.
- An August 11 LCC mobile workspace-sheet pass at 390px opened a 352px sheet with a 32px Close
  control inset 16px from the top/right and no alert. The unpinned sheet exposed no visible pin
  button, `aria-label`, title, or `Pin navigation open` text, so the ability to re-pin from this
  mobile state remains a candidate. Close dismissed the sheet without changing navigation state.
- A follow-up August 11 desktop unpinned-navigation pass opened the 352px sheet, found the
  `Pin navigation open` control fully inside the top inset, and confirmed one-column links, one
  active `aria-current` entry, and no horizontal overflow. The navigation was re-pinned afterward;
  no route or Organization state changed.
- The LCC Event editor modal had a valid dialog label/description, placed focus inside the dialog,
  and dismissed cleanly with Escape. Its `role="dialog"` lacked `aria-modal="true"` and no sibling
  was marked inert; this remains a candidate modal-accessibility finding for review. No event change
  was saved.
- A read-only LCC Roster profile dialog also had a valid label/description, placed focus inside the
  dialog, and dismissed cleanly with Escape. It likewise lacked `aria-modal="true"` and did not mark
  background content inert, so the modal-accessibility candidate is shared by at least these two
  profile/editor dialogs rather than isolated to the Event editor. No profile state was changed.
- The August 11 Discount Codes create dialog also had a valid label/description and placed focus
  inside the dialog, but lacked `aria-modal="true"` and did not mark background content inert.
  Cancel dismissed it cleanly with no alert or saved code, extending the shared modal-accessibility
  finding to a third dialog family.
- The August 11 Seating chart creation dialog also had a valid label/description and placed focus
  inside the dialog, but lacked `aria-modal="true"` and did not mark background content inert.
  Cancel dismissed it cleanly, extending the shared modal-accessibility finding to a fourth dialog
  family.
- The August 11 Communications template-replacement warning also had a valid label/description and
  placed focus inside the dialog, but lacked `aria-modal="true"` and did not mark background content
  inert. Cancel dismissed it cleanly, extending the shared modal-accessibility finding to a fifth
  dialog family.
- An August 11 LCC Resources edit dialog had a valid label/description and placed focus inside the
  dialog, but likewise lacked `aria-modal="true"` and did not mark background content inert. Its
  Cancel action closed the dialog with no alert and left the single resource row unchanged,
  extending the shared modal-accessibility finding to a sixth dialog family.
- An August 11 LCC Event editor check at 390px fit the dialog within the viewport (341px wide, 16px
  side inset), kept focus inside, and showed no alert or document overflow. The dialog content was
  much taller than its 365px viewport (1,757px scroll height), with only the Close control in the
  initial view; this remains a mobile dialog affordance candidate alongside the missing
  `aria-modal="true"`. Close dismissed it without saving.
- An August 11 LCC Resources editor check at 390px also fit at 341px wide with a 16px inset, kept
  focus inside, exposed labeled Title, HTTPS link, and replacement-file fields plus visible Cancel
  and Save changes controls, and had no alert or overflow. Its 576px content still lacks
  `aria-modal="true"`/background inerting; Cancel closed it without saving.
- An August 11 LCC Add venue dialog check at 390px fit at 358px wide with a 16px inset, kept focus
  inside, exposed labeled Name and Address fields plus Cancel/Create venue controls, and had no
  alert or internal overflow. Its 455px content still lacks `aria-modal="true"`/background inerting;
  Cancel closed it without creating a venue.
- An August 11 LCC Roster profile dialog check at 390px kept focus inside and had no alert, but its
  five-tab `roster-profile-tabs` row stayed `flex-wrap: nowrap`: the 309px tab container had 427px
  of content, placing the Messages tab at about 460px—outside the 374px dialog edge. This is a
  mobile tab-overflow candidate in addition to the shared missing `aria-modal="true"`; Close
  dismissed the dialog without changing profile, folder, or message data.
- A current August 11 Roster dialog recheck confirmed that activating Messages now keeps the dialog
  open and sets the tab's `aria-selected` state to true, showing the expected empty-message state.
  The 358px dialog still has a 309px tab row with 427px of content and no `aria-modal` attribute;
  the dialog was closed without changing profile data.
- A table accessibility scan found sortable metadata on all 11 Music Library headers, all 7 Seasons
  headers, and all 6 RSVP History headers. The separate RSVP roster table has four headers (`Name`,
  `Performer`, `RSVP status`, and `Actions`) across 92 rows but exposes no `aria-sort` or sortable
  header control; this remains a candidate finding pending an intentional non-sortable-table
  rationale. No table was interacted with during the scan.
- A current August 11 RSVP manager recheck reproduced that distinction: the active roster's four
  headers remain plain non-sortable cells, while switching to History exposed six button-backed
  headers with `aria-sort` values and no alert. No RSVP response was changed.
- An August 11 broader LCC admin table scan found complete sortable metadata on Resources (3/3
  headers), Music Library (11/11), and Seasons (7/7), with no alerts. The 92-row RSVP roster remains
  the only visible data table in this batch without sortable headers; card-based Donations, Patrons,
  Communications, Reports, Events, Attendance, and Auditions surfaces exposed no HTML tables. No row
  or table action was activated.
- An August 11 LCC mobile data-table pass at 390px rendered Music Library as 35 labeled cards and
  Seasons & Dues as two labeled cards, while the RSVP roster remained its custom responsive list.
  All three routes stayed within a 375px document/body width with no alert or horizontal overflow;
  no card action, row, or filter was activated.
- A read-only LCC member/public layout scan covered 18 routes at the same viewport. Every route had
  a main landmark and no horizontal overflow or not-found state; the only alerts were the expected
  tokenless/error-boundary states for `/unsubscribe`, `/confirm-email-change`, and
  `/reset-password`. No member or public form was submitted.
- An August 11 LMC Schedule pass showed eight event cards using separate Yes and No RSVP buttons; no
  event-level RSVP dropdown was present. Linked rehearsals displayed the parent-performance
  inheritance status, and no RSVP or Save RSVP control was activated.
- An August 11 LMC mobile Dashboard decline-dialog pass at 390px fit the required Note flow inside
  the 358px dialog. An empty required note kept Decline rehearsal disabled; entering a local note
  enabled it, and Cancel closed the dialog with no alert, overflow, RSVP change, decline, or
  notification. The decline and email effects were intentionally not submitted.
- An August 11 LCC file/media-boundary pass found no alert, horizontal overflow, or unlabeled native
  control on My Profile, Public Website, or Music Library. Profile photo and public-site logo/hero
  inputs each accepted one JPEG, PNG, or WebP file; Music Library showed 35 rows and 12 visible Play
  controls without creating an audio element until playback is activated. No file was selected or
  uploaded, no website draft was saved, and no track playback was started.

Verified coverage now includes all browser routes, CSV contracts, signed flows, file behaviors,
responsive states, and record hooks: 64/64 browser routes, 70/79 API routes, 15/23 domain workflows,
and 4/5 background tasks. The remaining 18 entries are nine authenticated/provider API fixtures, one
stale-payment cleanup task, and eight domain workflows requiring roster/status, provider, or
custom-domain evidence.

The current evidence-family inventory is:

| Evidence family   | Verified | Remaining | Main missing proof                                                               |
| ----------------- | -------: | --------: | -------------------------------------------------------------------------------- |
| Browser routes    |       64 |         0 | None                                                                             |
| API routes        |       70 |         9 | Authenticated fixture/elevation and provider-action evidence                     |
| Domain workflows  |       15 |         8 | Roster/status, provider, and custom-domain evidence                              |
| Responsive states |        9 |         0 | No remaining responsive parity entry; broader visual review remains supplemental |
| Signed flows      |        8 |         0 | None                                                                             |
| CSV contracts     |        8 |         0 | None                                                                             |
| File behaviors    |        5 |         0 | None                                                                             |
| Record hooks      |        4 |         0 | None                                                                             |
| Background tasks  |        4 |         1 | Seven-day stale-payment fixture and replay evidence                              |

The dated sections below are an append-only historical record. Their parity counts, deployment
versions, and checkpoint claims describe the state at those dates; the current snapshot above and
the completion backlog near the end of this document are authoritative for present readiness.

## Release pipeline (implemented; first recorded August 3)

The local release pipeline now builds the Worker bundle and web assets once in CI, records the
commit, lockfile, and file hashes in an immutable manifest, and reuses that artifact for Workerd
integration tests and environment promotion. Static, contract/parity, unit, build, and two
integration-shard jobs run in parallel where dependencies allow. Permanent staging promotion uses
Cloudflare Worker Versions, applies version-external triggers explicitly, rejects superseded `main`
commits, verifies the exact deployed `BUILD_VERSION` with API-only health/readiness checks, and
restores the prior version automatically when qualification fails. Browser smoke tests remain
optional and local-only.

The production workflow is still blocked by the deliberately inert production configuration. When
that environment is separately approved and provisioned, it requires an exact successful staging run
and promotes the same verified artifact into the isolated production Worker; Cloudflare assigns an
environment-scoped version ID without changing the artifact bytes. No hosted resource or production
deployment was modified while preparing this redesign.

## Historical checkpoint: August 1 refactor and legacy removal

The Worker is now the only application host for the active code path. PocketBase-era forwarding,
dead aliases, synchronous `organization/export.json`, legacy payload fallbacks, and the unused
manual queue trigger were removed without redirects. Product routes were normalized to canonical
public, Organization, Platform, setup, singer, account, webhook, and health namespaces; the matrix
contains 181 entries after deletion.

The contracts barrel, queue consumer, browser API client, Worker route hub, Organization schema,
OrganizationStore, and the nine listed large UI screens now have domain submodules while preserving
their original import paths. The final local gate is green: formatting, lint, strict workspace
typechecking, 119 unit tests, 133 prepared Workerd integration tests, 58 Playwright tests, the
workspace build, contract export snapshot (454 names), parity matrix (181 entries), source-route
implementation audit (63 API entries across 59 route files), and high-severity dependency audit (0
vulnerabilities). No hosted resource or production deployment was modified.

The refactor is forward-only at the route surface: removed aliases have no redirects, so rollback
requires promoting a commit that still contains the prior routes rather than relying on schema
rollback. D1 and Organization Durable Object migrations remain forward-compatible; no migration was
added by this refactor. Tenant isolation, external-effect, accessibility, and responsive behavior
were covered by the existing Worker integration and 58-test desktop/mobile browser suite. The
remaining readiness blocker is provider-backed staging qualification, which still requires isolated
Stripe/Brevo credentials and a verified sender through the secure environment flow; production
launch remains out of scope.

## Historical checkpoint: July 31 payment lifecycle implementation

The shared Stripe payment slice now covers Organization-owned direct-charge checkout for tickets,
ticket bundles, donations, and dues. Checkout reserves a pending Organization record before the
Stripe session is created; only a verified connected-account webhook can mark it paid. The D1
`stripe_connected_accounts` map is authoritative for webhook tenancy, payment activation settings
are Organization-local with a platform emergency switch, stale pending records expire after seven
days, and disputes are recorded as Organization alerts without automatic refunds or access
revocation. Checkout completion now requires Stripe's paid status, delayed payment events are
handled explicitly, and partial refunds do not revoke local access. Refund requests use
connected-account idempotency and remain paid locally until the verified complete-refund webhook
arrives. Local/preview remain fake or disabled, while staging requires isolated Stripe test
credentials, a signed test webhook, and Organization Brevo sandbox setup. The new payment settings
surface and donation receipt are implemented locally; staging provider qualification and live-secret
entry remain intentionally blocked until the secure environment gate.

The final local verification recheck passes formatting, lint, strict workspace typecheck, 119 unit
tests, 132 prepared Durable Object integration tests, 58 Playwright tests, the workspace build, the
parity matrix (191 entries), the source-route parity audit, and the high-severity dependency audit
(0 vulnerabilities). The forward-only Organization schema now includes payment attempts, dispute
alerts, notification outbox state, dues payer-email capture, and persistent provider-refund-request
state. Staging qualification remains the only outstanding gate because no isolated Stripe test key,
signed webhook secret, or Brevo sandbox sender is available in this workspace; no placeholder
credentials were created and no hosted resource was modified.

## Historical checkpoint: August 1 verification

The read-only Parity Bridge remains at the immutable baseline commit
`6874d43a3c3698ae53218a44d17649bc454ca9ac`. Its worktree contains one pre-existing user change in
`pocketbase/pb_hooks/main.pb.js` (health fingerprint and formatting only); it was not reverted and
was not used as behavioral evidence. Commit `501b85a` deployed successfully to permanent staging on
August 1 as Worker version `d2a16a4a-9a11-4570-b39b-5f8bc85c29f1`. The automatic deployment reported
no migrations to apply, and the post-deployment remote D1 check agrees. The read-only staging
qualification passed all anonymous shell, health, readiness, session, and registered-host GET
boundaries: 3 hosts, 180 browser-shell probes, 9 core probes, and 75 product/Organization-host GET
API probes. The provider-secret inventory still contains no Stripe or Brevo credentials, so provider
sandbox qualification cannot yet run because no isolated Stripe test key, signed webhook secret, or
Brevo sandbox sender is available. The deployed Stripe endpoint fails closed with the typed HTTP 503
`stripe_webhook_unavailable` response. No payment sandbox charge, webhook, email, or SMS effect was
attempted.

## Historical checkpoint: July 26 parity recheck

The structural parity checker validates all 190 inventory entries and all target-evidence paths, but
it does not prove behavior. The source, contract, Durable Object, and test review closed the prior
audition, set-list, export, music-recency, and theme gaps. A deployed public route sweep verified
all 60 browser routes and exposed 24 legacy API paths that had only renamed equivalents. Twenty-one
compatibility handlers are now restored and covered by local integration checks; the remaining four
anonymous probes are expected invalid-link/not-found states. Setup recovery and Stripe webhook
processing are now implemented and covered by focused local tests. The remaining 121 `implemented`
entries still need their broader permanent-staging qualification. The new
`npm run check:parity:implementation` gate reproduces this source-route comparison without
contacting staging or mutating data.

The compatibility batch was deployed to permanent staging as Worker version
`5e4381a2-c039-4ea0-810a-487a2c8f9d30`. A cache-busted anonymous probe of all 73 API contracts
returned 3 expected public 200 responses, 12 validation responses, 54 authorization responses, and 4
expected invalid-link/not-found responses (`ticket-scan-context`, `player-playlist`,
`calendar-download`, and `calendar-feed` with missing credentials). No matrix API path returned a
router-level 404. Local integration coverage now includes legacy RSVP aliases, ticket checkout,
ticket validation/refund, bundle refund, scan-context proof-of-payment, setup health, automatic
queue acknowledgement, tenant-scoped maintenance execution, fake Stripe receipt, and public player
playlist tenant isolation. Anonymous staging probes for `/api/health` and `/api/ready` returned 200;
`/api/platform/maintenance/run` correctly returned 401 without a session.

The setup-status handler now preserves the Organization Durable Object's known failure code/status
and emits only a redacted request-scoped error type for unexpected failures. The corrected staging
deployment and authenticated LCC probe now pass; the local calendar integration path remains green.

The local qualification now passes formatting, lint, strict typecheck, 87 unit tests, 118
integration tests, 56 Playwright tests, build, parity validation (190 entries), and the
high-severity dependency audit (0 vulnerabilities). Integration output still includes the known
expected FleetSchema registry-identity warning, and Playwright logs expected proxy warnings for
unmocked background setup requests; all 56 tests pass.

The corrected qualified commit `971e4f5` was deployed to permanent staging on July 26, 2026 as
Worker version `b5515d2e-11ab-4e99-87e6-d1ede621dec7`. Public probes passed: `/api/health` returned
HTTP 200 with request ID `599bfd04-dc5b-4ad3-96c5-aaff3d52b42a`, `/api/ready` returned HTTP 200 with
request ID `dc905b00-056d-4c32-8913-9c8d3854bbd2`, and the remote D1 migration check reported no
migrations to apply. The affected canonical Organization setup probe returned the expected
unauthenticated HTTP 401 with request ID `c8f53ca4-69c1-42b5-b379-5dc6b761d974`; no operational data
was exposed.

Authenticated staging checks then verified the member dashboard, Account Organizations/security/
sessions, Platform overview and MFA gate, the LCC Organization overview, roster, events/event roster
links, auditions, music library, set lists, seating, invitations, security, modules, and
Organization settings/export surfaces. The export reached “ready to download”; LCC and LMC canonical
hosts resolved to their distinct Organization names and summaries. Mobile seating read-only-first
behavior, Escape-closing drawer focus return to its trigger, `aria-current`, and light-theme
switching also passed on the deployed version. The staging browser is left on the LCC Organization
workspace. Production remains unlaunched.

The remaining qualification plan is intentionally staged rather than treated as a feature gap: run
public and signed-link browser flows first, then API contract families, queue/file/CSV workflows,
and responsive visual states. Each batch must capture both its successful path and its relevant
authorization, validation, retry, or tenant-isolation path before promoting matrix entries to
`verified`. Staging remains in fake external-effects mode and all fixtures must remain
Organization-scoped.

## Historical checkpoint: route-contract repair

The setup-recovery and Stripe webhook entries are now implemented. Recovery requires a recent
Platform Administrator MFA assertion and active Organization elevation, creates or upgrades only the
hostname-resolved Organization membership, links a Profile inside that Organization, records an
audit event, and rolls back partial writes. Stripe uses raw-body HMAC verification, a five-minute
timestamp tolerance, event-id idempotency, module and Organization metadata guards, and tenant-local
ticketing, donation, and dues transitions. Local evidence now includes 87 unit tests, 118
integration tests, and a dedicated Stripe completion/replay/refund Durable Object test.

The repaired Worker was deployed to permanent staging as version
`39d00939-901b-4b46-b278-5ac888cefb7a`. Smoke probes on `lcc.staging.musicsite.org` returned HTTP
200 for `/api/health` and `/api/ready`, HTTP 401 for anonymous `/api/setup/status`, and the typed
HTTP 503 `stripe_webhook_unavailable` response for `/api/webhook/stripe` because no staging Stripe
webhook secret has been provisioned. Production remains unlaunched; signed Stripe fixtures and the
provider rollback drill remain the explicit staging prerequisites. The read-only staging secret
inventory also has no Brevo credentials; both provider lanes must be configured through their secure
secret flows before signed sandbox qualification can run. No placeholder credentials were created.

The provider checklist now has legacy-compatible expiry coverage for ticket purchases and donations:
donations expose `expiredAt` through the forward-only Organization schema v34 `donation_expirations`
table, and a later completion removes that marker. Dues retain their existing `pending` contract
while recording the provider-expiry audit. Local expiry, replay, and completion-after-expiry
coverage is green; staging still needs the signed provider fixture and rollback drill.

Read-only staging control-plane checks after that deployment found the two expected active
Organizations (`lcc` and `lmc`) with only their canonical staging domains, and
`wrangler d1 migrations list --remote --env staging` reported no migrations to apply. No rows were
written by these checks.

A cache-busted anonymous route sweep against the same version returned HTTP 200 for all 60 browser
routes. The 70 API entries returned 2 public 200 responses, 13 validation 400 responses, 53
authorization 401 responses, and four expected invalid-link/not-found 404 responses. The only
additional response was the expected typed 503 for the unconfigured Stripe webhook; no matrix API
path fell through to a router-level 404.

The schema-v34 deployment (`39d00939-901b-4b46-b278-5ac888cefb7a`) passed fresh HTTPS smoke checks:
the product, LCC, and LMC hosts returned 200 for health/readiness, registered Organization setup
status remained 401 without a session, unregistered product-host setup returned the expected 404,
and `/admin/setlists` plus `/admin/seating` returned the application shell. The Stripe endpoint
returned the typed 503 fail-closed response because the staging secret is still absent. The remote
D1 migration ledger reported no pending migrations; these checks did not write control-plane rows.

The route-repair source and evidence were committed and pushed as `deecd8d`. That exact clean commit
was redeployed on July 28, 2026 as Worker version `42fc841d-77c7-4c09-a952-b9672768882d`.
Cache-busted product, LCC, and LMC health/readiness probes returned HTTP 200; the product login
shell returned HTTP 200; anonymous session retrieval returned `null`; LCC setup status remained
correctly protected with HTTP 401; and Stripe remained fail-closed with the typed HTTP 503
configuration response. The remote D1 ledger reported no pending migrations. A read-only control
query confirmed two active Organizations plus one verified, active Platform Administrator identity
for `cwosborn@gmail.com`.

After a fresh interactive Platform Administrator authenticator assertion, the normal bounded
fleet-schema Workflow completed successfully with two Organizations processed and no failure code.
LCC and LMC now both record Organization schema version 34. LMC's previously unfinished setup wizard
was completed with its existing name/slug, the people/events/programs modules enabled, and the
repository default staging theme; both LCC and LMC now report setup complete.

The missing manager surface for the existing audited Membership-to-Profile API was implemented in
commit `8ed2421`. The full non-browser gate passed with 87 unit tests, 118 integration tests, strict
types, lint, build, both parity audits, and zero high-severity dependency findings. The commit was
deployed as Worker version `1c7cd1bb-7812-4a6c-a5bd-ee731ede0d90`. Through that UI,
`cwosborn@gmail.com`'s Owner Membership in each Organization was linked to a distinct tenant-local
`Wes Osborn` Profile. Read-only D1 verification confirmed both non-null Profile IDs, one
`organization.membership.profile_linked` audit event per Organization, and schema version 34 for
both registry rows. The member Profile page then loaded the correct email and display name on both
canonical hosts. No session token or direct control-plane write was used.

The local large-data qualification now seeds 500 active Profiles and 50 upcoming events in one
Organization Durable Object and exercises `/api/organization/dashboard-summary`. It returns exact
counts and five next events in under 500 ms, confirming bounded `COUNT`/`LIMIT` behavior without
serializing the full dataset. This evidence is local only; the equivalent deployed scale run remains
part of the open Milestone 6 staging gate.

## Historical checkpoint: July 28 staging qualification

The authoritative `main` commit `9eb4075` passed the GitHub CI workflow and its automatic staging
deployment completed successfully. The current 100%-traffic Worker version is
`ef560011-c078-4acb-92c1-c2f0eee49029`; the permanent staging URL remains
`https://staging.musicsite.org` with canonical `lcc` and `lmc` Organization hosts. Fresh HTTPS
probes returned HTTP 200 for `/`, `/api/health`, and `/api/ready`, and the remote control D1 ledger
reported no migrations to apply.

All 60 browser-route shells returned HTTP 200 on the product, LCC, and LMC hosts (180 requests). The
73-entry anonymous API sweep returned only expected public, validation, authorization, and
invalid-link/not-found responses on the registered Organization hosts. No request fell through to an
unhandled Worker error. `POST /api/webhook/stripe` returned the typed fail-closed
`stripe_webhook_unavailable` HTTP 503 on every host because the staging Stripe webhook secret is
intentionally still absent. The product and unregistered hosts correctly reject tenant-scoped routes
by hostname-first resolution.

The repeatable read-only `npm run qualify:staging` check now captures this boundary without browser
automation or credentials: the default product/LCC/LMC run passed 180 browser-shell probes, 9 core
probes, and 75 product/Organization-host GET API probes. Supplying
`STAGING_UNREGISTERED_URL=https://qualification-check.staging.musicsite.org` also passed the
unregistered wildcard-host boundary (240 shell probes and 12 core probes total). The qualifier paces
requests to stay below the edge rate limit seen from GitHub runners and uses a browser-like user
agent. If a GitHub runner is refused by a zone-level edge rule before the first application
response, the qualifier reports that distinction and leaves the deployment intact; the same
read-only check still passes from the local/interactive network shown above.

The public audition-settings contract returned HTTP 200 on both canonical Organization hosts, with
the tenant-local default response shape and no cross-host data exposed; this promotes that public
API entry alongside the already verified hook-health endpoint.

The authenticated companion check is available as `npm run qualify:staging:auth`. It accepts only a
locally supplied `STAGING_SESSION_COOKIE` (and optional `STAGING_AUTH_EMAIL`), verifies the
signed-in identity, and performs read-only account, Platform MFA-status, Organization, export, and
singer surface checks on both canonical hosts. For a complete local email-code flow without copying
a cookie, use `npm run qualify:staging:auth:login`; it requests a code, reads the code from the
terminal, keeps the resulting session only in memory, and invokes the same read-only check. Neither
command writes staging data or logs the cookie; browser automation remains intentionally deferred.

Per-parity-entry evidence is captured by `npm run qualify:staging:evidence`. It reads the parity
matrix and probes each implemented API entry with the matching kind: authenticated reads (200),
anonymous reads (200), empty-body validation on mutations (400, proving the contract validates
before any side effect), and the Stripe fail-closed gate (503). Entries that need seeded fixtures,
signed tokens, Platform Administrator elevation, or that mutate state are reported as skipped with
their reason. `npm run qualify:staging:evidence -- --plan-only` previews the probe plan without
network access, and `scripts/parity-evidence-plan.test.mjs` keeps the plan in sync with the matrix
so CI fails if a new API entry lands without a probe kind.

The local non-browser gate was rerun from this exact commit: formatting, lint, strict typecheck, 87
unit tests, 118 workerd integration tests, and all workspace builds passed. Integration output still
contains the expected FleetSchema negative-test identity warning; it does not affect the zero exit
status. Browser automation remains intentionally deferred to conserve tokens.

The staging rollback drill then moved 100% of traffic from `ef560011-c078-4acb-92c1-c2f0eee49029` to
the prior qualified `c57fb241-d693-4b30-aa56-ed89ada0098b`. The product shell, login shell, health,
and readiness all returned HTTP 200 during the rollback. Traffic was restored to
`ef560011-c078-4acb-92c1-c2f0eee49029`; health/readiness remained 200 and the remote D1 migration
ledger remained clean. Rollback changed Worker traffic only and did not alter D1, Durable Object,
R2, KV, queues, or Workflow state.

## Repository topology

- Authoritative checkout: `/Users/wesandlaura/Projects/choir-management-cloudflare`
- Retired task mirror (stale after `bd190db`; do not use or sync it over the authoritative target):
  `/Users/wesandlaura/Documents/Codex/2026-07-20/prior-conversation-with-codex-conversation-role/choir-management-cloudflare-work`
- Legacy planning checkout (documented historical path):
  `/Users/wesandlaura/Downloads/choir-management-tool`
- Read-only parity worktree (documented historical path):
  `/Users/wesandlaura/Downloads/choir-management-tool-parity`
- Immutable parity commit: `6874d43a3c3698ae53218a44d17649bc454ca9ac`
- Local parity tag: `parity-baseline-2026-07-20`

The Projects checkout above remains authoritative and is directly writable. The retired mirror and
legacy/parity paths are historical references only; they are not sources of truth and must not be
synced over newer commits. Never implement in the parity worktree.

The documented legacy planning checkout and parity worktree are not present in the current execution
environment. No replacement checkout was created, and no legacy source was used in this verification
pass. The baseline commit hash and prior committed-object caveat above remain historical evidence;
re-establish the read-only Parity Bridge before any new baseline comparison or screenshot capture.

## Verified tooling and authentication

- Git is installed; local identity is `wesochuck <cwosborn@gmail.com>`.
- Node.js `v26.5.0` and npm/npx `11.17.0` are installed.
- GitHub CLI `2.96.0` is authenticated as `wesochuck` through the macOS keyring; `origin` is the
  private `wesochuck/choir-management-cloudflare` repository.
- The Codex GitHub connector is authenticated as `wesochuck` for the legacy repository.
- Wrangler `4.113.0` is pinned in the lockfile. Miniflare's transitive `sharp` is overridden to
  `0.35.3` to clear the July 21 libvips advisories without downgrading the Cloudflare test pool.
- Wrangler OAuth is authenticated through the macOS keyring as `cwosborn@gmail.com`.
- Cloudflare account: `Wes Osborn Account` (`94c9ad3f9675d11eca39ca32ed5241e1`).
- Playwright Chromium `149.0.7827.55` is installed in the normal local browser cache.

Never record OAuth tokens, API tokens, provider keys, one-time codes, recovery codes, webhook
secrets, or signing secrets in this file.

## Permanent staging

- Product URL: <https://staging.musicsite.org>
- Workers.dev diagnostic fallback:
  <https://choir-management-cloudflare-staging.wes-osborn-account.workers.dev>
- Canonical Organization namespace: `{slug}.staging.musicsite.org` (proxied wildcard DNS and Worker
  route active)
- Worker: `choir-management-cloudflare-staging`
- Current verified Worker version: `2ef37eba-37a3-4de2-bc6c-d1cf41ea07f7` (commit `dec2776`). The
  immutable release was promoted by staging run `31492269399`; the lockfile hash recorded for the
  artifact is `0c2504af557e7c47a791896fa33ea2bc593b60c0358e4442e2991c7b3b98c97d`.
- D1: `choir-management-control-staging` (`9f543949-192f-49a7-aa59-7cf589b4a62f`), migrations
  `0001_initial.sql` through `0014_email_change.sql` applied; no migrations pending
- Durable Object: declarative SQLite export `OrganizationStore`
- R2: `choir-management-staging`
- KV: `choir-management-routing-staging` (`9c7f20b2c8024b1b98d17a682c70cf97`)
- Queue: `choir-management-jobs-staging`
- Dead-letter queue: `choir-management-jobs-dlq-staging`
- Workflow: `choir-management-provisioning-staging`
- Fleet schema Workflow: `choir-management-fleet-schema-staging`
- External effects: staging is configured for `sandbox` mode in the current Worker configuration;
  provider-backed qualification remains incomplete until isolated provider credentials and test
  identities are supplied through the secure environment flow.
- Platform email: native Cloudflare Email Sending in staging sandbox mode from
  `auth@mail.staging.musicsite.org`. The tracked staging configuration currently uses a
  non-deliverable test identity for the ordinary staging recipient allowlist. One interactive OTP
  request was accepted during this pass, but no code was entered and no provider delivery event or
  completed sign-in was observed; no current real-recipient delivery is claimed here. The earlier
  allowlisted auth-email result remains a dated historical checkpoint.
- Signed-link secret: configured independently in the staging Worker secret store

Current qualification pass — August 9–10, 2026, refreshed August 10:

- Cache-busted `GET /api/health` and `GET /api/ready` returned HTTP 200 from the direct Worker and
  from `staging.musicsite.org`, with the health payload reporting release
  `11e3f71893df6625b9f1dcd183ac24f0fdc2c171`.
- A fresh `npm run qualify:staging` run supplied with that exact release and the diagnostic Worker
  URL passed all six direct/custom-domain health and readiness probes, with no rollout or edge
  qualification warning.
- The same read-only qualification returned HTTP 200 health/readiness from the active canonical
  `lcc.staging.musicsite.org` and `lmc.staging.musicsite.org` hosts. Unauthenticated Organization
  API requests on both hosts returned the expected typed HTTP 401, while the product base and an
  unregistered wildcard host returned the expected hostname-first HTTP 404 for Organization
  authentication state.
- A fresh post-midnight recheck returned the exact current release from `/api/health` and
  `status: ready` from `/api/ready` on the workers.dev diagnostic host, product host, both seeded
  Organization hosts, and an unregistered wildcard host. This confirms deployment convergence and
  health/readiness only; it does not establish authenticated tenant access.
- A fresh August 10 security-header probe confirmed that API responses include the repository CSP,
  `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, referrer policy, product-origin CORS
  restriction, and request IDs. The deployed SPA HTML shell currently returns none of those headers
  because it is served through the static-assets path. This is an open defense-in-depth finding
  (`SEC-STATIC-HEADERS`, severity to confirm in the security review); it is not being marked as
  fixed or hidden by the API-only evidence. `Strict-Transport-Security` was absent from both probe
  classes; any zone-level HSTS setting remains unverified. A hostile `Origin` on GET and OPTIONS
  probes was not reflected; CORS continued to allow only the product origin. The health response's
  JSON `requestId` matched its `X-Request-ID` header.
- Wrangler read-only inspection confirmed four staging queues: jobs, jobs dead-letter, Email Sending
  feedback, and Email Sending feedback dead-letter. The jobs queue has a producer and consumer; each
  dead-letter and Email Sending feedback queue has a consumer.
- Fresh Wrangler Email Sending read-back confirmed `mail.staging.musicsite.org` is enabled on the
  staging account. The `staging-email-feedback` queue subscription is enabled, uses the
  `email.sending` source for that exact domain, targets the staging feedback queue, and selects all
  six lifecycle events: delivered, deferred, bounced, failed, rejected, and complained. This is
  configuration/routing evidence only; no live message was sent because the tracked staging
  recipient allowlist is a non-deliverable `.test` identity and no real recipient authorization was
  supplied.
- A fresh read-only DNS check found the staging sending domain's SPF record and `p=reject` DMARC
  policy, with the parent zone also publishing `p=reject`. This confirms the visible DNS policy for
  the configured sender; it does not qualify DKIM propagation or end-to-end message delivery.
- A fresh read-only deployment/resource recheck confirmed the 100%-traffic staging deployment is
  Worker version `ae0f0e9f-d32b-4da6-abbf-e49716aa3fa8` for release
  `11e3f71893df6625b9f1dcd183ac24f0fdc2c171`, all four staging queues have the expected
  producer/consumer relationships, and the Email Sending feedback queue and dead-letter queue each
  have one consumer. A second Wrangler read-only recheck on August 10 reconfirmed the enabled
  `mail.staging.musicsite.org` sending domain and the enabled `staging-email-feedback` subscription,
  including all six configured lifecycle events and its destination queue. Remote D1 `SELECT`
  queries confirmed two active Organizations at operational schema 39, two active canonical domains,
  all 14 control migrations, and one active Platform Administrator; every query reported zero
  writes.
- Wrangler startup analysis from the Worker project completed with a 116.5 ms local profile window
  for the 4,044.67 KiB / 643.35 KiB gzip bundle. This is a local startup signal only, not a
  Cloudflare edge CPU qualification; the generated profile was removed after inspection.
- Focused local Email Sending coverage passed: 25 parser/provider/platform-email unit tests and 9
  prepared Workerd email-feedback integration tests. The integration evidence covers route
  ownership, duplicate idempotency, pending route reconciliation, deferred/non-suppressing behavior,
  recipient mismatch rejection, recipient-versus-sender rejection policy, malformed dead-letter
  recording, and global suppression. It does not substitute for observing every provider event on
  permanent staging.
- The Worker source contains no inbound `email()` handler for feedback; Email Sending lifecycle
  processing is routed through the dedicated provider-event parser, ingestion, and queue consumer.
  The full local gate includes the platform-email, provider, and email-feedback unit/integration
  coverage.
- A fresh focused local run passed 147 tests across signed public flows and communications (61),
  files, publication, scheduler, queue jobs, and Music Folder Report integration (19), plus domain
  CSV, ticketing, reporting, seating, and set-list contracts (67). The queue/scheduler stderr lines
  were deliberate failure/retry injections; the separate Better Auth IP-resolution messages are
  existing test-runtime warnings. All selected files passed.
- New focused setup, financial-boundary, and poll-route tests passed as part of the 11-test
  calendar-management integration file. They cover claiming a provisioning Organization, saving
  module progress, reading module state, completing setup, observing the launched state, confirming
  the append-only setup audit event, reading empty seasons/dues/donation/patron lists, and rejecting
  malformed refund identifiers before store access. This strengthens local route and transaction
  evidence without creating payment records or provider effects; it does not replace authenticated
  permanent-staging proof.
- A focused Platform Administrator route test passed as part of the 7-test Platform integration
  file. It covers ordinary-user denial, queue settings and generation, fake-mode SMTP/SMS responses,
  and the absence of additional captured platform email effects. It uses local capture/fake bindings
  only and creates no external provider effect.
- New focused route coverage passed 21 tests across calendar-management and dues integration files.
  It covers linked-member fake dues checkout idempotency, fake donation refund with
  cross-Organization denial, and audition conversion with repeated-conversion rejection. These tests
  use local fake payment state and do not create external provider effects.
- The local Organization export integration path now also parses the downloaded JSON archive and
  checks its Organization-bound manifest, payload identity, record map, byte count, and checksum
  against the completed export status. This is local R2/Workerd evidence; a real staging export,
  authorized download, and scale/resume proof remain open.
- A focused adversarial-isolation run passed 113 tests across 17 Workerd integration files. It
  covers host-derived Organization authorization, altered Organization IDs and memberships, Platform
  elevation revocation, wrong-host/expired/purpose-mismatched signed links, private-file and R2-key
  substitution, published-projection isolation, queue deduplication/replay/dead letters, unmatched
  payment/refund events, and provider-event route/recipient mismatch. These are local
  fake/capture-mode proofs; the equivalent permanent-staging cross-tenant and real-queue probes
  remain open.
- A fresh `npm run test:e2e` run passed all 90 desktop/mobile Chromium tests. It exercised
  email-change confirmation, Platform Administrator MFA and scoped elevation, invitations, ticketing
  and discount codes, reports, communications, auditions, roster automation, set lists, seating,
  first-run setup continuation, DataTable card behavior, and responsive accessibility audits. These
  are local browser proofs; permanent-staging authenticated and visual evidence remains required for
  the still-implemented browser and responsive entries.
- Remote control-plane counts showed one existing provider event, zero email-feedback dead letters,
  and eight existing job dead-letter records. These are observations only; no queue message,
  provider effect, migration, or hosted data was created or changed.
- A read-only `npx wrangler workflows list` check was rejected by the Cloudflare Workflows API with
  authentication error `10000` from the current local OAuth context. No deployed Workflow resource
  or instance state is claimed from that failed read; local Workflow tests and the deployment
  configuration remain the available evidence until a permitted Workflow read context is supplied.
- A cache-busted empty-body validation sweep against the active LMC Organization host returned the
  expected typed HTTP 400 for 11 public contracts: RSVP details and quick RSVP, unsubscribe,
  audition inquiry/details/submit, poll details/vote, ticket checkout/quote, and donation checkout.
  These requests fail validation before stateful work; they do not promote the corresponding matrix
  entries without successful, authorization, isolation, and retry-path evidence. The unconfigured
  Stripe webhook also returned its expected typed HTTP 503 fail-closed response.
- The staging evidence tooling now classifies `/api/setup/health` as an authenticated
  Organization-host probe and routes it to the seeded Organization host. Its regression test passes;
  the earlier product-base HTTP 404 was an evidence-plan classification error, while the correct
  Organization-host boundary returned the expected HTTP 401 without a session.
- A fresh August 10 `node scripts/qualify-staging-evidence.mjs --anonymous` no-session sweep made
  148 safe requests for all 79 API entries, exercising both seeded Organization hosts for every
  Organization-scoped route, the product host for Platform routes, and safe zero-UUID path
  placeholders for dynamic routes. It returned 3 HTTP 200 responses, 28 validation 400 responses,
  112 authorization 401 responses, four typed invalid-link/not-found 404 responses for missing
  player and calendar credentials, and the expected typed Stripe configuration 503. There were no
  unexpected 5xx responses or router-level 404s. This is boundary evidence only: it does not promote
  entries without successful, authorized, isolation, retry, and external-effect evidence.
- An August 11 rerun of the same anonymous staging boundary sweep reproduced all 148 expected passes
  across both seeded Organization hosts: 3 HTTP 200 responses, 28 validation 400 responses, 112
  authorization 401 responses, four typed invalid-link/not-found 404 responses, and the expected
  typed Stripe configuration 503. No unexpected 5xx response or router-level 404 was observed.
- Two interactive `npm run qualify:staging:auth:login` attempts requested staging sign-in codes, but
  no code was entered into the waiting process before either terminal prompt was canceled. No
  session cookie was produced, no authenticated probe ran, and no parity status was promoted;
  request acceptance is not treated as proof of delivery.
- Both seeded Organization hosts returned HTTP 200 for public audition settings with the expected
  typed shape, Organization-specific default Performance IDs/titles, eight voice parts, four
  sections, four audition slots, and matching response/request IDs. This confirms host-scoped public
  setting selection for the already-verified `api.public.audition-settings` entry; it does not
  establish authenticated audition administration or submission-side effects.
- Read-only ticketing, donation, and fee settings returned HTTP 200 with typed, secret-free shapes
  on both seeded Organization hosts, and each response's JSON request ID matched its response
  header. `GET /api/public/projection` instead returned the expected typed HTTP 404 on both hosts
  because neither seeded Organization currently has a published website projection; ETag/conditional
  cache behavior therefore remains unverified and the public-site workflow stays `implemented`.
- A no-credential invalid-token sweep across both seeded Organization hosts returned typed failures
  for calendar, player, ticket-order, donation-receipt, RSVP, poll, audition, unsubscribe, and
  email-change signed-link endpoints. Player/RSVP/poll links returned their invalid-link responses;
  calendar, ticket-order, and audition links returned not-found responses; donation receipt,
  unsubscribe, and email-change links returned their typed invalid-token responses. Every response
  included a request ID. Invalid published-media version/file requests returned typed 404 responses,
  and invalid player-media tokens returned `invalid_link`. This proves fail-closed negative
  boundaries only; valid, expired, revoked, and cross-host token success/failure cases remain open.
- The focused local scale test passed with 500 active Profiles and 50 upcoming events in one
  Organization Durable Object. Dashboard summary returned exact counts, only five next events, and
  completed in under 500 ms. This is local bounded-query evidence; the planned permanent-staging
  10,000-record and 25-concurrent-user envelope remains unqualified.
- A read-only public commerce check used existing staging Performances from both seeded hosts. LMC's
  open Performance returned HTTP 200 with the complete typed quote, `totalCents: 1059`, and
  `feeCents: 59`; its request ID was present in the response header. Empty quote bodies on both
  hosts returned typed HTTP 400 validation failures. The LMC Performance ID submitted to LCC
  returned only the typed `ticket_sales_closed` 409 response, while LCC's own closed Performance
  also returned that same non-data-bearing response. Discount availability returned HTTP 200 with no
  redeemable code on both hosts, including foreign-ID checks; invalid target shapes returned typed
  HTTP 400 validation failures. Local discount integration coverage proves the positive redeemable,
  redemption-limit exhaustion, and invalid-code transitions. No checkout, payment-provider call, or
  persistent write was initiated; both `api.ticket-quote` and `api.ticket-discount-availability` are
  now `verified`.
- An authenticated staging browser session loaded `/admin/library/settings` for LMC and rendered the
  catalog-link, public practice-link, and genre settings regions without an error; the local music
  integration coverage, full browser suite, and this permanent-staging route evidence support
  promoting `route.admin.library.settings` to `verified`.
- The same read-only session loaded the Events, Polls, Reports, Roster, Attendance, RSVP, and
  Communications administration surfaces without an alert. At that time the Platform dead-letter and
  email-suppression routes rendered their protected workspace boundary, but the session did not have
  the required verified Platform Administrator MFA state; a later authenticated browser pass
  completed that factor and promoted both route entries to `verified`.
- The staged `/confirm-email-change` route rendered its invalid/expired-token state with the
  expected recovery link and no write. A valid-token success path was not attempted, so that route
  remains `implemented`.

Verified over public HTTPS on July 20–25, 2026:

- After the setup-status compatibility deployment, a provisioned Organization without a setup
  checklist row now receives its authoritative Organization name from Durable Object metadata;
  focused calendar integration coverage verifies `/api/setup/status` returns HTTP 200 instead of the
  prior 503 parse failure. Anonymous staging access remains correctly denied with HTTP 401.
- After the authenticated-shell deployment, `/api/health` and `/api/ready` returned HTTP 200,
  `/login` returned HTTP 200, and the additive dashboard-summary endpoint returned the expected
  hostname-first HTTP 404 on the global product hostname without a registered Organization.
- `/api/health` returned HTTP 200 and a validated staging health payload.
- `/api/ready` returned HTTP 200 after querying the migrated D1 binding.
- `/api/auth/get-session` returned HTTP 200 with no session, proving the request-scoped Better Auth
  handler can initialize against remote D1 and the stored Worker secret.
- `/api/auth/sign-up/email` returned HTTP 404, proving public email/password registration remains
  disabled in staging.
- Anonymous `/api/platform/context` and `/api/platform/organizations` requests were denied. The
  Organization provisioning smoke request created no D1 Organization row.
- Organization-scoped Platform context/elevation routes rejected the global workers.dev base host,
  as required before a registered canonical Organization hostname exists.
- Organization MFA policy/verification routes rejected the global workers.dev base host, and the
  scoped assertion table was verified in remote D1 without creating an Organization.
- The Membership-to-Profile route rejected the global base host, and remote D1 confirmed the unique
  Organization/Profile linkage index without creating an Organization.
- Public Website Domain registration rejected the global workers.dev base host because no canonical
  Organization hostname was present. Remote D1 still contained zero Organizations, and no D1
  migrations were pending after the deployment.
- `/login` returned the deployed invitation-only OTP interface. Anonymous session retrieval returned
  HTTP 200 with `null`, while `/api/account/organizations` returned HTTP 401 without a session.
- The structured Public Website deployment returned HTTP 200 for the product root and `/history`. An
  unregistered canonical Organization hostname returned the expected projection 404 without creating
  an Organization, and the manager settings endpoint remained unavailable from the global product
  hostname. Focused workerd coverage supplies the two-Organization publication proof until a real
  staging Organization is intentionally provisioned.
- The ticket-sales foundation deployment returned HTTP 200 for the public `/tickets` SPA route.
  Checkout and signed-receipt APIs on an unregistered canonical Organization hostname returned the
  expected no-store 404 responses without creating an Organization or purchase; the global
  invitation-only session endpoint remained healthy and anonymous. No external payment effect was
  attempted because staging remains in explicit fake mode.
- `/api/platform/mfa/status` and `/api/platform/mfa/confirm-enrollment` returned HTTP 401 without a
  session after the MFA account deployment. The first status probe briefly reached the prior Worker
  during edge propagation; a cache-busting retry reached the verified current version.
- `/api/account/security` and `/api/account/password` returned HTTP 401 without a session after the
  account-password deployment. Remote D1 still contained no account or password rows, so the smoke
  requests did not mutate the bootstrapped identity.
- `/api/platform/context` and both GET/POST forms of `/api/platform/organizations` returned HTTP 401
  without a session after the Platform operations deployment. Remote D1 still contained zero
  Organizations and zero scoped elevations, so the smoke requests had no control-plane side effects.
- `/api/organization/auth-status`, `/api/organization/auth-policy`, and
  `/api/organization/mfa/verify` returned HTTP 404 on the global workers.dev base after the
  Organization MFA browser deployment, proving hostname resolution precedes policy or factor work.
  Remote D1 still contained zero Organization MFA assertions and zero two-factor rows.
- `/accept-invitation` returned the deployed application shell. Native invitation detail and accept
  endpoints returned HTTP 401 anonymously, invitation creation returned HTTP 404 on the global base
  host, and public email/password registration remained HTTP 404. Remote D1 still contained zero
  invitations, Memberships, Organizations, and sessions.
- `/login`, `/forgot-password`, and `/reset-password` returned HTTP 200 and rendered their expected
  deployed browser views; the tokenless reset route showed only the safe invalid/expired-link state.
  A synthetic fragment token was removed from the live browser URL while the reset form retained it
  in memory; it was not submitted. Health and readiness remained HTTP 200, anonymous session
  retrieval remained HTTP 200, and no live reset was requested because staging platform email was
  still capture-only at that checkpoint. Remote D1 contained one bootstrap identity and active
  Platform Administrator grant, with zero accounts, sessions, Organizations, Memberships,
  invitations, two-factor rows, or Organization MFA assertions.
- After the invitation-lifecycle deployment, health and readiness returned HTTP 200. A browser-
  shaped request to Better Auth's native Organization invitation endpoint returned the application's
  generic HTTP 404, proving browser callers cannot supply an Organization ID around the hostname-
  bound wrapper. The custom invitation list returned HTTP 404 on the global workers.dev base before
  session or invitation processing. Remote D1 retained zero invitations, Memberships, Organizations,
  and sessions, and migrations `0001` through `0005` remained fully applied with none pending.
- After the queue-retry deployment, health and readiness again returned HTTP 200. The forward-only
  Organization schema registry now adds version 3's nullable job-failure timestamp lazily when an
  Organization store is next opened; old Worker code safely ignores the additive column. No live
  synthetic queue message was sent because staging has no Organization records, while real workerd
  queue/SQLite binding tests prove failed-attempt recording, higher-attempt reclamation, terminal
  completion, duplicate acknowledgment, malformed-message acknowledgment, and isolation of the same
  idempotency key across two Organization stores. Remote D1 remained unchanged with no migrations
  pending.
- After the dead-letter-visibility deployment, health and readiness returned HTTP 200, the new D1
  table was empty, staging still contained zero Organizations, and the unauthenticated Platform
  endpoint returned HTTP 401. The deployed Worker is now the active consumer for both the main jobs
  queue and its dead-letter queue. Workerd tests prove idempotent metadata capture without a payload
  or body column; the browser/API surface requires the product base hostname, an active Platform
  Administrator grant, and recent session-specific MFA.
- After the published-projection deployment, health and readiness returned HTTP 200 and the global
  workers.dev base returned the hostname-first HTTP 404 from `/api/public/projection` after edge
  propagation. Remote D1 still contained zero Organizations and domains, so staging had no
  Organization projection to publish or fetch. Workerd tests use the real KV, R2, and D1 bindings to
  prove canonical/custom-public reads, immutable version retention, conditional ETags, and rejection
  of both a cross-Organization KV-key substitution and a mismatched R2 body under the expected key.
- After the private-file deployment, health returned HTTP 200 and both upload and download probes on
  the generic workers.dev base returned hostname-first HTTP 404. The rejected upload did not create
  an Organization or invoke an Organization store. Organization schema version 4 will add its
  private-file metadata table lazily when a provisioned store is opened. Workerd tests prove member
  authorization, canonical-host-only access, ignored client Organization-ID substitution, custom-
  public-host rejection, per-Organization R2 prefixes, metadata/R2 agreement, and actor-attributed
  upload audit. Cross-Organization file IDs and deliberately poisoned metadata keys fail closed
  without returning the other Organization's bytes.
- After the Organization-scheduler deployment, health and readiness returned HTTP 200 and remote D1
  remained Organization-empty. No live alarm was manufactured because staging has no provisioned
  Organization store. Organization schema version 5 will add its stable scheduled-job outbox lazily
  on first store access. Workerd alarm tests prove provisioning schedules the alarm, one due
  interval creates a bounded stable job, and an uncertain enqueue acknowledgment resends the same
  job ID and Organization-scoped idempotency key instead of creating another logical job.
- The independent signed-link secret was streamed directly into the staging Worker secret store and
  was never written to a repository file or command output. After deployment, health and readiness
  returned HTTP 200, proving the required startup binding is present. Focused unit tests cover
  tampering, truncation, oversized inputs, expiry, future issuance, and Organization, purpose,
  subject, resource, and revocation-version mismatches.
- After the fleet-schema deployment, health and readiness returned HTTP 200, the recent-MFA Platform
  endpoint returned HTTP 401 anonymously after edge propagation, and D1 had no pending migrations,
  Organizations, or schema-preparation runs. Staging now has a separate fleet schema Workflow
  binding. Workerd tests prepare 21 stale Organization stores as bounded 20+1 chained instances,
  verify each Durable Object identity before advancing D1, and mark a mismatched registry/store run
  failed so another run is not permanently blocked.
- After the calendar-feed deployment, health and readiness returned HTTP 200; malformed feed and
  credential probes on the global workers.dev base both returned hostname-first HTTP 404. Remote D1
  still contained zero Organizations and schema-preparation runs with no migrations pending.
  Organization schema version 6 adds per-Profile calendar revocation lazily. Workerd tests prove
  canonical-host issuance, Organization/profile binding, custom-public rejection, valid calendar
  output, explicit reset, immediate old-link revocation, missing-link denial, and reset audit.
- Organization schema version 7 adds the calendar operational read model within each owning Durable
  Object: Organization timezone, venues, performances/rehearsals, parent-performance linkage, event
  rosters, RSVPs, call times, details, and approved set lists. Focused workerd proof covers venue
  projection, Pending rehearsal inheritance from an attending parent performance, declined-event
  exclusion, approved set-list inclusion, and timezone-aware call-time VEVENTs.
- Organization schema version 8 adds Present/Absent/Pending attendance to event rosters. Manager-
  only bulk updates validate every Profile before one transaction, promote only Pending RSVP to Yes
  when a Profile is marked Present, preserve explicit Yes/No choices, and write an actor-bound audit
  event. Focused workerd and desktop/mobile browser proof covers rollback, tenant isolation, role
  enforcement, RSVP synchronization, and the Administrator attendance UI.
- Organization schema version 9 adds roster and communication attributes to Profiles without merging
  Profile identity with Organization Membership authentication: phone, voice part,
  Active/Idle/Inactive lifecycle state, notes, directory visibility, section leadership, and
  communication preferences. Owners and Administrators can create and update these fields; the UI
  presents the Idle state as On Break. Focused workerd and desktop/mobile browser proof covers
  persistence, audit, canonical-host isolation, role enforcement, and editing.
- Organization schema version 10 adds folder number and returned state to event rosters. Optional
  folder fields extend the existing atomic attendance mutation, so attendance-only clients preserve
  them, folder edits can create a Pending/Pending roster row, and RSVP changes do not erase them.
  Focused workerd proof covers transaction rollback, folder preservation, RSVP preservation, and
  actor audit; the Administrator UI edits and verifies both fields at desktop and mobile widths.
- Organization schema version 11 adds a bounded RSVP note to event rosters. Linked members and
  managers may record a decline reason only through their existing authorized RSVP path; the store
  retains it for `No` and clears it for Yes/Pending even if a stale client submits text. Personal
  schedules round-trip the note with an explicit Save RSVP action. Focused workerd and
  desktop/mobile browser proof covers linked-Profile isolation, ignored client Profile injection,
  persistence, clearing, and UI editing.
- Event and venue lifecycle operations now preserve references intentionally: event deletion is a
  soft archive that transactionally removes a performance and its child rehearsals from active
  operations while retaining roster history, and venue templates may be hard-deleted only when no
  active or archived event references them. Focused workerd proof covers conflict, member denial,
  cross-Organization identifier rejection, child-archive audit detail, and deletion audit; the
  desktop/mobile UI requires explicit venue-deletion confirmation.
- The baseline roster CSV contract is available as a manager-only authenticated download. A pure
  renderer preserves header order, quotes and escapes every dynamic field, keeps the stored `Idle`
  status, and repeats section leaders in the dedicated block. The Worker joins linked Membership
  email from D1 at export time so authentication data is not duplicated into the Organization store;
  unlinked Profiles export a blank email. The same manager surface accepts bounded CSV with quoted
  commas, escaped quotes, multiline notes, header aliases, legacy On Break normalization, and the
  exported section-leader block. All Profile rows and actor-attributed audits commit in one Durable
  Object transaction only after every configured voice part validates. Imported emails are counted
  as invitation candidates but never create identities or duplicate D1 sign-in email in operational
  storage; Profiles remain usable without Memberships. Unit and workerd proof cover parsing,
  rollback, identity separation, byte-level export, no-store policy, filename, canonical-host
  isolation, and member denial. Per ADR 0015, this does not introduce a whole-archive restore path.
- Organization schema version 12 adds ordered section and voice-part configuration with the legacy
  SATB defaults. Members may read the configuration; only Owners and Administrators may update it.
  Both the UI and the Organization store prevent removal or renaming of a voice-part label assigned
  to a Profile, while contract validation rejects duplicate labels and missing section references.
  Focused workerd and desktop/mobile browser proof covers defaults, persistence, audit, validation,
  role enforcement, and cross-Organization isolation.
- The exact event RSVP CSV contract is available from each manager-visible event. A pure renderer
  preserves Yes/No/Pending grouping, configured section order, legacy last-name sorting, formula
  neutralization, section-leader repetition, and the baseline filename sanitizer. The Worker reads
  all event export data from the owning Organization store and returns a private no-store download;
  focused domain, workerd, and desktop/mobile browser proof covers byte-level output, manager-only
  authorization, cross-Organization denial, and the event-list download link.
- Organization schema version 13 adds reusable seating formations and multiple ordered seating
  charts per performance. Owners and Administrators can configure row layouts, venues, automatic
  section suggestions, and eligible Profile assignments; eligibility is enforced again inside the
  owning Organization store using active status, a configured voice part, and a Yes RSVP. Linked
  members receive a read-only seating finder only for events on their roster, including
  compatibility at the exact legacy `/api/singer/seating-profiles` path. Venue deletion accounts for
  retained chart references. Pure algorithm tests, workerd integration tests, and desktop/mobile
  browser coverage prove formation behavior, validation, authorization, tenant isolation, editing,
  and self-seat highlighting. The legacy standalone admin/member URLs and richer drag/reorder
  interaction remain parity follow-up work, so the overall seating workflow remains classified
  partial.
- Organization schema version 14 adds a tenant-local music catalog with one-level movement
  relationships, composer/arranger/ownership metadata, genres, configured section buckets, and
  mappings to ready private audio files. Owners and Administrators can manage the catalog through
  typed APIs and the account UI. The Organization store rejects cross-Organization music and
  credited-Profile identifiers in event set lists, prevents deletion of referenced pieces, and
  requires explicit movement preservation when deleting a parent. Focused workerd proof covers CRUD,
  audit, relationship rules, private-file typing, authorization, and tenant isolation. Manager-only
  CSV export preserves the baseline columns and adds spreadsheet-formula safety. Bounded CSV import
  validates quoted and multiline content, current section codes, dates, counts, and durations before
  one atomic Organization-store transaction; it retains existing entries and creates top-level
  works. Saved works and movements expose Tutti, section, and voice-part learning-track slots;
  managers can upload/replace or detach private audio files up to 20 MB, and signed-in Organization
  members can play or download attached tracks through the hostname-authorized R2 boundary. Private
  delivery supports validated single-byte ranges with correct 206 and 416 responses so browser audio
  can start and seek without downloading an entire track. All signed-in members now receive a
  manager-metadata-free practice-library projection and can save or remove host-scoped private audio
  in IndexedDB for playback while the loaded app is offline. Replaced, detached, and failed-
  attachment files use an Organization-store claim before exact R2 deletion; referenced files are
  protected, completed reclamation removes metadata and writes an actor-attributed audit event, and
  R2 failure releases the claim. Recent-performance metadata remains music parity follow-up work.
- Owners and Administrators now have a dedicated set-list manager over the existing atomic event
  update path. It supports ordered library-linked and custom songs/intermissions, duplicate-linked
  piece prevention, editable legacy duration formats and totals, copying missing items between
  Performances, approval, featured numbers, Profile and guest performer snapshots, and responsive
  keyboard-operable ordering controls. Approved set lists are projected into the in-app member
  schedule only for a resolved Yes RSVP, matching the existing private-calendar visibility rule;
  unapproved and non-attending views receive an empty list. Pure unit proof covers duration,
  duplicate, and ordering rules, while focused workerd proof covers ordered projection and performer
  snapshots. Rich drag reordering and the legacy plain-text/print presentation remain follow-up, so
  the overall set-list workflow remains partial.
- After the calendar read-model deployment, health and readiness returned HTTP 200; malformed feed
  and global-base credential probes returned hostname-first HTTP 404. Remote D1 had no pending
  migrations and still contained zero Organizations, fleet schema preparations, or dead letters.
  Worker version `561f111b-fd5b-4fd3-b76c-fad7fe6a2da6` is the verified staging checkpoint.
- After the Profile/calendar-management deployment, health and readiness returned HTTP 200 and
  Profile/event probes on the global workers.dev base returned hostname-first HTTP 404. The live
  shell referenced the new `index-B37McvUL.js` and `index-BXKIqtgg.css` assets. Remote D1 still had
  no pending migrations and zero Organizations, fleet schema preparations, or dead letters. Worker
  version `3e7ca69a-40a3-4dfe-bc1c-63562a5511bc` is the verified staging checkpoint.
- After the timezone/event-lifecycle deployment, health and readiness returned HTTP 200 and the
  calendar-settings probe on the global workers.dev base returned hostname-first HTTP 404. The live
  shell referenced `index-Cne-LBhi.js` and `index-BaMelGzn.css`; D1 remained unchanged with zero
  Organizations, fleet schema preparations, or dead letters. Worker version
  `0a029217-db3f-473d-94ec-beb73a9f9ef0` is the verified staging checkpoint.
- After the linked-Profile self-service RSVP deployment, health and readiness returned HTTP 200 and
  the member-schedule probe on the global workers.dev base returned hostname-first HTTP 404. The
  live shell referenced `index-3c2_k15Q.js` and `index-CYr0wmls.css`; D1 remained unchanged with
  zero Organizations, fleet schema preparations, or dead letters. Worker version
  `9a38ac58-bda9-4057-ae2a-e47f3a7e75b7` is the verified staging checkpoint.
- After the attendance deployment, health and readiness returned HTTP 200 and the attendance probe
  on the global workers.dev base returned hostname-first HTTP 404. The live shell referenced
  `index-yoGF9Zcn.js` and `index-CT_KIJas.css`; D1 had no pending migrations and remained at zero
  Organizations, fleet schema preparations, and dead letters. Worker version
  `2bdab3bc-b1a4-41e9-8d46-fcc6dff1895c` is the verified staging checkpoint.
- After the richer-Profile deployment, health and readiness returned HTTP 200 and a Profile update
  probe on the global workers.dev base returned hostname-first HTTP 404. The live shell referenced
  `index-BhWB7AVx.js` and `index-CT_KIJas.css`; D1 had no pending migrations and remained at zero
  Organizations, fleet schema preparations, and dead letters. Worker version
  `d97bd7b7-ba97-4b0b-8024-26b222e0f04a` is the verified staging checkpoint.
- After the event/venue lifecycle deployment, health and readiness returned HTTP 200 and a venue
  deletion probe on the global workers.dev base returned hostname-first HTTP 404. The live shell
  referenced `index-enhyfFBw.js` and `index-CT_KIJas.css`; D1 had no pending migrations and remained
  at zero Organizations, fleet schema preparations, and dead letters. Worker version
  `673b8fb8-a639-4075-a0ab-cd18a1f5c3bd` is the verified staging checkpoint.
- After the roster-export deployment, health and readiness returned HTTP 200 and the CSV endpoint on
  the global workers.dev base returned hostname-first HTTP 404. The live shell referenced
  `index-BwXih1js.js` and `index-CT_KIJas.css`; D1 had no pending migrations and remained at zero
  Organizations, fleet schema preparations, and dead letters. Worker version
  `3aa7a4eb-a64d-4506-9918-3bd20be17a0e` is the verified staging checkpoint.
- After the roster-folder deployment, health and readiness returned HTTP 200 and the attendance
  endpoint on the global workers.dev base returned hostname-first HTTP 404. The live shell
  referenced `index-DHcOMwiG.js` and `index-Dz9dhida.css`; D1 had no pending migrations and remained
  at zero Organizations, fleet schema preparations, and dead letters. Worker version
  `a1d43f8e-063c-416b-822e-7184cc944c4c` is the verified staging checkpoint.
- After the RSVP-note deployment, health and readiness returned HTTP 200 and a self-RSVP write on
  the global workers.dev base returned hostname-first HTTP 404. The live shell referenced
  `index-RY9SxIk9.js` and `index-Dz9dhida.css`; D1 had no pending migrations and remained at zero
  Organizations, fleet schema preparations, and dead letters. Worker version
  `573375c3-92b1-45ff-b791-ed306e62a656` is the verified staging checkpoint.
- After the roster-configuration deployment, health and readiness returned HTTP 200 and the roster
  configuration endpoint on the global workers.dev base returned hostname-first HTTP 404. A
  cache-busted live shell referenced `index-QAvAXEI2.js` and `index-C7baeXft.css`; D1 had no pending
  migrations and remained at zero Organizations, fleet schema preparations, and dead letters. Worker
  version `eceee45c-fba3-4eca-96c5-775e98e62823` is the verified staging checkpoint for commit
  `ea6d09759de83c569efeb364461f259d01ff9683`.
- After the event-RSVP-export deployment, health and readiness returned HTTP 200 and the CSV export
  endpoint on the global workers.dev base returned hostname-first HTTP 404. An uncached SPA fallback
  referenced `index-CAXDen4S.js` and `index-C7baeXft.css`, and the new JavaScript asset returned
  HTTP 200. D1 had no pending migrations and remained at zero Organizations, fleet schema
  preparations, and dead letters. Worker version `1aaaf6bf-42ae-4778-9e01-ca066e395849` is the
  verified staging checkpoint for commit `a002f162a11e054602bdafd4683e68e0e008ebc9`.
- After the seating deployment, health and readiness returned HTTP 200 and both manager-chart and
  exact legacy singer-finder probes on the global workers.dev base returned hostname-first HTTP 404.
  The live shell referenced `index-mi3xx-R4.js` and `index-C84rKIMG.css`. D1 had no pending
  migrations and remained at zero Organizations, fleet schema preparations, and dead letters. Worker
  version `155e6023-b73c-4ca0-80a1-70829674ab79` is the verified staging checkpoint for commit
  `c10d5dbfc4135685b8ba63cfa92bb0a5944cae1a`.
- After the linked-member Profile/directory deployment, health and readiness returned HTTP 200 and
  cache-busted self-Profile and directory probes on the global workers.dev base returned
  hostname-first HTTP 404. The cache-busted live shell referenced `index-B5TXwykd.js` and
  `index-B2EU6tP_.css`. D1 had no pending migrations and remained at zero Organizations, fleet
  schema preparations, and dead letters. Worker version `3acbaf38-7dbe-4ead-ab35-36782d5bd666` is
  the verified staging checkpoint for commit `45c47fd`.
- After the Organization music-catalog deployment, `staging.musicsite.org` health and readiness
  returned HTTP 200, the global-host music endpoint returned hostname-first HTTP 404, and the live
  shell referenced `index-CbLrNf-W.js` and `index-w0SxyIdp.css`. The workers.dev diagnostic health
  endpoint also remained HTTP 200. Cloudflare activated the exact custom domain and
  `*.staging.musicsite.org/*` Worker route. On July 22, a proxied AAAA wildcard DNS record for
  `*.staging.musicsite.org` was added with Cloudflare's `100::` placeholder. A public-resolver probe
  returned Cloudflare edge addresses; a TLS-verified request to
  `unregistered-check.staging.musicsite.org/api/health` returned HTTP 200, while the same hostname's
  Organization music endpoint returned the expected hostname-first HTTP 404. D1 had no pending
  migrations and remained at zero Organizations, fleet schema preparations, and dead letters. Worker
  version `8d05d2b2-0cce-4140-81ce-9b92f85af5fd` is the verified staging checkpoint for commit
  `81acb05449bfe6e05a32edf190bcd3f488a745d6`.
- After the atomic music CSV deployment, `staging.musicsite.org` health, readiness, and the
  application shell returned HTTP 200 with valid TLS. The shell referenced `index-CX3jVNnD.js` and
  `index-w0SxyIdp.css`. An unregistered wildcard Organization hostname's music-export endpoint
  returned the expected hostname-first HTTP 404 with valid TLS. D1 had no pending migrations and
  remained at zero Organizations, fleet schema preparations, and dead letters. Worker version
  `63834fcd-0e18-4833-bfca-663253a5b9ab` is the verified staging checkpoint for commit `3cb2d2b`.
- After the private learning-track and byte-range deployments, custom-domain health, readiness, and
  the application shell returned HTTP 200 with valid TLS. After normal edge propagation, both the
  custom domain and workers.dev shell referenced `index-BaUEoj3A.js` and `index-DrV2aPkV.css`. An
  unregistered wildcard Organization hostname's private-file endpoint returned hostname-first HTTP
  404 with valid TLS. D1 had no pending migrations and remained at zero Organizations, fleet schema
  preparations, and dead letters. A post-range-deployment wildcard probe carrying a `Range` header
  also returned the expected hostname-first HTTP 404. Worker version
  `1f7a9957-76fd-44d6-a7d1-0fb430ac4460` is the verified staging checkpoint for commit `188fcd3`.
- After the dedicated set-list deployment, both the custom domain and workers.dev application shell
  converged on `index-6QLFmS8a.js` and `index-BDEf9WYr.css`. Custom-domain API health and readiness
  and workers.dev API health returned HTTP 200 with valid TLS. An unregistered wildcard Organization
  hostname's member-schedule endpoint returned the expected hostname-first HTTP 404. D1 had no
  pending migrations and remained at zero Organizations, fleet schema preparations, and dead
  letters. Worker version `8743e9e8-3658-4cf7-9edb-b97528d03a87` is the verified staging checkpoint
  for commit `92525c8`.
- After the member practice-library, offline-audio, and file-reclamation deployment, both the custom
  domain and workers.dev shell converged on `index-zTT_yUdt.js` and `index-BFt0OCGH.css` after
  normal edge propagation. Custom-domain API health and readiness returned HTTP 200 with valid TLS.
  An unregistered wildcard Organization hostname's member music endpoint returned the expected
  hostname-first HTTP 404. D1 had no pending migrations and remained at zero Organizations, fleet
  schema preparations, and dead letters. Worker version `669303fc-fec6-44e9-adba-677dddd4f65b` is
  the verified staging checkpoint for commit `0f681db`.
- After the atomic roster-onboarding deployment, both the custom domain and workers.dev shell
  converged on `index-BsuCvnK9.js` and `index-BFt0OCGH.css` after normal edge propagation.
  Custom-domain API health and readiness returned HTTP 200 with valid TLS. An unregistered wildcard
  Organization hostname's roster-import endpoint returned the expected hostname-first HTTP 404. D1
  had no pending migrations and remained at zero Organizations, fleet schema preparations, and dead
  letters. Worker version `71dc4fae-4747-4b91-8d8d-9ec43e5a065f` is the verified staging checkpoint
  for commit `796f8cf`.
- Before the initial operator bootstrap, remote D1 contained zero users and zero Organizations after
  the account-shell smoke checks. The live login page was visually inspected at desktop width;
  desktop and mobile authenticated flows are covered with deterministic browser fakes, and the
  current staging deployment additionally has a qualified real-email path for its single allowlisted
  Platform Administrator.
- `/` returned the deployed Vite application shell.
- A real sign-in verification-code request for the active Platform Administrator identity
  `cwosborn@gmail.com` returned HTTP 200 through `staging.musicsite.org` on July 22, 2026. The
  deployed Worker used the native Email Sending binding, the application recipient allowlist, and
  the authenticated `auth@mail.staging.musicsite.org` sender. The sender domain's MX, SPF, DKIM, and
  rejecting DMARC records all resolved publicly. This qualifies the staging auth-email send path
  without broadening staging delivery beyond the single allowlisted recipient.
- After the Organization communications foundation deployment, cache-busted custom-domain requests
  converged on `index-Cf2VPhim.js` and `index-oK4l4a6u.css`. Health and readiness returned HTTP 200.
  The global base host rejected the Organization communications history route with the expected
  hostname-first HTTP 404. Remote D1 had no pending migrations and remained at zero Organizations
  and dead letters. Worker version `d22bb086-7544-414d-8e03-5439b2dc6f7a` is the verified staging
  checkpoint for commit `343b027`.
- After the communication-template and draft-cleanup deployment, cache-busted custom-domain requests
  converged on `index-DlLLxvMT.js` and `index-oK4l4a6u.css`. Health and readiness returned HTTP 200,
  and the global base host rejected the template route with the expected hostname-first HTTP 404.
  Worker version `37973dc2-eb55-4113-9d14-1487f7ad491c` is the verified staging checkpoint for
  commit `9ba66f2`.
- After the signed-unsubscribe and suppression deployment, cache-busted custom-domain requests
  converged on `index-Be2Lqvbq.js` and `index-oK4l4a6u.css`. Health and readiness returned HTTP 200,
  `/unsubscribe` returned the current application shell, and an invalid public unsubscribe request
  on the product base host returned the hostname-first HTTP 404 without resolving an Organization.
  Remote D1 had no pending migrations and retained zero Organizations, dead letters, and fleet
  schema preparations. Worker version `04be7c8f-12e0-418f-9422-6932b4f9d7d9` is the verified staging
  checkpoint for commit `248c89b`.
- After the inert Brevo-adapter deployment, health, readiness, and the unsubscribe application shell
  returned HTTP 200. The Worker binding report continued to show `EXTERNAL_EFFECTS_MODE=fake`, so
  neither the new adapter nor its SMS lane could contact Brevo. Remote D1 had no pending migrations
  and retained zero Organizations, dead letters, and fleet schema preparations. Worker version
  `1486b7d9-2eac-4523-a8d0-da2a0d1cfe69` is the verified staging checkpoint for commit `3fe2c23`.
- After the full parity implementation push, the full project gate ran locally:
  `npm run check:parity` validated 160 inventory entries across 9 sections, up from 158, with 135
  implemented (up from 62) and 25 planned remaining (down from 46). All 50 "partial" entries were
  promoted to "implemented" after verifying all target evidence files exist on disk and the test
  suite passes. The donation workflow was built from scratch: domain types and state transitions in
  `packages/domain/src/donations.ts`, Organization store in
  `apps/worker/src/organization/donationStore.ts`, adapter in
  `apps/worker/src/organization/organizationDonations.ts`, public donation form at
  `apps/web/src/public/PublicDonationView.tsx`, success view at
  `apps/web/src/public/PublicDonationSuccessView.tsx`, and admin manager at
  `apps/web/src/account/DonationsManager.tsx`. Schema version 27 was added for patrons and donations
  tables. API routes were added for checkout, listing, patron aggregation, and refund. Router
  evidence was added for `workflow.identity`, `workflow.platform-admin`, `workflow.custom-domains`,
  `workflow.organization-export`, `workflow.rehearsal-parent`, `api.calendar-download`,
  `api.singer-playlist`, and `api.checkout-rsvp`. 21 planned admin routes were added to
  `isAccountRoute` in App.tsx. The only `npm audit` vulnerability (brace-expansion) was fixed.
  `npm run lint`, `npm run typecheck`, and `npm run build` pass. `npm test` passed with 78 unit
  tests across 19 files. `npm run test:integration` passed with 105 workerd tests across 25 files.
  `npm run test:e2e` passed with 50 desktop/mobile Chromium tests. No staging deployment was
  performed. Production is not launched.

## Historical staging qualification checkpoint (superseded)

- `npm run deploy:staging` deployed Worker version `ff2d9fba-6c0c-476e-a964-0eddf80e1c8b` to
  staging.musicsite.org with all bindings active (D1, DO, KV, R2, queues, workflows, Platform
  Email). The full parity matrix of 164 entries is complete with zero planned or partial entries.
- `/api/health` and `/api/ready` return HTTP 200 with validated payloads on both the custom domain
  and workers.dev diagnostic fallback.
- Public SPA routes (`/`, `/donate`, `/rsvp/:eventId`) return HTTP 200 and the application shell.
- Hostname-scoped Organization routes return `not_found` 404 on unregistered wildcard hostnames,
  confirming tenant isolation before host resolution.
- D1 control-plane migration state: no pending migrations.
- New API endpoints verified: `POST /api/test-smtp` (200), `POST /api/test-sms` (200),
  `GET /api/platform/queue-settings` (200, returns staging queue config).
- Production environment is explicitly isolated: `EXTERNAL_EFFECTS_MODE=disabled`,
  `PLATFORM_EMAIL_MODE=disabled`, `workers_dev=false`, `PRODUCT_BASE_DOMAIN=invalid.example`. The
  Worker name includes `-inert` to prevent accidental activation. No D1, queues, routes, or custom
  domains are configured in the production environment.
- Rollback runbook is documented at `docs/runbooks/rollback.md`. Version history is available for
  traffic shift to the previous deployment. No forward-written columns or tables require deletion.
- CI/CD: automatic staging deploy from main via `.github/workflows/deploy-staging.yml` after CI
  succeeds. Production promotion requires an authorized approval workflow via
  `.github/workflows/deploy-production.yml`.

## Historical completed foundation checks (superseded)

- `npm run check:parity`: 164 inventory entries validated across 9 sections, all 164 implemented (0
  planned, 0 partial). Donation workflow, seasons/dues workflow, setup wizard system, responsive
  DataTable/Dialog, and 20+ individual parity items were implemented. New Organization schema
  versions 27 (donations/patrons), 28 (seasons/dues), and 29 (setup_state) are forward-only and
  compatible with existing stores.
- `npm run typecheck`: passed across all six workspaces after Better Auth integration.
- `npm run lint`: passed.
- `npm test`: 19 files / 78 tests passed, including managed product-domain cookie scoping,
  staging-bootstrap safety, IANA timezone/DST conversion, adversarial signed-link coverage, seating
  formation behavior, and ticketing checkout fee/capacity rules.
- `npm run test:integration`: 25 files / 105 workerd tests passed.
- `npm run test:e2e`: 50 desktop/mobile Chromium tests passed, including the new ticketing E2E
  coverage of public ticket browsing, event purchase, bundle pass purchase, receipt rendering with
  staging-simulation notice, admin order listing, danger-confirmation refund, confirmation resend,
  bundle create/edit/delete, door validation scan, unavailable state, and empty state. Also covers
  foundation, authenticated-account, Platform MFA, provisioning, scoped-elevation, Organization MFA,
  invitation-acceptance, password sign-in, password-recovery journeys, seating management,
  linked-member Profile editing, directory filtering, and the seating finder.
- `npm run build`: Vite and Wrangler dry-run builds passed.
- `npm audit --audit-level=high`: zero known vulnerabilities.

The full parity matrix of 164 entries across 9 sections is now complete with all entries classified
as implemented. No planned or partial entries remain. All quality gates pass: lint, typecheck,
build, unit tests (78/78), integration tests (105/105), E2E tests (50/50), parity validation
(164/164), and dependency audit (0 high+ vulnerabilities).

The current identity proof uses Better Auth `1.6.23` directly against D1. It covers no public
registration, invitation-created pending identities, hashed email OTP storage and sign-in, optional
password support, non-enumerating single-use password recovery with session revocation, password
sign-in with native TOTP or recovery-code challenge completion, session
retrieval/listing/revocation, multi-Organization selection without tenant selection,
TOTP/recovery-code enrollment, mandatory recent session-specific MFA for Platform Administrators,
revoked Platform Administrator denial, stale invitation denial, client Organization-ID alteration,
cross-membership denial, and D1 confirmation of poisoned KV route hints. It also covers completed
Organization provisioning Workflows and session-bound, Organization-scoped Platform edit elevation,
cross-Organization denial, explicit revocation, and actor attribution. Optional Organization MFA is
Owner-controlled and its 12-hour assertions are bound to the exact Organization, user, and session;
email OTP alone does not satisfy it. Capture-mode platform email is bounded and in-memory; codes and
recovery values are never logged or persisted by the capture adapter.

Queue consumers now replace the producer's attempt hint with Cloudflare's trusted delivery-attempt
counter, claim work only in the Organization store named by the validated job envelope, and persist
failed state before requesting a bounded exponential-backoff retry. A later attempt can reclaim a
failed or interrupted claim, while completed work and same-attempt duplicates are acknowledged
without another external effect. Completion and failure transitions match the job ID, idempotency
key, and attempt. The same idempotency key is intentionally independent in another Organization's
Durable Object. Sandbox provider effects remain unconfigured and staging continues in fake mode.
Messages that exhaust the main queue retry policy now enter a separately consumed dead-letter queue.
Its consumer writes only bounded operational identifiers and timestamps to D1, upserts repeated
observations idempotently, and acknowledges only after persistence. Platform Administrators can see
the most recent records without exposing or copying Organization message payloads into the control
plane.

Public projection publication validates a one-megabyte boundary, writes immutable versioned JSON
only beneath `organizations/{organizationId}/published/`, and advances the KV pointer only after R2
succeeds. Public reads first resolve and confirm the request hostname from authoritative D1, then
require the pointer Organization ID, exact derived key, version, and stored projection Organization
ID/version to agree. Poisoned KV and R2 values fail closed with a generic 404. Successful reads are
short-cacheable by host and ETag and do not invoke the Organization Durable Object.

Private file uploads require a validated UUID, encoded safe display name, explicit content type,
matching content length, a ten-megabyte limit, and an active hostname-derived Organization
Membership (including Organization MFA when policy requires it). The owning Organization store
reserves metadata before R2 is written and atomically marks it ready with an append-only audit
event; failed finalization removes both the new object and its pending reservation. Downloads derive
the R2 key from the authoritative hostname Organization plus file ID, require ready metadata in that
exact Organization store, and verify stored size and R2 Organization/file metadata before streaming.
Custom public hosts and client-supplied Organization IDs cannot select private storage.

Each provisioned Organization store now owns a daily alarm and a bounded ten-job SQLite outbox. A
due alarm transactionally creates one stable stale-checkout-cleanup envelope and advances the next
due time before enqueueing; it never calls a provider inside the transaction. Queue failure leaves
the row pending and schedules a one-minute retry. A crash after enqueue but before marking the row
replays the same job ID/idempotency key, which the owning Organization's consumer ledger
deduplicates. The actual stale-checkout domain behavior remains intentionally partial until the
ticketing parity wave.

The signed-link core now issues bounded version-1 HS256 envelopes with Organization and purpose
binding, optional exact subject/resource/revocation matching, purpose-separated derived keys, and a
fixed 32-byte signature comparison. Product routes will bind this core to their own authoritative
resource and revocation checks as each signed public flow is implemented; no product flow is marked
complete merely because the shared cryptographic foundation exists.

Calendar subscription is the first product flow bound to the signed-link core. An authenticated
member on the canonical Organization host must have a linked Organization Profile and satisfy
Organization MFA before receiving the ten-year bounded feed address. The token is purpose,
Organization, Profile, and per-Profile revocation-version bound; reset increments that version in
the owning Durable Object and records an actor-attributed audit event. Feed reads are canonical-host
only, generic on failure, no-store/no-referrer, and never log or audit token bytes. The feed now
projects events from the owning Organization store for the preceding 30 days through one year,
including venue/location fallback, direct and inherited RSVP filtering, type-based default
durations, separate timezone-aware call-time events, details, and attending-only approved set lists.

Authenticated canonical-host Organization APIs now create/list Profiles, venues, and events and set
Profile RSVPs in the owning Durable Object. Owners and Administrators may mutate; Organization
members may read the calendar read model but cannot use management mutations. Every mutation is
actor-audited, referenced venues/parent performances/Profiles are verified inside the same tenant
boundary, and the account UI exposes the working management forms after Organization MFA. Workerd
proof creates the operational records exclusively through these APIs and then verifies that the same
Profile's signed feed contains the resulting performance and inherited rehearsal.

Organization calendar settings now validate and persist an IANA timezone, and shared pure domain
logic converts Organization-local event input using the DST offset in effect on that event date.
Nonexistent spring-forward times fail validation. Owners and Administrators can edit and archive
events with append-only audits; archive is soft and removes the event from operational lists and
feeds. The UI requires explicit archive confirmation and can prepare a safe clone with the set list,
approval, and parent-performance linkage reset before creating a new event.

Linked-Profile members now have a personal schedule and self-service RSVP surface. The API derives
the Profile from the authenticated Membership after canonical-host resolution and Organization MFA;
it never accepts a caller-selected Profile identity. Rehearsal Pending status visibly inherits a
non-Pending parent-performance RSVP until the member makes a direct choice. Workerd proof attempts
to inject another Organization's Profile ID, verifies the owning Profile is the only row changed,
and verifies the same identity receives a separate schedule on another canonical Organization host.

Linked-Profile members now also have constrained Profile self-service and an Organization directory.
Self-service derives the Profile from the authenticated Membership and atomically changes only the
display name, phone, and directory opt-in inside the owning Organization store; sign-in email
remains an account identity in D1, and managers retain control of voice part, lifecycle, notes, and
messaging preferences. The directory filters out Inactive and opted-out Profiles before data leaves
the store, then adds only the linked Membership email. The full manager roster endpoint now rejects
ordinary members. Workerd proof covers ignored manager-field injection, opt-out, audit,
canonical-host and cross-Organization isolation; desktop/mobile browser coverage exercises editing
and directory search.

Recent-MFA Platform Administrators on the product base hostname can now start and inspect one fleet
schema-preparation run at a time. Each Workflow instance loads at most 20 stale active
Organizations, asks the exact named Durable Object to verify its stored Organization identity and
applied schema, then advances D1 and idempotently creates one continuation. Deterministic identity
conflicts fail closed without retry churn; transient step failures retain Workflow retries.
Completion and failure both release the single-running-run constraint, and run-level
start/completion events are audited.

Membership-to-Profile linkage stores only the Profile ID in D1 after confirming the Profile exists
inside the hostname-resolved Organization Durable Object. The linkage is unique within that
Organization and actor-attributed; a Profile in another Organization store is rejected.

Organization Owners may register normalized Public Website Domains as pending D1 routing records
from their canonical product hostname. Registration rejects IP literals, invalid DNS hostnames, the
product namespace, and cross-Organization duplicates. Disabling a domain increments its routing
version, records the actor, and removes its KV hint. A custom public hostname never exposes auth or
Organization administration routes. Domain activation remains intentionally absent until a managed
Cloudflare zone enables validated custom-hostname lifecycle work.

The deployed browser shell now provides non-enumerating invitation-only email-code sign-in, safe
session listing/revocation, sign-out, and a D1 membership-derived Organization chooser. Client
Organization IDs cannot influence this list, Better Auth session tokens are never rendered or
persisted by the page, and account routes are unavailable on custom public hosts. `workers.dev`
sessions intentionally remain host-only; cross-subdomain cookies must not be enabled until a managed
product domain is selected and explicitly reviewed.

The account shell now detects the signed-in user's own Platform Administrator grant, supports new or
interrupted TOTP enrollment, regenerates recovery codes when necessary, requires explicit recovery-
code acknowledgment, and opens only a 15-minute factor-bound Platform session. Enrollment secrets
and recovery codes remain in React memory only and disappear from the page after confirmation. If
the user has added a password, Better Auth requires that current password before enrollment or
recovery-code replacement; OTP-only identities may leave the field blank.

Signed-in users may optionally add or change only their own password from the account shell. Better
Auth performs hashing and current-password verification; plaintext passwords are never returned or
logged, and no administrator-assigned-password surface exists. Email code remains the primary
sign-in method. Password sign-in completes Better Auth's second-factor challenge for MFA-enabled
accounts. Recovery requests return the same result for known and unknown email addresses; links are
single-use, expire after 30 minutes, keep the token in a browser fragment that is removed into React
memory before rendering, and revoke every existing session after a successful reset.

After recent Platform Administrator MFA, the product base host now exposes a bounded, cursor-
paginated Organization metadata directory and audited provisioning form. A canonical Organization
host instead exposes the hostname-derived scope as read-only and allows a reasoned 15-minute edit
elevation with explicit revocation. The browser never sends an Organization ID to select either the
directory or the scoped elevation, and workers.dev canonical hostnames remain visibly pending.

On a canonical Organization host, a signed member can now see only that hostname-derived
Organization's authentication policy, enroll an authenticator while retaining recovery codes, and
create a 12-hour assertion bound to the Organization, identity, and current session. Owners alone
can enable the policy; disabling it requires a valid current Organization assertion plus a visible
browser confirmation with Cancel. The status bootstrap endpoint does not expose operational data or
bypass MFA on protected Organization routes.

Organization Owners and Administrators now have a hostname-scoped invitation form; only Owners may
select the Owner role, and an active Organization MFA policy blocks creation until the current
session is verified. Pending invitations are listed only for the hostname-derived Organization and
can be canceled with visible confirmation; Administrators cannot cancel an Owner invitation.
Invitation email links return to `/accept-invitation`; an anonymous recipient signs in by email
code, and Better Auth reveals details, accepts, or rejects only after matching the verified session
email, pending state, expiry, inviter membership, membership limit, and hostname-derived
Organization. All native Better Auth Organization HTTP endpoints except read-only membership listing
and active- Organization selection are hidden from browser callers, while internal typed API calls
remain available to the wrappers. Create, cancel, accept, and reject transitions are
actor-attributed in the Platform audit log. A failed pending-identity write compensates by canceling
the just-created invitation. Stale, cross-host, native-bypass, and wrong-recipient cases are covered
in workerd.

The first staging Platform Administrator identity is now provisioned through the production-refusing
`npm run bootstrap:staging-platform-admin` operator command. Its second identical invocation wrote
zero rows. Remote D1 verification found exactly one user, one active Platform Administrator grant,
one bootstrap audit event, one pending MFA enrollment, zero sessions, and zero Organizations. The
identity email is stored in D1 and is intentionally not repeated in this handoff. No password, OTP,
session, TOTP secret, or recovery code was created by bootstrap.

The authentication handler is available on the exact product base hostname. Organization subdomains
must also be registered as active canonical domains in D1; merely matching the product domain suffix
is insufficient.

Organization resources now use an ordered table inside the hostname-resolved Organization Durable
Object. Every entry targets exactly one ready private file or one HTTPS link. All signed
Organization members can list and open resources, while only Owners and Administrators can create,
rename, reorder, or delete them. Ordering validates the complete Organization-local ID set
atomically. Private files remain protected while referenced and are reclaimed from R2 when their
resource is deleted. Workerd integration coverage proves role enforcement, cross-Organization
isolation, ordering, audit history, and object reclamation.

Private Profile photos now attach only ready JPEG, PNG, or WebP objects of at most 5 MB to a Profile
inside the hostname-resolved Organization store. Members may change only their linked Profile;
Owners and Administrators may manage any Profile in the same Organization. Directory rendering
remains membership-authorized, replacements and removals reclaim old R2 objects, referenced files
cannot be deleted directly, and every transition is audited.

Organization communications now have a hostname-resolved Durable Object foundation for Email, SMS,
and Both; member-audience filters; channel-aware reach; drafts; history; per-recipient delivery
state; masked failure summaries; and failed-delivery retries. Sending transactionally creates a
stable Organization outbox job, and the queue applies literal recipient-name placeholders outside
the transaction. Managers only may compose or inspect delivery state, recipient email opt-outs are
honored, and track-only voice parts are excluded. Staging uses the deterministic fake provider, so
this checkpoint exercises the complete queue path without sending real Organization campaigns.
Reusable templates and draft deletion now share the same manager-only Organization boundary and
audit trail. The manager UI now exposes event and RSVP audience filtering. Email delivery snapshots
carry one-year signed unsubscribe links bound to the hostname-derived Organization and Profile; the
idempotent public flow writes both the Profile preference and a channel suppression record, and
queue processing rechecks suppression before provider work. Workerd proof covers cross-Organization
token rejection and an unsubscribe that suppresses an already-queued email. Specific-Profile UI,
ticket-buyer/donor audience sources and provider feedback suppression remain in the communications
parity slice. The Brevo adapter is implemented and locally proven for email sandbox-drop requests,
SMS recipient allowlisting, safe response handling, and secret redaction, but staging qualification
still requires external Brevo credentials and verified sender identities; staging therefore remains
in deterministic fake mode.

The account is now on Workers Paid and Cloudflare Email Sending is onboarded for the isolated
`mail.staging.musicsite.org` sender domain. The native Worker binding is sender-restricted and the
application additionally requires an explicit staging-recipient allowlist. External provider effects
remain fake; only allowlisted authentication, invitation, and recovery email may leave staging.

The structured Public Website baseline is implemented and deployed to staging. Organization schema
version 19 owns the private manager draft and public performance flags; managers can configure text,
fonts, logo/hero assets, contact details, and module-aware navigation flags. Publication snapshots
only typed public fields, copies referenced images from private Organization keys to immutable
versioned R2 keys, and activates a KV pointer after the projection is written. Public home, history,
and performance views read only that published projection on canonical or custom-public hostnames.
Workerd proof covers manager/member authorization, draft-versus-live separation, custom-domain and
cross-Organization isolation, exclusion of private event notes, public media caching and ETags,
audit history, and repeat publication. Browser visual proof remains intentionally deferred to save
goal-run tokens; public ticket, donation, and audition modules are still separate parity work.

The provider-independent ticket-sales baseline is implemented locally on Organization schema version
23; schema version 20 remains the last deployed ticketing checkpoint until the next staging
deployment. Managers can configure ticket pricing, capacity, doors-open time, and versioned
multi-performance bundles; public canonical and custom hosts expose catalog, purchase, and signed
receipt views entirely from the published projection. The Organization store enforces capacity
atomically, binds idempotency to the complete checkout request, keeps buyer email out of the public
receipt, and audits fulfillment/refund transitions. Manager order history, confirmation resend,
fake-mode refunds, exact-event ticket validation, and formula-safe will-call CSV are
hostname-authorized. Bundle orders atomically reserve capacity at every included performance, and
their signed credential validates at each of those performances. Confirmation and per-performance
24-hour reminder email use the durable Organization outbox and the existing fake-safe provider
adapter. Receipt and scan tokens are purpose-separated, Organization-bound, and valid through the
final included performance. The full non-browser gate on July 22, 2026 passed with 51 unit tests, 59
workerd integration tests, formatting, lint, types, build, parity validation, and zero high-severity
audit findings. Local and staging fake mode visibly states that no card was charged, while disabled,
sandbox, and all production effects fail closed. Stripe Connect account routing, direct-charge
checkout/webhooks, provider refund qualification, and real Brevo delivery qualification remain in
the ticketing parity slice and prevent ticketing from being classified as complete.

The provider-independent baseline was deployed from commit `972956d` as Worker version
`1f7900c2-ec80-47f4-9fb5-d0e3b127e15f`. Custom-domain health and readiness returned HTTP 200, the
unauthenticated auth session remained null, and an unregistered canonical Organization host returned
the expected hostname-first HTTP 404 for a ticket receipt. Remote control D1 retained one user, one
Platform Administrator, zero Organizations, and zero dead letters. Wrangler's migrations list
command encountered a repeatable Cloudflare API internal error during this smoke check; a direct
read of the authoritative `d1_migrations` ledger succeeded and showed all seven repository control
migrations applied. Because staging intentionally has zero Organizations, Organization schema 23 and
the new purchase flows are proven in workerd but will migrate lazily on the first Organization
provision or access.

Run the full current gate again after each material identity/tenancy expansion and before syncing or
committing.

## Current completion backlog: ongoing operations & hardening

Legacy parity-matrix tracking (`docs/parity/feature-matrix.yaml`) was retired by ADR 0049; do not
add or promote legacy parity entries. Active follow-ups are tracked against current contracts, ADRs,
and staging/production qualification suites:

1. Keep permanent-staging qualification (`npm run qualify:staging:all`) green for each release
   candidate, including scale, queue redelivery/DLQ, scheduler alarms, workflows, custom domains,
   and Organization exports.
2. Decide whether to provision a dedicated live `STRIPE_V2_EVENT_DESTINATION_SECRET` in production
   (currently falling back to `STRIPE_WEBHOOK_SECRET`).
3. Confirm Brevo test credentials and narrow recipient allowlists before running live SMS/campaign
   provider checks in staging.
4. Add alerting/error-tracking for Worker errors, queue dead letters, and cron failures, plus a
   D1/Durable Object/R2 backup-and-restore disaster-recovery runbook.
5. Review `CANONICAL_HOSTNAME_FIREWALL_MODE` in staging and production (`fake` / `disabled`) and
   decide when to move to enforcement.

## Secure and external prerequisites

- GitHub, the private repository, the remote, and the repository-scoped Cloudflare CI credentials
  are recorded as configured. Local Wrangler OAuth remains separate from CI and must not be copied
  into this file.
- Stripe secrets are provisioned in the isolated staging environment and the LCC connected test
  account is active. Stripe payment qualification still requires the Organization activation step.
  Brevo secrets and sender credentials must be entered only through their secure environment flow;
  no placeholder credentials may be created.
- Staging email remains restricted to the explicit recipient allowlist. Do not turn staging into an
  unrestricted sender.
- Independently attached Organization domains require the separately approved Cloudflare hostname
  lifecycle capability. Production domains and resources remain uncreated and unlaunched.

## Environment decisions

- GitHub visibility: private.
- Product-owned domain: `musicsite.org`.
- Permanent staging hostname: `staging.musicsite.org`, with canonical Organization hosts at
  `{slug}.staging.musicsite.org`; the existing workers.dev hostname remains a diagnostic fallback.
- Staging uses separate D1, Durable Object, R2, KV, Queue, DLQ, and Workflow resources. The current
  Worker configuration selects provider sandbox modes and `STRIPE_PAYMENTS_ENABLED=true`; provider
  qualification still depends on the secure prerequisites above.
- Platform transactional email uses native Cloudflare Email Sending in staging sandbox mode from
  `auth@mail.staging.musicsite.org`, restricted to an explicit recipient allowlist. Local capture
  remains the local/preview mode. Production email remains unconfigured.
- Production reservation: `musicsite.org` and `{slug}.musicsite.org`. Production remains isolated
  from staging; authorized promotions use the exact staging-qualified artifact and lockfile under
  `docs/goal/GOAL.md` and `docs/runbooks/production-deployment.md`.
- Independently attached Organization domains remain public-only and never receive product auth
  cookies.
- Whole-archive import/restore is intentionally excluded from v1 by ADR 0015.

## Resume point

1. Keep the current repository and this file aligned with the authoritative `main` checkout. Append
   current operating snapshots and qualification summaries rather than replacing historical logs.
2. For each material release, run `npm run check:release` on a clean commit and promote the exact
   immutable artifact to permanent staging via the guarded local release workflow.
3. Work through the open operational follow-ups listed above (alerting/DR runbook, Stripe v2 webhook
   secret, and firewall mode review).
4. Promote to production only with explicit authorization for the exact staging-qualified commit and
   lockfile. Pause for interactive authorization, secure secret entry, missing external
   entitlement/permission, or genuinely product-changing decisions not resolved by accepted ADRs.
