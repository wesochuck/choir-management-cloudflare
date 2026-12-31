# Bug scan and remediation plan

All 20 findings from the static review of `fe71b11c` have fixes and regression coverage in this
worktree. The six high-severity issues were handled first. The locations, evidence and proposed
fixes below describe the original revision. Each progress note records the implemented behavior.
Counts are by primary location.

## Verification and handoff

| Local check                                                                                   | Final result                                                                                                                         |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Full unit suite                                                                               | 2,987 passed                                                                                                                         |
| Full UI suite                                                                                 | 1,482 passed                                                                                                                         |
| Full Worker integration suite after build                                                     | 812 passed across 116 files                                                                                                          |
| Offline player Playwright suite                                                               | 6 passed across desktop and mobile Chromium                                                                                          |
| Build, typecheck, formatting, route registration, Durable Object boundaries and date fixtures | Passed                                                                                                                               |
| Repository lint                                                                               | Passed with an 8 GiB Node heap. Two existing Fast Refresh warnings remain in `apps/web/src/public/publicWebsiteSections/shared.tsx`. |

The local workspace build regenerated the web assets, service worker and Worker dry-run output. No
release, deployment, live provider operation or production data repair was performed. Browser
coverage was targeted to offline playback. The release qualification suite was outside this local
remediation pass.

- Each regression was reproduced before its fix. The larger roster test exposed a second limit
  during verification. Fifty UUIDs per request fit the existing 2,000-character RPC field limit. The
  expanded test passed in a fresh Worker run.
- A Worker integration test exercises deletion through the Organization route. It verifies conflict
  and retained bytes for the active logo, then simulates interruption after object deletion and
  checks that replay produces one audit entry.
- The browser tests cover the original and updated fee amounts, edits during an outstanding save,
  register and fiscal-year switches, receipt retry, show-day pricing, sale expiry and both initial
  and subsequent stalled receipt requests.
- Six desktop and mobile Chromium checks passed for offline playback and reload. A service-worker
  simulation verifies failed installation and preservation of the last working document during
  navigation. The storage test checks session purge during an unfinished fetch, retained token audio
  and a later session save.
- The fixes use existing Organization identities and storage. No server or IndexedDB schema
  migration is necessary. The session generation marker is an unindexed metadata record in the
  existing store. Returning to the previous build restores its old behavior. No historical payments
  are recalculated and no hosted data was changed.
- The register provides an alert and keyboard-accessible retry action. Existing labels, save
  controls and public receipt recovery remain in place. No new workflow or help article is required.

## Scan Progress

- [x] apps/worker/src/{auth,security,tenancy} — scanned (1 bugs found)
- [x] apps/worker/src/{control,storage} — scanned (2 bugs found)
- [x] apps/worker/src/organization — scanned (1 bugs found)
- [x] apps/worker/src/{routes,router,index,env} — scanned (2 bugs found)
- [x] apps/worker/src/{jobs,workflows,communications,observability} — scanned (2 bugs found)
- [x] apps/worker/src/{payments,calendar,music,publication} — scanned (1 bugs found)
- [x] packages/{contracts,domain} — scanned (2 bugs found)
- [x] apps/web/src/{api,auth,offline,persistence,setup} and app entry points — scanned (2 bugs
      found)
- [x] apps/web/src/account — scanned (3 bugs found)
- [x] apps/web/src/{public,shared} and packages/ui — scanned (2 bugs found)
- [x] apps/worker/test, apps/web/e2e, packages/testkit, scripts, types and project configuration —
      scanned (1 bugs found)
- [x] apps/web styles, public assets, docs, mockups and repository guidance — scanned (1 bugs found)

## Bug Fix Plan

### BUG-001: Reconciliation can resend a spent email-change link

- **Progress:** Fixed. D1 test reproduced a second delivery attempt. Parent state and expiry are now
  checked at selection and claim. Reconciliation tests pass.
- **Severity:** Medium
- **Location:** `apps/worker/src/auth/emailChange.ts:159-234` (`listPendingNotifications`,
  `deliverNotification`)
- **Problem:** If delivery succeeds but the Worker stops before recording success, the recipient can
  confirm while the notification remains in sending. Once stale, it sends another confirmation
  prompt that cannot succeed.
