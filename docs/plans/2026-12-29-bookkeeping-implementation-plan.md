# Bookkeeping — Implementation Plan

Status: **Approved for Phase 1 (no application code written yet).** ADRs 0091–0093 are `Accepted`.

Design records:

- [ADR 0091: Bookkeeping Module and cash-basis ledger](../adr/0091-bookkeeping-module-cash-basis-ledger.md)
- [ADR 0092: Organization Treasurer Access](../adr/0092-organization-treasurer-access.md)
- [ADR 0093: Bank statement import and reconciliation](../adr/0093-bank-statement-import-and-reconciliation.md)
- [Glossary (`CONTEXT.md`)](../../CONTEXT.md)

---

## Phase Progress Tracker

Each phase is designed to run in a **fresh coding-agent session** with a clean context window. At
the end of a phase, the agent updates this table and the File Responsibility Map, verifies the
phase's gates, and stops so the next phase begins in a fresh session.

| Phase | Name                                                                          | Status   | Commit / Notes                                      |
| ----- | ----------------------------------------------------------------------------- | -------- | --------------------------------------------------- |
| 0     | Approve ADRs 0091–0093 (mark `Accepted`)                                      | Done     | Approved; ADRs 0091–0093 Accepted; ADR 0091 renamed |
| 1     | Foundations: Module, Treasurer Access, settings, categories, schema & shell   | Pending  |                                                     |
| 2     | Ledger, simple splits, automatic Derived Entries & backfill                   | Pending  |                                                     |
| 3     | Deposits, Stripe payout transfers & Checks & cash to deposit                  | Pending  |                                                     |
| 4     | Bank CSV import, 3-bucket review, draft save & deposit reconstruction         | Pending  |                                                     |
| 5     | Bank Reconciliation, partial locking, undo & reminder auto-complete           | Pending  |                                                     |
| 6     | Reports, Form 990 Summary, Ledger CSV, Organization Export, E2E & Help Center | Pending  |                                                     |
| 7     | _(Deferred — separate ADR)_ Automatic Stripe payout sync                      | Deferred | Out of v1 scope                                     |

---

## Outcome and Scope

Deliver simple, cash-basis bookkeeping inside the optional **`bookkeeping` Module** (off by default,
labelled **Bookkeeping** under `Finance → Bookkeeping`) for small nonprofit Organizations with one
bank account. Designed for a non-accountant volunteer treasurer working quarterly, monthly, or on
any schedule.

### Confirmed behavior

