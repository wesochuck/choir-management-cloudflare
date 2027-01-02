# Bug Scan and Remediation Plan

Baseline commit: `0b9e3128` (`main`)

## Scan Progress

- [x] apps/worker/src/{auth,security,tenancy} — scanned (2 bugs found)
- [x] apps/worker/src/{control,storage} — scanned (2 bugs found)
- [x] apps/worker/src/organization/{OrganizationStore,organizationStore,rpc,schema} — scanned (0
      bugs found)
- [x] apps/worker/src/organization/{ticketingStore,donation,bookkeeping} — scanned (22 bugs found)
- [x] apps/worker/src/organization/{communicationStore,inboundEmailStore,contactStore,contactImportStore,auditionStore,calendarManagementStore,seasonStore,statusAutomation}
      — scanned (21 bugs found)
- [x] apps/worker/src/organization/{music,musicFolderReport} and remaining organization stores —
      scanned (17 bugs found)
- [x] apps/worker/src/payments — scanned (7 bugs found)
- [x] apps/worker/src/{jobs,workflows,communications,observability} — scanned (9 bugs found)
- [x] apps/worker/src/routes/{auth,platform,helpers,groups} and router/index/env — scanned (9 bugs
      found)
- [x] apps/worker/src/routes (tenant, public, commerce, files, communications, music, events) —
      scanned (14 bugs found)
- [x] apps/worker/src/{calendar,music,publication} — scanned (5 bugs found)
- [x] packages/{contracts,domain} — scanned (15 bugs found)
- [x] apps/web/src/{api,auth,offline,persistence,setup} and app entry points — scanned (12 bugs
      found)
- [x] apps/web/src/account/{bookkeeping,Ticketing,DonationsManager,PlatformOperations} — scanned (20
      bugs found)
- [x] apps/web/src/account (MusicCatalog, EventsPage, RosterPage, CommunicationCenter, ContactsPage,
      settings & remaining pages) — scanned (25 bugs found)
- [x] apps/web/src/{public,shared} and packages/ui — scanned (13 bugs found)
- [x] scripts, apps/web/public/sw.js, styles, docs, and project configuration — scanned (8 bugs
      found)

## Bug Fix Plan

### BUG-001: `linkOrganizationProfile` omits standalone `treasurer` role from non-profile exclusion

- **Severity:** Medium
- **Location:** `apps/worker/src/tenancy/linkOrganizationProfile.ts:38-45,110-115`
  (`linkOrganizationProfile`)
- **Problem:** Migration `0031_member_treasurer.sql` added `'treasurer'` as a standalone non-profile
  role with the D1 constraint
  `CHECK (role NOT IN ('website_editor', 'box_office', 'treasurer') OR profileId IS NULL)`.
  `linkOrganizationProfile` still excludes only `'website_editor'` and `'box_office'`. Attempting to
  link a profile to a standalone `treasurer` membership passes the pre-check, violates the SQLite
  `CHECK` constraint on `UPDATE`, returns `409 conflict` instead of `404 not_found` for manual
  links, and throws an unhandled `500` error (`"Automatic Organization Profile linking failed."`)
  when `source !== "manual"`.
- **Evidence:**
  - `apps/worker/src/control/migrations/0031_member_treasurer.sql:15`:
    `CHECK (role NOT IN ('website_editor', 'box_office', 'treasurer') OR profileId IS NULL)`
  - `apps/worker/src/tenancy/linkOrganizationProfile.ts:40`:
    `WHERE id = ? AND organizationId = ? AND role NOT IN ('website_editor', 'box_office')`
  - `apps/worker/src/tenancy/linkOrganizationProfile.ts:112`:
    `WHERE id = ? AND organizationId = ? AND role NOT IN ('website_editor', 'box_office') ...`
  - `apps/worker/src/tenancy/linkOrganizationProfile.ts:154-157`:
    `catch { if (source !== "manual") throw new Error("Automatic Organization Profile linking failed."); return failure("conflict", ...); }`
- **Fix Plan:**
  1. In `apps/worker/src/tenancy/linkOrganizationProfile.ts`, add `'treasurer'` to both
     `role NOT IN ('website_editor', 'box_office', 'treasurer')` clauses (lines 40 and 112).
  2. In `apps/worker/src/tenancy/linkOrganizationProfile.test.ts`, add regression tests verifying
     that calling `linkOrganizationProfile` (with both `source: "manual"` and
     `source: "organization_invitation"`) on a standalone `treasurer` membership returns
     `failure("not_found", ...)` without hitting the D1 `CHECK` constraint or throwing.
- **Verification:** Run `npx vitest run apps/worker/src/tenancy/linkOrganizationProfile.test.ts` and
  confirm standalone `website_editor`, `box_office`, and `treasurer` memberships all return
  `not_found` while additive `member`+`treasurer` memberships still link normally.

### BUG-002: `disablePublicDomain` leaks Cloudflare custom hostnames on transient provider failure

- **Severity:** Medium
- **Location:** `apps/worker/src/tenancy/registerPublicDomain.ts:346-384` (`disablePublicDomain`)
- **Problem:** `disablePublicDomain` commits `status = 'disabled'` and
  `provider_status = 'disabled'` to D1 before calling
  `deleteCustomHostname(env, domain.providerHostnameId)`. If `deleteCustomHostname` fails with a
  transient Cloudflare API error (5xx, 429, or network failure), the D1 row is already marked
  `disabled`. Any retry of `disablePublicDomain` hits the early return at lines 349–352
  (`if (domain.status === "disabled")`), skips `deleteCustomHostname`, and reports success while the
  custom hostname remains provisioned in Cloudflare.
- **Evidence:**
  - `apps/worker/src/tenancy/registerPublicDomain.ts:349-352`: early return when
    `domain.status === "disabled"` only invalidates KV caches and never deletes the provider
    hostname.
  - `apps/worker/src/tenancy/registerPublicDomain.ts:357-382`: D1 batch sets `status = 'disabled'`
    before `await deleteCustomHostname(env, domain.providerHostnameId)` at line 382 (contrast with
    `removePublicDomain` at line 399, which deletes from Cloudflare first).
- **Fix Plan:**
  1. In `apps/worker/src/tenancy/registerPublicDomain.ts`, in `disablePublicDomain`, either:
     - call `await deleteCustomHostname(env, domain.providerHostnameId)` before updating D1
       (matching `removePublicDomain`, since `deleteCustomHostname` already passes
       `allowNotFound = true` and is idempotent) and clear `provider_hostname_id = NULL` in the D1
       update, OR
     - if D1 is updated first to immediately stop routing, also call
       `deleteCustomHostname(env, domain.providerHostnameId)` when
       `domain.status === "disabled" && domain.providerHostnameId` and clear
       `provider_hostname_id = NULL` once deletion succeeds.
  2. Preserve KV cache invalidation and audit event emission, ensuring retries do not emit duplicate
     `organization.public_domain.disabled` audit rows.
  3. Add a regression test in `apps/worker/src/tenancy/` (or the existing custom-domain integration
     test) that simulates a transient Cloudflare `DELETE` failure during `disablePublicDomain`
     followed by a retry, asserting that the provider hostname is deleted and `provider_hostname_id`
     is cleared.
- **Verification:** Run focused custom-domain unit/integration tests verifying that a transient
  failure on `deleteCustomHostname` during disable is cleaned up on retry and that repeating disable
  after cleanup is a no-op.

### BUG-003: `redeemRosterInvite` allows standalone `treasurer` memberships into enrollment, leaking seats and creating orphaned profiles

- **Severity:** High
- **Location:** `apps/worker/src/control/rosterInviteEnrollmentService.ts:424-449`
  (`redeemRosterInvite`)
- **Problem:** `redeemRosterInvite` explicitly rejects existing standalone `website_editor` and
  `box_office` memberships with `409 conflict` because standalone scoped roles cannot be linked to a
  roster Profile
  (`CHECK (role NOT IN ('website_editor', 'box_office', 'treasurer') OR profileId IS NULL)` in
  `0031_member_treasurer.sql`). It omits `treasurer`. When a user with a standalone `treasurer`
  membership redeems a roster invite link, enrollment proceeds through capacity reservation, DO
  profile preparation, D1 admission commit (permanently incrementing `committed_uses`), and DO
  profile creation, then fails permanently inside `linkOrganizationProfile`. This leaves the
  enrollment stuck in `needs_repair`, leaks a link use against `max_uses`, creates an orphaned
  profile in the Organization Durable Object, and returns `202 admission_finalization_pending`.
- **Evidence:**
  - `apps/worker/src/control/rosterInviteEnrollmentService.ts:434-449`: checks
    `existingMembership?.role === "website_editor"` and `existingMembership?.role === "box_office"`,
    but not `"treasurer"`.
  - `apps/worker/src/control/rosterInviteEnrollmentService.ts:764-778`: commits admission
    (`committed_uses = committed_uses + 1`) before Step F calls `store.commitRosterInviteEnrollment`
    (line 840) and `linkOrganizationProfile` (line 872).
- **Fix Plan:**
  1. In `apps/worker/src/control/rosterInviteEnrollmentService.ts`, add a guard right after the
     `box_office` check (lines 442–449) rejecting `existingMembership?.role === "treasurer"` with
     `{ code: "conflict", message: "Treasurer-only access cannot be linked to a roster Profile.", ok: false, status: 409 }`.
  2. Coordinate with BUG-001 so `linkOrganizationProfile` also rejects standalone `treasurer`
     consistently.
  3. Add a regression test in the roster-invite enrollment test suite verifying that a standalone
     `treasurer` member redeeming a roster invite receives `409 conflict`, does not increment
     `committed_uses` or `active_reservations`, and does not create a DO profile.
- **Verification:** Run focused roster-invite enrollment tests covering standalone `website_editor`,
  `box_office`, and `treasurer` memberships (plus additive `member` with `treasurer = 1`, which must
  still succeed).

### BUG-004: Retrying a failed profile reconciliation with the same idempotency key skips the `relinked` state transition and drops the audit event

- **Severity:** Medium
- **Location:** `apps/worker/src/control/profileReconciliationService.ts:185-231,375-434`
  (`prepareAndRelink`, `executeProfileReconciliation`)
- **Problem:** When a profile reconciliation attempt fails during preparation or CAS update, its D1
  row in `organization_profile_reconciliations` is marked `state = 'failed'`. If the caller retries
  with the same `idempotencyKey` and parameters, `executeProfileReconciliation` reuses the
  `'failed'` row and calls `prepareAndRelink`. Inside `prepareAndRelink`, `updateMemberStmt`
  succeeds (`changes() = 1`), but `updateRecStmt` requires `state IN ('reserved', 'prepared')` and
  therefore updates 0 rows. Because `state` remains `'failed'`, the subsequent `auditStmt`
  (`WHERE EXISTS (... state = 'relinked')`) inserts 0 rows, yet `prepareAndRelink` only checks
  `batchResults[0]?.meta.changes` and reports success. `commitAndFinalizeReconciliation` then marks
  the row `'completed'` with no `organization.membership.profile_reconciled` audit trail.
- **Evidence:**
  - `apps/worker/src/control/profileReconciliationService.ts:154-160,235-242`: sets
    `state = 'failed'`.
  - `apps/worker/src/control/profileReconciliationService.ts:185-190`:
    `WHERE id = ? AND state IN ('reserved', 'prepared') AND changes() = 1`.
  - `apps/worker/src/control/profileReconciliationService.ts:207-232`: `auditStmt` gated on
    `state = 'relinked'`, while line 234 only inspects `batchResults[0]?.meta.changes === 0`.
- **Fix Plan:**
  1. In `apps/worker/src/control/profileReconciliationService.ts`, decide and enforce the retry
     semantics for `existing.state === "failed"`: either reject reuse of a failed idempotency key in
     `checkExistingOrValidateMembership` (returning `failure("conflict", ...)` so callers must start
     a fresh reconciliation with a new key), or allow `'failed'` in `updateRecStmt`
     (`state IN ('reserved', 'prepared', 'failed')`) and assert
     `batchResults[1]?.meta.changes === 1` so `auditStmt` always runs when the member is relinked.
  2. Add a regression test in the profile reconciliation test suite that fails preparation once and
     then retries with the same idempotency key, asserting either explicit rejection or full state +
     audit trail consistency.
- **Verification:** Run focused profile-reconciliation unit and integration tests covering initial
  failure followed by same-key retry.

### BUG-005: Ticket checkouts with add-on donations double-count the donation and donation fee in bookkeeping

- **Severity:** Critical
- **Location:** `apps/worker/src/organization/ticketingStore/checkout.ts:601-611`
  (`createFakeCheckout`),
  `apps/worker/src/organization/ticketingStore/payments.ts:141-150,289-298,500-509`
  (`refundFakePurchase`, `completeStripeTicketPurchase`, `refundStripeTicketPurchases`),
  `apps/worker/src/organization/bookkeeping/backfillStore.ts:144-175` (`processBackfillTickets`)
- **Problem:** When a buyer completes a ticket checkout with an add-on donation,
  `insertLinkedTicketDonation` / `completeLinkedTicketDonation` (and `processBackfillDonations`)
  records the donation (`+donationAmountCents`, `+donationFeeCents`) under
  `source_type = 'donation'`. Immediately afterward, the ticketing store and ticket backfill call
  `recordDerivedTicketPaidInStore` with the full `amountPaidCents` and full `feeCents` (which
  already include `donationAmountCents` and `donationFeeCents`), double-counting the donation and
  donation fee in `ledger_entries` (`stripe_balance`). Refunds suffer the exact same double-counting
  in reverse.
- **Evidence:**
  - `apps/worker/src/organization/ticketingStore/checkout.ts:555-610`: calls
    `insertLinkedTicketDonation` and then `recordDerivedTicketPaidInStore` with
    `amountPaidCents: quote.totalCents` and `feeCents: quote.feeCents`.
  - `apps/worker/src/organization/ticketingStore/payments.ts:281-298`: calls
    `completeLinkedTicketDonation` and then `recordDerivedTicketPaidInStore` with
    `amountPaidCents: row.amountPaidCents` and `feeCents: row.feeCents`.
  - `apps/worker/src/organization/bookkeeping/backfillStore.ts:144-175`: `processBackfillTickets`
    selects `amount_paid_cents, fee_cents` without subtracting `donation_amount_cents` /
    `donation_fee_cents`, and `processBackfillDonations` separately records the linked donation.
- **Fix Plan:**
  1. In `checkout.ts`, `payments.ts` (`refundFakePurchase`, `completeStripeTicketPurchase`,
     `refundStripeTicketPurchases`), and `backfillStore.ts` (`processBackfillTickets`, also
     selecting `donation_amount_cents, donation_fee_cents`), subtract
     `donationAmountCents + donationFeeCents` from `amountPaidCents` and subtract `donationFeeCents`
     from `feeCents` before calling `recordDerivedTicketPaidInStore` /
     `recordDerivedTicketRefundInStore`.
  2. Skip recording a ticket ledger entry when the net ticket `amountPaidCents` is `0` (e.g., free
     ticket with an add-on donation).
  3. Add regression tests covering fake checkout, Stripe completion, Stripe refund, and bookkeeping
     backfill of a ticket purchase with an add-on donation, verifying that the sum of
     `ledger_entries` equals `amount_paid_cents` exactly.
- **Verification:** Run bookkeeping and ticketing integration tests verifying `SUM(amount_cents)` in
  `ledger_entries` equals the buyer's exact charge for ticket+donation orders (and `0` after
  refund).

### BUG-006: Bookkeeping backfill stalls on subsequent runs due to outbox key collision and restarts on post-completion redelivery

- **Severity:** High
- **Location:** `apps/worker/src/organization/bookkeeping/backfillStore.ts:433-525`
  (`runBookkeepingBackfillBatchInStore`)
- **Problem:** Two interacting defects in `runBookkeepingBackfillBatchInStore`:
  1. Continuation outbox rows use static keys
     `bookkeeping_backfill:${organizationId}:${sourceIndex}:start` and `...:${cursorId}`. Because
     `scheduled_job_outbox.idempotency_key` is `UNIQUE` and completed rows are retained, a second
     backfill run (e.g., after moving `booksStartDate` earlier) executes `INSERT OR IGNORE` for
     `:1:start`, silently drops it, and leaves `bookkeeping_backfill_state` stuck in `running`
     forever without backfilling donations, dues, fees, or disputes.
  2. `runBookkeepingBackfillBatchInStore` only checks `if (!state)` and ignores `state.status`. If a
     `bookkeeping_backfill` queue message is redelivered after `status = 'completed'`,
     `parseCursor(null)` resets to `sourceIndex = 0` (`tickets`), overwrites `status` back to
     `'running'`, and stalls on the outbox collision.
- **Evidence:**
  - `apps/worker/src/organization/bookkeeping/backfillStore.ts:439-443`:
    `if (!state) return ...; const cursor = parseCursor(state.source_cursor_json);`
  - `apps/worker/src/organization/bookkeeping/backfillStore.ts:488,521`: static `idempotency_key`
    without a per-run identifier.
- **Fix Plan:**
  1. In `apps/worker/src/organization/bookkeeping/backfillStore.ts`, guard
     `runBookkeepingBackfillBatchInStore` to return
     `{ done: true, processedCount: 0, source: null }` immediately if
     `state.status !== "queued" && state.status !== "running"`.
  2. Store a per-run `runId` (UUID) in `source_cursor_json` initialized in
     `queueBookkeepingBackfillInStore`, and include `runId` in every continuation `idempotency_key`
     (`bookkeeping_backfill:${organizationId}:${runId}:${sourceIndex}:${cursorId || "start"}`).
  3. Add unit/integration tests for running backfill twice (after moving `booksStartDate` earlier)
     and for redelivering a backfill batch after completion.
- **Verification:** Run bookkeeping backfill tests confirming a second backfill completes all 5
  sources and a post-completion redelivery is a no-op.

### BUG-007: Discarding a bank CSV import leaves `bank_import_lines` behind, permanently blocking re-import

- **Severity:** High
- **Location:** `apps/worker/src/organization/bookkeeping/importStore.ts:482-502,1286-1323`
  (`createBankImportDraftInStore`, `discardBankImportInStore`)
- **Problem:** `discardBankImportInStore` marks `bank_imports.status = 'discarded'` without removing
  its rows from `bank_import_lines`. Because `bank_import_lines(fingerprint)` has a global `UNIQUE`
  index and `createBankImportDraftInStore` queries all fingerprints in `bank_import_lines`
  regardless of parent import status, re-uploading the same CSV treats every row as a duplicate
  (`rowCount = 0`, immediately `'completed'`).
- **Evidence:**
  - `apps/worker/src/organization/bookkeeping/importStore.ts:1303-1307`: updates
    `bank_imports SET status = 'discarded'` without deleting from `bank_import_lines`.
  - `apps/worker/src/organization/bookkeeping/importStore.ts:489-493`:
    `SELECT fingerprint FROM bank_import_lines WHERE fingerprint IN (...)`.
- **Fix Plan:**
  1. In `discardBankImportInStore`, inside the transaction, delete unposted lines for the discarded
     import
     (`DELETE FROM bank_import_lines WHERE import_id = ? AND review_status IN ('pending', 'skipped')`)
     so their fingerprints are released while keeping fingerprints of any lines already
     matched/created into `ledger_entries`.
  2. Add a regression test that uploads a CSV, discards the draft, and re-uploads the same CSV,
     confirming all rows are imported into the new draft.
- **Verification:** Run bookkeeping import store tests covering upload -> discard -> re-upload.

### BUG-008: `updateLedgerEntryInStore` allows mutating transfer/deposit legs, deposited receipts, and voided entries

- **Severity:** High
- **Location:** `apps/worker/src/organization/bookkeeping/ledgerStore.ts:496-548,624-718`
  (`assertMutableFieldsAllowed`, `updateLedgerEntryInStore`)
- **Problem:** `updateLedgerEntryInStore` only guards against `reconciliation_id !== null` and
  `DERIVED_SOURCE_TYPES`:
  1. Mutating `amountCents` or `entryDate` on one leg of a paired `transfer`/`deposit`
     (`transfer_group_id !== null`) breaks double-entry balance between accounts, and line 656
     allows assigning an `expense` `categoryId` or `splits` to a transfer/deposit leg.
  2. Mutating `amountCents` on an `undeposited_funds` receipt already included in a deposit
     (`deposit_id !== null`) makes the deposit total disagree with its constituent receipts.
  3. Voided entries (`status === 'voided'`) are not blocked from mutation.
- **Evidence:**
  - `apps/worker/src/organization/bookkeeping/ledgerStore.ts:496-548`: no checks for
    `existing.status === "voided"`, `existing.transfer_group_id !== null`, `existing.entry_kind` in
    `("transfer", "deposit")`, or `existing.deposit_id !== null`.
  - `apps/worker/src/organization/bookkeeping/ledgerStore.ts:656-657`:
    `const categoryKind = existing.entry_kind === "income" ? "income" : "expense";`.
- **Fix Plan:**
  1. In `apps/worker/src/organization/bookkeeping/ledgerStore.ts`:
     - Reject any update on `existing.status === "voided"` with `409`.
     - For
       `existing.entry_kind === "transfer" || existing.entry_kind === "deposit" || existing.transfer_group_id !== null`,
       reject changes to `amountCents`, `entryDate`, `categoryId`, and `splits` with `409` (allowing
       only descriptive edits such as `payee`/`memo`/`referenceNumber`).
     - For `existing.deposit_id !== null`, reject `amountCents` changes with `409`.
  2. Add unit tests covering all three blocked mutation cases.
- **Verification:** Run bookkeeping ledger store tests asserting `409` on voided entries,
  transfer/deposit amount/date/category edits, and deposited receipt amount edits.

### BUG-009: `voidLedgerEntryInStore` allows voiding an `undeposited_funds` receipt already included in a deposit

- **Severity:** High
- **Location:** `apps/worker/src/organization/bookkeeping/ledgerStore.ts:720-872`
  (`voidLedgerEntryInStore`)
- **Problem:** When a manual receipt (`account = 'undeposited_funds'`) has been deposited
  (`deposit_id !== null`), `voidLedgerEntryInStore` checks `transfer_group_id` and
  `reconciliation_id` (both `NULL` on the receipt) and proceeds to mark the receipt `'voided'` while
  leaving both legs of the deposit `'active'`. This drives `undeposited_funds` negative while `bank`
  retains the deposited cash from a voided receipt.
- **Evidence:** `apps/worker/src/organization/bookkeeping/ledgerStore.ts:844-852` updates
  `status = 'voided'` without checking `existing.deposit_id !== null`.
- **Fix Plan:**
  1. In `voidLedgerEntryInStore`, before voiding a single entry, check
     `if (existing.deposit_id !== null)` and throw
     `BookkeepingStoreError("receipt_already_deposited", "Undo the deposit containing this receipt before voiding it.", 409)`.
  2. Add a regression test attempting to void a deposited receipt and verifying `409` before
     `undoDepositInStore` and success afterward.
- **Verification:** Run bookkeeping ledger store tests covering voiding a deposited receipt.

### BUG-010: Reconciliation undo corrupts an `in_progress` reconciliation, and settings edits leave first in-progress reconciliation with a stale opening balance

- **Severity:** High
- **Location:** `apps/worker/src/organization/bookkeeping/reconciliationStore.ts:195-248,562-799`
  (`buildActiveReconciliation`, `completeReconciliationInStore`, `undoLatestReconciliationInStore`)
- **Problem:** Two state-consistency bugs in bank reconciliation:
  1. `undoLatestReconciliationInStore` never checks for an existing `in_progress` reconciliation.
     Undoing Rec #1 while Rec #2 is `in_progress` unlocks Rec #1's entries (making them appear as
     candidates in Rec #2) while Rec #2 keeps Rec #1's ending balance as `opening_balance_cents`,
     double-counting Rec #1's entries.
  2. When no completed reconciliation exists, `startReconciliationInStore` copies
     `settings.bank_opening_balance_cents` into the `in_progress` row. Because `settingsStore.ts`
     allows updating `bankOpeningBalanceCents` until a reconciliation is `'completed'`, editing the
     opening balance while Rec #1 is `in_progress` leaves `buildActiveReconciliation` and
     `completeReconciliationInStore` using the stale `row.opening_balance_cents`.
- **Evidence:**
  - `apps/worker/src/organization/bookkeeping/reconciliationStore.ts:721-754`: no
    `loadInProgress(storage)` guard in `undoLatestReconciliationInStore`.
  - `apps/worker/src/organization/bookkeeping/reconciliationStore.ts:227,593`: uses
    `row.opening_balance_cents` / `current.opening_balance_cents` directly instead of resolving
    against current settings when no prior completed reconciliation exists.
- **Fix Plan:**
  1. In `undoLatestReconciliationInStore`, check `if (loadInProgress(storage))` and throw `409`
     (`reconciliation_in_progress`).
  2. In `buildActiveReconciliation` and `completeReconciliationInStore`, when `lastCompleted` is
     `null`, derive `effectiveOpeningBalanceCents` from `settings.bank_opening_balance_cents` (and
     persist it into `reconciliations.opening_balance_cents` on completion), or block
     `bankOpeningBalanceCents`/`booksStartDate` changes in `settingsStore.ts` while an `in_progress`
     reconciliation exists.
  3. Add regression tests for both scenarios in the bookkeeping reconciliation test suite.
- **Verification:** Run bookkeeping reconciliation tests covering undo-while-in-progress (`409`) and
  opening-balance update before first reconciliation completion.

### BUG-011: Deleting a ticket bundle with an associated discount code crashes all discount code queries and mutations

- **Severity:** High
- **Location:** `apps/worker/src/organization/ticketingStore/bundles.ts:92-131`
  (`deleteTicketBundle`), `apps/worker/src/organization/ticketingStore/readModel.ts:253-299`
  (`discountCodeRows`, `discountCodeResult`)
- **Problem:** `deleteTicketBundle` only checks `ticket_purchases` before deleting a bundle,
  ignoring `discount_codes.bundle_id`. Once the bundle is deleted, `discountCodeRows` LEFT JOINs
  `ticket_bundles` and yields `itemTitle: ""`, which fails `discountCodeSchema`
  (`itemTitle: z.string().min(1).max(500)`). Every subsequent `listDiscountCodesFromStore`,
  `upsertDiscountCode`, `deactivateDiscountCode`, or `reactivateDiscountCode` call for that
  Organization throws an uncaught `ZodError` (500).
- **Evidence:**
  - `apps/worker/src/organization/ticketingStore/bundles.ts:96-119`: checks only `ticket_purchases`,
    then `DELETE FROM ticket_bundles WHERE id = ?`.
  - `apps/worker/src/organization/ticketingStore/readModel.ts:261,294`:
    `COALESCE(e.title, b.title, '') AS itemTitle` parsed with `discountCodeSchema.parse(...)`.
- **Fix Plan:**
  1. In `apps/worker/src/organization/ticketingStore/bundles.ts`, in `deleteTicketBundle`, check
     `SELECT COUNT(*) FROM discount_codes WHERE bundle_id = ?` and return `409` (or delete unused
     discount codes referencing the bundle inside the same transaction).
  2. In `apps/worker/src/organization/ticketingStore/readModel.ts`, replace `''` with a non-empty
     fallback (e.g., `'Deleted item'`) in `COALESCE(e.title, b.title, 'Deleted item')` so legacy
     orphaned rows cannot crash schema validation.
  3. Add a regression test in the ticketing integration suite covering bundle deletion with an
     attached discount code.
- **Verification:** Run ticketing bundle and discount-code integration tests confirming listing
  discount codes never throws `ZodError`.

### BUG-012: Manual ticket-number scanning rejects valid paid tickets if the buyer never opened their online QR page

- **Severity:** High
- **Location:** `apps/worker/src/organization/ticketingStore/scanning.ts:72-88`
  (`validateTicketNumber`)
- **Problem:** `ticket_purchases.scan_credential_nonce` is `NULL` at checkout and is only populated
  lazily when a buyer loads their online order page (`issueTicketScanCredential`). If a buyer
  arrives at the door without having opened that page and staff enters their 12-character ticket
  number manually, `validateTicketNumber` rejects it with `not_found` because `!row?.nonce`.
- **Evidence:** `apps/worker/src/organization/ticketingStore/scanning.ts:79-85`:
  `if (matches.length !== 1 || !row?.nonce) return { valid: false, reason: "not_found" } as const;`.
- **Fix Plan:**
  1. In `apps/worker/src/organization/ticketingStore/scanning.ts`, in `validateTicketNumber`, do not
     require a pre-existing `scan_credential_nonce` for manual scans: select
     `id, status, scan_credential_nonce AS nonce`, reject only if `matches.length !== 1`, and either
     validate directly against `recordScan` for `method: "manual"` or lazily initialize a nonce for
     `status === "paid"` rows before delegating.
  2. Add a regression test in the ticketing scanning integration suite that manually scans a newly
     paid ticket before its QR page has ever been fetched.
- **Verification:** Run ticketing scanning tests verifying manual ticket-number check-in succeeds on
  a paid ticket with `scan_credential_nonce = NULL` and still rejects unpaid/refunded/unknown
  tickets.

### BUG-013: Duplicate Stripe refund webhooks for an already-refunded ticket return `404` instead of succeeding idempotently

- **Severity:** High
- **Location:** `apps/worker/src/organization/ticketingStore/payments.ts:476-482`
  (`refundStripeTicketPurchases`)
- **Problem:** When a Stripe ticket purchase is already `'refunded'` and Stripe delivers a second
  refund event with a different `stripeEventId` (e.g., `charge.refund.updated` after
  `charge.refunded`, or webhook after an admin refund), `refundStripeTicketPurchases` finds the rows
  in `ticket_purchases`, filters `refundableRows = rows.filter(r => r.status === "paid")` to `[]`,
  and returns `404 { code: "ticket_purchase_not_found" }` without recording the `stripeEventId`
  audit marker. The webhook handler propagates 404 to Stripe, causing continuous webhook retries.
- **Evidence:** `apps/worker/src/organization/ticketingStore/payments.ts:476-482`: returns `404`
  whenever `refundableRows.length === 0`, even when `rows.length > 0` and all rows are already
  `'refunded'`.
- **Fix Plan:**
  1. In `refundStripeTicketPurchases`, distinguish `rows.length === 0` (`404`) from
     `rows.length > 0 && refundableRows.length === 0` (when rows are already `'refunded'`): for
     already-refunded rows, record the `stripe-refund:ticket:${operation.stripeEventId}` audit event
     idempotently and return HTTP 200 `{ duplicate: true, refunded: 0 }`.
  2. Add a webhook integration test sending a second refund event with a new `stripeEventId` for an
     already-refunded ticket purchase and asserting HTTP 200.
- **Verification:** Run Stripe webhook and ticketing refund integration tests.

### BUG-014: Idempotent checkout retries fail with `409` for mixed-case discount codes and custom-amount donations

- **Severity:** Medium
- **Location:** `apps/worker/src/organization/ticketingStore/checkout.ts:85-97`
  (`sameCheckoutRequest`), `apps/worker/src/organization/donation/queries.ts:156-187`
  (`sameCheckoutRequest`)
- **Problem:** Two identical-pattern idempotency mismatches cause `409` conflicts on verbatim
  retries of valid requests:
  1. In ticketing, `createFakeCheckout` persists `quote.discountCode` (case-preserved `displayCode`,
     e.g., `"Spring20"`), while `sameCheckoutRequest` compares
     `existing.discountCode === normalizeDiscountCode(checkout.discountCode ?? "")`
     (`"Spring20" === "SPRING20"` -> `false`).
  2. In donations, `createDonationCheckout` normalizes `levelId: "custom"` to
     `selectedLevelId = null` in SQLite, while `sameCheckoutRequest` compares
     `(existing.selectedLevelId ?? null) === (checkout.levelId ?? null)` (`null === "custom"` ->
     `false`).
- **Evidence:**
  - `apps/worker/src/organization/ticketingStore/checkout.ts:96,284,473`
  - `apps/worker/src/organization/donation/checkout.ts:132-135,155` and
    `apps/worker/src/organization/donation/queries.ts:183`
- **Fix Plan:**
  1. In `ticketingStore/checkout.ts:96`, normalize both sides:
     `normalizeDiscountCode(existing.discountCode) === normalizeDiscountCode(checkout.discountCode ?? "")`.
  2. In `donation/queries.ts:183`, normalize `"custom"` to `null` before comparing with
     `existing.selectedLevelId ?? null`.
  3. Add idempotent-retry regression tests for both mixed-case discount codes and
     `levelId: "custom"` donations.
- **Verification:** Run ticketing and donation checkout tests verifying identical retries with the
  same `checkoutRequestId` return the existing record.

### BUG-015: Expired pending bundle holds block new bundle quotes and checkouts in `resolveCheckoutItem`

- **Severity:** Medium
- **Location:** `apps/worker/src/organization/ticketingStore/checkout.ts:199-205`
  (`resolveCheckoutItem`)
- **Problem:** When calculating remaining bundle capacity in `resolveCheckoutItem`, the query sums
  all `status IN ('pending', 'paid')` rows without excluding expired pending holds
  (`expires_at < nowIso`), contradicting `committedEventQuantity` and the inner transaction check
  (lines 424–434). Abandoned Stripe bundle checkouts whose `expires_at` has elapsed continue
  blocking new quotes and checkouts with `409 ticket_capacity_exceeded` until Stripe sends an
  expiration webhook.
- **Evidence:** `apps/worker/src/organization/ticketingStore/checkout.ts:199-205`:
  `WHERE bundle_id = ? AND status IN ('pending', 'paid')`.
- **Fix Plan:**
  1. In `resolveCheckoutItem`, apply the same expiration filter used at lines 427–432:
     `WHERE bundle_id = ? AND (status = 'paid' OR (status = 'pending' AND (expires_at IS NULL OR expires_at = '' OR expires_at >= ?)))`
     bound with `now.toISOString()`.
  2. Add a regression test with an expired pending bundle hold verifying a new quote and checkout
     succeed.
- **Verification:** Run ticketing checkout tests covering expired pending bundle holds.

### BUG-016: Bundle confirmation emails use the first event's start time instead of the last event's, expiring season-pass links early

- **Severity:** Medium
- **Location:** `apps/worker/src/organization/ticketingStore/queries.ts:295-331`
  (`readTicketNotificationJobFromStore`)
- **Problem:** For multi-performance bundle confirmations (`ticket_notifications.event_id IS NULL`),
  `readTicketNotificationJobFromStore` joins
  `LEFT JOIN events e ON e.id = COALESCE(n.event_id, p.event_id)` (which matches the bundle's
  primary/first event) and then evaluates
  `COALESCE(e.starts_at, (SELECT MAX(bundle_event.starts_at) ...), p.event_starts_at)`. Because
  `e.starts_at` is non-null, the `MAX(...)` subquery is never used, so `eventStartsAt` is the first
  concert's date instead of the last concert's date, causing signed order/receipt links in the email
  to expire after the first concert.