- **Evidence:** Lines 576–581 cancel only queued or failed request notices. Lines 175–179 select
  stale sending rows even for confirmed requests. The claim ignores parent status and line 232
  rebuilds the link. Line 502 requires pending.
- **Fix Plan:** 1. In `apps/worker/src/auth/emailChange.ts`, require a pending, unexpired parent for
  request phases during selection and atomic claim. Keep confirmed phases eligible only for
  confirmed parents. 2. Cancel obsolete request leases on confirmation, preserving sent rows and
  conditional completion writes. 3. Extend
  `apps/worker/test/emailChangeReconciliation.integration.test.ts` with a simulated interrupted
  send.
- **Verification:** Confirm before lease expiry, advance past the stale threshold and reconcile
  twice. Expect no new request email, exactly one completion notice per address and normal retry for
  a still-pending request.

### BUG-002: Interrupted file deletion leaves a permanent pending record

- **Progress:** Fixed. A pending deletion returned 409 on replay. SQLite tests now verify reuse of
  its original request ID and rejection of unfinished uploads. Ambiguous R2 errors keep the claim
  for retry.
- **Severity:** Medium
- **Location:** `apps/worker/src/storage/privateFiles.ts:499-550` (`reclaimPrivateOrganizationFile`)
- **Problem:** A stop after the claim, or a failed finalization RPC after R2 deletion, leaves a
  previously ready file inaccessible. Even a retry with the original request ID cannot finish
  deleting it.
- **Evidence:** `apps/worker/src/organization/organizationStore/files.ts:210-257` changes ready to
  pending but only accepts ready on entry. The caller converts the next 409 to false. Only an
  exception during the R2 call takes the abort branch.
- **Fix Plan:** 1. In `apps/worker/src/organization/organizationStore/files.ts`, distinguish
  interrupted reclamations from uploads using retained ready metadata and operation ownership.
  Support safe replay with the stored key and conditional finalization. 2. In
  `apps/worker/src/storage/privateFiles.ts` and `apps/worker/src/storage/sponsorArtworkCleanup.ts`,
  give cleanup a stable per-file operation ID, retry deletion idempotently and preserve retry state
  on ambiguous outcomes. Never restore ready for a missing object. 3. Add coverage in
  `apps/worker/test/files.integration.test.ts`.
- **Verification:** Interrupt before and after R2 deletion, then retry. Expect one audit event, no
  remaining metadata or object, and no ability to reclaim a pending upload, referenced file or other
  tenant's file.

### BUG-003: Orphaned sponsor claims can block the entire cleanup batch

- **Progress:** Fixed. An expired orphan remained after cleanup. The existing bounded claim
  operation now repairs only proven orphans, and finalization removes expired claims atomically.
  SQLite tests pass.
- **Severity:** Medium
- **Location:** `apps/worker/src/storage/sponsorArtworkCleanup.ts:17-46`
  (`reclaimExpiredSponsorUploadClaims`)
- **Problem:** If file reclamation commits but the subsequent claim deletion fails, the expired
  claim remains. With 50 such oldest claims, every default cleanup run skips all newer files.
- **Evidence:** `apps/worker/src/organization/sponsorArtworkClaims.ts:277-296` selects the oldest
  claims first without checking file existence. The schema at
  `apps/worker/src/organization/schema/migrations.ts:2612-2623` has no file cascade. A missing file
  returns 409, so the cleanup loop never enters its deletion branch.
- **Fix Plan:** 1. In `apps/worker/src/organization/organizationStore/files.ts`, delete the matching
  unassigned expired claim inside successful file finalization. 2. In
  `apps/worker/src/organization/sponsorArtworkClaims.ts`, add bounded repair of existing expired
  unassigned orphans during a write operation, never during a read. Wire it into the existing
  cleanup mutation in `apps/worker/src/organization/OrganizationStore.ts` and
  `apps/worker/src/storage/sponsorArtworkCleanup.ts`. Never equate a generic 409 with absence. 3.
  Extend `apps/worker/test/publicDonationArtworkSecurity.integration.test.ts`.
