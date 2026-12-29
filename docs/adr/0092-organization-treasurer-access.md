# ADR 0092: Organization Treasurer Access

- Status: Accepted
- Date: 2026-12-29

## Context

Many nonprofit Organizations have a volunteer treasurer who keeps the books but should not manage
the roster, communications, payment settings, or access. Today, bookkeeping-adjacent work such as
recording a check donation, toggling a donation's Thank-You Letter Status, marking dues paid in
cash, or reading the Financial Summary requires Organization Administrator access. Box Office
(ADR 0084) set the precedent for a narrow, Organization-scoped grant.

## Decisions

### 1. Treasurer Access grant

Owners and Administrators can grant Treasurer Access to an existing Organization Member. The grant
keeps the Member role, Profile, and any Website Editor or Box Office grant, and those grants stay
independent and combinable.

An invitation for the Treasurer role creates a treasurer-only Membership without a roster Profile.
The Owner and Administrator Profile requirement (ADR 0090) does not apply. Revoking an
invitation-based grant removes the treasurer-only Membership. Revoking an existing Member's grant
keeps their Membership.

Control-plane migration expands the Better Auth role constraint to include `treasurer`, following
the Box Office migration pattern.

### 2. What Treasurer Access covers

- All Bookkeeping operations (ADR 0091): register, manual entries and splits, Deposits and
  Transfers, bank statement import, starting and completing reconciliations, Finance Categories and
  the 990 mapping, Bookkeeping settings, reports, and the ledger CSV export.
- Read access to the Financial Summary report and to donation, ticket-order, and dues records.
- Recording Manual Donations, toggling Thank-You Letter Status on donations (still blocked on
  refunded donations), and marking dues paid in cash.

### 3. What stays restricted to Owners and Administrators

- Refunds and dispute handling
- Payment Activation, Connected Payment Account onboarding, and transaction-fee settings
- Donation, ticketing, season, and publication settings
- Roster, Profile, Membership, invitation, and access management
- Communications (including sending thank-you emails and editing email templates)
- Undoing a completed reconciliation (ADR 0093)
- The Organization Export

### 4. Enforcement

Every Treasurer operation applies the canonical-host Membership check and Organization MFA.
Treasurer-only accounts fail closed at ordinary Membership, Website Editor, and Box Office routes.
The shell can read their access status and the Bookkeeping, Donations, and Dues module flags. When
Bookkeeping is disabled, treasurer-only accounts see an explanation instead of the Bookkeeping area
while retaining their allowed donation and dues access when those modules are enabled. All changes
are attributed to the acting identity in Organization Audit History.

Holders of Treasurer Access (both standalone `treasurer` accounts without a Profile and Members with
the Treasurer grant, regardless of their Profile's `receiveFinancialAlerts` toggle) automatically
receive Organization financial alert emails and the Bookkeeping review reminder (ADR 0093). Profile
suppression flags (`doNotEmail` and provider suppression) are still respected when a Profile is
linked. Other alert types continue to follow Profile notification preferences.

## Considered Options

- **Make the treasurer an Administrator.** Rejected. It grants roster, communications, payment
  settings, and access control that a bookkeeping volunteer does not need.
- **Read-only treasurer.** Rejected. Recording expenses, deposits, Manual Donations, Thank-You
  Letter Status, and cash dues is the core treasurer job.

## Compatibility and Rollback

The role constraint is expanded forward-only. If an earlier Worker version is restored, it does not
recognize `treasurer`, and treasurer-only Memberships fail closed. Existing roles are unaffected.
Route tests and staging boundary evidence cover allowed and denied operations for treasurer-only
accounts, Members with the grant, and accounts from other Organizations.