| Concern                                        | Required behavior                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Module & navigation                            | Optional `bookkeeping` Module, defaults off. Disabling preserves all bookkeeping data. Located under existing `Finance` navigation group (`Finance → Bookkeeping`), with tabs: **Register**, **Import**, **Reconcile**, **Reports**, **Settings**.                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Money Accounts                                 | Three accounts: **Bank** (the one reconciled account), **Stripe Balance** (system-managed), and **Undeposited Funds** (system-managed; labelled **Checks & cash to deposit** in UI). Stored as an account key, not a boolean flag.                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Cash basis & splits                            | Single-entry cash-basis ledger in integer cents. Manual and bank-imported Bank entries support **simple splits** across 2+ Finance Categories whose amounts sum exactly to the parent entry total. Parent reconciles as one Bank line; reports and CSV expand split lines.                                                                                                                                                                                                                                                                                                                                                                                                                |
| Derived Entries                                | Written in the same Durable Object transaction when tickets, donations (including checkout add-on donations), or dues become `paid` or `refunded`, or when Stripe fee reconciliation records processor fees, or when Stripe disputes open (`needs_response`) or are `won`. Gated on Module enabled and date >= Books Start Date. Idempotent by unique `(source_type, source_id, role)`.                                                                                                                                                                                                                                                                                                   |
| Payment-method routing                         | `stripe` → Stripe Balance; `bank_transfer` → Bank; `check`, `cash`, `card_offline` → Undeposited Funds; `other` → excluded from cash books by default. Buyer-paid fees (`feeCents`) record as income; processor fees record as expense in Stripe Balance.                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Register grouping                              | Derived Entries display grouped by day, source, and Money Account and expand to individual source rows (storage remains one row per source fact).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Books Start Date & in-transit opening balances | Defaults to first day of current Fiscal Year. Supports Bank opening balance plus optional opening balances (default `0`) for Stripe Balance and Undeposited Funds. Editable only until first completed reconciliation. Prior-period payouts/deposits can be recorded without matching pre-start sales.                                                                                                                                                                                                                                                                                                                                                                                    |
| Backfill                                       | Enabling the Module (or moving Books Start Date earlier before first reconciliation) schedules a bounded, cursor-based, idempotent backfill via the existing scheduler and `JOBS_QUEUE`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Transfers & Deposits                           | Transfers move money between Money Accounts and never count as income or expense. Deposits group specific Undeposited Funds receipts (or mark prior-period deposits). Stripe payouts are recorded manually or via confirmed bank-import matches in v1 (`provider_payout_id` column reserved empty for Phase 7).                                                                                                                                                                                                                                                                                                                                                                           |
| Review cadence & reminder                      | Configurable: monthly, quarterly (default), twice a year, yearly, or none. Owns one reminder in the Compliance & deadlines catalog (ADR 0048) with 1, 3, 6, or 12-month recurrence, delivered to Owners, Administrators, and Treasurer Access holders (amending ADR 0048 for this reminder only). Completing a reconciliation through the due date auto-completes the reminder. Never marks work overdue or blocks actions.                                                                                                                                                                                                                                                               |
| Starter categories & 990 mapping               | Income: Donations & contributions (Contributions), Ticket sales (Program service revenue), Member dues (**unmapped** — setup prompts user to pick), Fundraising events (Fundraising events), Grants (Contributions), Interest & other (Other revenue). Expense: Venue & rehearsal space (Program), Music & licensing (Program), Accompanist & staff fees (Program), Processing fees (Management & general, automatic), Insurance, bank & filing fees (Management & general), Printing & marketing (Fundraising). Rename/add/archive/remap anytime; reports compute from current mapping retroactively.                                                                                    |
| Form 990 Summary                               | Tiered preparation worksheet (explicitly labelled not tax advice): **990-N e-Postcard header** up top (annual gross receipts + 3-year average check against IRS \$50,000 threshold, noting partial history), followed by **990-EZ / full 990 breakdown** (revenue by 990 line, expenses by functional class, unmapped categories listed separately).                                                                                                                                                                                                                                                                                                                                      |
| Bank CSV import                                | Parsed via `packages/domain/src/csvRows.ts` + `zod`, capped in size/rows, no raw file stored in R2. First-time column mapping (single signed amount or separate debit/credit) with 5-row red/green preview, remembered per Organization. Deduplicated by `(date, amount, normalized_description, same_day_ordinal)` fingerprint. Draft state persisted so user can pause/resume. Suggestions only (never auto-posted): 60-day Bank entry match, pending/sliding-window Deposit, likely Stripe payout, remembered payee category. Three-bucket UI: **Matched for you** (Confirm all / by type), **Bank deposits to link**, **Needs a category** (with inline Split).                       |
| Bank Reconciliation                            | At most one in-progress reconciliation for Bank. Spans any period from last reconciled date (or Books Start Date) to any chosen statement end date (covering multiple statements is supported). Entries linked to imported bank lines (dated <= statement end date) start pre-checked as cleared. Completes only at exact `0` cent difference; saves immutable snapshot. Discrepancy hints shown when difference != 0.                                                                                                                                                                                                                                                                    |
| Partial locking & undo                         | Reconciled entries lock **date, total amount, Money Account, and void status** (enforced server-side). **Finance Category, split allocation (preserving exact total), payee, and memo** remain editable and audited. Only Owners/Administrators can undo the most recent completed reconciliation (audited).                                                                                                                                                                                                                                                                                                                                                                              |
| Treasurer Access                               | Follows Box Office (ADR 0084). Grantable to existing Member (preserving Member role, Profile, Website Editor, Box Office) or via invitation as treasurer-only (no Profile required; exempt from ADR 0090). Allowed: all Bookkeeping ops, Financial Summary & payment record read access, recording Manual Donations, toggling Thank-You Letter Status (blocked on refunded donations), marking cash dues paid, receiving the Bookkeeping review reminder. Denied: refunds/disputes, payment/Stripe/fee settings, donation/ticketing/season/publication settings, roster/members/invitations/access, Communications/email sending/templates, undoing reconciliations, Organization Export. |
| Non-accountant UX                              | Plain-English labels (**Checks & cash to deposit**, **Stripe payout to bank**, **Add expense**, **Add other income** with donor-check nudge linking to Donations). Positive dollar inputs everywhere (no debit/credit or manual `+/-`). Source badges on Derived Entries linking to source records. Forgiving edits/undo on unreconciled entries.                                                                                                                                                                                                                                                                                                                                         |

### Out of scope for v1