- **Verification:** Seed 50 expired orphan claims followed by a reclaimable upload. Run bounded
  cleanup repeatedly and verify forward progress while live and donation-linked claims survive.

### BUG-004: File reclamation can delete the active Organization logo

- **Progress:** Fixed. SQLite logo reference test failed before the guard and passed after
  replacement.
- **Severity:** High
- **Location:** `apps/worker/src/organization/organizationStore/files.ts:123-192`
  (`privateFileIsReferenced`)
- **Problem:** A manager deleting a file used only as the Organization logo can permanently remove
  its bytes while branding continues to reference it.
- **Evidence:** `apps/worker/src/organization/brandingStore.ts:137-148` writes
  organization_metadata.logo_file_id. The read check at files.ts:365 includes it, but the
  reclamation guard checks only the website logo. The DELETE handler at
  `apps/worker/src/routes/organizationFiles.ts:269-307` passes the ID straight to reclamation.
- **Fix Plan:** 1. Add a bound Organization metadata logo lookup to the reference guard in
  `apps/worker/src/organization/organizationStore/files.ts`, inside the existing claim transaction.
  Keep access permissions independent. 2. In `apps/worker/test/files.integration.test.ts`, assign a
  logo with no other references, then replace it.
- **Verification:** DELETE must return 409 and preserve the readable logo until replacement.
  Afterwards only the obsolete file can be removed. Run the file integration suite and
  `npm run check:routes`.

### BUG-005: One valid long search result makes every match disappear

- **Progress:** Fixed. Long emoji locations emptied all matches before bounding display text. Worker
  integration tests pass.
- **Severity:** Medium
- **Location:** `apps/worker/src/routes/organizationSearch.ts:92-97` (`fetchInternalSearchResults`)
- **Problem:** Search for a term shared by a normal record and a piece with a 300-character
  composer. The API returns success with zero results.
- **Evidence:** `packages/contracts/src/music.ts:153-155` allows 300 characters per credit and
  `packages/contracts/src/events.ts:476` allows 2,000 for location.
  `apps/worker/src/organization/searchStore.ts:135-183` adds labels and separators. One subtitle
  over the 300 limit in `packages/contracts/src/search.ts:20` rejects the array, which the route
  replaces with [].
- **Fix Plan:** 1. In `packages/contracts/src/search.ts`, share the existing display limit. In
  `apps/worker/src/organization/searchStore.ts`, bound composed text without splitting surrogate
  pairs or changing source records. 2. Apply the same bound after email enrichment in
  `apps/worker/src/routes/organizationSearch.ts` and propagate unexpected parse failure through the
  existing search error path. 3. Extend `apps/worker/test/organizationSearch.integration.test.ts`.
- **Verification:** Query mixed short and maximum-length music and event records. Confirm every
  expected ID survives, results parse, and an invalid internal response produces a typed error.

### BUG-006: Hidden candidates can crowd visible email matches out of roster search

- **Progress:** Fixed. The hidden-first fixture returned no result before paging. Search integration
  tests pass. A 55-link test also reproduced the RPC length limit. The route caps work at 40 pages
  of 50 candidates and reports an error on exhaustion.
- **Severity:** Medium
- **Location:** `apps/worker/src/routes/organizationSearch.ts:30-50` (`findEmailMatchedProfileIds`)
- **Problem:** With limit 1, two memberships matching only by email domain and the hidden profile
  returned first by D1, a visible match is omitted completely.
- **Evidence:** D1 applies LIMIT before `apps/worker/src/organization/searchStore.ts:69-84` applies
  hidden = 0. No further candidates are fetched. Profile display names need not contain the email
  domain.
- **Fix Plan:** 1. In `apps/worker/src/routes/organizationSearch.ts`, page tenant-scoped candidates
  deterministically by membership key. Check eligibility in bounded batches via the existing scoped
  search RPC. Deduplicate by result ID and preserve category ordering and the final requested limit.
  Use a bounded work budget with explicit continuation or error on exhaustion. 2. Add the
  mixed-visibility case in `apps/worker/test/organizationSearch.integration.test.ts`.
- **Verification:** Force the hidden candidate first and search by domain with limit 1. Expect the
  visible member. Repeat with hidden records included, a different Organization and no matching
  email. Run `npm run check:routes`.

