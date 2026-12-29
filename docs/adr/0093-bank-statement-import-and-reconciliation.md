# ADR 0093: Bank Statement Import and Reconciliation

- Status: Accepted
- Date: 2026-12-29

## Context

The Bookkeeping Module (ADR 0091) must let a treasurer bring in bank activity and confirm the Bank
Money Account agrees with its bank statements. Volunteer treasurers often work in batches, for
example once a quarter, so the workflow must not assume a monthly cadence or require recording
activity as it happens. Automatic bank feeds need a paid aggregation provider, credential handling,
and ongoing consent management, which is out of proportion for an Organization with one bank
account.

## Decisions

### 1. CSV bank statement import

Treasurers import the CSV file their bank provides:

- **Parsing.** The file is parsed with the shared `packages/domain/src/csvRows.ts` and validated
  with `zod`. File size and row count are capped by the contract.
- **Column mapping.** The importer maps a date column and date format, a description column, and
  either one signed amount column or separate debit and credit columns. Amounts become integer
  cents. The mapping is saved per Organization for the next import.
- **No raw file retained.** Only the date, amount, and trimmed description of each line are stored,
  which limits exposure of account numbers or other bank details in the file. Nothing is written to
  R2.
- **Duplicate detection.** Each line gets a fingerprint from date, amount, normalized description,
  and an ordinal among identical lines on the same day. A unique index skips lines already imported
  from overlapping downloads.
- **Suggestions, never automatic.** Each line receives match suggestions in this order:
  1. An unreconciled Bank entry with the same amount, choosing the closest date within 60 days so
     checks that clear weeks after they are written still match.
  2. A pending Deposit, or a reconstructed Deposit (see section 3).
  3. A likely Stripe payout, which creates a Transfer when confirmed (including prior-period payouts
     against an opening Stripe Balance, per ADR 0091).
  4. A Finance Category remembered from the last confirmed line with the same normalized payee.

  The treasurer accepts a suggestion, creates a new entry (with optional split categories), marks a
  prior-period deposit or payout, or skips the line. Nothing is posted without confirmation. An
  in-progress import is saved as a draft so the treasurer can pause and resume reviewing lines
  without losing work or re-uploading the file.

### 2. Bank Reconciliation

- Only the Bank Money Account is reconciled, and an Organization has at most one reconciliation in
  progress.
- The treasurer enters the statement end date and ending balance, then confirms cleared entries.
  Bank entries created from or matched to an imported bank statement line (dated on or before the
  statement end date) are pre-selected as cleared by default and remain toggleable. The difference
  is the prior reconciled balance (or the Bank opening balance) plus cleared entries, minus the
  statement ending balance.
- **Complete** is available only when the difference is exactly zero. Completing a reconciliation
  locks its entries and saves a reconciliation report snapshot.
- **What locking protects.** On a reconciled entry, the **date, total amount, Money Account, and
  void status** are locked so the reconciled bank balance cannot drift. **Finance Category, split
  allocation (provided the split lines still sum to the exact locked total), payee, and memo**
  remain editable and are recorded in Organization Audit History. That lets an accountant reclassify
  an expense at tax time without undoing earlier reconciliations.
- To change a locked date, amount, account, or void status, an Owner or Administrator undoes the
  most recent completed reconciliation, which unlocks its entries and is recorded in Organization
  Audit History. Only the latest reconciliation can be undone.

### 3. Any cadence, including quarterly catch-up

- **No required cadence.** A reconciliation covers everything from the previous reconciled statement
  end date (or the Books Start Date) to any later statement end date the treasurer chooses. It may
  span several bank statements, using the latest statement's ending balance; intermediate statements
  do not need their own reconciliation. Nothing in Bookkeeping becomes overdue, blocked, or locked
  because time has passed.
- **Nothing must be recorded as it happens.** Derived Entries arrive automatically. Expenses,
  Deposits, and Stripe payout Transfers can all be created later from imported bank lines.
- **Multi-month imports.** One import may cover several months. The row cap is sized for at least a
  year of a small Organization's bank activity, and overlapping files are deduplicated.
- **Batch confirmation.** The treasurer can review the list of suggested matches and accept all of
  them in one action, or accept them by type (for example, all likely Stripe payouts). Each
  acceptance is still an explicit treasurer decision and is audited.
- **Deposit reconstruction.** For a bank deposit line with no recorded Deposit, the treasurer picks
  Undeposited Funds receipts dated on or before the line (or records a prior-period deposit against
  the opening Undeposited Funds balance), with a running total that must equal the line amount.
  Bookkeeping suggests a group only when receipts that are consecutive by date sum exactly to the
  amount. A linear sliding window finds these groups, avoiding a subset-sum search.
- **Review cadence and reminder.** Bookkeeping settings offer a review cadence: monthly, quarterly
  (default), twice a year, yearly, or no reminder. The cadence only drives a reminder. Bookkeeping
  owns one reminder in the Organization compliance catalog (ADR 0048), with a recurrence of 1, 3, 6,
  or 12 months. It is delivered to Owners, Administrators, and Treasurer Access holders, which
  amends the ADR 0048 recipient rule for this reminder only. Marking it complete is not required,
  and completing a reconciliation through the due date completes it automatically.
- **Status at a glance.** Bookkeeping shows the reconciled-through date, unmatched imported lines,
  and Undeposited Funds receipts older than 60 days. These are informational and never block work.

## Considered Options

- **Automatic bank feed (for example, Plaid).** Rejected for now. It adds a paid provider, secrets,
  consent renewal, and security review for one account.
- **OFX/QFX import.** Deferred. CSV is universally available, and OFX can be added later behind the
  same matching step.
- **Automatic matching without confirmation.** Rejected. Wrong silent matches in a reconciled ledger
  are worse than one extra click.
- **Keep the raw CSV in R2.** Rejected. It retains bank details the product does not need.
- **Require one reconciliation per monthly statement.** Rejected. It is the accounting-textbook
  default, but it forces monthly work on volunteers. A reconciliation against a later statement's
  ending balance proves the same cumulative agreement.
- **Lock Finance Categories on reconciled entries.** Rejected. Reclassifying an expense for tax prep
  does not alter the bank balance, and forcing an undo chain across earlier quarters creates
  needless friction.
- **Suggest Deposits by searching any combination of receipts.** Rejected. Subset-sum search is
  exponential and produces surprising matches. Date-consecutive groups cover the common case of
  depositing everything received since the last trip to the bank.

## Compatibility and Rollback

Import and reconciliation state lives in the Organization Durable Object behind the Bookkeeping
Module and is added through forward-only migrations. The CSV handling follows the
[CSV contract](../architecture/csv-contracts.md), including formula-injection protection when lines
are exported.