- **Evidence:** `apps/worker/src/organization/ticketingStore/queries.ts:295-300,329-331`.
- **Fix Plan:**
  1. In `readTicketNotificationJobFromStore`, when `n.event_id IS NULL`, prefer
     `(SELECT MAX(bundle_event.starts_at) FROM ticket_bundle_allocations allocation JOIN events bundle_event ON bundle_event.id = allocation.event_id WHERE allocation.purchase_id = p.id)`
     before falling back to `e.starts_at` and `p.event_starts_at`.
  2. Add a regression test with a two-concert bundle verifying `readTicketNotificationJobFromStore`
     returns the later concert's `startsAt`.
- **Verification:** Run ticketing notification delivery tests for multi-event bundles.

### BUG-017: Checkout snapshot always drops `doorsOpenTime` because `readTicketEvent` omits `doors_open_time`

- **Severity:** Medium
- **Location:** `apps/worker/src/organization/ticketingStore/readModel.ts:302-317`
  (`readTicketEvent`), `apps/worker/src/organization/ticketingStore/contracts.ts:155-169`
  (`TicketEventRow`), `apps/worker/src/organization/ticketingStore/checkout.ts:371-377`
  (`createFakeCheckout`)
- **Problem:** `createFakeCheckout` snapshots `doorsOpenTime: event.doorsOpenTime` into
  `ticket_purchases.included_events_json`, but `readTicketEvent` never selects `doors_open_time`
  (and `TicketEventRow` omits it), so `event.doorsOpenTime` is always `undefined` and stripped
  during `JSON.stringify`. Callers that read `purchaseResult(row)` without
  `enrichPurchaseWithCurrentVenue` always receive `doorsOpenTime: ""`.
- **Evidence:** `readModel.ts:308-313` selects event columns without `doors_open_time`;
  `checkout.ts:372` reads `event.doorsOpenTime`.
- **Fix Plan:**
  1. Add `readonly doorsOpenTime: string;` to `TicketEventRow` in `contracts.ts` and select
     `COALESCE(doors_open_time, '') AS doorsOpenTime` in `readTicketEvent`.
  2. Add a test asserting `includedEvents[0].doorsOpenTime` is preserved on the created
     `ticket_purchases` row.
- **Verification:** Run ticketing checkout tests verifying `doorsOpenTime` is stored in
  `included_events_json`.

### BUG-018: `upsertDiscountCode` allows mutating terms of a discount code with active `pending` reservations

- **Severity:** Medium
- **Location:** `apps/worker/src/organization/ticketingStore/discountCodes.ts:76-97`
  (`upsertDiscountCode`)
- **Problem:** `upsertDiscountCode` checks only `status = 'confirmed'` when deciding whether a
  discount code's terms (`discountType`, `discountValue`, target `eventId`/`bundleId`,
  `redemptionLimit`) are immutable. If Stripe checkouts have `pending` redemptions in flight, an
  admin can mutate the code's terms or lower `redemptionLimit` below the pending count; when those
  checkouts complete, confirmed redemptions exceed `redemptionLimit` and are attributed to the
  edited code terms.
- **Evidence:** `apps/worker/src/organization/ticketingStore/discountCodes.ts:76-84,94-96`: counts
  only `WHERE discount_code_id = ? AND status = 'confirmed'`.
- **Fix Plan:**
  1. In `upsertDiscountCode`, count active reservations (`status IN ('pending', 'confirmed')` or
     reuse `redemptionReservationCount(storage, operation.codeId)`) when enforcing
     `discount_code_immutable` and lower-bound checks on `redemptionLimit`.
  2. Add a regression test verifying that mutating terms of a code with an active pending Stripe
     checkout returns `409 discount_code_immutable`.
- **Verification:** Run ticketing discount-code tests covering pending vs released vs confirmed
  redemptions.

### BUG-019: Live donations omit `donationId` from contact list sync (skipping per-publication donor lists), and immediate ticket-linked donations skip donor list sync entirely

- **Severity:** Medium
- **Location:** `apps/worker/src/organization/donation/checkout.ts:281-285`,
  `apps/worker/src/organization/donation/manual.ts:212-216`,
  `apps/worker/src/organization/donation/stripeLifecycle.ts:196-205,283-287,326-335`,
  `apps/worker/src/organization/donation/linkedLifecycle.ts:99-111`
- **Problem:**
  1. Live donation flows (`checkout.ts`, `manual.ts`, `stripeLifecycle.ts`) call
     `syncPaidDonationContactListsSql` without passing `donationId`, so `resolveDonationPublication`
     returns `null` and donors are never added to `donation_publication_donors:<publicationId>`.
     Additionally, `stripeLifecycle.ts:196` and `326` gate repair sync on
     `row.marketingConsent === 1`, skipping non-marketing donors.
  2. `insertLinkedTicketDonation` (`linkedLifecycle.ts:99-111`) for immediate (`status === "paid"`)
     ticket-linked donations never calls `syncPaidDonationContactListsSql`, leaving those donors out
     of both `all_donors` and the publication donor list.
- **Evidence:**
  - `checkout.ts:281-285`, `manual.ts:212-216`, `stripeLifecycle.ts:196-204,283-287,326-334`:
    `donationId` omitted from `syncPaidDonationContactListsSql` call.
  - `linkedLifecycle.ts:99-111`: no `syncPaidDonationContactListsSql` call in
    `if (input.status === "paid")`.
- **Fix Plan:**
  1. Pass `donationId` to `syncPaidDonationContactListsSql` in `checkout.ts`, `manual.ts`, and all
     three call sites in `stripeLifecycle.ts`.
  2. In `stripeLifecycle.ts:196` and `326`, replace `else if (row.marketingConsent === 1)` with
     `else` and pass `marketingConsent: row.marketingConsent === 1`.
  3. In `linkedLifecycle.ts` inside `if (input.status === "paid")`, call
     `syncPaidDonationContactListsSql` with `contactId`, `donationId`, `marketingConsent`, and
     `occurredAt`.
  4. Add regression tests verifying per-publication donor list membership for online, manual,
     Stripe, and immediate ticket-linked donations (with and without marketing consent).
- **Verification:** Run donation and contact-list integration tests.

### BUG-020: `completeStripeDonation` leaves `donation_publication_facts.paid_at` NULL when `operation.paidAt` is omitted

- **Severity:** Medium
- **Location:** `apps/worker/src/organization/donation/stripeLifecycle.ts:242-247`
  (`completeStripeDonation`)
- **Problem:** `operation.paidAt` is optional in `stripeDonationCompletedOperationSchema` (and
  omitted by the webhook handler when `event.created` is absent). While `completeStripeDonation`
  falls back to `occurredAt` for recognition and bookkeeping, line 242 gates updating
  `donation_publication_facts.paid_at` on `if (operation.paidAt)`, leaving `paid_at = NULL`
  permanently and breaking publication recognition status evaluation.
- **Evidence:** `apps/worker/src/organization/donation/stripeLifecycle.ts:242-247`:
  `if (operation.paidAt) storage.sql.exec("UPDATE donation_publication_facts SET paid_at=COALESCE(paid_at,?) WHERE donation_id=?", operation.paidAt, row.id);`
  (contrast with `linkedLifecycle.ts:161,180-185`, which uses
  `const paidAt = input.paidAt ?? input.occurredAt`).
- **Fix Plan:**
  1. In `completeStripeDonation`, compute `const paidAt = operation.paidAt ?? occurredAt;` and
     always update `donation_publication_facts SET paid_at = COALESCE(paid_at, ?)` when
     `shouldFulfill` is true (or `operation.paidAt` is provided).
  2. Add a regression test completing a Stripe donation without `paidAt` and asserting
     `donation_publication_facts.paid_at` is populated.
- **Verification:** Run donation Stripe lifecycle tests.

### BUG-021: Fake/immediate donation checkout omits `recordDerivedDonationPaidInStore`, leaving refunded fake donations unbalanced

- **Severity:** Medium
- **Location:** `apps/worker/src/organization/donation/checkout.ts:275-286`
  (`createDonationCheckout`)
- **Problem:** When `action === "create_donation_checkout"` (`!pending`, local/fake payment mode),
  `createDonationCheckout` never calls `recordDerivedDonationPaidInStore`. Fake online donations
  never appear in bookkeeping, and if later refunded via `refundDonation` (`mutations.ts:135`, which
  does call `recordDerivedDonationRefundInStore`), the ledger receives a negative refund with no
  matching income entry.
- **Evidence:** `apps/worker/src/organization/donation/checkout.ts:275-286` omits
  `recordDerivedDonationPaidInStore`, whereas `manual.ts:204`, `stripeLifecycle.ts:275`, and
  `linkedLifecycle.ts:102` all invoke it.
- **Fix Plan:**
  1. Inside `if (!pending)` in `createDonationCheckout`, call
     `recordDerivedDonationPaidInStore(storage, { amountCents: operation.checkout.amountCents, buyerName: operation.checkout.buyerName, donationId: operation.donationId, feeCents, occurredAt: now, paymentMethod: "stripe" })`.
  2. Add a regression test verifying fake donation checkout creates derived bookkeeping income/fee
     entries and refunding it nets to zero.
- **Verification:** Run donation and bookkeeping integration tests.

### BUG-022: `attachDonationArtwork` permits attaching or replacing sponsor artwork on `refunded` and `expired` donations

- **Severity:** Medium
- **Location:** `apps/worker/src/organization/donation/mutations.ts:14-66` (`attachDonationArtwork`)
- **Problem:** `attachDonationArtwork` checks only `donation.includesProgramAd !== 1`, never
  checking `donation.status`. A sponsor holding a 30-day `donation_sponsor_artwork` signed token (or
  an admin) can continue uploading or replacing artwork after the donation has been `refunded` or
  `expired`, mutating `artwork_file_id`, `artwork_status = 'received'`, and
  `donation_artwork_submissions`.
- **Evidence:** `apps/worker/src/organization/donation/mutations.ts:18-22`: no check on
  `donation.status`.
- **Fix Plan:**
  1. In `attachDonationArtwork`, reject donations whose status is not `"paid"` or `"pending"` (e.g.,
     `if (donation.status === "refunded" || donation.status === "expired") return Response.json({ code: "donation_not_eligible_for_ad" }, { status: 409 });`).
  2. Add a regression test attempting to attach artwork to a refunded and an expired donation and
     asserting `409`.
- **Verification:** Run sponsor artwork security integration tests.

### BUG-023: Backdated manual donations corrupt `patrons.last_donated_at` and never update `patrons.first_donated_at`

- **Severity:** Medium
- **Location:** `apps/worker/src/organization/donation/patrons.ts:31-49`
  (`upsertPatronAfterDonation`)