### BUG-007: Successful reminders can lose their sent status after a transient RPC failure

- **Progress:** Fixed. Reproduced a null sent timestamp after completion. The SQLite completion
  transaction now writes both and queue tests pass.
- **Severity:** High
- **Location:** `apps/worker/src/jobs/consumer.ts:187-233` (`processDeliveryMessage`)
- **Problem:** After dispatch and ledger completion, failure recording the reminder result enters
  the delivery failure handler. A subsequent retry acknowledges the completed job without repairing
  the missing sent timestamp.
- **Evidence:** `apps/worker/src/jobs/deliveries/shared.ts:224-237` reports failure even when the
  ledger rejects it. `apps/worker/src/organization/schedulingStore.ts:680-686` clears the timestamp.
  `apps/worker/src/organization/organizationStore/provision.ts:129-131` refuses to reclaim completed
  jobs.
- **Fix Plan:** 1. In `apps/worker/src/organization/schedulingStore.ts`, extract a synchronous
  conditional reminder update. In `apps/worker/src/organization/organizationStore/provision.ts`,
  apply it atomically with matching ledger completion using persisted job identity. 2. Remove the
  separate success write in `apps/worker/src/jobs/consumer.ts`. In
  `apps/worker/src/jobs/deliveries/shared.ts`, suppress failure effects when the attempt did not
  transition. 3. Extend `apps/worker/src/jobs/consumer.test.ts` and
  `apps/worker/test/scheduler.integration.test.ts`.
- **Verification:** Simulate a lost completion response after commit, then redeliver. Assert a
  completed ledger, unchanged sent timestamp and one dispatch. A genuine pre-completion failure must
  still retry.

### BUG-008: Late dead letters overwrite completed reminder jobs

- **Progress:** Fixed. Reproduced stale and completed ledger overwrites. SQLite replay and consumer
  tests pass.
- **Severity:** High
- **Location:** `apps/worker/src/jobs/consumer.ts:390-411` (`processDeadLetterRecord`)
- **Problem:** A delayed dead letter processed after a successful delivery changes the ledger back
  to failed and clears the event timestamp, making completed work appear eligible for retry.
- **Evidence:** The reminder-specific call runs first.
  `apps/worker/src/organization/schedulingStore.ts:680-698` unconditionally clears the event and
  upserts failed on conflict. The completed-state guard in
  `apps/worker/src/organization/organizationStore/provision.ts:436-438` runs too late.
- **Fix Plan:** 1. Coordinate with BUG-007. In
  `apps/worker/src/organization/organizationStore/provision.ts` and
  `apps/worker/src/organization/schedulingStore.ts`, gate terminal effects on the same tenant, job,
  key, applicable attempt and noncompleted state in one transaction. Preserve legitimate first
  terminal observations. 2. In `apps/worker/src/jobs/consumer.ts`, use that transition once while
  retaining dead-letter evidence. 3. Add replay coverage in
  `apps/worker/test/scheduler.integration.test.ts` and `apps/worker/src/jobs/consumer.test.ts`.
- **Verification:** Process the same dead letter twice after success and after a newer claim.
  Neither state may regress. Verify a genuinely exhausted job still records terminal failure.

### BUG-009: A one-hour calendar event can export with identical start and end

- **Progress:** Fixed. Reproduced identical local endpoints. The repeated-hour ICS test now
  preserves both UTC instants.
- **Severity:** Medium
- **Location:** `apps/worker/src/calendar/calendarIcs.ts:173-210` (`renderCalendarIcs`)
- **Problem:** During the autumn clock change a real hour can disappear from a member's calendar
  feed. A later start in the repeated hour can also resolve to the wrong instant.
- **Evidence:** The renderer computes elapsed time correctly but formats both instants as local wall
  time with the same TZID. Verified with Node Intl that 2026-11-01 05:30Z and 06:30Z both format as
  01:30 in America/New_York. The output has no distinguishing offset.
- **Fix Plan:** 1. In `apps/worker/src/calendar/calendarIcs.ts`, emit UTC via formatUtc for both
  boundaries of ambiguous intervals, including call blocks. Preserve UID, local call-date
  calculations and ordinary TZID output. 2. Extend
  `apps/worker/test/calendarFeed.integration.test.ts` with deterministic clock-transition fixtures.
