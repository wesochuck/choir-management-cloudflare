# Data Model Boundaries

## Control-plane D1

D1 contains only global entry and routing state:

- Better Auth identity, accounts, sessions, verification, password, OTP, MFA, and recovery state;
- Organization registry, lifecycle, setup/launch, schema version, and health summary;
- Organization Memberships and Invitations;
- canonical/custom hostname registry and routing versions;
- Platform Administrator grants, bounded elevations, and platform audit events;
- Stripe connected-account and Organization communications routing metadata;
- encrypted credential envelopes where dynamic Organization credentials are unavoidable.

The initial forward migration establishes the Organization/domain registry and platform control
records. `0002_better_auth.sql` adds the schema generated from pinned Better Auth `1.6.23`,
including native-D1 identity, session, hashed verification, Organization member/invitation,
TOTP/recovery, rate-limit, and session-bound Platform Administrator MFA assertion tables. Better
Auth shares the existing `organizations` registry; its `member` and `invitation` tables are
authoritative for portal access. The unused foundation-only `organization_memberships` and
`organization_invitations` tables remain non-authoritative until a rollback-safe contract migration
removes or repurposes them.

`0003_provisioning.sql` adds Organization provisioning/Workflow metadata, a nullable Better Auth
Membership-to-Profile link, and a session column plus active-scope indexes for bounded Platform
Administrator elevation. Existing rows remain valid; application authorization requires a
session-bound elevation for edits, so a null-session row never grants access.

`0004_organization_mfa.sql` adds an Owner-controlled policy flag and expiring assertions keyed by
Better Auth session plus Organization. Email one-time-code sign-in establishes identity but cannot
satisfy an Organization MFA policy; TOTP or a recovery code must create the scoped assertion.

`0005_profile_link.sql` makes each non-null Membership Profile ID unique within its Organization. D1
stores only this identity link; the Profile record remains in the Organization Durable Object and
must be confirmed there before the link is written.

Verified-email invitation acceptance may link one unarchived, canonical Organization Profile by its
primary roster Contact email. Both direct Membership invitations and reusable roster invite links
use the same Organization-local matching policy. Archived, ambiguous, already-linked, or actively
reconciled Profiles require administrator review. Direct invitations still allow membership-only
acceptance when no Profile matches; roster invite links still create a new Profile when there is no
match. Existing Profile and Membership fields take precedence and are never overwritten by this
linking path. See [ADR 0066](../adr/0066-verified-invitation-profile-linking.md) for authorization,
retry, concurrency, and rollback details.

D1 must never contain roster, event, music, communication, payment, ticket, donation, or other
Organization-operational rows.

## Organization SQLite Durable Object

One `OrganizationStore` instance owns one Organization's operational schema. Its ID is derived from
the authoritative Organization ID after hostname resolution and authorization. The schema registry
is ordered and append-only; applied versions are recorded in `organization_schema_migrations`.

The foundation migration creates Organization metadata, append-only audit events, an idempotent job
ledger, and scheduler state. Organization schema version 2 introduces the minimal Profile identity
table needed for control-plane linkage; full roster fields and behavior remain owned by the roster
parity wave. Version 3 adds nullable failed-attempt timing to the job ledger so a later Cloudflare
delivery can safely reclaim retryable work. Version 4 adds private-file metadata and pending/ready
state; bytes remain in Organization-prefixed R2 while authorization metadata and upload audit stay
inside the owning Organization store. Version 5 adds a stable scheduled-job outbox; enqueue
uncertainty can resend the same job ID/idempotency key without creating a second logical effect.
Version 6 adds per-Profile calendar-feed revocation. Version 7 adds the bounded calendar read model:
Organization timezone, venues, performances/rehearsals, parent-performance linkage, event rosters,
RSVPs, call times, details, and approved set lists. These rows remain wholly inside the owning
Organization store and are sufficient for tenant-local calendar projection without placing
operational data in D1. Version 8 adds event attendance, version 9 expands Organization Profiles,
version 10 tracks folder assignment and return, and version 11 stores bounded RSVP decline notes.
Version 12 stores ordered section and voice-part configuration in the Organization metadata row;
Profile writes and configuration updates preserve referential integrity for assigned voice parts.
Version 13 stores reusable seating formations plus ordered, event-scoped seating charts and their
seat assignments. Chart writes accept only active performance events, existing venues, active voiced
Profiles with a Yes RSVP, and seats inside the declared layout. Linked members may read only charts
for events on their own roster; venue deletion also accounts for retained chart references. Version
14 stores the Organization music catalog, including movement relationships, ownership metadata,
genres, section buckets, and mappings to ready private audio files. Movement depth is limited to one
level. Event set lists may reference only music pieces and credited Profiles in the same
Organization; referenced pieces cannot be deleted, and deleting a parent requires either deleting
its movements first or explicitly preserving them as top-level works. Feature milestones expand this
schema with typed repositories. Version 15 adds ordered Organization file/link resources, and
version 16 adds a nullable private-file reference for Profile photos. Version 17 adds Organization
messages, templates, per-recipient Email/SMS delivery state, safe retry metadata, and history. A
send transaction creates its stable communication-delivery outbox job beside the message and
recipient snapshot; provider work remains outside the Durable Object transaction. Version 18 adds
per-Profile channel suppression state and a nullable signed unsubscribe URL on email-delivery
snapshots. Unsubscribe updates the Profile preference and suppression ledger idempotently, while
queue processing rechecks both immediately before provider work so a post-queue unsubscribe cannot
leak a campaign email. Version 19 adds the private structured Public Website draft, publication
version state, and public performance fields. A manager publication snapshots only explicitly public
fields, copies referenced ready images into immutable versioned R2 keys, writes the typed
projection, and advances the KV pointer; public requests never read the Organization Durable Object.
Version 20 adds performance ticket-sale configuration and Organization-local purchase records with
immutable event/timezone snapshots, replay-safe checkout request IDs, capacity indexes, provider
identifiers, lifecycle state, consent, and refund timestamps. Fake-mode fulfillment remains
explicitly marked as a simulation; Stripe Connect direct-charge state will reuse this ledger rather
than move operational order data into D1. Contract or removal migrations occur only after old and
new Worker versions are both safe throughout the rollback window.