Double-entry accounting, payroll, sales tax, invoices/bills (accrual), budgets, restricted funds,
receipt file attachments, member reimbursement requests, automatic bank feeds (Plaid), OFX/QFX
import, multiple bank accounts, and automatic Stripe payout sync (deferred to Phase 7).

---

## Architecture and Persistence Specification

- **Strict tenant isolation:** All Bookkeeping data lives in each Organization's Durable Object
  SQLite database. Every HTTP route resolves the Organization from the validated canonical host
  before authorization and enforces Organization MFA.
- **Control-plane D1:** One expand-only migration (allocate next version after
  `0030_unified_email_routes.sql`) adding `treasurer` to Better Auth role constraints, following
  `0028_member_box_office.sql`. No Bookkeeping operational data in D1, KV, or R2.
- **Hibernation-friendly DO runtime:** No external fetches, outbound sockets, long-lived timers, or
  `waitUntil()` reachable from `OrganizationStore.ts`. Expose new operations via Workers RPC
  (`stub.methodName(...)`). Maintain `npm run check:do-runtime`.
- **Forward-only migrations:** Allocate Organization SQLite migration versions from the then-current
  `apps/worker/src/organization/schema/migrations.ts` (currently at v181). Never edit applied
  migrations.

### Organization Durable Object Tables