- **Verification:** Check the two UTC instants above round-trip 60 minutes apart, an event entirely
  in the second repeated hour keeps its start, and ordinary winter, summer and spring-forward events
  retain duration.

### BUG-010: Fee pass-through undercharges at exact half cents

- **Progress:** Fixed. The independent net calculation reproduced 455 instead of 456. Exact decimal
  ratio tests pass.
- **Severity:** Medium
- **Location:** `packages/domain/src/ticketing.ts:105-151` (`providerProcessingFeeCents`,
  `transactionProcessingFeeCents`)
- **Problem:** With default settings a 456-cent base gets a 44-cent fee. The 500-cent charge incurs
  15 + 30 cents under the project's nearest-cent rule, leaving 455 cents.
- **Evidence:** Executed the domain function in Node and observed 44. Multiplying 500 by (2.9 / 100)
  gives 14.499999999999998. The independent calculation in
  `packages/domain/src/ticketing.test.ts:121-132` uses 0.029 and rounds to 15. Donation checkout
  uses the helper at `apps/worker/src/organization/donation/checkout.ts:125`.
- **Fix Plan:** 1. In `packages/domain/src/ticketing.ts`, compute the rounded variable fee using
  exact decimal-ratio arithmetic for accepted percentages. Preserve the existing fixed fee, zero
  case and smallest sufficient gross charge. Do not silently truncate the precision accepted by
  `packages/contracts/src/donations.ts:110`. 2. In `packages/domain/src/ticketing.test.ts`, use an
  independent integer oracle for tie cases and nearby amounts.
- **Verification:** Expect 45 on 456, yielding 501 gross and 456 net. Check that one cent less
  fails, then run ticket, dues and donation checkout tests. Leave historical transactions unchanged.

### BUG-011: Date-only arithmetic remaps years below 100 into the 1900s

- **Progress:** Fixed. The year 0099 advanced to 2000. UTC full-year arithmetic now passes the
  early-year and leap-year cases.
- **Severity:** Low
- **Location:** `packages/domain/src/complianceRecurrence.ts:25-43,80-84` (`daysInMonth`,
  `addDaysToDateOnly`)
- **Problem:** A four-digit date accepted by the validator can jump 1,900 years when incremented. A
  mistyped early statement year therefore produces an unrelated next reconciliation date.
- **Evidence:** Executed isValidDateOnlyString("0099-12-31") and obtained true. Adding one day
  returned 2000-01-01. Both helpers use Date.UTC with a numeric year.
  `apps/worker/src/organization/bookkeeping/reconciliationStore.ts:190` adds one day to the prior
  statement end.
- **Fix Plan:** 1. In `packages/domain/src/complianceRecurrence.ts`, share a UTC date constructor
  using setUTCFullYear with explicit month and day for both helpers. Preserve month clipping. 2. Add
  boundary cases in `packages/domain/src/complianceRecurrence.test.ts`.
- **Verification:** Verify 0099-12-31 advances to 0100-01-01, the inverse subtraction works, and
  modern leap-year and month-end cases still pass.

### BUG-012: A download can restore session audio after sign-out cleanup

- **Progress:** Fixed. Deferred fetch reproduced a post-purge write. The IndexedDB generation and
  purge transaction pass the focused media suite.
- **Severity:** High
- **Location:** `apps/web/src/offline/mediaStore.ts:369-418,548-566` (`saveOfflineAudio`,
  `purgeOfflineAudioForSource`)
- **Problem:** On a shared device, a session download can complete after sign-out or membership loss
  has scanned IndexedDB. Its private audio and metadata survive the purge.
- **Evidence:** Fetch and blob reading precede the write queue. Purge reads a snapshot outside that
  queue and returns immediately if empty. Neither checks a session generation.
  `apps/web/src/App.tsx:364-373` waits for purge alone. The background loop in
  `apps/web/src/offline/useOfflineCopies.ts:101-127` also continues after unmount.
