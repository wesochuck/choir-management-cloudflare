# ADR 0091: Bookkeeping Module and Cash-Basis Ledger

- Status: Accepted
- Date: 2026-12-29

## Context

Organizations already record ticket, donation, dues, processing-fee, refund, and dispute facts for
their Connected Payment Account, plus Manual Donations and cash dues. Small nonprofit Organizations
— typically one bank account and a handful of expense types — still keep separate spreadsheets or
accounting software to track expenses, reconcile the bank statement, and prepare year-end figures
for an accountant or Form 990 filing.

We want simple bookkeeping inside the product without becoming general-purpose accounting software.

## Decisions

### 1. Optional Bookkeeping Module

Add a `bookkeeping` Module that defaults off. Disabling it preserves all bookkeeping data. Its admin
area is labelled **Bookkeeping** and sits in the existing Finance navigation group beside Ticketing,
Donations, and Seasons & Dues. Every Bookkeeping operation requires the canonical-host Membership
check and Organization MFA. Access is limited to Owners, Administrators, scoped Platform
Administrators, and Treasurer Access holders (ADR 0092).

### 2. Cash-basis, single-entry ledger with simple splits

The ledger is cash-basis: an entry exists when money moves, not when it is owed. Each Ledger Entry
is one dated, signed integer-cent amount in exactly one Money Account, with a Finance Category,
payee, memo, and source. There is no chart of accounts, journal, invoices, bills, or accruals.

An Organization has three Money Accounts:

- **Bank**: the Organization's one bank account and the only reconciled account.
- **Stripe Balance**: system-managed. It holds online receipts net of processing fees until payout.
- **Undeposited Funds**: system-managed. It holds checks and cash received but not yet banked.

Version 1 supports one Bank account. The account is stored as a value, not a flag, so a later
decision can add accounts without reshaping entries.

Manual and bank-imported Bank entries support **simple splits**: one parent Bank Ledger Entry may be
divided across two or more split lines, each with its own Finance Category, amount, and optional
memo, whose amounts sum exactly to the parent entry's amount. The parent entry reconciles as one
Bank line, while income, expense, and Form 990 reports aggregate at the split-line level (or the
parent category when unsplit). Derived Entries are not split because each source fact is already its
own row.

### 3. Derived Entries from existing payment facts

When a ticket order, donation (including checkout add-on donations), or dues obligation becomes
`paid` or `refunded`, or a dispute opens or is won, the Organization Durable Object writes the
matching Derived Entries in the same transaction as the payment transition:

- Gross income routes by payment method:
  - `stripe` (online payments) → **Stripe Balance**
  - `bank_transfer` → **Bank**
  - `check`, `cash`, and `card_offline` → **Undeposited Funds**
  - `other` → excluded from cash books by default, since it may represent non-cash or in-kind gifts
    (if cash was actually received, the treasurer can record it manually)
- A buyer-paid fee is recorded as income.
- The processor fee becomes an expense in Stripe Balance once the existing fee reconciliation knows
  the fee.
- Refunds are recorded as negative entries.
- When a Stripe dispute opens (Stripe holds the funds), a negative entry is written to Stripe
  Balance. If the dispute transitions to `won`, a reversing positive entry is written. Because the
  current dispute record does not track Stripe's dispute fee, any dispute fee is entered manually if
  one occurs.

Each Derived Entry has a unique source key (source type, source ID, role), so webhook replays and
retries never duplicate entries. A Derived Entry's amount and date come from its source record and
cannot be edited in Bookkeeping. Correct the source record instead. Its Finance Category and memo
may be changed.

Derived Entries are written only while the Module is enabled and only for payments dated on or after
the Books Start Date. Enabling the Module, or moving the Books Start Date earlier before the first
completed reconciliation, triggers a bounded, cursor-based backfill. The backfill is handed off
through the existing scheduler to `JOBS_QUEUE` and is idempotent by source key.

The register displays Derived Entries grouped by day, source, and Money Account, and expands to
individual records. Grouping is presentation only. Storage keeps one row per source fact so refunds
and reconciliation stay precise.

### 4. Books Start Date, opening balances, and in-transit money

The books begin on an Organization-chosen Books Start Date. It defaults to the first day of the
current fiscal year. The Organization enters the Bank opening balance for that date, and may also
enter optional opening balances (defaulting to zero) for Stripe Balance and Undeposited Funds to
represent money already in transit on the Books Start Date (such as a late-December sale that pays
out in early January, or a December check deposited in January).

Payment records before the Books Start Date stay in their modules and do not create Derived Entries.
A bank-import line or manual Transfer may still be recorded as a prior-period Stripe payout or
prior-period deposit against those opening balances without requiring a matching sale or receipt in
the books. The Books Start Date and opening balances can change only until the first reconciliation
is completed.