- **Problem:** When an admin records a backdated manual donation (`receivedAt` earlier than a
  patron's most recent donation), `upsertPatronAfterDonation` unconditionally overwrites
  `last_donated_at = occurredAt` (making `last_donated_at < first_donated_at`) and never updates
  `first_donated_at` to the earlier date.
- **Evidence:** `apps/worker/src/organization/donation/patrons.ts:38-48`:
  `UPDATE patrons SET total_donated_cents = ..., donation_count = ..., last_donated_at = ?, updated_at = ? WHERE id = ?`.
- **Fix Plan:**
  1. In `upsertPatronAfterDonation`, update `first_donated_at` with
     `CASE WHEN donation_count = 0 OR ? < first_donated_at THEN ? ELSE first_donated_at END` and
     `last_donated_at` with
     `CASE WHEN donation_count = 0 OR ? > last_donated_at THEN ? ELSE last_donated_at END`, keeping
     `updated_at = MAX(updated_at, ?)`.
  2. Add a regression test recording a newer donation followed by an older backdated manual donation
     and asserting `first_donated_at <= last_donated_at`.
- **Verification:** Run manual donation / patron aggregation tests.

### BUG-024: `unmatchedImportLineCount` counts pending lines from discarded and completed bank imports

- **Severity:** Medium
- **Location:** `apps/worker/src/organization/bookkeeping/transferStore.ts:147-153`
  (`readBookkeepingStatusFromStore`)
- **Problem:** `readBookkeepingStatusFromStore` runs
  `SELECT COUNT(*) FROM bank_import_lines WHERE review_status = 'pending'` without joining
  `bank_imports`, so pending lines left in discarded or completed imports permanently inflate
  `unmatchedImportLineCount` shown in the bookkeeping status badge.
- **Evidence:** `apps/worker/src/organization/bookkeeping/transferStore.ts:147-153`.
- **Fix Plan:**
  1. Join `bank_imports` and filter `WHERE l.review_status = 'pending' AND i.status = 'draft'`.
  2. Add a regression test verifying discarded/completed imports with pending lines do not increment
     `unmatchedImportLineCount`.
- **Verification:** Run bookkeeping status tests.

### BUG-025: Remembered-category bank import suggestions fail for every payee/description containing punctuation

- **Severity:** Medium
- **Location:** `apps/worker/src/organization/bookkeeping/importStore.ts:270-292,955`
  (`loadMatchingContext`, `createEntryFromBankImportLineInStore`)
- **Problem:** `createEntryFromBankImportLineInStore` stores `ledger_entries.normalized_payee` via
  `normalizePayee` (which preserves punctuation, e.g., `"at&t *billing"`), and `loadMatchingContext`
  keys `rememberedByPayee` by raw `row.normalized_payee`. However, `suggestForBankImportLine`
  (`packages/domain/src/bookkeeping/matching.ts:233`) looks up `line.normalizedDescription`
  (produced by `normalizeBankDescription`, which strips punctuation to spaces, e.g.,
  `"at t billing"`). Consequently, remembered-category auto-suggestions never match any payee
  containing punctuation.
- **Evidence:**
  - `apps/worker/src/organization/bookkeeping/importStore.ts:284-289`:
    `rememberedByPayee.set(row.normalized_payee, ...)`.
  - `packages/domain/src/bookkeeping/matching.ts:233`:
    `context.rememberedByPayee.get(line.normalizedDescription)`.
- **Fix Plan:**
  1. In `loadMatchingContext` (`importStore.ts`), normalize `row.normalized_payee` with
     `normalizeBankDescription(row.normalized_payee)` when populating `rememberedByPayee` (skipping
     empty keys and preserving the most-recent entry per normalized key).
  2. Add a regression test with a punctuation-containing bank description (e.g., `"AT&T *BILLING"`)
     confirming a subsequent import suggests the remembered category.
- **Verification:** Run bookkeeping bank-import matching tests.

### BUG-026: Derived Stripe dispute entries always get `category_id = NULL` due to invalid `categorySystemKey`

- **Severity:** Medium
- **Location:** `apps/worker/src/organization/bookkeeping/derivedEntries.ts:540-566`
  (`recordDerivedDisputeInStore`)
- **Problem:** Both `dispute_open` (line 543) and `dispute_won` (line 557) pass
  `categorySystemKey: "other_expenses"`. In `STARTER_BOOKKEEPING_CATEGORIES`
  (`packages/contracts/src/bookkeeping.ts`), `"other_expenses"` is a `form990Line` value, not a
  `systemKey` (the built-in `systemKey` values are `"tickets"`, `"dues"`, `"donations"`, and
  `"processing_fees"`). `resolveCategoryIdBySystemKey(storage, "other_expenses")` always returns
  `null`, leaving every derived Stripe dispute entry uncategorized.
- **Evidence:** `apps/worker/src/organization/bookkeeping/derivedEntries.ts:543,557`:
  `categorySystemKey: "other_expenses"`.
- **Fix Plan:**
  1. In `recordDerivedDisputeInStore`, pass an existing built-in expense `systemKey` (e.g.,
     `"processing_fees"`, which maps to `"Financial expenses/fees"` under Form 990
     `"other_expenses"`), or introduce a dedicated seeded category with
     `system_key = 'other_expenses'` via a forward-only migration.
  2. Add a regression test asserting that `recordDerivedDisputeInStore` assigns a non-null
     `category_id` for both opened and won disputes.
- **Verification:** Run bookkeeping derived-entry tests covering Stripe disputes.

### BUG-027: Multi-profile dues expiration silently skips 2nd+ profiles due to `UNIQUE` `stripe_event_id`, permanently locking them out of online checkout

- **Severity:** Critical
- **Location:** `apps/worker/src/organization/seasonStore/payments.ts:676-698` (`expireStripeDues`)
- **Problem:** `dues_expirations.stripe_event_id` has a `UNIQUE` constraint
  (`migrations.ts:961-965`). When a multi-profile Stripe dues checkout expires, `expireStripeDues`
  loops over all `rows` and runs
  `INSERT OR IGNORE INTO dues_expirations (dues_id, stripe_event_id, expired_at)` with the same
  `operation.stripeEventId`. Iteration 1 succeeds, and iterations 2+ are silently ignored, leaving
  profiles 2+ in `status = 'pending'` with a non-empty `provider_session_id`. Any subsequent
  `createDuesCheckout` for those profiles throws `dues_checkout_in_progress` (409), permanently
  locking them out of online dues checkout.
- **Evidence:** `apps/worker/src/organization/seasonStore/payments.ts:690-698`: passes bare
  `operation.stripeEventId` inside `for (const row of rows)`.
- **Fix Plan:**
  1. In `expireStripeDues`, key `stripe_event_id` per dues row:
     `` `${operation.stripeEventId}:${row.id}` `` (matching
     `dues-duplicate:${operation.stripeEventId}:${cashRow.id}` at line 628).
  2. Add a regression test expiring a 2-profile Stripe dues checkout and verifying both profiles
     transition to `expired` and can start a new online checkout.
- **Verification:** Run season/dues Stripe lifecycle integration tests for multi-profile expiration
  and re-checkout.

### BUG-028: Re-checkout or cash conversion after a season dues amount change leaves stale `dues.amount_cents`

- **Severity:** High
- **Location:** `apps/worker/src/organization/seasonStore/payments.ts:166-179,451-491`
  (`createDuesCheckout`, `markDuesCashPaid`)
- **Problem:** When a member has an existing pending/expired dues row from before an admin updated
  `season.duesAmountCents`:
  1. In `createDuesCheckout`, `UPDATE dues` omits `amount_cents = ?`, so Stripe charges the new
     amount while `dues.amount_cents` retains the old amount, causing `completeStripeDues` to reject
     the webhook with `409 stripe_checkout_mismatch` and idempotent replay (`sameDuesCheckout`) to
     fail with `409`.
  2. In `markDuesCashPaid`, `UPDATE dues` omits `amount_cents = ?` while
     `recordDerivedDuesPaidInStore` receives `season.duesAmountCents`, causing `dues`, audit events,
     and bookkeeping to permanently disagree.
- **Evidence:** `apps/worker/src/organization/seasonStore/payments.ts:167-177,451-457,483-485`.
- **Fix Plan:**
  1. Add `amount_cents = ?` (`season.duesAmountCents`) to the `UPDATE dues` statements in both
     `createDuesCheckout` and `markDuesCashPaid` (and log `season.duesAmountCents` in
     `markDuesCashPaid`'s audit event).
  2. Add regression tests updating season dues amount between an expired checkout and a new online
     or cash payment.
- **Verification:** Run dues checkout, Stripe webhook, and cash payment tests verifying
  `dues.amount_cents`, `payment_attempts.amount_cents`, and bookkeeping ledger amounts match.

### BUG-029: Correcting a cash batch dues entry deletes the `dues` row without reversing its bookkeeping ledger entry

- **Severity:** High
- **Location:** `apps/worker/src/organization/seasonStore/cashBatch.ts:113-138` (`correctEntry`)
- **Problem:** `manageCashBatch` (`action: "record"`) records a derived income row in
  `ledger_entries` via `markDuesCashPaid`. When the admin corrects/removes that entry
  (`action: "correct"`), `correctEntry` deletes the row from `dues` without removing, voiding, or
  reversing the corresponding `ledger_entries` row (`source_type = 'dues'`, `source_id = row.id`),
  permanently overstating bookkeeping income.
- **Evidence:** `apps/worker/src/organization/seasonStore/cashBatch.ts:116-123`: deletes from `dues`
  and inserts an audit event with no bookkeeping update.
- **Fix Plan:**
  1. Inside `correctEntry`'s transaction, reverse or void/delete the derived `ledger_entries` row
     for `source_type = 'dues' AND source_id = row.id` (guarding against
     already-deposited/reconciled ledger rows or recording a balancing reversal via
     `recordDerivedDuesRefundInStore`).
  2. Add a regression test recording and correcting a cash batch entry with bookkeeping enabled,
     verifying net ledger balance is `0`.
- **Verification:** Run cash-batch and bookkeeping integration tests.

### BUG-030: Unauthenticated public signup can insert `display_name` > 200 chars, poisoning `contacts` reads with `ZodError`

- **Severity:** High
- **Location:** `apps/worker/src/organization/contactStore/signup.ts:511-530`
  (`upsertPublicSignupContact`)
- **Problem:** `publicContactSignupSubmitRequestSchema` allows `firstName` up to 200 chars,
  `lastName` up to 200 chars, and `email` up to 320 chars. `upsertPublicSignupContact` computes
  `displayName = deriveDisplayName(...)` (up to 401 chars) and inserts it directly into
  `contacts.display_name`. Because `contactSchema` enforces `displayName: z.string().max(200)`, any
  unauthenticated visitor submitting a >200-char combined name or >200-char email permanently breaks
  `getContactFromStore` and `listContactsFromStore` with an uncaught `ZodError`.
- **Evidence:** `apps/worker/src/organization/contactStore/signup.ts:512-527`: inserts `displayName`
  unbounded into `contacts.display_name`.
- **Fix Plan:**
  1. In `upsertPublicSignupContact`, clamp `displayName` to 200 characters
     (`displayName.trim().slice(0, 200) || null`) before inserting into `contacts`.
  2. Add a regression test submitting a public signup with a 150-char `firstName` and 150-char
     `lastName`, then calling `listContactsFromStore` and `getContactFromStore`.
- **Verification:** Run public contact signup and contacts list tests.

### BUG-031: `updateContactInStore` commits unvalidated fields to SQLite before `parseContactRow` throws `ZodError`

- **Severity:** High
- **Location:** `apps/worker/src/organization/contactStore/contacts.ts:285-325,480-507`
  (`resolveNextContactFields`, `updateContactInStore`)
- **Problem:** `resolveNextContactFields` does not validate the merged contact fields against
  `contactCreateRequestSchema` (unlike `createContactInStore`). `updateContactInStore` commits
  invalid values (e.g., malformed email or overlong `firstName`/`phone`/`source`) inside
  `transactionSync`, then calls `parseContactRow(row)` outside the transaction, which throws
  `ZodError` while leaving the corrupted row committed in SQLite—breaking subsequent contact
  reads/listings.
- **Evidence:** `apps/worker/src/organization/contactStore/contacts.ts:294-305,491-505`.
- **Fix Plan:**
  1. In `resolveNextContactFields`, validate the merged candidate fields against
     `contactCreateRequestSchema.safeParse(...)` before entering `transactionSync`, throwing
     `ContactStoreError` on validation failure.
  2. Add a regression test calling `updateContactInStore` with an invalid email and an overlong
     field, verifying a typed error is thrown and the existing row remains untouched and readable.
- **Verification:** Run contact store unit/integration tests.

### BUG-032: Communication history drops `draftRevision`, `eventPromotion`, `inboundRelay`, `queuedByUserId`, and `queuedByName`

- **Severity:** High
- **Location:** `apps/worker/src/organization/communicationStore/historyQueries.ts:171-186,258-311`
  (`mapHistoryRow`, `queryCommunicationHistoryFromStore`)
- **Problem:** `queryCommunicationHistoryFromStore` omits `draft_revision`, `event_promotion_json`,
  `inbound_relay_json`, `queued_by_user_id`, and `queued_by_name` from its SELECT and
  `mapHistoryRow`. Consequently:
  1. Opening any draft saved more than once (`draft_revision >= 2`) from Communication History
     defaults `draftRevision` to `1` and fails save/send with
     `409 communication_draft_revision_conflict`.
  2. Opening an event-promotion draft from History receives `eventPromotion: null` and fails
     save/send with `409 communication_draft_context_conflict`.
  3. Email-In relay badges and `"Queued by <name>"` metadata never render in `MessageList.tsx`.
- **Evidence:** `apps/worker/src/organization/communicationStore/historyQueries.ts:171-186,285-309`.
- **Fix Plan:**
  1. Add `draftRevision`, `eventPromotionJson`, `inboundRelayJson`, `queuedByUserId`, and
     `queuedByName` to `HistoryRow`, the CTE SELECT branches (`NULL` for non-manual branches; actual
     `m.*` columns for `communication_messages`), and `parseMessage(...)` in `mapHistoryRow`.
  2. Add a regression test saving a draft twice (and an event-promotion draft), loading it via
     `queryCommunicationHistoryFromStore`, and asserting all five fields are preserved.
- **Verification:** Run communication history and draft-conflict integration tests.

### BUG-033: TOCTOU race in `commitInboundEmailCommunicationInStore` bypasses rate limits and alias/module disable checks

- **Severity:** High
- **Location:** `apps/worker/src/organization/inboundEmailStore/intake.ts:240-390`
  (`commitInboundEmailCommunicationInStore`)
- **Problem:** `handleInboundEmail` calls `evaluateInboundEmailIntake` in one DO RPC, then performs
  recipient resolution and R2 attachment uploads outside the DO, and finally calls
  `commitInboundEmailCommunication` in a second DO RPC. `commitInboundEmailCommunicationInStore`
  does not re-check `isCommunicationsModuleEnabled`, `checkAliasAvailability`, or the hourly (10/hr)
  and daily (30/24h) `inbound_email_events` rate-limit counts inside its transaction. Concurrent
  inbound emails can bypass rate limits, and emails already in flight when an admin pauses an alias
  or disables Communications still broadcast.
- **Evidence:** `apps/worker/src/organization/inboundEmailStore/intake.ts:240-267`: checks only
  `dedupe_key` and alias existence before inserting `communication_messages`,
  `communication_deliveries`, and `scheduled_job_outbox`.
- **Fix Plan:**
  1. Inside `commitInboundEmailCommunicationInStore`'s `storage.transactionSync`, re-verify
     `isCommunicationsModuleEnabled(storage)`, `checkAliasAvailability(alias)`, and the hourly/daily
     `inbound_email_events` counts; return a structured rejection result on failure so
     `handleInboundEmail` records the rejection and cleans up uploaded R2 attachments.
  2. Add a regression test simulating concurrent inbound commits exceeding the hourly limit and a
     paused alias between evaluate and commit.
- **Verification:** Run inbound email intake and rate-limit tests.

### BUG-034: Series-linked rehearsals (`linked_series_id`) are ignored in attendance reports, attendance sheets, member attendance warnings, and RSVP exports

- **Severity:** High
- **Location:** `apps/worker/src/organization/calendarManagementStore/attendance.ts:29-58,101-149`,
  `apps/worker/src/organization/calendarManagementStore/memberEvents.ts:473-490`,
  `apps/worker/src/organization/calendarManagementStore/queries.ts:375-392`
- **Problem:** Rehearsals linked to a Performance Series store `linked_series_id = S` and
  `parent_performance_id = NULL`. Four read paths still query only `parent_performance_id`:
  1. `readEventAttendanceReportFromStore` returns `totalRehearsals: 0, rows: []` for series
     performances.
  2. `listEventAttendanceFromStore` omits series rehearsals from `attendanceWarning` and fails to
     inherit series RSVP on series-linked rehearsals.
  3. `listMemberEventsFromStore` omits series rehearsals from member
     `attendanceTotal`/`attendanceMissed`/`attendanceWarning`.
  4. `readEventRsvpExportFromStore` exports `Pending` instead of inherited series RSVP for
     series-linked rehearsals.
- **Evidence:** `attendance.ts:36,104,143`, `memberEvents.ts:477,485`, `queries.ts:388` all filter
  only `parent_performance_id`.
- **Fix Plan:**
  1. Update rehearsal queries in `attendance.ts` and `memberEvents.ts` to match
     `(rehearsal.parent_performance_id = e.id OR (e.series_id IS NOT NULL AND rehearsal.linked_series_id = e.series_id))`.
  2. In `listEventAttendanceFromStore` and `readEventRsvpExportFromStore`, inherit RSVP from
     `e.linked_series_id` nights when `e.type = 'Rehearsal'` and direct RSVP is `'Pending'`
     (matching `memberEvents.ts:224-239`).
  3. Add integration tests for a 2-night Performance Series with a series-linked rehearsal covering
     attendance report, attendance sheet, member events, and RSVP export.
- **Verification:** Run calendar management, attendance, and performance-series integration tests.

### BUG-035: `recordAuditionUpdateSideEffects` fails to suppress reminders on cancel/unschedule and skips notifications when rescheduling without repeating `status: "scheduled"`

- **Severity:** High
- **Location:** `apps/worker/src/organization/auditionStore/records.ts:427-512`
  (`recordAuditionUpdateSideEffects`)
- **Problem:** `recordAuditionUpdateSideEffects` checks `input.status === "scheduled"` instead of
  `nextStatus = input.status ?? previous.status`:
  1. Transitioning a `"scheduled"` audition to `"cancelled"`, `"completed"`, `"no_show"`,
     `"pending"`, or `"contacted"` returns early without suppressing its queued `audition_reminder`
     or deleting its `scheduled_job_outbox` job, so the reminder email still sends.
  2. Rescheduling an already-`"scheduled"` audition by patching `{ scheduledTimeSlot: T2 }` without
     repeating `status: "scheduled"` skips confirmation email, new reminder queuing, and stale
     reminder suppression.
- **Evidence:** `apps/worker/src/organization/auditionStore/records.ts:441-445`:
  `const shouldNotify = input.status === "scheduled" && (previous.status !== "scheduled" || input.scheduledTimeSlot !== undefined); if (!shouldNotify) return;`.
- **Fix Plan:**
  1. Compute `const nextStatus = input.status ?? previous.status;`.
  2. If `previous.status === "scheduled" && nextStatus !== "scheduled"`, suppress queued
     `audition_reminder` rows for `auditionId` and delete their `scheduled_job_outbox` rows.
  3. Trigger scheduling notifications/suppression whenever `nextStatus === "scheduled"` and
     (`previous.status !== "scheduled"` or `scheduledTimeSlot` changed).
  4. Add regression tests for cancelling a scheduled audition and for rescheduling with
     `{ scheduledTimeSlot }` only.
- **Verification:** Run audition lifecycle and notification tests.

### BUG-036: Rescheduling an audition back to a previously used slot silently drops confirmation and reminder emails

- **Severity:** Medium
- **Location:** `apps/worker/src/organization/auditionStore/notifications.ts:33-40`
  (`queueAuditionNotification`), `apps/worker/src/organization/auditionStore/records.ts:455-511`
  (`recordAuditionUpdateSideEffects`)
- **Problem:** Scheduling for `T1`, rescheduling to `T2` (suppressing `T1`'s reminder), and
  rescheduling back to `T1` reuses the exact same `dedupe_key` (`audition-scheduled:<id>:T1`,
  `audition-reminder:<id>:T1`). `queueAuditionNotification` sees the existing rows and returns early
  without queuing new notifications or outbox jobs, so the applicant receives neither a confirmation
  nor a reminder for `T1`.
- **Evidence:** `apps/worker/src/organization/auditionStore/notifications.ts:33-40`:
  `SELECT id FROM audition_notifications WHERE dedupe_key = ? LIMIT 1; if (existing) return existing.id;`.
- **Fix Plan:**
  1. Include a reschedule discriminator (e.g., `actor?.requestId` or mutation timestamp) in
     `dedupe_key` on reschedule, or rotate the `dedupe_key` of suppressed reminders when suppressing
     them so re-selecting `T1` queues fresh confirmation and reminder jobs.
  2. Add a regression test scheduling `T1` -> `T2` -> `T1` and verifying a new confirmation and
     active reminder outbox job are created.
- **Verification:** Run audition rescheduling tests.

### BUG-037: `deleteAuditionInStore` leaves orphaned `scheduled_job_outbox` jobs that repeatedly fail in the queue consumer

- **Severity:** Medium
- **Location:** `apps/worker/src/organization/auditionStore/records.ts:374-386`
  (`deleteAuditionInStore`)
- **Problem:** Deleting an audition cascades to `audition_notifications`, but does not remove
  matching `kind = 'audition_notification'` rows from `scheduled_job_outbox`. When the scheduler
  dispatches those jobs, `readAuditionNotificationJobFromStore` returns 404 and the queue consumer
  retries until dead-lettering.
- **Evidence:** `apps/worker/src/organization/auditionStore/records.ts:382-385`: executes
  `DELETE FROM auditions WHERE id = ?` without deleting from `scheduled_job_outbox`.
- **Fix Plan:**
  1. Inside `deleteAuditionInStore`'s transaction, query all `id`s from
     `audition_notifications WHERE audition_id = ?` and delete their `scheduled_job_outbox` rows
     (`kind = 'audition_notification' AND idempotency_key = 'audition-notification:' || id`) before
     deleting the audition.
  2. Add a regression test deleting a scheduled audition and verifying zero `scheduled_job_outbox`
     rows remain for its notifications.
- **Verification:** Run audition deletion tests.

### BUG-038: `createDuesCheckout` in simulated/fake mode omits `recordDerivedDuesPaidInStore`

- **Severity:** Medium
- **Location:** `apps/worker/src/organization/seasonStore/payments.ts:134-243`
  (`createDuesCheckout`)
- **Problem:** When `action === "create_dues_checkout"` (`!pendingCheckout`, local/fake mode),
  `createDuesCheckout` marks dues `'paid'` without calling `recordDerivedDuesPaidInStore`. If later
  refunded via `refundDues` (line 331), bookkeeping receives a negative refund with no matching
  income entry.
- **Evidence:** `apps/worker/src/organization/seasonStore/payments.ts:166-243` omits
  `recordDerivedDuesPaidInStore` in the `!pendingCheckout` branch.
- **Fix Plan:**
  1. When `!pendingCheckout`, call `recordDerivedDuesPaidInStore` inside `transactionSync` for each
     paid dues row.
  2. Add a regression test verifying fake dues checkout + refund nets to `0` in `ledger_entries`.
- **Verification:** Run dues and bookkeeping integration tests.

### BUG-039: Changing a Performance's `type` to `"Rehearsal"` or `"Other"` leaves it attached to `performance_series` without dissolving the series

- **Severity:** Medium
- **Location:** `apps/worker/src/organization/calendarManagementStore/mutations.ts:211-275,296-365`
  (`updateEventRow`, `writeEvent`)
- **Problem:** `writeEvent` allows changing a series Performance's `type` to `"Rehearsal"` or
  `"Other"` without clearing `series_id` or calling `dissolveSeriesIfBelowMinimum`, leaving a
  non-Performance inside a series and stranding a 1-performance undissolved series (breaking
  `readPublicSeriesRsvpDetailsFromStore`).
- **Evidence:** `apps/worker/src/organization/calendarManagementStore/mutations.ts:224-237`:
  `UPDATE events` never checks or clears `series_id` when `type` changes away from `'Performance'`.
- **Fix Plan:**
  1. In `writeEvent`, when updating an event whose existing `series_id IS NOT NULL` to
     `type !== "Performance"`, either reject with `409 series_requires_performances_only` or clear
     `series_id = NULL` and call `dissolveSeriesIfBelowMinimum` inside the transaction.
  2. Add a regression test changing a series Performance's `type` to `"Rehearsal"`.
- **Verification:** Run performance series mutation tests.

### BUG-040: `propagateSeriesFieldsToSiblings` bypasses `callTimeAfterStart` validation for sibling performances

- **Severity:** Medium
- **Location:** `apps/worker/src/organization/calendarManagementStore/performanceSeries.ts:441-500`
  (`propagateSeriesFieldsToSiblings`)
- **Problem:** Editing a night's `callTime` (e.g., `18:30` for a 19:30 evening show) with
  `applyToSeriesFields: ["callTime"]` only validates `callTimeAfterStart` against the edited event,
  then blindly writes `18:30` onto a 14:00 matinee sibling. That sibling now stores an invalid
  `call_time` after its start time, blocking future unrelated edits to it with
  `400 call_time_after_start`.
- **Evidence:** `apps/worker/src/organization/calendarManagementStore/performanceSeries.ts:477-496`.
- **Fix Plan:**
  1. When `"callTime"` is in `applyToSeriesFields` and non-empty, validate `callTimeAfterStart`
     against every active sibling performance's local start time before committing, returning
     `400 call_time_after_start` if any sibling violates it.
  2. Add a regression test propagating an evening call time onto a matinee sibling.
- **Verification:** Run performance series propagation tests.

### BUG-041: `countRsvpExpirations` in status automation preview counts non-performers and scans unbounded historical performances

- **Severity:** Medium
- **Location:** `apps/worker/src/organization/statusAutomation/preview.ts:92-125`
  (`countRsvpExpirations`)
- **Problem:** Unlike `runRosterAutomations` (`recalculate.ts:177-210`), `countRsvpExpirations`
  omits `trim(COALESCE(p.voice_part, '')) != ''`, `e.starts_at > ?`, and
  `e.rsvp_deadline_date IS NOT NULL AND e.rsvp_deadline_date != ''`. It therefore counts
  non-performers (who are skipped during execution) and lets historical performances consume its
  `LIMIT 100000` before upcoming performances are checked.
- **Evidence:** `apps/worker/src/organization/statusAutomation/preview.ts:98-110`.
- **Fix Plan:**
  1. Align `countRsvpExpirations`'s SQL WHERE clause with `runRosterAutomations`: add
     `AND e.starts_at > ?`, `AND e.rsvp_deadline_date IS NOT NULL AND e.rsvp_deadline_date != ''`,
     and `AND trim(COALESCE(p.voice_part, '')) != ''`.
  2. Add a regression test comparing preview counts against actual automation execution with
     non-performers and past performances present.
- **Verification:** Run status automation preview tests.

### BUG-042: Public signup omits `sms` preference row and `email_activity` linking for newly created contacts

- **Severity:** Medium
- **Location:** `apps/worker/src/organization/contactStore/signup.ts:511-598`
  (`upsertPublicSignupContact`, `applyEmailOptIn`)
- **Problem:** Newly created public-signup contacts only get an `'email'` row in
  `contact_communication_preferences` (no `'sms'` `'unknown'` row) and never call
  `linkEmailActivityForContact`. Consequently, `listContactsFromStore` with `channel: "sms"`
  silently excludes all public-signup contacts, `includeDetails: true` omits their SMS preference,
  and prior `email_activity` rows remain unlinked.
- **Evidence:** `apps/worker/src/organization/contactStore/signup.ts:575-589` vs
  `contactStore/contacts.ts:164-184`.
- **Fix Plan:**
  1. When `upsertPublicSignupContact` creates a new contact, insert `('sms', 'unknown')` into
     `contact_communication_preferences` (`INSERT OR IGNORE`) and call
     `linkEmailActivityForContact`.
  2. Add a regression test creating a contact via public signup and verifying
     `listContactsFromStore({ channel: "sms" })` includes it and prior email activity links to it.
- **Verification:** Run public contact signup and contact query tests.

### BUG-043: Contact import marks `maps.seen` before persisting, falsely skipping later valid rows in the same batch when an earlier row errors

- **Severity:** Medium
- **Location:** `apps/worker/src/organization/contactImportStore/batch.ts:387-428` (`applyBatchRow`)
- **Problem:** `applyBatchRow` calls `maps.seen.add(key)` before attempting
  `createImportedContact`/`updateMatchedContact`. If Row 1 fails with `ContactStoreError`, `key`
  remains in `maps.seen`, causing a subsequent valid Row 2 with the same email/phone in the same
  batch to be falsely skipped as an in-file duplicate even though Row 1 was never imported.
- **Evidence:** `apps/worker/src/organization/contactImportStore/batch.ts:396-422`.
- **Fix Plan:**
  1. Move `if (key !== null) maps.seen.add(key);` inside the `try` block after the contact
     create/update succeeds.
  2. Add a regression test with an invalid Row 1 and a valid Row 2 sharing an email in the same
     batch, verifying Row 2 is imported.
- **Verification:** Run contact import batch tests.

### BUG-044: Ticket-buyer audience overflow clobbers service overflow count and silently truncates marketing sends > 10,000 rows

- **Severity:** Medium
- **Location:** `apps/worker/src/organization/communicationStore/audience.ts:253-311`
  (`readTicketBuyerSelections`, `readCommerceSelections`)
- **Problem:** In `readTicketBuyerSelections`,
  `if (ticketRows.length > AUDIENCE_COMMERCE_LIMIT) ticketBuyerPurchasesOverLimit = 1` overwrites
  the exact `ticketBuyerServiceOverflow` count with `1`, and returns `audienceOverLimit: false` even
  for marketing sends (which `readCommerceSelections` also ignores). Because `sendOperationSchema`
  only blocks on `ticketBuyerPurchasesOverLimit` in `ticket_service` mode, marketing campaigns
  targeting >10,000 ticket purchases silently truncate instead of failing with `audienceOverLimit`.
- **Evidence:** `apps/worker/src/organization/communicationStore/audience.ts:270,279-285,306-310`.
- **Fix Plan:**
  1. In `readTicketBuyerSelections`, preserve
     `Math.max(ticketBuyerPurchasesOverLimit, overLimit ? 1 : 0)` for `isTicketService`, and return
     `audienceOverLimit: !isTicketService && overLimit`.
  2. In `readCommerceSelections`, OR `ticketBuyerSelections.audienceOverLimit` into the returned
     `audienceOverLimit`.
  3. Add unit tests for >10,000 ticket purchases in both `ticket_service` and `marketing` modes.
- **Verification:** Run communication audience selection tests.

### BUG-045: `listProfileDeliveriesFromStore` and `queryCommunicationHistoryFromStore` can exceed Zod schema max lengths and throw HTTP 500

- **Severity:** Medium
- **Location:** `apps/worker/src/organization/communicationStore/deliveryQueries.ts:60-104`
  (`listProfileDeliveriesFromStore`),
  `apps/worker/src/organization/communicationStore/historyQueries.ts:184,291-295` (`mapHistoryRow`,
  `queryCommunicationHistoryFromStore`)
- **Problem:** Two communication read queries return unbounded strings that exceed their response
  Zod schemas:
  1. `listProfileDeliveriesFromStore` returns raw `subject` (stored up to 1,000 chars),
     `failureDetail` (stored up to 4,000 chars), and `providerReason`, whereas
     `organizationProfileDeliveriesResponseSchema` enforces `max(300)`, `max(2_000)`, and
     `max(500)`.
  2. `queryCommunicationHistoryFromStore` expands `{eventTitle}` / `{eventType}` in SQL `REPLACE`,
     which can push a <=300-char template subject past 300 chars and fail
     `communicationMessageSchema.parse` in `mapHistoryRow`.
- **Evidence:** `deliveryQueries.ts:88-100` (contrast `buildDeliveryIssue` at lines 298–302 which
  slices them); `historyQueries.ts:184,291-295`.
- **Fix Plan:**
  1. In `listProfileDeliveriesFromStore`, slice `subject` to 300, `failureDetail` to 2,000, and
     `providerReason` to 500 characters.
  2. In `queryCommunicationHistoryFromStore`/`mapHistoryRow`, bound expanded `subject` to 300
     characters (`slice(0, 300)` without splitting surrogate pairs).
  3. Add regression tests with 300-char subjects containing `{eventTitle}` and 4,000-char
     `failureDetail`.
- **Verification:** Run communication history and profile deliveries integration tests.

### BUG-046: `listMemberBulletinsFromStore` ignores `event_promotion_json` and `automation_json` when resolving `eventId`

- **Severity:** Medium
- **Location:**
  `apps/worker/src/organization/communicationStore/bulletinAndScheduleQueries.ts:145-204`
  (`listMemberBulletinsFromStore`)
- **Problem:** `listMemberBulletinsFromStore` only reads `eventId` from `audience_json`, ignoring
  `event_promotion_json.eventId` and `automation_json.eventId`. Member bulletins for event-promotion
  or automated event messages therefore receive `eventId = null` and render raw
  `{eventTitle}`/`{eventDate}` placeholders or `"RSVP link unavailable"` /
  `"Practice player unavailable"`.
- **Evidence:**
  `apps/worker/src/organization/communicationStore/bulletinAndScheduleQueries.ts:147-183` (contrast
  `COMMUNICATION_MESSAGE_EVENT_ID_SQL` in `renderedSubject.ts:21-26`).
- **Fix Plan:**
  1. Select `${COMMUNICATION_MESSAGE_EVENT_ID_SQL} AS eventId` in `listMemberBulletinsFromStore` and
     pass it to `eventCommunicationContext` and link rendering.
  2. Add a regression test verifying an event-promotion bulletin renders event placeholders and
     RSVP/player links.
- **Verification:** Run member bulletin tests.

### BUG-047: `upcoming.ts` uses a 24h window instead of `TICKET_REMINDER_LEAD_MS` (36h) for ticket reminders and omits `"Other"` event RSVP follow-ups

- **Severity:** Low
- **Location:** `apps/worker/src/organization/communicationStore/upcoming.ts:57-61,242-255`
  (`upcomingTicketReminderMessages`, `upcomingCommunications`)
- **Problem:**
  1. `upcomingTicketReminderMessages` queries `starts_at <= horizon + 24h` instead of
     `TICKET_REMINDER_LEAD_MS` (36h), creating a 12-hour blind spot where due ticket reminders
     disappear from the schedule preview.
  2. `upcomingCommunications` only calls `rsvpFollowUpSchedule` for `type === "Performance"`,
     omitting `"Other"` events with
     `other_event_rsvp_mode = 'response_requested' AND rsvp_follow_up_mode = 'enabled'` (which
     `schedulerDueJobs.ts:232-246` does schedule).
- **Evidence:** `apps/worker/src/organization/communicationStore/upcoming.ts:57-61,242-255`.
- **Fix Plan:**
  1. Use `TICKET_REMINDER_LEAD_MS` in `upcomingTicketReminderMessages`.
  2. Select `other_event_rsvp_mode` in `upcomingCommunications` and project `rsvpFollowUpSchedule`
     for eligible `"Other"` events.
  3. Add unit tests covering a performance 30h past horizon and an `"Other"` event with RSVP
     follow-up enabled.
- **Verification:** Run communication schedule preview tests.

### BUG-048: `music_track_import_cleanup` outbox `job_id` vs `sessionId` mismatch breaks 100% of track-import cleanup jobs

- **Severity:** Critical
- **Location:**
  `apps/worker/src/organization/music/trackImportStore/cleanup.ts:87-95,198-211,555-566`,
  `apps/worker/src/jobs/deliveries/musicTrackImportCleanup.ts:121-126`
  (`drainMusicTrackImportCleanup`)
- **Problem:** Every `music_track_import_cleanup` outbox row sets `job_id = crypto.randomUUID()` and
  encodes `session.id` only in `idempotency_key`
  (`music-track-import-cleanup:<orgId>:<sessionId>:round:<round>`). `drainMusicTrackImportCleanup`
  passes `sessionId: job.jobId` (the random UUID) to `claimMusicTrackImportCleanupBatch`, which
  queries `music_track_import_sessions WHERE id = ?`, always fails with `session_not_found`, and
  dead-letters every cleanup job—permanently leaking abandoned/discarded/expired track import files
  in R2.
- **Evidence:** `cleanup.ts:88-95` inserts `crypto.randomUUID()` as `job_id`;
  `musicTrackImportCleanup.ts:121-126` passes `sessionId: job.jobId`.
- **Fix Plan:**
  1. In `apps/worker/src/jobs/deliveries/musicTrackImportCleanup.ts`, extract and validate
     `sessionId` from `job.idempotencyKey`
     (`music-track-import-cleanup:<orgId>:<sessionId>:round:<round>`) instead of using `job.jobId`
     (since `scheduled_job_outbox.job_id` is a `PRIMARY KEY` and cannot repeat across cleanup
     rounds).
  2. Add an end-to-end integration test discarding a track-import session, dispatching the outbox
     job through the queue consumer, and verifying the R2 object is deleted and the session reaches
     `cleaned`.
- **Verification:** Run music track import cleanup queue integration tests.

### BUG-049: `mergeGenres` does not enforce the 100-genre registry cap and can reset all music library settings to defaults

- **Severity:** High
- **Location:** `apps/worker/src/organization/music/genres.ts:142-160` (`mergeGenres`)
- **Problem:** When `settings.genres` already has 100 entries and a piece has an unregistered genre
  `"Gospel"`, calling `merge_genres` with `sourceLabels: ["Gospel"]` and a new `targetLabel` writes
  a 101-element array to `organization_metadata.music_genres_json`. On every subsequent read,
  `storedMusicLibrarySettings` fails `organizationMusicLibrarySettingsRequestSchema.parse`
  (`.max(100)`) and silently falls back to `defaultMusicLibrarySettings`, wiping the Organization's
  configured genres and library settings from reads.
- **Evidence:** `apps/worker/src/organization/music/genres.ts:146-157`: computes `nextGenres`
  without checking `nextGenres.length > 100` (contrast `batchAddGenres` at lines 213–218).
- **Fix Plan:**
  1. Compute `nextGenres` before `transactionSync` in `mergeGenres` and return
     `400 music_genre_limit_exceeded` if `nextGenres.length > 100`.
  2. Add a regression test in `apps/worker/src/organization/music/` with 100 registered genres
     merging an unregistered genre into a new target label.
- **Verification:** Run music genres unit/integration tests.

### BUG-050: `notificationInboxStore` cursor pagination splits ISO timestamps on the first colon, skipping notifications in the same UTC hour

- **Severity:** High
- **Location:** `apps/worker/src/organization/notificationInboxStore.ts:40-56` (`parseCursor`,
  `encodeCursor`)
- **Problem:** `encodeCursor` builds `${createdAt}:${id}` where `createdAt` is ISO-8601
  (`2026-04-01T12:34:56.789Z`). `parseCursor` uses `raw.indexOf(":")` instead of
  `raw.lastIndexOf(":")`, splitting between hour and minute (`createdAt = "2026-04-01T12"`,
  `id = "34:56.789Z:<uuid>"`). Page 2+ SQL pagination
  `(created_at < ? OR (created_at = ? AND id < ?))` then skips every remaining notification in that
  UTC hour.
- **Evidence:** `apps/worker/src/organization/notificationInboxStore.ts:42-48`:
  `const separatorIndex = raw.indexOf(":");`.
- **Fix Plan:**
  1. Change `raw.indexOf(":")` to `raw.lastIndexOf(":")` in `parseCursor`.
  2. Add a pagination test with >1 page of notifications created within the same UTC hour and assert
     every notification is returned in order with no gaps.
- **Verification:** Run notification inbox store pagination tests.

### BUG-051: Historical Stripe fee backfill never records derived bookkeeping processor-fee entries

- **Severity:** High
- **Location:**
  `apps/worker/src/organization/stripePaymentReconciliationStore.ts:636-642,725-734,803-811`
  (`applyFeeBackfill`, `applyHistoricalStripeReconciliationInStore`)
- **Problem:** `existingAttempts` queries `payment_attempts` without selecting
  `provider_payment_id AS providerPaymentId`. Inside `applyFeeBackfill`,
  `firstAttempt?.providerPaymentId` is always `undefined`, so `recordDerivedProcessorFeeInStore` is
  never called during historical Stripe fee reconciliation.
- **Evidence:** `apps/worker/src/organization/stripePaymentReconciliationStore.ts:725-734,803-811`.
- **Fix Plan:**
  1. Pass the resolved non-empty `providerPaymentId` (from `input.providerPaymentId` /
     `snapshot.providerPaymentId`) into `applyFeeBackfill` and pass it to
     `recordDerivedProcessorFeeInStore` (and select `provider_payment_id` in `existingAttempts` as
     fallback).
  2. Add a regression test running `applyHistoricalStripeReconciliationInStore` with `backfill_fee`
     (both standalone and with `mark_paid`) and asserting a derived processor-fee ledger entry is
     created.
- **Verification:** Run Stripe payment reconciliation and bookkeeping integration tests.

### BUG-052: Ticket wallet pass claim has no lease expiry, permanently locking out buyers after a transient failure

- **Severity:** High
- **Location:** `apps/worker/src/organization/ticketWalletStore.ts:9-74` (`claimTicketWalletPass`,
  `finishTicketWalletPass`)
- **Problem:** `claimTicketWalletPass` inserts `(purchase_id, event_id)` with
  `share_url = NULL, retry_after = NULL`. If the external wallet-pass HTTP call throws or the Worker
  terminates before `finishTicketWalletPass` runs, the row remains
  `share_url = NULL, retry_after = NULL` forever. Future retries evaluate
  `WHERE share_url IS NULL AND retry_after <= ?` (always false for `NULL`) and permanently return
  `{ state: "unavailable" }`.
- **Evidence:** `apps/worker/src/organization/ticketWalletStore.ts:24-31`:
  `INSERT INTO ticket_event_wallet_passes (purchase_id, event_id) VALUES (?, ?) ON CONFLICT ... DO UPDATE SET retry_after = NULL WHERE share_url IS NULL AND retry_after <= ?`.
- **Fix Plan:**
  1. Set a bounded claim lease `retry_after = Date.now() + 60_000` on both `INSERT` and
     `ON CONFLICT DO UPDATE` in `claimTicketWalletPass`, and update `finishTicketWalletPass` so it
     finalizes any row where `share_url IS NULL`.
  2. Add a regression test claiming a wallet pass without calling `finishTicketWalletPass`,
     advancing time past the lease, and verifying a retry re-claims and completes.
- **Verification:** Run ticket wallet store tests.

### BUG-053: Refunds fail with `404` for ticket orders, donations, or dues older than the 500 most recent records

- **Severity:** High
- **Location:** `apps/worker/src/organization/organizationTicketing.ts:768-796`
  (`refundFakeTicketPurchase`), `apps/worker/src/organization/organizationDonations.ts:602-649`
  (`refundOrganizationDonation`),
  `apps/worker/src/organization/organizationSeasons.ts:485-525,668-674` (`refundDues`,
  `markOrganizationDuesPaidInCash`)
- **Problem:** These refund and cash-payment helpers load the full list
  (`listOrganizationTicketOrders`, `listOrganizationDonations`, `listDues` — each capped at
  `ORDER BY created_at DESC LIMIT 500`) and search with `.find(({ id }) => id === targetId)`. Once
  an Organization has >500 records, refunding any older ticket purchase, donation, or dues entry
  fails with `404`.
- **Evidence:** `organizationTicketing.ts:774`, `organizationDonations.ts:608`,
  `organizationSeasons.ts:490`.
- **Fix Plan:**
  1. Replace list-and-find with direct single-record lookups by ID
     (`/internal/ticketing/purchase?purchaseId=...`, existing `readOrganizationDonationById`, and a
     single-record dues lookup RPC).
  2. Add tests verifying refunds succeed for a record outside the newest 500 rows.
- **Verification:** Run ticketing, donation, and dues refund integration tests.

### BUG-054: Batch folder-number updates can create duplicate folder numbers in the same Performance

- **Severity:** High
- **Location:** `apps/worker/src/organization/musicFolderReport/mutations.ts:82-110`
  (`updateMusicFolderNumbersInStore`)
- **Problem:** When a batch submits `A -> "20"` and `B` (currently `"20"`) `-> "30"` where `"30"`
  conflicts with `C`, `B`'s `"20"` was already removed from `owners` before conflict checking. `B`
  is skipped (keeping `"20"`) while `A` is applied with `"20"`, creating duplicate folder `"20"` in
  the same Performance.
- **Evidence:** `apps/worker/src/organization/musicFolderReport/mutations.ts:87-109`.
- **Fix Plan:**
  1. Run conflict resolution in a fixed-point loop: whenever any candidate is marked conflicted (so
     it retains its current folder number), re-insert its current
     `eventId:normalizedCurrentFolderNumber` into `owners` and re-evaluate remaining candidates
     until convergence.
  2. Add a regression test for the `A -> "20", B("20") -> "30"` chain conflict.
- **Verification:** Run music folder report mutation tests.

### BUG-055: Deleting or reparenting a movement leaves stale IDs in parent's `movement_order_json`, breaking future updates on the parent

- **Severity:** High
- **Location:** `apps/worker/src/organization/music/crud.ts:94-217` (`writePiece`, `deletePiece`),
  `apps/worker/src/organization/music/bulk.ts:103-160` (`bulkDeletePieces`)
- **Problem:** Deleting a child movement or changing its `parentId` does not prune its ID from the
  former parent's `movement_order_json`. Subsequent `bulkUpdatePieces` or `writePiece` updates on
  the parent fail `validateMovementOrder` with `409 music_movement_order_invalid`.
- **Evidence:** `crud.ts:132-155,199-215` and `bulk.ts:141-157` never update the parent's
  `movement_order_json`; `validation.ts:121-143` requires every ID in `movementOrder` to still be a
  child of `parent_id`.
- **Fix Plan:**
  1. Inside the transactions of `deletePiece`, `bulkDeletePieces`, and `writePiece` (when
     `existing.parentId && existing.parentId !== piece.parentId`), remove the deleted/detached child
     IDs from the old parent's `movement_order_json`.
  2. Add regression tests deleting and reparenting a movement, then updating the parent via both
     `writePiece` and `bulkUpdatePieces`.
- **Verification:** Run music CRUD and bulk update tests.

### BUG-056: `commitMusicTrackImportInStore` aborts chunked commits on deleted pieces and yields across `await sha256Hex` allowing concurrent `discard`/`commit` corruption

- **Severity:** High
- **Location:** `apps/worker/src/organization/music/trackImportStore/commit.ts:120,310-403`
  (`commitChunkItem`, `commitMusicTrackImportInStore`)
- **Problem:**
  1. If a target piece in chunk 2+ was deleted after session creation, `readPieceSlots` throws,
     aborting the commit after chunk 1 already committed, leaving no receipt and blocking retries.
  2. `await sha256Hex(...)` (line 326) yields the DO event loop between chunk commits and the final
     state/receipt transaction, so a concurrent `discard` can be overwritten back to
     `'partial'`/`'completed'`, or a concurrent identical `commit` can observe already-attached
     items and write a corrupt all-`skipped` receipt.
- **Evidence:** `commit.ts:120,326,375`.
- **Fix Plan:**
  1. In `commitChunkItem`, handle a missing piece by marking the item failed instead of throwing.
  2. Avoid yielding between chunk commits and state finalization (or re-read `session.state` inside
     the final `transactionSync` and guard `WHERE id = ? AND state IN ('active', 'partial')`).
  3. Add regression tests for a mid-session deleted piece and a concurrent discard during commit.
- **Verification:** Run music track import commit tests.

### BUG-057: Compliance reminder advancement causes catch-up email storms, and unchanged `nextDueDate` resets `next_reminder_at`

- **Severity:** Medium
- **Location:** `apps/worker/src/organization/complianceStore.ts:607-653,835-854`
  (`applyComplianceUpdate`, `advanceComplianceReminder`)
- **Problem:**
  1. When `next_reminder_at` is multiple intervals in the past (e.g., task re-enabled after a
     month), `advanceComplianceReminder` advances by only one `intervalDays` from `fromReminderAt`,
     leaving `next_reminder_at` still in the past and firing back-to-back reminder emails on every
     hourly tick until it catches up.
  2. In `applyComplianceUpdate`, sending an unchanged `nextDueDate` in an update payload triggers
     `update.nextDueDate === undefined ? null : "reset"` and wipes `next_reminder_at = NULL`,
     causing an immediate duplicate reminder email.
- **Evidence:** `complianceStore.ts:625-645,848-853`.
- **Fix Plan:**
  1. In `advanceComplianceReminder`, advance `nextReminderAt` in `intervalDays` increments until
     strictly `> occurredAt`.
  2. In `applyComplianceUpdate`, only reset `next_reminder_at` when
     `update.nextDueDate !== undefined && update.nextDueDate !== existing.next_due_date`.
  3. Add regression tests for both scenarios in the compliance store test suite.
- **Verification:** Run compliance reminder scheduling tests.

### BUG-058: Dangling `contact_id` on `ticket_purchases` / `donations` is never repaired and silently skips Contact List enrollment

- **Severity:** Medium
- **Location:** `apps/worker/src/organization/commerceContacts.ts:328-395`
  (`linkPaidTicketPurchaseContact`, `linkPaidDonationContact`),
  `apps/worker/src/organization/commerceContactLists.ts:515-645`
- **Problem:** When a paid `ticket_purchases` or `donations` row has a non-null `contact_id`
  pointing to a deleted Contact, `linkPaidTicketPurchaseContact` / `linkPaidDonationContact`
  resolves a replacement `contactId` but updates `WHERE id = ? AND contact_id IS NULL` (0 rows
  updated). Subsequent `syncPaid*ContactLists` re-reads the still-dangling `contact_id` and silently
  skips Contact List enrollment. The migration backfills in `commerceContactLists.ts` have the same
  `contact_id IS NULL` gate.
- **Evidence:** `commerceContacts.ts:333-352,368-387`.
- **Fix Plan:**
  1. When `row.contactId !== null` (and verified missing via `!contactExists`), update
     `WHERE id = ? AND contact_id = ?` with `row.contactId` (and similarly in
     `commerceContactLists.ts` whenever `row.contactId !== contactId`).
  2. Add a regression test with a dangling `contact_id` on a paid purchase and donation verifying
     the replacement contact is saved and enrolled in commerce lists.
- **Verification:** Run commerce contact linking and contact-list backfill tests.

### BUG-059: `syncOrganizationEmailDomainRegistry` deletes an Organization's existing D1 domain row before claiming the new domain

- **Severity:** Medium
- **Location:** `apps/worker/src/organization/emailDomainRegistry.ts:191-220`
  (`syncOrganizationEmailDomainRegistry`)
- **Problem:** `syncOrganizationEmailDomainRegistry` runs `deleteStaleRegistryRows` before
  `upsertRegistryRow`. If claiming the new domain fails (e.g., concurrent `UNIQUE` collision with
  another Organization or transient D1 error), the Organization's previous active domain row has
  already been deleted from D1 `organization_email_domains`. Also, checking `if (!rawDomain)` before
  `normalizeRegistryDomain` lets `"."` pass as `domain = ""`.
- **Evidence:** `emailDomainRegistry.ts:196-219`.
- **Fix Plan:**
  1. Normalize `domain` before the empty check, call `upsertRegistryRow` first, and only call
     `deleteStaleRegistryRows` when `upsertRegistryRow` returns `ok: true`.
  2. Add a regression test where `upsertRegistryRow` fails with a conflict while switching domains,
     verifying the old domain row remains intact.
- **Verification:** Run email domain registry tests.

### BUG-060: Unsettled attempts on `"completed"` track-import sessions are ignored by cleanup, and superseded R2 objects are orphaned on successful retry

- **Severity:** Medium
- **Location:** `apps/worker/src/organization/music/trackImportStore/commit.ts:360-388`,
  `apps/worker/src/organization/music/trackImportStore/cleanup.ts:140-182,268,337-345`,
  `apps/worker/src/organization/music/trackImportStore/shared.ts:116-120`,
  `apps/worker/src/organization/music/trackImportUpload.ts:190-204`
- **Problem:**
  1. When a session transitions to `state = 'completed'` with earlier failed/expired attempts still
     unsettled, `commitMusicTrackImportInStore` sets `next_cleanup_due_at = input.now`, but
     `prepareMusicTrackImportCleanupSweepInStore` and `CLEANUP_ELIGIBLE_STATES` exclude
     `'completed'`, so those attempts are never reclaimed.
  2. When a stale upload attempt is recycled by `recycleStaleAttempts`, its `private_files` row is
     deleted immediately; if the retry succeeds, `uploadMusicTrackImportFile` never deletes
     `claim.superseded.storageKey` from R2, and later cleanup marks the attempt `'reclaimed'`
     without deleting the R2 object because the `private_files` row is gone.
- **Evidence:** `commit.ts:369-386`, `cleanup.ts:176-179,337-345`, `trackImportUpload.ts:190-204`.
- **Fix Plan:**
  1. Include `'completed'` sessions with `next_cleanup_due_at IS NOT NULL` in cleanup sweep/claim
     (preserving `state = 'completed'` and clearing `next_cleanup_due_at = NULL` once done).
  2. Delete `claim.superseded.storageKey` on the success path in `uploadMusicTrackImportFile` (or
     keep cleanup deleting the R2 object even when `private_files` is already absent).
  3. Add regression tests for both leak scenarios.
- **Verification:** Run music track import upload and cleanup tests.

### BUG-061: `importPieces` returns untruncated `changes[].title` (up to 500 chars) violating `max(200)` schema, and blocks non-genre updates when the 100-genre registry is full

- **Severity:** Medium
- **Location:** `apps/worker/src/organization/music/import.ts:360-380,465-470`
  (`classifyExistingRow`, `importPieces`)
- **Problem:**
  1. `organizationMusicPieceRequestSchema` allows 500-char titles, while
     `organizationMusicImportChangeSchema` caps `title` at 200 chars; updating a 201–500 char piece
     commits to SQLite and then throws `ZodError` in `importOrganizationMusicPieces`.
  2. `classifyExistingRow` runs `validateGenresForRow` even when `changedFields` does not include
     `"Genres"`, rejecting unrelated edits (e.g., `notes`) on a piece with an unregistered genre
     when the registry has 100 genres.
- **Evidence:** `import.ts:365-379,465-470`.
- **Fix Plan:**
  1. Widen `organizationMusicImportChangeSchema.shape.title` to `.max(500)` (or slice
     `changes[].title` to 200).
  2. Gate `validateGenresForRow` in `classifyExistingRow` on `changedFields.includes("Genres")`.
  3. Add regression tests for both cases.
- **Verification:** Run music CSV import tests.

### BUG-062: Public website document slug generation can crash with a `UNIQUE` constraint violation

- **Severity:** Medium
- **Location:** `apps/worker/src/organization/publicDocumentStore.ts:242-270`
  (`createPublicWebsiteDocumentInStore`)
- **Problem:** `createPublicWebsiteDocumentInStore` derives
  `suffix = (MAX(suffix) WHERE base = ?) + 1` without checking if the resulting `slug` is already
  taken by another `base` (e.g., `"Choir Handbook 2"` followed by two `"Choir Handbook"` uploads
  both yield `"choir-handbook-2"`), throwing an unhandled
  `UNIQUE constraint failed: public_website_document_slugs.slug` error.
- **Evidence:** `apps/worker/src/organization/publicDocumentStore.ts:245-269` (contrast
  `ticketSlugs.ts:36-42`).
- **Fix Plan:**
  1. Loop while `SELECT 1 FROM public_website_document_slugs WHERE slug = ?` matches, incrementing
     `suffix` until `slug` is globally unique.
  2. Add a regression test uploading `"Choir Handbook 2"` and two `"Choir Handbook"` documents.
- **Verification:** Run public website document store tests.

### BUG-063: Saving a subsequent setup step wipes `setup_state.organization_name` to `""`

- **Severity:** Medium
- **Location:** `apps/worker/src/organization/setupStore.ts:200-237,265-291` (`saveProgressUpdate`,
  `saveProgress`)
- **Problem:** `saveProgress` does not select `organization_name` from `setup_state`, and
  `saveProgressUpdate` unconditionally writes `organization_name = operation.data?.name ?? ""`.
  Advancing to step 2 (e.g., `"modules"` or `"theme"`) without resending `data.name` wipes
  `setup_state.organization_name` to `""` (and a non-string `data.name` can throw on SQLite bind).
- **Evidence:** `setupStore.ts:220-234,270-275`.
- **Fix Plan:**
  1. Select `organization_name AS organizationName` in `saveProgress`, and preserve
     `existing.organizationName` whenever `typeof operation.data?.name !== "string"`.
  2. Add a regression test saving step 1 with `name` and step 2 without `name`, asserting
     `organizationName` is preserved.
- **Verification:** Run setup store tests.

### BUG-064: Scheduler hourly catch-up loop spins every 1 second after a long alarm outage or open circuit breaker

- **Severity:** Medium
- **Location:** `apps/worker/src/organization/schedulerDueJobs.ts:649-656` (`createDueJobs`),
  `apps/worker/src/organization/scheduler.ts:257-267` (`scheduleNextAlarm`)
- **Problem:** When `scheduler_state.next_due_at` falls `N` hours behind `now` (e.g., after a
  circuit breaker pause or DO outage), `createDueJobs` advances `next_due_at` by only `+ 1 hour`,
  leaving it in the past. `scheduleNextAlarm` clamps to `now + 1_000 ms`, firing the full hourly
  maintenance alarm and enqueuing `stale_checkout_cleanup` every 1 second for `N` consecutive ticks.
- **Evidence:** `schedulerDueJobs.ts:649-656`:
  `new Date(schedulerDueAt.getTime() + SCHEDULER_INTERVAL_MS).toISOString()`.
- **Fix Plan:**
  1. Advance `next_due_at` to
     `new Date(Math.max(schedulerDueAt.getTime(), now.getTime()) + SCHEDULER_INTERVAL_MS).toISOString()`
     (or `nextSchedulerDue(now)`).
  2. Add a regression test where `next_due_at` is 10 hours in the past, verifying one alarm run
     advances `next_due_at` to `now + 1h` without spinning.
- **Verification:** Run scheduler unit/integration tests.

### BUG-065: Cross-tenant TOCTOU race in `upsertStripeAccountOrganization` lets another Organization overwrite connected-account status

- **Severity:** High
- **Location:** `apps/worker/src/payments/stripeRouting.ts:16-39`
  (`upsertStripeAccountOrganization`)
- **Problem:** Two concurrent calls for the same `accountId` from different Organizations both
  observe `existing === null` on the pre-check `SELECT`. The second call's
  `INSERT ... ON CONFLICT(account_id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at`
  has no `WHERE stripe_connected_accounts.organization_id = excluded.organization_id` guard, so it
  silently succeeds without throwing `stripe_account_organization_conflict` and overwrites the first
  Organization's row.
- **Evidence:** `apps/worker/src/payments/stripeRouting.ts:27-38`: unconditional
  `ON CONFLICT(account_id) DO UPDATE`.
- **Fix Plan:**
  1. Add `WHERE stripe_connected_accounts.organization_id = excluded.organization_id` to the
     `ON CONFLICT(account_id) DO UPDATE` clause and throw
     `new Error("stripe_account_organization_conflict")` if `result.meta.changes === 0`.
  2. Add a unit test simulating an existing row owned by `orgA` and verifying
     `upsertStripeAccountOrganization` for `orgB` throws `stripe_account_organization_conflict`
     without modifying `orgA`'s status.
- **Verification:** Run Stripe routing tests.

### BUG-066: `retrieveStripeCheckoutSession` throws uncaught `ZodError` when Stripe returns `url: null` on completed/expired sessions

- **Severity:** High
- **Location:** `apps/worker/src/payments/stripeCheckout.ts:6-9,113-125`
  (`stripeCheckoutSessionSchema`, `retrieveStripeCheckoutSession`)
- **Problem:** Stripe returns `url: null` for any Checkout Session whose status is `"complete"` or
  `"expired"`. `retrieveStripeCheckoutSession` calls `stripeCheckoutSessionSchema.parse(...)` where
  `url: z.url()`, throwing an uncaught `ZodError` instead of a typed `StripeCheckoutError`. When a
  member retries a pending dues checkout (`organizationSeasons.ts:322`, which does not catch
  `ZodError`), the request crashes with HTTP 500.
- **Evidence:** `apps/worker/src/payments/stripeCheckout.ts:6-9,113-125`.
- **Fix Plan:**
  1. Use `safeParse` in `retrieveStripeCheckoutSession` (and `createStripeCheckoutSession`),
     throwing
     `new StripeCheckoutError("Stripe Checkout session is no longer open.", 409, "stripe_checkout_session_unavailable")`
     when `url` is null/missing.
  2. Add a unit test returning `{ id: "cs_test_1", url: null }` from Stripe and verifying
     `StripeCheckoutError` is thrown.
- **Verification:** Run Stripe checkout unit tests and dues checkout retry tests.

### BUG-067: Dispute webhooks record the Dispute ID (`dp_...`) as `providerPaymentId` instead of `object.charge`

- **Severity:** Medium
- **Location:** `apps/worker/src/payments/stripeWebhookV1.ts:627-630` (`prepareWebhookContext`)
- **Problem:** For `charge.dispute.*` webhooks where `object.payment_intent` is null/omitted,
  `event.type.startsWith("charge.")` matches and falls back to `objectString(object, "id")` (the
  Dispute ID `dp_...`) instead of `objectString(object, "charge")` (`ch_...`), breaking payment
  correlation in `payment_disputes`.
- **Evidence:** `apps/worker/src/payments/stripeWebhookV1.ts:628-630`.
- **Fix Plan:**
  1. Check `event.type.startsWith("charge.dispute.")` first and extract
     `objectString(object, "charge")` before falling back to `objectString(object, "id")` for other
     `charge.*` events.
  2. Add a webhook test for `charge.dispute.created` without `payment_intent` asserting
     `providerPaymentId === "ch_..."`.
- **Verification:** Run Stripe webhook V1 tests.

### BUG-068: Unvalidated `paymentType` on `charge.dispute.*` causes DO `400` mapped to infinite `503` webhook retry loop

- **Severity:** Medium
- **Location:** `apps/worker/src/payments/stripeWebhookV1.ts:499-506,720-733` (`handleDispute`,
  `dispatchPreparedWebhook`)
- **Problem:** If a connected account receives a `charge.dispute.*` event whose metadata has a
  `payment_type` outside `["ticket", "bundle", "donation", "dues", "unknown"]` (e.g., an external
  charge), `dispatchPreparedWebhook` passes it verbatim to `record_payment_dispute`, which fails Zod
  validation with `400`. `handleDispute` maps any non-404 status to `503`, causing Stripe to retry
  indefinitely.
- **Evidence:** `apps/worker/src/payments/stripeWebhookV1.ts:499-505,720-724` vs
  `paymentDisputeStore.ts:9`.
- **Fix Plan:**
  1. Normalize `paymentType` to
     `paymentTarget(prepared.paymentType) !== null ? prepared.paymentType : "unknown"` before
     calling `handleDispute`.
  2. Add a webhook test with `metadata.payment_type = "merch"` on `charge.dispute.created`,
     asserting HTTP 200 with `paymentType = "unknown"`.
- **Verification:** Run Stripe dispute webhook tests.

### BUG-069: Stripe V2 webhook secret resolution fails when `STRIPE_WEBHOOK_SECRET` is unset or `STRIPE_V2_EVENT_DESTINATION_SECRET` is empty

- **Severity:** Medium
- **Location:** `apps/worker/src/payments/stripeWebhookHandler.ts:38-51` (`handleStripeWebhook`),
  `apps/worker/src/payments/stripeWebhookV2.ts:207-211` (`dispatchStripeV2Webhook`)
- **Problem:**
  1. `handleStripeWebhook` checks `STRIPE_WEBHOOK_SECRET` before reading `rawBody` and checking
     `isV2EventPayload(rawBody)`. When only `STRIPE_V2_EVENT_DESTINATION_SECRET` is configured, V2
     webhooks are rejected with `503` (or bypass verification in local fake mode) before
     `dispatchStripeV2Webhook` runs.
  2. In `dispatchStripeV2Webhook`,
     `(STRIPE_V2_EVENT_DESTINATION_SECRET ?? STRIPE_WEBHOOK_SECRET ?? "").trim()` does not fall back
     to `STRIPE_WEBHOOK_SECRET` when `STRIPE_V2_EVENT_DESTINATION_SECRET` is `""` or whitespace.
- **Evidence:** `stripeWebhookHandler.ts:38-51`, `stripeWebhookV2.ts:207-211`.
- **Fix Plan:**
  1. In `handleStripeWebhook`, read `rawBody` first, route V2 payloads to
     `dispatchStripeV2Webhook(context, rawBody)`, and run `checkWebhookSecretConfigured` for V1
     payloads only.
  2. In `dispatchStripeV2Webhook`, use
     `context.env.STRIPE_V2_EVENT_DESTINATION_SECRET?.trim() || context.env.STRIPE_WEBHOOK_SECRET?.trim() || ""`.
  3. Add tests for V2 delivery with only `STRIPE_V2_EVENT_DESTINATION_SECRET` set and with
     `STRIPE_V2_EVENT_DESTINATION_SECRET: "  "` + `STRIPE_WEBHOOK_SECRET` set.
- **Verification:** Run Stripe webhook V2 tests.

### BUG-070: `stripeV2EventSchema` rejects valid non-account V2 events with HTTP `400` instead of ignoring them with HTTP `200`

- **Severity:** Medium
- **Location:** `apps/worker/src/payments/stripeWebhook.ts:34-40` (`stripeV2EventSchema`),
  `apps/worker/src/payments/stripeWebhookV2.ts:183-186,222-230` (`parseVerifiedV2Event`,
  `dispatchStripeV2Webhook`)
- **Problem:** `stripeV2EventSchema` requires `related_object.id` to match `/^acct_[A-Za-z0-9]+$/`.
  Any signed V2 event for a non-account object (e.g., `billing.meter`) fails schema parsing and
  returns HTTP `400` instead of `200 { ignored: true }`, triggering repeated Stripe retries.
- **Evidence:** `stripeWebhook.ts:34-40` vs `stripeWebhookV2.ts:222-230`.
- **Fix Plan:**
  1. Relax `related_object.id` in `stripeV2EventSchema` to `z.string().min(1).max(256)` and check
     `/^acct_[A-Za-z0-9]+$/` in `dispatchStripeV2Webhook` before treating it as an account ID
     (returning `200 { ignored: true, reason: "irrelevant_event_type" }` otherwise).
  2. Add a V2 webhook test with a non-`acct_` `related_object.id` asserting HTTP 200
     `{ ignored: true }`.
- **Verification:** Run Stripe webhook V2 tests.

### BUG-071: `selectRefundCompletedAt` reports a completion timestamp from failed/canceled/pending refunds when no refund succeeded

- **Severity:** Medium
- **Location:** `apps/worker/src/payments/stripeReconciliationSnapshots.ts:313-328`
  (`selectRefundCompletedAt`)
- **Problem:** When a charge has only `"failed"`, `"canceled"`, or `"pending"` refunds
  (`succeeded.length === 0`), `timingCandidates = succeeded.length > 0 ? succeeded : refunds` falls
  back to non-succeeded refunds and returns a non-null `refundCompletedAt`, misreporting refund
  timing in platform reconciliation and `applyHistoricalStripeReconciliationInStore`.
- **Evidence:** `apps/worker/src/payments/stripeReconciliationSnapshots.ts:321`:
  `const timingCandidates = succeeded.length > 0 ? succeeded : refunds;`.
- **Fix Plan:**
  1. Remove the fallback to `refunds` and select the latest timestamp from `succeeded` only
     (returning `null` when `succeeded.length === 0`).
  2. Add a unit test with only `"failed"` / `"canceled"` refunds asserting
     `refundCompletedAt === null`.
- **Verification:** Run Stripe reconciliation snapshot tests.

### BUG-072: DLQ terminal-state updates always fail/no-op for retried jobs due to stale `attempt: 1`

- **Severity:** High
- **Location:** `apps/worker/src/jobs/consumer.ts:263-271,325-370` (`createDeadLetterRecord`,
  `recordTerminalEventReminder`, `recordTerminalJob`),
  `apps/worker/src/organization/organizationStore/provision.ts:464-476` (`terminalJob`),
  `apps/worker/src/organization/schedulingStore.ts:681-686` (`recordEventReminderResult`)
- **Problem:** Jobs are enqueued to `JOBS_QUEUE` with static `{ attempt: 1 }` in the payload. After
  retrying on `JOBS_QUEUE`, `job_ledger.attempt` is `6`. When the message moves to `JOBS_DLQ`,
  `createDeadLetterRecord` parses `message.body` directly (`job.attempt === 1`), and
  `recordTerminalJob` / `recordTerminalEventReminder` post `attempt: 1`. Both `terminalJob`
  (`WHERE attempt <= ?`) and `recordEventReminderResult` (`ledger.attempt > parsed.data.attempt`)
  reject `1 < 6` as stale. `job_ledger.terminal_at`, `last_error_code`, `failTicketNotification`,
  and event-reminder terminal states are never written for any retried dead-lettered job, and
  `processDeadLetterBatch` acks the DLQ message anyway.
- **Evidence:** `consumer.ts:263-271,325-370`; `provision.ts:464-467`:
  `WHERE idempotency_key = ? AND job_id = ? AND attempt <= ? AND status != 'completed'`.
- **Fix Plan:**
  1. Remove the `attempt <= ?` upper-bound guard on DLQ terminal transitions in `terminalJob` (and
     for `status === "terminal"` in `recordEventReminderResult`), keeping the
     `idempotency_key = ? AND job_id = ? AND status != 'completed'` guard so a completed job can
     still never regress.
  2. Avoid acking the DLQ message if `/internal/jobs/terminal` fails with a transient error.
  3. Add a regression test failing a job on attempt 6, sending the original `attempt: 1` payload to
     the DLQ consumer, and asserting `job_ledger.terminal_at` and `last_error_code` are recorded.
- **Verification:** Run queue consumer and DLQ integration tests.

### BUG-073: Standalone `treasurer` recipients (`profileId: ""`) crash automated communication jobs with `ZodError`

- **Severity:** High
- **Location:** `apps/worker/src/jobs/deliveries/compliance.ts:130-156,297-313`,
  `apps/worker/src/jobs/deliveries/donorList.ts:42,74-94`,
  `apps/worker/src/jobs/deliveries/ticketCloseout.ts:79,128-151`,
  `apps/worker/src/jobs/deliveries/ticketWillCall.ts:42,74-94`
- **Problem:** Standalone `treasurer` members have `profileId = NULL` by D1 CHECK constraint.
  `collectAdministratorRecipient` (and `financialAlertRecipients` in `ticketSaleAlerts.ts:128-133`)
  adds them with `profileId: ""` and passes them to `queueAutomatedOrganizationCommunication`, which
  calls `issueSignedLink(..., { subjectId: recipient.profileId })` (`subjectId: z.string().min(1)`)
  and `/internal/communications/manage` (`profileId: z.uuid()`). Every Organization with a
  standalone treasurer hits a `ZodError` on compliance reminders, donor-list reminders, ticket
  closeout notices, and will-call notices—blocking delivery to _all_ recipients (including owners
  and admins).
- **Evidence:** `compliance.ts:134-152` pushes `{ email, name, phone: "", profileId: "" }`;
  `signedLinks.ts:41` enforces `subjectId: z.string().min(1).max(128).optional()`;
  `communicationStore/contracts.ts:52` enforces `profileId: z.uuid()`.
- **Fix Plan:**
  1. Separate profile-backed recipients from profileless standalone treasurers (or support an
     explicit non-profile recipient kind in `queueAutomatedOrganizationCommunication` and
     `communicationStore` that does not mint a profile-scoped unsubscribe link with
     `subjectId: ""`).
  2. Add regression tests for compliance, donor-list, ticket-closeout, and will-call jobs in an
     Organization with a standalone `treasurer` member alongside an owner.
- **Verification:** Run automated delivery job tests with a standalone `treasurer` member present.

### BUG-074: `prepareEmailProviderRoute` skips `routeMatchesInput` on concurrent race, leaking `providerMessageId` across recipients/organizations

- **Severity:** High
- **Location:** `apps/worker/src/communications/emailFeedback/routes.ts:59-65`
  (`prepareEmailProviderRoute`)
- **Problem:** When two concurrent sends attempt to reserve the same
  `(provider='cloudflare_email', sourceKind, sourceId)` for different recipients or Organizations,
  the loser enters the `catch` block, reads `raced = await readRoute(database, input)`, and returns
  `{ alreadyAccepted: true, providerMessageId: raced.providerMessageId }` without checking
  `routeMatchesInput(raced, input)` (unlike lines 33–38). The caller reports `sent` without emailing
  its recipient and leaks the other send's `providerMessageId`.
- **Evidence:** `apps/worker/src/communications/emailFeedback/routes.ts:59-65` omits
  `if (raced && !routeMatchesInput(raced, input)) throw ...`.
- **Fix Plan:**
  1. Add the `routeMatchesInput(raced, input)` check in the `catch` block before returning
     `{ alreadyAccepted: true, providerMessageId }`.
  2. Add a unit test simulating a `UNIQUE` conflict where `readRoute` returns a route for a
     different recipient/organization, asserting an error is thrown.
- **Verification:** Run email feedback route reservation tests.

### BUG-075: `drainMusicTrackImportCleanup` ignores `reclaimReadyFile` returning `false` on HTTP 409, permanently marking un-reclaimed files as reclaimed

- **Severity:** High
- **Location:** `apps/worker/src/jobs/deliveries/musicTrackImportCleanup.ts:60-64,118-137`
  (`reclaimReadyFile`, `drainMusicTrackImportCleanup`)
- **Problem:** When `/internal/files/reclaim` returns HTTP 409, `reclaimReadyFile` skips R2 deletion
  and returns `false` so the attempt will be re-evaluated on the next sweep.
  `drainMusicTrackImportCleanup` ignores the return value and unconditionally pushes
  `attempt.fileId` to `settled`, causing `completeMusicTrackImportCleanup` to mark it `'reclaimed'`
  and close the session without deleting the R2 object.
- **Evidence:** `musicTrackImportCleanup.ts:127-136`: `await reclaimReadyFile(...)` return value is
  discarded before `settled.push(attempt.fileId)`.
- **Fix Plan:**
  1. Check the boolean return value of `reclaimReadyFile` (and `reclaimPendingFile`) and only push
     to `settled` when `true`.
  2. Add a unit test returning HTTP 409 from `/internal/files/reclaim` and asserting
     `attempt.fileId` is not passed to `completeMusicTrackImportCleanup`.
- **Verification:** Run music track import cleanup delivery tests.

### BUG-076: `resolvePaymentIdsToReconcile` silently succeeds on non-OK DO responses and fails on orgs without Stripe before checking for work

- **Severity:** Medium
- **Location:** `apps/worker/src/jobs/deliveries/reconciliation.ts:12-14,50-66,133-138`
  (`resolvePaymentIdsToReconcile`, `deliverPaymentFeeReconciliationJob`)
- **Problem:**
  1. `resolvePaymentIdsToReconcile` never checks `unreconciledRes.ok`, and
     `unreconciledResponseSchema` makes `providerPaymentIds` optional. A
     `500 { code: "internal_error" }` response passes `safeParse` and returns `[]`, silently acking
     the job without reconciling anything.
  2. `deliverPaymentFeeReconciliationJob` resolves the Stripe connected account before checking if
     there are any unreconciled payments, causing orgs without Stripe configured to throw and
     dead-letter even with 0 work.
- **Evidence:** `reconciliation.ts:12-14,59-65,133-138`.
- **Fix Plan:**
  1. Make `providerPaymentIds` required in `unreconciledResponseSchema` and throw if
     `!unreconciledRes.ok || !parsed.success`.
  2. Fetch `paymentIds` before `resolveConnectedAccountId` and return early when
     `paymentIds.length === 0`.
  3. Add unit tests for a 500 DO response (throws/retries) and an org without Stripe with 0
     unreconciled payments (returns cleanly).
- **Verification:** Run payment fee reconciliation delivery tests.

### BUG-077: `FleetSchemaWorkflow` continuation creation is not retry-idempotent and can fail an in-progress run

- **Severity:** Medium
- **Location:** `apps/worker/src/workflows/FleetSchemaWorkflow.ts:53-68,142-182` (`run`,
  `prepareSegment`)
- **Problem:** `step.do("record progress and continue")` updates D1 and calls
  `FLEET_SCHEMA_WORKFLOW.createBatch([{ id: continuationId(runId, nextSegment), ... }])`. If
  `createBatch` succeeds but the step retries, the retry fails with an already-exists error; when
  retries exhaust, `run()`'s `catch` marks `fleet_schema_preparations.status = 'failed'`, causing
  the already-running continuation segment to fail when it tries to mark the run `'completed'`.
- **Evidence:** `FleetSchemaWorkflow.ts:157-180`.
- **Fix Plan:**
  1. Check whether `FLEET_SCHEMA_WORKFLOW.get(nextId)` already exists before calling `createBatch`
     (or treat an already-exists error for that exact deterministic `continuationId` as idempotent
     success, ideally in its own `step.do`).
  2. Add a workflow test replaying the continuation step after the next segment instance already
     exists.
- **Verification:** Run `FleetSchemaWorkflow` tests.

### BUG-078: Auto-linking runs after HTML-escaping in `plainTextToSafeEmailHtml`, corrupting `<https://...>` and quoted URLs

- **Severity:** Medium
- **Location:** `apps/worker/src/communications/inboundSanitizer.ts:133-147`
  (`plainTextToSafeEmailHtml`)
- **Problem:** `escapeEmailHtml` runs before URL regex matching, turning `<https://example.com>`
  into `&lt;https://example.com&gt;`. The URL regex `/\b(https?:\/\/[^\s<>"']+)/g` then captures
  `&gt;` (or `&quot;` / `&#39;`) inside `href`, producing broken links pointing to
  `https://example.com>`.
- **Evidence:** `inboundSanitizer.ts:135-140`.
- **Fix Plan:**
  1. Match URLs on the unescaped `paragraph.trim()` first, escaping non-URL slices and matched URLs
     separately when assembling the `<a>` tags.
  2. Add unit tests for `<https://example.com/path>`, `"https://example.com/path"`, and
     `'https://example.com/path'` in `inboundSanitizer.test.ts`.
- **Verification:** Run inbound sanitizer tests.

### BUG-079: Double-unescaping in `decodeBasicEntities` (`&amp;` replaced before other entities)

- **Severity:** Low
- **Location:** `apps/worker/src/communications/inboundSanitizer.ts:62-71` (`decodeBasicEntities`)
- **Problem:** `decodeBasicEntities` replaces `&amp;` with `&` before replacing `&lt;`, `&gt;`,
  `&quot;`, `&#39;`, and `&#x27;`, turning literal `&amp;lt;tag&amp;gt;` in HTML inbound emails into
  `<tag>` in the plain-text fallback.
- **Evidence:** `inboundSanitizer.ts:64-70`: `.replaceAll("&amp;", "&")` precedes
  `.replaceAll("&lt;", "<")`.
- **Fix Plan:**
  1. Replace with a single-pass regex `/&(?:nbsp|lt|gt|quot|#39|#x27|amp);/g` lookup (or move
     `&amp;` replacement last).
  2. Add a unit test asserting `&amp;lt;tag&amp;gt;` decodes to `&lt;tag&gt;`.
- **Verification:** Run inbound sanitizer tests.

### BUG-080: Post-sanitization `.slice()` in `sanitizeInboundHtml` can truncate mid-tag or leave tags unclosed

- **Severity:** Medium
- **Location:** `apps/worker/src/communications/inboundSanitizer.ts:125-128` (`sanitizeInboundHtml`)
- **Problem:** `sanitizeHtml(bounded, SANITIZE_OPTIONS).trim().slice(0, MAX_INBOUND_BODY_LENGTH)`
  can cut inside an HTML tag/attribute or leave `<table>`/`<div>` unclosed. Because
  `renderEmailDocument` injects `preRenderedBodyHtml` directly into the email wrapper,
  unclosed/truncated HTML corrupts the email layout and can swallow the unsubscribe footer.
- **Evidence:** `inboundSanitizer.ts:125-128`.
- **Fix Plan:**
  1. If `cleaned.length > MAX_INBOUND_BODY_LENGTH`, re-run
     `sanitizeHtml(cleaned.slice(0, MAX_INBOUND_BODY_LENGTH), SANITIZE_OPTIONS).trim()` so the HTML
     parser drops any incomplete trailing tag and closes open elements cleanly.
  2. Add a unit test with a >100,000-char HTML email containing nested tables/links asserting the
     output has balanced tags and no truncated tag fragment.
- **Verification:** Run inbound sanitizer tests.

### BUG-081: Tenant Organization Admins can trigger global Cloudflare WAF sync and read cross-tenant hostname counts via `/api/platform/maintenance/run`

- **Severity:** Critical
- **Location:** `apps/worker/src/routes/platformMaintenance.ts:26-119` (`registerRoutes` ->
  `POST /api/platform/maintenance/run`)
- **Problem:** `POST /api/platform/maintenance/run` only calls
  `authorizeCalendarRoute(context, true)` (single-tenant Organization Administrator/Owner), yet
  accepts `{ syncFirewall: true }` and invokes `reconcileCanonicalHostnameFirewall(context.env)`.
  Any single-tenant Organization admin can mutate the shared platform-wide Cloudflare WAF ruleset
  across all tenants and read the platform-wide `desiredHostnameCount`, bypassing the Platform
  Administrator + MFA + product-base host boundary enforced by `POST /api/platform/waf/sync`.
- **Evidence:** `apps/worker/src/routes/platformMaintenance.ts:27,61,106-119`.
- **Fix Plan:**
  1. Remove `syncFirewall` from `POST /api/platform/maintenance/run` (directing operators to
     `POST /api/platform/waf/sync`), or require verified Platform Administrator authorization
     (`authorizePlatformAdministratorSession`) whenever `syncFirewall === true` and return `403`
     otherwise.
  2. Add a regression test calling `POST /api/platform/maintenance/run` with
     `{ syncFirewall: true }` as a non-platform Organization admin and asserting `403` (or that
     firewall sync is rejected/not invoked).
- **Verification:** Run platform maintenance and WAF route authorization tests
  (`npm run check:routes`).

### BUG-082: `authorizeExportRoute` overwrites Organization Owner MFA `401` with Platform Admin `403`

- **Severity:** High
- **Location:** `apps/worker/src/routes/helpers/routeContracts.ts:670-715` (`authorizeExportRoute`)
- **Problem:** When an Organization has `mfa_required = 1` and a signed-in Owner (who is not a
  Platform Admin) calls an export endpoint without a fresh Organization MFA assertion,
  `authorizeOrganizationMember` returns `401 unauthorized`. `authorizeExportRoute` falls through to
  `authorizePlatformAdministratorSession` (which returns `403 forbidden`), and returns Platform
  Admin's `403` instead of the Owner's `401`, breaking the Organization MFA re-verification prompt.
- **Evidence:** `apps/worker/src/routes/helpers/routeContracts.ts:698-715`.
- **Fix Plan:**
  1. In the `!platform.ok` branch of `authorizeExportRoute`, if
     `!member.ok && member.error.code === "unauthorized"`, return
     `{ code: member.error.code, message: member.error.message, ok: false, status: 401 }` before
     falling back to `platform.error`.
  2. Add a regression test for an MFA-required Organization Owner without an MFA assertion calling
     an export endpoint and asserting HTTP `401`.
- **Verification:** Run export route authorization tests.

### BUG-083: Platform queue-settings endpoints bypass product-base host boundary and hardcode `-local` queue names

- **Severity:** High
- **Location:** `apps/worker/src/routes/platformOperations/queueSettings.ts:6-23`
  (`registerPlatformQueueSettingRoutes`)
- **Problem:** `GET /api/platform/queue-settings` and `POST /api/platform/queue-settings/generate`
  use `authorizePlatformRead` instead of `authorizePlatformAdministration`, allowing access from
  tenant/custom hostnames instead of restricting to the product-base host. Additionally, `GET`
  hardcodes `"choir-management-jobs-local"` and `"choir-management-jobs-dlq-local"` even in staging
  and production.
- **Evidence:** `apps/worker/src/routes/platformOperations/queueSettings.ts:6-23`.
- **Fix Plan:**
  1. Replace `authorizePlatformRead` with
     `authorizePlatformAdministration(context, new URL(context.req.url))` on both routes.
  2. Return `queue: context.env.JOBS_QUEUE_NAME` and `deadLetterQueue: context.env.JOBS_DLQ_NAME`.
  3. Add route tests asserting `404` on tenant hosts and dynamic queue names from `env`.
- **Verification:** Run platform operations route tests (`npm run check:routes`).

### BUG-084: Stripe reconciliation apply ignores `snapshotAt` when applying without explicit IDs

- **Severity:** High
- **Location:** `apps/worker/src/routes/platformOperations/reconciliation.ts:246-251`
  (`selectReconciliationApplyCandidates`)
- **Problem:** When a Platform Admin applies historical Stripe reconciliation without explicit
  `paymentAttemptIds`/`resourceIds`/`providerPaymentIds`, the fallback call to
  `listStripePaymentReconciliationCandidates` omits `snapshotAt: args.snapshotAt`, allowing payments
  created _after_ the preview snapshot cutoff to be mutated without having been previewed.
- **Evidence:** `apps/worker/src/routes/platformOperations/reconciliation.ts:246-251`.
- **Fix Plan:**
  1. Forward `snapshotAt: args.snapshotAt` in the unfiltered
     `listStripePaymentReconciliationCandidates` call.
  2. Add a regression test applying reconciliation with `snapshotAt` and verifying payments created
     after `snapshotAt` are excluded.
- **Verification:** Run platform Stripe reconciliation route tests.

### BUG-085: Platform public-domain routes reject valid non-UUID Organization IDs

- **Severity:** Medium
- **Location:** `apps/worker/src/routes/platformOperations/organizations.ts:86,135,200`
  (`registerPlatformOrganizationRoutes`)
- **Problem:** `GET/POST /api/platform/organizations/:organizationId/public-domains` and
  `DELETE .../public-domains/:domainId` validate `:organizationId` with `z.uuid()` instead of
  `organizationIdSchema` (`packages/contracts/src/primitives.ts`), rejecting valid non-UUID
  Organization IDs (such as seeded IDs like `"organization-fullstack"`) that all other platform
  endpoints accept.
- **Evidence:** `apps/worker/src/routes/platformOperations/organizations.ts:86,135,200`.
- **Fix Plan:**
  1. Replace `z.uuid().safeParse(context.req.param("organizationId"))` with
     `organizationIdSchema.safeParse(context.req.param("organizationId"))` in all three routes.
  2. Add a route test managing public domains for a non-UUID Organization ID.
- **Verification:** Run platform organization domain route tests.

### BUG-086: `ticketWallet` maps missing purchases to `503` instead of `404` and leaves `readTicketGift` outside `try/catch`

- **Severity:** Medium
- **Location:** `apps/worker/src/routes/helpers/ticketWallet.ts:46,142-151,157-177`
  (`resolveOrIssueWalletPass`, `ticketWallet`)
- **Problem:**
  1. When `readPublicTicketPurchase` throws `TicketingError("ticket_purchase_not_found", 404)`,
     `resolveOrIssueWalletPass` does not catch it, so `ticketWallet` returns
     `503 ticket_wallet_unavailable` instead of `404 ticket_wallet_not_found`.
  2. `stub.readTicketGift(...)` at lines 144–147 runs outside the `try/catch` block (starting at
     line 157), letting transient DO RPC failures escape as unhandled `500`s.
- **Evidence:** `apps/worker/src/routes/helpers/ticketWallet.ts:46,142-177`.
- **Fix Plan:**
  1. In `resolveOrIssueWalletPass`, catch `TicketingError` with `status === 404` and return
     `{ status: "missing" }`.
  2. Move the `readTicketGift` RPC call inside `ticketWallet`'s `try/catch` block.
  3. Add unit tests for both missing purchase (`404`) and DO RPC error (`503`).
- **Verification:** Run ticket wallet route helper tests.

### BUG-087: Unhandled `TicketingError` and DO RPC errors in `ticketGift` / `readRecipientTicket` escape as HTTP `500`

- **Severity:** Medium
- **Location:** `apps/worker/src/routes/helpers/ticketGift.ts:45-69` (`ticketGift`,
  `readRecipientTicket`)
- **Problem:** Neither `ticketGift` nor `readRecipientTicket` wraps `stub.requestGiftClaim`,
  `stub.confirmGiftClaim`, `stub.readTicketGift`, or `readPublicTicketPurchase` in `try/catch`. A
  `TicketingError(404)` or transient DO RPC failure escapes as an unhandled HTTP `500` instead of
  `404 gift_unavailable` or `503`.
- **Evidence:** `apps/worker/src/routes/helpers/ticketGift.ts:45-69`.
- **Fix Plan:**
  1. Wrap the DO RPC and `readPublicTicketPurchase` calls in `try/catch`, returning
     `404 gift_unavailable` on `TicketingError(404)` and a `503` `ProblemDetails` response on
     transient errors.
  2. Add unit tests for `TicketingError(404)` and DO RPC rejection in `ticketGift`.
- **Verification:** Run ticket gift route tests.

### BUG-088: Unhandled DO RPC rejections in `checkoutPreflight.ts` escape to public routes as HTTP `500`

- **Severity:** Medium
- **Location:** `apps/worker/src/routes/helpers/checkoutPreflight.ts:42-60,134-146`
  (`preflightCheckoutRequest`, `preflightTicketQuoteRequest`)
- **Problem:** All callers (`publicTickets.ts`, `publicDonations.ts`) invoke
  `preflightCheckoutRequest` / `preflightTicketQuoteRequest` outside their `try/catch` blocks. When
  `invokeOrganizationRpc` throws a transient DO RPC error, the rejection escapes unhandled as HTTP
  `500` instead of returning the `503` unavailable response.
- **Evidence:** `apps/worker/src/routes/helpers/checkoutPreflight.ts:45-61,134-146`.
- **Fix Plan:**
  1. Wrap `invokeOrganizationRpc` (and `verifyTurnstileToken`) in `try/catch` and return the
     existing `503` `ProblemDetails` response on thrown errors.
  2. Add unit tests simulating a rejected `invokeOrganizationRpc` call during preflight.
- **Verification:** Run checkout preflight unit tests.

### BUG-089: Post-commit old-file reclamation failure returns `503` after profile photo is already updated

- **Severity:** Low
- **Location:** `apps/worker/src/routes/helpers/profilePhotoRoute.ts:62-92`
  (`updateProfilePhotoRoute`)
- **Problem:** After `setOrganizationProfilePhoto` commits the new `photoFileId` to the DO,
  `reclaimPrivateOrganizationFile` runs inside the same `try` block. A transient R2/DO reclamation
  failure causes the route to return `503 service_unavailable` even though the profile photo update
  already succeeded and persisted.
- **Evidence:** `apps/worker/src/routes/helpers/profilePhotoRoute.ts:62-92`.
- **Fix Plan:**
  1. Wrap `reclaimPrivateOrganizationFile` in its own `try/catch` that logs the cleanup failure
     without failing the HTTP `200` response.
  2. Add a test where `reclaimPrivateOrganizationFile` throws after `setOrganizationProfilePhoto`
     succeeds, asserting HTTP `200`.
- **Verification:** Run profile photo route tests.

### BUG-090: Unpaid, expired, and refunded donations can mint `donation_sponsor_artwork` tokens and upload unlimited 20 MB permanent R2 files

- **Severity:** Critical
- **Location:** `apps/worker/src/organization/organizationDonations.ts:446-457`
  (`readPublicDonationReceipt`), `apps/worker/src/routes/publicDonations.ts:461-472,536-548,729-739`
  (`GET /api/public/donations/sponsor-info`, `POST /api/public/donations/sponsor-artwork`,
  `serveVerifiedArtworkDownload`)
- **Problem:** Submitting `POST /api/public/donations/checkout` for an ad-eligible level immediately
  returns a 7-day `successToken` even while `status = 'pending'`. Calling
  `GET /api/public/donation-receipt?token=...` mints a 30-day `sponsorToken`
  (`purpose: "donation_sponsor_artwork"`) without checking `donation.status === "paid"`. The caller
  can then repeatedly upload 20 MB files to `POST /api/public/donations/sponsor-artwork` (which
  bypasses `sponsor_upload_claims` quotas and never reclaims `previousFileId`), consuming unbounded
  permanent R2 storage and marking unpaid/expired/refunded donations `artwork_status = 'received'`.
- **Evidence:** `organizationDonations.ts:446`:
  `const sponsorToken = donation.includesProgramAd ? await issueSignedLink(...) : null;` (no
  `donation.status === "paid"` check); `publicDonations.ts:543` checks only
  `!donation?.includesProgramAd`.
- **Fix Plan:**
  1. In `readPublicDonationReceipt`, mint `sponsorToken` only when
     `donation.includesProgramAd && donation.status === "paid"`.
  2. In `GET /api/public/donations/sponsor-info`, `POST /api/public/donations/sponsor-artwork`, and
     `serveVerifiedArtworkDownload`, require `donation.status === "paid"` (returning `404`
     otherwise), and reclaim `previousFileId` (best-effort) after replacement in `sponsor-artwork`.
  3. Coordinate with BUG-022 in `attachDonationArtwork`.
  4. Add an integration test verifying a `pending` Stripe donation's `successToken` does not mint a
     `sponsorToken` and cannot upload to `sponsor-artwork`.
- **Verification:** Run public donation artwork security integration tests.

### BUG-091: All bookkeeping DO RPC domain errors collapse to HTTP `503` over Workers RPC

- **Severity:** High
- **Location:** `apps/worker/src/routes/organizationBookkeeping.ts:60-186` (`BOOKKEEPING_ERROR_MAP`,
  `mapBookkeepingError`), `apps/worker/src/organization/bookkeeping/settingsStore.ts:29-39`
  (`BookkeepingStoreError`)
- **Problem:** Across real Workers DO RPC, thrown `BookkeepingStoreError` instances lose their
  prototype and `.code`/`.status` properties—only `Error.message` survives. Because
  `BookkeepingStoreError` passes a human-readable sentence to `super(message)` (e.g.,
  `"The Ledger Entry was not found."`), `error instanceof BookkeepingStoreError` is `false` AND
  `message.includes(needle)` is `false` for every snake_case needle in `BOOKKEEPING_ERROR_MAP`.
  Moreover, `BOOKKEEPING_ERROR_MAP` omits 15+ bookkeeping error codes (`import_not_found`,
  `import_line_not_found`, `import_not_draft`, `event_not_found`, `reconciliation_not_completed`,
  etc.). Consequently, every 400/404/409 bookkeeping error becomes HTTP
  `503 bookkeeping_unavailable` in staging/production.
- **Evidence:** `settingsStore.ts:33-38` (`super(message)`) vs `organizationBookkeeping.ts:161-185`
  (`instanceof BookkeepingStoreError` + `BOOKKEEPING_ERROR_MAP`).
- **Fix Plan:**
  1. Either return typed `{ ok: true; ... } | { ok: false; code; message; status }` results from
     `OrganizationStore` bookkeeping RPC methods, OR encode
     `[bookkeeping:${status}:${code}] ${message}` in `BookkeepingStoreError`'s `super(...)` and
     parse that prefix in `mapBookkeepingError` (stripping it from the user-visible message).
  2. Add Worker integration tests over real DO RPC asserting `404` on unknown entry/import/event IDs
     and `409` on locked opening balances or voided/reconciled mutations.
- **Verification:** Run bookkeeping Worker integration tests.

### BUG-092: Standalone `treasurer` role can read all choir member private files via `GET /api/organization/files/:fileId`

- **Severity:** High
- **Location:** `apps/worker/src/routes/organizationFiles.ts:33-44,218-237`
  (`canReadScopedPrivateFile`, `GET /api/organization/files/:fileId`)
- **Problem:** `GET /api/organization/files/:fileId` authorizes with `{ scope: "shell" }`, which
  permits standalone `treasurer` (`role: "member", treasurerOnly: true`). `canReadScopedPrivateFile`
  checks only `websiteOnly` and `boxOfficeOnly`, falling through to
  `stub.canMemberReadPrivateFile(input)` for `treasurerOnly`—granting non-singer standalone
  treasurers download access to all singer profile photos, practice audio tracks, digital sheet
  music PDFs, and choir resources.
- **Evidence:** `apps/worker/src/routes/organizationFiles.ts:33-44`: omits `treasurerOnly`.
- **Fix Plan:**
  1. Pass `treasurerOnly: authorization.value.treasurerOnly` into `canReadScopedPrivateFile` and
     handle `if (scoped.treasurerOnly)` by returning `false` (or a dedicated `canTreasurerReadFile`
     restricted to organization logo / treasurer-permitted files).
  2. Add a regression test in `apps/worker/test/files.integration.test.ts` verifying a standalone
     `treasurer` receives `403` when requesting a member photo, practice track, or score PDF.
- **Verification:** Run file authorization integration tests.

### BUG-093: Non-manager singers can read admin-only Organization email domain settings and DNS verification records

- **Severity:** High
- **Location:** `apps/worker/src/routes/organizationEmailSettings.ts:359-366`
  (`GET /api/organization/email-settings`)
- **Problem:** `GET /api/organization/email-settings` calls `authorizeCalendarRoute(context, false)`
  instead of `authorizeCalendarRoute(context, true)`, allowing any regular singer (`role: "member"`)
  to read `customDomain`, `customDomainStatus`, `dnsRecords` (TXT/CNAME/MX verification records),
  `fromName`, `replyToEmail`, and verification timestamps.
- **Evidence:** `apps/worker/src/routes/organizationEmailSettings.ts:360`:
  `const authorization = await authorizeCalendarRoute(context, false);`.
- **Fix Plan:**
  1. Change `authorizeCalendarRoute(context, false)` to `authorizeCalendarRoute(context, true)`.
  2. Add a route test verifying a regular `member` receives `403` on
     `GET /api/organization/email-settings` while an `administrator`/`owner` receives `200`.
- **Verification:** Run email settings route tests (`npm run check:routes`).

### BUG-094: Compensating DO rollback is skipped when `upsertInboundAliasRoute` throws a non-UNIQUE D1 error

- **Severity:** High
- **Location:** `apps/worker/src/routes/organizationInboundEmailAliases.ts:198-219,284-322,382-415`
  (`POST`, `PATCH`, `POST .../rotate`)
- **Problem:** `upsertInboundAliasRoute` only catches `UNIQUE constraint failed` and rethrows all
  other D1 errors. None of the three route handlers wrap `upsertInboundAliasRoute` in `try/catch`,
  so a transient D1 failure after the DO mutation succeeds skips the compensating DO rollback
  (`deleteInboundEmailAlias`, restoring `priorAlias`, or rotating back to `previousRoutingTag`),
  leaving the DO and D1 `inbound_email_alias_routes` permanently out of sync.
- **Evidence:** `apps/worker/src/routes/organizationInboundEmailAliases.ts:198-219,284-322,382-415`.
- **Fix Plan:**
  1. Wrap `upsertInboundAliasRoute` in `try/catch` in all three handlers, perform the compensating
     DO rollback inside `catch` (guarding rollback errors), and return `503 service_unavailable`.
  2. Add tests simulating a transient D1 throw from `upsertInboundAliasRoute` on create, update, and
     rotate, asserting DO state is rolled back.
- **Verification:** Run inbound email alias route tests.

### BUG-095: `POST /api/organization/auditions/:auditionId/convert` is non-atomic across two RPCs, risking orphaned or duplicate Profiles

- **Severity:** High
- **Location:** `apps/worker/src/routes/organizationAuditionLifecycle.ts:352-403`
  (`POST /api/organization/auditions/:auditionId/convert`)
- **Problem:** The route reads the audition, checks `status === "completed"`, creates a Profile via
  RPC #1 (`createOrganizationProfile`), and then updates the audition to `status: "completed"` via
  RPC #2. A failure in RPC #2 leaves the Profile created while the audition stays unconverted (so
  retry creates a duplicate Profile), and two concurrent convert requests both pass the check and
  create duplicate Profiles.
- **Evidence:** `apps/worker/src/routes/organizationAuditionLifecycle.ts:365-397`.
- **Fix Plan:**
  1. Consolidate the status check, Profile creation, and audition completion into a single atomic
     Durable Object RPC transaction.
  2. Add a regression test verifying concurrent or retried conversion produces exactly one Profile
     and returns `409` on the second attempt.
- **Verification:** Run audition conversion integration tests.

### BUG-096: Post-handler middleware in `router.ts` unconditionally overwrites `Referrer-Policy: no-referrer` set by signed-link routes

- **Severity:** Medium
- **Location:** `apps/worker/src/router.ts:135-153,174-177` (`NO_REFERRER_EXACT_PATHS`,
  `requiresNoReferrerHeader`)
- **Problem:** `POST /api/public/rsvp-details`, `POST /api/public/series-rsvp`, and
  `POST /api/public/tickets/gift` explicitly set `Referrer-Policy: no-referrer`, but
  `router.ts:174-177` runs `setSecurityHeaders` after `next()` and unconditionally overwrites
  `referrer-policy` with `strict-origin-when-cross-origin` because those paths are missing from
  `NO_REFERRER_EXACT_PATHS`.
- **Evidence:** `router.ts:135-141,174-177` vs `publicRsvpPolls.ts:68,75` and `ticketGift.ts:23`.
- **Fix Plan:**
  1. Preserve an explicit `no-referrer` header already set by a route handler in `router.ts`, and
     add `/api/public/rsvp-details`, `/api/public/series-rsvp`, `/api/public/quick-rsvp`,
     `/api/public/tickets/gift`, `/api/public/tickets/order`, and `/api/public/tickets/wallet` to
     `requiresNoReferrerHeader`.
  2. Add route header tests asserting `referrer-policy: no-referrer` on those endpoints.
- **Verification:** Run signed-link and router security-header tests.

### BUG-097: Clearing a compliance task assignee (`responsibleMembershipId: null`) leaves stale `responsible_user_id`

- **Severity:** Medium
- **Location:** `apps/worker/src/routes/organizationCompliance.ts:284-321`
  (`PATCH /api/organization/compliance/tasks/:taskId`)
- **Problem:** When unassigning a compliance task with `{ responsibleMembershipId: null }`, the
  `if (... !== null)` guard leaves `responsibleUserId` `undefined` and omits it from the RPC
  payload. `buildComplianceUpdateValues` preserves the old `responsible_user_id`, leaving
  `responsible_membership_id = NULL` alongside the previous assignee's `responsible_user_id`.
- **Evidence:** `apps/worker/src/routes/organizationCompliance.ts:285-319`.
- **Fix Plan:**
  1. Explicitly set `responsibleUserId = null` when `body.data.responsibleMembershipId === null` so
     both columns are cleared together.
  2. Add a regression test assigning and then unassigning a compliance task, asserting
     `responsibleMembershipId === null && responsibleUserId === null`.
- **Verification:** Run compliance route integration tests.

### BUG-098: Unhandled DO RPC / D1 exceptions in `organizationSeasons.ts`, `organizationDonations.ts`, and `organizationPaymentSettings.ts` return plain-text `500`

- **Severity:** Medium
- **Location:** `apps/worker/src/routes/organizationSeasons.ts:171-196`,
  `apps/worker/src/routes/organizationDonations.ts:651-669,723-768`,
  `apps/worker/src/routes/organizationPaymentSettings.ts:42-77`
- **Problem:** Because `router.ts` has no `.onError(...)` handler, unhandled DO RPC or D1 exceptions
  in `POST /api/organization/dues/cash-batch`, `publicationResponse`/`thankYouEmailResponse` (13
  donation routes), `POST /api/organization/donations/:donationId/sponsor-link`, and
  `GET`/`PUT /api/organization/checkout-reminder-settings` return Hono's plain-text
  `500 Internal Server Error` instead of structured JSON `503 ProblemDetails` with `requestId`.
- **Evidence:** `organizationSeasons.ts:171-196`, `organizationDonations.ts:651-669,723-768`,
  `organizationPaymentSettings.ts:42-77`.
- **Fix Plan:**
  1. Wrap the DO RPC and D1 calls (and `await pending` in
     `publicationResponse`/`thankYouEmailResponse`) in `try/catch` returning `503` `ProblemDetails`
     JSON with `requestId`.
  2. Add unit/integration tests verifying transient DO failures return JSON `503` with `requestId`.
- **Verification:** Run donation, season, and payment-settings route tests.

### BUG-099: Export download returns HTTP `404` instead of `409` while export status is `"processing"`

- **Severity:** Medium
- **Location:** `apps/worker/src/routes/helpers/routeContracts.ts:783-795`
  (`downloadOrganizationExportFile`)
- **Problem:** `GET /api/organization/export/:exportId/download` maps only `status === "queued"` to
  `409`; once the queue worker transitions the export to `"processing"`, download attempts return
  `404 export_not_ready` instead of `409`.
- **Evidence:** `apps/worker/src/routes/helpers/routeContracts.ts:793`:
  `{ status: job.success && job.data.status === "queued" ? 409 : 404 }`.
- **Fix Plan:**
  1. Map both `"queued"` and `"processing"` to HTTP `409`.
  2. Add a regression test requesting export download while `status === "processing"` and asserting
     `409`.
- **Verification:** Run organization export integration tests.

### BUG-100: Event attendance, event archive, profile folder-number, and poll routes misclassify `404`/`400`/`5xx` DO errors

- **Severity:** Medium
- **Location:** `apps/worker/src/routes/organizationEventAttendance.ts:211-244`,
  `apps/worker/src/routes/organizationEventManagement.ts:192-231`,
  `apps/worker/src/routes/organizationProfileRecords.ts:513-530`,
  `apps/worker/src/routes/organizationPolls.ts:70-77,112-119,234-243`
- **Problem:**
  1. `PUT .../attendance`, `DELETE /api/organization/events/:eventId`, and
     `PUT .../folder-numbers/:eventId` all return `503 service_unavailable` for
     `404 event_not_found` / `404 profile_not_found` / `400 duplicate_profile`
     `CalendarMutationError`s.
  2. `GET /api/organization/polls/:pollId` and `.../results` map any non-OK DO response (including
     `500`/`503`) to `404` and omit `try/catch`; `PUT /api/organization/polls/:pollId` maps `404`
     and `5xx` to `400`.
- **Evidence:** `organizationEventAttendance.ts:223-244`, `organizationEventManagement.ts:219-230`,
  `organizationProfileRecords.ts:515`, `organizationPolls.ts:70-77,112-119,234-243`.
- **Fix Plan:**
  1. Map `CalendarMutationError` `404` and `400` statuses accurately in attendance, event archive,
     and folder-number routes.
  2. Distinguish `404`, `400`, and `>= 500` (`503`) in `organizationPolls.ts` and wrap `GET` RPC
     calls in `try/catch`.
  3. Add route tests asserting `404` for nonexistent events/profiles/polls and `503` for DO
     failures.
- **Verification:** Run event, profile folder-number, and poll route tests.

### BUG-101: Post-commit old-file reclamation failure in `organizationResources.ts` returns `503` after resource update/delete already committed

- **Severity:** Low
- **Location:** `apps/worker/src/routes/organizationResources.ts:163-172,206-214` (`PUT` and
  `DELETE /api/organization/resources/:resourceId`)
- **Problem:** `reclaimPrivateOrganizationFile` runs inside the main `try` block after
  `updateOrganizationResource` / `deleteOrganizationResource` commits in the DO. A transient
  reclamation error causes the route to return `503` even though the resource was already updated or
  deleted.
- **Evidence:** `apps/worker/src/routes/organizationResources.ts:163-172,206-214`.
- **Fix Plan:**
  1. Wrap `reclaimPrivateOrganizationFile` in its own `try/catch` that logs the cleanup failure
     without failing the committed `200` response.
  2. Add a test simulating a reclamation failure after resource deletion, asserting HTTP `200`.
- **Verification:** Run organization resource route tests.

### BUG-102: `PUT /api/organization/seasons/:seasonId` validates UUID before checking authentication/authorization

- **Severity:** Low
- **Location:** `apps/worker/src/routes/organizationSeasons.ts:62-75`
  (`PUT /api/organization/seasons/:seasonId`)
- **Problem:** An unauthenticated or non-admin request to `PUT /api/organization/seasons/not-a-uuid`
  returns `400 validation_failed` before `saveSeasonRoute` runs
  `authorizeCalendarRoute(context, true)`, violating the auth-before-validation boundary.
- **Evidence:** `apps/worker/src/routes/organizationSeasons.ts:62-75`.
- **Fix Plan:**
  1. Authorize via `authorizeCalendarRoute(context, true)` before validating `:seasonId` with
     `z.uuid()`.
  2. Add a test sending an unauthenticated `PUT /api/organization/seasons/not-a-uuid` and asserting
     `401`.
- **Verification:** Run season route authorization tests (`npm run check:routes`).

### BUG-103: `GET /api/organization/communications/events/:eventId/promotions` returns non-`ProblemDetails` error JSON on invalid `eventId`

- **Severity:** Low
- **Location:** `apps/worker/src/routes/organizationCommunications.ts:216-226`
  (`GET /api/organization/communications/events/:eventId/promotions`)
- **Problem:** Invalid `:eventId` returns `{ code, requestId, title, status }` instead of
  `{ code, message, requestId } satisfies ProblemDetails`, leaving `error.message` `undefined` for
  clients.
- **Evidence:** `apps/worker/src/routes/organizationCommunications.ts:217-225`.
- **Fix Plan:**
  1. Return
     `{ code: "validation_failed", message: "A valid event is required.", requestId: context.get("requestId") } satisfies ProblemDetails`
     with status `400`.
  2. Add a route test checking `message` on an invalid `eventId`.
- **Verification:** Run communications route tests.

### BUG-104: Partially-answered Clef batches crash the entire track-matching stage instead of returning partial results

- **Severity:** High
- **Location:** `apps/worker/src/music/clefTrackMatching/runner.ts:59-83` (`aggregateClefResults`)
- **Problem:** When a Clef provider call returns a valid response that omits one or more
  `questionId`s, `runBatchesWithSettlement` records `stageStatus = "partial"`, but
  `aggregateClefResults` loops over every `q` in `questions` and passes
  `answer = answers[q.questionId]` (`undefined`) directly into `buildPieceSuggestion` /
  `buildFilePartSuggestion`, which throw (`"Invalid Clef choice."` / `"Missing part answer."`),
  failing the entire request with `service_unavailable` and discarding all valid answers.
- **Evidence:** `apps/worker/src/music/clefTrackMatching/runner.ts:59-83` (contrast
  `repair.ts:106-107`, which checks `if (!ans) continue;`).
- **Fix Plan:**
  1. Add `if (!answer) continue;` in `aggregateClefResults` before calling `buildPieceSuggestion` /
     `buildFilePartSuggestion`.
  2. In `runBatchesWithSettlement`, still fail closed (`service_unavailable`) when
     `answeredQuestionIds.size === 0 && batches.length > 0`.
  3. Add a unit test where a Clef batch answers 1 of 2 questions and assert
     `stageStatus === "partial"` with the answered suggestion preserved.
- **Verification:** Run Clef track-matching unit tests.

### BUG-105: `createPartReviewBatches` misses duplicate-part conflicts when the part comes from `currentPartKey`

- **Severity:** Medium
- **Location:** `apps/worker/src/music/clefTrackMatching/batches.ts:276-283`
  (`createPartReviewBatches`)
- **Problem:** When two files share a duplicate voice part and file B has
  `detectedPartKey: undefined`, `currentPartKey: "T1"`, `manualPart: true`,
  `domainGroup.duplicatePartKeys` includes `"T1"`, but `createPartReviewBatches` checks only
  `fileMeta.detectedPartKey` for `isConflict`. Consequently, file B is skipped when `manualPart` is
  `true` and lacks `reason: "conflict"` when `manualPart` is `false`.
- **Evidence:** `apps/worker/src/music/clefTrackMatching/batches.ts:276-283`.
- **Fix Plan:**
  1. Compute `const effectivePartKey = fileMeta.detectedPartKey ?? fileMeta.currentPartKey;` and use
     it for `isConflict` and `originalPartKey`.
  2. Add a unit test with a duplicate part where one file's part comes from `currentPartKey`.
- **Verification:** Run Clef part-review batch unit tests.

### BUG-106: `update_event` with `applyToSeriesFields` skips public website refresh when the edited occurrence is not itself published

- **Severity:** Medium
- **Location:** `apps/worker/src/calendar/organizationCalendar.ts:253-278` (`mutate`)
- **Problem:** Editing a series occurrence that has `publishOnWebsite: false` (or is in the past)
  with `applyToSeriesFields` (e.g., `["venue", "details", "durationMinutes"]`) updates sibling
  published performances in the DO, but `isScheduleWide` is only `true` for `update_venue` and
  `update_timezone`. `refreshOrganizationPublicSchedule` exits early, leaving sibling published
  performances stale on the public website.
- **Evidence:** `apps/worker/src/calendar/organizationCalendar.ts:265-275`.
- **Fix Plan:**
  1. Include
     `input.action === "update_event" && Array.isArray(input.applyToSeriesFields) && input.applyToSeriesFields.length > 0`
     in `isScheduleWide`.
  2. Add a regression test updating an unpublished series night with
     `applyToSeriesFields: ["details"]` and verifying the public schedule projection refreshes.
- **Verification:** Run calendar/public-website projection tests.

### BUG-107: Bare carriage returns (`\r`) are unescaped in ICS text and HTML descriptions

- **Severity:** Medium
- **Location:** `apps/worker/src/calendar/calendarIcs.ts:39-46,162` (`escapeIcsText`,
  `eventHtmlDescription`)
- **Problem:** `escapeIcsText` replaces `\r\n` and `\n` but not bare `\r`, and
  `eventHtmlDescription` replaces `/\r?\n/g`. Any event field containing a standalone `\r` (e.g.
  `"Rehearsal\rSUMMARY:Fake"`) emits raw `\r` bytes into ICS properties, violating RFC 5545 and
  allowing line/property injection in parsers that split on `\r`.
- **Evidence:** `apps/worker/src/calendar/calendarIcs.ts:39-46,162`.
- **Fix Plan:**
  1. Escape bare `\r` in `escapeIcsText`
     (`.replaceAll("\r\n", "\\n").replaceAll("\r", "\\n").replaceAll("\n", "\\n")`) and replace
     `/\r\n|\r|\n/g` in `eventHtmlDescription`.
  2. Add a unit test with `"Line 1\rSUMMARY:Injected"` asserting no raw `\r` remains inside content
     lines.
- **Verification:** Run calendar ICS tests.

### BUG-108: `renderCalendarIcs` omits RFC 5545 75-octet content line folding

- **Severity:** Low
- **Location:** `apps/worker/src/calendar/calendarIcs.ts:174-250` (`renderCalendarIcs`)
- **Problem:** `renderCalendarIcs` joins raw lines (including `X-ALT-DESC` HTML blocks and long
  `DESCRIPTION` lines > 200–1000 octets) with `\r\n` without folding lines at 75 UTF-8 octets per
  RFC 5545 §3.1, causing strict iCalendar clients to truncate or reject long properties.
- **Evidence:** `apps/worker/src/calendar/calendarIcs.ts:248-249`.
- **Fix Plan:**
  1. Add a UTF-8 byte-aware `foldIcsLine` helper that splits lines exceeding 75 octets on Unicode
     code-point boundaries with `\r\n ` continuation lines (accounting for the leading space octet),
     and apply it before joining.
  2. Add a unit test asserting every emitted line in a feed with `practicePlayerUrl` and multi-byte
     UTF-8 text is `<= 75` UTF-8 bytes.
- **Verification:** Run calendar ICS tests.

### BUG-109: `platformJobDeadLetterSummarySchema` omits 6 valid `jobKind` values and truncates `idempotencyKey` at 256 chars, crashing the Platform Dead Letters view

- **Severity:** High
- **Location:** `packages/contracts/src/platform.ts:100-120` (`platformJobDeadLetterSummarySchema`)
- **Problem:** `apps/worker/src/jobs/contracts.ts` defines 20 `jobKind` values and allows
  `idempotencyKey` up to 281 characters, but `platformJobDeadLetterSummarySchema` omits
  `"bookkeeping_backfill"`, `"compliance_reminder"`, `"contact_import"`,
  `"inbound_attachment_cleanup"`, `"music_track_import_cleanup"`, and `"payment_fee_reconciliation"`
  and caps `idempotencyKey` at 256 chars. Whenever any of those 6 job kinds dead-letters (or any key
  exceeds 256 chars), `GET /api/platform/job-dead-letters` fails client-side parsing in
  `apps/web/src/api/platform.ts:350` with a `ZodError`.
- **Evidence:** `packages/contracts/src/platform.ts:100-120` vs
  `apps/worker/src/jobs/contracts.ts:4-29`.
- **Fix Plan:**
  1. Add the 6 missing job kinds to `platformJobDeadLetterSummarySchema.shape.jobKind` (sharing a
     single exported `jobKindSchema`) and raise `idempotencyKey` max length to `281`.
  2. Add contract tests parsing dead-letter summaries for all 20 job kinds and a 281-char
     `idempotencyKey`.
- **Verification:** Run `packages/contracts` tests and `npm run check:contracts` (or
  `npm run typecheck`).

### BUG-110: `dateOnlyStringSchema` regex accepts impossible calendar dates like `"2026-02-31"` and `"2026-99-99"`

- **Severity:** High
- **Location:** `packages/contracts/src/nonprofitCompliance.ts:24-26` (`dateOnlyStringSchema`)
- **Problem:** `dateOnlyStringSchema` only checks `/^\d{4}-\d{2}-\d{2}$/` without Gregorian calendar
  validation, and is reused across `packages/contracts/src/bookkeeping.ts` for `booksStartDate`,
  `entryDate`, `statementEndDate`, and report date ranges (plus compliance `completedDate`). Invalid
  dates like `"2026-02-31"` or `"2026-99-99"` pass API validation and persist into SQLite,
  corrupting date-range and reconciliation comparisons.
- **Evidence:** `packages/contracts/src/nonprofitCompliance.ts:24-26`.
- **Fix Plan:**
  1. Replace with `z.iso.date("Expected a YYYY-MM-DD date.")` (matching `organization.ts`,
     `music.ts`, `donations.ts`, and `events.ts`).
  2. Add contract tests rejecting `"2026-02-31"` and `"2026-13-01"` while accepting `"2024-02-29"`.
- **Verification:** Run `packages/contracts` tests and bookkeeping/compliance route validation
  tests.

### BUG-111: Profile `voicePart` and `displayName` max-length mismatches in `rosterInvites.ts` break roster invite options and redemption

- **Severity:** High
- **Location:** `packages/contracts/src/rosterInvites.ts:119-147`
  (`rosterInviteOptionsResponseSchema`, `rosterInviteRedeemRequestSchema`)
- **Problem:** `organizationProfileRequestSchema` allows `displayName` up to 200 chars and
  `voicePart` up to 100 chars. However:
  1. `rosterInviteOptionsResponseSchema` caps `matchingProfile.voicePart` and
     `existingProfile.voicePart` at 50 chars, causing `GET /api/roster-invites/options` to fail
     parsing for profiles with 51–100 char voice parts.
  2. `rosterInviteRedeemRequestSchema` caps `displayName` at 100 chars while `JoinRosterView.tsx`
     submits a 101–200 char `matchingProfile.displayName` verbatim with the input hidden, blocking
     enrollment with no user recovery path.
- **Evidence:** `packages/contracts/src/rosterInvites.ts:121-147` vs
  `packages/contracts/src/profiles.ts:7,24`.
- **Fix Plan:**
  1. Raise `matchingProfile.voicePart` and `existingProfile.voicePart` max length to `100`, and
     raise `rosterInviteRedeemRequestSchema.displayName` max length to `200`.
  2. Add contract tests for 100-char `voicePart` and 200-char `displayName`.
- **Verification:** Run `packages/contracts` and roster-invite tests.

### BUG-112: `platformEmailProviderEventSchema` omits 6 valid `sourceKind` values from migration `0030_unified_email_routes.sql`

- **Severity:** Medium
- **Location:** `packages/contracts/src/platform.ts:199-210` (`platformEmailProviderEventSchema`),
  `apps/worker/src/routes/platformEmailFeedback.ts:25-32`
- **Problem:** `platformEmailProviderEventSchema.sourceKind` only allows 6 legacy values, omitting
  `"compliance_reminder"`, `"checkout_reminder"`, `"inbound_relay_receipt"`, `"ticket_gift"`,
  `"ticket_lookup"`, and `"organization_invitation"` added in `0030_unified_email_routes.sql`.
  Provider bounce/complaint events for those 6 email types lose source attribution or fail
  validation.
- **Evidence:** `packages/contracts/src/platform.ts:199-210` vs
  `packages/contracts/src/profiles.ts:313-325`.
- **Fix Plan:**
  1. Expand `platformEmailProviderEventSchema.shape.sourceKind` to include all 12
     `email_provider_routes.source_kind` values and reuse that schema in
     `apps/worker/src/routes/platformEmailFeedback.ts`.
  2. Add contract tests for all 12 `sourceKind` values.
- **Verification:** Run `packages/contracts` and platform email feedback tests.

### BUG-113: Title max-length mismatches for music pieces (500 vs 300) and public documents (300 vs 200) reject valid records in set lists, player playlists, and website sections

- **Severity:** Medium
- **Location:** `packages/contracts/src/organization.ts:36` (`organizationSetListItemSchema`),
  `packages/contracts/src/player.ts:12` (`playerPlaylistItemSchema`),
  `packages/contracts/src/publicWebsiteSections.ts:74,262` (`websiteButtonDestinationSchema`,
  `websiteDocumentItemSchema`)
- **Problem:**
  1. `organizationMusicPieceRequestSchema.title` allows 500 chars (see also BUG-061), but
     `organizationSetListItemSchema.title` and `playerPlaylistItemSchema.title` cap at 300
     chars—breaking set-list assignment and practice player loading for 301–500 char piece titles.
  2. `publicWebsiteDocumentRequestSchema.title` allows 300 chars, but
     `websiteButtonDestinationSchema` (`kind: "document"`) and `websiteDocumentItemSchema` cap
     `title` at 200 chars—rejecting valid 201–300 char documents in website sections.
- **Evidence:** `organization.ts:36`, `player.ts:12`, `publicWebsiteSections.ts:74,262`.
- **Fix Plan:**
  1. Raise `title` max length to `500` in `organizationSetListItemSchema` and
     `playerPlaylistItemSchema` (and `organizationMusicImportChangeSchema` per BUG-061).
  2. Raise `title` max length to `300` in `websiteButtonDestinationSchema` (`kind: "document"`) and
     `websiteDocumentItemSchema`.
  3. Add contract tests at the upper bounds (500 chars for music, 300 chars for documents).
- **Verification:** Run `packages/contracts` tests.

### BUG-114: Lexicographical string comparison on `z.iso.datetime()` in `commerceReportPageRequestSchema` misorders mixed-precision UTC timestamps

- **Severity:** Medium
- **Location:** `packages/contracts/src/commerceReports.ts:10-25`
  (`commerceReportPageRequestSchema`)
- **Problem:** `z.iso.datetime()` accepts UTC timestamps with or without fractional seconds.
  Comparing them with `<` / `>=` compares ASCII `'.'` (46) < `'Z'` (90), so
  `from = "2026-01-01T00:00:00.500Z"` < `before = "2026-01-01T00:00:00Z"` passes even though `from`
  is 500 ms later, while `cursorDate = "2026-01-01T00:00:00.500Z" >= from = "2026-01-01T00:00:00Z"`
  fails.
- **Evidence:** `packages/contracts/src/commerceReports.ts:18-24`.
- **Fix Plan:**
  1. Compare `Date.parse(from) < Date.parse(before)` and
     `Date.parse(cursorDate) >= Date.parse(from) && Date.parse(cursorDate) < Date.parse(before)` in
     `.refine(...)` (and normalize to canonical `.toISOString()` if SQLite text comparisons require
     uniform precision).
  2. Add unit tests for mixed fractional/whole-second UTC timestamps.
- **Verification:** Run `packages/contracts` tests.

### BUG-115: `detectDateFormatFromSamples` returns `"mdy_slash"`/`"mdy_dash"` on the first ambiguous row without scanning remaining DMY samples

- **Severity:** Medium
- **Location:** `packages/domain/src/bookkeeping/csvImport.ts:117-139`
  (`detectDateFormatFromSamples`)
- **Problem:** Given a DMY bank CSV where row 1 is `"01/05/2026"` (ambiguous) and row 2 is
  `"15/05/2026"` (unambiguously DMY), `detectDateFormatFromSamples` immediately returns
  `"mdy_slash"` on row 1. Row 2 then fails `parseBankCsvDate("15/05/2026", "mdy_slash")`, marking
  the entire CSV preview invalid. Same issue applies to dash dates.
- **Evidence:** `packages/domain/src/bookkeeping/csvImport.ts:122-128`.
- **Fix Plan:**
  1. Scan all samples before falling back: return immediately only on an unambiguous signal
     (`first > 12 && second <= 12` -> `dmy_*`, or `first <= 12 && second > 12` -> `mdy_*`), and
     default to `mdy_*` only after checking all samples.
  2. Add unit tests for `["01/05/2026", "15/05/2026"]` -> `"dmy_slash"` and
     `["01-05-2026", "15-05-2026"]` -> `"dmy_dash"`.
- **Verification:** Run `packages/domain/src/bookkeeping/csvImport.test.ts`.

### BUG-116: `buildRegisterRows` emits grouped derived rows at the first member's position using the last member's running balance

- **Severity:** Medium
- **Location:** `packages/domain/src/bookkeeping/register.ts:71-116` (`buildRegisterRows`)
- **Problem:** When active groupable derived entries on the same `(entryDate, account)` are
  interleaved with another entry (e.g., Donation A +1000, Expense B -500, Donation C +2000),
  `buildRegisterRows` emits the group row at Donation A's position with Donation C's running balance
  (`2500`), then Expense B with running balance `500`. In newest-first display, Expense B sits at
  the top showing `$5.00` while `endingBalanceCents` is `$25.00`.
- **Evidence:** `packages/domain/src/bookkeeping/register.ts:88-98`.
- **Fix Plan:**
  1. Emit the group row when iterating the _last_ entry in `bucket`
     (`entry.id === bucket.at(-1)?.id`) instead of the first, so its chronological position matches
     `balanceByEntryId.get(last.id)`.
  2. Add a unit test with interleaved same-day groupable and non-groupable entries asserting the top
     row's running balance equals `endingBalanceCents`.
- **Verification:** Run `packages/domain/src/bookkeeping/register.test.ts`.

### BUG-117: `determineCommunicationPlaceholderContext` misclassifies `"donation_thank_you"` templates as `"checkout"`

- **Severity:** Medium
- **Location:** `packages/domain/src/communicationPlaceholders.ts:155-190,421-478`
  (`determineCommunicationPlaceholderContext`, `communicationPlaceholderDefinitions`)
- **Problem:** `determineCommunicationPlaceholderContext` has no `"donation_thank_you"` branch and
  classifies `{donationAmount}`/`{donationLevel}` as `"checkout"`. Validating
  `donationThankYouTemplate` therefore flags `{recipientName}`, `{organizationName}`,
  `{donationDate}`, `{paymentMethod}`, `{donationDetails}`, `{personalNote}`, and
  `{taxAcknowledgment}` as `incompatible_context`, and `templateMatchesCommunicationContext` returns
  `false`. Additionally, `{recipientName}` and `{organizationName}` omit `"checkout"` from their
  `contexts` arrays despite being used in checkout reminder templates.
- **Evidence:** `packages/domain/src/communicationPlaceholders.ts:155-190,421-478`.
- **Fix Plan:**
  1. Add an explicit `"donation_thank_you"` detection branch in
     `determineCommunicationPlaceholderContext` (matching `"donation thank-you"` and
     donation-thank-you-only placeholders) before the `"checkout"` check.
  2. Add `"checkout"` to `contexts` for `{recipientName}` and `{organizationName}`.
  3. Add unit tests validating `donationThankYouTemplate` and `checkoutReminderTemplates` return
     zero context errors.
- **Verification:** Run `packages/domain/src/communicationPlaceholders.test.ts`.

### BUG-118: `startOfLocalDate` / `endOfLocalDate` return `null` on midnight spring-forward DST transition dates

- **Severity:** Medium
- **Location:** `packages/domain/src/statusAutomation.ts:65-75` (`startOfLocalDate`,
  `endOfLocalDate`)
- **Problem:** In IANA timezones that spring forward at midnight (`00:00` -> `01:00`, e.g.,
  `America/Havana`, `America/Santiago`, `America/Asuncion`, `Africa/Cairo`), local `00:00` does not
  exist. `zonedLocalDateTimeToUtc("${datePart}T00:00", timezone)` returns `null`, causing
  `startOfLocalDate`, `endOfLocalDate`, and `rsvpDeadlineFromDate` to return `null`,
  `compilePublicationDeadline` to throw `"Invalid publication deadline."`, and `performanceHasEnded`
  to return `false` forever.
- **Evidence:** `packages/domain/src/statusAutomation.ts:65-75`.
- **Fix Plan:**
  1. When `zonedLocalDateTimeToUtc("${datePart}T00:00", timezone)` returns `null` for a valid
     `YYYY-MM-DD` date and valid timezone, find the exact first UTC instant whose local date in
     `timezone` equals `datePart` (e.g., binary search across the gap between `${prevDate}T23:00`
     and `${datePart}T02:00`).
  2. Add unit tests for `America/Havana` on `2026-03-08` and `2026-03-07`.
- **Verification:** Run `packages/domain/src/statusAutomation.test.ts` and
  `donationPublications.test.ts`.

### BUG-119: `renderRosterCsv` and `renderEventRsvpCsv` interpolate `performerLabel` into CSV headers without escaping or formula neutralization

- **Severity:** Medium
- **Location:** `packages/domain/src/rosterCsv.ts:394` (`renderRosterCsv`),
  `packages/domain/src/eventRsvpCsv.ts:98` (`renderEventRsvpCsv`)
- **Problem:** Both functions interpolate Organization-configurable `performerLabel` directly into
  the header template string without `escapeCsvField`. A `performerLabel` containing a comma, quote,
  or spreadsheet formula prefix (`=`, `+`, `-`, `@`) breaks column alignment / CSV round-tripping or
  allows CSV formula injection in the header cell.
- **Evidence:** `rosterCsv.ts:394`, `eventRsvpCsv.ts:98`.
- **Fix Plan:**
  1. Build both headers from an array mapped through `escapeCsvField` (matching
     `attendanceReportCsv.ts:60-70`).
  2. Add unit tests with `performerLabel = 'Voice Part, Section'` and `'=CMD()'` asserting valid
     escaped CSV headers.
- **Verification:** Run `rosterCsv.test.ts` and `eventRsvpCsv.test.ts`.

### BUG-120: `parseMusicCsvWithRows` catches its own `maximumRows` `MusicCsvError` inside the per-row `try/catch`

- **Severity:** Medium
- **Location:** `packages/domain/src/musicCsv.ts:313-345` (`parseMusicCsvWithRows`)
- **Problem:** Unlike `parseMusicCsv`, the
  `if (pieces.length >= maximumRows) throw new MusicCsvError(...)` guard sits inside the per-row
  `try/catch`. Exceeding `maximumRows` (e.g., 550 rows with `maximumRows = 500`) records 50
  duplicate row errors and still returns 500 parsed pieces instead of aborting with a file-level
  limit error.
- **Evidence:** `packages/domain/src/musicCsv.ts:323-336`.
- **Fix Plan:**
  1. Move `if (pieces.length >= maximumRows) throw new MusicCsvError(...)` outside the per-row
     `try/catch` block.
  2. Add a unit test verifying `parseMusicCsvWithRows` throws `MusicCsvError` when row count exceeds
     `maximumRows`.
- **Verification:** Run `packages/domain/src/musicCsv.test.ts`.

### BUG-121: `splitFileToNewTrackImportGroup` can generate duplicate `groupId`, and `moveFilesBetweenTrackImportGroups` silently drops files on missing target group

- **Severity:** Medium
- **Location:** `packages/domain/src/practiceTrackMatching/grouping.ts:270-319`
  (`moveFilesBetweenTrackImportGroups`, `splitFileToNewTrackImportGroup`)
- **Problem:**
  1. `splitFileToNewTrackImportGroup` computes `group-${groups.length + 1}` instead of delegating to
     `splitFilesToNewTrackImportGroup`'s `nextUniqueGroupId`, creating a duplicate `groupId` (e.g.
     `"group-2"`) whenever an earlier group was removed.
  2. `moveFilesBetweenTrackImportGroups` removes files from their source group before checking
     whether `targetGroupId` exists, silently dropping the files if `targetGroupId` is not found.
- **Evidence:** `packages/domain/src/practiceTrackMatching/grouping.ts:270-319`.
- **Fix Plan:**
  1. In `splitFileToNewTrackImportGroup`, pass `newGroupId` directly to
     `splitFilesToNewTrackImportGroup(groups, [clientFileId], newGroupId)`.
  2. In `moveFilesBetweenTrackImportGroups`, return `[...groups]` early if
     `!groups.some((g) => g.groupId === targetGroupId)`.
  3. Add unit tests for both edge cases in `grouping.test.ts`.
- **Verification:** Run `packages/domain/src/practiceTrackMatching/grouping.test.ts`.

### BUG-122: `previewContactImport` ignores SMS suppression preservation when computing `suppressionPreserved`

- **Severity:** Low
- **Location:** `packages/domain/src/contactImport.ts:536-550` (`previewContactImport`)
- **Problem:** When an existing contact has `smsStatus: "unsubscribed"` or `"suppressed"` and the
  CSV has `smsStatus: "subscribed"`, `mergeContactImportIntoExisting` preserves the SMS suppression,
  but `previewContactImport` only checks `existing.emailStatus`, misreporting
  `suppressionPreserved: false` and `suppressedPreserved: 0`.
- **Evidence:** `packages/domain/src/contactImport.ts:541-545`.
- **Fix Plan:**
  1. Check both `emailStatus` and `smsStatus` in `previewContactImport`'s `preserved` calculation.
  2. Add a unit test for SMS suppression preservation in `contactImport.test.ts`.
- **Verification:** Run `packages/domain/src/contactImport.test.ts`.

### BUG-123: `getFirstName` breaks when the first name equals/contains the last name or a compound surname has multiple spaces

- **Severity:** Low
- **Location:** `packages/domain/src/name.ts:169-176` (`getFirstName`)
- **Problem:** `getFirstName` uses `trimmed.indexOf(lastName)` instead of tokenizing like
  `getLastName`. `getFirstName("Taylor Taylor")` returns `""`, `getFirstName("Mary-Jane Jane")`
  returns `"Mary-"`, and `getFirstName("Anna   de   la   Cruz")` returns `""`.
- **Evidence:** `packages/domain/src/name.ts:169-176`.
- **Fix Plan:**
  1. Tokenize `trimmed` on `/\s+/`, run `stripTrailingSuffixes` and `findCompoundSurnameStartIndex`,
     and return `tokens.slice(0, startIndex).join(" ")` (or `""` if
     `tokens.length <= 1 || startIndex <= 0`).
  2. Add unit tests for `"Taylor Taylor"`, `"Mary-Jane Jane"`, and `"Anna   de   la   Cruz"`.
- **Verification:** Run `packages/domain/src/name.test.ts`.

### BUG-124: `scopedRoleLanding` omits `treasurerOnly` and `treasurer`, sending standalone treasurers to `/dashboard` and dropping `?returnTo=/admin/bookkeeping`

- **Severity:** High
- **Location:** `apps/web/src/auth/postSignIn.ts:473-495` (`scopedRoleLanding`)
- **Problem:** `scopedRoleLanding` handles `websiteOnly`/`websiteEditor` and
  `boxOfficeOnly`/`boxOffice`, but omits `treasurerOnly` and `treasurer`. Standalone `treasurerOnly`
  users fall through to `/dashboard` (a member route they cannot access) instead of
  `/admin/bookkeeping`, and members with additive `treasurer` access lose
  `?returnTo=/admin/bookkeeping` during sign-in.
- **Evidence:** `apps/web/src/auth/postSignIn.ts:473-495`.
- **Fix Plan:**
  1. Add `isTreasurerPath(path)` matching `/admin/bookkeeping` (and subpaths), route
     `auth.treasurerOnly` to `returnTo` if it is a bookkeeping path or `/admin/bookkeeping`
     otherwise, and preserve `returnTo` when `auth.treasurer` is true and `requestedPath` is a
     bookkeeping path.
  2. Add unit tests in `apps/web/src/auth/postSignIn.test.ts` for `treasurerOnly` and
     `member + treasurer`.
- **Verification:** Run `npx vitest run apps/web/src/auth/postSignIn.test.ts`.

### BUG-125: Platform Administrators signing in on the product-base host receive `"No access to this Organization."`

- **Severity:** High
- **Location:** `apps/web/src/auth/postSignIn.ts:414-427,595-602` (`attemptPlatformAdminLanding`,
  `resolvePostSignInResolution`)
- **Problem:** When `baseHostnameResolved === true && !isTenantHost`, `resolvePostSignInResolution`
  calls `attemptPlatformAdminLanding`, which invokes `resolvePlatformFallback` ->
  `GET /api/platform/organization-context`. On the product-base host,
  `/api/platform/organization-context` always returns `404` (`resolveCanonicalOrganizationId` is
  `null`), which `resolvePlatformFallback` maps to `{ kind: "no_access" }`, blocking Platform
  Administrators from landing on `/platform`.
- **Evidence:** `apps/web/src/auth/postSignIn.ts:414-427,595-602` vs
  `apps/worker/src/routes/platformOperations/organizations.ts:298-307`.
- **Fix Plan:**
  1. In the `options.baseHostnameResolved === true && !isTenantHost` branch, check
     `deps.getPlatformMfaStatus(options.signal)` directly without calling
     `getPlatformOrganizationContext`: if `activePlatformAdministrator` is true, navigate to
     `returnTo` when it is a `/platform` or non-privileged path, else `/platform`.
  2. Add a regression test in `apps/web/src/auth/postSignIn.test.ts` for a Platform Administrator
     signing in on the product-base host.
- **Verification:** Run `npx vitest run apps/web/src/auth/postSignIn.test.ts`.

### BUG-126: `App.tsx` `onPopState` silently drops browser Back/Forward navigation between `AuthenticatedShell` and non-shell routes

- **Severity:** High
- **Location:** `apps/web/src/App.tsx:250-260` (`App` -> `onPopState`)
- **Problem:** `onPopState` returns early whenever
  `sessionState.status === "authenticated" && isAuthenticatedRoute(location.pathname)`.
  Consequently:
  1. Pressing Back/Forward from a non-shell route (`/`, `/login`, `/setup`, `/accept-invitation`,
     `/join-roster`) to `/admin` or `/dashboard` changes the URL bar while the UI stays stuck on the
     previous view because `AuthenticatedShell` is not mounted.
  2. Pressing Back/Forward from inside `AuthenticatedShell` to `/setup`, `/accept-invitation`,
     `/join-roster`, or `/account/dashboard` (all in `defaultAuthenticatedExactRoutes`) never
     unmounts `AuthenticatedShell`.
- **Evidence:** `apps/web/src/App.tsx:250-260`.
- **Fix Plan:**
  1. Define `isAuthenticatedShellRoute(pathname)` excluding `/setup`, `/account/dashboard`,
     `/accept-invitation`, and `/join-roster`.
  2. In `onPopState`, skip updating `appLocation` only when both the previous pathname and
     `location.pathname` satisfy `isAuthenticatedShellRoute(...)`.
  3. Add UI tests in `apps/web/src/App.ui.test.tsx` for browser Back/Forward between `/` -> `/admin`
     and `/dashboard` -> `/setup`.
- **Verification:** Run `npx vitest run --config vitest.ui.config.ts apps/web/src/App.ui.test.tsx`.

### BUG-127: `SetupView` allows live Organizations repairing a missing step to navigate Back to `modules` and overwrite live `module_config` with defaults

- **Severity:** High
- **Location:** `apps/web/src/setup/SetupView.tsx:51-53,116-133,476-486` (`SetupView`)
- **Problem:** When a launched Organization opens `/setup` to repair a missing step (e.g., `theme`
  or `data_import`), local `modules` state is initialized to hardcoded `MODULE_DEFINITIONS`
  defaults, not the live settings. The `Back` button still renders whenever `currentIndex > 0`,
  letting the user step back to `modules` and click `Continue`, which overwrites the live
  Organization's `module_config` with defaults.
- **Evidence:** `apps/web/src/setup/SetupView.tsx:51-53,476-486`.
- **Fix Plan:**
  1. Hide the `Back` button (or restrict backward navigation strictly to uncompleted steps) when
     `setupState.setup.launched` is `true`.
  2. Add a UI test for a launched Organization with missing `theme` step verifying the user cannot
     navigate back to `modules` and overwrite live module settings.
- **Verification:** Run setup UI tests.

### BUG-128: `useOfflineCopies` returns revoked `blob:` URLs after re-saving a track and leaks object URL refCounts on scope change/unmount

- **Severity:** High
- **Location:** `apps/web/src/offline/useOfflineCopies.ts:53-60,84-102` (`useOfflineCopies`)
- **Problem:**
  1. `resolveOfflineUrl(fileId)` caches `blob:` URLs in `urls.current[fileId]`, but
     `saveOfflineCopy` / `ensureOfflineCopies` never invalidate `urls.current[fileId]` when
     `saveOfflineAudio` revokes the old object URL (`forceRevokeUrl`), so subsequent reads return a
     revoked `blob:` URL.
  2. `offlineAudioUrl` increments `refCount` in `mediaStore.ts`, but `useOfflineCopies` never calls
     `releaseOfflineAudioUrl` on `scope` change or unmount, leaking object URLs in
     `activeUrlEntries`.
- **Evidence:** `apps/web/src/offline/useOfflineCopies.ts:53-60,84-102`.
- **Fix Plan:**
  1. Delete/release `urls.current[fileId]` when `saveOfflineCopy` or `ensureOfflineCopies` writes a
     track.
  2. In the `[scope]` cleanup effect (and on unmount), call `releaseOfflineAudioUrl(scope, fileId)`
     for every cached entry in `urls.current` and clear `urls.current = {}`.
  3. Add regression tests in `apps/web/src/public/player/usePlayerOffline.ui.test.tsx`.
- **Verification:** Run offline player UI tests.

### BUG-129: `SaveCoordinator` `discardAll` and `saveAll` read stale `isBusy` closure state instead of `isBusyRef.current`

- **Severity:** Medium
- **Location:** `apps/web/src/persistence/SaveCoordinator.tsx:72-95,123-155` (`discardAll`,
  `saveAll`, `requestLeave`)
- **Problem:** If a registration finishes saving while the leave-confirmation dialog is open
  (`isBusyRef.current` becomes `false`), clicking "Discard changes" passes
  `if (!confirmed || isBusyRef.current)` and invokes `discardAll()`, which still closes over the
  stale `isBusy === true` and returns early without discarding any drafts before `action()`
  executes. Similarly, `saveAll` checks the closed-over `isBusy` instead of `isBusyRef.current` and
  does not flip `isBusyRef.current = true` synchronously, permitting concurrent double-saves before
  re-render.
- **Evidence:** `apps/web/src/persistence/SaveCoordinator.tsx:72-78,139-145`.
- **Fix Plan:**
  1. Check `isBusyRef.current` inside `discardAll` and `saveAll`, and synchronously set
     `isBusyRef.current = true` at the start of `saveAll`.
  2. Add a UI test covering leave confirmation after an in-flight save completes and rapid
     double-clicks on `saveAll`.
- **Verification:** Run `apps/web/src/persistence/` UI tests.

### BUG-130: `usePersistedDraft` `discard()` does nothing when `initialValue` transitions to `null` while dirty

- **Severity:** Medium
- **Location:** `apps/web/src/persistence/usePersistedDraft.ts:95-113,146-152` (`usePersistedDraft`,
  `discard`)
- **Problem:** If `initialValue` changes from a non-null record to `null` while the user has unsaved
  edits (`dirty === true`), `persisted` becomes `null` while `draft` stays non-null. Calling
  `discard()` checks `if (persisted !== null)` and returns without clearing `draft`, leaving
  `dirty === true` permanently.
- **Evidence:** `apps/web/src/persistence/usePersistedDraft.ts:146-152`.
- **Fix Plan:**
  1. Remove the `if (persisted !== null)` guard in `discard()` so
     `setDraftState(toDraftRequest(persisted))` resets `draft` to `null` and increments
     `draftRevisionRef.current += 1`.
  2. Add a unit test in `usePersistedDraft` tests verifying `discard()` clears `draft` and `dirty`
     after `initialValue` becomes `null`.
- **Verification:** Run persistence hook tests.

### BUG-131: Stale-cache repopulation and in-flight map clobbering in `getPublishedOrganizationProjection`

- **Severity:** Medium
- **Location:** `apps/web/src/api/public.ts:107-210` (`clearPublishedOrganizationProjectionCache`,
  `getPublishedOrganizationProjection`)
- **Problem:**
  1. If `clearPublishedOrganizationProjectionCache()` is called while a fetch is in flight (e.g., on
     website publish or sign-out), the resolving older request unconditionally writes its stale
     response back into `projectionCache`.
  2. When a `bypassCache: true` fetch replaces `inFlightProjectionRequests.get(hostKey)`, the older
     request's `finally` block unconditionally runs `inFlightProjectionRequests.delete(hostKey)`,
     evicting the newer in-flight entry and allowing stale overwrites.
- **Evidence:** `apps/web/src/api/public.ts:185-208`.
- **Fix Plan:**
  1. Track a monotonic cache generation counter (incremented on clear and `bypassCache`), only
     writing to `projectionCache` if the generation still matches, and in `finally` only delete from
     `inFlightProjectionRequests` if `inFlightProjectionRequests.get(hostKey) === fetchPromise`.
  2. Add unit tests in `apps/web/src/api/public.test.ts` for cache clear during an in-flight fetch
     and overlapping `bypassCache` calls.
- **Verification:** Run `apps/web/src/api/public.test.ts`.

### BUG-132: `chunkRecovery` causes an infinite reload loop when `window.sessionStorage` is unavailable

- **Severity:** Medium
- **Location:** `apps/web/src/offline/chunkRecovery.ts:51-71` (`recordReloadAttempt`)
- **Problem:** When `resolveSessionStorage()` returns `null` (e.g., `SecurityError` in
  restricted/sandboxed contexts), `recordReloadAttempt` returns `true` unconditionally, triggering
  `window.location.reload()` on every load for a persistent chunk error in an infinite loop.
- **Evidence:** `apps/web/src/offline/chunkRecovery.ts:56-58`: `if (!storage) { return true; }`.
- **Fix Plan:**
  1. Return `false` when `!storage` (matching the `catch` block at line 69).
  2. Add a unit test in `chunkRecovery.test.ts` asserting `attemptChunkRecoveryReload` does not
     reload when `sessionStorage` is unavailable.
- **Verification:** Run `apps/web/src/offline/chunkRecovery.test.ts`.

### BUG-133: Unhandled `URIError` in `contactSignupRoute` crashes the app on malformed percent-encoding

- **Severity:** Medium
- **Location:** `apps/web/src/appRouting.tsx:322-331` (`contactSignupRoute`)
- **Problem:** Navigating to `/contacts/signup/%E0%A4%A` or `/contacts/signup/100%` throws a
  synchronous `URIError` from `decodeURIComponent(rawSegment)` during render with no ErrorBoundary,
  crashing the entire React tree to a blank screen.
- **Evidence:** `apps/web/src/appRouting.tsx:327`:
  `const decodedToken = rawSegment ? decodeURIComponent(rawSegment) : null;`.
- **Fix Plan:**
  1. Wrap `decodeURIComponent(rawSegment)` in `try/catch`, falling back to `rawSegment` (or `null`)
     on `URIError`.
  2. Add a UI test navigating to `/contacts/signup/%E0%A4%A` and asserting `PublicContactSignupView`
     renders gracefully.
- **Verification:** Run `apps/web/src/App.ui.test.tsx`.

### BUG-134: `AcceptInvitationView` never renders `errorMessage` when retrying a pending profile connection fails

- **Severity:** Medium
- **Location:** `apps/web/src/auth/AcceptInvitationView.tsx:129-136,183-250`
  (`AcceptInvitationView`)
- **Problem:** In the `state.status === "success"` branch (`profileLinkStatus === "pending"`),
  clicking "Retry profile connection" invokes `acceptInvitation()`. On failure,
  `setErrorMessage(...)` is called, but `errorMessage` is only rendered in
  `state.status === "ready"` (line 284) and never in `state.status === "success"`, so retry failures
  are completely silent.
- **Evidence:** `apps/web/src/auth/AcceptInvitationView.tsx:130-136,183-250`.
- **Fix Plan:**
  1. Render
     `{errorMessage ? <p className="notice notice--error" role="alert">{errorMessage}</p> : null}`
     in the `state.status === "success"` card.
  2. Add a UI test where retrying a pending profile connection fails and assert the alert renders.
- **Verification:** Run `AcceptInvitationView` UI tests.

### BUG-135: `SetupDataImportStep` `file.text()` race overwrites newer file state and applies stale column mappings to the wrong CSV

- **Severity:** Medium
- **Location:** `apps/web/src/setup/SetupDataImportStep.tsx:173-214,244` (`handleFileChange`,
  `importData`)
- **Problem:** Selecting a large `fileA` and then clearing it or selecting a smaller `fileB` before
  `fileA.text()` resolves lets `fileA.text().then(...)` overwrite `csv`, `headers`, `inspection`,
  and `mappings` while `state.file` is `null` or `fileB`. Clicking Import then runs
  `mapImportColumns` on `fileB`'s bytes using `fileA`'s mappings.
- **Evidence:** `apps/web/src/setup/SetupDataImportStep.tsx:180-214`: `.then` and `.catch`
  unconditionally update state without checking `current.file === file`.
- **Fix Plan:**
  1. Guard `.then` and `.catch` updates with `if (current.file !== file) return current;` (or a
     per-kind monotonic request ID ref).
  2. Add a UI test resolving two overlapping `file.text()` promises out of order and asserting the
     second file's headers and mappings win.
- **Verification:** Run setup data-import UI tests.

### BUG-136: Editing any transfer or deposit entry in `EntryDrawer` always fails with HTTP 409 and exposes locked fields

- **Severity:** High
- **Location:** `apps/web/src/account/bookkeeping/EntryDrawer.tsx:290-354,405-415,904-925`
  (`resolveEntryKind`, `resolveDrawerContext`, `submitEntryForm`, `EntryDrawerFields`)
- **Problem:** Opening any transfer or deposit entry (`entryKind === "transfer" | "deposit"`) for
  editing collapses `entryKind` to `"expense"`, renders a required Expense Category `<select>`
  initialized to `""`, leaves Date/Amount/Split unlocked, and unconditionally sends
  `categoryId: categoryId || null` on save—which fails HTML5 validation or backend HTTP 409
  (`transfer_entry_immutable` / categories disallowed on transfer/deposit legs).
- **Evidence:** `EntryDrawer.tsx:295,333-348,405-414`.
- **Fix Plan:**
  1. Add
     `isTransferOrDeposit = activeEntry?.entryKind === "transfer" || activeEntry?.entryKind === "deposit"`
     in `resolveDrawerContext`.
  2. Include `isTransferOrDeposit` in `lockCoreFields`, disable `canSplit`, hide Category and
     Event/Series fields, and omit `categoryId`, `splits`, `eventId`, and `seriesId` from the
     `updateBookkeepingEntry` payload for transfer/deposit entries.
  3. Add a UI test editing a deposit/transfer entry's memo and verifying it succeeds without
     requiring a category.
- **Verification:** Run `apps/web/src/account/bookkeeping/` UI tests.

### BUG-137: `NeedsCategoryLineRow` permanently holds empty `categoryId` when `categoriesQuery` resolves after `detailQuery`

- **Severity:** High
- **Location:** `apps/web/src/account/bookkeeping/ImportTab.tsx:684-696,773-792,1463-1521`
  (`ReviewDraftStep`, `NeedsCategoryLineRow`)
- **Problem:** After creating a bank CSV import draft, `createImportMutation.onSuccess` seeds
  `detailQuery` in cache and immediately renders `ReviewDraftStep` without waiting for
  `categoriesQuery.isPending`. `NeedsCategoryLineRow` mounts with `activeCategories = []`,
  initializing `categoryId` and `splits[*].categoryId` to `""`. Once `categoriesQuery` loads, React
  state remains `""` while the `<select>` displays the first option: single-category save stays
  disabled until changed twice, and split mode submits `categoryId: ""` (failing UUID validation).
- **Evidence:** `ImportTab.tsx:773,1483-1494,1519-1520`.
- **Fix Plan:**
  1. Gate `ReviewDraftStep` on `detailQuery.isPending || categoriesQuery.isPending` (with an error
     state for `categoriesQuery.isError`).
  2. Derive `effectiveCategoryId = categoryId || defaultCategoryId` in `NeedsCategoryLineRow` and
     include `splits.some((s) => !s.categoryId)` in `saveDisabled`.
  3. Add a UI test where `categoriesQuery` resolves after `detailQuery` is seeded.
- **Verification:** Run bookkeeping `ImportTab` UI tests.

### BUG-138: `ProgramRecognitionPanel` attributes "In review" listings to the wrong publication when "All programs" is selected

- **Severity:** High
- **Location:**
  `apps/web/src/account/components/DonationsManager/ProgramRecognitionPanel.tsx:64-79,152-181,315-323`
  (`ProgramRecognitionPanel`, `handleMarkIncluded`, `refresh`)
- **Problem:** When the Program filter is `""` ("All programs") on the **In review** tab,
  `activePublicationId` silently falls back to `data?.currentPublication?.id`. Clicking **Mark
  included** on a listing belonging to an older publication (e.g., "Fall Concert") sends the newer
  publication's ID ("Winter Concert"), silently moving the listing to the wrong publication.
  Additionally, `refresh()` omits invalidating
  `["organization", "donations", "publication-review"]`.
- **Evidence:** `ProgramRecognitionPanel.tsx:64-79,152-181,315-323`.
- **Fix Plan:**
  1. For row-level **Mark included**, target `listing.publicationId ?? activePublicationId`; for
     bulk marking across multiple publications, require selecting a specific publication (or group
     per listing's own `publicationId`).
  2. In `refresh()`, also invalidate `["organization", "donations", "publication-review"]`.
  3. Add a UI test marking an older publication's listing included while "All programs" is selected.
- **Verification:** Run DonationsManager UI tests.

### BUG-139: Partial or total Stripe reconciliation apply failures are silently reported as a green success banner

- **Severity:** High
- **Location:**
  `apps/web/src/account/components/PlatformOperations/StripePaymentReconciliation.tsx:331-339`
  (`handleApplySubmit`), `apps/web/src/account/components/PlatformOperations/shared.ts:191-204`
  (`formatApplySuccessMessage`)
- **Problem:** `POST .../stripe-reconciliation/apply` returns HTTP 200 even when per-candidate
  repairs fail (`failedCount > 0`, `results[].status === "failed"`). `handleApplySubmit` ignores
  `failedCount`, `skippedCount`, and `results`, closes the dialog, and renders a green
  `notice--success` banner (`"Applied reconciliation repairs: 0 records updated..."`).
- **Evidence:** `StripePaymentReconciliation.tsx:331-339`, `shared.ts:191-204`.
- **Fix Plan:**
  1. Inspect `result.failedCount`, `result.skippedCount`, and `result.results` in
     `handleApplySubmit`: set an error alert summarizing failures when `result.failedCount > 0`, and
     only show the success banner when `result.appliedCount > 0` (including `skippedCount` when
     non-zero).
  2. Add a UI test returning `{ appliedCount: 0, failedCount: 2, results: [...] }` and asserting an
     error alert is displayed.
- **Verification:** Run PlatformOperations Stripe reconciliation UI tests.

### BUG-140: `useAccumulatedPublications` drops page 1 of publications when paginating from a warm cache

- **Severity:** Medium
- **Location:** `apps/web/src/account/components/DonationsManager/PublicationSettings.tsx:253-270`,
  `apps/web/src/account/components/DonationsManager/PublicationReview.tsx:295-312`
  (`useAccumulatedPublications`)
- **Problem:** When `query.data` is already populated from cache on mount, `lastPublicationsData`
  initializes to `query.data` while `loadedPublications` initializes to `[]`, so Page 1 is never
  merged into `loadedPublications`. Clicking **More publications** merges `([], page2)`, permanently
  dropping Page 1 from `allPublications` and dropdowns.
- **Evidence:** `PublicationSettings.tsx:253-270`, `PublicationReview.tsx:295-312`.
- **Fix Plan:**
  1. Initialize `loadedPublications` with
     `useState<readonly DonationPublication[]>(() => query.data?.publications ?? [])` in both files
     (or extract a shared hook).
  2. Add a UI test mounting with a pre-populated Page 1 cache, loading Page 2, and asserting both
     pages appear.
- **Verification:** Run DonationsManager publication UI tests.

### BUG-141: `PublicationReview` only refetches the active filter key after `setDonationInclusion`, causing `409 inclusion_revision_conflict`

- **Severity:** Medium
- **Location:** `apps/web/src/account/components/DonationsManager/PublicationReview.tsx:34-65`
  (`PublicationReview`, `include`)
- **Problem:** `include()` calls `await query.refetch()` for only the active filter key (e.g.,
  `filter = "review"`). Switching back to `"all"` within `staleTime` (30s) serves stale
  `inclusionRevision`, so clicking **Mark included** or **Correct inclusion** fails with HTTP 409
  `inclusion_revision_conflict`.
- **Evidence:** `PublicationReview.tsx:55-64`.
- **Fix Plan:**
  1. Call
     `await queryClient.invalidateQueries({ queryKey: ["organization", "donations", "publication-review"] })`
     instead of only `query.refetch()`.
  2. Add a UI test toggling between `"all"` and `"review"` after an inclusion update.
- **Verification:** Run DonationsManager `PublicationReview` UI tests.

### BUG-142: `PublicationSettings` traps user in "Start next publication" mode with no cancel path and leaves `publication-review` stale

- **Severity:** Medium
- **Location:**
  `apps/web/src/account/components/DonationsManager/PublicationSettings.tsx:17-48,69-77,99,125-149`
  (`PublicationSettings`, `handleCloseCurrentWindow`)
- **Problem:** Confirming **Start next publication** sets `starting = true`, disabling the
  publication selector and hiding `<CurrentPublicationActions>` with no Cancel button
  (`setStarting(false)` only runs after a successful `save()`). Additionally, saving a publication
  or closing the current window does not invalidate
  `["organization", "donations", "publication-review"]`.
- **Evidence:** `PublicationSettings.tsx:43,99,125,146`.
- **Fix Plan:**
  1. Render a **Cancel** button while `starting` is `true` that resets `starting` to `false` and
     discards the draft.
  2. Invalidate `["organization", "donations", "publication-review"]` in both `save` and
     `handleCloseCurrentWindow`.
  3. Add a UI test entering and canceling "Start next publication".
- **Verification:** Run DonationsManager `PublicationSettings` UI tests.

### BUG-143: `ManualDonationModal` initializes `receivedDate` to UTC before Organization timezone loads and never refreshes on open

- **Severity:** Medium
- **Location:** `apps/web/src/account/components/DonationsManager/ManualDonationModal.tsx:32`
  (`ManualDonationModal`)
- **Problem:** Because `DonationsManager` keeps `ManualDonationModal` mounted while `timezone`
  defaults to `"UTC"`, `useState(() => datePartInTimeZone(new Date(), timezone))` freezes
  `receivedDate` to the UTC date (tomorrow's date in evening US timezones) and never updates when
  `timezone` resolves or when the modal reopens on a new day.
- **Evidence:** `ManualDonationModal.tsx:32`, `DonationsManager.tsx:473`.
- **Fix Plan:**
  1. Reset `receivedDate` (and form state) using the current `timezone` and `new Date()` whenever
     `open` transitions to `true` (or mount the form body only when `open` is `true`).
  2. Add a UI test opening the modal after `timezone` updates from `"UTC"` to
     `"America/Los_Angeles"` at 01:00 UTC.
- **Verification:** Run `ManualDonationModal` UI tests.

### BUG-144: `SendThankYouEmailDialog` loses a newly typed personal note when clicking "Customize full message"

- **Severity:** Medium
- **Location:**
  `apps/web/src/account/components/DonationsManager/SendThankYouEmailDialog.tsx:133-167,274-284,307,369-373`
  (`SendThankYouEmailDialogBody`)
- **Problem:** Typing a personal note and immediately clicking **Customize full message** triggers
  `onBlur` (starting a `previewQuery` refetch with `placeholderData: keepPreviousData`) and
  immediately runs `onStartCustomizing`, which copies the stale pre-note `preview.contentMarkdown`
  into `customBody`. On submit, line 307 sends `personalNote: ""` in customizing mode, dropping the
  note.
- **Evidence:** `SendThankYouEmailDialog.tsx:274-284,307,369-373`.
- **Fix Plan:**
  1. Disable **Customize full message** while
     `previewQuery.isFetching || personalNote.trim() !== appliedPersonalNote` (or await the fresh
     preview before entering `customizing` mode).
  2. Add a UI test typing a note and clicking **Customize full message** directly.
- **Verification:** Run `SendThankYouEmailDialog` UI tests.

### BUG-145: `SharePanel` displays live share links and QR codes for expired/closed ticket bundles

- **Severity:** Medium
- **Location:** `apps/web/src/account/components/Ticketing/SharePanel.tsx:44-55` (`SharePanel`)
- **Problem:** `SharePanel` filters `bundles` with only `bundle.isActive`, ignoring
  `saleEndAt`/`effectiveSaleEndAt`, so expired bundles whose sales are closed continue showing live
  QR codes and share links.
- **Evidence:** `SharePanel.tsx:45` (contrast `BundleCard.tsx:25-39`).
- **Fix Plan:**
  1. Filter `bundles` using the same sale-end check as `BundleCard.tsx`
     (`saleEnd !== null && nowMs < saleEnd`).
  2. Add a UI test with an active bundle whose `saleEndAt` is in the past, asserting it is hidden
     from `SharePanel`.
- **Verification:** Run Ticketing `SharePanel` UI tests.

### BUG-146: `DoorAccessQrDialog` keeps showing an active QR code after the 24-hour door-access window closes

- **Severity:** Medium
- **Location:** `apps/web/src/account/components/Ticketing/DoorAccessQrDialog.tsx:313,421-443`
  (`DoorAccessQrDialogContent`)
- **Problem:** `windowClosed` flips to `true` when the 24-hour post-showtime window ends, but line
  421 checks only `status?.active && absoluteUrl`, keeping `<ActiveDoorAccessBody>` rendered with
  the expired QR code and active action buttons instead of `<InactiveDoorAccessBody>`.
- **Evidence:** `DoorAccessQrDialog.tsx:313,421-425`.
- **Fix Plan:**
  1. Gate `<ActiveDoorAccessBody>` on
     `status?.active && absoluteUrl && !windowClosed && (!status.expiresAt || Date.parse(status.expiresAt) > nowMs)`.
  2. Add a UI test advancing the clock past the 24-hour window while `status.active` is cached
     `true`.
- **Verification:** Run `DoorAccessQrDialog` UI tests.

### BUG-147: `DepositLinkDialog` hides open-receipts load errors and renders mutation errors behind the open modal

- **Severity:** Medium
- **Location:** `apps/web/src/account/bookkeeping/ImportTab.tsx:1174-1197,1244-1250`
  (`DepositLinkDialog`)
- **Problem:** `DepositLinkDialog` ignores `openReceiptsQuery.isError` (falsely showing
  `"No open Checks & cash receipts..."`) and forwards `reconstructDepositMutation.onError` to the
  parent behind the modal overlay, leaving mutation failures invisible inside the dialog.
- **Evidence:** `ImportTab.tsx:1187-1189,1244-1250`.
- **Fix Plan:**
  1. Render an explicit error alert for `openReceiptsQuery.isError` and local
     `reconstructDepositMutation` errors inside `DepositLinkDialog`.
  2. Add UI tests for both error paths.
- **Verification:** Run bookkeeping `ImportTab` UI tests.

### BUG-148: Failed CSV preview in `ImportTab` leaves the previous file's valid preview/mapping active with the new file's `csvText`

- **Severity:** Medium
- **Location:** `apps/web/src/account/bookkeeping/ImportTab.tsx:240-257,586-595`
  (`UploadMappingStep.handleFileChange`, `CsvMappingPreview`)
- **Problem:** Selecting an invalid `File B` after a valid `File A` updates `fileName` and `csvText`
  without clearing `preview`/`mapping`, and `file.text()` has no `.catch()`. If `previewMutation`
  fails for `File B`, `File A`'s preview and **Start review** button remain enabled, submitting
  `File B`'s text with `File A`'s mapping.
- **Evidence:** `ImportTab.tsx:249-256,589`.
- **Fix Plan:**
  1. Reset `preview`, `mapping`, and `csvText` at the start of `handleFileChange`, add `.catch()` to
     `file.text()`, and disable **Start review** while `previewMutation.isPending`.
  2. Add a UI test uploading a valid CSV followed by an invalid CSV.
- **Verification:** Run bookkeeping `ImportTab` UI tests.

### BUG-149: Filtered/excluded register group rows display stale `label`, `count`, and `totalAmountCents`

- **Severity:** Medium
- **Location:** `apps/web/src/account/bookkeeping/RegisterTab.tsx:774-820`
  (`filterRegisterRowsBySearch`, `filterRowsExcludingIds`)
- **Problem:** When `filterRowsExcludingIds` (splitting open receipts from deposit history) or
  `filterRegisterRowsBySearch` removes entries from a grouped derived row, it preserves the original
  `row.label`, `row.count`, and `row.totalAmountCents`, displaying e.g. `"Show 3 donations"` for
  `+$150.00` when only 1 entry (`+$50.00`) remains in the group.
- **Evidence:** `RegisterTab.tsx:793-796,813-816`.
- **Fix Plan:**
  1. Recompute `count`, `totalAmountCents`, and `label` (or unwrap a 1-entry subset into a single
     `rowType: "entry"` row) whenever the filtered subset is smaller than `row.entries`.
  2. Add a UI test with 3 same-day cash donations (1 deposited, 2 open) asserting the history row
     shows 1 entry and `$50.00`.
- **Verification:** Run bookkeeping `RegisterTab` UI tests.

### BUG-150: Missing bookkeeping query-cache invalidations serve stale data across Register, Reports, Reconciliation, and Settings tabs

- **Severity:** Medium
- **Location:** `apps/web/src/account/bookkeeping/SettingsTab.tsx:660-669,711-714,855-875`,
  `ImportTab.tsx:221-237,698-708`, `TransferDialogs.tsx:14-23`, `RegisterTab.tsx:1039-1045`,
  `EntryDrawer.tsx:1133-1141`
- **Problem:** Because `appQueryClient` sets `staleTime: 30_000`, mutations across bookkeeping omit
  dependent query keys (e.g., Settings/category edits omit
  `register`/`reports`/`status`/`reconciliations`; CSV imports omit
  `reports`/`reconciliations`/`status`; deposits/payouts omit `reports`/`reconciliations`; entry
  edits omit `reconciliations`/`bookkeepingEvents`), causing tab switches within 30s to display
  stale balances, Form 990 mappings, and reconciliation candidates.
- **Evidence:** `SettingsTab.tsx:711-714`, `ImportTab.tsx:698-708`, `TransferDialogs.tsx:14-23`,
  `EntryDrawer.tsx:1133-1141`.
- **Fix Plan:**
  1. Centralize bookkeeping invalidation helpers covering all affected query key prefixes
     (`register`, `reports`, `bookkeepingStatus`, `bookkeepingOpenReceipts`,
     `bookkeepingReconciliations`, `bookkeepingEvents`).
  2. Add UI tests verifying Settings/category/deposit/import mutations invalidate dependent tabs.
- **Verification:** Run bookkeeping UI test suites.

### BUG-151: Unhandled error states in `ReconciliationSnapshotsPanel`, `EventFinancialPanel`, and `SettingsTab.archiveMutation` show misleading empty states or fail silently

- **Severity:** Medium
- **Location:** `apps/web/src/account/bookkeeping/ReportsTab.tsx:483-508`,
  `ExtendedReportPanels.tsx:325-336`, `SettingsTab.tsx:660-669`
- **Problem:** `ReconciliationSnapshotsPanel` and `EventFinancialPanel` never check `isError`
  (rendering `"No completed reconciliations yet."` / `"Create a performance..."` on fetch failure),
  and `SettingsTab.archiveMutation` has no `onError` handler or error display so archive/restore
  failures are silent.
- **Evidence:** `ReportsTab.tsx:483-508`, `ExtendedReportPanels.tsx:325-336`,
  `SettingsTab.tsx:660-669`.
- **Fix Plan:**
  1. Add explicit `isError` alert states in `ReconciliationSnapshotsPanel` and
     `EventFinancialPanel`, and wire `onError` alert feedback in `SettingsTab.archiveMutation`.
  2. Add UI tests for failed query/mutation responses in all three components.
- **Verification:** Run bookkeeping Reports and Settings UI tests.

### BUG-152: `EntryDrawer` does not track split-line edits in `dirty` state, discarding unsaved splits without confirmation

- **Severity:** Medium
- **Location:** `apps/web/src/account/bookkeeping/EntryDrawer.tsx:971-1010,1117-1131`
  (`isEntryDraftDirty`, `EntryDrawerForm`)
- **Problem:** `isEntryDraftDirty` never compares `splits`. Editing, adding, or removing split lines
  on an existing split entry without changing top-level fields leaves `dirty === false`, so closing
  the drawer discards the edits without prompting.
- **Evidence:** `EntryDrawer.tsx:971-1010`.
- **Fix Plan:**
  1. Pass initial and current `splits` to `isEntryDraftDirty` and compare length and per-row fields
     (`categoryId`, `amountText`, `eventId`, `seriesId`, `memo`).
  2. Add a UI test editing a split line and clicking Cancel to assert the unsaved-changes
     confirmation appears.
- **Verification:** Run `EntryDrawer` UI tests.

### BUG-153: Stripe reconciliation pagination history is corrupted when preview requests fail

- **Severity:** Medium
- **Location:**
  `apps/web/src/account/components/PlatformOperations/StripePaymentReconciliation.tsx:280-309`
  (`handleRunPreview`, `handleNextPage`, `handlePreviousPage`)
- **Problem:** `setCursorHistory` runs before `await runPreviewPage(...)` resolves (and
  `runPreviewPage` catches errors without rethrowing). A failed Next/Previous/Run Preview request
  corrupts `cursorHistory`, falsely enabling or permanently disabling **Previous page**.
- **Evidence:** `StripePaymentReconciliation.tsx:280-309`.
- **Fix Plan:**
  1. Have `runPreviewPage` return `Promise<boolean>` (or apply the `cursorHistory` transition inside
     `runPreviewPage` only after `previewPlatformStripeReconciliation` succeeds).
  2. Add a UI test failing Next Page and Previous Page requests and verifying pagination buttons
     remain consistent.
- **Verification:** Run `StripePaymentReconciliation` UI tests.

### BUG-154: Queue dead-letter retry returning `retry_requested` or `retry_failed` is misreported as "dismissed"

- **Severity:** Medium
- **Location:**
  `apps/web/src/account/components/PlatformOperations/QueueDeadLetterDirectory.tsx:51-56`
  (`actionMutation.onSuccess`)
- **Problem:** `POST /api/platform/job-dead-letters/:id/retry` can return
  `actionStatus: "retry_requested"` (HTTP 202) or `"retry_failed"` (HTTP 200). `onSuccess` checks
  only `result.actionStatus === "retry_queued"` and displays
  `"The dead-letter record was dismissed..."` for all other statuses.
- **Evidence:** `QueueDeadLetterDirectory.tsx:51-56`.
- **Fix Plan:**
  1. Switch exhaustively on `result.actionStatus` (`"retry_queued"`, `"retry_requested"`,
     `"retry_failed"` as warning/error, `"dismissed"`).
  2. Add UI tests for `"retry_requested"` and `"retry_failed"` responses.
- **Verification:** Run `QueueDeadLetterDirectory` UI tests.

### BUG-155: PlatformOperations directories only invalidate/patch the active filter key, serving stale cache on filter switch within 30s

- **Severity:** Medium
- **Location:** `apps/web/src/account/PlatformEmailSuppressions.tsx:116-140,163-194`,
  `apps/web/src/account/components/PlatformOperations/QueueDeadLetterDirectory.tsx:60`,
  `apps/web/src/account/components/PlatformOperations/EmailProviderFeedbackDirectory.tsx:86`
- **Problem:** With `staleTime: 30_000`, releasing an email suppression, retrying/dismissing a queue
  dead letter, or acknowledging/retrying email provider feedback only updates/invalidates the active
  filter/view query key, leaving opposite views (`"open"` vs `"all"`, `"active"` vs `"all"`, or
  unfiltered vs searched lists) stale for up to 30 seconds.
- **Evidence:** `PlatformEmailSuppressions.tsx:116-194`, `QueueDeadLetterDirectory.tsx:60`,
  `EmailProviderFeedbackDirectory.tsx:86`.
- **Fix Plan:**
  1. Invalidate the prefix keys (`["platform", "email-suppressions"]`,
     `["platform", "dead-letters"]` + `queryKeys.platform.setupStatus`, and
     `["platform", "email-feedback"]`) after mutations.
  2. Add UI tests switching views/filters immediately after a mutation.
- **Verification:** Run PlatformOperations UI tests.

### BUG-156: `AuthenticatedShell` locks `treasurer` and `treasurerOnly` accounts out of `/admin/bookkeeping`

- **Severity:** Critical
- **Location:** `apps/web/src/account/components/AuthenticatedShell/workspaces.tsx:232-380`,
  `useOrganizationShellBootstrap.ts:75-97,759-770`, `useShellNavigationChrome.ts:363-373`,
  `utils.ts:141-169`, `shell.tsx:258-267`, `apps/web/src/account/AccountView.tsx:246-254`
- **Problem:** `AuthenticatedShell` only wires `websiteEditor`/`websiteOnly` and
  `boxOffice`/`boxOfficeOnly`, omitting `treasurer` and `treasurerOnly`:
  1. `renderDelegatedMemberOrganizationPage` returns `null` for `/admin/bookkeeping`, falling
     through to `<AccessDeniedPage workspace="Organization Admin" />` and locking Treasurers out of
     Bookkeeping.
  2. `resolveWorkspacePermissions` omits `treasurer`/`treasurerOnly`, so members with
     `treasurer: true` never see the `"organization"` workspace option, while `treasurerOnly`
     accounts erroneously retain `"member"` workspace, `NotificationBell`, and
     `"Organization Member"` in `AccountView`.
- **Evidence:** `useOrganizationShellBootstrap.ts:75-85`, `workspaces.tsx:232-319`.
- **Fix Plan:**
  1. Add `treasurer` and `treasurerOnly` parity across `resolveWorkspacePermissions`,
     `visibleOrganizationGroups` (include `/admin/bookkeeping`), `workspaceEntry`,
     `resolveScopedOrganizationWorkspace`/`workspaceLabel`, `shell.tsx`
     (`!access.context.treasurerOnly`), `AccountView.tsx`, and `workspaces.tsx` (`isTreasurerRoute`
     / `TreasurerWorkspacePage` rendering
     `<BookkeepingPage canUndoReconciliation={false} enabled treasurerOnly={access.context.treasurerOnly} />`
     after MFA and `bookkeeping` module checks).
  2. Add UI tests in `AuthenticatedShell` covering both `treasurerOnly` and `member + treasurer`
     accounts navigating to `/admin/bookkeeping`.
- **Verification:** Run `AuthenticatedShell` UI tests and `auth.routing.spec.ts` / `bookkeeping` E2E
  tests.

### BUG-157: Infinite refetch and draft-overwrite loop when opening `/admin/communications?draftId=<id>`

- **Severity:** High
- **Location:** `apps/web/src/account/components/CommunicationCenter/hooks.ts:80-82,331-348`,
  `useCommunicationComposer.ts:203-230` (`refreshEvents`, `useCommunicationCenterController`,
  `resumeDraft`)
- **Problem:** Loading `/admin/communications?draftId=<id>` calls `resumeDraft(draft)` ->
  `refreshEvents()` -> `eventsQuery.refetch()` / `venuesQuery.refetch()`. Because `refreshEvents`
  depends on `[eventsQuery, venuesQuery]` (new object references on every `isFetching` toggle),
  `refreshEvents` -> `resumeDraft` -> the `useEffect` re-runs in a continuous loop, repeatedly
  refetching communications and overwriting user edits in the composer.
- **Evidence:** `CommunicationCenter/hooks.ts:80-82,331-348`.
- **Fix Plan:**
  1. Depend on `[eventsQuery.refetch, venuesQuery.refetch]` (or `queryClient.invalidateQueries`) so
     `refreshEvents` is referentially stable.
  2. Guard the initial `draftId` effect with a ref (`loadedInitialDraftIdRef`) so `resumeDraft` runs
     only once per `initialNav.draftId`.
  3. Add a UI test mounting `CommunicationCenter` with `draftId` and verifying
     `listOrganizationCommunications` is called once and edits are not overwritten.
- **Verification:** Run `CommunicationCenter` UI tests.

### BUG-158: Editing a series-linked Rehearsal silently detaches it from its Performance Series (`linked_series_id` wiped to `NULL`)

- **Severity:** High
- **Location:** `apps/web/src/account/components/EventsPage/utils.ts:57-88` (`eventRequestFrom`),
  `apps/web/src/account/components/EventsPage/EventEditorDialog/EventEditorDialog.tsx:581-623`
  (`handleTypeChange`)
- **Problem:** `eventRequestFrom` omits `linkedSeriesId`, so opening any series-linked Rehearsal in
  `EventEditorDialog` resets the series selector to `"None"` and saving any unrelated edit wipes
  `linked_series_id` to `NULL` on the server. Additionally, switching `type` from `"Rehearsal"` to
  `"Performance"` or `"Other"` clears `parentPerformanceId` but not `linkedSeriesId`, failing
  server-side Zod validation.
- **Evidence:** `EventsPage/utils.ts:71`, `EventEditorDialog.tsx:605-621`.
- **Fix Plan:**
  1. Include `linkedSeriesId: event.type === "Rehearsal" ? (event.linkedSeriesId ?? null) : null` in
     `eventRequestFrom` (and `emptyEvent`).
  2. Clear `linkedSeriesId: null` in `handleTypeChange` when switching to `"Other"` or
     `"Performance"`.
  3. Add a UI test editing a series-linked Rehearsal's title and asserting `linkedSeriesId` is
     preserved in the `updateOrganizationEvent` payload.
- **Verification:** Run `EventsPage` and `EventEditorDialog` UI tests.

### BUG-159: Verifying Organization MFA in `OrganizationAccess` does not invalidate `queryKeys.organization.access`, keeping operational pages locked until reload

- **Severity:** High
- **Location:** `apps/web/src/account/OrganizationAccess.tsx:537-579` (`verifyAccess`)
- **Problem:** `useOrganizationShellBootstrap.ts:713-719` only refreshes shell `access` when
  `["organization", "access"]` is invalidated (`event.action.type === "invalidate"`). `verifyAccess`
  calls `setAccessState(...)` (`setQueryData`) without calling
  `queryClient.invalidateQueries({ queryKey: queryKeys.organization.access })`, so navigating to
  `/admin/roster`, `/admin/events`, or `/dashboard` continues showing `OrganizationMfaPrompt` until
  a full page reload.
- **Evidence:** `OrganizationAccess.tsx:564-574` vs `changePolicy` at line 467 and
  `useOrganizationShellBootstrap.ts:713-719`.
- **Fix Plan:**
  1. Call `void queryClient.invalidateQueries({ queryKey: queryKeys.organization.access });` in
     `verifyAccess` immediately after `setAccessState(...)`.
  2. Add a UI test verifying MFA in `OrganizationAccess` and asserting
     `queryKeys.organization.access` is invalidated.
- **Verification:** Run `OrganizationAccess` UI tests and `auth.organization-mfa.spec.ts`.

### BUG-160: Adding a Profile inside Seating Manager never updates React Query's `profiles` cache, so the new singer never appears

- **Severity:** High
- **Location:**
  `apps/web/src/account/components/SeatingManager/hooks/useSeatingResources.ts:134-147`
  (`setResources`), `useSeatingMutations.ts:285-303` (`saveProfile`)
- **Problem:** `saveProfile` calls
  `setResources((c) => (c ? { ...c, profiles: [...c.profiles, created] } : c))`, but `setResources`
  only writes `seatingConfiguration`, `rosterConfiguration`, and `calendarSettings` to
  `queryClient`—omitting `queryKeys.organization.profiles`. Because `resources` is derived from
  `profilesQuery.data`, the newly created singer never appears in the Unassigned tray or seat picker
  until reload.
- **Evidence:** `useSeatingResources.ts:139-143`.
- **Fix Plan:**
  1. Write `queryClient.setQueryData(queryKeys.organization.profiles, next.profiles);` inside
     `setResources` (and invalidate `queryKeys.organization.profiles` after profile creation).
  2. Add a UI test adding a profile inside Seating Manager and asserting it immediately renders in
     the unassigned list.
- **Verification:** Run `SeatingManager` UI tests.

### BUG-161: `PublicWebsiteManager` autosave wipes the entire undo/redo stack after 1.4 seconds

- **Severity:** High
- **Location:** `apps/web/src/account/PublicWebsiteManager.tsx:318-323` (`saveDraft`),
  `apps/web/src/account/components/WebsiteVisualEditor/draftState.ts:95-103` (`draftHistoryReducer`)
- **Problem:** When the 1.4s debounced autosave finishes with
  `historyRef.current.revision === saveRevision`, `saveDraft` dispatches
  `{ type: "reset", draft: requestFrom(saved) }`, which clears `undoStack` and `redoStack` to
  `[]`—immediately disabling Undo after deleting a section or editing content.
- **Evidence:** `PublicWebsiteManager.tsx:319-321`, `draftState.ts:95-102`.
- **Fix Plan:**
  1. Dispatch `patchAfterSave` with `() => requestFrom(saved)` instead of `reset` in `saveDraft` so
     `undoStack` and `redoStack` survive autosaves.
  2. Add a UI test deleting a section, waiting for autosave, and asserting Undo restores the deleted
     section.
- **Verification:** Run `PublicWebsiteManager` / `WebsiteVisualEditor` UI tests.

### BUG-162: `SettingsForm` in `AuditionManager` nests a portal `<Dialog>` `<form>` inside the outer `<form>`, triggering premature outer submit

- **Severity:** High
- **Location:**
  `apps/web/src/account/components/AuditionManager/settings/SettingsForm.tsx:231-237,536-550`
  (`SettingsForm`)
- **Problem:** Although `<Dialog>` portals in the DOM, it is a React child of the outer `<form>`, so
  submitting the "Add venue" inner `<form>` bubbles `onSubmit` through React's synthetic event tree
  to the outer `<form>`, invoking `saveDraft()` concurrently with `saveNewVenue()` before the new
  venue is created/selected.
- **Evidence:** `SettingsForm.tsx:231-237,536-550`.
- **Fix Plan:**
  1. Move `<Dialog>` outside the outer `<form>` (wrapping in a fragment) and call
     `event.stopPropagation()` in the inner `<form>`'s `onSubmit`.
  2. Add a UI test adding a new venue inside Audition Settings and asserting `saveDraft` is not
     triggered by the venue dialog submit.
- **Verification:** Run `AuditionManager` settings UI tests.

### BUG-163: `MusicFolderReport` `ExpandedDetail` error state is unreachable on initial row expansion, showing infinite `"Loading…"`

- **Severity:** Medium
- **Location:** `apps/web/src/account/components/MusicFolderReport/view.tsx:410-427`
  (`ExpandedDetail`)
- **Problem:** `ExpandedDetail` checks
  `if (controller.detailState === "loading" || !controller.detail)` before
  `if (controller.detailState === "error")`. When the initial detail fetch fails
  (`detailState === "error"`, `detail === null`), `!controller.detail` matches first and renders
  `"Loading selected Performance details…"` forever.
- **Evidence:** `MusicFolderReport/view.tsx:416-426`.
- **Fix Plan:**
  1. Check `if (controller.detailState === "error")` before
     `if (controller.detailState === "loading" || !controller.detail)`.
  2. Add a UI test failing `getMusicFolderProfileDetail` on initial expansion and asserting the
     error alert renders.
- **Verification:** Run `MusicFolderReport` UI tests.

### BUG-164: Reverting a Folder Number edit back to its original value hides Save/Discard while permanently disabling "Mark returned"

- **Severity:** Medium
- **Location:**
  `apps/web/src/account/components/MusicFolderReport/controller.tsx:180-191,250,331-336`,
  `view.tsx:284,379-388`
- **Problem:** Editing a folder number from `"12"` to `"123"` and back to `"12"` leaves
  `drafts[key] = "12"`. `hasUnsavedDrafts` becomes `false` (hiding Save/Discard), while
  `DetailPanel` and `markReturned` check `Object.prototype.hasOwnProperty.call(drafts, key)`,
  permanently disabling "Mark returned" with no way to clear the draft.
- **Evidence:** `MusicFolderReport/controller.tsx:182`, `view.tsx:380`.
- **Fix Plan:**
  1. In `setDraft`, delete `key` from `drafts` when `value === row.folderNumber` (and check
     `drafts[key] !== row.folderNumber` in `rowHasDraft`/`DetailPanel`).
  2. Add a UI test editing a folder number and reverting it back, asserting "Mark returned" is
     re-enabled.
- **Verification:** Run `MusicFolderReport` UI tests.

### BUG-165: Uploading or removing a practice track or digital score in Music Catalog wipes unsaved metadata edits

- **Severity:** Medium
- **Location:** `apps/web/src/account/components/MusicCatalog/view.tsx:740-776` (`MusicCatalogView`)
- **Problem:** `MusicAudioTracks.onSaved` and `MusicDigitalScores.onSaved` call
  `setEditorPiece(saved, "tracks" | "scores")`, resetting `piece`, `durationInput`, `genresInput`,
  `copiesInput`, and `baseline` to the server copy and silently discarding unsaved edits on Details,
  Inventory, or Movements.
- **Evidence:** `MusicCatalog/view.tsx:746-753,763-770`.
- **Fix Plan:**
  1. Merge only the persisted track/score fields (`trackFileIds`, `scoreFileIds`, and
     `durationSeconds` if untouched) into `piece` and `baseline` instead of resetting the entire
     editor draft.
  2. Add a UI test editing a piece's title, uploading a practice track, and asserting the unsaved
     title edit is preserved.
- **Verification:** Run `MusicCatalog` UI tests.

### BUG-166: Bulk Practice Track Import skips catalog refresh on Escape/`×` close, swallows `handleResumeImport` errors, and shows raw `AbortError` on split

- **Severity:** Medium
- **Location:**
  `apps/web/src/account/components/MusicCatalog/bulkTrackImport/BulkPracticeTrackImportDialog.tsx:196-205,360-367,412-542`,
  `aiMatching.ts:236-243`
- **Problem:**
  1. Only "Done" (`handleFinish`) calls `onTracksAttached()`; closing the Results step via Escape,
     backdrop, or `×` leaves the Music Catalog stale.
  2. `handleResumeImport` has no `catch` block, causing unhandled rejections and no error feedback
     if resuming fails.
  3. Splitting a file aborts in-flight AI matching, and `runPieceMatchingStep`'s `catch` does not
     ignore `signal.aborted`, showing `"The user aborted a request."` as an error banner.
- **Evidence:** `BulkPracticeTrackImportDialog.tsx:196-205,360-367,412-542`,
  `aiMatching.ts:236-243`.
- **Fix Plan:**
  1. Call `onTracksAttached()` in `handleUploadComplete` (or `handleClose` when `attached > 0`).
  2. Add a `catch` block in `handleResumeImport` setting `resumeError`.
  3. Return early in `runPieceMatchingStep`'s `catch` when `signal.aborted` is `true`.
  4. Add UI tests for Escape-closing Results, failed resume, and splitting during AI matching.
- **Verification:** Run `bulkTrackImport` UI tests.

### BUG-167: `markNotAttending` in Seating Manager has no error handling, leaving confirmation dialog stuck on failure

- **Severity:** Medium
- **Location:**
  `apps/web/src/account/components/SeatingManager/hooks/useSeatingMutations.ts:304-323`
  (`markNotAttending`)
- **Problem:** `onConfirm` awaits `setOrganizationEventRsvp(eventId, profile.id, "No")` with no
  `try/catch`. On failure, the promise rejects unhandled, `setConfirmState(null)` never runs
  (leaving the modal stuck open), and `setError` is never called.
- **Evidence:** `useSeatingMutations.ts:313-321`.
- **Fix Plan:**
  1. Wrap `onConfirm` in `try/catch/finally`, surface failures via `setError(...)`, and close the
     confirmation dialog in `finally`.
  2. Add a UI test rejecting `setOrganizationEventRsvp` inside `markNotAttending`.
- **Verification:** Run `SeatingManager` UI tests.

### BUG-168: `EditItemDialog` hides `SetListCreditEditor` for legacy featured songs (`soloSmallGroup: true`) and wipes credits on toggle

- **Severity:** Medium
- **Location:** `apps/web/src/account/components/SetListManager/dialogs/EditItemDialog.tsx:582-605`
  (`EditItemDialog`)
- **Problem:** The "Featured number" checkbox uses
  `editingItem.isFeaturedNumber ?? editingItem.soloSmallGroup ?? false`, while
  `<SetListCreditEditor>` checks only `editingItem.isFeaturedNumber`. Legacy items with
  `soloSmallGroup: true` show as checked with no credit editor; unchecking to re-toggle clears
  `performerCredits = []`.
- **Evidence:** `EditItemDialog.tsx:585,592,600`.
- **Fix Plan:**
  1. Extract
     `const isFeatured = editingItem.isFeaturedNumber ?? editingItem.soloSmallGroup ?? false;` and
     use it for both the checkbox and `<SetListCreditEditor>`.
  2. Add a UI test opening a legacy `soloSmallGroup: true` item and asserting `SetListCreditEditor`
     renders.
- **Verification:** Run `SetListManager` UI tests.

### BUG-169: `PublicWebsiteManager` sends stale `expectedDraftRevision` on revert, fails to clear `logoFile` on concurrent edit, and cannot clear `navigationLabel`

- **Severity:** Medium
- **Location:** `apps/web/src/account/PublicWebsiteManager.tsx:274-335,837-856,1188-1208`
  (`saveDraft`, `handleRevertToPublished`, `onRenamePage`)
- **Problem:**
  1. `handleRevertToPublished` awaits `savingPromiseRef.current` (which bumps `draftRevision`) and
     then sends the stale pre-await `loadState.settings.draftRevision`, failing with
     `409 website_draft_conflict`.
  2. If the user edits during an in-flight logo upload, `saveDraft` takes the `else` branch and
     never clears `logoFile`, causing duplicate R2 uploads on subsequent saves.
  3. Clearing the optional "Menu label" in `RenamePageDialog` passes `navigationLabel = undefined`,
     which `onRenamePage` ignores (`...(navigationLabel !== undefined ? { navigationLabel } : {})`),
     keeping the old label permanently.
- **Evidence:** `PublicWebsiteManager.tsx:319-333,841-853,1199-1204`.
- **Fix Plan:**
  1. Read the post-await revision from a ref updated synchronously inside `saveDraft`.
  2. Clear `logoFile` in both branches of `saveDraft` whenever
     `logoFileRef.current === submittedLogoFile`.
  3. Destructure out the prior `navigationLabel` in `onRenamePage` so `undefined` removes it.
  4. Add UI tests for all three cases.
- **Verification:** Run `PublicWebsiteManager` UI tests.

### BUG-170: Command Palette "Create New Event" uses `action=new`, which `EventsPage` ignores

- **Severity:** Medium
- **Location:** `apps/web/src/account/components/CommandPalette/navigationIndex.ts:61-68`,
  `apps/web/src/account/components/AuthenticatedShell/workspacesUtils.tsx:184-213`
  (`eventsPagePropsFromSearch`)
- **Problem:** Command Palette (`act-create-event`) and Help Center (`adminOperations.ts:346`) link
  to `/admin/events?action=new`, but `eventsPagePropsFromSearch` only accepts `action=create` or
  `create=true`, so the event creation dialog never opens.
- **Evidence:** `navigationIndex.ts:67` vs `workspacesUtils.tsx:199-203`.
- **Fix Plan:**
  1. Accept `eventsAction === "new"` in `eventsPagePropsFromSearch` and normalize
     `navigationIndex.ts:67` and `adminOperations.ts:346` to `/admin/events?action=create`.
  2. Add a UI test navigating to `/admin/events?action=new` and `/admin/events?action=create`.
- **Verification:** Run CommandPalette and EventsPage UI tests.

### BUG-171: `ReportsView` and `MemberPollVoteView` keep stale state when route props change without remounting

- **Severity:** Medium
- **Location:** `apps/web/src/account/ReportsView.tsx:41`,
  `apps/web/src/account/MemberPollVoteView.tsx:54-79,125-133`,
  `apps/web/src/account/components/AuthenticatedShell/workspacesUtils.tsx:464-467,664-673`
- **Problem:**
  1. `ReportsView` initializes `useState(initialTab)` once with no prop sync or `key`, so navigating
     from `/admin/reports` to `/admin/music/folders` or `/admin/reports?tab=roster` stays stuck on
     the previous tab.
  2. `MemberPollVoteView` has no `key={pollId}` and never resets `submissionState` when
     `pollId`/`token` changes, so voting on Poll A and navigating to Poll B keeps showing Poll A's
     "Vote Submitted" screen; `submitVoteMutation.onSuccess` also omits invalidating
     `queryKeys.organization.memberPolls`.
- **Evidence:** `workspacesUtils.tsx:464-467,664-673`, `ReportsView.tsx:41`,
  `MemberPollVoteView.tsx:76-79,125-131`.
- **Fix Plan:**
  1. Sync `tab` when `initialTab` changes in `ReportsView` (or key `<ReportsView>` by tab).
  2. Key `<MemberPollVoteView key={`${pollId}:${search ?? ""}`} ... />` in `workspacesUtils.tsx` and
     invalidate `queryKeys.organization.memberPolls` in `submitVoteMutation.onSuccess`.
  3. Add UI tests for both navigation transitions.
- **Verification:** Run `ReportsView` and `MemberPollVoteView` UI tests.

### BUG-172: `OrganizationEmailSettingsPanel` falsely marks the form dirty on "Verify DNS" and "Remove Domain"

- **Severity:** Medium
- **Location:** `apps/web/src/account/OrganizationEmailSettingsPanel.tsx:249-302`
  (`handleVerifyDns`, `handleRemoveCustomDomain`)
- **Problem:** Both handlers call `replaceDraft(...)` without updating `initialSettings`. Because
  `usePersistedDraft.replaceDraft` only updates `draft` and not `persisted`, clicking read-only
  **Verify DNS** or committed **Remove Domain** flips `dirty = true`, triggers the global `SaveBar`,
  and clicking Discard restores the removed domain in the UI.
- **Evidence:** `OrganizationEmailSettingsPanel.tsx:257-266,286-291`.
- **Fix Plan:**
  1. Update `setInitialSettings(updated)` in `handleRemoveCustomDomain` and sync server-refreshed
     fields into `initialSettings` in `handleVerifyDns` without wiping user-edited fields.
  2. Add UI tests clicking **Verify DNS** and **Remove Domain** and asserting `dirty === false`.
- **Verification:** Run `OrganizationEmailSettingsPanel` UI tests.

### BUG-173: `OrganizationNonprofitCompliancePanel` never updates `editBaseline` after save and leaves dirty state when archiving an edited task

- **Severity:** Medium
- **Location:** `apps/web/src/account/OrganizationNonprofitCompliancePanel.tsx:99-135,280-303`
  (`OrganizationNonprofitCompliancePanel`, `handleArchive`)
- **Problem:**
  1. `editor.save` never calls `setEditBaseline(savedDraft)`, so changing a field `A -> B` (save)
     and then `B -> A` (save) sees `snapshot.field === baseline.field`, omits the field from PATCH,
     and silently fails to revert it.
  2. Archiving the currently edited task clears `editingTaskId` without calling `editor.discard()`,
     leaving the global `SaveBar` stuck with unsaved changes for a closed task.
- **Evidence:** `OrganizationNonprofitCompliancePanel.tsx:103-135,293-297`.
- **Fix Plan:**
  1. Call `setEditBaseline(savedDraft)` inside `save`, and call `editor.discard()` before
     `setEditingTaskId(null)` in `handleArchive`.
  2. Add UI tests for `A -> B -> A` edit revert and archiving an edited task.
- **Verification:** Run `OrganizationNonprofitCompliancePanel` UI tests.

### BUG-174: `AuthenticatedOrganizationShell` leaves `selectedWorkspace` out of sync on cross-workspace navigations and cancelled Command Palette navigations

- **Severity:** Medium
- **Location:** `apps/web/src/account/components/AuthenticatedShell/shell.tsx:72-74,161,749-767`
  (`AuthenticatedOrganizationShell`)
- **Problem:**
  1. Cross-workspace navigations outside `switchWorkspace` (e.g., notification links,
     `UnlinkedAdminBanner`, or browser Back/Forward) render the new workspace's page while the
     sidebar, mobile bottom nav, and workspace switcher stay stuck on the old `selectedWorkspace`.
  2. `CommandPaletteModal.onNavigate` updates `selectedWorkspace` and `localStorage` _before_
     `navigate(path)` checks `requestGlobalLeave`, so cancelling due to unsaved changes leaves the
     chrome switched to the wrong workspace.
- **Evidence:** `shell.tsx:72-74,161,749-767`.
- **Fix Plan:**
  1. Sync `selectedWorkspace` from `route.pathname` for non-`/help` routes after navigation commits.
  2. In `CommandPaletteModal.onNavigate`, update `selectedWorkspace` only when
     `await navigate(path)` returns `true`.
  3. Add UI tests for cross-workspace notification navigation and cancelled palette navigation.
- **Verification:** Run `AuthenticatedShell` UI tests.

### BUG-175: `RosterPage` self-role-change guard always sees `currentUser === null` until after "Change role" is clicked, and "Return to roster" overwrites `globalStatus`/`statusIsManual`

- **Severity:** Medium
- **Location:** `apps/web/src/account/components/RosterPage/view.tsx:95-107,771-776,845-851`,
  `RosterColumns.tsx:74-81`
- **Problem:**
  1. `currentUser` is only fetched once `roleDialogMembership` is non-null, so administrators see
     "Change role" on their own row and profile dialog and can open `ChangeMemberRoleDialog` on
     themselves.
  2. In `ProfileEditorDialog`, clicking "Return to roster" on a hidden `Idle`/`Active` profile
     unconditionally calls `model.restoreProfile(editingId)` (forcing `globalStatus: "Active"` and
     `statusIsManual: true`) instead of `model.returnProfileToRoster(editingId)`.
- **Evidence:** `RosterPage/view.tsx:95-107,845-851`.
- **Fix Plan:**
  1. Fetch `getCurrentSession` on `[enabled]` instead of `[roleDialogMembership]`.
  2. Branch `onRestore` on `editingProfileRecord?.globalStatus === "Inactive"` (`restoreProfile` vs
     `returnProfileToRoster`).
  3. Add UI tests for both cases.
- **Verification:** Run `RosterPage` UI tests.

### BUG-176: Stale `photoPending` state in `ProfileEditorDialog` leaks dirty state into "Add Profile"

- **Severity:** Medium
- **Location:**
  `apps/web/src/account/components/ProfileEditor/ProfileEditorDialog.tsx:125-130,142-151`
  (`ProfileEditorDialog`)
- **Problem:** Selecting a photo file while editing an existing profile sets `photoPending = true`.
  Discarding and closing the dialog unmounts `ProfilePhotoEditor` without resetting `photoPending`.
  Opening "Add Profile" next (where `ProfilePhotoEditor` is not rendered) immediately shows "Unsaved
  changes" and prompts on close.
- **Evidence:** `ProfileEditorDialog.tsx:125-130,142-145`.
- **Fix Plan:**
  1. Reset `photoPending` to `false` when `open` becomes `false` or `editingId` changes, and gate
     `photoPending` in `dirtySections.info` on `Boolean(editingId)`.
  2. Add a UI test editing a photo, discarding, then opening "Add Profile" and verifying
     `dirty === false`.
- **Verification:** Run `ProfileEditor` UI tests.

### BUG-177: `useCommunicationComposer` ignores failed `saveDraftAction()` in `sendTestEmailAction` and leaves composer dirty in `openReviewAndSend`

- **Severity:** Medium
- **Location:**
  `apps/web/src/account/components/CommunicationCenter/useCommunicationComposer.ts:364-447,558-580`
  (`sendTestEmailAction`, `openReviewAndSend`)
- **Problem:**
  1. `sendTestEmailAction` awaits `saveDraftAction()` without checking its boolean return value
     (still sending the test email even if draft save fails), and `saveDraftAction`'s `finally`
     resets `busy = false` before `sendOrganizationCommunicationTestEmail` runs.
  2. `openReviewAndSend` saves the draft via `saveOrganizationCommunicationDraft` and updates
     `activeDraft`, but never updates `baseline`, leaving the composer falsely dirty.
- **Evidence:** `useCommunicationComposer.ts:427-436,560-577`.
- **Fix Plan:**
  1. Abort `sendTestEmailAction` if `saveDraftAction()` returns `false`, and keep `busy = true`
     until `sendOrganizationCommunicationTestEmail` finishes.
  2. Call `setBaseline({ audience, channel, contentMarkdown, eventPromotion, subject })` after
     saving in `openReviewAndSend`.
  3. Add unit/UI tests for both flows.
- **Verification:** Run `CommunicationCenter` UI tests.

### BUG-178: Missing query-cache invalidations in `TemplatesPanel`/`useCommunicationTemplates`, `PollsPage`, and `DashboardView.updateRsvp`

- **Severity:** Medium
- **Location:** `apps/web/src/account/components/CommunicationCenter/TemplatesPanel.tsx:536-624`,
  `useCommunicationTemplates.ts:38-82`, `apps/web/src/account/PollsPage.tsx:318-320,379-382`,
  `apps/web/src/account/DashboardView.tsx:107-135`
- **Problem:**
  1. Template create/edit/reset/delete mutations never invalidate
     `queryKeys.organization.communicationTemplates`, leaving Compose and Auditions template
     dropdowns stale.
  2. `PollsPage` only invalidates `queryKeys.organization.polls(showArchived)` for the active
     toggle, leaving the opposite archived/active list stale.
  3. `DashboardView.updateRsvp` omits invalidating `queryKeys.organization.mySchedule` and
     `dashboardSummary` (unlike `updateSeriesRsvp`).
- **Evidence:** `TemplatesPanel.tsx:536-624`, `PollsPage.tsx:318,379-381`,
  `DashboardView.tsx:116-123`.
- **Fix Plan:**
  1. Invalidate `queryKeys.organization.communicationTemplates`, `["organization", "polls"]`, and
     `mySchedule` + `dashboardSummary` respectively.
  2. Add UI tests asserting cross-view cache updates after each mutation.
- **Verification:** Run `CommunicationCenter`, `PollsPage`, and `DashboardView` UI tests.

### BUG-179: Partial failure in `useContactsPageController.saveContact` (create mode) causes duplicate creates on retry and stale cache

- **Severity:** Medium
- **Location:** `apps/web/src/account/components/ContactsPage/useContactsPageController.ts:351-433`
  (`saveContact`)
- **Problem:** If `createOrganizationContact` succeeds and `syncMemberships` then throws,
  `editorState` remains `{ kind: "create" }` and `invalidateContacts()` is skipped. Retrying Save
  calls `createOrganizationContact` again (creating a duplicate or conflict), while cancelling
  leaves the created contact missing from the list.
- **Evidence:** `useContactsPageController.ts:351-364`.
- **Fix Plan:**
  1. Immediately after `createOrganizationContact` succeeds, transition `editorState` to
     `{ kind: "edit", contactId: created.id }` and invalidate contacts before running
     `syncMemberships`.
  2. Add a UI test where `syncMemberships` fails after contact creation.
- **Verification:** Run `ContactsPage` UI tests.

### BUG-180: Audition schedule/delete errors render behind the open modal dialog, and unhandled rejections occur in `InboundEmailAliasDialog` / `CommunicationTestDialog`

- **Severity:** Medium
- **Location:** `apps/web/src/account/components/AuditionManager/page.tsx:286-341,396-400`,
  `tableAndDialogs.tsx:600-708`,
  `apps/web/src/account/components/CommunicationCenter/InboundEmailAliasDialog.tsx:536-585,608`,
  `CommunicationTestDialog.tsx:21-26,44`
- **Problem:**
  1. In `AuditionManager`, `scheduleAudition` and `executeConfirm` set `actionError` without closing
     the modal, but `actionError` is only rendered behind the modal overlay; neither dialog disables
     submit while pending (allowing double-submit).
  2. `InboundEmailAliasDialog` and `CommunicationTestDialog` call `void handleSubmit(e)` without
     catching rejected `onCreate`/`onUpdate`/`onSend` promises, causing unhandled promise rejections
     on every failed submit.
- **Evidence:** `AuditionManager/page.tsx:327-340`, `InboundEmailAliasDialog.tsx:608`,
  `CommunicationTestDialog.tsx:25,44`.
- **Fix Plan:**
  1. Pass `busy` and dialog-level error state into `AuditionDialogs`, render alerts inside the
     Schedule and Delete modals, and disable submit while pending.
  2. Wrap `await onCreate`/`onUpdate`/`onSend` in `try/catch` inside `handleSubmit` in both
     communication dialogs.
  3. Add UI tests for failed modal submissions in all three dialogs.
- **Verification:** Run `AuditionManager` and `CommunicationCenter` UI tests.

### BUG-181: Practice player gap countdown timer leaks across track-key switch/play/pause and invokes stale `nextTrack` closure

- **Severity:** High
- **Location:** `apps/web/src/public/player/usePlayerTransport.ts:257-272,384-404,421-436`
  (`selectTrackKey`, `startNextTrack`, `pauseCurrent`, `togglePlay`)
- **Problem:** When `gapSeconds > 0` and a countdown interval is active in `gapTimerRef.current`,
  switching voice part (`selectTrackKey`), manually clicking Play (`togglePlay`), or pausing
  (`pauseCurrent`) never clears `gapTimerRef.current` (or `retryTimerRef.current` on switch), and
  the interval invokes the closed-over `nextTrack(true)` instead of
  `nextTrackRef.current(true)`—abruptly jumping playback to a stale track index or ignoring
  `loopMode` changes.
- **Evidence:** `usePlayerTransport.ts:257-272,384-404`.
- **Fix Plan:**
  1. Add a `clearGapTimer()` helper and call it at the start of `startNextTrack`, `selectTrackKey`
     (also clearing `retryTimerRef.current`), `pauseCurrent`, and `togglePlay`.
  2. Call `nextTrackRef.current(true)` inside `startNextTrack`'s interval callback.
  3. Add UI tests switching voice parts and toggling play during a gap countdown.
- **Verification:** Run practice player transport UI tests.

### BUG-182: `online` event in `PublicPlayerView` tears down an already-ready practice player and interrupts cached offline playback

- **Severity:** High
- **Location:** `apps/web/src/public/PublicPlayerView.tsx:155-164` (`PlayerPage` -> `handleOnline`)
- **Problem:** When a singer is rehearsing from cached offline audio (`pageStatus.type === "ready"`)
  and the device briefly regains connectivity, `handleOnline` unconditionally sets
  `pageStatus = { type: "loading" }`, unmounting `<PublicPracticePlayer>` and `<audio>`, stopping
  playback, and kicking the user out of `"ready"` if the follow-up fetch fails on flaky Wi-Fi.
- **Evidence:** `PublicPlayerView.tsx:155-160`.
- **Fix Plan:**
  1. Track `pageStatus` in a ref and only transition to `"loading"` / call `runFetch()` when
     `pageStatus.type` is `"offline"` or `"not_found"` (for an already-ready shared player with
     `mediaToken === ""`, refresh `mediaToken` silently in the background without unmounting the
     player).
  2. Add a UI test firing `window.dispatchEvent(new Event("online"))` while
     `pageStatus.type === "ready"` and asserting `<PublicPracticePlayer>` stays mounted.
- **Verification:** Run `PublicPlayerView` and `player-offline.spec.ts` tests.

### BUG-183: `fetchSharedPracticePlayer` has no offline cache fallback when `navigator.onLine` is `true`

- **Severity:** High
- **Location:** `apps/web/src/public/player/api.ts:183-206` (`fetchSharedPracticePlayer`)
- **Problem:** Unlike `fetchPlayerDetails` and `fetchPublicPlayerPlaylist`,
  `fetchSharedPracticePlayer` only checks `loadCachedMetadata` when `!navigator.onLine`. On a
  captive portal or dead Wi-Fi (`navigator.onLine === true`), `redeemPublicPracticeShare` /
  `getPublicPlayerPlaylist` throw directly to `PublicPlayerView`, rendering `"Link Not Found"`
  instead of falling back to the cached playlist.
- **Evidence:** `apps/web/src/public/player/api.ts:189-205`.
- **Fix Plan:**
  1. Wrap `redeemPublicPracticeShare` and `getPublicPlayerPlaylist` in `try/catch`, returning
     `{ details: cached, mediaToken: "" }` when `loadCachedMetadata` succeeds and throwing
     `classifyPlayerError(error)` otherwise.
  2. Add a unit test simulating a network error with `navigator.onLine === true` and warm cache.
- **Verification:** Run `apps/web/src/public/player/` tests.

### BUG-184: `copyPlainTextUrl` throws `TypeError` when `navigator.clipboard` is `undefined`

- **Severity:** Medium
- **Location:** `apps/web/src/shared/clipboard.ts:7-11` (`copyPlainTextUrl`)
- **Problem:** `typeof navigator.clipboard.writeText !== "function"` dereferences
  `navigator.clipboard` without optional chaining, throwing `TypeError` instead of
  `Error("Clipboard is unavailable.")` in insecure HTTP contexts or sandboxed iframes where
  `navigator.clipboard` is `undefined`.
- **Evidence:** `apps/web/src/shared/clipboard.ts:8`.
- **Fix Plan:**
  1. Change `navigator.clipboard.writeText` to `navigator.clipboard?.writeText`.
  2. Add a unit test with `navigator.clipboard = undefined` asserting
     `Error("Clipboard is unavailable.")`.
- **Verification:** Run shared clipboard tests.

### BUG-185: `DataTable` `isInteractiveTarget` fires `onRowClick` when clicking an `<svg>`/`<path>` inside a row button or link

- **Severity:** Medium
- **Location:** `packages/ui/src/DataTable.tsx:113-119` (`isInteractiveTarget`)
- **Problem:** `if (!(target instanceof HTMLElement)) return false;` returns `false` when
  `event.target` is an `SVGElement` (such as an icon inside a `<button>`, `<a>`, or
  `.table-actions`), causing `DataTable` to fire `onRowClick(row)` in addition to the button/link
  action.
- **Evidence:** `packages/ui/src/DataTable.tsx:114`.
- **Fix Plan:**
  1. Replace `target instanceof HTMLElement` with `target instanceof Element`.
  2. Add a UI test clicking an `<svg>` child inside a row `<button>` and asserting `onRowClick` is
     not called.
- **Verification:** Run `packages/ui` `DataTable` tests.

### BUG-186: `DataTable` hides the pagination bar (including "Items per page") when selecting a larger `pageSize` reduces `pageCount` to 1

- **Severity:** Medium
- **Location:** `packages/ui/src/DataTable.tsx:290,461-480` (`DataTable`)
- **Problem:** `const showPagination = pagination !== undefined && pageCount > 1;` unmounts the
  entire pagination bar—including the "Items per page" selector—when a user increases `pageSize`
  (e.g., 25 -> 50 on a 40-row table), permanently trapping the user at the larger page size.
- **Evidence:** `packages/ui/src/DataTable.tsx:290`.
- **Fix Plan:**
  1. Show the pagination bar when
     `pagination !== undefined && (pageCount > 1 || (Boolean(pagination.onPageSizeChange) && sortedRows.length > Math.min(...(pagination.pageSizeOptions ?? [25, 50, 100]))))`.
  2. Add a UI test increasing `pageSize` from 25 to 50 on 40 rows and asserting the page-size
     selector remains rendered.
- **Verification:** Run `packages/ui` `DataTable` tests.

### BUG-187: `PublicDonationView` leaves a permanent `loadError` banner on abort, submits hidden tribute fields when `tributeType === "none"`, and submits stale closed ad `levelId` after deadline passes

- **Severity:** Medium
- **Location:** `apps/web/src/public/PublicDonationView.tsx:106-163,283-299` (`PublicDonationView`)
- **Problem:**
  1. `.catch()` in the settings fetch effect does not check `controller.signal.aborted`, and
     `.then()` never clears `loadError`, leaving a permanent error banner after Strict Mode remount
     or `recovery` changes.
  2. Switching `tributeType` back to `"none"` hides the tribute inputs without clearing their
     values; `submit()` still sends `tributeName` and `tributeNotifyEmail` (failing 400 validation
     on an invisible invalid email).
  3. If the program-ad deadline passes while the form is open, `selectedLevel` becomes `undefined`
     and ad fields hide, but `submit()` still sends `levelId: selectedLevelId` (the closed ad
     level).
- **Evidence:** `PublicDonationView.tsx:146-152,158-163,290-297`.
- **Fix Plan:**
  1. Guard `.catch()` with `if (!controller.signal.aborted)` and call `setLoadError(null)` on
     successful load.
  2. Send `tributeName: tributeType === "none" ? "" : tributeName` and
     `tributeNotifyEmail: tributeType === "none" ? "" : tributeNotifyEmail`.
  3. Send `levelId: selectedLevel?.id ?? null` (and prompt the user if
     `!useCustom && !selectedLevel`).
  4. Add UI tests for all three scenarios in `PublicDonationView` tests.
- **Verification:** Run `PublicDonationView` UI tests.

### BUG-188: `PublicSeriesRsvpCard` wipes existing decline notes on unchanged nights and reports `"Responses Saved"` when nights are skipped

- **Severity:** Medium
- **Location:** `apps/web/src/public/PublicSeriesRsvpCard.tsx:242-286` (`PublicSeriesRsvpCard`)
- **Problem:**
  1. `changedUpdates` submits _all_ open nights with `"Yes"` or `"No"` using the current (empty)
     `declineNote`, silently erasing existing decline notes on unchanged `"No"` nights.
  2. `handleSubmit` ignores `status: "skipped"` items in `response.results` and unconditionally
     calls `setSubmitted(true)`, displaying `"Responses Saved"` even when nights were skipped due to
     passed deadlines or cancellation.
- **Evidence:** `PublicSeriesRsvpCard.tsx:253-285`.
- **Fix Plan:**
  1. Preserve `night.rsvpNote` on unchanged `"No"` nights when `declineNote.trim() === ""` (or
     submit only nights whose selection or note actually changed).
  2. Surface a warning/error identifying any nights returned with `status === "skipped"` instead of
     unconditionally showing `"Responses Saved"`.
  3. Add UI tests covering unchanged declined nights and skipped server results.
- **Verification:** Run `PublicSeriesRsvpCard` UI tests.

### BUG-189: `Dialog` skips `ResizeObserver` on body-portalled anchored dialogs and fails to forward explicit `container` to its discard `ConfirmDialog`

- **Severity:** Medium
- **Location:** `packages/ui/src/Dialog.tsx:71-127,219` (`Dialog`)
- **Problem:**
  1. On first render when `open` flips `true`, `@radix-ui/react-portal` has not mounted
     `DialogPrimitive.Content` yet, so `contentRef.current` is `null` when
     `useLayoutEffect([anchorRef, open])` runs—skipping `observer.observe(contentRef.current)`
     permanently (and omitting `resolvedContainer` from deps for scoped containers).
  2. When a caller passes an explicit `container` prop (e.g., fullscreen element) to a dirty
     `<Dialog>`, its discard-changes `ConfirmDialog` from `useConfirmation()` still portals to
     `document.body`, making it invisible outside the fullscreen top layer.
- **Evidence:** `packages/ui/src/Dialog.tsx:71-118,123-127,219`.
- **Fix Plan:**
  1. Track the mounted `DialogPrimitive.Content` via a callback ref + state (`contentNode`) and
     depend on `[anchorRef, contentNode, open]` in `useLayoutEffect`.
  2. Forward `explicitContainer` to `useConfirmation` (or wrap `{confirmationDialog}` in
     `<PortalContainerProvider container={explicitContainer}>`).
  3. Add UI tests in `packages/ui/src/Dialog.ui.test.tsx` for anchored resize observation and scoped
     dirty-close confirmation.
- **Verification:** Run `packages/ui` `Dialog` tests.

### BUG-190: `useConfirmation` silently drops `cancelLabel` from `ConfirmationOptions`

- **Severity:** Medium
- **Location:** `packages/ui/src/useConfirmation.tsx:41-56` (`useConfirmation`)
- **Problem:** `ConfirmationOptions` accepts `cancelLabel?: string`, but `useConfirmation` never
  forwards `pending.cancelLabel` to `<ConfirmDialog>`, always rendering `"Cancel"`.
- **Evidence:** `packages/ui/src/useConfirmation.tsx:43-55`.
- **Fix Plan:**
  1. Pass `{...(pending.cancelLabel ? { cancelLabel: pending.cancelLabel } : {})}` to
     `<ConfirmDialog>`.
  2. Add a UI test verifying custom `cancelLabel` renders in `useConfirmation`.
- **Verification:** Run `packages/ui` confirmation tests.

### BUG-191: `Autocomplete` `ArrowUp` stalls when `options` shrinks below `activeIndex`

- **Severity:** Medium
- **Location:** `packages/ui/src/Autocomplete.tsx:45-46,104-107` (`Autocomplete` -> `handleKeyDown`)
- **Problem:** `ArrowUp` runs `Math.max(current - 1, 0)` on unclamped `activeIndex`. When `options`
  shrinks from 6 to 2 items while `activeIndex === 5`, pressing `ArrowUp` decrements
  `5 -> 4 -> 3 -> 2 -> 1`, leaving the clamped highlight stuck on item 1 for multiple key presses.
- **Evidence:** `packages/ui/src/Autocomplete.tsx:104-107`.
- **Fix Plan:**
  1. Clamp `current` to `maxIndex` before decrementing (and wrap `-1` to `maxIndex`):
     `current < 0 ? maxIndex : Math.max(Math.min(current, maxIndex) - 1, 0)`.
  2. Add a UI test shrinking `options` and pressing `ArrowUp`.
- **Verification:** Run `packages/ui` `Autocomplete` tests.

### BUG-192: `NumberInput` ignores external controlled `value` updates while focused (`draft !== null`)

- **Severity:** Medium
- **Location:** `packages/ui/src/NumberInput.tsx:8-31` (`NumberInput`)
- **Problem:** While the user is focused on `NumberInput` (`draft !== null`), any external update to
  the controlled `value` prop (such as form reset on Enter submission or a shortcut button) is
  ignored because `value={draft ?? value}` continues displaying `draft` until blur.
- **Evidence:** `packages/ui/src/NumberInput.tsx:9-15`.
- **Fix Plan:**
  1. Track whether a `value` prop change came from `onChange` (via a ref); when `value` changes
     externally, clear `draft` back to `null`.
  2. Add a UI test changing `value` externally while `NumberInput` is focused and asserting the
     displayed value updates.
- **Verification:** Run `packages/ui` `NumberInput` tests.

### BUG-193: `useImagePaste` `supportsImage` rejects `accept` attributes with spaces, `image/*` wildcards, or uppercase MIME types

- **Severity:** Low
- **Location:** `apps/web/src/shared/useImagePaste.tsx:3-5` (`supportsImage`)
- **Problem:** `input.accept.split(",").includes(type)` fails for standard attributes like
  `accept="image/png, image/jpeg"` (leading space after comma) or `accept="image/*"`, rejecting
  valid pasted images.
- **Evidence:** `apps/web/src/shared/useImagePaste.tsx:4`.
- **Fix Plan:**
  1. Trim and lowercase `type` and each comma-separated token in `input.accept`, matching
     `token === "image/*" || token === normalizedType`.
  2. Add unit tests for `"image/png, image/jpeg"` and `"image/*"`.
- **Verification:** Run `useImagePaste` tests.

### BUG-194: Service Worker offline navigation fails on Cloudflare Workers due to cached `redirected` `/index.html` response

- **Severity:** High
- **Location:** `apps/web/public/sw.js:13-46` (`precacheAsset`, `handleNavigationRequest`),
  `apps/web/vite.config.ts:68`, `apps/worker/wrangler.jsonc:22`
- **Problem:** Under `wrangler.jsonc`'s `"html_handling": "auto-trailing-slash"`, Cloudflare Workers
  Static Assets responds to `GET /index.html` with a `307` redirect to `/`. On SW install,
  `precacheAsset` caches that followed response (`response.redirected === true`) under
  `"/index.html"`. When offline, `handleNavigationRequest` matches `cache.match("/index.html")`
  first and returns a `redirected: true` response to a `navigate` request (`redirect: "manual"`),
  which Chromium, WebKit, and Gecko reject per the Fetch/SW spec—breaking offline navigation in
  staging/production.
- **Evidence:** `apps/web/public/sw.js:15-20,33-37`, `apps/worker/wrangler.jsonc:22`.
- **Fix Plan:**
  1. In `precacheAsset`, when `response.redirected` is true, reconstruct a clean non-redirected
     `Response`
     (`new Response(response.body, { headers: response.headers, status: response.status, statusText: response.statusText })`)
     before calling `cache.put`.
  2. Prefer `cache.match("/")` before `cache.match("/index.html")` in `handleNavigationRequest`.
  3. Add a service-worker simulation test where `/index.html` returns `redirected: true` and verify
     offline navigation receives a non-redirected `200` response.
- **Verification:** Run offline service-worker unit tests and `player-offline.spec.ts`.

### BUG-195: Production promotion inherits `STAGING_WORKER_URL` / `DEPLOY_WORKER_URL` from the shell and automatically rolls back production

- **Severity:** High
- **Location:** `scripts/release-promote.mjs:131-143` (`defaultQualifyProduction`),
  `scripts/qualify-staging.mjs:10-15` (`buildProbes`)
- **Problem:** `defaultQualifyProduction` runs `scripts/qualify-staging.mjs` with
  `{ ...process.env, ...options.env }`, setting `DEPLOY_EXPECTED_ENVIRONMENT: "production"` and
  `DEPLOY_PRODUCT_URL: "https://musicsite.org"`, but never clearing `DEPLOY_WORKER_URL` or
  `STAGING_WORKER_URL`. If either variable is set in the operator's shell, `buildProbes` probes the
  _staging_ `workers.dev` URL while expecting `"production"`, fails all 36 attempts, and triggers an
  automatic production rollback.
- **Evidence:** `scripts/release-promote.mjs:131-143`.
- **Fix Plan:**
  1. Explicitly set `DEPLOY_WORKER_URL: ""`, `STAGING_WORKER_URL: ""`, `STAGING_PRODUCT_URL: ""`,
     and `STAGING_ORG_SLUGS: ""` in `defaultQualifyProduction`'s `env`.
  2. Add a test in `scripts/release-promote.test.mjs` with `STAGING_WORKER_URL` set in `process.env`
     asserting `defaultQualifyProduction` clears it.
- **Verification:** Run `node --test scripts/release-promote.test.mjs`.

### BUG-196: `release-promote.mjs` applies D1 migrations and triggers from working-tree `HEAD` even when promoting an older `commitSha`

- **Severity:** High
- **Location:** `scripts/release-promote.mjs:183-186,250-262` (`executeDeployment`)
- **Problem:** `release-promote.mjs` allows promoting a retained staging artifact for an older
  `commitSha` when `checkoutState.head !== commitSha`, but still runs
  `wrangler d1 migrations apply CONTROL_DB --config apps/worker/wrangler.jsonc --env production --remote`
  and `deployTriggers("production")` against the working tree (`HEAD`), potentially applying
  unverified `HEAD` migrations, routes, or cron schedules to production alongside `commitSha`'s
  Worker bundle.
- **Evidence:** `scripts/release-promote.mjs:183-186,250-262`.
- **Fix Plan:**
  1. Either fail closed when `checkoutState.head !== commitSha` (requiring the operator to check out
     `commitSha`), or bundle `wrangler.jsonc` and `apps/worker/src/control/migrations/` inside the
     immutable staging artifact and run D1 migrations and trigger deployment from `artifactDir`.
  2. Add a test in `scripts/release-promote.test.mjs` verifying `HEAD !== commitSha` cannot apply
     `HEAD`'s migrations/triggers.
- **Verification:** Run `node --test scripts/release-promote.test.mjs`.

### BUG-197: Propagation-delay exit code `0` writes `qualification: "pass"` receipts for unverified staging and production deployments

- **Severity:** High
- **Location:** `scripts/qualify-staging.mjs:215-244,255-260`,
  `scripts/deploy-staging-local.mjs:357-390`, `scripts/release-promote.mjs:284-315`
- **Problem:** When all 36 qualification attempts observe only the previous version
  (`propagationDelay: true`, `qualified: false`, even if `directWorkerPassed === false`),
  `qualify-staging.mjs` exits with code `0`. `deploy-staging-local.mjs` and `release-promote.mjs`
  treat exit `0` as full qualification success and record `qualification: "pass"` receipts (making
  an unverified staging deploy eligible for production promotion).
- **Evidence:** `scripts/qualify-staging.mjs:233-241`, `scripts/deploy-staging-local.mjs:357-382`.
- **Fix Plan:**
  1. Exit `qualify-staging.mjs` with a distinct nonzero exit code (e.g., `2`) on `propagationDelay`
     (`qualified: false`).
  2. Handle exit code `2` in `deploy-staging-local.mjs` and `release-promote.mjs` so traffic is left
     in place (no rollback) while refusing to write a `qualification: "pass"` receipt until the
     deployed version is actually verified.
  3. Add unit tests in `scripts/qualify-staging.test.mjs`, `scripts/deploy-staging-local.test.mjs`,
     and `scripts/release-promote.test.mjs`.
- **Verification:** Run
  `node --test scripts/qualify-staging.test.mjs scripts/deploy-staging-local.test.mjs scripts/release-promote.test.mjs`.

### BUG-198: `scripts/check-csp.mjs` allows adding arbitrary weaker sources to existing CSP directives in `apps/web/public/_headers`

- **Severity:** High
- **Location:** `scripts/check-csp.mjs:134-156` (`validateStaticCsp`)
- **Problem:** `validateStaticCsp` checks that all baseline sources are present in `_headers` and
  that no extra directive names exist, but never checks for extra sources added to an existing
  directive. Adding `'unsafe-eval'`, `'unsafe-inline'`, `*`, or an untrusted origin to `script-src`,
  `frame-ancestors`, or `connect-src` in `apps/web/public/_headers` passes `npm run check:csp`.
- **Evidence:** `scripts/check-csp.mjs:135-149`.
- **Fix Plan:**
  1. In `validateStaticCsp`, also check that every `src` in `headerSources` exists in `baselineSet`
     and report an error for any unexpected extra source.
  2. Add a negative test in `scripts/check-csp.test.mjs` adding `'unsafe-eval'` to `script-src` in
     `_headers` and asserting failure.
- **Verification:** Run `node --test scripts/check-csp.test.mjs` and `npm run check:csp`.

### BUG-199: Service Worker cache version hash ignores contents of unhashed precached files (`index.html`, public icons)

- **Severity:** Medium
- **Location:** `apps/web/vite.config.ts:109-116` (`serviceWorkerPrecachePlugin` -> `closeBundle`)
- **Problem:** `hashInput` hashes only asset _paths_, not the file contents of unhashed precached
  files (`index.html`, icons). Deploying a change to `index.html` or public icons without changing
  any hashed JS/CSS chunk filename leaves `SHELL_CACHE_NAME` and `dist/sw.js` unchanged, so browsers
  never trigger a SW update.
- **Evidence:** `apps/web/vite.config.ts:112-116`.
- **Fix Plan:**
  1. Include the SHA-256 content digest of `index.html` and all non-`/assets/` precached files in
     `hashInput`.
  2. Verify changing an icon or `index.html` rotates `SHELL_CACHE_NAME` in `dist/sw.js`.
- **Verification:** Run `npm run build` and verify `SHELL_CACHE_NAME` changes when `index.html`
  changes.

### BUG-200: `scripts/check-lockfile.mjs` ignores `apps/worker` and all `packages/*` workspace manifests

- **Severity:** Medium
- **Location:** `scripts/check-lockfile.mjs:29`
- **Problem:** `check-lockfile.mjs` hardcodes only `["package.json", "apps/web/package.json"]`,
  ignoring `apps/worker/package.json` and `packages/*/package.json`. Dependency changes in those
  workspaces pass CI and pre-commit hooks without updating `package-lock.json`, breaking `npm ci`.
- **Evidence:** `scripts/check-lockfile.mjs:29`.
- **Fix Plan:**
  1. Resolve all workspace `package.json` files dynamically from root `package.json`'s
     `"workspaces"` patterns (`apps/*/package.json`, `packages/*/package.json`).
  2. Add a test verifying an unstaged/out-of-sync `apps/worker/package.json` or
     `packages/domain/package.json` dependency change fails `check-lockfile.mjs`.
- **Verification:** Run `node scripts/check-lockfile.mjs`.

### BUG-201: URL-encoding path bugs in `scripts/check-routes.mjs` and `scripts/run-dependency-audit.mjs` silently skip CI checks when the repo path contains spaces

- **Severity:** Medium
- **Location:** `scripts/check-routes.mjs:23,127`, `scripts/run-dependency-audit.mjs:450`
- **Problem:**
  1. `routeModulesDirectoryUrl.pathname` is percent-encoded; passing it to `readdir` throws `ENOENT`
     in paths containing spaces, which `check-routes.mjs:25` swallows—silently skipping every file
     under `apps/worker/src/routes/`.
  2. Comparing percent-encoded `import.meta.url` / `new URL(import.meta.url).pathname` directly
     against raw `process.argv[1]` evaluates `false` in paths containing spaces/`#`/`%`, causing
     `check-routes.mjs` and `run-dependency-audit.mjs` to exit `0` without running.
- **Evidence:** `scripts/check-routes.mjs:22-26,127`, `scripts/run-dependency-audit.mjs:450`.
- **Fix Plan:**
  1. Use `fileURLToPath(routeModulesDirectoryUrl)` in `scripts/check-routes.mjs:23`.
  2. Use `import.meta.url === pathToFileURL(resolve(process.argv[1])).href` for the main-module
     guards in both scripts.
  3. Add unit tests verifying both guards and route discovery work with spaces in paths.
- **Verification:** Run `node --test scripts/run-dependency-audit.test.mjs` and
  `npm run check:routes`.