- **Fix Plan:** 1. In `apps/web/src/offline/mediaStore.ts`, invalidate outstanding session writes
  per host and source before purging. Check the captured generation inside the write transaction and
  serialize cleanup with writes. Cover other tabs with persistent generation state. Preserve token
  copies. 2. In `apps/web/src/offline/useOfflineCopies.ts`, stop obsolete loops on source change or
  unmount. 3. Extend `apps/web/src/offline/mediaStore.test.ts` and
  `apps/web/src/public/player/usePlayerOffline.ui.test.tsx`.
- **Verification:** Pause a session fetch, purge, then resolve it and reopen storage. Assert no
  session blob or metadata remains. Repeat across tabs and during membership loss. Check a token
  copy survives and a new session can save.

### BUG-013: Automatic caching reports evicted tracks as available offline

- **Progress:** Fixed. The eviction test reproduced a stale A after B committed. Versioned storage
  refreshes pass player UI tests.
- **Severity:** Medium
- **Location:** `apps/web/src/offline/useOfflineCopies.ts:101-121` (`ensureOfflineCopies`)
- **Problem:** When adding B evicts A, the player still marks A available and can skip it later in
  the same pass. Concurrent passes can also overwrite each other's successful additions.
- **Evidence:** Each pass snapshots IDs once and only adds to its private set.
  `apps/web/src/offline/mediaStore.ts:405-418` deletes eviction victims in the save transaction.
  `apps/web/src/public/player/usePlayerOffline.ts:29` uses the stale set to decide availability.
- **Fix Plan:** 1. In `apps/web/src/offline/useOfflineCopies.ts`, serialize or coalesce refreshes by
  scope and publish committed storage membership after writes. Keep work bounded to avoid repeatedly
  downloading an over-cap playlist. Respect BUG-012 cancellation. 2. Add hook coverage in
  `apps/web/src/public/player/usePlayerOffline.ui.test.tsx`.
- **Verification:** Force A's eviction while saving B and compare displayed IDs with IndexedDB.
  Resolve two overlapping saves in reverse order and verify both surviving tracks remain available.

### BUG-014: Discarding fee edits leaves the discarded amounts in the inputs

- **Progress:** Fixed. Discard left 4.50 instead of 2.90. The unified draft passes all settings UI
  tests.
- **Severity:** High
- **Location:** `apps/web/src/account/OrganizationSettingsPage.tsx:449-501,594-631`
  (`TransactionFeeSettingsSection`, `OrganizationSettingsPage`)
- **Problem:** Change a fee and use the global Discard button without leaving Payments. The example
  reverts but the field still shows the edit. Focusing and blurring it reinstates the discarded fee.
  Saving while typing a newer edit can likewise leave the displayed amount different from the next
  save payload.
- **Evidence:** `apps/web/src/persistence/SaveBar.tsx:33-35` calls discardAll.
  `apps/web/src/persistence/usePersistedDraft.ts:149-179` resets the typed draft and protects newer
  edits during save. The separate strings reset on load, tab change or unconditional save success,
  bypassing both guarantees.
- **Fix Plan:** 1. In `apps/web/src/account/OrganizationSettingsPage.tsx`, put editable fee strings
  and the pass-through toggle into one coordinated draft. Convert at preview and save boundaries.
  Preserve partial decimal input and normalize on blur. Remove unconditional stale success
  resets. 2. Extend `apps/web/src/account/OrganizationSettingsPage.ui.test.tsx` using the real
  SaveBar.
- **Verification:** Discard both fields, tab through them and verify no dirty state. Delay a save,
  edit again and confirm fields, example and next payload agree.

### BUG-015: Bookkeeping shows prior account or year data under a newly selected filter

- **Progress:** Fixed. Reproduced clickable bank rows on Stripe. Register and report tests pass.
  Transaction detail retains category options only while new totals load.
- **Severity:** Medium
- **Location:** `apps/web/src/account/bookkeeping/RegisterTab.tsx:900-955,1047-1150`
  (`useRegisterQueries`, `RegisterTab`) and
  `apps/web/src/account/bookkeeping/ReportsTab.tsx:413-466` (`Form990Panel`)
- **Problem:** Switch Bank to Stripe or change the Form 990 year on a slow connection. Previous
  transactions remain interactive or previous totals appear beside the newly selected period until
  the request resolves.
