import { env } from "cloudflare:workers";
import { reset, runInDurableObject } from "cloudflare:test";
import { afterEach, describe, expect, it } from "vitest";

import { getSystemCommunicationTemplateDefault } from "@choir/domain";
import { ticketMessageTemplates } from "../src/organization/ticketMessageTemplates";
import { paymentMessageTemplates } from "../src/organization/paymentMessageTemplates";
import type { OrganizationStore } from "../src/organization/OrganizationStore";
import { applyOrganizationMigration } from "../src/organization/migrations";
import { organizationSchemaMigrations } from "../src/organization/schema";
import { refreshUnmodifiedSystemCommunicationTemplates } from "../src/organization/schema/templates";

function requireBinding<T>(binding: T | undefined, name: string): T {
  if (binding === undefined) throw new Error(`The ${name} integration-test binding is missing.`);
  return binding;
}

const stores = requireBinding(env.ORGANIZATION_STORE, "ORGANIZATION_STORE");
const populatedUpgradeBaseline = 148;
const populatedUpgrades = [
  {
    version: 149,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      sql.exec(`INSERT INTO profiles (id, display_name, global_status, created_at, updated_at) VALUES
        ('profile-active', 'Active singer', 'Active', '2026-01-01', '2026-01-01'),
        ('profile-on-break', 'Singer on break', 'Idle', '2026-01-01', '2026-01-01')`);
      const readRoster = () =>
        sql.exec("SELECT id, display_name, global_status FROM profiles ORDER BY id").toArray();
      const roster = readRoster();
      expect(roster).toHaveLength(2);

      upgrade();

      expect(
        sql.exec("SELECT receive_all_communications FROM profiles ORDER BY id").toArray(),
      ).toEqual([{ receive_all_communications: 0 }, { receive_all_communications: 0 }]);
      sql.exec("UPDATE profiles SET receive_all_communications = 1 WHERE id = 'profile-active'");
      expect(
        sql.exec("SELECT id FROM profiles WHERE receive_all_communications = 1").toArray(),
      ).toEqual([{ id: "profile-active" }]);
      expect(readRoster()).toEqual(roster);
    },
  },
  {
    version: 150,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      sql.exec(`INSERT INTO private_files
        (id, storage_key, file_name, content_type, size_bytes, status, uploaded_by, request_id, created_at)
        VALUES ('old-file', 'private/old-file', 'old.pdf', 'application/pdf', 5, 'ready', 'admin', 'request', '2026-01-01')`);
      upgrade();
      expect(
        sql.exec("SELECT website_upload FROM private_files WHERE id = 'old-file'").one()
          .website_upload,
      ).toBe(0);
      expect(
        sql.exec("SELECT file_name FROM private_files WHERE id = 'old-file'").one().file_name,
      ).toBe("old.pdf");
      sql.exec("UPDATE private_files SET website_upload = 1 WHERE id = 'old-file'");
      expect(
        sql.exec("SELECT website_upload FROM private_files WHERE id = 'old-file'").one()
          .website_upload,
      ).toBe(1);
    },
  },
  {
    version: 151,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      const insertProfile = (id: string) =>
        sql.exec(
          "INSERT INTO profiles (id, display_name, created_at, updated_at) VALUES (?, 'Singer', '2026-01-01', '2026-01-01')",
          id,
        );
      insertProfile("existing-profile");
      upgrade();
      expect(sql.exec("SELECT accessible_seating_requested FROM profiles").one()).toEqual({
        accessible_seating_requested: 0,
      });
      insertProfile("prior-client-profile");
      sql.exec(
        "UPDATE profiles SET accessible_seating_requested = 1 WHERE id = 'existing-profile'",
      );
      expect(
        sql.exec("SELECT id, accessible_seating_requested FROM profiles ORDER BY id").toArray(),
      ).toEqual([
        { id: "existing-profile", accessible_seating_requested: 1 },
        { id: "prior-client-profile", accessible_seating_requested: 0 },
      ]);
    },
  },
  {
    version: 152,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      const insertLegacyLink = (id: string, nonce: string) =>
        sql.exec(
          `INSERT INTO practice_player_links (event_id, nonce, issued_at, expires_at, updated_at)
           VALUES (?, ?, 1000, 2000, '2026-01-01')`,
          id,
          nonce,
        );
      insertLegacyLink("existing-event", "existing-nonce");
      upgrade();
      insertLegacyLink("prior-worker-event", "new-nonce");
      expect(
        sql.exec("SELECT share_slug, share_code_digest FROM practice_player_links").toArray(),
      ).toEqual([
        { share_slug: null, share_code_digest: null },
        { share_slug: null, share_code_digest: null },
      ]);
      sql.exec(
        `UPDATE practice_player_links SET share_slug = 'winter-concert', share_code_digest = 'digest'
         WHERE event_id = 'existing-event'`,
      );
      sql.exec(
        "UPDATE practice_player_links SET nonce = 'rotated' WHERE event_id = 'existing-event'",
      );
      expect(
        sql
          .exec(
            "SELECT nonce, expires_at FROM practice_player_links WHERE event_id = 'existing-event'",
          )
          .one(),
      ).toEqual({ nonce: "rotated", expires_at: 2000 });
      const plan = sql
        .exec<{ detail: string }>(
          "EXPLAIN QUERY PLAN SELECT event_id FROM practice_player_links WHERE share_code_digest = ?",
          "digest",
        )
        .one();
      expect(plan.detail).toContain("idx_practice_player_links_share_code");
    },
  },
  {
    version: 153,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      sql.exec(
        `INSERT INTO ticket_purchases
          (id, checkout_request_id, event_id, event_title, event_starts_at, event_timezone,
           bundle_id, bundle_title, buyer_name, buyer_email, quantity, unit_price_cents,
           fee_cents, amount_paid_cents, currency, provider_session_id, status,
           created_at, updated_at)
         VALUES
          ('purchase-single', 'req-single', 'event-1', 'Winter Concert', '2026-12-12T00:00:00Z',
           'America/New_York', NULL, '', 'Pat', 'pat@example.test', 1, 2000, 0, 2000, 'usd',
           'sess-single', 'paid', '2026-01-01', '2026-01-01'),
          ('purchase-bundle', 'req-bundle', 'event-1', 'Winter Concert', '2026-12-12T00:00:00Z',
           'America/New_York', 'bundle-1', 'Season Pass', 'Sam', 'sam@example.test', 2, 5000, 0,
           10000, 'usd', 'sess-bundle', 'paid', '2026-01-01', '2026-01-01')`,
      );
      sql.exec(
        `INSERT INTO ticket_wallet_passes (purchase_id, share_url, retry_after) VALUES
          ('purchase-single', 'https://pass.walletwallet.dev/p/single', NULL),
          ('purchase-bundle', 'https://pass.walletwallet.dev/p/old-bundle', NULL)`,
      );
      upgrade();
      expect(
        sql
          .exec(
            "SELECT purchase_id, event_id, share_url FROM ticket_event_wallet_passes ORDER BY purchase_id, event_id",
          )
          .toArray(),
      ).toEqual([
        {
          event_id: "event-1",
          purchase_id: "purchase-single",
          share_url: "https://pass.walletwallet.dev/p/single",
        },
      ]);
      // Rollback compatibility: legacy table remains readable and writable by the prior Worker version.
      sql.exec(
        "UPDATE ticket_wallet_passes SET share_url = 'https://pass.walletwallet.dev/p/legacy' WHERE purchase_id = 'purchase-single'",
      );
      sql.exec(
        `INSERT INTO ticket_event_wallet_passes (purchase_id, event_id, share_url) VALUES
          ('purchase-bundle', 'event-1', 'https://pass.walletwallet.dev/p/b1'),
          ('purchase-bundle', 'event-2', 'https://pass.walletwallet.dev/p/b2')`,
      );
      expect(
        sql
          .exec(
            "SELECT event_id, share_url FROM ticket_event_wallet_passes WHERE purchase_id = 'purchase-bundle' ORDER BY event_id",
          )
          .toArray(),
      ).toEqual([
        { event_id: "event-1", share_url: "https://pass.walletwallet.dev/p/b1" },
        { event_id: "event-2", share_url: "https://pass.walletwallet.dev/p/b2" },
      ]);
    },
  },
  {
    version: 154,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      sql.exec(
        `INSERT INTO ticket_purchases
          (id, checkout_request_id, event_id, event_title, event_starts_at, event_timezone,
           bundle_id, bundle_title, buyer_name, buyer_email, quantity,
           unit_price_cents, fee_cents, amount_paid_cents, currency, provider_session_id, status,
           created_at, updated_at)
         VALUES
          ('purchase-lookup', 'req-lookup', 'event-1', 'Winter Concert', '2026-12-12T00:00:00Z',
           'America/New_York', NULL, '', 'Pat', 'Pat@Example.test', 2,
           2000, 0, 4000, 'usd', 'sess-lookup', 'paid', '2026-01-01', '2026-01-01')`,
      );
      upgrade();
      const plan = sql
        .exec<{ readonly detail: string }>(
          `EXPLAIN QUERY PLAN
           SELECT id FROM ticket_purchases
           WHERE status = 'paid' AND normalized_buyer_email = ?
           ORDER BY created_at DESC`,
          "pat@example.test",
        )
        .one();
      expect(plan.detail).toContain("idx_ticket_purchases_buyer_email_paid");
    },
  },
  {
    version: 155,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      sql.exec(
        `INSERT INTO ticket_purchases
          (id, checkout_request_id, event_id, event_title, event_starts_at, event_timezone,
           bundle_id, bundle_title, buyer_name, buyer_email, quantity,
           unit_price_cents, fee_cents, amount_paid_cents, currency, provider_session_id, status,
           created_at, updated_at)
         VALUES
          ('purchase-lookup', 'req-lookup', 'event-1', 'Winter Concert', '2026-12-12T00:00:00Z',
           'America/New_York', NULL, '', 'Pat', 'Pat@Example.test', 2,
           2000, 0, 4000, 'usd', 'sess-lookup', 'paid', '2026-01-01', '2026-01-01')`,
      );
      upgrade();
      expect(
        sql
          .exec("SELECT gift_mode,recipient_email FROM ticket_purchases WHERE id='purchase-lookup'")
          .one(),
      ).toEqual({ gift_mode: null, recipient_email: "" });
      sql.exec(
        "UPDATE ticket_purchases SET gift_mode='email',recipient_email='gift@example.test' WHERE id='purchase-lookup'",
      );
      expect(
        sql.exec("SELECT buyer_email FROM ticket_purchases WHERE id='purchase-lookup'").one()
          .buyer_email,
      ).toBe("Pat@Example.test");
    },
  },
  {
    version: 156,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      sql.exec(
        `INSERT INTO donation_publications (id, name, current, timezone, revision, recognition_date, artwork_date)
         VALUES ('pub-winter', 'Winter Program', 1, 'America/New_York', 1, '2026-12-01', NULL)`,
      );
      sql.exec(
        `INSERT INTO donations
          (id, checkout_request_id, status, amount_cents, fee_cents, tribute_type, tribute_name,
           tribute_notify_email, anonymous, marketing_consent, buyer_name, buyer_email,
           provider_session_id, provider_payment_id, created_at, updated_at)
         VALUES
          ('legacy-gift', 'req-legacy', 'paid', 2500, 0, 'none', '', '', 0, 0,
           'Legacy Donor', 'legacy@example.test', 'sess-legacy', 'pay-legacy',
           '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
      );
      upgrade();
      // Historical gifts have NULL recognition_opt_in so they are never auto-queued.
      expect(
        sql
          .exec(
            "SELECT recognition_opt_in, recognition_display_name FROM donations WHERE id = 'legacy-gift'",
          )
          .one(),
      ).toEqual({ recognition_opt_in: null, recognition_display_name: null });
      expect(
        sql.exec("SELECT closed_at FROM donation_publications WHERE id = 'pub-winter'").one(),
      ).toEqual({ closed_at: null });
      // New recognition tables and indexes work as expected.
      const plan = sql
        .exec<{ readonly detail: string }>(
          `EXPLAIN QUERY PLAN
           SELECT id FROM donation_recognition_listings
           WHERE status = 'awaiting_next_program' AND publication_id IS NULL
           ORDER BY display_name COLLATE NOCASE`,
        )
        .one();
      expect(plan.detail).toContain("idx_recognition_listings_status_pub");
    },
  },
  {
    version: 157,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      // Seed rows matching the pre-v157 built-in templates (including updated_at != created_at from v70).
      sql.exec(
        `UPDATE communication_templates
         SET title = 'Rehearsal Reminder',
             subject = 'Rehearsal reminder: {eventTitle}',
             content_markdown = ?,
             updated_at = '2099-01-01T00:00:00.000Z'
         WHERE id = '5f0ca4a5-7e4c-4e1a-9a1c-000000000005'`,
        "Hi {recipientName},\n\n## Rehearsal reminder\n\n- **Rehearsal:** {eventTitle}\n- **Date and time:** {eventDate}\n- **Location:** {eventLocation}\n\nPlease confirm whether you can attend.\n\n{{RSVP_LINKS}}\n\nThank you,\nChoir Management",
      );
      sql.exec(
        `UPDATE communication_templates
         SET title = 'Event RSVP Follow-up',
             subject = 'RSVP needed: {eventTitle}',
             content_markdown = ?,
             updated_at = '2099-01-01T00:00:00.000Z'
         WHERE id = '5f0ca4a5-7e4c-4e1a-9a1c-000000000015'`,
        "Hi {recipientName},\n\n## Your RSVP is still needed\n\n- **Event:** {eventTitle}\n- **Date and time:** {eventDate}\n- **Location:** {eventLocation}\n\nPlease let us know whether you can attend.\n\n{{RSVP_LINKS}}\n\nThank you,\nChoir Management",
      );
      sql.exec(
        `UPDATE communication_templates
         SET title = 'Performance Reminder',
             subject = 'Custom performance reminder',
             content_markdown = 'Custom org performance copy',
             updated_at = '2099-01-01T00:00:00.000Z'
         WHERE id = '5f0ca4a5-7e4c-4e1a-9a1c-000000000006'`,
      );

      upgrade();

      const readTemplate = (id: string) =>
        sql
          .exec<{ readonly contentMarkdown: string; readonly subject: string }>(
            `SELECT content_markdown AS contentMarkdown, subject
             FROM communication_templates WHERE id = ?`,
            id,
          )
          .one();

      expect(readTemplate("5f0ca4a5-7e4c-4e1a-9a1c-000000000005").contentMarkdown).toContain(
        "### Event details\n\n{eventInternalDetails}",
      );
      expect(readTemplate("5f0ca4a5-7e4c-4e1a-9a1c-000000000015").contentMarkdown).toContain(
        "### Event details\n\n{eventInternalDetails}",
      );
      expect(readTemplate("5f0ca4a5-7e4c-4e1a-9a1c-000000000004").contentMarkdown).toContain(
        "### Event details\n\n{eventInternalDetails}",
      );
      expect(readTemplate("5f0ca4a5-7e4c-4e1a-9a1c-000000000019").contentMarkdown).toContain(
        "### Event details\n\n{eventInternalDetails}",
      );
      expect(readTemplate("5f0ca4a5-7e4c-4e1a-9a1c-000000000006")).toEqual({
        contentMarkdown: "Custom org performance copy",
        subject: "Custom performance reminder",
      });
    },
  },
  {
    version: 158,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      const now = "2026-12-01T12:00:00.000Z";
      sql.exec(
        `INSERT INTO events
          (id, title, type, starts_at, location, advance_price_cents, day_of_price_cents,
           is_ticketing_enabled, publish_on_website, is_archived, is_canceled, created_at, updated_at)
         VALUES ('event-v157', 'Winter Concert', 'Performance', '2026-12-20T03:00:00.000Z',
           'Main Hall', 2000, 2500, 1, 1, 0, 0, ?, ?)`,
        now,
        now,
      );
      sql.exec(
        `INSERT INTO ticket_purchases
          (id, checkout_request_id, event_id, event_title, event_starts_at, event_timezone,
           buyer_name, buyer_email, quantity, unit_price_cents, fee_cents, amount_paid_cents,
           currency, provider_session_id, provider_payment_id, status, marketing_opt_in,
           created_at, updated_at)
         VALUES ('purchase-v157', 'req-v157', 'event-v157', 'Winter Concert',
           '2026-12-20T03:00:00.000Z', 'America/Los_Angeles', 'Legacy Buyer',
           'legacy@example.test', 1, 2000, 91, 2091, 'usd', 'cs_v157', 'pi_v157',
           'paid', 0, ?, ?)`,
        now,
        now,
      );
      sql.exec(
        `INSERT INTO donations
          (id, checkout_request_id, status, amount_cents, fee_cents, tribute_type,
           tribute_name, tribute_notify_email, anonymous, marketing_consent,
           buyer_name, buyer_email, provider_session_id, provider_payment_id,
           created_at, updated_at)
         VALUES ('donation-v157', 'don-req-v157', 'paid', 5000, 0, 'none', '', '', 0, 0,
           'Legacy Donor', 'donor@example.test', 'cs_don_v157', 'pi_don_v157', ?, ?)`,
        now,
        now,
      );

      upgrade();

      const legacyPurchase = sql
        .exec<{
          readonly donationAmountCents: number;
          readonly donationFeeCents: number;
          readonly donationId: string | null;
        }>(
          `SELECT donation_id AS donationId, donation_amount_cents AS donationAmountCents,
                  donation_fee_cents AS donationFeeCents
           FROM ticket_purchases WHERE id = 'purchase-v157'`,
        )
        .one();
      const legacyDonation = sql
        .exec<{ readonly ticketPurchaseId: string | null }>(
          "SELECT ticket_purchase_id AS ticketPurchaseId FROM donations WHERE id = 'donation-v157'",
        )
        .one();
      const indexExists = sql
        .exec<{ readonly count: number }>(
          "SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'index' AND name = 'idx_donations_ticket_purchase'",
        )
        .one().count;

      expect(legacyPurchase).toEqual({
        donationAmountCents: 0,
        donationFeeCents: 0,
        donationId: null,
      });
      expect(legacyDonation).toEqual({ ticketPurchaseId: null });
      expect(indexExists).toBe(1);
    },
  },
  {
    version: 159,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      const now = "2026-12-01T12:00:00.000Z";
      sql.exec(
        `INSERT INTO events
          (id, title, type, starts_at, location, advance_price_cents, day_of_price_cents,
           is_ticketing_enabled, publish_on_website, is_archived, is_canceled, created_at, updated_at)
         VALUES ('event-v158', 'Holiday Concert', 'Performance', '2026-12-20T03:00:00.000Z',
           'Main Hall', 2000, 2500, 0, 1, 0, 0, ?, ?)`,
        now,
        now,
      );

      upgrade();

      const legacyEvent = sql
        .exec<{
          readonly exemptFromDonationsProcessing: number;
          readonly exemptFromRsvpProcessing: number;
        }>(
          `SELECT exempt_from_donations_processing AS exemptFromDonationsProcessing,
                  exempt_from_rsvp_processing AS exemptFromRsvpProcessing
           FROM events WHERE id = 'event-v158'`,
        )
        .one();
      expect(legacyEvent).toEqual({
        exemptFromDonationsProcessing: 0,
        exemptFromRsvpProcessing: 0,
      });

      sql.exec(
        `UPDATE events
         SET exempt_from_donations_processing = 1, exempt_from_rsvp_processing = 1
         WHERE id = 'event-v158'`,
      );
      const updatedEvent = sql
        .exec<{
          readonly exemptFromDonationsProcessing: number;
          readonly exemptFromRsvpProcessing: number;
        }>(
          `SELECT exempt_from_donations_processing AS exemptFromDonationsProcessing,
                  exempt_from_rsvp_processing AS exemptFromRsvpProcessing
           FROM events WHERE id = 'event-v158'`,
        )
        .one();
      expect(updatedEvent).toEqual({
        exemptFromDonationsProcessing: 1,
        exemptFromRsvpProcessing: 1,
      });
    },
  },
  {
    version: 160,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      const now = "2026-12-01T12:00:00.000Z";
      sql.exec(
        `INSERT INTO donations
          (id, checkout_request_id, status, amount_cents, fee_cents,
           payment_method, payment_reference, thank_you_sent_at,
           tribute_type, tribute_name, tribute_notify_email,
           anonymous, marketing_consent, buyer_name, buyer_email,
           provider_session_id, provider_payment_id, created_at, updated_at)
         VALUES
          ('11111111-1111-4111-8111-111111111101', '11111111-1111-4111-8111-111111111201',
           'paid', 5000, 0, 'check', 'Check #1', ?, 'none', '', '', 0, 0,
           'Legacy Thanked', 'legacy@example.test', 'manual_1', '', ?, ?),
          ('11111111-1111-4111-8111-111111111102', '11111111-1111-4111-8111-111111111202',
           'paid', 7500, 0, 'stripe', '', NULL, 'none', '', '', 0, 0,
           'Pending Donor', 'pending@example.test', 'cs_2', 'pi_2', ?, ?)`,
        now,
        now,
        now,
        now,
        now,
      );

      upgrade();

      const template = sql
        .exec<{ readonly id: string; readonly title: string; readonly isSystem: number }>(
          `SELECT id, title, is_system AS isSystem
           FROM communication_templates
           WHERE id = '5f0ca4a5-7e4c-4e1a-9a1c-000000000021'`,
        )
        .one();
      expect(template).toEqual({
        id: "5f0ca4a5-7e4c-4e1a-9a1c-000000000021",
        isSystem: 1,
        title: "Donation Thank-You",
      });

      const legacyRow = sql
        .exec<{
          readonly thankYouMethod: string | null;
          readonly thankYouNotificationId: string | null;
          readonly thankYouSentAt: string | null;
        }>(
          `SELECT thank_you_method AS thankYouMethod,
                  thank_you_notification_id AS thankYouNotificationId,
                  thank_you_sent_at AS thankYouSentAt
           FROM donations WHERE id = '11111111-1111-4111-8111-111111111101'`,
        )
        .one();
      expect(legacyRow).toEqual({
        thankYouMethod: null,
        thankYouNotificationId: null,
        thankYouSentAt: now,
      });

      const notificationId = "22222222-2222-4222-8222-222222222201";
      sql.exec(
        `INSERT INTO payment_notifications
          (id, payment_type, resource_id, dedupe_key, destination, recipient_name,
           subject, content_markdown, status, scheduled_for, created_at, updated_at)
         VALUES (?, 'donation', '11111111-1111-4111-8111-111111111102',
           'donation-thank-you:v160-test', 'pending@example.test', 'Pending Donor',
           'Thank you', 'Body', 'queued', ?, ?, ?)`,
        notificationId,
        now,
        now,
        now,
      );
      sql.exec(
        `UPDATE donations
         SET thank_you_sent_at = ?, thank_you_method = 'email', thank_you_notification_id = ?
         WHERE id = '11111111-1111-4111-8111-111111111102'`,
        now,
        notificationId,
      );
      const emailedRow = sql
        .exec<{
          readonly thankYouMethod: string | null;
          readonly thankYouNotificationId: string | null;
        }>(
          `SELECT thank_you_method AS thankYouMethod,
                  thank_you_notification_id AS thankYouNotificationId
           FROM donations WHERE id = '11111111-1111-4111-8111-111111111102'`,
        )
        .one();
      expect(emailedRow).toEqual({
        thankYouMethod: "email",
        thankYouNotificationId: notificationId,
      });
    },
  },
  {
    version: 161,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      const now = "2026-12-06T22:27:00.000Z";
      sql.exec(
        `INSERT INTO communication_messages
          (id, channel, status, subject, content_markdown, audience_json, reach_json, created_by, created_at, updated_at, sent_at)
         VALUES
           ('11111111-1111-4111-8111-111111111610', 'Email', 'Sent', 'Performance details for: {eventTitle}', 'Body', '{}', '{}', 'user-admin', ?, ?, ?)`,
        now,
        now,
        now,
      );
      sql.exec(
        `INSERT INTO communication_deliveries
          (id, message_id, profile_id, recipient_name, channel, destination, status, attempts, created_at, updated_at)
         VALUES
           ('11111111-1111-4111-8111-111111111611', '11111111-1111-4111-8111-111111111610', '11111111-1111-4111-8111-111111111612', 'Debbie Henderly', 'email', 'debbie@example.test', 'sent', 1, ?, ?)`,
        now,
        now,
      );

      upgrade();

      const legacy = sql
        .exec<{ readonly renderedSubject: string | null }>(
          "SELECT rendered_subject AS renderedSubject FROM communication_deliveries WHERE id = '11111111-1111-4111-8111-111111111611'",
        )
        .one();
      expect(legacy.renderedSubject).toBeNull();

      sql.exec(
        "UPDATE communication_deliveries SET rendered_subject = 'Performance details for: Advent Window Lighting' WHERE id = '11111111-1111-4111-8111-111111111611'",
      );
      const updated = sql
        .exec<{ readonly renderedSubject: string | null }>(
          "SELECT rendered_subject AS renderedSubject FROM communication_deliveries WHERE id = '11111111-1111-4111-8111-111111111611'",
        )
        .one();
      expect(updated.renderedSubject).toBe("Performance details for: Advent Window Lighting");
    },
  },
  {
    version: 162,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      const now = "2026-12-09T12:00:00.000Z";
      sql.exec(
        `INSERT INTO payment_notifications
          (id, payment_type, resource_id, dedupe_key, destination, recipient_name, subject,
           content_markdown, status, scheduled_for, created_at, updated_at, sent_at, provider_status)
         VALUES
          ('11111111-1111-4111-8111-111111111620', 'donation', '11111111-1111-4111-8111-111111111621', 'donation-thank-you:don-1',
           'donor@example.test', 'Donor', 'Thank you', 'Body', 'sent', ?, ?, ?, ?, 'delivered'),
          ('11111111-1111-4111-8111-111111111622', 'dues', '11111111-1111-4111-8111-111111111623', 'dues-confirmation:dues-1',
           'member@example.test', 'Member', 'Dues receipt', 'Body', 'sent', ?, ?, ?, ?, 'bounced')`,
        now,
        now,
        now,
        now,
        now,
        now,
        now,
        now,
      );

      upgrade();

      const existingCount = sql
        .exec<{ readonly count: number }>(
          `SELECT COUNT(*) AS count FROM payment_notifications
           WHERE id IN ('11111111-1111-4111-8111-111111111620', '11111111-1111-4111-8111-111111111622')`,
        )
        .one().count;
      expect(existingCount).toBe(2);

      sql.exec(
        `INSERT INTO transactional_email_logs
          (id, kind, subject, status, recipient_count, href, automatic, sent_at, created_at, updated_at)
         VALUES ('11111111-1111-4111-8111-111111111624', 'ticket_lookup', 'Your tickets for Alpha', 'sent', 1, '/admin/tickets', 1, ?, ?, ?)`,
        now,
        now,
        now,
      );
      const logged = sql
        .exec<{ readonly subject: string }>(
          "SELECT subject FROM transactional_email_logs WHERE id = '11111111-1111-4111-8111-111111111624'",
        )
        .one();
      expect(logged.subject).toBe("Your tickets for Alpha");

      const indexes = sql
        .exec<{ readonly name: string }>(
          `SELECT name FROM sqlite_master
           WHERE type = 'index'
             AND name IN (
               'payment_overview_sent',
               'payment_overview_issues',
               'transactional_email_overview_sent',
               'transactional_email_overview_failed'
             )
           ORDER BY name`,
        )
        .toArray()
        .map(({ name }) => name);
      expect(indexes).toEqual([
        "payment_overview_issues",
        "payment_overview_sent",
        "transactional_email_overview_failed",
        "transactional_email_overview_sent",
      ]);
    },
  },
  {
    version: 163,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      sql.exec(`INSERT INTO audition_migration_reviews (id, email, reason, created_at)
        VALUES ('existing-review', 'old@example.test', 'unmatched', '2026-01-01')`);
      const readLegacyReview = () =>
        sql
          .exec(
            "SELECT id, email, reason FROM audition_migration_reviews WHERE id = 'existing-review'",
          )
          .one();
      const before = readLegacyReview();
      upgrade();
      expect(
        sql.exec("SELECT dismissed_at FROM audition_migration_reviews").one().dismissed_at,
      ).toBeNull();
      sql.exec("UPDATE audition_migration_reviews SET dismissed_at = '2026-01-02'");
      expect(readLegacyReview()).toEqual(before);
    },
  },
  {
    version: 164,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      sql.exec(`INSERT INTO seasons (id,name,starts_at,ends_at,dues_amount_cents,created_at,updated_at)
        VALUES ('season','Fall','2026-09-01','2026-12-31',5000,'2026-09-01','2026-09-01')`);
      sql.exec(`INSERT INTO dues (id,season_id,profile_id,amount_cents,status,paid_at,created_at,updated_at)
        VALUES ('payment','season','member',5000,'paid','2026-10-01','2026-09-01','2026-10-01')`);
      const legacy = () => sql.exec("SELECT * FROM dues WHERE season_id = 'season'").one();
      const before = legacy();
      upgrade();
      expect(
        sql
          .exec(
            `SELECT id FROM dues INDEXED BY dues_report_paid
        WHERE status IN ('paid','refunded') AND paid_at >= '2026-10-01' ORDER BY paid_at DESC,id DESC`,
          )
          .one().id,
      ).toBe("payment");
      expect(legacy()).toEqual(before);
    },
  },
  {
    version: 165,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      sql.exec(`INSERT INTO events (id,title,type,starts_at,location,is_ticketing_enabled,created_at,updated_at)
        VALUES ('concert','Concert','Performance','2026-12-20T03:00:00.000Z','Hall',1,'2026-01-01','2026-01-01')`);
      const legacy = () =>
        sql.exec("SELECT title,is_ticketing_enabled FROM events WHERE id='concert'").one();
      const before = legacy();
      upgrade();
      const opening = () =>
        sql.exec("SELECT ticket_sales_open_at FROM events WHERE id='concert'").one()
          .ticket_sales_open_at;
      expect(opening()).toBeNull();
      sql.exec(
        "UPDATE events SET ticket_sales_open_at = '2026-12-01T15:00:00.000Z' WHERE id='concert'",
      );
      expect(legacy()).toEqual(before);
      sql.exec("UPDATE events SET title='New title' WHERE id='concert'");
      expect(opening()).toBe("2026-12-01T15:00:00.000Z");
    },
  },
  {
    version: 166,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      sql.exec(
        `INSERT INTO ticket_purchases
          (id, checkout_request_id, event_id, event_title, event_starts_at, event_timezone,
           bundle_id, bundle_title, buyer_name, buyer_email, quantity,
           unit_price_cents, fee_cents, amount_paid_cents, currency, provider_session_id, status,
           created_at, updated_at)
         VALUES
          ('aaaaaaaa-aaaa-4aaa-8aaa-123456abcdef', 'req-lookup', 'event-1', 'Winter Concert', '2026-12-12T00:00:00Z',
           'America/New_York', NULL, '', 'Pat', 'Pat@Example.test', 2,
           2000, 0, 4000, 'usd', 'sess-lookup', 'paid', '2026-01-01', '2026-01-01')`,
      );

      const legacy = () =>
        sql
          .exec("SELECT id,status FROM ticket_purchases WHERE checkout_request_id='req-lookup'")
          .one();
      const before = legacy();
      upgrade();
      expect(legacy()).toEqual(before);
      const lookup = "SELECT id FROM ticket_purchases WHERE lower(substr(id,-12)) = ? LIMIT 2";
      expect(sql.exec(lookup, "123456abcdef").one().id).toBe(before.id);
      expect(sql.exec("EXPLAIN QUERY PLAN " + lookup, "123456abcdef").one().detail).toContain(
        "idx_ticket_display_number",
      );
      expect(
        sql
          .exec(
            "EXPLAIN QUERY PLAN SELECT id FROM ticket_scan_events WHERE purchase_id=? AND credential_nonce=? LIMIT 1",
            before.id,
            "nonce",
          )
          .one().detail,
      ).toContain("idx_ticket_scan_replay");
      sql.exec("UPDATE ticket_purchases SET status='refunded' WHERE id=?", before.id);
      expect(legacy().status).toBe("refunded");
    },
  },
  {
    version: 167,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      sql.exec(
        `INSERT INTO events (id, title, type, starts_at, location, is_ticketing_enabled, created_at, updated_at)
         VALUES ('concert-door', 'Winter Concert', 'Performance', '2026-12-20T19:30:00.000Z', 'Hall', 1, '2026-01-01', '2026-01-01')`,
      );
      const readEvent = () =>
        sql
          .exec("SELECT id, title, is_ticketing_enabled FROM events WHERE id = 'concert-door'")
          .one();
      const before = readEvent();
      upgrade();
      expect(readEvent()).toEqual(before);

      sql.exec(
        `INSERT INTO ticket_door_access_links
          (event_id, nonce, share_slug, share_code_digest, issued_at, expires_at, revoked_at, created_by, updated_at)
         VALUES ('concert-door', '11111111-1111-4111-8111-111111111111', 'winter-concert', 'digest-active', 1000, 2000, NULL, 'user-admin', '2026-01-01')`,
      );
      const lookup =
        "SELECT event_id FROM ticket_door_access_links WHERE share_code_digest = ? AND revoked_at IS NULL";
      expect(sql.exec(lookup, "digest-active").one().event_id).toBe("concert-door");
      expect(sql.exec("EXPLAIN QUERY PLAN " + lookup, "digest-active").one().detail).toContain(
        "idx_ticket_door_access_links_share_code",
      );
      sql.exec(
        "UPDATE ticket_door_access_links SET revoked_at = '2026-01-02', share_code_digest = NULL WHERE event_id = 'concert-door'",
      );
      expect(sql.exec(lookup, "digest-active").toArray()).toEqual([]);
    },
  },
  {
    version: 168,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      sql.exec(
        `INSERT INTO events (id, title, type, starts_at, location, created_at, updated_at)
         VALUES ('concert-inbound', 'Winter Concert', 'Performance', '2026-12-20T19:30:00.000Z', 'Hall', '2026-01-01', '2026-01-01')`,
      );
      sql.exec(
        `INSERT INTO communication_messages
          (id, channel, status, subject, content_markdown, audience_json, reach_json, created_by, created_at, updated_at)
         VALUES ('msg-before-168', 'Email', 'Sent', 'Prior Notice', 'Hello', '{}', '{}', 'user-1', '2026-01-01', '2026-01-01')`,
      );
      const readPrior = () =>
        sql
          .exec(
            "SELECT id, subject, status FROM communication_messages WHERE id = 'msg-before-168'",
          )
          .one();
      const before = readPrior();
      upgrade();
      expect(readPrior()).toEqual(before);
      expect(
        sql
          .exec(
            "SELECT inbound_relay_json AS inboundRelayJson FROM communication_messages WHERE id = 'msg-before-168'",
          )
          .one().inboundRelayJson,
      ).toBeNull();

      sql.exec(
        `INSERT INTO inbound_email_aliases
          (id, label, routing_tag, kind, event_id, rsvp_filter, global_statuses_json, voice_parts_json, enabled, created_by, created_at, updated_at)
         VALUES ('alias-168', 'Winter Concert — Attending', 'winter-concert-k7m2x9pq', 'event_rsvp', 'concert-inbound', 'Yes', '["Active"]', '[]', 1, 'user-1', '2026-12-13', '2026-12-13')`,
      );
      sql.exec(
        `INSERT INTO communication_message_attachments
          (id, message_id, filename, content_type, size_bytes, r2_key, created_at)
         VALUES ('att-168', 'msg-before-168', 'score.pdf', 'application/pdf', 1024, 'org/org-1/inbound-attachments/msg-before-168/att-168', '2026-12-01')`,
      );

      const eventLookup = "SELECT id FROM inbound_email_aliases WHERE event_id = ?";
      expect(sql.exec(eventLookup, "concert-inbound").one().id).toBe("alias-168");
      expect(
        sql.exec("EXPLAIN QUERY PLAN " + eventLookup, "concert-inbound").one().detail,
      ).toContain("idx_inbound_email_aliases_event");

      const cleanupLookup =
        "SELECT id FROM communication_message_attachments WHERE cleaned_up_at IS NULL AND created_at <= '2026-12-05' ORDER BY created_at, id LIMIT 25";
      expect(sql.exec(cleanupLookup).one().id).toBe("att-168");
      expect(sql.exec("EXPLAIN QUERY PLAN " + cleanupLookup).one().detail).toContain(
        "idx_comm_attachments_pending_cleanup",
      );
    },
  },
  {
    version: 169,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      const write = "UPDATE public_website_settings SET hero_headline = ? WHERE singleton = 1";
      sql.exec(write, "Legacy chorus");
      upgrade();
      const read =
        "SELECT hero_headline, homepage_json FROM public_website_settings WHERE singleton = 1";
      expect(sql.exec(read).one()).toEqual({ hero_headline: "Legacy chorus", homepage_json: null });
      const home = JSON.stringify({ layout: "photo-below", featuredId: null, teaser: "More soon" });
      sql.exec("UPDATE public_website_settings SET homepage_json = ? WHERE singleton = 1", home);
      sql.exec(write, "Updated by prior version");
      expect(sql.exec(read).one()).toEqual({
        hero_headline: "Updated by prior version",
        homepage_json: home,
      });
    },
  },
  {
    version: 170,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      sql.exec(
        `UPDATE public_website_settings
         SET hero_headline = 'Legacy Chorus', about_us_text = 'Our existing story',
             hero_position_x = 35, hero_position_y = 65
         WHERE singleton = 1`,
      );
      const readLegacy = () =>
        sql
          .exec(
            `SELECT hero_headline AS heroHeadline, about_us_text AS aboutUsText,
                    hero_position_x AS heroPositionX, hero_position_y AS heroPositionY
             FROM public_website_settings WHERE singleton = 1`,
          )
          .one();
      const before = readLegacy();
      upgrade();
      expect(readLegacy()).toEqual(before);
      expect(
        sql
          .exec(
            `SELECT home_sections_json AS homeSectionsJson, theme_json AS themeJson,
                    extra_links_json AS extraLinksJson, hero_position_zoom AS heroPositionZoom
             FROM public_website_settings WHERE singleton = 1`,
          )
          .one(),
      ).toEqual({
        homeSectionsJson: null,
        themeJson: null,
        extraLinksJson: null,
        heroPositionZoom: null,
      });

      sql.exec(
        `UPDATE public_website_settings
         SET home_sections_json = '[]', theme_json = '{"accentColor":"#2563eb"}',
             extra_links_json = '{"socialLinks":[]}', hero_position_zoom = 1.5
         WHERE singleton = 1`,
      );
      expect(
        sql
          .exec(
            `SELECT home_sections_json AS homeSectionsJson, theme_json AS themeJson,
                    extra_links_json AS extraLinksJson, hero_position_zoom AS heroPositionZoom
             FROM public_website_settings WHERE singleton = 1`,
          )
          .one(),
      ).toEqual({
        homeSectionsJson: "[]",
        themeJson: '{"accentColor":"#2563eb"}',
        extraLinksJson: '{"socialLinks":[]}',
        heroPositionZoom: 1.5,
      });
    },
  },
  {
    version: 171,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      sql.exec(
        `INSERT INTO contact_lists (id, name, description, created_at, updated_at)
         VALUES ('list-legacy-171', 'Newsletter', 'Existing list', '2026-06-01T00:00:00.000Z', '2026-06-01T00:00:00.000Z')`,
      );
      const readLegacy = () =>
        sql
          .exec("SELECT id, name, description FROM contact_lists WHERE id = 'list-legacy-171'")
          .one();
      const before = readLegacy();
      upgrade();
      expect(readLegacy()).toEqual(before);
      expect(
        sql
          .exec<{ readonly systemKey: string | null }>(
            "SELECT system_key AS systemKey FROM contact_lists WHERE id = 'list-legacy-171'",
          )
          .one().systemKey,
      ).toBeNull();
      sql.exec(
        `INSERT INTO contact_lists (id, name, description, system_key, created_at, updated_at)
         VALUES ('list-system-171', 'All Ticket Purchasers', NULL, 'all_ticket_purchasers',
                 '2026-06-01T00:00:00.000Z', '2026-06-01T00:00:00.000Z')`,
      );
      expect(() =>
        sql.exec(
          `INSERT INTO contact_lists (id, name, description, system_key, created_at, updated_at)
           VALUES ('list-system-dup', 'Duplicate', NULL, 'all_ticket_purchasers',
                   '2026-06-01T00:00:00.000Z', '2026-06-01T00:00:00.000Z')`,
        ),
      ).toThrow();
    },
  },
  {
    version: 172,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      const eventId = "11111111-1111-4111-8111-111111111111";
      const now = "2026-06-01T12:00:00.000Z";
      sql.exec(
        `INSERT INTO events
          (id, title, type, starts_at, created_at, updated_at,
           is_ticketing_enabled, advance_price_cents, day_of_price_cents)
         VALUES (?, 'Summer Concert', 'Performance', '2026-07-01T19:00:00.000Z', ?, ?, 1, 2000, 2500)`,
        eventId,
        now,
        now,
      );
      sql.exec(
        `INSERT INTO ticket_purchases
          (id, checkout_request_id, event_id, event_title, event_starts_at, event_timezone,
           buyer_name, buyer_email, quantity, unit_price_cents, fee_cents, amount_paid_cents,
           provider_session_id, provider_payment_id, status, marketing_opt_in,
           created_at, updated_at, contact_id)
         VALUES ('22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333',
                 ?, 'Summer Concert', '2026-07-01T19:00:00.000Z', 'UTC',
                 'Legacy Patron', 'patron@example.test', 2, 2000, 0, 4000,
                 'cs_v172_1', 'pi_v172_1', 'paid', 1, ?, ?, NULL)`,
        eventId,
        now,
        now,
      );
      upgrade();
      expect(
        sql
          .exec<{ readonly name: string; readonly systemKey: string | null }>(
            "SELECT name, system_key AS systemKey FROM contact_lists WHERE system_key IS NOT NULL ORDER BY system_key ASC",
          )
          .toArray(),
      ).toEqual([
        { name: "All Ticket Purchasers", systemKey: "all_ticket_purchasers" },
        {
          name: "Summer Concert — Ticket Purchasers",
          systemKey: `event_ticket_purchasers:${eventId}`,
        },
        { name: "Marketing Opt-In", systemKey: "marketing_opt_in" },
      ]);
      expect(
        sql
          .exec<{ readonly count: number }>(
            "SELECT COUNT(*) AS count FROM contact_list_memberships",
          )
          .one().count,
      ).toBe(3);
    },
  },
  {
    version: 173,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      const now = "2026-06-01T12:00:00.000Z";
      sql.exec(
        `INSERT INTO donations
          (id, checkout_request_id, status, amount_cents, buyer_name, buyer_email,
           provider_session_id, created_at, updated_at, marketing_consent, contact_id)
         VALUES ('44444444-4444-4444-8444-444444444444', '55555555-5555-4555-8555-555555555555',
                 'paid', 5000, 'Historical Donor', 'donor-v173@example.test',
                 'cs_v173_1', ?, ?, 0, NULL)`,
        now,
        now,
      );
      upgrade();
      expect(
        sql
          .exec<{ readonly name: string; readonly systemKey: string | null }>(
            "SELECT name, system_key AS systemKey FROM contact_lists WHERE system_key IS NOT NULL ORDER BY system_key ASC",
          )
          .toArray(),
      ).toEqual([{ name: "All Donors", systemKey: "all_donors" }]);
      expect(
        sql
          .exec<{ readonly count: number }>(
            "SELECT COUNT(*) AS count FROM contact_list_memberships",
          )
          .one().count,
      ).toBe(1);
    },
  },
  {
    version: 174,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      const now = "2026-06-01T12:00:00.000Z";
      const listId = "66666666-6666-4666-8666-666666666666";
      sql.exec(
        `INSERT INTO contact_lists (id, name, created_at, updated_at)
         VALUES (?, 'Newsletter', ?, ?)`,
        listId,
        now,
        now,
      );
      sql.exec(
        `INSERT INTO inbound_email_aliases
          (id, label, routing_tag, kind, event_id, rsvp_filter,
           global_statuses_json, voice_parts_json, enabled, created_by,
           created_at, updated_at, last_used_at)
         VALUES ('77777777-7777-4777-8777-777777777777', 'All Active', 'all-active-12345678',
                 'roster_group', NULL, 'All', '["Active"]', '[]', 1, 'user-1', ?, ?, NULL)`,
        now,
        now,
      );
      upgrade();
      expect(
        sql
          .exec<{
            readonly contactListId: string | null;
            readonly kind: string;
            readonly routingTag: string;
          }>(
            "SELECT kind, routing_tag AS routingTag, contact_list_id AS contactListId FROM inbound_email_aliases",
          )
          .toArray(),
      ).toEqual([{ contactListId: null, kind: "roster_group", routingTag: "all-active-12345678" }]);
      sql.exec(
        `INSERT INTO inbound_email_aliases
          (id, label, routing_tag, kind, event_id, contact_list_id, rsvp_filter,
           global_statuses_json, voice_parts_json, enabled, created_by,
           created_at, updated_at, last_used_at)
         VALUES ('88888888-8888-4888-8888-888888888888', 'Newsletter', 'org-newsletter-87654321',
                 'contact_list', NULL, ?, 'All', '["Active"]', '[]', 1, 'user-1', ?, ?, NULL)`,
        listId,
        now,
        now,
      );
      expect(
        sql
          .exec<{ readonly contactListId: string | null; readonly kind: string }>(
            "SELECT kind, contact_list_id AS contactListId FROM inbound_email_aliases WHERE id = '88888888-8888-4888-8888-888888888888'",
          )
          .toArray(),
      ).toEqual([{ contactListId: listId, kind: "contact_list" }]);
    },
  },
  {
    version: 175,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      const now = "2026-06-01T12:00:00.000Z";
      const listId = "99999999-9999-4999-8999-999999999999";
      sql.exec(
        `INSERT INTO contact_lists (id, name, created_at, updated_at)
         VALUES (?, 'Spring Updates', ?, ?)`,
        listId,
        now,
        now,
      );
      upgrade();
      sql.exec(
        `INSERT INTO contact_signup_settings (id, enabled, updated_by, updated_at)
         VALUES ('default', 1, 'user-1', ?)`,
        now,
      );
      sql.exec(
        `INSERT INTO contact_list_signup_links (list_id, token, enabled, created_by, created_at, updated_at)
         VALUES (?, 'spring-updates-token-123456', 1, 'user-1', ?, ?)`,
        listId,
        now,
        now,
      );
      expect(
        sql
          .exec<{ readonly enabled: number; readonly id: string }>(
            "SELECT id, enabled FROM contact_signup_settings",
          )
          .toArray(),
      ).toEqual([{ enabled: 1, id: "default" }]);
      expect(
        sql
          .exec<{ readonly enabled: number; readonly listId: string; readonly token: string }>(
            "SELECT list_id AS listId, token, enabled FROM contact_list_signup_links",
          )
          .toArray(),
      ).toEqual([{ enabled: 1, listId, token: "spring-updates-token-123456" }]);
    },
  },
  {
    version: 176,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      const now = "2026-06-01T12:00:00.000Z";
      const auditionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
      sql.exec(
        `INSERT INTO auditions (id, name, email, status, created_at, updated_at)
         VALUES (?, 'Alex Singer', 'alex@example.com', 'pending', ?, ?)`,
        auditionId,
        now,
        now,
      );
      upgrade();
      sql.exec(
        `UPDATE auditions SET status = 'contacted', last_contacted_at = ? WHERE id = ?`,
        now,
        auditionId,
      );
      sql.exec(
        `INSERT INTO audition_notifications
          (id, audition_id, dedupe_key, kind, destination, recipient_name, subject,
           content_markdown, status, scheduled_for, created_at, updated_at)
         VALUES ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', ?, 'direct:1', 'direct_message',
           'alex@example.com', 'Alex Singer', 'Hello', 'Welcome!', 'sent', ?, ?, ?)`,
        auditionId,
        now,
        now,
        now,
      );
      expect(
        sql
          .exec<{ readonly lastContactedAt: string | null; readonly status: string }>(
            "SELECT status, last_contacted_at AS lastContactedAt FROM auditions WHERE id = ?",
            auditionId,
          )
          .toArray(),
      ).toEqual([{ lastContactedAt: now, status: "contacted" }]);
      expect(
        sql
          .exec<{ readonly title: string }>(
            "SELECT title FROM communication_templates WHERE id = '5f0ca4a5-7e4c-4e1a-9a1c-000000000013'",
          )
          .toArray(),
      ).toEqual([{ title: "Donation Payment Receipt" }]);
      expect(
        sql
          .exec<{ readonly title: string }>(
            "SELECT title FROM communication_templates WHERE id = '5f0ca4a5-7e4c-4e1a-9a1c-000000000022'",
          )
          .toArray(),
      ).toEqual([{ title: "Open Inquiry Thanks" }]);
    },
  },
  {
    version: 177,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      upgrade();
      expect(
        sql
          .exec<{ readonly name: string }>(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'email_activity'",
          )
          .toArray(),
      ).toEqual([{ name: "email_activity" }]);
    },
  },
  {
    version: 178,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      const now = "2026-06-02T12:00:00.000Z";
      const profileId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
      const messageId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
      const deliveryId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
      sql.exec(
        `INSERT INTO profiles (id, display_name, created_at, updated_at)
         VALUES (?, 'Sam Alto', ?, ?)`,
        profileId,
        now,
        now,
      );
      sql.exec(
        `INSERT INTO communication_messages
          (id, channel, status, subject, content_markdown, audience_json, reach_json, created_by, created_at, updated_at)
         VALUES (?, 'Email', 'Sent', 'Tonight at 7pm', 'See you soon', '{}', '{}', 'admin-1', ?, ?)`,
        messageId,
        now,
        now,
      );
      sql.exec(
        `INSERT INTO communication_deliveries
          (id, message_id, profile_id, recipient_name, channel, destination, status, created_at, updated_at)
         VALUES (?, ?, ?, 'Sam Alto', 'email', 'sam@example.com', 'sent', ?, ?)`,
        deliveryId,
        messageId,
        profileId,
        now,
        now,
      );
      upgrade();
      expect(
        sql
          .exec<{
            readonly profileId: string | null;
            readonly sourceId: string;
            readonly sourceKind: string;
            readonly subject: string;
          }>(
            `SELECT source_kind AS sourceKind, source_id AS sourceId, profile_id AS profileId, subject
             FROM email_activity WHERE source_id = ?`,
            deliveryId,
          )
          .toArray(),
      ).toEqual([
        {
          profileId,
          sourceId: deliveryId,
          sourceKind: "communication_delivery",
          subject: "Tonight at 7pm",
        },
      ]);
    },
  },
  {
    version: 179,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      const now = "2026-12-24T12:00:00.000Z";
      sql.exec(
        `INSERT INTO transactional_email_logs
          (id, kind, subject, status, recipient_count, href, automatic, sent_at, created_at, updated_at)
         VALUES ('11111111-1111-4111-8111-111111111790', 'ticket_lookup', 'Retired log', 'sent', 1, '/admin/tickets', 1, ?, ?, ?)`,
        now,
        now,
        now,
      );
      upgrade();
      expect(
        sql
          .exec<{ readonly name: string }>(
            `SELECT name FROM sqlite_master
             WHERE name IN (
               'transactional_email_logs',
               'transactional_email_overview_sent',
               'transactional_email_overview_failed'
             )`,
          )
          .toArray(),
      ).toEqual([]);
    },
  },
  {
    version: 180,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      const existingTicket = sql
        .exec<{ readonly subject: string }>(
          "SELECT subject FROM communication_templates WHERE id = '5f0ca4a5-7e4c-4e1a-9a1c-000000000007'",
        )
        .one();
      upgrade();
      expect(
        sql
          .exec<{ readonly id: string; readonly is_system: number }>(
            `SELECT id, is_system FROM communication_templates
             WHERE id IN (
               '5f0ca4a5-7e4c-4e1a-9a1c-000000000023',
               '5f0ca4a5-7e4c-4e1a-9a1c-000000000024',
               '5f0ca4a5-7e4c-4e1a-9a1c-000000000025'
             )
             ORDER BY id`,
          )
          .toArray(),
      ).toEqual([
        { id: "5f0ca4a5-7e4c-4e1a-9a1c-000000000023", is_system: 1 },
        { id: "5f0ca4a5-7e4c-4e1a-9a1c-000000000024", is_system: 1 },
        { id: "5f0ca4a5-7e4c-4e1a-9a1c-000000000025", is_system: 1 },
      ]);
      expect(
        sql
          .exec<{ readonly subject: string }>(
            "SELECT subject FROM communication_templates WHERE id = '5f0ca4a5-7e4c-4e1a-9a1c-000000000007'",
          )
          .one(),
      ).toEqual(existingTicket);
    },
  },
  {
    version: 181,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      const eventId = "event-v181-existing";
      sql.exec(
        `INSERT INTO events (id, title, type, starts_at, created_at, updated_at)
         VALUES (?, 'Spring Gala', 'Performance', '2027-05-06T19:00:00.000Z', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')`,
        eventId,
      );
      upgrade();
      expect(
        sql
          .exec<{
            readonly id: string;
            readonly linked_series_id: string | null;
            readonly series_id: string | null;
          }>("SELECT id, series_id, linked_series_id FROM events WHERE id = ?", eventId)
          .one(),
      ).toEqual({
        id: eventId,
        linked_series_id: null,
        series_id: null,
      });
      const seriesId = "series-v181-run";
      sql.exec(
        `INSERT INTO performance_series (id, name, created_at, updated_at)
         VALUES (?, 'Spring Run', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')`,
        seriesId,
      );
      sql.exec("UPDATE events SET series_id = ? WHERE id = ?", seriesId, eventId);
      expect(
        sql
          .exec<{ readonly series_id: string | null }>(
            "SELECT series_id FROM events WHERE id = ?",
            eventId,
          )
          .one(),
      ).toEqual({ series_id: seriesId });
    },
  },
  {
    version: 182,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      upgrade();
      sql.exec(
        `INSERT INTO bookkeeping_settings (singleton, fiscal_year_start_month, books_start_date, updated_at)
         VALUES (1, 7, '2026-07-01', '2026-12-29T00:00:00.000Z')`,
      );
      sql.exec(
        `INSERT INTO bookkeeping_categories (id, name, kind, functional_class, created_at, updated_at)
         VALUES ('cat-v182-venue', 'Venue', 'expense', 'program', '2026-12-29T00:00:00.000Z', '2026-12-29T00:00:00.000Z')`,
      );
      sql.exec(
        `INSERT INTO ledger_entries (id, account, entry_date, amount_cents, entry_kind, category_id, source_type, created_by, updated_by, created_at, updated_at)
         VALUES ('entry-v182-1', 'bank', '2026-07-15', -12500, 'expense', 'cat-v182-venue', 'manual', 'user-1', 'user-1', '2026-12-29T00:00:00.000Z', '2026-12-29T00:00:00.000Z')`,
      );
      expect(
        sql
          .exec<{ readonly id: string; readonly amount_cents: number }>(
            "SELECT id, amount_cents FROM ledger_entries WHERE id = 'entry-v182-1'",
          )
          .one(),
      ).toEqual({ amount_cents: -12500, id: "entry-v182-1" });
    },
  },
  {
    version: 183,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      sql.exec(
        `INSERT INTO reconciliations (id, account, statement_end_date, opening_balance_cents, statement_ending_balance_cents, status, created_at)
         VALUES ('rec-v183-existing', 'bank', '2026-12-31', 100000, 125000, 'in_progress', '2026-12-29T00:00:00.000Z')`,
      );
      upgrade();
      expect(
        sql
          .exec<{ readonly cleared_entry_ids_json: string; readonly id: string }>(
            "SELECT id, cleared_entry_ids_json FROM reconciliations WHERE id = 'rec-v183-existing'",
          )
          .one(),
      ).toEqual({
        cleared_entry_ids_json: "[]",
        id: "rec-v183-existing",
      });
    },
  },
  {
    version: 184,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      sql.exec(
        `INSERT INTO ticket_purchases (
           id, checkout_request_id, event_id, event_title, event_starts_at, event_timezone,
           buyer_name, buyer_email, quantity, unit_price_cents, fee_cents, amount_paid_cents,
           provider_session_id, status, created_at, updated_at
         ) VALUES (
           'tp-v184-single', 'chk-v184-1', 'event-v184-concert', 'Winter Concert',
           '2026-12-20T19:00:00.000Z', 'America/New_York',
           'Ada Buyer', 'ada@example.org', 2, 2000, 150, 4150,
           'cs_v184_1', 'paid', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z'
         )`,
      );
      sql.exec(
        `INSERT INTO ledger_entries (
           id, account, entry_date, amount_cents, entry_kind, source_type, source_id,
           created_by, updated_by, created_at, updated_at
         ) VALUES
         ('entry-v184-ticket', 'stripe_balance', '2026-12-01', 4000, 'income', 'ticket', 'tp-v184-single', 'user-1', 'user-1', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z'),
         ('entry-v184-manual', 'bank', '2026-12-02', -5000, 'expense', 'manual', NULL, 'user-1', 'user-1', '2026-12-02T00:00:00.000Z', '2026-12-02T00:00:00.000Z')`,
      );
      upgrade();
      expect(
        sql
          .exec<{
            readonly event_id: string | null;
            readonly id: string;
            readonly reference_number: string;
          }>(
            "SELECT id, event_id, reference_number FROM ledger_entries WHERE id IN ('entry-v184-ticket', 'entry-v184-manual') ORDER BY id",
          )
          .toArray(),
      ).toEqual([
        { event_id: null, id: "entry-v184-manual", reference_number: "" },
        { event_id: "event-v184-concert", id: "entry-v184-ticket", reference_number: "" },
      ]);
      expect(
        sql
          .exec<{ readonly name: string }>(
            `SELECT name FROM sqlite_master
             WHERE type = 'index'
               AND name IN ('idx_ledger_entries_event', 'idx_ledger_entry_splits_event')
             ORDER BY name`,
          )
          .toArray(),
      ).toEqual([{ name: "idx_ledger_entries_event" }, { name: "idx_ledger_entry_splits_event" }]);
    },
  },
  {
    version: 185,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      sql.exec(
        `INSERT INTO bookkeeping_settings (singleton, fiscal_year_start_month, books_start_date, updated_at)
         VALUES (1, 1, '2026-01-01', '2026-12-29T00:00:00.000Z')`,
      );
      upgrade();
      expect(
        sql
          .exec<{ readonly form_990_n_threshold_cents: number }>(
            "SELECT form_990_n_threshold_cents FROM bookkeeping_settings WHERE singleton = 1",
          )
          .one(),
      ).toEqual({ form_990_n_threshold_cents: 5_000_000 });
    },
  },
  {
    version: 186,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      sql.exec(
        `INSERT INTO ledger_entries
          (id, account, entry_date, amount_cents, entry_kind, category_id, is_split,
           payee, normalized_payee, memo, source_type, status, created_by, updated_by,
           created_at, updated_at)
         VALUES
          ('entry-v186-existing', 'bank', '2026-12-23', -32115, 'expense', NULL, 0,
           'North End Press', 'north end press', 'Programs', 'manual', 'active',
           'user-1', 'user-1', '2026-12-23T00:00:00.000Z', '2026-12-23T00:00:00.000Z')`,
      );
      upgrade();
      expect(
        sql
          .exec<{ readonly id: string; readonly series_id: string | null }>(
            "SELECT id, series_id FROM ledger_entries WHERE id = 'entry-v186-existing'",
          )
          .one(),
      ).toEqual({ id: "entry-v186-existing", series_id: null });
      expect(
        sql
          .exec<{ readonly name: string }>(
            `SELECT name FROM sqlite_master
             WHERE type = 'index'
               AND name IN ('idx_ledger_entries_series', 'idx_ledger_entry_splits_series')
             ORDER BY name`,
          )
          .toArray(),
      ).toEqual([
        { name: "idx_ledger_entries_series" },
        { name: "idx_ledger_entry_splits_series" },
      ]);
    },
  },
  {
    version: 187,
    exercise: (sql: SqlStorage, upgrade: () => void) => {
      sql.exec(
        `INSERT INTO ledger_entries
          (id, account, entry_date, amount_cents, entry_kind, category_id, is_split,
           payee, normalized_payee, memo, source_type, status, created_by, updated_by,
           created_at, updated_at)
         VALUES
          ('entry-v187-existing', 'bank', '2026-12-30', -1500, 'expense', NULL, 0,
           'Office Depot', 'office depot', 'Paper', 'manual', 'voided',
           'user-1', 'user-1', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z')`,
      );
      upgrade();
      expect(
        sql
          .exec<{ readonly id: string; readonly void_reason: string }>(
            "SELECT id, void_reason FROM ledger_entries WHERE id = 'entry-v187-existing'",
          )
          .one(),
      ).toEqual({ id: "entry-v187-existing", void_reason: "" });
    },
  },
];

