# Organization Box Office Access

- Status: Accepted
- Date: 2026-12-09

Owners and Administrators can grant Box Office access to an existing Organization Member. The grant
preserves the Member role, Profile, and any independent Website Editor grant. An invitation for a
Box Office role creates a box-office-only Membership without a roster Profile. Revoking that
invitation-based access removes the box-office-only Membership. Revoking an existing Member's grant
preserves their Membership.

Box Office access covers show-day ticketing operations: viewing the live-refreshing Concert Will
Call checklist and performance sales summary (including revenue metrics and ticket counts),
downloading Will-Call CSV lists, resending ticket confirmation emails, and validating tickets
through the QR Ticket Scanner (`/admin/tickets/scan`). Refunds, Season Bundles, Bundle Orders,
Discount Codes, Share & QR Codes, confirmation wording settings, and event ticket settings remain
restricted to Organization Owners and Administrators.

The canonical-host membership and Organization MFA checks apply to every Box Office operation.
Box-office-only accounts fail closed at ordinary Membership routes and Website Editor routes. The
shell can read their access status and ticketing module flag, and Box Office routes can read
Organization calendar settings (timezone), ticketed performance events (filtered to ticketed
performances for box-office-only accounts), and artwork referenced by ticketed performances.

Control-plane migration 0028 expands the Better Auth role constraints to include `box_office` and
adds an independent `boxOffice` grant column on `member`. It preserves Member and invitation IDs,
existing `websiteEditor` grants, roster enrollment and Profile reconciliation references, and
existing access. An older runtime rejects `box_office` roles at its Membership authorization
boundary and ignores additive Member grants.