| Table                        | Key columns                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Justified indexes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bookkeeping_settings`       | Singleton row: `fiscal_year_start_month` (1–12, default 1), `books_start_date` (`YYYY-MM-DD`), `bank_opening_balance_cents`, `stripe_opening_balance_cents`, `undeposited_opening_balance_cents`, `bank_account_name`, `csv_mapping_json`, `review_cadence` (`monthly` \| `quarterly` \| `semiannual` \| `annual` \| `none`), `review_reminder_task_id`, `updated_at`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Singleton PK                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `bookkeeping_categories`     | `id`, `name`, `kind` (`income` \| `expense`), `form990_line` (nullable enum), `functional_class` (`program` \| `management_general` \| `fundraising`, required for expense, null for income), `system_key` (nullable unique for built-in mapping like `donations`, `tickets`, `dues`, `processing_fees`), `built_in` (0/1), `archived` (0/1), `sort_order`, `created_at`, `updated_at`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `(kind, archived, sort_order)` for pickers; unique partial `(system_key) WHERE system_key IS NOT NULL`                                                                                                                                                                                                                                                                                                                                                                                                          |
| `ledger_entries`             | `id`, `account` (`bank` \| `stripe_balance` \| `undeposited_funds`), `entry_date` (`YYYY-MM-DD` in Organization Timezone), `amount_cents` (signed integer; positive inflow, negative outflow), `entry_kind` (`income` \| `expense` \| `transfer` \| `deposit`), `category_id` (nullable when split or transfer/deposit), `is_split` (0/1), `payee`, `normalized_payee`, `memo`, `source_type` (`manual` \| `bank_import` \| `ticket` \| `bundle` \| `donation` \| `dues` \| `dispute` \| `transfer` \| `deposit`), `source_id` (nullable), `source_role` (`gross` \| `buyer_fee` \| `processor_fee` \| `refund` \| `dispute_open` \| `dispute_won` \| `transfer_out` \| `transfer_in` \| `deposit_out` \| `deposit_in` \| null), `transfer_group_id` (nullable), `deposit_id` (nullable — links Undeposited Funds receipts included in a Deposit), `import_line_id` (nullable), `reconciliation_id` (nullable), `prior_period_transfer` (0/1), `provider_payout_id` (nullable, reserved for Phase 7), `status` (`active` \| `voided`), `created_by`, `updated_by`, `created_at`, `updated_at` | `(account, entry_date, id)` for register & running balance; unique partial `(source_type, source_id, source_role) WHERE source_id IS NOT NULL AND source_role IS NOT NULL` for Derived Entry idempotency; `(account, amount_cents, entry_date)` for bank import matching; `(reconciliation_id)` for reconciliation screen & lock checks; `(deposit_id)` for deposit membership; `(normalized_payee, updated_at)` for remembered category lookup; `(account, deposit_id, entry_date)` for open Undeposited Funds |
| `ledger_entry_splits`        | `id`, `entry_id` (FK → `ledger_entries.id`), `category_id` (FK → `bookkeeping_categories.id`), `amount_cents` (signed integer matching parent sign), `memo`, `sort_order`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `(entry_id, sort_order)` for loading splits in register, reports, and CSV export                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `bank_imports`               | `id`, `file_name`, `row_count`, `skipped_duplicate_count`, `status` (`draft` \| `completed` \| `discarded`), `uploaded_by`, `created_at`, `completed_at`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `(created_at DESC)` for import history & resuming active draft                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `bank_import_lines`          | `id`, `import_id`, `row_index`, `entry_date`, `amount_cents`, `description`, `normalized_description`, `fingerprint`, `review_status` (`pending` \| `matched` \| `created` \| `skipped`), `matched_entry_id` (nullable), `updated_at`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Unique `(fingerprint)` for cross-import deduplication; `(import_id, row_index)` for ordered review                                                                                                                                                                                                                                                                                                                                                                                                              |
| `reconciliations`            | `id`, `account` (`bank`), `statement_end_date`, `opening_balance_cents`, `statement_ending_balance_cents`, `cleared_net_cents`, `status` (`in_progress` \| `completed` \| `undone`), `snapshot_json` (saved report on completion), `completed_by`, `completed_at`, `undone_by`, `undone_at`, `created_at`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `(account, status, statement_end_date DESC)` for active/latest reconciliation & reconciled-through status                                                                                                                                                                                                                                                                                                                                                                                                       |
| `bookkeeping_backfill_state` | Singleton or keyed job state tracking `target_start_date`, `source_cursor_json`, `status`, `updated_at`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Singleton PK                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

Every write records an entry in the existing `audit_events` table attributed to the acting identity.

---

## File Responsibility Map

Paths are repository-relative. New filenames below are proposed; inspect current ownership before
implementation and update this map whenever a phase adds or moves responsibility.

| Files / modules                                                                                                                                                                                                                                    | Responsibility                                                                                                                                                                                                                                                                                                                                             |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/contracts/src/setup.ts`, `auth.ts`, `bookkeeping.ts` (new), `index.ts`                                                                                                                                                                   | `bookkeeping` Module ID, `treasurer` role/access flags, Zod schemas for settings, categories, entries/splits, transfers/deposits, bank imports, reconciliations, reports, and CSV export.                                                                                                                                                                  |
| `packages/domain/src/bookkeeping/` (new: `money.ts`, `splits.ts`, `fiscalYear.ts`, `csvImport.ts`, `matching.ts`, `reconciliation.ts`, `reports.ts`, `ledgerCsv.ts`) + unit tests                                                                  | Pure deterministic domain logic: integer-cent parsing/formatting, split-sum validation, Organization-timezone fiscal year/quarter math, bank CSV parsing/fingerprinting, 60-day & sliding-window deposit matching, reconciliation balance equations, Income & Expense and Form 990-N/990-EZ/990 aggregation, RFC 4180 + formula-safe Ledger CSV rendering. |
| `apps/worker/src/control/migrations/003X_member_treasurer.sql` (new) + auth/membership helpers (`apps/worker/src/auth/`, `apps/worker/src/routes/organizationAccess.ts`)                                                                           | Expand D1 Better Auth role constraint for `treasurer`; grant/revoke/invite flows; Treasurer access flags in `/api/organization/auth-status`; enforce MFA & fail-closed guards.                                                                                                                                                                             |
| `apps/worker/src/organization/schema/migrations.ts`                                                                                                                                                                                                | Forward-only DO SQLite migrations for bookkeeping tables and justified indexes.                                                                                                                                                                                                                                                                            |
| `apps/worker/src/organization/bookkeeping/` (new: `settingsStore.ts`, `categoryStore.ts`, `ledgerStore.ts`, `derivedEntries.ts`, `backfillStore.ts`, `transferStore.ts`, `importStore.ts`, `reconciliationStore.ts`, `reportStore.ts`, `index.ts`) | All Durable Object SQLite storage operations, server-side lock & split invariants, idempotent Derived Entry writes, bounded backfill state, audit events.                                                                                                                                                                                                  |
| `apps/worker/src/organization/OrganizationStore.ts`, `rpc/types.ts`, `rpc/client.ts`, `rpc/repository.ts`                                                                                                                                          | Typed Workers RPC methods for Bookkeeping without external I/O.                                                                                                                                                                                                                                                                                            |
| `apps/worker/src/organization/donation/`, `ticketingStore/`, `seasonStore/`, `paymentRefundStore.ts`, `paymentDisputeStore.ts`                                                                                                                     | Invoke `derivedEntries` inside existing payment/refund/fee/dispute transactions when `bookkeeping` is enabled and date >= `books_start_date`.                                                                                                                                                                                                              |
| `apps/worker/src/organization/complianceStore.ts`, `apps/worker/src/jobs/deliveries/compliance.ts`                                                                                                                                                 | Linked Bookkeeping review reminder (1/3/6/12-month recurrence), Treasurer email fanout for that reminder only, auto-complete on reconciliation.                                                                                                                                                                                                            |
| `apps/worker/src/organization/scheduler.ts`, `apps/worker/src/jobs/contracts.ts`, `consumer.ts`, `apps/worker/src/jobs/bookkeepingBackfill.ts` (new)                                                                                               | Bounded cursor-based backfill job handoff through `JOBS_QUEUE`.                                                                                                                                                                                                                                                                                            |
| `apps/worker/src/routes/organizationBookkeeping.ts` (new), `donationsRoutes.ts`, `seasonsRoutes.ts`, `reportsRoutes.ts`, `router.ts`                                                                                                               | Host-validated, MFA-enforced Bookkeeping endpoints; Treasurer permissions on Financial Summary, payment reads, Manual Donations, Thank-You Letter Status, and cash dues.                                                                                                                                                                                   |
| `apps/worker/src/organization/organizationExport.ts`, `exportStore.ts`, `docs/architecture/csv-contracts.md`                                                                                                                                       | Add Ledger CSV to Organization Export when Bookkeeping has data; document Ledger CSV header and behavior in `csv-contracts.md`.                                                                                                                                                                                                                            |
| `apps/web/src/account/organizationFeatures/registry.ts`, `ModuleSettingsView.tsx`, `OrganizationAccess.tsx`, `App.tsx`, `appRouting.tsx`, `apps/web/src/api/bookkeeping.ts` (new)                                                                  | `Finance → Bookkeeping` nav entry, lazy route code splitting, Treasurer Access management in Access settings, shell visibility for treasurer-only accounts.                                                                                                                                                                                                |
| `apps/web/src/account/bookkeeping/` (new: `BookkeepingPage.tsx`, `RegisterTab.tsx`, `EntryDrawer.tsx`, `DepositDialog.tsx`, `ImportTab.tsx`, `ReconcileTab.tsx`, `ReportsTab.tsx`, `SettingsTab.tsx`, plus UI tests)                               | Non-accountant UI built with `@choir/ui`, responsive mobile cards, 3-bucket Import review, pre-checked Reconcile + hints, Form 990-N/990-EZ/990 view, Settings & category editor.                                                                                                                                                                          |
| `apps/web/src/account/help/indexMeta.ts`, `content/musicFinanceSettings.ts` (or `content/bookkeeping.ts`), `content/glossary.ts`, `content/index.ts`                                                                                               | All six Help Center guides, route patterns, search keywords, and glossary definitions.                                                                                                                                                                                                                                                                     |
| `apps/worker/test/bookkeeping*.integration.test.ts`, `apps/web/e2e/bookkeeping.spec.ts`                                                                                                                                                            | Real-Worker integration tests (financial invariants, webhook replay, parity, RBAC, tenant isolation) and desktop/mobile Playwright E2E quarterly workflow.                                                                                                                                                                                                 |

