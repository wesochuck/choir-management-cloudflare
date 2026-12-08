# Donation Thank-You Emails and Nonprofit Tax Acknowledgments

Status: Accepted. Decision date: 2026-12-07

## Context

ADR 0034 added manual offline donation recording and a `thankYouSentAt` tracking timestamp intended
for mailed paper acknowledgment letters. In practice, Organizations rarely have postal mailing
addresses for online or walk-in donors, while email addresses are routinely collected at checkout or
when recording offline gifts. Organizations still need a warm, customizable stewardship email (and
optional IRS 501(c)(3) tax-deductible acknowledgment) distinct from the immediate automatic Donation
Payment Receipt.

## Decision

1. **Dedicated `Donation Thank-You` system template:** Migration `160` seeds the editable system
   email template `Donation Thank-You` (`5f0ca4a5-7e4c-4e1a-9a1c-000000000021`) in
   `communication_templates`, managed alongside other system templates in Communications → Templates
   with Reset-to-Default support and dedicated gift/tax placeholders (`{donationAmount}`,
   `{donationDate}`, `{paymentMethod}`, `{donationLevel}`, `{tributeDetails}`, `{donationDetails}`,
   `{personalNote}`, `{taxAcknowledgment}`, `{organizationEin}`, `{taxAcknowledgmentStatement}`).
2. **Organization-level nonprofit tax acknowledgment settings:**
   `donationSettings.taxAcknowledgment` (`enabled`, `legalName`, `taxId`, `statement`) is stored in
   `organization_metadata.donation_settings_json` and configured under **Donations → Page
   settings**. When enabled, `{taxAcknowledgment}` renders a formatted tax-deductible acknowledgment
   block in emailed thank-yous.
3. **Staff-reviewed single, bulk, and manual-entry email sending via Workers RPC:**
   - `POST /api/organization/donations/thank-you/preview` previews the rendered template for one
     paid donation with an optional personal note.
   - `POST /api/organization/donations/thank-you/email` queues a thank-you email for one paid
     donation (supporting an optional personal note or customized subject/body).
   - `POST /api/organization/donations/thank-you/bulk-email` queues thank-you emails for up to 200
     pending paid donations with email addresses, skipping missing-email, non-paid, and already-sent
     gifts with explicit reasons.
   - `POST /api/organization/donations/manual` accepts `sendThankYouEmail` to queue a thank-you
     email atomically when recording an offline gift that includes a donor email.
4. **Reuse of `payment_notifications` and delivery-state visibility:** Queued thank-you emails write
   to `payment_notifications` + `scheduled_job_outbox` and wake the Organization Durable Object
   alarm, reusing the existing `payment_notification` delivery queue, retry/dead-letter handling,
   and Cloudflare Email Sending feedback pipeline (delivered/bounced/failed/suppressed). Migration
   `160` adds `thank_you_method` (`'email' | 'manual'`) and `thank_you_notification_id` to
   `donations`; existing rows with `thank_you_sent_at` remain rollback-compatible and surface as
   manual acknowledgments. Staff thank-you email delivery state is omitted from public signed
   donation receipts.

## Consequences

- Organizations can acknowledge online, ticket-checkout add-on, and manual donors by email without
  mailing addresses, while retaining manual `Mark sent` tracking for mailed notes or donors without
  an email address.
- Delivery issues (bounces, failures, suppressions) surface directly in Donation History with
  one-click retry or manual fallback.
- Because `payment_notifications.id` is a primary key, joining delivery state on Donation History
  queries adds no new SQLite indexes or write amplification.