Version 112 adds a parent work's `movement_order_json`: an ordered list of its movement IDs. Writes
validate that every ID is a movement of that work in the same Organization. Removing or reparenting
a movement removes its old order reference. Unordered or newly added movements follow the saved
sequence in title order. The order affects library display and whole-work set-list selection;
existing event-specific set lists retain their own sequence. Omitted ordering fields on older
metadata requests preserve the stored order.

## R2 and KV

Every R2 key begins `organizations/{organizationId}/`. Original files are private unless explicitly
published. Metadata and authorization remain in the Organization store. Published projections use
immutable versioned keys and a derived pointer.

New `audio/mpeg` learning tracks use a slugified human-readable upload name followed by the full
file UUID and `.mp3`, for example `track-work-full-mix-{fileId}.mp3` at the private Organization
prefix. The Organization store records the exact key and remains authoritative for reads and
reclamation. Existing UUID-only private-file keys remain valid and are not migrated.

KV contains only derived hostname routes and published-projection pointers. D1 and the Organization
store remain authoritative; KV values never grant permissions.

Public Website Domain registration creates a pending `custom_public` D1 record only after hostname
validation and canonical-Organization authorization. Activation is a separate provider validation
lifecycle and must not be inferred from registration. Disabling a domain advances its routing
version and removes the corresponding KV hint; D1 remains the source of truth. Custom public
hostnames serve public projections only and never expose authentication or administration routes.

## Portability

Organization Export is a resumable logical snapshot, not a database backup. It produces a private
ZIP with a versioned manifest, checksums, baseline CSV contracts, structured JSON, audit history,
original R2 files, and a file index. v1 intentionally provides no whole-archive import, restore,
Organization deletion, recovery window, or purge automation.

## Member directory contact visibility

Organization schema version 122 adds `profiles.show_email_in_directory` and
`profiles.show_phone_in_directory`, both boolean SQLite integers defaulting to 1. Existing and new
Profiles retain the prior directory behavior by default. `show_in_directory` remains the overall
opt-in; inactive, hidden, or opted-out Profiles remain excluded regardless of the contact settings.

Members may independently change contact visibility through their own linked Profile. The member
update fields `showEmailInDirectory` and `showPhoneInDirectory` are optional so older requests
preserve stored choices. Manager Profile edits also preserve these member-owned preferences.
Directory projections redact hidden phone numbers inside the Organization store and omit hidden
email values when joining Organization-scoped identity data. Directory responses use empty strings
for hidden contact details, preserving the existing response shape. Sign-in identity and
Organization communications retain the original contact data.

The migration is additive and requires no indexes or D1 changes. Keep its columns during rollback.
Code predating this feature does not enforce these preferences, so any rollback after members opt
out must retain the directory redaction behavior (or temporarily disable directory access) to honor
those choices.

## Public website hosted documents

Organization schema version 124 adds `public_website_documents` and `public_website_document_slugs`
to the Organization Durable Object SQLite store. The `public_website_documents` table stores
metadata for administrative forms, packets, and policies: `id`, `file_id` (referencing
`private_files.id`), `title`, `slug`, `file_name`, `content_type`, `size_bytes`, `sort_order`,
`created_at`, and `updated_at`. The `public_website_document_slugs` table enforces unique slug
reservation per Organization, supporting stable download URLs (`/api/public/documents/:slug.:ext`).

Uploaded documents are live immediately without advancing the draft publication version. Document
replacements and deletions clean up orphan private files via `privateFileIsReferenced`.