- **Evidence:** keepPreviousData retains the old result across query keys. Only isPending gates
  display. The register builds entryById from those rows, and Form990Panel derives its date caption
  from the new selection. The same pattern appears in ExtendedReportPanels.tsx at lines 258, 533
  and 921.
- **Fix Plan:** 1. In `apps/web/src/account/bookkeeping/RegisterTab.tsx`,
  `apps/web/src/account/bookkeeping/ReportsTab.tsx` and
  `apps/web/src/account/bookkeeping/ExtendedReportPanels.tsx`, remove cross-key placeholders or gate
  rows, balances, actions and print views on confirmed matching data. Keep same-key refresh
  usable. 2. Cover delayed queries in `apps/web/src/account/bookkeeping/RegisterTab.ui.test.tsx` and
  `apps/web/src/account/bookkeeping/ReportsTab.ui.test.tsx`.
- **Verification:** Hold the new response pending. Expect accessible loading feedback, no old
  transactions to open and no prior-year totals to print. Verify success, failure and switching
  back.

### BUG-016: Open receipt lookup errors silently remove the deposit queue

- **Progress:** Fixed. An isolated lookup failure had no recovery control. The alert, retry and
  history gate pass register UI tests.
- **Severity:** Medium
- **Location:** `apps/web/src/account/bookkeeping/RegisterTab.tsx:916-955,997-1008`
  (`useRegisterQueries`, `RegisterTab`)
- **Problem:** When the register succeeds but the open receipts request fails, the treasurer sees no
  waiting receipts section. The history filter also loses its list of open IDs.
- **Evidence:** Missing receipts default to [], only registerQuery supplies isError, and
  OpenReceiptsSection returns null at line 227 for an empty list.
- **Fix Plan:** 1. In `apps/web/src/account/bookkeeping/RegisterTab.tsx`, expose receipt lookup
  errors and refetch, show an accessible retry action and wait for confirmed receipt IDs before
  splitting history. Keep unrelated accounts available. 2. Add failure and recovery coverage in
  `apps/web/src/account/bookkeeping/RegisterTab.ui.test.tsx`.
- **Verification:** Reject just the receipt lookup, retry successfully with one receipt, then test a
  genuine empty success. Ensure each receipt appears once in the correct section.

### BUG-017: Open ticket pages keep expired offers and yesterday's prices

- **Progress:** Fixed. Fake timers reproduced an expired purchase link. Sale opening, local midnight
  and closing boundaries now refresh the page, as does foreground return. Shell tests pass.
- **Severity:** Medium
- **Location:** `apps/web/src/public/PublicTickets.tsx:93-110` (`PublicTickets`)
- **Problem:** Leave a loaded page open through local show-day midnight, a performance start or a
  bundle cutoff. Without another sale opening, the displayed quote or purchase form stays stale
  until reload.
- **Evidence:** The only timer considers future ticketSalesOpenAt values.
  `apps/web/src/public/PublicTickets/TicketsContent.tsx:84-134` compares expiry against that frozen
  clock. `apps/web/src/public/PublicTickets/forms/TicketPurchaseForm.tsx:53` passes it to pricing.
  `packages/domain/src/ticketing.ts:98-103` selects the price by local date.
- **Fix Plan:** 1. In `apps/web/src/public/PublicTickets.tsx`, schedule the nearest opening,
  relevant Organization midnight, performance start or bundle expiry. Recheck on foreground return,
  retain the timer cap and clean up listeners. Use existing timezone helpers. Keep server checkout
  authoritative. 2. Extend `apps/web/src/public/PublicTickets.shell.ui.test.tsx` and
  `apps/web/src/public/PublicTickets.purchase.ui.test.tsx`.
- **Verification:** Advance fake time across each boundary without remounting, including a non-UTC
  show day. Verify price, listing and direct links update and receipt pages remain accessible.

### BUG-018: A stalled ticket receipt request bypasses the polling deadline

- **Progress:** Fixed. A stalled request exceeded 45 seconds without recovery. The independent
  deadline aborts it. Receipt tests pass.