---

## Financial Correctness & Test Strategy

Every phase builds automated tests for the financial invariants it introduces across all four layers
(`packages/domain` & `packages/contracts` unit tests, Worker/DO integration tests, Vitest UI tests,
and Playwright desktop + mobile E2E tests):

1. **Integer-cent precision & parsing:** All storage/math in integer cents. Test `$1,234.56`,
   `($45.00)`, `-0.01`, separate debit/credit columns, BOM/CRLF, quoted commas; reject `10.999`,
   `NaN`, overflow.
2. **Zero double-counting:** Trace online sale → Stripe fee → Stripe payout transfer and check
   donation → Deposit transfer end-to-end; transfers contribute \$0 to Income & Expense; replayed
   webhooks and repeated backfills produce zero duplicates.
3. **Exact parity with Financial Summary:** Integration test asserting Bookkeeping Derived Entry
   totals match `commerceReportStore` to the exact cent over the same date range >= Books Start
   Date.
4. **Split-entry conservation:** Reject even a `1¢` mismatch on create or post-reconciliation edit;
   verify reports never double-count parent + splits and Ledger CSV amounts sum to the exact ledger
   net total.
5. **Reconciliation & lock integrity:** Block completion at `±1¢`, complete only at `0¢`; prove one
   quarterly reconciliation equals three monthly reconciliations; enforce partial locks server-side
   (date/total/account/void locked; category/valid splits/payee/memo editable & audited); only
   Owners/Admins can undo the latest reconciliation.
6. **Dates, timezones & start-date boundaries:** Midnight (`23:59` vs `00:01`), DST transitions,
   non-January fiscal years/quarters, pre-start exclusion, prior-period payouts/deposits against
   opening balances.