## Public website content pages

Organization schema version 130 adds nullable `pages_json` and nonnegative `draft_revision` to the
website settings singleton. NULL is legacy format; an explicit `[]` is an intentionally empty page
collection. Reading legacy History normalizes it deterministically without publishing or changing
stored snapshots. Modern saves increment the revision and require its expected value; old-client
omissions cannot erase a modern collection. Compatible History text and labels are synchronized on
save. No index is needed for the bounded singleton access path.

Up to 50 pages carry stable IDs, titles and immutable saved single-segment URLs of at most 120
characters, Markdown bodies of at most 100,000 characters, and navigation visibility. Settings are
bounded to 500,000 serialized UTF-8 bytes; the existing 1,000,000-byte projection limit still
applies to the complete website/event/commerce snapshot. Reserved route roots take precedence across
canonical and custom public hosts. Published pages and menu links require nonempty text; hiding a
menu link does not restrict URL access. Whole-site publication and automatic event refresh retain
Organization-bound immutable R2 snapshots, with event refresh reading only published settings. See
ADR 0071 for compatibility and rollback requirements.

Website Markdown can include bounded inline image references under ADR 0072. These reuse
Organization-private file UUIDs and existing versioned publication media; no schema change or new
index is required. Save validates ready JPEG/PNG/WebP metadata within the owning Organization,
collecting at most 50 distinct content images while preserving the 102-image snapshot bound. Draft
references prevent private-file reclamation. Published references resolve only through their
immutable snapshot's media allowlist; automatic refresh continues to use published settings.

## Notification receipts and audition preference

Under ADR 0073, personal notification receipts are persisted in the Organization Durable Object
SQLite database table `notification_receipts` alongside existing alert generation flows for audition
inquiries, ticket sales, and donations. Each receipt carries a stable UUID, recipient profile UUID,
kind (`audition`, `ticket_sale`, `donation`), canonical source key, title, short summary body,
optional destination path, original occurrence timestamp, expiry timestamp (90-day retention), and
nullable read timestamp (`read_at`). Bounded cleanup runs in scheduled batches, while list/count
queries filter out expired records immediately.

Audition recipient configuration migrates from manual settings email addresses and administrator
flags to an explicit roster Profile flag `receive_audition_notifications`. Unresolved or ambiguous
destinations at cutover are preserved in `audition_migration_reviews` for administrator review. The
settings view shows undismissed reviews until the listed address is the primary Contact email for a
Profile eligible for audition notices. An administrator dismissal records `dismissed_at` and an
audit event in the same transaction and leaves the historical review and recipient settings intact.
Organization metadata tracks `inbox_start_at` and `audition_cutover_completed_at` to prevent
historical replay and ensure idempotent migration.

## Incomplete checkout reminders

Organization schema migrations 134–136 add `checkout_reminder_settings`,
`checkout_reminder_recipients`, `checkout_reminders`, and `checkout_reminder_performances`. One
Organization owns every row. Recipient state is keyed by normalized commerce email and stores the
reminder-only opt-out, newest attempt/time/shared payment-creation order, last-send cooldown, and
in-flight claim. Reminder records store only allowed recovery choices, lifecycle/safe skip reason,
generation, nonce/expiry metadata, and provider result. Original payment records stay separate. No
recovery state is stored in D1; migration 0025 only expands the existing provider-route attribution
enum for the new email source kind.

Selective indexes support due scheduled work, old-generation active candidates, abandoned sending
claims, and terminal cleanup. Recipient and attempt uniqueness support point reads and stable
idempotency; the performance join's primary key supports bounded candidate overlap checks. A history
index supports time ordering. No recurring task scans historical payments to discover abandonment.

The scheduler creates stable `checkout_reminder` jobs and owns bounded continuations and cleanup.
Worker-side delivery performs control-plane/provider work and final eligibility checks through RPC.
Uncertain outcomes never authorize a new send. Reminder history/recovery details are removed after
90 days; minimal opt-out, newest-attempt, and cooldown state remains. See the
[operations runbook](../runbooks/incomplete-checkout-reminders.md) for rollback and failure
handling.

## Roster profile activity

Control-plane D1 migration `0026_member_last_active_at.sql` adds a nullable `lastActiveAt` integer
timestamp (Unix epoch milliseconds) to Better Auth's `member` table. `authorizeOrganizationMember()`
updates it per `(organizationId, userId)` at most once every 15 minutes after successful,
MFA-satisfied Organization authorization, keeping portal activity strictly Organization-scoped and
unaffected by administrator impersonation or Platform Administrator elevation.

Organization schema version 148 adds `idx_poll_responses_profile` on
`poll_responses(profile_id, responded_at DESC, poll_id)` so the `readProfileActivity` Durable Object
RPC aggregates attendance, RSVP history, status history, poll responses, dues payments, and email
health using bounded, index-backed reads. Both migrations are additive and rollback-safe.
