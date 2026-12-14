# Performance Door Access QR

- Status: Accepted
- Date: 2026-12-13

Organization Owners and Organization Administrators can generate a sign-in-free **Door Access QR**
for an individual ticketed Performance directly from **Ticketing → Concert Will Call**. Scanning the
QR code opens `/door/{slug}#{code}` for show-day door volunteers without requiring an Organization
Membership or Box Office account.

A Door Access QR is scoped strictly to one active (non-archived, non-canceled) ticketed Performance
and permits only three show-day door operations:

1. **Ticket validation scanning:** Validating ticket QR codes and 12-character manual ticket numbers
   against that Performance using the validation-only scanner (`Valid — Admit N` or `Invalid`). The
   target Performance ID comes exclusively from the verified server-side credential, never from
   client input.
2. **Live door sales monitoring:** Viewing and searching a live-refreshing (5-second) list of orders
   for that Performance (tickets sold vs. capacity, paid order count, buyer name, gift recipient
   name, ticket quantity, Single/Bundle badge, order status, and sale timestamp). Buyer email
   addresses, recipient email addresses, and all dollar/revenue amounts are excluded at the SQL
   projection layer.
3. **Redacted Will-Call CSV export:** Downloading a door Will-Call CSV containing names, quantities,
   status, and ticket type (`Name,Last Name,Quantity,Status,Type`) plus the Organization-timezone
   export timestamp footer, excluding buyer email addresses, dollar totals, and internal IDs.

Refunds, confirmation email resends, other Performances, Season Bundles, Discount Codes, and
Ticketing settings are never accessible through a Door Access QR. Management (viewing, generating,
rotating, and revoking the QR) is restricted to Organization Owners and Organization Administrators;
Box Office accounts cannot manage Door Access QRs.

## Security and lifecycle

- **On-demand creation and expiry:** No Door Access QR exists for a Performance until an Owner or
  Administrator creates one. Each link automatically expires **24 hours after the Performance's
  scheduled start time** (`starts_at + 86400s`). Creating or rotating a link after that cutoff is
  rejected with `409 Conflict`.
- **Fragment-code exchange:** The QR code and copied URL use `/door/{slug}#{code}` where `{code}` is
  a 22-character (128-bit) base64url HMAC derived from `SIGNED_LINK_SECRET`, the Organization ID,
  Performance ID, and active link nonce under a purpose-separated key (`ticket_door_access_share`).
  Organization SQLite stores `share_slug`, the SHA-256 digest `share_code_digest`, `nonce`,
  timestamps, and `revoked_at`. Keeping `{code}` in the URL fragment keeps secrets out of HTTP GET
  paths, server logs, and `Referer` headers while keeping the QR payload compact and surviving
  reloads.
- **Immediate rotation and revocation:** The browser exchanges `{ slug, code }` via a rate-limited
  `POST /api/public/door/exchange` for a short-format signed `ticket_door_access` envelope held in
  memory. Every subsequent `POST /api/public/door/orders`, `POST /api/public/door/scan`, and
  `POST /api/public/door/will-call` call resolves the Organization from the hostname first, verifies
  the signed envelope, and re-checks the live `nonce`, `revoked_at IS NULL`, `expires_at`, and
  Performance eligibility in the Organization Durable Object. Rotating or revoking the link
  immediately invalidates already-open devices on their next poll, scan, or download.
- **Headers and audit trail:** `/door/*` HTML shells and `/api/public/door/*` responses enforce
  `Referrer-Policy: no-referrer`, `Cache-Control: no-store` (for APIs), and `X-Robots-Tag: noindex`
  (for HTML). Link generation, rotation, revocation, and door ticket scans are recorded in
  Organization `audit_events`.

## Migration and rollback

Organization schema migration 167 creates the additive `ticket_door_access_links` table with a
partial unique index on active `share_code_digest` values
(`WHERE share_code_digest IS NOT NULL AND revoked_at IS NULL`). Older Worker versions ignore the new
table without affecting existing Ticketing, Will Call, or Box Office operations.