7. **Messy real-world bank CSV fixtures:** 3+ major US bank CSV formats, overlapping-download
   deduplication, preserving genuinely identical same-day charges (ordinal fingerprint), draft
   pause/resume without double-posting, sliding-window deposit suggestions, and CSV
   formula-injection escaping (`=`, `+`, `-`, `@`).
8. **Refunds & disputes:** Full refunds, linked ticket+donation refunds, manual donation voids,
   disputes opening (`needs_response`) → `won` (net \$0) vs `lost` (net negative).
9. **Access control, MFA & tenant isolation:** Every endpoint verified across Owners, Admins,
   Treasurer-only, Member+Treasurer, Box Office, Website Editor, regular Members, and cross-org
   hosts, plus `check:routes`, `check:do-runtime`, and `qualify:staging:evidence`.
10. **End-to-end UX & Help Center:** Vitest UI tests, Help Center `integrity.test.ts` and
    `HelpCenter.ui.test.tsx`, and Playwright desktop/mobile E2E walking a complete quarterly
    catch-up.

---

## Phase-by-Phase Execution Playbook

Each phase below is sized for **one fresh agent session**. Do not combine phases in a single session
unless explicitly requested. Always preserve unrelated local edits (for example, any uncommitted
`AuditionManager` edits).

### Phase 0 — ADR Approval (User Gate)

- **Action:** Once the user approves, optionally rename ADR 0091's file if requested, change
  `Status: Proposed` → `Status: Accepted` in ADRs 0091, 0092, and 0093, update the Phase Progress
  Tracker above, format with Prettier, and commit the documentation baseline (if user authorizes).

### Phase 1 — Foundations: Module, Treasurer Access, Settings, Categories & Shell

- **Deliverables:**
  - Add `bookkeeping` to `moduleIdSchema` (defaults off) and wire module toggle in Module Settings.
  - Add control-plane D1 migration for `treasurer` role (mirroring `0028_member_box_office.sql`);
    implement Treasurer grant/revoke/invite flows, `/api/organization/auth-status` flags, and Access
    page UI (`OrganizationAccess.tsx`).
  - Grant Treasurer read access to Financial Summary & payment lists, plus write access to Manual
    Donations, Thank-You Letter Status (blocked on refunded donations), and cash dues; verify all
    restricted admin routes fail closed (`403`).
  - Add DO SQLite migration for `bookkeeping_settings`, `bookkeeping_categories`, `ledger_entries`,
    `ledger_entry_splits`, `bank_imports`, `bank_import_lines`, `reconciliations`, and
    `bookkeeping_backfill_state` with all justified indexes.
  - Add `packages/contracts/src/bookkeeping.ts` and `packages/domain/src/bookkeeping/money.ts` +
    `fiscalYear.ts`.
  - Implement Bookkeeping settings (fiscal year start month, Books Start Date,
    Bank/Stripe/Undeposited opening balances, bank nickname, review cadence linked to one Compliance
    & deadlines reminder with Treasurer email fanout) and starter categories CRUD + 990 mapping.
  - Add lazy-loaded `Finance → Bookkeeping` shell with working **Settings** tab and placeholder tabs
    for Register, Import, Reconcile, Reports; handle disabled-module message for treasurer-only
    users.
- **Required tests & checks:**
  - Unit tests for money parsing/formatting, fiscal year/quarter math, contract schemas, and
    populated DO migration upgrade.
  - Real-Worker integration tests for Treasurer RBAC (treasurer-only, Member+Treasurer, Box Office,
    Website Editor, Member, cross-Organization isolation, MFA), Thank-You Letter Status toggle,
    settings/category CRUD, and linked compliance reminder creation + Treasurer recipient fanout.
  - Focused UI tests for Settings tab and Access page Treasurer controls.
  - Run `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm run check:routes`,
    `npm run check:do-runtime`, focused unit/UI tests, build web + focused integration tests.
- **Exit:** Update Phase Progress Tracker & File Responsibility Map, report verification summary,
  and stop.

### Phase 2 — Ledger, Simple Splits, Automatic Derived Entries & Backfill

