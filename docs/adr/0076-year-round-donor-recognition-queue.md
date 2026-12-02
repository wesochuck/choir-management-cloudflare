# Year-round donor recognition queue

Status: Accepted. Decision date: 2026-12-01

Extends [ADR 0075](0075-donation-publication-history-and-soft-deadlines.md). Original gift records
and publication history remain immutable; donor recognition is tracked separately as a lifecycle:
`awaiting_next_program` → `in_review` (for a named program) → `included` (in a named program).

## Decision

1. **Single Donate page, year-round giving:** Eligible giving levels and custom amounts stay
   available year-round. Program advertisement tiers (`includesProgramAd`) are offered only when an
   open named program is accepting ads (not explicitly closed and artwork deadline has not passed or
   is unset).
2. **Explicit donor opt-in:** The Donate page replaces the anonymous checkbox with a single program
   recognition opt-in checkbox, unchecked by default. Leaving it unchecked marks the gift as not
   listed (`recognitionOptIn: false`, `anonymous: true`). Levels are eligible for program
   recognition by default with an optional per-level exclusion toggle.
3. **Window-aware expectations:** Before a program's recognition cutoff, donors see "List my name in
   the [Program name]." After the cutoff, when a program is closed, or between programs, donors see
   "List my name in the next available program." Receipts (web and email) mirror the same
   expectation.
4. **Automatic queue for paid opted-in gifts only:** Pending, refunded, expired, anonymous,
   opted-out, and legacy gifts with unknown preference (`recognition_opt_in IS NULL`) never enter
   the recognition queue. Manual donations evaluate timing against their `receivedAt` date.
5. **Auto-grouping and tier rollup:** Repeat paid opted-in gifts from the same donor/patron
   automatically group into one recognition listing without merging underlying donation records, and
   the giving level reflects the summed gift total. Staff can confirm/edit display names and
   manually combine or split listings.
6. **Explicit inclusion:** Opening the next program moves `awaiting_next_program` listings into
   `in_review` for that program. Exporting CSV names never marks listings included. Only staff
   explicitly marking listings `included` finalizes them; included listings do not roll into later
   programs, and unreviewed listings stay visible.
