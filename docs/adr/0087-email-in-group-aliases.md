# Email-In Group Aliases

- Status: Accepted
- Date: 2026-12-13

Organization Owners and Organization Administrators can create **Email-In Group Aliases** that let
directors send an email from their regular email client directly to an Event's RSVP list or a Roster
Group without signing into the portal or opening the Communications composer.

## Address format and multi-tenant routing

- Each environment configures `INBOUND_EMAIL_BASE_ADDRESS` (for example,
  `groups@staging.musicsite.org` on staging and `groups@musicsite.org` on production) backed by a
  single literal Cloudflare Email Routing rule pointing to that environment's Worker with RFC 5233
  subaddressing (`+tag`) enabled on the zone. Staging and production remain strictly isolated on the
  shared zone without per-event DNS mutations or competing for the apex catch-all rule.
- Each alias receives a globally unique `routing_tag` formatted as `<readable-slug>-<8-char-code>`
  (lowercase `[a-z0-9-]`, 40 bits of random entropy), producing addresses such as
  `groups+winter-concert-k7m2x9pq@musicsite.org`.
- The Organization Durable Object (`inbound_email_aliases`) is authoritative for alias definitions,
  target filters, and intake history (`inbound_email_events`). Control-plane D1 stores only a thin
  routing index (`inbound_email_alias_routes`) mapping active `routing_tag` values to
  `(organization_id, alias_id)` with global uniqueness enforcement and fail-closed
  cross-Organization ownership checks.
- Rotating an alias generates a fresh `routing_tag`, immediately invalidating the previous address
  in both the Organization Durable Object and D1 routing index without losing alias history.

## Security, anti-spoofing, and zero-backscatter boundary

1. **Envelope and loop checks:** The Worker `email()` handler rejects messages exceeding 22 MB raw
   MIME size, missing or unknown `+tag` values, mismatched base addresses, or automated/loop headers
   (`Auto-Submitted` other than `no`, `Precedence: bulk|junk|list|auto_reply`, empty bounce sender,
   or self-originated senders) via SMTP `message.setReject(...)` with zero outbound reply.
2. **Sender authentication:** Raw MIME is buffered once and parsed with `postal-mime`. The handler
   inspects Cloudflare's `Authentication-Results` header and requires either `dmarc=pass` aligned
   with the single `From` header address, or (when DMARC is `none`/absent) aligned `dkim=pass` or
   `spf=pass`. Unauthenticated, misaligned, or failing messages are rejected at SMTP level.
3. **Strict verified Owner/Administrator authorization:** The resolved Organization must be
   `active`, and the normalized `From` address must belong to an Organization Owner or Organization
   Administrator in D1 (`member` joined to `user` with `role IN ('owner', 'admin')` and
   `emailVerified = 1`). Unauthorized senders receive SMTP `message.setReject(...)` with zero
   backscatter and zero disclosure of Organization or event existence.
4. **Operational safeguards:** Inside the Organization Durable Object, intake verifies that the
   Communications module is enabled, the alias is enabled, any linked event is active (not canceled
   or archived), the message `dedupe_key` (derived from `Message-ID` or message fingerprint) has not
   been processed, and Organization inbound relay rate limits (10 per hour, 30 per day) are not
   exceeded. Consistent with ADR 0078, broadcasts exceeding 500 reachable recipients are rejected
   with a notice directing the administrator to the interactive Communications review flow.

## Content sanitization, replies, attachments, and delivery

- Inbound broadcasts flow through the canonical `communication_messages`,
  `communication_deliveries`, `scheduled_job_outbox`, and `JOBS_QUEUE` delivery pipeline, retaining
  deduplication, consent/suppression checks, global provider suppression, unsubscribe links,
  delivery history, and retry workflows.
- `Reply-To` on recipient emails is set to the sending administrator's verified email and display
  name so member replies go to the director rather than back to the broadcast alias.
- Inbound HTML is sanitized through a strict allowlist (stripping scripts, styles, iframes, forms,
  event handlers, `javascript:`/`data:` URLs, and `cid:` inline signature clutter) and wrapped in
  the Organization's branded email document with sender attribution, unsubscribe footer, and
  physical address. Template placeholder expansion is skipped so literal `{...}` prose never fails
  delivery.
- Safe file attachments (allowlisted documents, images, and audio; max 10 files, 10 MB per file, 15
  MB total decoded bytes; executables, scripts, archives, HTML, and SVG rejected) are stored
  temporarily in Organization-scoped R2
  (`org/<organizationId>/inbound-attachments/<messageId>/<attachmentId>`) and reclaimed after 7 days
  once the message leaves `Queued` state via a bounded `inbound_attachment_cleanup` job.
- Verified Owners and Administrators receive a confirmation receipt email on successful queueing (or
  an actionable rejection email on operational/validation failure), tracked in D1
  `email_provider_routes` under `source_kind = 'inbound_relay_receipt'`.

## Migration and rollback

- D1 migration `0029_inbound_email_aliases.sql` adds `inbound_email_alias_routes` and expands
  `email_provider_routes.source_kind` to include `'inbound_relay_receipt'`.
- Organization schema migration `168` adds `inbound_email_aliases`, `inbound_email_events`,
  `communication_message_attachments`, and nullable `communication_messages.inbound_relay_json`.
- Organization schema migration `174` extends `inbound_email_aliases` with `kind = 'contact_list'`
  and nullable `contact_list_id` (`REFERENCES contact_lists(id) ON DELETE SET NULL`), allowing
  verified Owners and Administrators to email any single manual or auto-managed Contact List under
  the same sender authentication, rate-limit, consent/suppression, and 500-recipient guardrails.
  Deleted custom Contact Lists fail closed using `rejected_event_unavailable` with an explanatory
  reason. Newly created and rotated routing tags prepend the normalized Organization slug
  (`<org-slug>-<label-slug>-<8-char-code>`, bounded under RFC 5321 local-part limits) while
  preserving existing routing tags verbatim.
- All changes are forward-only and additive; older Worker versions ignore the new tables and
  nullable column without disrupting existing Communications, RSVP, or feedback workflows.