- **Deliverables:**
  - Domain modules `splits.ts` and register grouping helpers.
  - DO `ledgerStore.ts` (manual entries + simple splits, voiding, server-side split-sum validation,
    audit trail), `derivedEntries.ts` (ticket, bundle, donation, add-on donation, dues, buyer fee,
    processor fee, refund, dispute open/won), and `backfillStore.ts`.
  - Hook `derivedEntries` inside existing payment/refund/fee/dispute transactions (gated on
    `bookkeeping` enabled and entry date >= `books_start_date`).
  - Bounded cursor-based backfill job via `scheduler.ts` → `JOBS_QUEUE` → `bookkeepingBackfill.ts`
    triggered when enabling Bookkeeping or moving `books_start_date` earlier before first
    reconciliation.
  - Register API routes & **Register** tab: account switcher (Bank, Stripe Balance, Checks & cash to
    deposit), daily grouped Derived Entry rows expanding to individual sales with source badges,
    running balance, **Add expense** and **Add other income** drawers (positive dollar inputs,
    inline **Split** with `Remaining: $0.00`, donor-check nudge on Add other income), responsive
    mobile card layout.
- **Required tests & checks:**
  - Unit tests for split conservation, daily grouping, payment-method routing (`other` excluded),
    timezone boundary dates.
  - Worker integration tests for webhook replay idempotency, fee reconciliation posting, refund &
    linked-donation refund, dispute open → won vs lost, bounded backfill resumption, and
    **exact-cent parity with `commerceReportStore` / Financial Summary**.
  - UI tests for Register tab, grouped expansion, Add expense/other income, split validation, mobile
    view.
  - Run `format:check`, `lint`, `typecheck`, `check:routes`, `check:do-runtime`, focused
    unit/UI/integration tests.
- **Exit:** Update Phase Progress Tracker & File Responsibility Map, report verification summary,
  and stop.

### Phase 3 — Deposits, Stripe Payout Transfers & Checks & Cash to Deposit

- **Deliverables:**
  - DO `transferStore.ts`: **Record deposit** (Transfer from Undeposited Funds to Bank linking
    selected receipts, or prior-period deposit against opening Undeposited Funds balance; one-click
    undo while unreconciled) and **Record Stripe payout** (Transfer from Stripe Balance to Bank,
    including prior-period payout against opening Stripe Balance; `provider_payout_id` left null).
  - Expected Stripe Balance calculation and informational status header (**Reconciled through**,
    unmatched import count, >60-day Undeposited Funds notice).
  - **Record deposit** and **Record Stripe payout** dialogs on the Register tab, plus **Checks &
    cash to deposit** view showing open receipts.
- **Required tests & checks:**
  - Integration tests verifying zero double-counting across full lifecycles (online sale → fee →
    Stripe payout; check donation → Deposit → Bank; undo Deposit restores receipts; prior-period
    payout/deposit against opening balances).
  - UI tests for Record deposit, undo deposit, Record Stripe payout, and expected Stripe Balance.
  - Run `format:check`, `lint`, `typecheck`, `check:routes`, `check:do-runtime`, focused
    unit/UI/integration tests.
- **Exit:** Update Phase Progress Tracker & File Responsibility Map, report verification summary,
  and stop.

### Phase 4 — Bank CSV Import, 3-Bucket Review, Draft Save & Deposit Reconstruction

- **Deliverables:**
  - Domain modules `csvImport.ts` (parsing via `csvRows.ts`, signed amount vs debit/credit columns,
    date formats, same-day ordinal fingerprinting) and `matching.ts` (60-day Bank match, pending
    Deposit, linear sliding-window date-consecutive Deposit reconstruction, likely Stripe payout,
    remembered normalized payee category).
  - DO `importStore.ts`: upload & deduplicate lines (no R2 storage), remember column mapping,
    persist draft review state, batch confirm (**Confirm all** / by type), create single or split
    entry, reconstruct Deposit, mark prior-period payout/deposit, skip line, finish/discard draft.
  - **Import** tab: Step 1 Upload + 5-row red/green preview, Step 2 Three-bucket review (**Matched
    for you**, **Bank deposits to link**, **Needs a category** with inline Split), draft resume
    banner, Step 3 summary.
- **Required tests & checks:**
  - Domain & integration tests with 3+ realistic US bank CSV fixtures (single signed, debit/credit,
    parentheses negatives, BOM/CRLF, overlapping date ranges, two identical same-day charges,
    sliding-window deposit match, draft pause/resume without double-posting, size/row cap errors).
  - UI tests for column mapping preview, three-bucket review, batch confirm, deposit picker, inline
    split, and draft resume.
  - Run `format:check`, `lint`, `typecheck`, `check:routes`, `check:do-runtime`, focused
    unit/UI/integration tests.
- **Exit:** Update Phase Progress Tracker & File Responsibility Map, report verification summary,
  and stop.

### Phase 5 — Bank Reconciliation, Partial Locking, Undo & Reminder Auto-Complete