- **Severity:** Medium
- **Location:** `apps/web/src/public/PublicTickets/receipt/TicketReceipt.tsx:160-220`
  (`TicketReceiptContent`)
- **Problem:** A never-settling initial fetch leaves the buyer loading indefinitely. A stalled later
  poll also prevents the pending receipt from showing its timeout recovery.
- **Evidence:** Both elapsed-time checks execute after promise settlement. The controller only
  aborts on cleanup. `apps/web/src/api/ticketing.ts:109-118` uses the supplied signal without a
  deadline, despite POLL_TIMEOUT_MS being 45 seconds.
- **Fix Plan:** 1. In `apps/web/src/public/PublicTickets/receipt/TicketReceipt.tsx`, start a
  separate overall deadline, cancel pending work on timeout and preserve the distinction between no
  receipt and a pending one. Clear timers on terminal state, retry and unmount. Ignore late
  results. 2. Add tests in `apps/web/src/public/PublicTickets.receipt.ui.test.tsx`.
- **Verification:** Hold the first request and then a subsequent poll unresolved in separate tests.
  Advance 45 seconds, check abort and recovery UI, then retry to paid. Ensure no timeout fires after
  success.

### BUG-019: CI silently skips the ticketing date-fixture scan

- **Progress:** Fixed. A missing spec group previously passed silently. The gate and synthetic
  fixture tests pass against split specs and shared fixtures.
- **Severity:** Low
- **Location:** `scripts/check-date-fixtures.mjs:13-19` (`findExpiringDateFixtures`)
- **Problem:** The default ticketing pattern names a deleted spec. No ticketing tests are scanned,
  yet the gate reports success.
- **Evidence:** Ran `node scripts/check-date-fixtures.mjs` successfully with no ticketing.spec.ts on
  disk. Explicitly scanning ticketing.*.spec.ts and support/ticketingFixtures.ts found two
  fixed-clock dates at ticketing.orders.spec.ts:623,630. Those are intentional, demonstrating the
  coverage difference. `scripts/check-ci.mjs:48` runs the default scan.
- **Fix Plan:** 1. In `scripts/check-date-fixtures.mjs`, target the split ticketing specs and shared
  fixtures and fail clearly when an expected group is missing. Preserve the RSVP target. 2. Mark the
  two dates tied to page.clock.setFixedTime in `apps/web/e2e/ticketing.orders.spec.ts` with the
  supported historic-fixture comment. 3. Add positive, exempt and missing-group cases in
  `scripts/check-date-fixtures.test.mjs`.
- **Verification:** Run `npm run check:date-fixtures` and the focused script test. A synthetic
  expiring date in a split spec must fail, while the fixed-clock case must pass.

### BUG-020: An incomplete service-worker update discards the working offline player

- **Progress:** Fixed. The VM reproduced installation with a missing chunk. Required document and
  asset failures now reject install. Root icons remain optional.
- **Severity:** High
- **Location:** `apps/web/public/sw.js:13-26,76-105` (`precacheAsset`, install and activate
  handlers)
- **Problem:** A transient failure fetching a required entry or player chunk still allows
  activation. The previous working cache is deleted and a later offline reload can no longer launch
  the player.
- **Evidence:** Non-OK responses and HTML fallbacks return normally and exceptions are swallowed.
  Promise.all therefore resolves and skipWaiting runs. Executed both handlers in a Node VM with a
  simulated 503 for the entry chunk. Installation resolved with no assets saved and activation
  removed the previous cache. `apps/web/vite.config.ts:39-85` identifies the required dependency
  closure.
- **Fix Plan:** 1. In `apps/web/vite.config.ts`, distinguish required shell and player dependencies
  from optional icons. 2. In `apps/web/public/sw.js`, reject installation on a missing or invalid
  required asset or failed cache write. Preserve the active cache on failure, keep optional icons
  best effort and restrict cleanup to superseded choir-shell caches. 3. Extend
  `apps/web/e2e/player-offline.spec.ts` with a two-build update scenario.
- **Verification:** Build using `npm run build`. With a working offline player installed, fail one
  required update chunk and verify the previous version still reloads offline. Retry successfully
  and verify the new player launches offline, an optional icon failure is tolerated and unrelated
  caches survive.