afterEach(async () => {
  await reset();
});

describe("Organization schema migrations", () => {
  it("requires a populated upgrade and prior-schema compatibility case for each new migration", () => {
    expect(
      organizationSchemaMigrations
        .filter(({ version }) => version > populatedUpgradeBaseline)
        .map(({ version }) => version),
    ).toEqual(populatedUpgrades.map(({ version }) => version));
  });

  it.each(populatedUpgrades)(
    "upgrades a populated Organization through v$version",
    async ({ version, exercise }) => {
      const stub = stores.getByName(`organization-populated-upgrade-${String(version)}`);
      await runInDurableObject<OrganizationStore, null>(stub, async (_instance, state) => {
        // This dedicated test object is initialized at the current schema. Rebuild the exact
        // preceding schema in its private local SQLite store using the real migration applier.
        await state.storage.deleteAll();
        const { sql } = state.storage;
        sql.exec(`CREATE TABLE organization_schema_migrations (
        version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL
      ) STRICT`);
        const preceding = organizationSchemaMigrations.filter((entry) => entry.version < version);
        const superseded = new Set(preceding.flatMap((entry) => entry.supersedes ?? []));
        for (const entry of preceding) {
          if (!superseded.has(entry.version)) applyOrganizationMigration(state.storage, entry);
        }
        const migration = organizationSchemaMigrations.find((entry) => entry.version === version);
        if (!migration) throw new Error(`No Organization schema migration v${String(version)}.`);
        exercise(sql, () => {
          applyOrganizationMigration(state.storage, migration);
        });
        expect(
          sql
            .exec("SELECT version FROM organization_schema_migrations WHERE version = ?", version)
            .one(),
        ).toEqual({ version });
        expect(sql.exec("PRAGMA foreign_key_check").toArray()).toEqual([]);
        return null;
      });
    },
  );

  it("rolls back replacement markers if recording the recovery migration fails", async () => {
    const stub = stores.getByName("organization-recovery-atomicity");
    await runInDurableObject<OrganizationStore, null>(stub, (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec(
        "INSERT INTO organization_schema_migrations (version, applied_at) VALUES (10000, 'original')",
      );
      expect(() => {
        applyOrganizationMigration(state.storage, {
          version: 10000,
          supersedes: [9999],
          statements: ["CREATE TABLE recovery_atomicity_probe (id INTEGER PRIMARY KEY)"],
        });
      }).toThrow();
      expect(
        sql
          .exec(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'recovery_atomicity_probe'",
          )
          .toArray(),
      ).toEqual([]);
      expect(
        sql
          .exec("SELECT version FROM organization_schema_migrations WHERE version = 9999")
          .toArray(),
      ).toEqual([]);
      expect(
        sql
          .exec<{ appliedAt: string }>(
            "SELECT applied_at AS appliedAt FROM organization_schema_migrations WHERE version = 10000",
          )
          .one().appliedAt,
      ).toBe("original");
      return null;
    });
  });

  it("uses the canonical recipient placeholder in ticket and payment system template defaults", () => {
    for (const template of [...ticketMessageTemplates, ...paymentMessageTemplates]) {
      expect(template.contentMarkdown).toContain("Hi {recipientName}");
      expect(template.contentMarkdown).not.toMatch(/\{(?:singerName|buyerName)\}/);
    }

    for (const templateId of [
      "5f0ca4a5-7e4c-4e1a-9a1c-000000000002",
      "5f0ca4a5-7e4c-4e1a-9a1c-000000000004",
      "5f0ca4a5-7e4c-4e1a-9a1c-000000000005",
      "5f0ca4a5-7e4c-4e1a-9a1c-000000000006",
      "5f0ca4a5-7e4c-4e1a-9a1c-000000000010",
      "5f0ca4a5-7e4c-4e1a-9a1c-000000000011",
      "5f0ca4a5-7e4c-4e1a-9a1c-000000000012",
      "5f0ca4a5-7e4c-4e1a-9a1c-000000000015",
    ]) {
      const template = getSystemCommunicationTemplateDefault(templateId);
      if (!template) throw new Error(`System template ${templateId} is unavailable.`);
      expect(template.contentMarkdown).toContain("Hi {recipientName}");
      expect(template.contentMarkdown).not.toMatch(/\{(?:singerName|buyerName)\}/);
    }
  });

  it("rolls back a migration and its version marker together", async () => {
    const stub = stores.getByName("organization-migration-atomicity");
    const failedMigration = {
      statements: [
        "CREATE TABLE migration_atomicity_probe (id INTEGER PRIMARY KEY)",
        "THIS IS NOT VALID SQL",
      ],
      version: 10_000,
    } as const;

    await expect(
      runInDurableObject<OrganizationStore, null>(stub, (_instance, state) => {
        applyOrganizationMigration(state.storage, failedMigration);
        return null;
      }),
    ).rejects.toThrow();

    await expect(
      runInDurableObject<OrganizationStore, { tableExists: number; versionExists: number }>(
        stub,
        (_instance, state) => ({
          tableExists: state.storage.sql
            .exec<{ count: number }>(
              "SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table' AND name = ?",
              "migration_atomicity_probe",
            )
            .one().count,
          versionExists: state.storage.sql
            .exec<{ count: number }>(
              "SELECT COUNT(*) AS count FROM organization_schema_migrations WHERE version = ?",
              failedMigration.version,
            )
            .one().count,
        }),
      ),
    ).resolves.toEqual({ tableExists: 0, versionExists: 0 });

    await runInDurableObject<OrganizationStore, null>(stub, (_instance, state) => {
      applyOrganizationMigration(state.storage, {
        statements: ["CREATE TABLE migration_atomicity_probe (id INTEGER PRIMARY KEY)"],
        version: failedMigration.version,
      });
      return null;
    });

    await expect(
      runInDurableObject<OrganizationStore, number>(
        stub,
        (_instance, state) =>
          state.storage.sql
            .exec<{ count: number }>(
              "SELECT COUNT(*) AS count FROM organization_schema_migrations WHERE version = ?",
              failedMigration.version,
            )
            .one().count,
      ),
    ).resolves.toBe(1);
  });

  it("refreshes pristine system email copy without overwriting customized templates", async () => {
    const stub = stores.getByName("organization-template-refresh");
    const result = await runInDurableObject<
      OrganizationStore,
      {
        customizedBody: string;
        customizedSubject: string;
        organizationEditedPaymentBody: string;
        organizationEditedPaymentSubject: string;
        paymentBody: string;
        paymentSubject: string;
        refreshedBody: string;
        refreshedSubject: string;
      }
    >(stub, (_instance, state) => {
      state.storage.sql.exec(
        `UPDATE communication_templates
         SET subject = 'Old announcement', content_markdown = 'Old announcement body',
           updated_at = created_at
         WHERE id = '5f0ca4a5-7e4c-4e1a-9a1c-000000000001'`,
      );
      state.storage.sql.exec(
        `UPDATE communication_templates
         SET subject = 'Custom ticket subject', content_markdown = 'Custom ticket body',
           updated_at = '2099-01-01T00:00:00.000Z'
         WHERE id = '5f0ca4a5-7e4c-4e1a-9a1c-000000000007'`,
      );
      state.storage.sql.exec(
        `UPDATE communication_templates
         SET title = ?, subject = ?, content_markdown = ?, updated_at = '2099-01-01T00:00:00.000Z'
         WHERE id = ?`,
        "Donation Payment Receipt",
        "Donation receipt from {organizationName}",
        "Hi {singerName},\n\n## Thank you for your donation\n\nYour donation to {organizationName} was received.\n\n- **Amount:** {paymentAmount}\n- **Status:** {paymentStatus}\n\n{{DONATION_RECEIPT_LINK}}\n\nPlease keep this receipt for your records.",
        "5f0ca4a5-7e4c-4e1a-9a1c-000000000013",
      );

      refreshUnmodifiedSystemCommunicationTemplates(state.storage.sql);
      const donationReceiptMigration = organizationSchemaMigrations.find(
        ({ version }) => version === 89,
      );
      if (!donationReceiptMigration) {
        throw new Error("The donation receipt template migration is missing.");
      }
      state.storage.sql.exec("DELETE FROM organization_schema_migrations WHERE version = ?", 89);
      applyOrganizationMigration(state.storage, donationReceiptMigration);

      const readTemplate = (id: string) =>
        state.storage.sql
          .exec<{ contentMarkdown: string; subject: string }>(
            `SELECT content_markdown AS contentMarkdown, subject
             FROM communication_templates WHERE id = ?`,
            id,
          )
          .one();
      const refreshed = readTemplate("5f0ca4a5-7e4c-4e1a-9a1c-000000000001");
      const customized = readTemplate("5f0ca4a5-7e4c-4e1a-9a1c-000000000007");
      const payment = readTemplate("5f0ca4a5-7e4c-4e1a-9a1c-000000000013");

      state.storage.sql.exec(
        `UPDATE communication_templates
         SET subject = 'Organization donation receipt', content_markdown = 'Organization receipt copy',
           updated_at = '2099-01-01T00:00:00.000Z'
         WHERE id = '5f0ca4a5-7e4c-4e1a-9a1c-000000000013'`,
      );
      state.storage.sql.exec("DELETE FROM organization_schema_migrations WHERE version = ?", 89);
      applyOrganizationMigration(state.storage, donationReceiptMigration);
      const organizationEditedPayment = readTemplate("5f0ca4a5-7e4c-4e1a-9a1c-000000000013");

      return {
        customizedBody: customized.contentMarkdown,
        customizedSubject: customized.subject,
        organizationEditedPaymentBody: organizationEditedPayment.contentMarkdown,
        organizationEditedPaymentSubject: organizationEditedPayment.subject,
        paymentBody: payment.contentMarkdown,
        paymentSubject: payment.subject,
        refreshedBody: refreshed.contentMarkdown,
        refreshedSubject: refreshed.subject,
      };
    });

    expect(result.refreshedSubject).toBe("Choir update: [Key message]");
    expect(result.refreshedBody).toContain("Lead with the most important update");
    expect(result.paymentSubject).toBe("Donation receipt from {organizationName}");
    expect(result.paymentBody).toContain("Thank you for your donation");
    expect(result.paymentBody).toContain("{paymentAmount}");
    expect(result.paymentBody).not.toContain("{processingFee}");
    expect(result.paymentBody).not.toContain("{totalCharged}");
    expect(result.paymentBody).not.toContain("{paymentDate}");
    expect(result.paymentBody).not.toContain("{{DONATION_RECEIPT_LINK}}");
    expect(result.paymentBody).not.toContain("View your donation receipt");
    expect(result.organizationEditedPaymentSubject).toBe("Organization donation receipt");
    expect(result.organizationEditedPaymentBody).toBe("Organization receipt copy");
    expect(result.customizedSubject).toBe("Custom ticket subject");
    expect(result.customizedBody).toBe("Custom ticket body");
  });

  it("refreshes only unmodified bundle ticket templates in the forward migration", async () => {
    const stub = stores.getByName("organization-bundle-ticket-template-refresh");
    const previousBundleConfirmationBody = [
      "Hi {buyerName},",
      "",
      "## Your ticket bundle is confirmed",
      "",
      "- **Bundle:** {ticketBundleName}",
      "- **Tickets:** {ticketQuantity}",
      "- **Total paid:** {ticketAmount}",
      "",
      "### Included performances",
      "",
      "{{TICKET_EVENT_LIST}}",
      "",
      "{{TICKET_LINK}}",
      "",
      "Open your ticket to display the QR code for admission. Keep this confirmation for your records. We look forward to seeing you.",
    ].join("\n");
    const result = await runInDurableObject<
      OrganizationStore,
      {
        bundleConfirmationBody: string;
        bundleConfirmationSubject: string;
        bundleRefundBody: string;
        bundleRefundSubject: string;
        singleConfirmationBody: string;
        migrationVersionCount: number;
      }
    >(stub, (_instance, state) => {
      state.storage.sql.exec(
        `UPDATE communication_templates
         SET title = 'Bundle Ticket Confirmation',
           subject = 'Ticket bundle confirmed: {ticketBundleName}',
           content_markdown = ?, updated_at = '2026-08-01T00:00:00.000Z'
         WHERE id = '5f0ca4a5-7e4c-4e1a-9a1c-000000000008'`,
        previousBundleConfirmationBody,
      );
      state.storage.sql.exec(
        `UPDATE communication_templates
         SET title = 'Organization Bundle Refund', subject = 'Custom refund subject',
           content_markdown = 'Custom bundle refund copy',
           updated_at = '2099-01-01T00:00:00.000Z'
         WHERE id = '5f0ca4a5-7e4c-4e1a-9a1c-000000000018'`,
      );

      const migration = organizationSchemaMigrations.find(({ version }) => version === 90);
      if (!migration) throw new Error("The bundle ticket template migration is missing.");
      state.storage.sql.exec("DELETE FROM organization_schema_migrations WHERE version = ?", 90);
      applyOrganizationMigration(state.storage, migration);

      const readTemplate = (id: string) =>
        state.storage.sql
          .exec<{ contentMarkdown: string; subject: string }>(
            `SELECT content_markdown AS contentMarkdown, subject
             FROM communication_templates WHERE id = ?`,
            id,
          )
          .one();
      const confirmation = readTemplate("5f0ca4a5-7e4c-4e1a-9a1c-000000000008");
      const refund = readTemplate("5f0ca4a5-7e4c-4e1a-9a1c-000000000018");
      const singleConfirmation = readTemplate("5f0ca4a5-7e4c-4e1a-9a1c-000000000007");

      return {
        bundleConfirmationBody: confirmation.contentMarkdown,
        bundleConfirmationSubject: confirmation.subject,
        bundleRefundBody: refund.contentMarkdown,
        bundleRefundSubject: refund.subject,
        migrationVersionCount: state.storage.sql
          .exec<{ count: number }>(
            "SELECT COUNT(*) AS count FROM organization_schema_migrations WHERE version = ?",
            90,
          )
          .one().count,
        singleConfirmationBody: singleConfirmation.contentMarkdown,
      };
    });

    const canonicalConfirmation = ticketMessageTemplates.find(
      ({ kind }) => kind === "bundle_confirmation",
    );
    const canonicalSingleConfirmation = ticketMessageTemplates.find(
      ({ kind }) => kind === "confirmation",
    );
    if (!canonicalConfirmation || !canonicalSingleConfirmation) {
      throw new Error("The canonical ticket templates are unavailable.");
    }
    expect(result.bundleConfirmationBody).toBe(canonicalConfirmation.contentMarkdown);
    expect(result.bundleConfirmationSubject).toBe(canonicalConfirmation.subject);
    expect(result.bundleConfirmationBody).toContain("### Included concerts");
    expect(result.bundleConfirmationBody.indexOf("{{TICKET_EVENT_LIST}}")).toBeLessThan(
      result.bundleConfirmationBody.indexOf("{{TICKET_LINK}}"),
    );
    expect(result.bundleRefundSubject).toBe("Custom refund subject");
    expect(result.bundleRefundBody).toBe("Custom bundle refund copy");
    expect(result.singleConfirmationBody).toBe(canonicalSingleConfirmation.contentMarkdown);
    expect(result.migrationVersionCount).toBe(1);
  });

  it("refreshes default refund link wording without replacing customized refund templates", async () => {
    const stub = stores.getByName("organization-refund-ticket-template-refresh");
    const result = await runInDurableObject<
      OrganizationStore,
      {
        readonly bundleRefundBody: string;
        readonly refundBody: string;
        readonly versionCount: number;
      }
    >(stub, (_instance, state) => {
      state.storage.sql.exec(
        `UPDATE communication_templates
         SET content_markdown = 'Old refund copy', updated_at = created_at
         WHERE id = '5f0ca4a5-7e4c-4e1a-9a1c-000000000017'`,
      );
      state.storage.sql.exec(
        `UPDATE communication_templates
         SET content_markdown = 'Organization refund copy',
             updated_at = '2099-01-01T00:00:00.000Z'
         WHERE id = '5f0ca4a5-7e4c-4e1a-9a1c-000000000018'`,
      );

      const migration = organizationSchemaMigrations.find(({ version }) => version === 91);
      if (!migration) throw new Error("The refund ticket template migration is missing.");
      state.storage.sql.exec("DELETE FROM organization_schema_migrations WHERE version = ?", 91);
      applyOrganizationMigration(state.storage, migration);

      const readBody = (id: string) =>
        state.storage.sql
          .exec<{ readonly contentMarkdown: string }>(
            "SELECT content_markdown AS contentMarkdown FROM communication_templates WHERE id = ?",
            id,
          )
          .one().contentMarkdown;
      return {
        bundleRefundBody: readBody("5f0ca4a5-7e4c-4e1a-9a1c-000000000018"),
        refundBody: readBody("5f0ca4a5-7e4c-4e1a-9a1c-000000000017"),
        versionCount: state.storage.sql
          .exec<{ readonly count: number }>(
            "SELECT COUNT(*) AS count FROM organization_schema_migrations WHERE version = ?",
            91,
          )
          .one().count,
      };
    });

    const canonicalRefund = ticketMessageTemplates.find(({ kind }) => kind === "refund");
    if (!canonicalRefund) throw new Error("The canonical ticket refund template is unavailable.");
    expect(result.refundBody).toBe(canonicalRefund.contentMarkdown);
    expect(result.refundBody).toContain("Review your order details and refund status");
    expect(result.bundleRefundBody).toBe("Organization refund copy");
    expect(result.versionCount).toBe(1);
  });

  it("adds the refund notification kind while preserving queued history and indexes", async () => {
    const stub = stores.getByName("organization-ticket-refund-notification-kind");
    const result = await runInDurableObject<
      OrganizationStore,
      {
        readonly existing: {
          readonly attempts: number;
          readonly contentMarkdown: string;
          readonly destination: string;
          readonly providerEventId: string | null;
          readonly providerMessageId: string;
          readonly providerStatus: string;
          readonly status: string;
        };
        readonly indexes: string[];
        readonly refundKind: string;
        readonly versionCount: number;
      }
    >(stub, (_instance, state) => {
      const previousSchema = state.storage.sql
        .exec<{ readonly sql: string }>(
          "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'ticket_notifications'",
        )
        .one()
        .sql.replace(
          "kind IN ('confirmation', 'reminder', 'refund')",
          "kind IN ('confirmation', 'reminder')",
        );
      state.storage.sql.exec("DROP TABLE ticket_notifications");
      state.storage.sql.exec(previousSchema);
      state.storage.sql.exec(
        `INSERT INTO ticket_notifications
          (id, purchase_id, dedupe_key, kind, destination, subject, content_markdown,
           status, attempts, provider_message_id, failure_detail, scheduled_for,
           created_at, updated_at, provider_status, provider_event_id, provider_reason)
         VALUES ('queued-before-v92', 'purchase-before-v92', 'ticket-confirmation:purchase-before-v92',
           'confirmation', 'legacy@example.test', 'Existing receipt', 'Existing body',
           'queued', 3, 'provider-message-1', 'retrying', '2026-09-20T12:00:00.000Z',
           '2026-09-20T12:00:00.000Z', '2026-09-20T12:00:00.000Z', 'accepted',
           'provider-event-1', 'temporary deferral')`,
      );

      const migration = organizationSchemaMigrations.find(({ version }) => version === 92);
      if (!migration) throw new Error("The refund notification kind migration is missing.");
      state.storage.sql.exec("DELETE FROM organization_schema_migrations WHERE version = ?", 92);
      applyOrganizationMigration(state.storage, migration);
      state.storage.sql.exec(
        `INSERT INTO ticket_notifications
          (id, purchase_id, dedupe_key, kind, destination, subject, content_markdown,
           status, scheduled_for, created_at, updated_at)
         VALUES ('refund-after-v92', 'refunded-purchase', 'ticket-refund:refunded-purchase',
           'refund', 'refund@example.test', 'Refund processed', 'Order details',
           'queued', '2026-09-22T12:00:00.000Z', '2026-09-22T12:00:00.000Z',
           '2026-09-22T12:00:00.000Z')`,
      );

      const existing = state.storage.sql
        .exec<{
          readonly attempts: number;
          readonly contentMarkdown: string;
          readonly destination: string;
          readonly providerEventId: string | null;
          readonly providerMessageId: string;
          readonly providerStatus: string;
          readonly status: string;
        }>(
          `SELECT attempts, content_markdown AS contentMarkdown, destination,
             provider_event_id AS providerEventId, provider_message_id AS providerMessageId,
             provider_status AS providerStatus, status
           FROM ticket_notifications WHERE id = 'queued-before-v92'`,
        )
        .one();
      const indexes = state.storage.sql
        .exec<{ readonly name: string }>(
          `SELECT name FROM sqlite_master WHERE type = 'index'
             AND name LIKE 'idx_ticket_notifications_%' ORDER BY name`,
        )
        .toArray()
        .map(({ name }) => name);
      return {
        existing,
        indexes,
        refundKind: state.storage.sql
          .exec<{ readonly kind: string }>(
            "SELECT kind FROM ticket_notifications WHERE id = 'refund-after-v92'",
          )
          .one().kind,
        versionCount: state.storage.sql
          .exec<{ readonly count: number }>(
            "SELECT COUNT(*) AS count FROM organization_schema_migrations WHERE version = ?",
            92,
          )
          .one().count,
      };
    });

    expect(result.existing).toEqual({
      attempts: 3,
      contentMarkdown: "Existing body",
      destination: "legacy@example.test",
      providerEventId: "provider-event-1",
      providerMessageId: "provider-message-1",
      providerStatus: "accepted",
      status: "queued",
    });
    expect(result.indexes).toEqual([
      "idx_ticket_notifications_provider_message",
      "idx_ticket_notifications_purchase",
      "idx_ticket_notifications_status",
    ]);
    expect(result.refundKind).toBe("refund");
    expect(result.versionCount).toBe(1);
  });
});
