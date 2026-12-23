# ADR 0089: Unified Organization Email Dispatch, Feedback, and Activity Ledger

- Status: Accepted
- Date: 2026-12-23

## Context

Outbound emails previously exited through three separate Cloudflare Email Sending transport callers
(`provider.ts`, `platformEmail.ts`, `inboundReceipts.ts`), ten feature delivery modules that
repeated sender/branding/origin loading, and six Durable Object tables (`communication_deliveries`,
`audition_notifications`, `ticket_notifications`, `payment_notifications`, `checkout_reminders`, and
`transactional_email_logs`).

As a result:

- Roster Profile Activity only surfaced `communication_deliveries` (missing campaigns sent via a
  linked Contact) and `audition_notifications`. Commerce receipts, refunds, ticket gifts, ticket
  lookups, donation thank-yous, compliance reminders, checkout reminders, inbound relay receipts,
  test emails, and organization invitations were invisible.
- Contact Detail had no email history log at all—only a `lastEmailAt` query on
  `communication_deliveries.profile_id = contactId` that missed emails sent to a linked Profile and
  all non-campaign emails.
- Provider feedback only updated 4 of the 9 route kinds, skipped `gift:` routes, lacked a route for
  `ticket_lookup`, and could not attribute bounces on ticket, audition, or payment notifications to
  Profiles or Contacts.
- `transactional_email_logs` stored only aggregate job summaries without recipient addresses,
  `profile_id`/`contact_id`, or provider status.

## Decision

1. **Single Cloudflare Email Sending transport (`cloudflareTransport.ts`):** All calls to
   `PLATFORM_EMAIL.send(...)` live in `apps/worker/src/communications/cloudflareTransport.ts`. It
   centralizes `PLATFORM_EMAIL_MODE` (`disabled`/`capture`/`sandbox`), recipient allowlisting,
   global D1 suppression checks, and D1 `email_provider_routes` reservation/attachment/unknown-state
   handling. A static CI guard (`scripts/check-email-transport-boundaries.mjs`) prevents direct
   `PLATFORM_EMAIL.send(...)` calls elsewhere in production code.
2. **Single Organization email dispatch service (`organizationEmailDispatch.ts`):** Centralizes
   loading Organization sender config, branding, origin, and logo URL, enforces mandatory
   `sourceKind` and `sourceId` for Organization emails, and records into `email_activity` either via
   typed Workers RPC (`recordActivity: "rpc"`) for stateless sends or returns the result for atomic
   `transactionSync` writes (`recordActivity: "caller_atomic"`) on queue-backed flows.
3. **Canonical per-recipient ledger (`email_activity` in Organization DO):** Migration `177` creates
   `email_activity` with one row per recipient attempt (`UNIQUE (source_kind, source_id)`), triple
   recipient attribution (`profile_id`, `contact_id`, `recipient_email_normalized`), frozen rendered
   `subject`, `category`, `href`, `status` (`sent` | `failed` | `suppressed`), and provider delivery
   feedback columns.
   - Sent/failed/suppressed attempts are recorded; `test_email` rows are badged as `Test` and
     excluded from `lastDeliveredAt` email health calculations and Communications Overview.
   - `email_activity` is backfilled deterministically from existing `communication_deliveries`,
     `audition_notifications`, `ticket_notifications`, `payment_notifications`, and
     `checkout_reminders`.
   - `transactional_email_logs` is kept untouched during expand migration `177` for rollback safety
     and retired from reads in favor of `email_activity`.
4. **Domain workflow tables remain separate:** `communication_messages`, `ticket_notifications`,
   `payment_notifications`, `audition_notifications`, and `checkout_reminders` keep their domain
   state machines, retry UX, and foreign keys so receipts and abandonment flows do not flood
   Communications → Messages.
5. **Compliance reminders consolidate onto the automated communication pipeline:** Weekly compliance
   reminders are queued via `queueAutomatedOrganizationCommunication` alongside `attendance_report`,
   `ticket_will_call`, and `donor_list_reminder`, giving every administrator per-recipient delivery
   tracking, retries, and `email_activity` logging automatically.
6. **Platform auth email boundary (ADR 0009 preserved):** Global identity emails
   (`email-one-time-code`, `password-reset`, `email-change-*`) stay strictly on the platform lane
   and out of individual Organization Durable Objects. Organization-scoped `organization-invitation`
   emails record into the target Organization's `email_activity` ledger via best-effort RPC (never
   blocking invitation sending).
7. **Unified provider feedback:** D1 migration `0030` expands `email_provider_routes.source_kind` to
   include `ticket_gift`, `ticket_lookup`, and `organization_invitation`. The feedback queue
   forwards all Organization-scoped `sourceKind` events to the Organization DO via typed RPC
   `recordEmailProviderFeedback`, updating `email_activity` first, mirroring to legacy domain tables
   when applicable, and updating Profile/Contact email health and suppressions from the resolved
   `{ profileId, contactId }`.
8. **Unified read surfaces and lifecycle hooks:**
   - Profile Activity and Contact Detail read paginated email history from `email_activity`
     (`GET /api/organization/profiles/:profileId/emails` and
     `GET /api/organization/contacts/:contactId/emails`), with category filtering and a toggle for
     suppressed attempts.
   - Profile Activity panel provides `All` / `Participation` / `Emails` filtering; Contact Detail
     adds a dedicated **Emails** tab.
   - Communications Overview replaces `transactional_email_logs` reads with `email_activity`.
   - Profile merges repoint `email_activity.profile_id`; Contact creation/linking backfills matching
     unattributed rows; Organization Exports include `email_activity`.

## Consequences

- Every Organization-scoped email flows through one transport, one dispatch boundary, one ledger,
  and one provider-feedback handler.
- Adding a new email feature in the future automatically populates Roster Profile Activity, Contact
  Detail, Communications Overview, and bounce health without new `UNION` queries or per-table
  activity columns.
- All D1 and Durable Object migrations are forward-only and additive; rollback leaves
  `transactional_email_logs` and existing workflow tables intact.