- **Deliverables:**
  - Domain module `reconciliation.ts` (difference calculation, discrepancy hint generator).
  - DO `reconciliationStore.ts`: start/resume in-progress Bank reconciliation for any statement end
    date (pre-selecting bank-imported entries dated <= statement end date as cleared), toggle
    cleared entries, enforce `difference === 0` on Complete, save immutable report snapshot, lock
    Books Start Date & opening balances after first completion, auto-complete linked compliance
    reminder when statement end date >= reminder due date, Owner/Admin-only undo of latest
    reconciliation (audited).
  - Server-side partial-lock enforcement in `ledgerStore.ts` & `transferStore.ts` (reject date,
    total amount, account, void, or deposit-unlink mutations on reconciled entries; allow audited
    category, total-preserving split allocation, payee, and memo updates).
  - **Reconcile** tab: statement date/ending balance form, pre-checked cleared list, live difference
    banner + plain-English discrepancy hints, Complete action, history list with printable snapshot,
    Owner/Admin Undo latest action.
- **Required tests & checks:**
  - Domain & integration tests: `±1¢` completion rejection, single quarterly vs three monthly
    reconciliations equivalence, pre-checked imported lines, server-side partial-lock enforcement
    (blocked mutations vs allowed audited recategorization & split reallocation), Treasurer `403` on
    undo, Owner/Admin undo latest only, reminder auto-completion, opening-balance lock after first
    reconciliation.
  - UI tests for Reconcile tab, discrepancy hints, completion, history view, and role-gated Undo.
  - Run `format:check`, `lint`, `typecheck`, `check:routes`, `check:do-runtime`, focused
    unit/UI/integration tests.
- **Exit:** Update Phase Progress Tracker & File Responsibility Map, report verification summary,
  and stop.

### Phase 6 — Reports, Form 990 Summary, Ledger CSV, Organization Export, E2E & Help Center

- **Deliverables:**
  - Domain modules `reports.ts` (Income & Expense by date range / fiscal quarter / fiscal year with
    optional prior-period comparison; Form 990 Summary with 990-N gross receipts + 3-year \$50,000
    average header and 990-EZ / full 990 breakdown + unmapped section) and `ledgerCsv.ts` (expands
    splits with shared entry ID, RFC 4180 + formula-injection neutralization +
    `withCsvExportTimestamp`).
  - DO `reportStore.ts`, Reports API routes, Organization Export integration
    (`organizationExport.ts`), and `docs/architecture/csv-contracts.md` update.
  - **Reports** tab: Income & Expense Statement, Form 990 Summary (with explicit not-tax-advice
    notice), Bank Register print/view, Reconciliation report snapshots, Ledger CSV download.
  - All six **Help Center** guides registered in `indexMeta.ts`, authored in `content/`, terms added
    to `glossary.ts`, and verified via **Open help** on every screen (including treasurer-only and
    disabled-module views).
  - Full desktop + mobile Chromium Playwright E2E suite (`apps/web/e2e/bookkeeping.spec.ts`)
    covering quarterly catch-up end-to-end plus accessibility/keyboard checks.
- **Required tests & checks:**
  - Domain & integration tests for split-expanded totals, 990-N 3-year average (1, 2, 3+ years),
    retroactive category remapping, CSV formula-injection safety, Organization Export inclusion, and
    safe route boundary coverage (`qualify:staging:evidence` readiness).
  - Help Center checks: `npm run test:unit -- apps/web/src/account/help/integrity.test.ts`,
    `npm run test:ui -- apps/web/src/account/components/HelpCenter/HelpCenter.ui.test.tsx`, and
    `npm run test:e2e -- help-center.spec.ts`.
  - Full Bookkeeping E2E (`npm run test:e2e -- bookkeeping.spec.ts`) on desktop & mobile, plus
    `npm run check:ci` (strict browser-free gate).
- **Exit:** Update Phase Progress Tracker & File Responsibility Map, write final acceptance summary
  in this plan, and stop. Do not push or deploy without explicit user authorization.

---

## Release, Rollback, and Operational Limits

- Every phase is **material work** under `AGENTS.md`: report goal/architecture coverage, checks and
  skips, migration/rollback impact, tenant isolation, external effects, accessibility, performance,
  and regenerated artifacts.
- All D1 and DO SQLite migrations are forward-only and expand-only; `bookkeeping` defaults off, so
  restoring a prior Worker version leaves new tables unused and existing payment paths untouched.
- Never push `main`, run `deploy:staging`, touch hosted resources, or launch production without
  separate explicit user authorization (`npm run check:release` on a clean committed candidate
  before pushing `main`).