### 5. Transfers and Deposits

A Transfer moves money between Money Accounts and is never income or expense. A Deposit is a
Transfer from Undeposited Funds to Bank that names the specific receipts it contains (or marks a
prior-period deposit against the opening balance), so one bank deposit of several checks matches the
receipts it covers. A Stripe payout is a Transfer from Stripe Balance to Bank.

### 6. Seeded categories and flexible Form 990 mapping

Each Finance Category has a kind (income or expense), an optional Form 990 reporting line, and, for
expense Categories, a functional class: program, management and general, or fundraising.
Organizations may rename, add, archive, and remap Categories at any time.

Starter Categories seeded when Bookkeeping is initialized:

- **Income:** Donations and contributions (Contributions), Ticket sales (Program service revenue),
  Member dues (unmapped until chosen at setup), Fundraising events (Fundraising events), Grants
  (Contributions), Interest and other (Other revenue).
- **Expense:** Venue and rehearsal space (Program), Music and licensing (Program), Accompanist and
  staff fees (Program), Processing fees (Management and general; used for automatic processor fees),
  Insurance, bank and filing fees (Management and general), Printing and marketing (Fundraising).

Reports always compute 990 groupings from the current mapping rather than storing a 990 line on each
entry, so remapping applies to past periods. The seeded Member Dues Category has no default 990
line. Setup asks the Organization to choose between membership dues and program service revenue, and
the Form 990 Summary lists unmapped Categories separately instead of guessing.

The Form 990 Summary is structured for Organizations of varying sizes:

- **990-N e-Postcard header (prominent by default):** Gross receipts for the fiscal year, plus a
  three-year average gross receipts indicator against the IRS \$50,000 990-N threshold (noting when
  fewer than three fiscal years are present in the books).
- **Detailed breakdown (for 990-EZ, full Form 990, or accountant hand-off):** Revenue grouped by
  Form 990 reporting line, expenses grouped by functional class, and any unmapped Categories.

The Form 990 Summary is a preparation worksheet. It is not tax advice and does not file anything,
and the product says so where it appears.

### 7. Configurable fiscal year

The Organization chooses a fiscal year start month (default January). Reports offer fiscal-year and
fiscal-quarter periods alongside arbitrary date ranges in the Organization Timezone. Bookkeeping
never assumes the books are kept monthly. The review cadence and catch-up workflow are defined in
ADR 0093.

### 8. Stripe payouts are recorded manually in version 1

Version 1 makes no new Stripe calls. A Stripe payout enters the ledger when the Treasurer records a
Transfer or confirms a matched bank-import line (ADR 0093). The register shows an informational
expected Stripe Balance. Transfers carry a nullable provider payout reference that version 1 leaves
empty.

Automatic payout sync is planned future work and needs its own ADR. The expected shape is a bounded,
read-only, per-Organization job that runs outside Durable Object transactions, fetches
connected-account payouts, and adopts a matching manual Transfer instead of duplicating it.

### 9. Reports and export

Bookkeeping provides these reports:

- Income and Expense Statement
- Bank Register with running balance
- Reconciliation reports
- Form 990 Summary (990-N gross receipts header plus 990-EZ / full 990 breakdown)
- Ledger CSV export (expanding split entries into one row per split line with a shared entry ID so
  category totals sum cleanly) that follows the [CSV contract](../architecture/csv-contracts.md)

The ledger CSV is also added to the Organization Export.

## Considered Options

- **Double-entry general ledger.** Rejected. It is accurate but too complex for the target
  Organizations, and the three-account model covers the single-bank case.
- **Compute the ledger on read from payment tables.** Rejected. Reconciliation needs durable
  per-entry cleared and locked state, and expenses need their own storage anyway.
- **Sync with external accounting software (for example, QuickBooks).** Deferred. It adds a
  provider, OAuth, and cost. The ledger CSV covers the accountant hand-off.
- **Store the 990 line on each entry.** Rejected. Remapping a Category would need a data rewrite,
  and Organizations need flexible mapping.

## Compatibility and Rollback

All bookkeeping data lives in each Organization's Durable Object SQLite and is added through
forward-only expand migrations. D1 changes only for Treasurer Access (ADR 0092). The Module defaults
off and Derived Entry writes are gated on it, so restoring an earlier Worker version leaves the new
tables unused and the payment paths unchanged. Re-enabling backfills any gap idempotently.

Code reachable from `OrganizationStore.ts` performs no external I/O. Every new route resolves the
Organization from the validated host before authorization, and tenant-isolation tests cover ledger,
import, reconciliation, report, and export paths.
