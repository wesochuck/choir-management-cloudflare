import { seedCheckoutReminderTemplates } from "./templates";
import { ensureTicketSlug } from "../ticketSlugs";
import {
  calculateRsvpDeadline,
  datePartInTimeZone,
  defaultPollExpirationAt,
  defaultRosterConfiguration,
  defaultSeatingConfiguration,
  rsvpDeadlineFromDate,
} from "@choir/domain";
import { z } from "zod";

import { backfillMissingBuiltinTasks } from "../complianceStore";
import { backfillEmailActivityInMigration } from "./emailActivityMigration";
import {
  backfillCommerceContactListsInMigration,
  backfillDonorContactListsInMigration,
} from "../commerceContactLists";
import {
  refreshUnmodifiedDonationConfirmationTemplate,
  refreshUnmodifiedPaymentMessageTemplates,
  seedPaymentSystemCommunicationTemplates,
} from "../paymentMessageTemplates";
import { refreshUnmodifiedTicketRefundTemplates } from "../ticketMessageTemplates";
import {
  refreshUnmodifiedBundleTicketCommunicationTemplates,
  refreshUnmodifiedEventReminderCommunicationTemplates,
  refreshUnmodifiedSystemCommunicationTemplates,
  seedAuditionSystemCommunicationTemplates,
  seedDonationThankYouSystemCommunicationTemplate,
  seedGiftTicketAndLookupTemplates,
  seedPlayerSystemCommunicationTemplates,
  seedRsvpSystemCommunicationTemplates,
  seedScheduledEventSystemCommunicationTemplates,
  seedSupportedSystemCommunicationTemplates,
  seedTicketSystemCommunicationTemplates,
} from "./templates";

export interface OrganizationSchemaMigration {
  readonly apply?: (sql: SqlStorage) => void;
  /** A forward recovery may replace a pending migration without rewriting its applied SQL. */
  readonly supersedes?: readonly number[];
  readonly statements: readonly string[];
  readonly version: number;
}

export const organizationSchemaMigrations: readonly OrganizationSchemaMigration[] = [
  {
    version: 1,
    statements: [
      `CREATE TABLE IF NOT EXISTS organization_metadata (
        organization_id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        slug TEXT NOT NULL,
        lifecycle_state TEXT NOT NULL DEFAULT 'provisioning',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT`,
      `CREATE TABLE IF NOT EXISTS audit_events (
        id TEXT PRIMARY KEY,
        actor_type TEXT NOT NULL,
        actor_id TEXT NOT NULL,
        action TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        request_id TEXT NOT NULL,
        change_summary TEXT NOT NULL,
        occurred_at TEXT NOT NULL
      ) STRICT`,
      `CREATE TABLE IF NOT EXISTS job_ledger (
        idempotency_key TEXT PRIMARY KEY,
        job_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('claimed', 'completed', 'failed')),
        attempt INTEGER NOT NULL,
        claimed_at TEXT NOT NULL,
        completed_at TEXT
      ) STRICT`,
      `CREATE TABLE IF NOT EXISTS scheduler_state (
        singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
        next_due_at TEXT,
        updated_at TEXT NOT NULL
      ) STRICT`,
    ],
  },
  {
    version: 2,
    statements: [
      `CREATE TABLE IF NOT EXISTS profiles (
        id TEXT PRIMARY KEY,
        display_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT`,
    ],
  },
  {
    version: 3,
    statements: ["ALTER TABLE job_ledger ADD COLUMN failed_at TEXT"],
  },
  {
    version: 4,
    statements: [
      `CREATE TABLE IF NOT EXISTS private_files (
        id TEXT PRIMARY KEY,
        storage_key TEXT NOT NULL UNIQUE,
        file_name TEXT NOT NULL,
        content_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('pending', 'ready')),
        uploaded_by TEXT NOT NULL,
        request_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        ready_at TEXT
      ) STRICT`,
    ],
  },
  {
    version: 5,
    statements: [
      `CREATE TABLE IF NOT EXISTS scheduled_job_outbox (
        job_id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        idempotency_key TEXT NOT NULL UNIQUE,
        due_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        enqueued_at TEXT
      ) STRICT`,
      `CREATE INDEX IF NOT EXISTS idx_scheduled_job_outbox_pending
       ON scheduled_job_outbox(enqueued_at, due_at)`,
    ],
  },
  {
    version: 6,
    statements: [
      "ALTER TABLE profiles ADD COLUMN calendar_feed_version INTEGER NOT NULL DEFAULT 1",
    ],
  },
  {
    version: 7,
    statements: [
      "ALTER TABLE organization_metadata ADD COLUMN timezone TEXT NOT NULL DEFAULT 'UTC'",
      `CREATE TABLE IF NOT EXISTS venues (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        address TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT`,
      `CREATE TABLE IF NOT EXISTS events (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        type TEXT NOT NULL CHECK (type IN ('Performance', 'Rehearsal')),
        starts_at TEXT NOT NULL,
        duration_minutes INTEGER,
        call_time TEXT NOT NULL DEFAULT '',
        location TEXT NOT NULL DEFAULT '',
        venue_id TEXT,
        parent_performance_id TEXT,
        details TEXT NOT NULL DEFAULT '',
        set_list_json TEXT NOT NULL DEFAULT '[]',
        set_list_approved INTEGER NOT NULL DEFAULT 0 CHECK (set_list_approved IN (0, 1)),
        is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT`,
      `CREATE INDEX IF NOT EXISTS idx_events_calendar
       ON events(is_archived, starts_at)`,
      `CREATE TABLE IF NOT EXISTS event_rosters (
        event_id TEXT NOT NULL,
        profile_id TEXT NOT NULL,
        rsvp TEXT NOT NULL DEFAULT 'Pending' CHECK (rsvp IN ('Yes', 'No', 'Pending')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (event_id, profile_id)
      ) STRICT`,
      `CREATE INDEX IF NOT EXISTS idx_event_rosters_profile
       ON event_rosters(profile_id, event_id)`,
    ],
  },
  {
    version: 8,
    statements: [
      `ALTER TABLE event_rosters ADD COLUMN attendance TEXT NOT NULL DEFAULT 'Pending'
       CHECK (attendance IN ('Present', 'Absent', 'Pending'))`,
    ],
  },
  {
    version: 9,
    statements: [
      "ALTER TABLE profiles ADD COLUMN phone TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE profiles ADD COLUMN voice_part TEXT NOT NULL DEFAULT ''",
      `ALTER TABLE profiles ADD COLUMN global_status TEXT NOT NULL DEFAULT 'Active'
       CHECK (global_status IN ('Active', 'Idle', 'Inactive'))`,
      "ALTER TABLE profiles ADD COLUMN notes TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE profiles ADD COLUMN show_in_directory INTEGER NOT NULL DEFAULT 1 CHECK (show_in_directory IN (0, 1))",
      "ALTER TABLE profiles ADD COLUMN do_not_email INTEGER NOT NULL DEFAULT 0 CHECK (do_not_email IN (0, 1))",
      "ALTER TABLE profiles ADD COLUMN receive_attendance_reports INTEGER NOT NULL DEFAULT 1 CHECK (receive_attendance_reports IN (0, 1))",
      "ALTER TABLE profiles ADD COLUMN receive_rsvp_decline_notices INTEGER NOT NULL DEFAULT 0 CHECK (receive_rsvp_decline_notices IN (0, 1))",
      "ALTER TABLE profiles ADD COLUMN receive_admin_notifications INTEGER NOT NULL DEFAULT 1 CHECK (receive_admin_notifications IN (0, 1))",
      "ALTER TABLE profiles ADD COLUMN receive_financial_alerts INTEGER NOT NULL DEFAULT 0 CHECK (receive_financial_alerts IN (0, 1))",
      "ALTER TABLE profiles ADD COLUMN is_section_leader INTEGER NOT NULL DEFAULT 0 CHECK (is_section_leader IN (0, 1))",
    ],
  },
  {
    version: 10,
    statements: [
      "ALTER TABLE event_rosters ADD COLUMN folder_number TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE event_rosters ADD COLUMN folder_returned INTEGER NOT NULL DEFAULT 0 CHECK (folder_returned IN (0, 1))",
    ],
  },
  {
    version: 11,
    statements: ["ALTER TABLE event_rosters ADD COLUMN rsvp_note TEXT NOT NULL DEFAULT ''"],
  },
  {
    version: 12,
    statements: [
      `ALTER TABLE organization_metadata ADD COLUMN roster_configuration_json TEXT NOT NULL
       DEFAULT '${JSON.stringify(defaultRosterConfiguration)}'`,
    ],
  },
  {
    version: 13,
    statements: [
      `ALTER TABLE organization_metadata ADD COLUMN seating_configuration_json TEXT NOT NULL
       DEFAULT '${JSON.stringify(defaultSeatingConfiguration)}'`,
      `CREATE TABLE seating_charts (
        id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL,
        venue_id TEXT,
        name TEXT NOT NULL,
        formation_id TEXT NOT NULL,
        row_counts_json TEXT NOT NULL,
        section_suggestions_json TEXT NOT NULL DEFAULT '{}',
        assignments_json TEXT NOT NULL DEFAULT '{}',
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT`,
      `CREATE INDEX idx_seating_charts_event_order
       ON seating_charts(event_id, sort_order, name, id)`,
    ],
  },
  {
    version: 14,
    statements: [
      `CREATE TABLE music_pieces (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        composer TEXT NOT NULL DEFAULT '',
        arranger TEXT NOT NULL DEFAULT '',
        purchase_date TEXT,
        copies INTEGER CHECK (copies IS NULL OR copies >= 0),
        catalog_id TEXT NOT NULL DEFAULT '',
        duration_seconds INTEGER CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
        notes TEXT NOT NULL DEFAULT '',
        section_buckets_json TEXT NOT NULL DEFAULT '[]',
        genres_json TEXT NOT NULL DEFAULT '[]',
        parent_id TEXT,
        track_file_ids_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT`,
      `CREATE INDEX idx_music_pieces_title
       ON music_pieces(title COLLATE NOCASE, id)`,
      `CREATE INDEX idx_music_pieces_parent
       ON music_pieces(parent_id, created_at, id)`,
    ],
  },
  {
    version: 15,
    statements: [
      `CREATE TABLE organization_resources (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        file_id TEXT,
        url TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        CHECK ((file_id IS NULL) <> (url IS NULL))
      ) STRICT`,
      `CREATE INDEX idx_organization_resources_order
       ON organization_resources(sort_order, title COLLATE NOCASE, id)`,
    ],
  },
  {
    version: 16,
    statements: ["ALTER TABLE profiles ADD COLUMN photo_file_id TEXT"],
  },
  {
    version: 17,
    statements: [
      `CREATE TABLE communication_messages (
        id TEXT PRIMARY KEY,
        channel TEXT NOT NULL CHECK (channel IN ('Email', 'SMS', 'Both')),
        status TEXT NOT NULL CHECK (status IN ('Draft', 'Queued', 'Sent', 'Failed')),
        subject TEXT NOT NULL DEFAULT '',
        content_markdown TEXT NOT NULL DEFAULT '',
        audience_json TEXT NOT NULL,
        reach_json TEXT NOT NULL,
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        queued_at TEXT,
        sent_at TEXT
      ) STRICT`,
      `CREATE INDEX idx_communication_messages_history
       ON communication_messages(created_at DESC, id DESC)`,
      `CREATE TABLE communication_deliveries (
        id TEXT PRIMARY KEY,
        message_id TEXT NOT NULL,
        profile_id TEXT NOT NULL,
        recipient_name TEXT NOT NULL,
        channel TEXT NOT NULL CHECK (channel IN ('email', 'sms')),
        destination TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('queued', 'processing', 'sent', 'failed', 'suppressed')),
        attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
        provider_message_id TEXT,
        failure_detail TEXT NOT NULL DEFAULT '',
        last_attempt_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (message_id, profile_id, channel)
      ) STRICT`,
      `CREATE INDEX idx_communication_deliveries_message
       ON communication_deliveries(message_id, status, channel, id)`,
      `CREATE TABLE communication_templates (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        channel TEXT NOT NULL CHECK (channel IN ('Email', 'SMS', 'Both')),
        subject TEXT NOT NULL DEFAULT '',
        content_markdown TEXT NOT NULL DEFAULT '',
        is_system INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0, 1)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT`,
      `CREATE INDEX idx_communication_templates_title
       ON communication_templates(title COLLATE NOCASE, id)`,
    ],
  },
  {
    version: 18,
    statements: [
      "ALTER TABLE communication_deliveries ADD COLUMN unsubscribe_url TEXT",
      `CREATE TABLE communication_suppressions (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL,
        channel TEXT NOT NULL CHECK (channel IN ('email', 'sms')),
        reason TEXT NOT NULL CHECK (reason IN ('user_unsubscribe', 'manager', 'provider')),
        source_message_id TEXT,
        active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (profile_id, channel)
      ) STRICT`,
      `CREATE INDEX idx_communication_suppressions_active
       ON communication_suppressions(channel, active, profile_id)`,
    ],
  },
  {
    version: 19,
    statements: [
      `CREATE TABLE public_website_settings (
        singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
        hero_headline TEXT NOT NULL DEFAULT 'Welcome to Our Choir',
        hero_subtitle TEXT NOT NULL DEFAULT 'Voices united in harmony.',
        about_us_text TEXT NOT NULL DEFAULT '',
        history_text TEXT NOT NULL DEFAULT '',
        contact_email TEXT NOT NULL DEFAULT '',
        show_branding_header_footer INTEGER NOT NULL DEFAULT 0 CHECK (show_branding_header_footer IN (0, 1)),
        header_font TEXT NOT NULL DEFAULT 'system',
        body_font TEXT NOT NULL DEFAULT 'system',
        hero_file_id TEXT,
        logo_file_id TEXT,
        enabled_navigation_json TEXT NOT NULL DEFAULT '[]',
        publication_version INTEGER NOT NULL DEFAULT 0 CHECK (publication_version >= 0),
        pending_publication_version INTEGER,
        published_at TEXT,
        updated_at TEXT NOT NULL
      ) STRICT`,
      `INSERT INTO public_website_settings (singleton, updated_at)
       VALUES (1, '1970-01-01T00:00:00.000Z')`,
      "ALTER TABLE events ADD COLUMN public_details TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE events ADD COLUMN public_graphic_file_id TEXT",
      "ALTER TABLE events ADD COLUMN publish_on_website INTEGER NOT NULL DEFAULT 0 CHECK (publish_on_website IN (0, 1))",
      `CREATE INDEX idx_events_public_website
       ON events(publish_on_website, is_archived, type, starts_at DESC, id DESC)`,
    ],
  },
  {
    version: 20,
    statements: [
      "ALTER TABLE events ADD COLUMN is_ticketing_enabled INTEGER NOT NULL DEFAULT 0 CHECK (is_ticketing_enabled IN (0, 1))",
      "ALTER TABLE events ADD COLUMN advance_price_cents INTEGER NOT NULL DEFAULT 0 CHECK (advance_price_cents >= 0)",
      "ALTER TABLE events ADD COLUMN day_of_price_cents INTEGER NOT NULL DEFAULT 0 CHECK (day_of_price_cents >= 0)",
      "ALTER TABLE events ADD COLUMN ticket_capacity INTEGER CHECK (ticket_capacity IS NULL OR ticket_capacity > 0)",
      "ALTER TABLE events ADD COLUMN doors_open_time TEXT NOT NULL DEFAULT ''",
      `CREATE TABLE ticket_purchases (
        id TEXT PRIMARY KEY,
        checkout_request_id TEXT NOT NULL UNIQUE,
        event_id TEXT NOT NULL,
        event_title TEXT NOT NULL,
        event_starts_at TEXT NOT NULL,
        event_timezone TEXT NOT NULL,
        buyer_name TEXT NOT NULL,
        buyer_email TEXT NOT NULL,
        quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 10),
        unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents >= 0),
        fee_cents INTEGER NOT NULL CHECK (fee_cents >= 0),
        amount_paid_cents INTEGER NOT NULL CHECK (amount_paid_cents >= 0),
        currency TEXT NOT NULL DEFAULT 'usd' CHECK (currency = 'usd'),
        provider_session_id TEXT NOT NULL UNIQUE,
        provider_payment_id TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'refunded', 'expired')),
        marketing_opt_in INTEGER NOT NULL DEFAULT 0 CHECK (marketing_opt_in IN (0, 1)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        fulfilled_at TEXT,
        expired_at TEXT,
        refunded_at TEXT
      ) STRICT`,
      `CREATE INDEX idx_ticket_purchases_event_status
       ON ticket_purchases(event_id, status, created_at, id)`,
      `CREATE INDEX idx_ticket_purchases_history
       ON ticket_purchases(created_at DESC, id DESC)`,
    ],
  },
  {
    version: 21,
    statements: [
      `CREATE TABLE ticket_scan_events (
        id TEXT PRIMARY KEY,
        purchase_id TEXT NOT NULL,
        event_id TEXT NOT NULL,
        actor_user_id TEXT NOT NULL,
        result TEXT NOT NULL CHECK (result IN ('valid', 'not_found', 'not_paid', 'wrong_event')),
        request_id TEXT NOT NULL UNIQUE,
        occurred_at TEXT NOT NULL
      ) STRICT`,
      `CREATE INDEX idx_ticket_scan_events_event
       ON ticket_scan_events(event_id, occurred_at DESC, id DESC)`,
    ],
  },
  {
    version: 22,
    statements: [
      `CREATE TABLE ticket_bundles (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
        capacity INTEGER CHECK (capacity IS NULL OR capacity > 0),
        sale_end_at TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT`,
      `CREATE TABLE ticket_bundle_events (
        bundle_id TEXT NOT NULL,
        event_id TEXT NOT NULL,
        sort_order INTEGER NOT NULL CHECK (sort_order >= 0),
        PRIMARY KEY (bundle_id, event_id)
      ) STRICT`,
      `CREATE INDEX idx_ticket_bundle_events_event
       ON ticket_bundle_events(event_id, bundle_id)`,
      "ALTER TABLE ticket_purchases ADD COLUMN bundle_id TEXT",
      "ALTER TABLE ticket_purchases ADD COLUMN bundle_title TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE ticket_purchases ADD COLUMN included_events_json TEXT NOT NULL DEFAULT '[]'",
      `CREATE INDEX idx_ticket_purchases_bundle_status
       ON ticket_purchases(bundle_id, status, created_at, id)`,
      `CREATE TABLE ticket_bundle_allocations (
        purchase_id TEXT NOT NULL,
        event_id TEXT NOT NULL,
        quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 10),
        PRIMARY KEY (purchase_id, event_id)
      ) STRICT`,
      `CREATE INDEX idx_ticket_bundle_allocations_event
       ON ticket_bundle_allocations(event_id, purchase_id)`,
    ],
  },
  {
    version: 23,
    statements: [
      `CREATE TABLE ticket_notifications (
        id TEXT PRIMARY KEY,
        purchase_id TEXT NOT NULL,
        event_id TEXT,
        dedupe_key TEXT NOT NULL UNIQUE,
        kind TEXT NOT NULL CHECK (kind IN ('confirmation', 'reminder')),
        destination TEXT NOT NULL,
        subject TEXT NOT NULL,
        content_markdown TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('queued', 'processing', 'sent', 'failed', 'suppressed')),
        attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
        provider_message_id TEXT,
        failure_detail TEXT NOT NULL DEFAULT '',
        scheduled_for TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        sent_at TEXT
      ) STRICT`,
      `CREATE INDEX idx_ticket_notifications_status
       ON ticket_notifications(status, scheduled_for, id)`,
      `CREATE INDEX idx_ticket_notifications_purchase
       ON ticket_notifications(purchase_id, kind, event_id)`,
      `UPDATE scheduler_state
       SET next_due_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+1 hour'),
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE singleton = 1`,
    ],
  },
  {
    version: 24,
    statements: [`ALTER TABLE events ADD COLUMN reminder_sent_at TEXT`],
  },
  {
    version: 25,
    statements: [
      `CREATE TABLE IF NOT EXISTS polls (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        multiple_choice INTEGER NOT NULL DEFAULT 0,
        expires_at TEXT NOT NULL DEFAULT '',
        archived_at TEXT NOT NULL DEFAULT '',
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT`,
      `CREATE TABLE IF NOT EXISTS poll_options (
        id TEXT PRIMARY KEY,
        poll_id TEXT NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
        label TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0
      ) STRICT`,
      `CREATE TABLE IF NOT EXISTS poll_responses (
        poll_id TEXT NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
        profile_id TEXT NOT NULL,
        option_ids TEXT NOT NULL,
        profile_name TEXT NOT NULL DEFAULT '',
        responded_at TEXT NOT NULL,
        PRIMARY KEY (poll_id, profile_id)
      ) STRICT`,
      `CREATE INDEX idx_poll_options_poll ON poll_options(poll_id, sort_order, id)`,
      `CREATE INDEX idx_poll_responses_poll ON poll_responses(poll_id, profile_id)`,
    ],
  },
  {
    version: 26,
    statements: [
      `CREATE TABLE IF NOT EXISTS auditions (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL,
        phone TEXT NOT NULL DEFAULT '',
        voice_part TEXT NOT NULL DEFAULT '',
        experience TEXT NOT NULL DEFAULT '',
        availability_notes TEXT NOT NULL DEFAULT '',
        admin_notes TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'scheduled', 'completed', 'cancelled', 'no_show')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT`,
      `CREATE TABLE IF NOT EXISTS audition_slots (
        id TEXT PRIMARY KEY,
        audition_id TEXT NOT NULL REFERENCES auditions(id) ON DELETE CASCADE,
        starts_at TEXT NOT NULL,
        ends_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      ) STRICT`,
      `CREATE INDEX idx_audition_slots_audition ON audition_slots(audition_id, starts_at)`,
      `CREATE INDEX idx_auditions_email ON auditions(email)`,
      `CREATE INDEX idx_auditions_status ON auditions(status)`,
    ],
  },
  {
    version: 27,
    statements: [
      `CREATE TABLE IF NOT EXISTS patrons (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL,
        total_donated_cents INTEGER NOT NULL DEFAULT 0 CHECK (total_donated_cents >= 0),
        donation_count INTEGER NOT NULL DEFAULT 0 CHECK (donation_count >= 0),
        first_donated_at TEXT NOT NULL,
        last_donated_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT`,
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_patrons_email ON patrons(email)`,
      `CREATE TABLE IF NOT EXISTS donations (
        id TEXT PRIMARY KEY,
        checkout_request_id TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'refunded')),
        amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
        tribute_type TEXT NOT NULL DEFAULT 'none' CHECK (tribute_type IN ('honor', 'memory', 'anonymous', 'none')),
        tribute_name TEXT NOT NULL DEFAULT '',
        tribute_notify_email TEXT NOT NULL DEFAULT '',
        anonymous INTEGER NOT NULL DEFAULT 0 CHECK (anonymous IN (0, 1)),
        marketing_consent INTEGER NOT NULL DEFAULT 0 CHECK (marketing_consent IN (0, 1)),
        buyer_name TEXT NOT NULL,
        buyer_email TEXT NOT NULL,
        patron_id TEXT,
        provider_session_id TEXT NOT NULL UNIQUE,
        provider_payment_id TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        refunded_at TEXT,
        FOREIGN KEY (patron_id) REFERENCES patrons(id)
      ) STRICT`,
      `CREATE INDEX IF NOT EXISTS idx_donations_created ON donations(created_at DESC, id DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_donations_patron ON donations(patron_id, created_at DESC)`,
    ],
  },
  {
    version: 28,
    statements: [
      `CREATE TABLE IF NOT EXISTS seasons (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        starts_at TEXT NOT NULL,
        ends_at TEXT NOT NULL,
        dues_amount_cents INTEGER NOT NULL CHECK (dues_amount_cents >= 0),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT`,
      `CREATE INDEX IF NOT EXISTS idx_seasons_created ON seasons(created_at DESC, id DESC)`,
      `CREATE TABLE IF NOT EXISTS dues (
        id TEXT PRIMARY KEY,
        season_id TEXT NOT NULL,
        profile_id TEXT NOT NULL,
        amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
        provider_session_id TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'refunded')),
        paid_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (season_id) REFERENCES seasons(id),
        UNIQUE (season_id, profile_id)
      ) STRICT`,
      `CREATE INDEX IF NOT EXISTS idx_dues_season ON dues(season_id, created_at DESC, id DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_dues_profile ON dues(profile_id, season_id)`,
    ],
  },
  {
    version: 29,
    statements: [
      `CREATE TABLE IF NOT EXISTS setup_state (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        organization_id TEXT NOT NULL UNIQUE,
        organization_name TEXT NOT NULL DEFAULT '',
        completed_steps TEXT NOT NULL DEFAULT '[]',
        current_step TEXT,
        launched INTEGER NOT NULL DEFAULT 0 CHECK (launched IN (0, 1)),
        module_config TEXT NOT NULL DEFAULT '{}',
        theme_config TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT`,
    ],
  },
  {
    version: 30,
    statements: [
      `ALTER TABLE organization_metadata ADD COLUMN audition_settings_json TEXT NOT NULL
       DEFAULT '{"enabled":true,"defaultPerformanceId":null,"confirmationMessage":"Thank you for your interest. We will be in touch soon.","adminNotifyEnabled":false,"adminNotifyUsers":[],"slots":[]}'`,
      "ALTER TABLE auditions ADD COLUMN performance_id TEXT",
      "ALTER TABLE auditions ADD COLUMN scheduled_time_slot TEXT",
      "ALTER TABLE auditions ADD COLUMN requested_slots_json TEXT NOT NULL DEFAULT '[]'",
      "CREATE INDEX IF NOT EXISTS idx_auditions_performance ON auditions(performance_id, status, created_at)",
    ],
  },
  {
    version: 31,
    statements: [
      `CREATE TABLE audition_notifications (
        id TEXT PRIMARY KEY,
        audition_id TEXT NOT NULL REFERENCES auditions(id) ON DELETE CASCADE,
        dedupe_key TEXT NOT NULL UNIQUE,
        kind TEXT NOT NULL CHECK (kind IN ('inquiry_confirmation', 'scheduled_confirmation', 'admin_alert')),
        destination TEXT NOT NULL,
        recipient_name TEXT NOT NULL,
        subject TEXT NOT NULL,
        content_markdown TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('queued', 'processing', 'sent', 'failed', 'suppressed')),
        attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
        provider_message_id TEXT,
        failure_detail TEXT NOT NULL DEFAULT '',
        scheduled_for TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        sent_at TEXT
      ) STRICT`,
      `CREATE INDEX idx_audition_notifications_status
       ON audition_notifications(status, scheduled_for, id)`,
      `CREATE INDEX idx_audition_notifications_audition
       ON audition_notifications(audition_id, kind, destination)`,
    ],
  },
  {
    version: 32,
    statements: [
      `CREATE TABLE organization_exports (
        id TEXT PRIMARY KEY,
        format TEXT NOT NULL CHECK (format = 'json'),
        status TEXT NOT NULL CHECK (status IN ('queued', 'processing', 'completed', 'failed')),
        actor_user_id TEXT NOT NULL,
        request_id TEXT NOT NULL,
        archive_key TEXT,
        byte_count INTEGER,
        checksum_sha256 TEXT,
        error_code TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        completed_at TEXT
      ) STRICT`,
      `CREATE INDEX idx_organization_exports_status
       ON organization_exports(status, created_at DESC, id DESC)`,
    ],
  },
  {
    version: 33,
    statements: [
      "ALTER TABLE organization_exports ADD COLUMN actor_type TEXT NOT NULL DEFAULT 'organization_member'",
    ],
  },
  {
    version: 34,
    statements: [
      `CREATE TABLE IF NOT EXISTS donation_expirations (
        donation_id TEXT PRIMARY KEY REFERENCES donations(id) ON DELETE CASCADE,
        stripe_event_id TEXT NOT NULL UNIQUE,
        expired_at TEXT NOT NULL
      ) STRICT`,
      `CREATE INDEX IF NOT EXISTS idx_donation_expirations_expired_at
       ON donation_expirations(expired_at, donation_id)`,
    ],
  },
  {
    apply: (sql) => {
      const seasonColumns = new Set(
        [...sql.exec<{ readonly name: string }>("PRAGMA table_info(seasons)")].map(
          ({ name }) => name,
        ),
      );
      if (!seasonColumns.has("is_active")) {
        sql.exec(
          "ALTER TABLE seasons ADD COLUMN is_active INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0, 1))",
        );
      }

      const duesColumns = new Set(
        [...sql.exec<{ readonly name: string }>("PRAGMA table_info(dues)")].map(({ name }) => name),
      );
      if (!duesColumns.has("provider_session_id")) {
        sql.exec("ALTER TABLE dues ADD COLUMN provider_session_id TEXT NOT NULL DEFAULT ''");
      }
    },
    statements: [],
    version: 35,
  },
  {
    version: 36,
    statements: [
      `ALTER TABLE organization_metadata ADD COLUMN donation_settings_json TEXT NOT NULL
       DEFAULT '{"buttonText":"Support our Music","description":"Your contribution helps us keep the music playing and supports our mission in the community.","levels":[{"id":"level-1","label":"Friend","amountCents":2500,"benefit":"Mention in program"},{"id":"level-2","label":"Supporter","amountCents":5000,"benefit":"Mention in program"},{"id":"level-3","label":"Patron","amountCents":10000,"benefit":"Priority seating"},{"id":"level-4","label":"Benefactor","amountCents":25000,"benefit":"Invitation to VIP reception"}]}'`,
    ],
  },
  {
    version: 37,
    statements: [
      `ALTER TABLE organization_metadata ADD COLUMN transaction_fee_settings_json TEXT NOT NULL
       DEFAULT '{"fixedCents":30,"passFeeToDonor":false,"percentage":2.9}'`,
    ],
  },
  {
    version: 38,
    statements: [
      "ALTER TABLE donations ADD COLUMN fee_cents INTEGER NOT NULL DEFAULT 0 CHECK (fee_cents >= 0)",
      "ALTER TABLE dues ADD COLUMN fee_cents INTEGER NOT NULL DEFAULT 0 CHECK (fee_cents >= 0)",
    ],
  },
  {
    version: 39,
    statements: [
      `ALTER TABLE organization_metadata ADD COLUMN ticket_confirmation_settings_json TEXT NOT NULL
       DEFAULT '{"successMessage":"Your purchase has been successfully processed.","pendingMessage":"We could not load the full ticket details yet. Your purchase may still be processing. Please refresh this page in a moment, or contact the box office if this continues.","willCallInstructions":"A confirmation email has been sent with a link back to this page. Your tickets will be held at Will Call on show day. Please bring a photo ID matching the buyer’s name.","qrCodeInstructions":"Print or screenshot this entire page and bring it with you. We also sent a confirmation email with a link back to this page."}'`,
    ],
  },
  {
    version: 40,
    statements: [
      `CREATE TABLE IF NOT EXISTS stripe_connect_accounts (
        organization_id TEXT PRIMARY KEY,
        account_id TEXT NOT NULL UNIQUE,
        details_submitted INTEGER NOT NULL DEFAULT 0 CHECK (details_submitted IN (0, 1)),
        charges_enabled INTEGER NOT NULL DEFAULT 0 CHECK (charges_enabled IN (0, 1)),
        payouts_enabled INTEGER NOT NULL DEFAULT 0 CHECK (payouts_enabled IN (0, 1)),
        requirements_due_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT`,
    ],
  },
  {
    version: 41,
    apply: seedSupportedSystemCommunicationTemplates,
    statements: [],
  },
  {
    version: 42,
    apply: seedRsvpSystemCommunicationTemplates,
    statements: [],
  },
  {
    version: 43,
    apply: seedPlayerSystemCommunicationTemplates,
    statements: [],
  },
  {
    version: 44,
    apply: seedTicketSystemCommunicationTemplates,
    statements: [],
  },
  {
    version: 45,
    statements: [
      "ALTER TABLE dues ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'online' CHECK (payment_method IN ('cash', 'online'))",
    ],
  },
  {
    version: 46,
    apply: seedAuditionSystemCommunicationTemplates,
    statements: [],
  },
  {
    version: 47,
    statements: [
      "DROP INDEX IF EXISTS idx_audition_notifications_status",
      "DROP INDEX IF EXISTS idx_audition_notifications_audition",
      "ALTER TABLE audition_notifications RENAME TO audition_notifications_before_reminders",
      `CREATE TABLE audition_notifications (
        id TEXT PRIMARY KEY,
        audition_id TEXT NOT NULL REFERENCES auditions(id) ON DELETE CASCADE,
        dedupe_key TEXT NOT NULL UNIQUE,
        kind TEXT NOT NULL CHECK (kind IN ('inquiry_confirmation', 'scheduled_confirmation', 'audition_reminder', 'admin_alert')),
        destination TEXT NOT NULL,
        recipient_name TEXT NOT NULL,
        subject TEXT NOT NULL,
        content_markdown TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('queued', 'processing', 'sent', 'failed', 'suppressed')),
        attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
        provider_message_id TEXT,
        failure_detail TEXT NOT NULL DEFAULT '',
        scheduled_for TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        sent_at TEXT
      ) STRICT`,
      `INSERT INTO audition_notifications
        (id, audition_id, dedupe_key, kind, destination, recipient_name, subject,
         content_markdown, status, attempts, provider_message_id, failure_detail,
         scheduled_for, created_at, updated_at, sent_at)
       SELECT id, audition_id, dedupe_key, kind, destination, recipient_name, subject,
         content_markdown, status, attempts, provider_message_id, failure_detail,
         scheduled_for, created_at, updated_at, sent_at
       FROM audition_notifications_before_reminders`,
      "DROP TABLE audition_notifications_before_reminders",
      `CREATE INDEX idx_audition_notifications_status
       ON audition_notifications(status, scheduled_for, id)`,
      `CREATE INDEX idx_audition_notifications_audition
       ON audition_notifications(audition_id, kind, destination)`,
    ],
  },
  {
    version: 48,
    apply: seedAuditionSystemCommunicationTemplates,
    statements: [],
  },
  {
    version: 49,
    apply: seedAuditionSystemCommunicationTemplates,
    statements: [],
  },
  {
    version: 50,
    statements: [
      "ALTER TABLE organization_metadata ADD COLUMN music_publisher_search_template TEXT NOT NULL DEFAULT ''",
    ],
  },
  {
    version: 51,
    statements: [
      "ALTER TABLE profiles ADD COLUMN status_is_manual INTEGER NOT NULL DEFAULT 0 CHECK (status_is_manual IN (0, 1))",
      "ALTER TABLE profiles ADD COLUMN status_changed_at TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE profiles ADD COLUMN status_change_reason TEXT NOT NULL DEFAULT ''",
      "UPDATE profiles SET status_changed_at = created_at, status_change_reason = 'Initial status' WHERE status_changed_at = ''",
      `CREATE TABLE profile_status_history (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL,
        previous_status TEXT NOT NULL CHECK (previous_status IN ('Active', 'Idle', 'Inactive')),
        new_status TEXT NOT NULL CHECK (new_status IN ('Active', 'Idle', 'Inactive')),
        trigger_type TEXT NOT NULL,
        trigger_id TEXT NOT NULL DEFAULT '',
        reason TEXT NOT NULL,
        actor_type TEXT NOT NULL,
        actor_id TEXT NOT NULL DEFAULT '',
        occurred_at TEXT NOT NULL
      ) STRICT`,
      `CREATE INDEX idx_profile_status_history_profile
       ON profile_status_history(profile_id, occurred_at DESC, id DESC)`,
      `CREATE TABLE event_rsvp_history (
        id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL,
        profile_id TEXT NOT NULL,
        previous_rsvp TEXT NOT NULL CHECK (previous_rsvp IN ('Yes', 'No', 'Pending')),
        new_rsvp TEXT NOT NULL CHECK (new_rsvp IN ('Yes', 'No', 'Pending')),
        reason TEXT NOT NULL,
        automatic INTEGER NOT NULL DEFAULT 0 CHECK (automatic IN (0, 1)),
        actor_type TEXT NOT NULL,
        actor_id TEXT NOT NULL DEFAULT '',
        occurred_at TEXT NOT NULL
      ) STRICT`,
      `CREATE INDEX idx_event_rsvp_history_event_profile
       ON event_rsvp_history(event_id, profile_id, occurred_at DESC, id DESC)`,
      `CREATE INDEX idx_event_rsvp_history_profile
       ON event_rsvp_history(profile_id, occurred_at DESC, id DESC)`,
    ],
  },
  {
    version: 52,
    statements: [
      "ALTER TABLE events ADD COLUMN is_canceled INTEGER NOT NULL DEFAULT 0 CHECK (is_canceled IN (0, 1))",
      `CREATE INDEX idx_events_active_calendar
      ON events(is_archived, is_canceled, starts_at)`,
    ],
  },
  {
    version: 53,
    statements: [
      `ALTER TABLE organization_metadata ADD COLUMN payment_activation_json TEXT NOT NULL
       DEFAULT '{"tickets":false,"donations":false,"dues":false}'`,
      "ALTER TABLE dues ADD COLUMN provider_payment_id TEXT NOT NULL DEFAULT ''",
      `CREATE TABLE payment_attempts (
        id TEXT PRIMARY KEY,
        payment_type TEXT NOT NULL CHECK (payment_type IN ('ticket', 'bundle', 'donation', 'dues', 'unknown')),
        resource_id TEXT NOT NULL,
        checkout_request_id TEXT NOT NULL,
        provider_session_id TEXT NOT NULL UNIQUE,
        provider_payment_id TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'expired', 'refunded')),
        amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        expired_at TEXT,
        refunded_at TEXT
      ) STRICT`,
      `CREATE INDEX payment_attempts_resource
       ON payment_attempts(payment_type, resource_id, created_at DESC)`,
      `CREATE TABLE dues_expirations (
        dues_id TEXT PRIMARY KEY,
        stripe_event_id TEXT NOT NULL UNIQUE,
        expired_at TEXT NOT NULL
      ) STRICT`,
      `CREATE TABLE payment_disputes (
        id TEXT PRIMARY KEY,
        provider_dispute_id TEXT NOT NULL UNIQUE,
        provider_payment_id TEXT NOT NULL,
        payment_type TEXT NOT NULL,
        status TEXT NOT NULL,
        reason TEXT NOT NULL DEFAULT '',
        amount_cents INTEGER NOT NULL DEFAULT 0 CHECK (amount_cents >= 0),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT`,
      `CREATE INDEX payment_disputes_payment
       ON payment_disputes(provider_payment_id, created_at DESC)`,
      `CREATE TABLE payment_notifications (
        id TEXT PRIMARY KEY,
        payment_type TEXT NOT NULL CHECK (payment_type IN ('donation', 'dues')),
        resource_id TEXT NOT NULL,
        dedupe_key TEXT NOT NULL UNIQUE,
        destination TEXT NOT NULL,
        recipient_name TEXT NOT NULL,
        subject TEXT NOT NULL,
        content_markdown TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('queued', 'processing', 'sent', 'failed', 'suppressed')),
        attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
        provider_message_id TEXT,
        failure_detail TEXT NOT NULL DEFAULT '',
        scheduled_for TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        sent_at TEXT
      ) STRICT`,
      `CREATE INDEX payment_notifications_status
       ON payment_notifications(status, scheduled_for, created_at)`,
    ],
  },
  {
    version: 54,
    statements: ["ALTER TABLE dues ADD COLUMN payer_email TEXT NOT NULL DEFAULT ''"],
  },
  {
    version: 55,
    apply: seedPaymentSystemCommunicationTemplates,
    statements: [],
  },
  {
    version: 56,
    statements: ["ALTER TABLE payment_attempts ADD COLUMN refund_requested_at TEXT"],
  },
  {
    version: 57,
    apply: seedScheduledEventSystemCommunicationTemplates,
    statements: [
      "ALTER TABLE events ADD COLUMN rsvp_follow_up_mode TEXT NOT NULL DEFAULT 'inherit' CHECK (rsvp_follow_up_mode IN ('inherit', 'enabled', 'disabled'))",
      "ALTER TABLE events ADD COLUMN rsvp_follow_up_lead_hours INTEGER CHECK (rsvp_follow_up_lead_hours IS NULL OR (rsvp_follow_up_lead_hours >= 1 AND rsvp_follow_up_lead_hours <= 720))",
    ],
  },
  {
    version: 58,
    statements: [
      "ALTER TABLE ticket_purchases ADD COLUMN scan_credential_nonce TEXT",
      "ALTER TABLE ticket_purchases ADD COLUMN scan_credential_issued_at INTEGER",
      "ALTER TABLE ticket_purchases ADD COLUMN scan_credential_expires_at INTEGER",
      "ALTER TABLE ticket_scan_events ADD COLUMN credential_nonce TEXT",
    ],
  },
  {
    version: 59,
    statements: [
      "ALTER TABLE job_ledger ADD COLUMN retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count >= 0)",
      "ALTER TABLE job_ledger ADD COLUMN terminal_at TEXT",
      "ALTER TABLE job_ledger ADD COLUMN last_error_code TEXT NOT NULL DEFAULT ''",
    ],
  },
  {
    version: 60,
    statements: [
      "ALTER TABLE organization_metadata ADD COLUMN practice_player_link_lifetime_days INTEGER NOT NULL DEFAULT 180 CHECK (practice_player_link_lifetime_days >= 1 AND practice_player_link_lifetime_days <= 3650)",
      `CREATE TABLE practice_player_links (
        event_id TEXT PRIMARY KEY,
        nonce TEXT NOT NULL UNIQUE,
        issued_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT`,
      "CREATE INDEX idx_practice_player_links_expiry ON practice_player_links(expires_at, event_id)",
    ],
  },
  {
    version: 61,
    statements: [
      "ALTER TABLE profiles ADD COLUMN last_bounce_at TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE profiles ADD COLUMN bounce_reason TEXT NOT NULL DEFAULT ''",
    ],
  },
  {
    version: 62,
    statements: [
      "ALTER TABLE communication_deliveries ADD COLUMN provider_status TEXT CHECK (provider_status IS NULL OR provider_status IN ('accepted', 'delivered', 'deferred', 'bounced', 'failed', 'rejected', 'complained'))",
      "ALTER TABLE communication_deliveries ADD COLUMN provider_event_id TEXT",
      "ALTER TABLE communication_deliveries ADD COLUMN provider_event_at TEXT",
      "ALTER TABLE communication_deliveries ADD COLUMN provider_reason TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE communication_deliveries ADD COLUMN provider_smtp_status_code TEXT",
      "ALTER TABLE communication_deliveries ADD COLUMN provider_smtp_enhanced_status_code TEXT",
      "ALTER TABLE ticket_notifications ADD COLUMN provider_status TEXT CHECK (provider_status IS NULL OR provider_status IN ('accepted', 'delivered', 'deferred', 'bounced', 'failed', 'rejected', 'complained'))",
      "ALTER TABLE ticket_notifications ADD COLUMN provider_event_id TEXT",
      "ALTER TABLE ticket_notifications ADD COLUMN provider_event_at TEXT",
      "ALTER TABLE ticket_notifications ADD COLUMN provider_reason TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE ticket_notifications ADD COLUMN provider_smtp_status_code TEXT",
      "ALTER TABLE ticket_notifications ADD COLUMN provider_smtp_enhanced_status_code TEXT",
      "ALTER TABLE audition_notifications ADD COLUMN provider_status TEXT CHECK (provider_status IS NULL OR provider_status IN ('accepted', 'delivered', 'deferred', 'bounced', 'failed', 'rejected', 'complained'))",
      "ALTER TABLE audition_notifications ADD COLUMN provider_event_id TEXT",
      "ALTER TABLE audition_notifications ADD COLUMN provider_event_at TEXT",
      "ALTER TABLE audition_notifications ADD COLUMN provider_reason TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE audition_notifications ADD COLUMN provider_smtp_status_code TEXT",
      "ALTER TABLE audition_notifications ADD COLUMN provider_smtp_enhanced_status_code TEXT",
      "ALTER TABLE payment_notifications ADD COLUMN provider_status TEXT CHECK (provider_status IS NULL OR provider_status IN ('accepted', 'delivered', 'deferred', 'bounced', 'failed', 'rejected', 'complained'))",
      "ALTER TABLE payment_notifications ADD COLUMN provider_event_id TEXT",
      "ALTER TABLE payment_notifications ADD COLUMN provider_event_at TEXT",
      "ALTER TABLE payment_notifications ADD COLUMN provider_reason TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE payment_notifications ADD COLUMN provider_smtp_status_code TEXT",
      "ALTER TABLE payment_notifications ADD COLUMN provider_smtp_enhanced_status_code TEXT",
      "UPDATE communication_deliveries SET provider_status = 'accepted' WHERE provider_message_id IS NOT NULL",
      "UPDATE ticket_notifications SET provider_status = 'accepted' WHERE provider_message_id IS NOT NULL",
      "UPDATE audition_notifications SET provider_status = 'accepted' WHERE provider_message_id IS NOT NULL",
      "UPDATE payment_notifications SET provider_status = 'accepted' WHERE provider_message_id IS NOT NULL",
      "CREATE INDEX idx_communication_deliveries_provider_message ON communication_deliveries(provider_message_id) WHERE provider_message_id IS NOT NULL",
      "CREATE INDEX idx_ticket_notifications_provider_message ON ticket_notifications(provider_message_id) WHERE provider_message_id IS NOT NULL",
      "CREATE INDEX idx_audition_notifications_provider_message ON audition_notifications(provider_message_id) WHERE provider_message_id IS NOT NULL",
      "CREATE INDEX idx_payment_notifications_provider_message ON payment_notifications(provider_message_id) WHERE provider_message_id IS NOT NULL",
    ],
  },
  {
    version: 63,
    statements: [
      "ALTER TABLE profiles ADD COLUMN provider_email_suppressed INTEGER NOT NULL DEFAULT 0 CHECK (provider_email_suppressed IN (0, 1))",
      "ALTER TABLE profiles ADD COLUMN provider_email_suppressed_at TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE profiles ADD COLUMN provider_email_suppressed_reason TEXT NOT NULL DEFAULT ''",
      `CREATE TABLE public_rate_limit_buckets (
        bucket_key TEXT PRIMARY KEY,
        window_started_at INTEGER NOT NULL,
        request_count INTEGER NOT NULL CHECK (request_count >= 0)
      ) STRICT`,
      "CREATE INDEX idx_public_rate_limit_buckets_window ON public_rate_limit_buckets(window_started_at)",
    ],
  },
  {
    version: 64,
    statements: [
      "ALTER TABLE event_rosters ADD COLUMN folder_returned_at TEXT",
      "UPDATE event_rosters SET folder_returned = 0 WHERE folder_number = '' AND folder_returned = 1",
      "UPDATE event_rosters SET folder_returned_at = updated_at WHERE folder_number <> '' AND folder_returned = 1 AND folder_returned_at IS NULL",
    ],
  },
  {
    version: 65,
    statements: [
      "ALTER TABLE communication_messages ADD COLUMN dedupe_key TEXT",
      "CREATE UNIQUE INDEX idx_communication_messages_dedupe ON communication_messages(dedupe_key) WHERE dedupe_key IS NOT NULL",
    ],
  },
  {
    apply: (sql) => {
      const rows = [
        ...sql.exec<{ readonly createdAt: string; readonly id: string }>(
          "SELECT id, created_at AS createdAt FROM polls WHERE expires_at = ''",
        ),
      ];
      for (const row of rows) {
        const createdAt = new Date(row.createdAt);
        const baseDate = Number.isNaN(createdAt.getTime()) ? new Date() : createdAt;
        sql.exec(
          "UPDATE polls SET expires_at = ? WHERE id = ? AND expires_at = ''",
          defaultPollExpirationAt(baseDate),
          row.id,
        );
      }
    },
    statements: [],
    version: 66,
  },
  {
    version: 67,
    statements: [
      `CREATE INDEX IF NOT EXISTS idx_polls_archive
       ON polls(archived_at, expires_at, created_at DESC, id)`,
    ],
  },
  {
    version: 68,
    statements: [
      "ALTER TABLE ticket_purchases ADD COLUMN discount_code_id TEXT",
      "ALTER TABLE ticket_purchases ADD COLUMN discount_code TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE ticket_purchases ADD COLUMN discount_type TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE ticket_purchases ADD COLUMN discount_value INTEGER NOT NULL DEFAULT 0 CHECK (discount_value >= 0)",
      "ALTER TABLE ticket_purchases ADD COLUMN original_unit_price_cents INTEGER NOT NULL DEFAULT 0 CHECK (original_unit_price_cents >= 0)",
      "ALTER TABLE ticket_purchases ADD COLUMN original_subtotal_cents INTEGER NOT NULL DEFAULT 0 CHECK (original_subtotal_cents >= 0)",
      "ALTER TABLE ticket_purchases ADD COLUMN discount_amount_cents INTEGER NOT NULL DEFAULT 0 CHECK (discount_amount_cents >= 0)",
      "ALTER TABLE ticket_purchases ADD COLUMN discounted_subtotal_cents INTEGER NOT NULL DEFAULT 0 CHECK (discounted_subtotal_cents >= 0)",
      `CREATE TABLE discount_codes (
        id TEXT PRIMARY KEY,
        normalized_code TEXT NOT NULL UNIQUE,
        display_code TEXT NOT NULL,
        item_type TEXT NOT NULL CHECK (item_type IN ('performance', 'bundle')),
        event_id TEXT,
        bundle_id TEXT,
        discount_type TEXT NOT NULL CHECK (discount_type IN ('fixed', 'percentage')),
        discount_value INTEGER NOT NULL CHECK (discount_value >= 0),
        redemption_limit INTEGER CHECK (redemption_limit IS NULL OR redemption_limit > 0),
        active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
        first_redeemed_at TEXT,
        deactivated_at TEXT,
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        CHECK (
          (item_type = 'performance' AND event_id IS NOT NULL AND bundle_id IS NULL) OR
          (item_type = 'bundle' AND event_id IS NULL AND bundle_id IS NOT NULL)
        )
      ) STRICT`,
      `CREATE INDEX idx_discount_codes_item
       ON discount_codes(item_type, event_id, bundle_id, active, updated_at DESC, id)`,
      `CREATE TABLE discount_code_redemptions (
        id TEXT PRIMARY KEY,
        discount_code_id TEXT NOT NULL,
        checkout_request_id TEXT NOT NULL UNIQUE,
        purchase_id TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL CHECK (status IN ('pending', 'confirmed', 'released')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        confirmed_at TEXT,
        released_at TEXT
      ) STRICT`,
      `CREATE INDEX idx_discount_code_redemptions_code_status
       ON discount_code_redemptions(discount_code_id, status, created_at, id)`,
      `CREATE INDEX idx_discount_code_redemptions_purchase
       ON discount_code_redemptions(purchase_id, status)`,
      "CREATE INDEX idx_ticket_purchases_discount_code ON ticket_purchases(discount_code_id, status, created_at, id)",
    ],
  },
  {
    version: 69,
    statements: ["ALTER TABLE communication_messages ADD COLUMN canceled_at TEXT"],
  },
  {
    apply: (sql) => {
      refreshUnmodifiedSystemCommunicationTemplates(sql);
      refreshUnmodifiedPaymentMessageTemplates(sql);
    },
    statements: [],
    version: 70,
  },
  {
    version: 71,
    statements: [
      `CREATE TABLE IF NOT EXISTS organization_email_settings (
        organization_id TEXT PRIMARY KEY,
        from_name TEXT,
        reply_to_email TEXT,
        custom_domain TEXT,
        custom_domain_status TEXT NOT NULL DEFAULT 'none' CHECK (custom_domain_status IN ('none', 'pending', 'active', 'degraded')),
        dns_records_json TEXT NOT NULL DEFAULT '[]',
        verified_at TEXT,
        last_checked_at TEXT,
        updated_at TEXT NOT NULL
      ) STRICT`,
    ],
  },
  {
    version: 72,
    statements: [
      "ALTER TABLE donations ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'stripe'",
      "ALTER TABLE donations ADD COLUMN payment_reference TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE donations ADD COLUMN thank_you_sent_at TEXT",
    ],
  },
  {
    apply: (sql) => {
      // The runner executes apply() before statements, so the new column must be
      // added here before the backfill queries it.
      sql.exec("ALTER TABLE events ADD COLUMN rsvp_deadline_date TEXT");
      const metadata = sql
        .exec<{
          readonly [column: string]: SqlStorageValue;
          readonly configuration: string;
          readonly timezone: string;
        }>(
          "SELECT roster_configuration_json AS configuration, timezone FROM organization_metadata LIMIT 1",
        )
        .toArray()
        .at(0);
      if (!metadata) return;
      // Legacy configurations still carry the removed RSVP Expiry lead-time rule; read it
      // directly so each Organization keeps the deadlines its members already saw.
      const legacyConfigurationSchema = z
        .object({
          rsvpExpiryEnabled: z.boolean(),
          rsvpExpiryLeadDays: z.number().int().min(1),
        })
        .partial()
        .catch({});
      const legacy = legacyConfigurationSchema.parse(JSON.parse(metadata.configuration));
      const expiryEnabled = legacy.rsvpExpiryEnabled ?? true;
      const leadDays = legacy.rsvpExpiryLeadDays ?? 7;
      const performances = sql
        .exec<{ readonly id: string; readonly startsAt: string }>(
          `SELECT id, starts_at AS startsAt FROM events
           WHERE type = 'Performance' AND is_archived = 0 AND is_canceled = 0
             AND rsvp_deadline_date IS NULL`,
        )
        .toArray();
      for (const performance of performances) {
        const deadline = expiryEnabled
          ? calculateRsvpDeadline(
              { startsAt: performance.startsAt, type: "Performance" },
              leadDays,
              metadata.timezone,
            )
          : rsvpDeadlineFromDate(
              datePartInTimeZone(new Date(performance.startsAt), metadata.timezone),
              metadata.timezone,
            );
        if (!deadline) continue;
        sql.exec(
          "UPDATE events SET rsvp_deadline_date = ? WHERE id = ? AND rsvp_deadline_date IS NULL",
          deadline.deadlineDate,
          performance.id,
        );
      }
    },
    statements: [],
    version: 73,
  },
  {
    version: 74,
    statements: [
      "ALTER TABLE organization_metadata ADD COLUMN music_genres_json TEXT NOT NULL DEFAULT '[]'",
    ],
  },
  {
    version: 75,
    statements: ["ALTER TABLE organization_metadata ADD COLUMN logo_file_id TEXT"],
  },
  {
    version: 76,
    statements: [
      "ALTER TABLE organization_metadata ADD COLUMN music_default_page_size INTEGER NOT NULL DEFAULT 100",
    ],
  },
  {
    version: 77,
    statements: [
      "ALTER TABLE organization_metadata ADD COLUMN physical_address TEXT NOT NULL DEFAULT ''",
    ],
  },
  {
    version: 78,
    statements: [
      `CREATE TABLE IF NOT EXISTS contacts (
        id TEXT PRIMARY KEY,
        first_name TEXT,
        last_name TEXT,
        display_name TEXT,
        email TEXT,
        normalized_email TEXT,
        phone TEXT,
        normalized_phone TEXT,
        profile_id TEXT,
        source TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT`,
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_contacts_normalized_email
        ON contacts(normalized_email) WHERE normalized_email IS NOT NULL`,
      `CREATE INDEX IF NOT EXISTS idx_contacts_normalized_phone
        ON contacts(normalized_phone)`,
      `CREATE INDEX IF NOT EXISTS idx_contacts_profile_id
        ON contacts(profile_id)`,
      `CREATE INDEX IF NOT EXISTS idx_contacts_display_name
        ON contacts(display_name COLLATE NOCASE, id)`,
      `CREATE TABLE IF NOT EXISTS contact_communication_preferences (
        contact_id TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
        channel TEXT NOT NULL CHECK (channel IN ('email', 'sms')),
        status TEXT NOT NULL CHECK (status IN ('unknown', 'subscribed', 'unsubscribed')),
        source TEXT,
        observed_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (contact_id, channel)
      ) STRICT`,
      `CREATE TABLE IF NOT EXISTS contact_lists (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT`,
      `CREATE INDEX IF NOT EXISTS idx_contact_lists_name
        ON contact_lists(name COLLATE NOCASE, id)`,
      `CREATE TABLE IF NOT EXISTS contact_list_memberships (
        contact_id TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
        list_id TEXT NOT NULL REFERENCES contact_lists(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        PRIMARY KEY (contact_id, list_id)
      ) STRICT`,
      `CREATE INDEX IF NOT EXISTS idx_contact_list_memberships_list
        ON contact_list_memberships(list_id, contact_id)`,
    ],
  },
  {
    version: 79,
    statements: [
      `CREATE TABLE IF NOT EXISTS contact_imports (
        id TEXT PRIMARY KEY,
        status TEXT NOT NULL CHECK (status IN ('staged', 'confirmed', 'processing', 'completed', 'failed', 'cancelled')),
        file_name TEXT NOT NULL DEFAULT '',
        byte_count INTEGER NOT NULL DEFAULT 0 CHECK (byte_count >= 0),
        headers_json TEXT NOT NULL DEFAULT '[]',
        mapping_json TEXT NOT NULL DEFAULT '[]',
        list_ids_json TEXT NOT NULL DEFAULT '[]',
        idempotency_key TEXT NOT NULL UNIQUE,
        actor_user_id TEXT NOT NULL DEFAULT '',
        request_id TEXT NOT NULL DEFAULT '',
        row_count INTEGER NOT NULL DEFAULT 0 CHECK (row_count >= 0),
        processed_rows INTEGER NOT NULL DEFAULT 0 CHECK (processed_rows >= 0),
        contacts_created INTEGER NOT NULL DEFAULT 0 CHECK (contacts_created >= 0),
        contacts_updated INTEGER NOT NULL DEFAULT 0 CHECK (contacts_updated >= 0),
        existing_matches INTEGER NOT NULL DEFAULT 0 CHECK (existing_matches >= 0),
        in_file_duplicates INTEGER NOT NULL DEFAULT 0 CHECK (in_file_duplicates >= 0),
        invalid_rows INTEGER NOT NULL DEFAULT 0 CHECK (invalid_rows >= 0),
        suppressed_preserved INTEGER NOT NULL DEFAULT 0 CHECK (suppressed_preserved >= 0),
        memberships_added INTEGER NOT NULL DEFAULT 0 CHECK (memberships_added >= 0),
        error_code TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        confirmed_at TEXT,
        completed_at TEXT
      ) STRICT`,
      `CREATE TABLE IF NOT EXISTS contact_import_rows (
        import_id TEXT NOT NULL REFERENCES contact_imports(id) ON DELETE CASCADE,
        row_index INTEGER NOT NULL CHECK (row_index >= 0),
        row_number INTEGER NOT NULL CHECK (row_number >= 0),
        cells_json TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'error', 'skipped')),
        error TEXT NOT NULL DEFAULT '',
        contact_id TEXT,
        dedupe_key TEXT,
        PRIMARY KEY (import_id, row_index)
      ) STRICT`,
      `CREATE INDEX IF NOT EXISTS idx_contact_import_rows_pending
        ON contact_import_rows(import_id, status, row_index)`,
    ],
  },
  {
    version: 80,
    statements: [
      // Expand/contract recipient identity: nullable JSON subject column keeps
      // every pre-subject delivery row readable (NULL adapts to the legacy
      // profile subject carried by profile_id). Rollback drops the column;
      // the profile_id carrier remains the source of truth for old rows.
      "ALTER TABLE communication_deliveries ADD COLUMN recipient_subject_json TEXT",
    ],
  },
  {
    version: 81,
    statements: [
      // Phase 8 commerce → Contact identity: nullable contact_id links paid
      // ticket purchases and donations to a Contact without touching the
      // buyer name/email snapshot columns, which remain transaction history.
      // Rollback drops the columns; snapshots stay intact so commerce reads
      // keep working. Contact deletion nulls these links explicitly in
      // deleteContactInStore because SQLite foreign_keys enforcement is off;
      // the REFERENCES clause documents intent for tooling.
      "ALTER TABLE ticket_purchases ADD COLUMN contact_id TEXT REFERENCES contacts(id) ON DELETE SET NULL",
      "ALTER TABLE donations ADD COLUMN contact_id TEXT REFERENCES contacts(id) ON DELETE SET NULL",
      `CREATE INDEX IF NOT EXISTS idx_ticket_purchases_contact_id
        ON ticket_purchases(contact_id)`,
      `CREATE INDEX IF NOT EXISTS idx_donations_contact_id
        ON donations(contact_id)`,
    ],
  },
  {
    version: 82,
    statements: [
      // Phase 10 unified Contact detail view: the per-contact activity lookup
      // counts linked commerce rows (already indexed) and reads the most
      // recent sent email delivery addressed to the Contact's ID carrier.
      // Rollback drops the index; the detail query keeps working as a
      // bounded scan because every filter stays Organization-scoped.
      `CREATE INDEX IF NOT EXISTS idx_communication_deliveries_profile
        ON communication_deliveries(profile_id, channel, status)`,
    ],
  },
  {
    version: 83,
    statements: [
      `CREATE TABLE IF NOT EXISTS prepared_roster_invite_enrollments (
        enrollment_id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL UNIQUE,
        user_id TEXT NOT NULL,
        display_name TEXT NOT NULL,
        voice_part TEXT NOT NULL,
        phone TEXT,
        show_in_directory INTEGER NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('prepared', 'committed', 'canceled')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT`,
    ],
  },
  {
    version: 84,
    statements: [
      "ALTER TABLE profiles ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1))",
      `CREATE INDEX IF NOT EXISTS idx_profiles_hidden ON profiles(hidden)`,
    ],
  },
  {
    version: 85,
    statements: [
      // Accounts v2 Connected Account Migration:
      // Add Accounts v2 capability, responsibility, and sync tracking columns.
      // Reset any stale or incomplete legacy test accounts so they re-onboard fresh via Accounts v2.
      `ALTER TABLE stripe_connect_accounts ADD COLUMN card_payments_status TEXT NOT NULL DEFAULT 'inactive'`,
      `ALTER TABLE stripe_connect_accounts ADD COLUMN payouts_status TEXT NOT NULL DEFAULT 'inactive'`,
      `ALTER TABLE stripe_connect_accounts ADD COLUMN dashboard_type TEXT NOT NULL DEFAULT 'full'`,
      `ALTER TABLE stripe_connect_accounts ADD COLUMN fees_collector TEXT NOT NULL DEFAULT 'stripe'`,
      `ALTER TABLE stripe_connect_accounts ADD COLUMN losses_collector TEXT NOT NULL DEFAULT 'stripe'`,
      `ALTER TABLE stripe_connect_accounts ADD COLUMN last_synced_at TEXT`,
      `ALTER TABLE stripe_connect_accounts ADD COLUMN status TEXT NOT NULL DEFAULT 'not_started'`,
      `DELETE FROM stripe_connect_accounts WHERE details_submitted = 0 OR charges_enabled = 0`,
    ],
  },
  {
    version: 86,
    statements: [
      `ALTER TABLE events ADD COLUMN set_list_default_transition_seconds INTEGER NOT NULL DEFAULT 0 CHECK (set_list_default_transition_seconds >= 0)`,
    ],
  },
  {
    version: 87,
    statements: [
      "ALTER TABLE ticket_purchases ADD COLUMN expires_at TEXT",
      "CREATE INDEX IF NOT EXISTS idx_ticket_purchases_expires_at ON ticket_purchases(expires_at, status)",
      "ALTER TABLE donations ADD COLUMN expires_at TEXT",
      "CREATE INDEX IF NOT EXISTS idx_donations_expires_at ON donations(expires_at, status)",
    ],
  },
  {
    version: 88,
    apply: seedTicketSystemCommunicationTemplates,
    // This adds only system-template rows; deployed Workers retain the current notification schema.
    statements: [],
  },
  {
    apply: refreshUnmodifiedDonationConfirmationTemplate,
    // Refreshes old built-in receipt copy, including rows timestamped by v70, without replacing edits.
    statements: [],
    version: 89,
  },
  {
    apply: refreshUnmodifiedBundleTicketCommunicationTemplates,
    statements: [],
    version: 90,
  },
  {
    apply: refreshUnmodifiedTicketRefundTemplates,
    // Clarifies the refund details link while preserving customized system templates.
    statements: [],
    version: 91,
  },
  {
    version: 92,
    statements: [
      "DROP INDEX IF EXISTS idx_ticket_notifications_status",
      "DROP INDEX IF EXISTS idx_ticket_notifications_purchase",
      "DROP INDEX IF EXISTS idx_ticket_notifications_provider_message",
      "ALTER TABLE ticket_notifications RENAME TO ticket_notifications_before_refund_kind",
      `CREATE TABLE ticket_notifications (
        id TEXT PRIMARY KEY,
        purchase_id TEXT NOT NULL,
        event_id TEXT,
        dedupe_key TEXT NOT NULL UNIQUE,
        kind TEXT NOT NULL CHECK (kind IN ('confirmation', 'reminder', 'refund')),
        destination TEXT NOT NULL,
        subject TEXT NOT NULL,
        content_markdown TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('queued', 'processing', 'sent', 'failed', 'suppressed')),
        attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
        provider_message_id TEXT,
        failure_detail TEXT NOT NULL DEFAULT '',
        scheduled_for TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        sent_at TEXT,
        provider_status TEXT CHECK (provider_status IS NULL OR provider_status IN ('accepted', 'delivered', 'deferred', 'bounced', 'failed', 'rejected', 'complained')),
        provider_event_id TEXT,
        provider_event_at TEXT,
        provider_reason TEXT NOT NULL DEFAULT '',
        provider_smtp_status_code TEXT,
        provider_smtp_enhanced_status_code TEXT
      ) STRICT`,
      `INSERT INTO ticket_notifications
        (id, purchase_id, event_id, dedupe_key, kind, destination, subject,
         content_markdown, status, attempts, provider_message_id, failure_detail,
         scheduled_for, created_at, updated_at, sent_at, provider_status,
         provider_event_id, provider_event_at, provider_reason,
         provider_smtp_status_code, provider_smtp_enhanced_status_code)
       SELECT id, purchase_id, event_id, dedupe_key, kind, destination, subject,
         content_markdown, status, attempts, provider_message_id, failure_detail,
         scheduled_for, created_at, updated_at, sent_at, provider_status,
         provider_event_id, provider_event_at, provider_reason,
         provider_smtp_status_code, provider_smtp_enhanced_status_code
       FROM ticket_notifications_before_refund_kind`,
      "DROP TABLE ticket_notifications_before_refund_kind",
      `CREATE INDEX idx_ticket_notifications_status
       ON ticket_notifications(status, scheduled_for, id)`,
      `CREATE INDEX idx_ticket_notifications_purchase
       ON ticket_notifications(purchase_id, kind, event_id)`,
      `CREATE INDEX idx_ticket_notifications_provider_message
       ON ticket_notifications(provider_message_id) WHERE provider_message_id IS NOT NULL`,
    ],
  },
  {
    version: 93,
    statements: [
      "ALTER TABLE payment_attempts ADD COLUMN processor_fee_cents INTEGER",
      "ALTER TABLE payment_attempts ADD COLUMN provider_balance_transaction_id TEXT",
      "ALTER TABLE payment_attempts ADD COLUMN processor_fee_reconciled_at TEXT",
      "CREATE INDEX IF NOT EXISTS payment_attempts_provider_payment ON payment_attempts(provider_payment_id) WHERE provider_payment_id <> ''",
    ],
  },
  {
    version: 94,
    statements: [
      `CREATE INDEX IF NOT EXISTS payment_attempts_unreconciled_fee
       ON payment_attempts(provider_payment_id)
       WHERE status IN ('paid', 'refunded')
         AND processor_fee_cents IS NULL
         AND provider_payment_id <> ''
         AND provider_payment_id NOT LIKE 'fake_%'`,
    ],
  },
  {
    version: 95,
    statements: [
      `CREATE INDEX IF NOT EXISTS idx_job_ledger_job_id
       ON job_ledger(job_id)`,
    ],
  },
  {
    version: 96,
    statements: [
      `CREATE INDEX IF NOT EXISTS payment_attempts_stripe_reconciliation_page
       ON payment_attempts(created_at DESC, id DESC)
       WHERE payment_type IN ('ticket', 'bundle')
         AND provider_payment_id NOT LIKE 'fake_%'
         AND (provider_payment_id <> '' OR provider_session_id GLOB 'cs_*')
         AND amount_cents > 0`,
    ],
  },
  {
    version: 97,
    statements: [
      "ALTER TABLE ticket_notifications ADD COLUMN rendered_subject TEXT",
      "ALTER TABLE ticket_notifications ADD COLUMN rendered_content_markdown TEXT",
      "ALTER TABLE ticket_notifications ADD COLUMN rendered_at TEXT",
    ],
  },
  {
    version: 98,
    statements: [
      "ALTER TABLE organization_metadata ADD COLUMN nonprofit_enabled INTEGER NOT NULL DEFAULT 0",
      `CREATE TABLE IF NOT EXISTS organization_compliance_tasks (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        applicable INTEGER NOT NULL DEFAULT 1,
        recurrence_months INTEGER NOT NULL,
        next_due_date TEXT,
        last_completed_date TEXT,
        next_reminder_at TEXT,
        reminder_interval_days INTEGER NOT NULL DEFAULT 7,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS organization_compliance_completions (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES organization_compliance_tasks(id),
        cycle_due_date TEXT NOT NULL,
        completed_date TEXT NOT NULL,
        completed_by_user_id TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS organization_compliance_tasks_reminder_due
       ON organization_compliance_tasks(next_reminder_at)
       WHERE applicable = 1 AND next_reminder_at IS NOT NULL`,
    ],
  },
  {
    version: 99,
    statements: [
      // Latest completion per task, including insertion order for equal timestamps.
      `CREATE INDEX IF NOT EXISTS organization_compliance_completions_latest
       ON organization_compliance_completions(task_id, created_at)`,
    ],
  },
  {
    version: 100,
    statements: [
      // Attendance summaries count and join active rehearsals for one parent performance.
      `CREATE INDEX idx_events_active_rehearsals_parent
       ON events(parent_performance_id, is_archived, is_canceled, id)
       WHERE type = 'Rehearsal'`,
    ],
  },
  {
    version: 101,
    // The RSVP deadline column is introduced by migration 73's apply hook.
    apply: (sql) => {
      sql.exec(`CREATE INDEX idx_events_active_rsvp_deadline
       ON events(rsvp_deadline_date, starts_at, id)
       WHERE type = 'Performance' AND is_archived = 0 AND is_canceled = 0
         AND rsvp_deadline_date IS NOT NULL`);
    },
    statements: [],
  },
  {
    version: 102,
    statements: [
      "ALTER TABLE organization_metadata ADD COLUMN seating_templates_json TEXT NOT NULL DEFAULT '[]'",
    ],
  },
  {
    version: 103,
    statements: [
      "ALTER TABLE music_pieces ADD COLUMN score_file_ids_json TEXT NOT NULL DEFAULT '{}'",
    ],
  },
  {
    version: 104,
    statements: ["ALTER TABLE ticket_bundles ADD COLUMN public_graphic_file_id TEXT"],
  },
  {
    version: 105,
    statements: [
      "ALTER TABLE profiles ADD COLUMN merged_into_profile_id TEXT",
      `CREATE INDEX IF NOT EXISTS idx_profiles_unmerged_candidates
       ON profiles(hidden, merged_into_profile_id)
       WHERE hidden = 0 AND merged_into_profile_id IS NULL`,
      `CREATE TABLE IF NOT EXISTS profile_reconciliations (
        id TEXT PRIMARY KEY,
        source_profile_id TEXT NOT NULL,
        target_profile_id TEXT NOT NULL,
        membership_id TEXT NOT NULL,
        actor_user_id TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('prepared', 'completed', 'failed')),
        preview_revision TEXT NOT NULL,
        field_choices_json TEXT NOT NULL DEFAULT '{}',
        conflict_summary_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        completed_at TEXT
      ) STRICT`,
      `CREATE INDEX IF NOT EXISTS idx_profile_reconciliations_source
       ON profile_reconciliations(source_profile_id)`,
      `CREATE INDEX IF NOT EXISTS idx_profile_reconciliations_target
       ON profile_reconciliations(target_profile_id)`,
    ],
  },
  {
    version: 106,
    statements: [
      // Expand the compliance tracker into a generic organization catalog
      // (issue #120) without resetting IDs, dates, completions, or reminder
      // state. The rebuild preserves every existing row while adding
      // source/templateKey, description/reference, archived flag, and
      // responsible-assignee columns. Custom tasks use NULL kind/templateKey;
      // SQLite UNIQUE permits multiple NULLs, so builtin uniqueness is kept
      // while custom rows stay distinct by stable UUID. Rollback to v105
      // restores the previous table from the _before_catalog backup only if
      // the operator retains it; forward migration drops the backup after
      // copying, so rollback requires restoring from a snapshot.
      // Legacy rows may carry applicable values outside 0/1 (the v105 schema
      // had no CHECK); readers treat only 1 as applicable, so the copy clamps
      // anything else to 0. That keeps every existing read identical while
      // satisfying the new CHECK — without it the copy throws, the migration
      // rolls back, and the DO migration barrier fails on every request.
      "DROP INDEX IF EXISTS organization_compliance_tasks_reminder_due",
      "DROP INDEX IF EXISTS organization_compliance_completions_latest",
      "ALTER TABLE organization_compliance_tasks RENAME TO organization_compliance_tasks_before_catalog",
      `CREATE TABLE IF NOT EXISTS organization_compliance_tasks (
        id TEXT PRIMARY KEY,
        kind TEXT UNIQUE,
        template_key TEXT UNIQUE,
        source TEXT NOT NULL DEFAULT 'builtin' CHECK (source IN ('builtin', 'custom')),
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        reference_url TEXT,
        applicable INTEGER NOT NULL DEFAULT 1 CHECK (applicable IN (0, 1)),
        archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
        recurrence_months INTEGER NOT NULL,
        next_due_date TEXT,
        last_completed_date TEXT,
        next_reminder_at TEXT,
        reminder_interval_days INTEGER NOT NULL DEFAULT 7,
        responsible_membership_id TEXT,
        responsible_user_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `INSERT INTO organization_compliance_tasks
        (id, kind, template_key, source, title, description, reference_url,
         applicable, archived, recurrence_months, next_due_date,
         last_completed_date, next_reminder_at, reminder_interval_days,
         responsible_membership_id, responsible_user_id, created_at, updated_at)
        SELECT id, kind, kind, 'builtin', title, '', NULL,
          CASE WHEN applicable = 1 THEN 1 ELSE 0 END, 0, recurrence_months, next_due_date,
          last_completed_date, next_reminder_at, reminder_interval_days,
          NULL, NULL, created_at, updated_at
        FROM organization_compliance_tasks_before_catalog`,
      // Rebuild completions before dropping the tasks backup: renaming tasks above
      // caused completions' foreign key to follow the rename and reference
      // organization_compliance_tasks_before_catalog. Dropping the backup while
      // completions still references it violates SQLite foreign key constraints
      // whenever completions exist. Rebuilding completions first retargets its
      // foreign key to the new catalog table and drops the completions backup,
      // leaving zero foreign references pointing at tasks_before_catalog.
      "ALTER TABLE organization_compliance_completions RENAME TO organization_compliance_completions_before_catalog",
      `CREATE TABLE IF NOT EXISTS organization_compliance_completions (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES organization_compliance_tasks(id),
        cycle_due_date TEXT NOT NULL,
        completed_date TEXT NOT NULL,
        completed_by_user_id TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `INSERT INTO organization_compliance_completions
        (id, task_id, cycle_due_date, completed_date, completed_by_user_id, created_at)
       SELECT id, task_id, cycle_due_date, completed_date, completed_by_user_id, created_at
       FROM organization_compliance_completions_before_catalog`,
      "DROP TABLE organization_compliance_completions_before_catalog",
      "DROP TABLE organization_compliance_tasks_before_catalog",
      `CREATE INDEX IF NOT EXISTS organization_compliance_completions_latest
       ON organization_compliance_completions(task_id, created_at)`,
      // Recurring scheduler lookup filters applicable + archived + due date;
      // the partial index keeps the weekly scan selective and excludes
      // historical archived rows.
      `CREATE INDEX IF NOT EXISTS organization_compliance_tasks_reminder_due
       ON organization_compliance_tasks(next_reminder_at)
       WHERE applicable = 1 AND archived = 0 AND next_reminder_at IS NOT NULL`,
      // Scheduler due scan (applicable, not archived, dated) runs on every
      // alarm; the partial index bounds it to schedulable rows only.
      `CREATE INDEX IF NOT EXISTS organization_compliance_tasks_active_due
       ON organization_compliance_tasks(next_due_date, next_reminder_at)
       WHERE applicable = 1 AND archived = 0 AND next_due_date IS NOT NULL`,
    ],
  },
  {
    version: 107,
    statements: [],
    // Backfill the Ohio unclaimed-funds built-in for Organizations that
    // enabled nonprofit tracking before it existed (issue #132). Idempotent
    // INSERT OR IGNORE inside the migration transaction: only the missing
    // fourth row is inserted, with a future October 31 suggestion and no
    // reminder armed, so there is no notification blast. Never-enabled and
    // currently-disabled Organizations are skipped.
    apply: (sql) => {
      backfillMissingBuiltinTasks({ sql }, new Date().toISOString());
    },
  },
  {
    version: 108,
    statements: [
      // Singer-owned automated event-reminder preferences (issue #126).
      // Existing and new profiles default to enabled, preserving today's
      // delivery behavior; opt-outs are stored per profile afterwards.
      `ALTER TABLE profiles ADD COLUMN receive_rehearsal_reminders INTEGER NOT NULL DEFAULT 1
       CHECK (receive_rehearsal_reminders IN (0, 1))`,
      `ALTER TABLE profiles ADD COLUMN receive_performance_reminders INTEGER NOT NULL DEFAULT 1
       CHECK (receive_performance_reminders IN (0, 1))`,
      `ALTER TABLE profiles ADD COLUMN receive_other_event_reminders INTEGER NOT NULL DEFAULT 1
       CHECK (receive_other_event_reminders IN (0, 1))`,
    ],
  },
  {
    version: 109,
    statements: [
      // Typed provenance for automated event reminders (issue #126): lets the
      // pre-delivery suppression recheck distinguish queued automatic event
      // reminders (with their event type) from manual event communications,
      // which also carry an eventId. NULL for every other message.
      `ALTER TABLE communication_messages ADD COLUMN automation_json TEXT`,
    ],
  },
  {
    version: 110,
    statements: [
      // Per-Organization Durable Object runaway-work circuit breaker (issue #121).
      // Durably tracks alarm loop backoff and dispatch failures across DO evictions.
      `ALTER TABLE scheduler_state ADD COLUMN circuit_state TEXT NOT NULL DEFAULT 'closed'
       CHECK (circuit_state IN ('closed', 'open', 'half_open'))`,
      `ALTER TABLE scheduler_state ADD COLUMN consecutive_full_batches INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE scheduler_state ADD COLUMN consecutive_dispatch_failures INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE scheduler_state ADD COLUMN trip_count INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE scheduler_state ADD COLUMN opened_at TEXT`,
      `ALTER TABLE scheduler_state ADD COLUMN resume_at TEXT`,
      `ALTER TABLE scheduler_state ADD COLUMN last_trip_reason TEXT`,
    ],
  },
  {
    apply: (sql) => {
      // Other Events support with staffing goals and audience configuration (issue #127).
      // The RSVP deadline column was introduced by migration 73's apply hook, so statement-only
      // mock runners do not have it in plain statements. Recreating events table runs in apply()
      // where table info is introspected safely.
      const cols = sql.exec<{ readonly name: string }>("PRAGMA table_info(events)").toArray();
      const hasDeadline = cols.some((col) => col.name === "rsvp_deadline_date");
      if (!hasDeadline) {
        sql.exec("ALTER TABLE events ADD COLUMN rsvp_deadline_date TEXT");
      }
      sql.exec(`CREATE TABLE events_new (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        type TEXT NOT NULL CHECK (type IN ('Performance', 'Rehearsal', 'Other')),
        starts_at TEXT NOT NULL,
        duration_minutes INTEGER,
        call_time TEXT NOT NULL DEFAULT '',
        location TEXT NOT NULL DEFAULT '',
        venue_id TEXT,
        parent_performance_id TEXT,
        details TEXT NOT NULL DEFAULT '',
        set_list_json TEXT NOT NULL DEFAULT '[]',
        set_list_approved INTEGER NOT NULL DEFAULT 0 CHECK (set_list_approved IN (0, 1)),
        set_list_default_transition_seconds INTEGER NOT NULL DEFAULT 0 CHECK (set_list_default_transition_seconds >= 0),
        is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
        is_canceled INTEGER NOT NULL DEFAULT 0 CHECK (is_canceled IN (0, 1)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        public_details TEXT NOT NULL DEFAULT '',
        public_graphic_file_id TEXT,
        publish_on_website INTEGER NOT NULL DEFAULT 0 CHECK (publish_on_website IN (0, 1)),
        is_ticketing_enabled INTEGER NOT NULL DEFAULT 0 CHECK (is_ticketing_enabled IN (0, 1)),
        advance_price_cents INTEGER NOT NULL DEFAULT 0 CHECK (advance_price_cents >= 0),
        day_of_price_cents INTEGER NOT NULL DEFAULT 0 CHECK (day_of_price_cents >= 0),
        ticket_capacity INTEGER CHECK (ticket_capacity IS NULL OR ticket_capacity > 0),
        doors_open_time TEXT NOT NULL DEFAULT '',
        reminder_sent_at TEXT,
        rsvp_follow_up_mode TEXT NOT NULL DEFAULT 'inherit' CHECK (rsvp_follow_up_mode IN ('inherit', 'enabled', 'disabled')),
        rsvp_follow_up_lead_hours INTEGER CHECK (rsvp_follow_up_lead_hours IS NULL OR (rsvp_follow_up_lead_hours >= 1 AND rsvp_follow_up_lead_hours <= 720)),
        rsvp_deadline_date TEXT,
        other_event_rsvp_mode TEXT NOT NULL DEFAULT 'off' CHECK (other_event_rsvp_mode IN ('off', 'optional', 'response_requested')),
        other_event_staffing_goal INTEGER CHECK (other_event_staffing_goal IS NULL OR (other_event_staffing_goal >= 1 AND other_event_staffing_goal <= 10000)),
        other_event_audience_json TEXT NOT NULL DEFAULT '{"type":"everyone","voiceParts":[],"profileIds":[]}'
      ) STRICT`);
      sql.exec(`INSERT INTO events_new (
        id, title, type, starts_at, duration_minutes, call_time, location, venue_id,
        parent_performance_id, details, set_list_json, set_list_approved,
        set_list_default_transition_seconds, is_archived, is_canceled, created_at, updated_at,
        public_details, public_graphic_file_id, publish_on_website, is_ticketing_enabled,
        advance_price_cents, day_of_price_cents, ticket_capacity, doors_open_time,
        reminder_sent_at, rsvp_follow_up_mode, rsvp_follow_up_lead_hours, rsvp_deadline_date,
        other_event_rsvp_mode, other_event_staffing_goal, other_event_audience_json
      )
      SELECT
        id, title, type, starts_at, duration_minutes, call_time, location, venue_id,
        parent_performance_id, details, set_list_json, set_list_approved,
        set_list_default_transition_seconds, is_archived, is_canceled, created_at, updated_at,
        public_details, public_graphic_file_id, publish_on_website, is_ticketing_enabled,
        advance_price_cents, day_of_price_cents, ticket_capacity, doors_open_time,
        reminder_sent_at, rsvp_follow_up_mode, rsvp_follow_up_lead_hours, rsvp_deadline_date,
        'off', NULL, '{"type":"everyone","voiceParts":[],"profileIds":[]}'
      FROM events`);
      sql.exec("DROP TABLE events");
      sql.exec("ALTER TABLE events_new RENAME TO events");
      sql.exec("CREATE INDEX IF NOT EXISTS idx_events_calendar ON events(is_archived, starts_at)");
      sql.exec(
        "CREATE INDEX IF NOT EXISTS idx_events_public_website ON events(publish_on_website, is_archived, type, starts_at DESC, id DESC)",
      );
      sql.exec(
        "CREATE INDEX IF NOT EXISTS idx_events_active_calendar ON events(is_archived, is_canceled, starts_at)",
      );
      sql.exec(
        "CREATE INDEX IF NOT EXISTS idx_events_active_rehearsals_parent ON events(parent_performance_id, is_archived, is_canceled, id) WHERE parent_performance_id IS NOT NULL",
      );
      sql.exec(
        "CREATE INDEX IF NOT EXISTS idx_events_active_rsvp_deadline ON events(rsvp_deadline_date, starts_at, id) WHERE rsvp_deadline_date IS NOT NULL",
      );
      seedScheduledEventSystemCommunicationTemplates(sql);
    },
    statements: [],
    version: 111,
  },
  {
    version: 112,
    statements: [
      "ALTER TABLE music_pieces ADD COLUMN movement_order_json TEXT NOT NULL DEFAULT '[]'",
      `CREATE TRIGGER music_movement_order_after_delete AFTER DELETE ON music_pieces BEGIN
        UPDATE music_pieces SET movement_order_json = (
          SELECT json_group_array(value) FROM json_each(movement_order_json) WHERE value <> OLD.id
        ) WHERE id = OLD.parent_id;
      END`,
      `CREATE TRIGGER music_movement_order_after_reparent AFTER UPDATE OF parent_id ON music_pieces
       WHEN OLD.parent_id IS NOT NEW.parent_id BEGIN
        UPDATE music_pieces SET movement_order_json = (
          SELECT json_group_array(value) FROM json_each(movement_order_json) WHERE value <> OLD.id
        ) WHERE id = OLD.parent_id;
      END`,
    ],
  },
  {
    version: 113,
    statements: [
      `CREATE TABLE ticket_url_names (
        kind TEXT NOT NULL CHECK (kind IN ('performance', 'bundle')),
        resource_id TEXT NOT NULL,
        slug TEXT NOT NULL,
        base TEXT NOT NULL,
        suffix INTEGER NOT NULL CHECK (suffix >= 1),
        PRIMARY KEY (kind, resource_id),
        UNIQUE (kind, slug),
        UNIQUE (kind, base, suffix)
      ) STRICT`,
    ],
    apply(sql) {
      for (const row of sql
        .exec<{ id: string; title: string }>(
          "SELECT id, title FROM events WHERE type = 'Performance' ORDER BY created_at, id",
        )
        .toArray())
        ensureTicketSlug(sql, "performance", row.id, row.title);
      for (const row of sql
        .exec<{ id: string; title: string }>(
          "SELECT id, title FROM ticket_bundles ORDER BY created_at, id",
        )
        .toArray())
        ensureTicketSlug(sql, "bundle", row.id, row.title);
    },
  },
  {
    version: 114,
    supersedes: [113],
    statements: [],
    apply(sql) {
      // v113's hook ran before its CREATE TABLE statement. Populated stores could not
      // apply it; empty stores could. Recover both states without changing v113.
      sql.exec(`CREATE TABLE IF NOT EXISTS ticket_url_names (
        kind TEXT NOT NULL CHECK (kind IN ('performance', 'bundle')),
        resource_id TEXT NOT NULL,
        slug TEXT NOT NULL,
        base TEXT NOT NULL,
        suffix INTEGER NOT NULL CHECK (suffix >= 1),
        PRIMARY KEY (kind, resource_id),
        UNIQUE (kind, slug),
        UNIQUE (kind, base, suffix)
      ) STRICT`);
      for (const row of sql
        .exec<{ id: string; title: string }>(
          "SELECT id, title FROM events WHERE type = 'Performance' ORDER BY created_at, id",
        )
        .toArray())
        ensureTicketSlug(sql, "performance", row.id, row.title);
      for (const row of sql
        .exec<{ id: string; title: string }>(
          "SELECT id, title FROM ticket_bundles ORDER BY created_at, id",
        )
        .toArray())
        ensureTicketSlug(sql, "bundle", row.id, row.title);
    },
  },
  {
    version: 115,
    statements: [
      "ALTER TABLE public_website_settings ADD COLUMN footer_text TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE public_website_settings ADD COLUMN footer_embeds_json TEXT NOT NULL DEFAULT '[]'",
    ],
  },
  {
    version: 116,
    statements: [
      "ALTER TABLE public_website_settings ADD COLUMN hero_position_x REAL NOT NULL DEFAULT 50 CHECK (hero_position_x BETWEEN 0 AND 100)",
      "ALTER TABLE public_website_settings ADD COLUMN hero_position_y REAL NOT NULL DEFAULT 50 CHECK (hero_position_y BETWEEN 0 AND 100)",
    ],
  },
  {
    version: 117,
    statements: [
      "ALTER TABLE public_website_settings ADD COLUMN page_labels_json TEXT NOT NULL DEFAULT '{}'",
    ],
  },
  {
    version: 118,
    statements: [
      "UPDATE events SET publish_on_website = 1 WHERE type = 'Performance' AND is_ticketing_enabled = 1 AND publish_on_website = 0",
    ],
  },
  {
    version: 119,
    statements: [
      "ALTER TABLE scheduler_state ADD COLUMN fee_reconciliation_cursor TEXT NOT NULL DEFAULT ''",
    ],
  },
  {
    version: 120,
    statements: [
      "ALTER TABLE private_files ADD COLUMN r2_version TEXT",
      `CREATE TABLE audio_loudness (
        file_id TEXT PRIMARY KEY REFERENCES private_files(id) ON DELETE CASCADE,
        piece_ids_json TEXT NOT NULL,
        content_version TEXT,
        analysis_version INTEGER NOT NULL DEFAULT 1,
        status TEXT NOT NULL CHECK (status IN ('pending','processing','ready','failed','unsupported')),
        claim_id TEXT, actor_id TEXT, lease_until INTEGER,
        integrated_lufs REAL, true_peak_dbtp REAL, reason_code TEXT,
        analyzed_at TEXT, decoder_name TEXT, decoder_version TEXT, meter_name TEXT, meter_version TEXT
      ) STRICT`,
      // Claim selection and progress polling use this status partition, never music JSON scans.
      "CREATE INDEX audio_loudness_status ON audio_loudness(status, file_id)",
      "CREATE TABLE audio_loudness_counts (status TEXT PRIMARY KEY, count INTEGER NOT NULL DEFAULT 0 CHECK (count >= 0)) STRICT",
      "INSERT INTO audio_loudness_counts(status) VALUES ('pending'),('processing'),('ready'),('failed'),('unsupported')",
      `CREATE TRIGGER audio_loudness_count_insert AFTER INSERT ON audio_loudness BEGIN
        UPDATE audio_loudness_counts SET count = count + 1 WHERE status = NEW.status;
      END`,
      `CREATE TRIGGER audio_loudness_count_delete AFTER DELETE ON audio_loudness BEGIN
        UPDATE audio_loudness_counts SET count = count - 1 WHERE status = OLD.status;
      END`,
      `CREATE TRIGGER audio_loudness_count_update AFTER UPDATE OF status ON audio_loudness WHEN NEW.status <> OLD.status BEGIN
        UPDATE audio_loudness_counts SET count = count - 1 WHERE status = OLD.status;
        UPDATE audio_loudness_counts SET count = count + 1 WHERE status = NEW.status;
      END`,
    ],
  },
  {
    version: 121,
    statements: [
      `CREATE TABLE music_track_import_sessions (
        id TEXT PRIMARY KEY,
        actor_user_id TEXT NOT NULL,
        client_batch_key TEXT NOT NULL,
        manifest_digest TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('active','partial','completed','cancel_requested','cleanup_pending','discarded','expired')),
        manifest_revision INTEGER NOT NULL DEFAULT 1 CHECK (manifest_revision >= 1),
        cleanup_round INTEGER NOT NULL DEFAULT 0 CHECK (cleanup_round >= 0),
        created_at TEXT NOT NULL,
        last_user_action_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        absolute_expires_at TEXT NOT NULL,
        closed_at TEXT,
        next_cleanup_due_at TEXT,
        last_failure_code TEXT
      ) STRICT`,
      // One batch key maps to at most one session per actor; replays resolve
      // to the same row instead of creating a duplicate import.
      `CREATE UNIQUE INDEX idx_music_import_sessions_actor_batch
        ON music_track_import_sessions(actor_user_id, client_batch_key)`,
      // "Resume import" lists only this actor's recoverable, nonexpired
      // sessions, newest first.
      `CREATE INDEX idx_music_import_sessions_actor_state
        ON music_track_import_sessions(actor_user_id, state, last_user_action_at DESC)`,
      // Hourly cleanup sweep finds sessions that need reclamation without
      // scanning finished history. Partial so tombstones stay out of the index.
      `CREATE INDEX idx_music_import_sessions_cleanup_due
        ON music_track_import_sessions(next_cleanup_due_at)
        WHERE state IN ('cancel_requested', 'cleanup_pending', 'expired')
          AND next_cleanup_due_at IS NOT NULL`,
      // Expiry sweep finds idle/absolute-expired live sessions. Partial so
      // terminal sessions are never indexed.
      `CREATE INDEX idx_music_import_sessions_expiry
        ON music_track_import_sessions(expires_at)
        WHERE state IN ('active', 'partial')`,
      `CREATE TABLE music_track_import_items (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES music_track_import_sessions(id) ON DELETE CASCADE,
        client_file_id TEXT NOT NULL,
        file_name TEXT NOT NULL,
        size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
        last_modified_ms INTEGER NOT NULL CHECK (last_modified_ms >= 0),
        sha256_hex TEXT NOT NULL,
        content_type TEXT NOT NULL,
        piece_id TEXT NOT NULL,
        part_key TEXT NOT NULL,
        duration_seconds INTEGER,
        status TEXT NOT NULL CHECK (status IN ('planned','uploading','uploaded','attached','upload_failed','attach_failed','conflict','cleanup_pending','reclaimed')),
        current_attempt_id TEXT,
        current_file_id TEXT,
        error_code TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (session_id, client_file_id)
      ) STRICT`,
      // Session-scoped item reads and per-status counts.
      `CREATE INDEX idx_music_import_items_session_status
        ON music_track_import_items(session_id, status)`,
      // Each upload attempt mints a fresh private file UUID that is also the
      // attempt primary key, so the attempt ledger and the file ledger can
      // never disagree about which object belongs to which session.
      `CREATE TABLE music_track_import_file_attempts (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES music_track_import_sessions(id) ON DELETE CASCADE,
        item_id TEXT NOT NULL REFERENCES music_track_import_items(id) ON DELETE CASCADE,
        attempt_number INTEGER NOT NULL CHECK (attempt_number >= 1),
        storage_key TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('reserved','uploading','ready','failed','cleanup_pending','reclaimed')),
        lease_expires_at TEXT,
        created_at TEXT NOT NULL,
        ready_at TEXT,
        cleanup_started_at TEXT,
        reclaimed_at TEXT,
        UNIQUE (item_id, attempt_number)
      ) STRICT`,
      // Session-scoped attempt reads and the cleanup eligibility scan.
      `CREATE INDEX idx_music_import_attempts_session_status
        ON music_track_import_file_attempts(session_id, status)`,
      // Exactly-once commit receipts: the same key + same payload returns the
      // original receipt; the same key + a different payload is a 409.
      `CREATE TABLE music_track_import_commit_receipts (
        session_id TEXT NOT NULL REFERENCES music_track_import_sessions(id) ON DELETE CASCADE,
        commit_key TEXT NOT NULL,
        manifest_revision INTEGER NOT NULL,
        assignments_hash TEXT NOT NULL,
        results_json TEXT NOT NULL,
        summary_json TEXT NOT NULL,
        committed_at TEXT NOT NULL,
        PRIMARY KEY (session_id, commit_key)
      ) STRICT`,
    ],
  },
  {
    version: 122,
    statements: [
      "ALTER TABLE profiles ADD COLUMN show_email_in_directory INTEGER NOT NULL DEFAULT 1 CHECK (show_email_in_directory IN (0, 1))",
      "ALTER TABLE profiles ADD COLUMN show_phone_in_directory INTEGER NOT NULL DEFAULT 1 CHECK (show_phone_in_directory IN (0, 1))",
    ],
  },
  {
    version: 123,
    statements: [
      "ALTER TABLE organization_metadata ADD COLUMN practice_loudness_target_lufs REAL NOT NULL DEFAULT -18 CHECK (practice_loudness_target_lufs >= -30 AND practice_loudness_target_lufs <= -10)",
    ],
  },
  {
    version: 124,
    statements: [
      `CREATE TABLE public_website_documents (
        id TEXT PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        file_id TEXT NOT NULL REFERENCES private_files(id),
        file_name TEXT NOT NULL,
        content_type TEXT NOT NULL CHECK (
          content_type IN (
            'application/pdf',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          )
        ),
        size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 5242880),
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT`,
      `CREATE INDEX idx_public_website_documents_order
        ON public_website_documents(sort_order, title COLLATE NOCASE, id)`,
      `CREATE INDEX idx_public_website_documents_file_id
        ON public_website_documents(file_id)`,
      `CREATE TABLE public_website_document_slugs (
        document_id TEXT PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        base TEXT NOT NULL,
        suffix INTEGER NOT NULL CHECK (suffix >= 1)
      ) STRICT`,
      `CREATE INDEX idx_public_website_document_slugs_base_suffix
        ON public_website_document_slugs(base, suffix DESC)`,
    ],
  },
  {
    version: 125,
    statements: [
      "ALTER TABLE donations ADD COLUMN selected_level_id TEXT",
      "ALTER TABLE donations ADD COLUMN selected_level_name TEXT",
      "ALTER TABLE donations ADD COLUMN includes_program_ad INTEGER NOT NULL DEFAULT 0 CHECK (includes_program_ad IN (0, 1))",
      "ALTER TABLE donations ADD COLUMN sponsor_name TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE donations ADD COLUMN artwork_file_id TEXT REFERENCES private_files(id)",
      "ALTER TABLE donations ADD COLUMN artwork_status TEXT NOT NULL DEFAULT 'not_applicable' CHECK (artwork_status IN ('not_applicable', 'not_received', 'received'))",
      "ALTER TABLE donations ADD COLUMN artwork_instructions TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE donations ADD COLUMN artwork_uploaded_at TEXT",
    ],
  },
  {
    version: 126,
    statements: [
      // Five-second attendance polling reads eligible Profiles in name/ID order.
      // The partial index excludes archived Profiles before the bounded list read.
      `CREATE INDEX idx_profiles_attendance_eligible
        ON profiles(display_name COLLATE NOCASE, id)
        WHERE hidden = 0 OR global_status != 'Inactive'`,
    ],
  },
  {
    version: 127,
    statements: [
      `ALTER TABLE prepared_roster_invite_enrollments
        ADD COLUMN profile_mode TEXT NOT NULL DEFAULT 'new'
        CHECK (profile_mode IN ('new', 'existing'))`,
      "ALTER TABLE prepared_roster_invite_enrollments ADD COLUMN verified_email TEXT",
      `CREATE TABLE roster_invite_profile_link_guards (
        profile_id TEXT PRIMARY KEY NOT NULL,
        created_at TEXT NOT NULL
      ) STRICT`,
      `CREATE TRIGGER prevent_roster_invite_guarded_profile_replace
        BEFORE INSERT ON profiles
        WHEN EXISTS (
          SELECT 1 FROM roster_invite_profile_link_guards
          WHERE profile_id = NEW.id
        )
        BEGIN
          SELECT RAISE(ABORT, 'Existing roster Profile cannot be replaced by invite enrollment');
        END`,
    ],
  },
  {
    version: 128,
    statements: [
      "ALTER TABLE communication_messages ADD COLUMN event_promotion_json TEXT",
      "ALTER TABLE communication_messages ADD COLUMN draft_revision INTEGER NOT NULL DEFAULT 1 CHECK (draft_revision > 0)",
      `ALTER TABLE ticket_purchases ADD COLUMN normalized_buyer_email TEXT
        GENERATED ALWAYS AS (lower(trim(buyer_email))) VIRTUAL`,
      `CREATE INDEX idx_ticket_purchases_event_buyer_email
        ON ticket_purchases(event_id, normalized_buyer_email, status)
        WHERE normalized_buyer_email IS NOT NULL`,
      `CREATE TABLE event_communication_links (
        event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
        message_id TEXT NOT NULL PRIMARY KEY REFERENCES communication_messages(id) ON DELETE CASCADE,
        announcement_kind TEXT NOT NULL CHECK (announcement_kind IN ('initial', 'follow_up')),
        parent_message_id TEXT REFERENCES communication_messages(id),
        operation_key TEXT,
        created_at TEXT NOT NULL,
        CHECK ((announcement_kind = 'initial' AND parent_message_id IS NULL) OR
               (announcement_kind = 'follow_up' AND parent_message_id IS NOT NULL))
      ) STRICT`,
      `CREATE UNIQUE INDEX idx_event_communication_initial
        ON event_communication_links(event_id)
        WHERE announcement_kind = 'initial'`,
      `CREATE UNIQUE INDEX idx_event_communication_operation
        ON event_communication_links(operation_key)
        WHERE operation_key IS NOT NULL`,
      `CREATE INDEX idx_event_communication_history
        ON event_communication_links(event_id, created_at DESC, message_id DESC)`,
    ],
  },
  {
    version: 129,
    statements: [
      "ALTER TABLE communication_messages ADD COLUMN queued_by_user_id TEXT",
      "ALTER TABLE communication_messages ADD COLUMN queued_by_name TEXT",
    ],
  },
  {
    version: 130,
    statements: [
      "ALTER TABLE public_website_settings ADD COLUMN pages_json TEXT",
      "ALTER TABLE public_website_settings ADD COLUMN draft_revision INTEGER NOT NULL DEFAULT 0 CHECK (draft_revision >= 0)",
    ],
  },
  {
    version: 131,
    statements: [
      "ALTER TABLE profiles ADD COLUMN receive_audition_notifications INTEGER NOT NULL DEFAULT 0 CHECK (receive_audition_notifications IN (0, 1))",
      "ALTER TABLE audition_notifications ADD COLUMN profile_id TEXT REFERENCES profiles(id) ON DELETE SET NULL",
      "ALTER TABLE organization_metadata ADD COLUMN inbox_start_at TEXT",
      "ALTER TABLE organization_metadata ADD COLUMN audition_cutover_completed_at TEXT",
      `CREATE TABLE IF NOT EXISTS notification_receipts (
        id TEXT PRIMARY KEY,
        recipient_profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK (kind IN ('audition', 'ticket_sale', 'donation')),
        source_key TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        destination_path TEXT,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        read_at TEXT
      ) STRICT`,
      `CREATE UNIQUE INDEX idx_notification_receipts_recipient_source
        ON notification_receipts(recipient_profile_id, source_key)`,
      `CREATE INDEX idx_notification_receipts_recipient_created
        ON notification_receipts(recipient_profile_id, created_at DESC, id DESC)`,
      `CREATE INDEX idx_notification_receipts_recipient_kind
        ON notification_receipts(recipient_profile_id, kind, created_at DESC, id DESC)`,
      `CREATE INDEX idx_notification_receipts_recipient_unread
        ON notification_receipts(recipient_profile_id, created_at DESC, id DESC)
        WHERE read_at IS NULL`,
      `CREATE INDEX idx_notification_receipts_expires_at
        ON notification_receipts(expires_at)`,
      `CREATE TABLE IF NOT EXISTS audition_migration_reviews (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL,
        reason TEXT NOT NULL CHECK (reason IN ('unmatched', 'ambiguous')),
        matched_profile_ids_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL
      ) STRICT`,
    ],
  },
  {
    version: 132,
    statements: [],
    apply: (sql) => {
      const now = new Date().toISOString();
      const meta = sql
        .exec<{
          readonly inboxStartAt: string | null;
          readonly auditionCutoverCompletedAt: string | null;
          readonly auditionSettingsJson: string | null;
        }>(
          "SELECT inbox_start_at AS inboxStartAt, audition_cutover_completed_at AS auditionCutoverCompletedAt, audition_settings_json AS auditionSettingsJson FROM organization_metadata LIMIT 1",
        )
        .toArray()
        .at(0);
      if (!meta) return;

      if (!meta.inboxStartAt) {
        sql.exec("UPDATE organization_metadata SET inbox_start_at = ?", now);
      }

      if (!meta.auditionCutoverCompletedAt) {
        const legacySettingsSchema = z
          .object({
            adminNotifyEnabled: z.boolean().optional(),
            adminNotifyUsers: z.array(z.string()).optional(),
          })
          .loose();
        let settings: z.infer<typeof legacySettingsSchema> | null = null;
        if (meta.auditionSettingsJson) {
          try {
            settings = legacySettingsSchema.parse(JSON.parse(meta.auditionSettingsJson));
          } catch {
            settings = null;
          }
        }
        if (
          settings?.adminNotifyEnabled &&
          Array.isArray(settings.adminNotifyUsers) &&
          settings.adminNotifyUsers.length > 0
        ) {
          const uniqueEmails = [
            ...new Set(
              settings.adminNotifyUsers.map((e) => e.trim().toLowerCase()).filter(Boolean),
            ),
          ];
          for (const email of uniqueEmails) {
            const matches = sql
              .exec<{ readonly profileId: string }>(
                `SELECT DISTINCT c.profile_id AS profileId
                 FROM contacts c
                 JOIN profiles p ON p.id = c.profile_id
                 WHERE lower(trim(c.email)) = ?`,
                email,
              )
              .toArray();
            if (matches.length === 1 && matches[0]) {
              sql.exec(
                "UPDATE profiles SET receive_audition_notifications = 1 WHERE id = ?",
                matches[0].profileId,
              );
            } else if (matches.length === 0) {
              sql.exec(
                "INSERT INTO audition_migration_reviews (id, email, reason, matched_profile_ids_json, created_at) VALUES (?, ?, 'unmatched', '[]', ?)",
                crypto.randomUUID(),
                email,
                now,
              );
            } else {
              sql.exec(
                "INSERT INTO audition_migration_reviews (id, email, reason, matched_profile_ids_json, created_at) VALUES (?, ?, 'ambiguous', ?, ?)",
                crypto.randomUUID(),
                email,
                JSON.stringify(matches.map((m) => m.profileId)),
                now,
              );
            }
          }
        }
        sql.exec("UPDATE organization_metadata SET audition_cutover_completed_at = ?", now);
      }
    },
  },
  {
    version: 133,
    statements: [
      `CREATE TABLE donation_publications (id TEXT PRIMARY KEY, name TEXT NOT NULL, current INTEGER NOT NULL DEFAULT 0, timezone TEXT NOT NULL, revision INTEGER NOT NULL, recognition_date TEXT, artwork_date TEXT)`,
      `CREATE UNIQUE INDEX donation_publication_current ON donation_publications(current) WHERE current = 1`,
      `CREATE TABLE donation_publication_revisions (publication_id TEXT NOT NULL REFERENCES donation_publications(id), revision INTEGER NOT NULL, effective_at TEXT NOT NULL, recognition_date TEXT, artwork_date TEXT, timezone TEXT NOT NULL, PRIMARY KEY(publication_id, revision))`,
      `CREATE TABLE donation_publication_facts (donation_id TEXT PRIMARY KEY REFERENCES donations(id), publication_id TEXT NOT NULL REFERENCES donation_publications(id), paid_at TEXT, captured_revision INTEGER NOT NULL)`,
      `CREATE INDEX donation_publication_facts_publication ON donation_publication_facts(publication_id, donation_id)`,
      `CREATE TABLE donation_artwork_submissions (donation_id TEXT NOT NULL REFERENCES donations(id), file_id TEXT NOT NULL, received_at TEXT NOT NULL, PRIMARY KEY(donation_id, file_id))`,
      `CREATE TABLE donation_publication_inclusions (donation_id TEXT PRIMARY KEY REFERENCES donations(id), publication_id TEXT REFERENCES donation_publications(id), revision INTEGER NOT NULL, artwork_file_id TEXT, recorded_at TEXT NOT NULL, actor_id TEXT NOT NULL)`,
    ],
  },
  {
    version: 134,
    apply: seedCheckoutReminderTemplates,
    statements: [
      `CREATE TABLE checkout_reminder_settings (id INTEGER PRIMARY KEY CHECK(id = 1), enabled INTEGER NOT NULL DEFAULT 1, enabled_since TEXT NOT NULL, generation INTEGER NOT NULL DEFAULT 0)`,
      `INSERT INTO checkout_reminder_settings(id, enabled_since) VALUES(1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`,
      `CREATE TABLE checkout_reminder_recipients (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, opted_out INTEGER NOT NULL DEFAULT 0, newest_attempt_id TEXT, newest_started_at TEXT, last_sent_at TEXT, claim_id TEXT)`,
      `CREATE TABLE checkout_reminders (id TEXT PRIMARY KEY, attempt_id TEXT NOT NULL UNIQUE, recipient_id TEXT NOT NULL REFERENCES checkout_reminder_recipients(id), kind TEXT NOT NULL CHECK(kind IN ('ticket','donation')), resource_id TEXT NOT NULL, choices_json TEXT NOT NULL, started_at TEXT NOT NULL, due_at TEXT NOT NULL, generation INTEGER NOT NULL, state TEXT NOT NULL DEFAULT 'scheduled', skip_reason TEXT, sent_at TEXT, terminal_at TEXT, cleanup_at TEXT, nonce TEXT NOT NULL, link_issued_at TEXT, link_expires_at TEXT, provider_message_id TEXT)`,
      `CREATE INDEX checkout_reminder_due ON checkout_reminders(due_at,id) WHERE state = 'scheduled'`,
      `CREATE INDEX checkout_reminder_cleanup ON checkout_reminders(cleanup_at,id) WHERE cleanup_at IS NOT NULL`,
      `CREATE INDEX checkout_reminder_history ON checkout_reminders(started_at DESC,id DESC)`,
      `CREATE INDEX checkout_reminder_recipient ON checkout_reminders(recipient_id,state)`,
      `CREATE TABLE checkout_reminder_performances (reminder_id TEXT NOT NULL REFERENCES checkout_reminders(id) ON DELETE CASCADE, performance_id TEXT NOT NULL, PRIMARY KEY(reminder_id,performance_id))`,
    ],
  },
  {
    version: 135,
    statements: [
      `CREATE INDEX IF NOT EXISTS checkout_reminder_generation ON checkout_reminders(generation,id) WHERE state IN ('scheduled','queued')`,
      `CREATE INDEX IF NOT EXISTS checkout_reminder_inflight ON checkout_reminders(link_issued_at,id) WHERE state = 'sending'`,
    ],
  },
  {
    version: 136,
    statements: [
      "ALTER TABLE checkout_reminder_recipients ADD COLUMN newest_attempt_order INTEGER NOT NULL DEFAULT 0",
    ],
  },
  {
    version: 137,
    statements: [
      "DROP INDEX IF EXISTS idx_notification_receipts_recipient_source",
      "DROP INDEX IF EXISTS idx_notification_receipts_recipient_created",
      "DROP INDEX IF EXISTS idx_notification_receipts_recipient_kind",
      "DROP INDEX IF EXISTS idx_notification_receipts_recipient_unread",
      "DROP INDEX IF EXISTS idx_notification_receipts_expires_at",
      "ALTER TABLE notification_receipts RENAME TO notification_receipts_before_expansion",
      `CREATE TABLE notification_receipts (
        id TEXT PRIMARY KEY,
        recipient_profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK (kind IN ('audition', 'ticket_sale', 'donation', 'rsvp_decline', 'compliance')),
        source_key TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        destination_path TEXT,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        read_at TEXT
      ) STRICT`,
      `INSERT INTO notification_receipts
        (id, recipient_profile_id, kind, source_key, title, body, destination_path, created_at, expires_at, read_at)
       SELECT id, recipient_profile_id, kind, source_key, title, body, destination_path, created_at, expires_at, read_at
       FROM notification_receipts_before_expansion`,
      "DROP TABLE notification_receipts_before_expansion",
      `CREATE UNIQUE INDEX idx_notification_receipts_recipient_source
        ON notification_receipts(recipient_profile_id, source_key)`,
      `CREATE INDEX idx_notification_receipts_recipient_created
        ON notification_receipts(recipient_profile_id, created_at DESC, id DESC)`,
      `CREATE INDEX idx_notification_receipts_recipient_kind
        ON notification_receipts(recipient_profile_id, kind, created_at DESC, id DESC)`,
      `CREATE INDEX idx_notification_receipts_recipient_unread
        ON notification_receipts(recipient_profile_id, created_at DESC, id DESC)
        WHERE read_at IS NULL`,
      `CREATE INDEX idx_notification_receipts_expires_at
        ON notification_receipts(expires_at)`,
    ],
  },
  {
    version: 138,
    statements: [
      "ALTER TABLE communication_deliveries ADD COLUMN delivery_job_id TEXT",
      // Claims, replay, and continuation seek one campaign/job partition rather than
      // scanning delivered history on every 50-recipient batch.
      `CREATE INDEX idx_communication_deliveries_batch
       ON communication_deliveries(message_id, delivery_job_id, status, id)`,
    ],
  },
  {
    version: 139,
    statements: [
      "ALTER TABLE public_website_settings ADD COLUMN google_ads_tag_id TEXT NOT NULL DEFAULT ''",
    ],
  },
  {
    version: 140,
    statements: [
      "ALTER TABLE public_website_settings ADD COLUMN google_ads_conversion_label TEXT NOT NULL DEFAULT ''",
    ],
  },
  {
    version: 141,
    statements: [
      // One-time repair. Normal refund/failure transitions maintain these source states.
      `UPDATE ticket_notifications SET status='suppressed',
         failure_detail='Order refunded before delivery',
         updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
       WHERE status IN ('queued','processing','failed') AND kind IN ('confirmation','reminder')
         AND purchase_id IN (SELECT id FROM ticket_purchases WHERE status='refunded')`,
      `UPDATE ticket_notifications SET status='failed',
         failure_detail='Delivery job failed. Review delivery details before retrying.',
         updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
       WHERE status IN ('queued','processing') AND EXISTS (
         SELECT 1 FROM job_ledger l WHERE l.idempotency_key=('ticket-notification:' || ticket_notifications.id)
           AND l.status='failed')`,
    ],
  },
  {
    version: 142,
    statements: [
      // Overview drafts and failure/delay partitions, sorted without reading sent history.
      `CREATE INDEX communication_overview_state ON communication_messages(status,updated_at DESC,id DESC) WHERE canceled_at IS NULL`,
      // Recent actual sends use original send timestamps, never provider-feedback updates.
      `CREATE INDEX communication_overview_sent ON communication_messages(COALESCE(sent_at,created_at) DESC,id DESC) WHERE status='Sent' AND canceled_at IS NULL`,
      `CREATE INDEX ticket_overview_sent ON ticket_notifications(COALESCE(sent_at,scheduled_for) DESC,id DESC) WHERE status='sent'`,
      // Provider failures retain a sent source record; these selective partitions power attention previews.
      `CREATE INDEX ticket_overview_issues ON ticket_notifications(COALESCE(provider_event_at,updated_at) DESC,id DESC) WHERE status='sent' AND provider_status IN ('bounced','failed','rejected','complained')`,
      `CREATE INDEX audition_overview_issues ON audition_notifications(COALESCE(provider_event_at,updated_at) DESC,id DESC) WHERE status='sent' AND provider_status IN ('bounced','failed','rejected','complained')`,
      `CREATE INDEX audition_overview_sent ON audition_notifications(COALESCE(sent_at,scheduled_for) DESC,id DESC) WHERE status='sent'`,
      // Checkout reminders lack a general state index; supports recent, failed and delayed partitions.
      `CREATE INDEX checkout_overview_state ON checkout_reminders(state,COALESCE(sent_at,due_at) DESC,id DESC) WHERE state IN ('sent','failed','sending')`,
      // Partial delivery problems are grouped using only the current failed partition.
      `CREATE INDEX communication_overview_failed_deliveries ON communication_deliveries(message_id,updated_at DESC) WHERE status='failed' OR provider_status IN ('bounced','failed','rejected','complained')`,
      // Restrict attention reads to scheduler kinds without indexing mutable claim/status fields.
      // Status-only job updates must retain their existing billed-write count for rollback compatibility.
      `CREATE INDEX communication_overview_jobs ON job_ledger(kind,job_id) WHERE kind IN ('attendance_report','event_reminder','rsvp_follow_up')`,
    ],
  },
  {
    apply: seedScheduledEventSystemCommunicationTemplates,
    statements: [],
    version: 143,
  },
  {
    version: 144,
    statements: [
      `CREATE TABLE ticket_wallet_passes (
        purchase_id TEXT PRIMARY KEY REFERENCES ticket_purchases(id) ON DELETE CASCADE,
        share_url TEXT,
        retry_after INTEGER
      ) STRICT`,
    ],
  },
  {
    version: 145,
    statements: [
      "ALTER TABLE communication_messages ADD COLUMN issues_reviewed_at TEXT",
      "ALTER TABLE communication_messages ADD COLUMN issues_reviewed_by TEXT",
    ],
  },
  {
    version: 146,
    statements: [
      `CREATE TABLE sponsor_upload_claims (
        file_id TEXT PRIMARY KEY,
        checkout_request_id TEXT NOT NULL,
        level_id TEXT NOT NULL,
        size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
        content_hash TEXT NOT NULL DEFAULT '',
        donation_id TEXT REFERENCES donations(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      ) STRICT`,
      `CREATE INDEX idx_sponsor_upload_claims_unclaimed
       ON sponsor_upload_claims(expires_at, checkout_request_id)
       WHERE donation_id IS NULL`,
    ],
  },
  {
    version: 147,
    statements: ["ALTER TABLE organization_metadata ADD COLUMN logo_verified_content_type TEXT"],
  },
  {
    version: 148,
    statements: [
      `CREATE INDEX IF NOT EXISTS idx_poll_responses_profile
       ON poll_responses(profile_id, responded_at DESC, poll_id)`,
    ],
  },
  {
    version: 149,
    statements: [
      "ALTER TABLE profiles ADD COLUMN receive_all_communications INTEGER NOT NULL DEFAULT 0 CHECK (receive_all_communications IN (0, 1))",
    ],
  },
  {
    version: 150,
    statements: [
      "ALTER TABLE private_files ADD COLUMN website_upload INTEGER NOT NULL DEFAULT 0 CHECK (website_upload IN (0, 1))",
    ],
  },
  {
    version: 151,
    statements: [
      "ALTER TABLE profiles ADD COLUMN accessible_seating_requested INTEGER NOT NULL DEFAULT 0 CHECK (accessible_seating_requested IN (0, 1))",
    ],
  },
  {
    version: 152,
    statements: [
      "ALTER TABLE practice_player_links ADD COLUMN share_slug TEXT",
      "ALTER TABLE practice_player_links ADD COLUMN share_code_digest TEXT",
      // A redemption must be a point lookup even when many performances share a title.
      `CREATE UNIQUE INDEX idx_practice_player_links_share_code
       ON practice_player_links(share_code_digest) WHERE share_code_digest IS NOT NULL`,
    ],
  },
  {
    version: 153,
    statements: [
      `CREATE TABLE ticket_event_wallet_passes (
        purchase_id TEXT NOT NULL REFERENCES ticket_purchases(id) ON DELETE CASCADE,
        event_id TEXT NOT NULL,
        share_url TEXT,
        retry_after INTEGER,
        PRIMARY KEY (purchase_id, event_id)
      ) STRICT`,
      `INSERT OR IGNORE INTO ticket_event_wallet_passes (purchase_id, event_id, share_url, retry_after)
       SELECT p.purchase_id, tp.event_id, p.share_url, p.retry_after
       FROM ticket_wallet_passes p
       JOIN ticket_purchases tp ON tp.id = p.purchase_id
       WHERE tp.bundle_id IS NULL AND tp.event_id IS NOT NULL AND tp.event_id != ''`,
    ],
  },
  {
    version: 154,
    statements: [
      // Public email ticket lookup queries paid purchases for a single normalized email.
      `CREATE INDEX idx_ticket_purchases_buyer_email_paid
       ON ticket_purchases(normalized_buyer_email, created_at DESC)
       WHERE status = 'paid' AND normalized_buyer_email IS NOT NULL`,
    ],
  },
  {
    version: 155,
    statements: [
      "ALTER TABLE ticket_purchases ADD COLUMN gift_mode TEXT CHECK (gift_mode IN ('share','email'))",
      "ALTER TABLE ticket_purchases ADD COLUMN recipient_name TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE ticket_purchases ADD COLUMN recipient_email TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE ticket_purchases ADD COLUMN gift_message TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE ticket_purchases ADD COLUMN claim_email TEXT",
      "ALTER TABLE ticket_purchases ADD COLUMN claim_nonce TEXT",
      "ALTER TABLE ticket_purchases ADD COLUMN claim_requested_at INTEGER",
      // Recipient recovery selects paid orders for one normalized address.
      "CREATE INDEX idx_ticket_gift_email ON ticket_purchases(recipient_email, created_at DESC) WHERE status='paid' AND gift_mode IS NOT NULL",
    ],
  },
  {
    version: 156,
    statements: [
      "ALTER TABLE donation_publications ADD COLUMN closed_at TEXT",
      "ALTER TABLE donations ADD COLUMN recognition_opt_in INTEGER CHECK (recognition_opt_in IN (0, 1))",
      "ALTER TABLE donations ADD COLUMN recognition_display_name TEXT",
      `CREATE TABLE donation_recognition_listings (
        id TEXT PRIMARY KEY,
        donor_group_key TEXT NOT NULL,
        display_name TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('awaiting_next_program', 'in_review', 'included')),
        publication_id TEXT REFERENCES donation_publications(id),
        revision INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        included_at TEXT,
        included_by TEXT
      ) STRICT`,
      `CREATE TABLE donation_recognition_listing_gifts (
        donation_id TEXT PRIMARY KEY REFERENCES donations(id) ON DELETE CASCADE,
        listing_id TEXT NOT NULL REFERENCES donation_recognition_listings(id) ON DELETE CASCADE,
        added_at TEXT NOT NULL
      ) STRICT`,
      // Powers the Awaiting next program / In review / Included admin views.
      `CREATE INDEX idx_recognition_listings_status_pub
       ON donation_recognition_listings(status, publication_id, display_name COLLATE NOCASE)`,
      // Powers O(1) auto-grouping of repeat paid gifts for active (non-included) listings.
      `CREATE INDEX idx_recognition_listings_active_group
       ON donation_recognition_listings(donor_group_key, status, publication_id)
       WHERE status != 'included'`,
      // Powers listing gift hydration and split/combine operations.
      `CREATE INDEX idx_recognition_listing_gifts_listing
       ON donation_recognition_listing_gifts(listing_id)`,
    ],
  },
  {
    version: 157,
    apply: refreshUnmodifiedEventReminderCommunicationTemplates,
    // Updates built-in member event/RSVP reminder templates to include {eventInternalDetails} while preserving customized templates.
    statements: [],
  },
  {
    version: 158,
    statements: [
      "ALTER TABLE ticket_purchases ADD COLUMN donation_id TEXT REFERENCES donations(id)",
      "ALTER TABLE ticket_purchases ADD COLUMN donation_amount_cents INTEGER NOT NULL DEFAULT 0 CHECK (donation_amount_cents >= 0)",
      "ALTER TABLE ticket_purchases ADD COLUMN donation_fee_cents INTEGER NOT NULL DEFAULT 0 CHECK (donation_fee_cents >= 0)",
      "ALTER TABLE donations ADD COLUMN ticket_purchase_id TEXT REFERENCES ticket_purchases(id)",
      // Point lookup from a ticket purchase to its linked add-on donation during checkout attach, completion, expiration, refund, and reconciliation.
      `CREATE UNIQUE INDEX idx_donations_ticket_purchase
       ON donations(ticket_purchase_id)
       WHERE ticket_purchase_id IS NOT NULL`,
    ],
  },
  {
    version: 159,
    statements: [
      "ALTER TABLE events ADD COLUMN exempt_from_donations_processing INTEGER NOT NULL DEFAULT 0 CHECK (exempt_from_donations_processing IN (0, 1))",
      "ALTER TABLE events ADD COLUMN exempt_from_rsvp_processing INTEGER NOT NULL DEFAULT 0 CHECK (exempt_from_rsvp_processing IN (0, 1))",
    ],
  },
  {
    version: 160,
    apply: seedDonationThankYouSystemCommunicationTemplate,
    statements: [
      "ALTER TABLE donations ADD COLUMN thank_you_method TEXT CHECK (thank_you_method IS NULL OR thank_you_method IN ('email', 'manual'))",
      "ALTER TABLE donations ADD COLUMN thank_you_notification_id TEXT REFERENCES payment_notifications(id)",
    ],
  },
  {
    version: 161,
    statements: ["ALTER TABLE communication_deliveries ADD COLUMN rendered_subject TEXT"],
  },
  {
    version: 162,
    statements: [
      // Recent payment notifications (donation thank-you emails, donation receipts, dues confirmations)
      // use original send timestamps, never provider-feedback updates.
      `CREATE INDEX payment_overview_sent
       ON payment_notifications(COALESCE(sent_at,scheduled_for) DESC,id DESC)
       WHERE status='sent'`,
      // Provider failures retain a sent payment_notifications row; this selective partition powers attention previews.
      `CREATE INDEX payment_overview_issues
       ON payment_notifications(COALESCE(provider_event_at,updated_at) DESC,id DESC)
       WHERE status='sent' AND provider_status IN ('bounced','failed','rejected','complained')`,
      // Direct transactional org emails without a dedicated notification table (ticket gifts, compliance reminders, ticket lookups).
      `CREATE TABLE transactional_email_logs (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('ticket_gift', 'compliance_reminder', 'ticket_lookup')),
        subject TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('sent', 'failed')),
        recipient_count INTEGER NOT NULL DEFAULT 1 CHECK (recipient_count >= 1),
        href TEXT NOT NULL,
        automatic INTEGER NOT NULL DEFAULT 1 CHECK (automatic IN (0, 1)),
        sent_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT`,
      `CREATE INDEX transactional_email_overview_sent
       ON transactional_email_logs(sent_at DESC,id DESC)
       WHERE status='sent'`,
      `CREATE INDEX transactional_email_overview_failed
       ON transactional_email_logs(updated_at DESC,id DESC)
       WHERE status='failed'`,
    ],
  },
  {
    version: 163,
    statements: ["ALTER TABLE audition_migration_reviews ADD COLUMN dismissed_at TEXT"],
  },
  {
    version: 164,
    // Financial Summary pages settled dues by payment time, including shared checkouts.
    statements: [
      "CREATE INDEX dues_report_paid ON dues(paid_at DESC, id DESC) WHERE status IN ('paid', 'refunded')",
    ],
  },
  {
    version: 165,
    statements: ["ALTER TABLE events ADD COLUMN ticket_sales_open_at TEXT"],
  },
  {
    version: 166,
    statements: [
      // Door staff look up the final UUID group printed on tickets, including bundle passes.
      "CREATE INDEX idx_ticket_display_number ON ticket_purchases(lower(substr(id,-12)))",
      // Each manual or QR validation checks previous uses of this credential.
      "CREATE INDEX idx_ticket_scan_replay ON ticket_scan_events(purchase_id, credential_nonce)",
    ],
  },
  {
    version: 167,
    statements: [
      // On-demand, revocable per-Performance door-volunteer access links (ADR 0086).
      `CREATE TABLE ticket_door_access_links (
        event_id TEXT PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
        nonce TEXT NOT NULL,
        share_slug TEXT NOT NULL,
        share_code_digest TEXT,
        issued_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        revoked_at TEXT,
        created_by TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT`,
      // Point lookup on public /door/{slug}#{code} redemption; revoked rows stay out of the index.
      `CREATE UNIQUE INDEX idx_ticket_door_access_links_share_code
       ON ticket_door_access_links(share_code_digest)
       WHERE share_code_digest IS NOT NULL AND revoked_at IS NULL`,
    ],
  },
  {
    version: 168,
    statements: [
      // Email-In Group Aliases, intake activity log, and temporary R2 attachment metadata (ADR 0087).
      `CREATE TABLE inbound_email_aliases (
        id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        routing_tag TEXT NOT NULL UNIQUE,
        kind TEXT NOT NULL CHECK (kind IN ('event_rsvp', 'roster_group')),
        event_id TEXT REFERENCES events(id) ON DELETE SET NULL,
        rsvp_filter TEXT NOT NULL DEFAULT 'Yes' CHECK (rsvp_filter IN ('All', 'Yes', 'No', 'Pending')),
        global_statuses_json TEXT NOT NULL DEFAULT '["Active"]',
        voice_parts_json TEXT NOT NULL DEFAULT '[]',
        enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_used_at TEXT
      ) STRICT`,
      // Per-event alias lookup on RSVP Manager without scanning roster-group aliases.
      `CREATE INDEX idx_inbound_email_aliases_event
       ON inbound_email_aliases(event_id)
       WHERE event_id IS NOT NULL`,
      `CREATE TABLE inbound_email_events (
        id TEXT PRIMARY KEY,
        alias_id TEXT REFERENCES inbound_email_aliases(id) ON DELETE SET NULL,
        alias_label TEXT NOT NULL,
        routing_tag TEXT NOT NULL,
        dedupe_key TEXT NOT NULL UNIQUE,
        sender_user_id TEXT,
        sender_email TEXT NOT NULL,
        sender_name TEXT NOT NULL DEFAULT '',
        subject TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL CHECK (status IN (
          'queued',
          'rejected_no_recipients',
          'rejected_event_unavailable',
          'rejected_rate_limited',
          'rejected_size_or_attachment',
          'rejected_recipient_limit',
          'rejected_module_disabled',
          'rejected_alias_disabled'
        )),
        rejection_reason TEXT NOT NULL DEFAULT '',
        message_id TEXT REFERENCES communication_messages(id) ON DELETE SET NULL,
        recipient_count INTEGER NOT NULL DEFAULT 0 CHECK (recipient_count >= 0),
        attachment_count INTEGER NOT NULL DEFAULT 0 CHECK (attachment_count >= 0),
        received_at TEXT NOT NULL
      ) STRICT`,
      // Recent activity pagination and sliding-window rate-limit checks.
      `CREATE INDEX idx_inbound_email_events_received
       ON inbound_email_events(received_at DESC, id DESC)`,
      `CREATE TABLE communication_message_attachments (
        id TEXT PRIMARY KEY,
        message_id TEXT NOT NULL REFERENCES communication_messages(id) ON DELETE CASCADE,
        filename TEXT NOT NULL,
        content_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
        r2_key TEXT NOT NULL UNIQUE,
        cleaned_up_at TEXT,
        created_at TEXT NOT NULL
      ) STRICT`,
      // Fetches attachment metadata when claiming a communication delivery batch.
      `CREATE INDEX idx_comm_attachments_message
       ON communication_message_attachments(message_id)`,
      // Partial index for hourly 7-day attachment cleanup so reclaimed rows are never scanned.
      `CREATE INDEX idx_comm_attachments_pending_cleanup
       ON communication_message_attachments(created_at, id)
       WHERE cleaned_up_at IS NULL`,
      "ALTER TABLE communication_messages ADD COLUMN inbound_relay_json TEXT",
    ],
  },
  {
    version: 169,
    statements: ["ALTER TABLE public_website_settings ADD COLUMN homepage_json TEXT"],
  },
  {
    version: 170,
    statements: [
      // Public website structured visual section builder (ADR 0088).
      "ALTER TABLE public_website_settings ADD COLUMN home_sections_json TEXT",
      "ALTER TABLE public_website_settings ADD COLUMN theme_json TEXT",
      "ALTER TABLE public_website_settings ADD COLUMN extra_links_json TEXT",
      "ALTER TABLE public_website_settings ADD COLUMN hero_position_zoom REAL CHECK (hero_position_zoom IS NULL OR (hero_position_zoom >= 1 AND hero_position_zoom <= 3))",
    ],
  },
  {
    version: 171,
    statements: [
      // Auto-managed commerce Contact Lists (per-concert, All Ticket Purchasers, Marketing Opt-In).
      "ALTER TABLE contact_lists ADD COLUMN system_key TEXT",
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_contact_lists_system_key
       ON contact_lists(system_key)
       WHERE system_key IS NOT NULL`,
    ],
  },
  {
    version: 172,
    statements: [],
    apply(sql) {
      backfillCommerceContactListsInMigration(sql);
    },
  },
  {
    version: 173,
    statements: [],
    apply(sql) {
      backfillDonorContactListsInMigration(sql);
    },
  },
  {
    version: 174,
    statements: [
      // Expand Email-In Group Aliases to support single Contact List targets (ADR 0087 extension).
      `CREATE TABLE inbound_email_aliases_next (
        id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        routing_tag TEXT NOT NULL UNIQUE,
        kind TEXT NOT NULL CHECK (kind IN ('event_rsvp', 'roster_group', 'contact_list')),
        event_id TEXT REFERENCES events(id) ON DELETE SET NULL,
        contact_list_id TEXT REFERENCES contact_lists(id) ON DELETE SET NULL,
        rsvp_filter TEXT NOT NULL DEFAULT 'Yes' CHECK (rsvp_filter IN ('All', 'Yes', 'No', 'Pending')),
        global_statuses_json TEXT NOT NULL DEFAULT '["Active"]',
        voice_parts_json TEXT NOT NULL DEFAULT '[]',
        enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_used_at TEXT
      ) STRICT`,
      `INSERT INTO inbound_email_aliases_next (
        id, label, routing_tag, kind, event_id, contact_list_id, rsvp_filter,
        global_statuses_json, voice_parts_json, enabled, created_by,
        created_at, updated_at, last_used_at
      )
      SELECT
        id, label, routing_tag, kind, event_id, NULL, rsvp_filter,
        global_statuses_json, voice_parts_json, enabled, created_by,
        created_at, updated_at, last_used_at
      FROM inbound_email_aliases`,
      "DROP TABLE inbound_email_aliases",
      "ALTER TABLE inbound_email_aliases_next RENAME TO inbound_email_aliases",
      `CREATE INDEX idx_inbound_email_aliases_event
       ON inbound_email_aliases(event_id)
       WHERE event_id IS NOT NULL`,
      // Supports fast lookup of contact-list aliases without scanning roster or event aliases.
      `CREATE INDEX idx_inbound_email_aliases_contact_list
       ON inbound_email_aliases(contact_list_id)
       WHERE contact_list_id IS NOT NULL`,
    ],
  },
  {
    version: 175,
    statements: [
      `CREATE TABLE IF NOT EXISTS contact_signup_settings (
        id TEXT PRIMARY KEY CHECK (id = 'default'),
        enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
        updated_by TEXT,
        updated_at TEXT NOT NULL
      ) STRICT`,
      `CREATE TABLE IF NOT EXISTS contact_list_signup_links (
        list_id TEXT PRIMARY KEY REFERENCES contact_lists(id) ON DELETE CASCADE,
        token TEXT NOT NULL UNIQUE,
        enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT`,
    ],
  },
  {
    version: 176,
    apply: seedAuditionSystemCommunicationTemplates,
    statements: [
      "DROP INDEX IF EXISTS idx_auditions_email",
      "DROP INDEX IF EXISTS idx_auditions_status",
      "DROP INDEX IF EXISTS idx_auditions_performance",
      "ALTER TABLE auditions RENAME TO auditions_before_contacted_status",
      `CREATE TABLE auditions (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL,
        phone TEXT NOT NULL DEFAULT '',
        voice_part TEXT NOT NULL DEFAULT '',
        experience TEXT NOT NULL DEFAULT '',
        availability_notes TEXT NOT NULL DEFAULT '',
        admin_notes TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'contacted', 'scheduled', 'completed', 'cancelled', 'no_show')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        performance_id TEXT,
        scheduled_time_slot TEXT,
        requested_slots_json TEXT NOT NULL DEFAULT '[]',
        last_contacted_at TEXT
      ) STRICT`,
      `INSERT INTO auditions
        (id, name, email, phone, voice_part, experience, availability_notes, admin_notes,
         status, created_at, updated_at, performance_id, scheduled_time_slot,
         requested_slots_json, last_contacted_at)
       SELECT id, name, email, phone, voice_part, experience, availability_notes, admin_notes,
         status, created_at, updated_at, performance_id, scheduled_time_slot,
         requested_slots_json, NULL
       FROM auditions_before_contacted_status`,
      "DROP TABLE auditions_before_contacted_status",
      "CREATE INDEX idx_auditions_email ON auditions(email)",
      "CREATE INDEX idx_auditions_status ON auditions(status)",
      "CREATE INDEX idx_auditions_performance ON auditions(performance_id, status, created_at)",
      "DROP INDEX IF EXISTS idx_audition_notifications_status",
      "DROP INDEX IF EXISTS idx_audition_notifications_audition",
      "DROP INDEX IF EXISTS idx_audition_notifications_provider_message",
      "DROP INDEX IF EXISTS audition_overview_issues",
      "DROP INDEX IF EXISTS audition_overview_sent",
      "ALTER TABLE audition_notifications RENAME TO audition_notifications_before_direct_message",
      `CREATE TABLE audition_notifications (
        id TEXT PRIMARY KEY,
        audition_id TEXT NOT NULL REFERENCES auditions(id) ON DELETE CASCADE,
        dedupe_key TEXT NOT NULL UNIQUE,
        kind TEXT NOT NULL CHECK (kind IN ('inquiry_confirmation', 'scheduled_confirmation', 'audition_reminder', 'admin_alert', 'direct_message')),
        destination TEXT NOT NULL,
        recipient_name TEXT NOT NULL,
        subject TEXT NOT NULL,
        content_markdown TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('queued', 'processing', 'sent', 'failed', 'suppressed')),
        attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
        provider_message_id TEXT,
        failure_detail TEXT NOT NULL DEFAULT '',
        scheduled_for TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        sent_at TEXT,
        provider_status TEXT CHECK (provider_status IS NULL OR provider_status IN ('accepted', 'delivered', 'deferred', 'bounced', 'failed', 'rejected', 'complained')),
        provider_event_id TEXT,
        provider_event_at TEXT,
        provider_reason TEXT NOT NULL DEFAULT '',
        provider_smtp_status_code TEXT,
        provider_smtp_enhanced_status_code TEXT,
        profile_id TEXT REFERENCES profiles(id) ON DELETE SET NULL
      ) STRICT`,
      `INSERT INTO audition_notifications
        (id, audition_id, dedupe_key, kind, destination, recipient_name, subject,
         content_markdown, status, attempts, provider_message_id, failure_detail,
         scheduled_for, created_at, updated_at, sent_at, provider_status,
         provider_event_id, provider_event_at, provider_reason,
         provider_smtp_status_code, provider_smtp_enhanced_status_code, profile_id)
       SELECT id, audition_id, dedupe_key, kind, destination, recipient_name, subject,
         content_markdown, status, attempts, provider_message_id, failure_detail,
         scheduled_for, created_at, updated_at, sent_at, provider_status,
         provider_event_id, provider_event_at, provider_reason,
         provider_smtp_status_code, provider_smtp_enhanced_status_code, profile_id
       FROM audition_notifications_before_direct_message`,
      "DROP TABLE audition_notifications_before_direct_message",
      `CREATE INDEX idx_audition_notifications_status
       ON audition_notifications(status, scheduled_for, id)`,
      `CREATE INDEX idx_audition_notifications_audition
       ON audition_notifications(audition_id, kind, destination)`,
      "CREATE INDEX idx_audition_notifications_provider_message ON audition_notifications(provider_message_id) WHERE provider_message_id IS NOT NULL",
      `CREATE INDEX audition_overview_issues ON audition_notifications(COALESCE(provider_event_at,updated_at) DESC,id DESC) WHERE status='sent' AND provider_status IN ('bounced','failed','rejected','complained')`,
      `CREATE INDEX audition_overview_sent ON audition_notifications(COALESCE(sent_at,scheduled_for) DESC,id DESC) WHERE status='sent'`,
      // Supports profile activity email delivery timeline and last-delivered lookups for copied admins.
      `CREATE INDEX idx_audition_notifications_profile_activity ON audition_notifications(profile_id, COALESCE(provider_event_at, sent_at, updated_at) DESC, id DESC) WHERE profile_id IS NOT NULL AND status IN ('sent', 'failed')`,
    ],
  },
  {
    version: 177,
    statements: [
      // Canonical per-recipient Organization email activity ledger (ADR 0089).
      // transactional_email_logs is retained during this expand migration for rollback safety.
      `CREATE TABLE email_activity (
        id TEXT PRIMARY KEY,
        source_kind TEXT NOT NULL CHECK (source_kind IN (
          'communication_delivery',
          'ticket_notification',
          'ticket_gift',
          'ticket_lookup',
          'payment_notification',
          'audition_notification',
          'checkout_reminder',
          'compliance_reminder',
          'inbound_relay_receipt',
          'organization_invitation',
          'test_email'
        )),
        source_id TEXT NOT NULL,
        category TEXT NOT NULL CHECK (category IN (
          'campaign', 'reminder', 'commerce', 'audition', 'alert', 'portal', 'system', 'test'
        )),
        profile_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
        contact_id TEXT REFERENCES contacts(id) ON DELETE SET NULL,
        recipient_email TEXT NOT NULL,
        recipient_email_normalized TEXT NOT NULL,
        recipient_name TEXT NOT NULL DEFAULT '',
        subject TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('sent', 'failed', 'suppressed')),
        automatic INTEGER NOT NULL DEFAULT 1 CHECK (automatic IN (0, 1)),
        actor_type TEXT NOT NULL DEFAULT 'system',
        actor_id TEXT NOT NULL DEFAULT '',
        href TEXT NOT NULL DEFAULT '',
        failure_detail TEXT NOT NULL DEFAULT '',
        provider_message_id TEXT,
        provider_status TEXT CHECK (provider_status IS NULL OR provider_status IN (
          'accepted', 'delivered', 'deferred', 'bounced', 'failed', 'rejected', 'complained'
        )),
        provider_event_id TEXT,
        provider_event_at TEXT,
        provider_reason TEXT NOT NULL DEFAULT '',
        provider_smtp_status_code TEXT,
        provider_smtp_enhanced_status_code TEXT,
        occurred_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (source_kind, source_id)
      ) STRICT`,
      // 1. Roster Profile email history & email health (lastDeliveredAt).
      `CREATE INDEX idx_email_activity_profile
       ON email_activity(profile_id, occurred_at DESC, id DESC)
       WHERE profile_id IS NOT NULL`,
      // 2. Contact Detail email history & lastEmailAt.
      `CREATE INDEX idx_email_activity_contact
       ON email_activity(contact_id, occurred_at DESC, id DESC)
       WHERE contact_id IS NOT NULL`,
      // 3. Provider feedback webhook point lookup.
      `CREATE INDEX idx_email_activity_provider_message
       ON email_activity(provider_message_id)
       WHERE provider_message_id IS NOT NULL`,
      // 4. Late-linking when a Contact is created/linked to a Profile.
      `CREATE INDEX idx_email_activity_email
       ON email_activity(recipient_email_normalized, occurred_at DESC)
       WHERE profile_id IS NULL OR contact_id IS NULL`,
      // 5. Communications Overview: recent non-campaign transactional sends.
      `CREATE INDEX idx_email_activity_overview_recent
       ON email_activity(occurred_at DESC, id DESC)
       WHERE status = 'sent' AND source_kind NOT IN ('communication_delivery', 'test_email')`,
      // 6. Communications Overview: failed sends & provider delivery issues.
      `CREATE INDEX idx_email_activity_overview_issues
       ON email_activity(COALESCE(provider_event_at, updated_at) DESC, id DESC)
       WHERE (status = 'failed' OR provider_status IN ('bounced', 'failed', 'rejected', 'complained'))
         AND source_kind <> 'test_email'`,
    ],
  },
  {
    // Backfill runs after v177 because applyOrganizationMigration executes apply() before statements.
    version: 178,
    apply: backfillEmailActivityInMigration,
    statements: [],
  },
  {
    // Contract migration completing ADR 0089 retirement of transactional_email_logs.
    version: 179,
    statements: [
      "DROP INDEX IF EXISTS transactional_email_overview_sent",
      "DROP INDEX IF EXISTS transactional_email_overview_failed",
      "DROP TABLE IF EXISTS transactional_email_logs",
    ],
  },
  {
    // Seed patron-facing gift ticket and Find My Tickets lookup templates.
    version: 180,
    apply: seedGiftTicketAndLookupTemplates,
    statements: [],
  },
  {
    // Performance Series grouping for multi-night sequential Performances and series-linked Rehearsals.
    version: 181,
    statements: [
      `CREATE TABLE performance_series (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT`,
      "ALTER TABLE events ADD COLUMN series_id TEXT",
      "ALTER TABLE events ADD COLUMN linked_series_id TEXT",
      // Access path 1: Load sibling Performances for a series (member schedule, public /rsvp, series edit propagation, series-linked rehearsal evaluation).
      `CREATE INDEX idx_events_series_id
       ON events(series_id, starts_at)
       WHERE series_id IS NOT NULL`,
      // Access path 2: Resolve Rehearsals linked to a Performance Series (member schedule, automated reminders, attendance reports).
      `CREATE INDEX idx_events_linked_series_id
       ON events(linked_series_id, starts_at)
       WHERE linked_series_id IS NOT NULL`,
    ],
  },
  {
    // Bookkeeping Module (ADRs 0091–0093): settings, categories, cash-basis ledger,
    // simple splits, bank CSV imports, reconciliations, and bounded backfill state.
    version: 182,
    statements: [
      `CREATE TABLE bookkeeping_settings (
        singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
        fiscal_year_start_month INTEGER NOT NULL CHECK (fiscal_year_start_month BETWEEN 1 AND 12),
        books_start_date TEXT NOT NULL,
        bank_opening_balance_cents INTEGER NOT NULL DEFAULT 0,
        stripe_opening_balance_cents INTEGER NOT NULL DEFAULT 0,
        undeposited_opening_balance_cents INTEGER NOT NULL DEFAULT 0,
        bank_account_name TEXT NOT NULL DEFAULT 'Primary checking',
        csv_mapping_json TEXT,
        review_cadence TEXT NOT NULL DEFAULT 'quarterly'
          CHECK (review_cadence IN ('monthly', 'quarterly', 'semiannual', 'annual', 'none')),
        review_reminder_task_id TEXT,
        updated_at TEXT NOT NULL
      ) STRICT`,
      `CREATE TABLE bookkeeping_categories (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('income', 'expense')),
        form990_line TEXT,
        functional_class TEXT CHECK (functional_class IS NULL OR functional_class IN ('program', 'management_general', 'fundraising')),
        system_key TEXT,
        built_in INTEGER NOT NULL DEFAULT 0 CHECK (built_in IN (0, 1)),
        archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        CHECK (kind = 'income' OR functional_class IS NOT NULL)
      ) STRICT`,
      // Access path: Populate category pickers and settings tables ordered by kind, archive status, and sort_order.
      `CREATE INDEX idx_bookkeeping_categories_picker
       ON bookkeeping_categories(kind, archived, sort_order)`,
      // Access path: Resolve built-in categories (donations, tickets, dues, processing_fees) uniquely by system_key.
      `CREATE UNIQUE INDEX idx_bookkeeping_categories_system_key
       ON bookkeeping_categories(system_key)
       WHERE system_key IS NOT NULL`,
      `CREATE TABLE ledger_entries (
        id TEXT PRIMARY KEY NOT NULL,
        account TEXT NOT NULL CHECK (account IN ('bank', 'stripe_balance', 'undeposited_funds')),
        entry_date TEXT NOT NULL,
        amount_cents INTEGER NOT NULL,
        entry_kind TEXT NOT NULL CHECK (entry_kind IN ('income', 'expense', 'transfer', 'deposit')),
        category_id TEXT REFERENCES bookkeeping_categories(id),
        is_split INTEGER NOT NULL DEFAULT 0 CHECK (is_split IN (0, 1)),
        payee TEXT NOT NULL DEFAULT '',
        normalized_payee TEXT NOT NULL DEFAULT '',
        memo TEXT NOT NULL DEFAULT '',
        source_type TEXT NOT NULL CHECK (source_type IN ('manual', 'bank_import', 'ticket', 'bundle', 'donation', 'dues', 'dispute', 'transfer', 'deposit')),
        source_id TEXT,
        source_role TEXT CHECK (source_role IS NULL OR source_role IN ('gross', 'buyer_fee', 'processor_fee', 'refund', 'dispute_open', 'dispute_won', 'transfer_out', 'transfer_in', 'deposit_out', 'deposit_in')),
        transfer_group_id TEXT,
        deposit_id TEXT,
        import_line_id TEXT,
        reconciliation_id TEXT,
        prior_period_transfer INTEGER NOT NULL DEFAULT 0 CHECK (prior_period_transfer IN (0, 1)),
        provider_payout_id TEXT,
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'voided')),
        created_by TEXT NOT NULL,
        updated_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT`,
      // Access path: Account register, running balance, and date-range reports.
      `CREATE INDEX idx_ledger_entries_account_date
       ON ledger_entries(account, entry_date, id)`,
      // Access path: Idempotent Derived Entry upsert and webhook replay protection.
      `CREATE UNIQUE INDEX idx_ledger_entries_source_unique
       ON ledger_entries(source_type, source_id, source_role)
       WHERE source_id IS NOT NULL AND source_role IS NOT NULL`,
      // Access path: Bank CSV import 60-day same-amount matching.
      `CREATE INDEX idx_ledger_entries_match
       ON ledger_entries(account, amount_cents, entry_date)`,
      // Access path: Reconciliation cleared list and server-side lock checks.
      `CREATE INDEX idx_ledger_entries_reconciliation
       ON ledger_entries(reconciliation_id)
       WHERE reconciliation_id IS NOT NULL`,
      // Access path: Deposit membership lookup and undo.
      `CREATE INDEX idx_ledger_entries_deposit
       ON ledger_entries(deposit_id)
       WHERE deposit_id IS NOT NULL`,
      // Access path: Remembered Finance Category lookup for normalized payee.
      `CREATE INDEX idx_ledger_entries_payee_recent
       ON ledger_entries(normalized_payee, updated_at)
       WHERE normalized_payee != ''`,
      // Access path: Open Undeposited Funds receipts for deposit picker and sliding-window suggestions.
      `CREATE INDEX idx_ledger_entries_open_undeposited
       ON ledger_entries(account, deposit_id, entry_date)`,
      `CREATE TABLE ledger_entry_splits (
        id TEXT PRIMARY KEY NOT NULL,
        entry_id TEXT NOT NULL REFERENCES ledger_entries(id) ON DELETE CASCADE,
        category_id TEXT NOT NULL REFERENCES bookkeeping_categories(id),
        amount_cents INTEGER NOT NULL,
        memo TEXT NOT NULL DEFAULT '',
        sort_order INTEGER NOT NULL DEFAULT 0
      ) STRICT`,
      // Access path: Load split lines for an entry in register, reports, and CSV export.
      `CREATE INDEX idx_ledger_entry_splits_entry
       ON ledger_entry_splits(entry_id, sort_order)`,
      `CREATE TABLE bank_imports (
        id TEXT PRIMARY KEY NOT NULL,
        file_name TEXT NOT NULL,
        row_count INTEGER NOT NULL,
        skipped_duplicate_count INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL CHECK (status IN ('draft', 'completed', 'discarded')),
        uploaded_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        completed_at TEXT
      ) STRICT`,
      // Access path: Import history list and resuming the latest draft.
      `CREATE INDEX idx_bank_imports_created
       ON bank_imports(created_at DESC)`,
      `CREATE TABLE bank_import_lines (
        id TEXT PRIMARY KEY NOT NULL,
        import_id TEXT NOT NULL REFERENCES bank_imports(id) ON DELETE CASCADE,
        row_index INTEGER NOT NULL,
        entry_date TEXT NOT NULL,
        amount_cents INTEGER NOT NULL,
        description TEXT NOT NULL,
        normalized_description TEXT NOT NULL,
        fingerprint TEXT NOT NULL,
        review_status TEXT NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending', 'matched', 'created', 'skipped')),
        matched_entry_id TEXT,
        updated_at TEXT NOT NULL
      ) STRICT`,
      // Access path: Cross-import duplicate detection by content + same-day ordinal fingerprint.
      `CREATE UNIQUE INDEX idx_bank_import_lines_fingerprint
       ON bank_import_lines(fingerprint)`,
      // Access path: Ordered line review within an import draft.
      `CREATE INDEX idx_bank_import_lines_import_order
       ON bank_import_lines(import_id, row_index)`,
      `CREATE TABLE reconciliations (
        id TEXT PRIMARY KEY NOT NULL,
        account TEXT NOT NULL CHECK (account = 'bank'),
        statement_end_date TEXT NOT NULL,
        opening_balance_cents INTEGER NOT NULL,
        statement_ending_balance_cents INTEGER NOT NULL,
        cleared_net_cents INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL CHECK (status IN ('in_progress', 'completed', 'undone')),
        snapshot_json TEXT,
        completed_by TEXT,
        completed_at TEXT,
        undone_by TEXT,
        undone_at TEXT,
        created_at TEXT NOT NULL
      ) STRICT`,
      // Access path: Resolve active in-progress reconciliation and latest completed reconciled-through date.
      `CREATE INDEX idx_reconciliations_account_status_date
       ON reconciliations(account, status, statement_end_date DESC)`,
      `CREATE TABLE bookkeeping_backfill_state (
        singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
        target_start_date TEXT NOT NULL,
        source_cursor_json TEXT,
        status TEXT NOT NULL CHECK (status IN ('idle', 'queued', 'running', 'completed', 'failed')),
        updated_at TEXT NOT NULL
      ) STRICT`,
    ],
  },
  {
    // Phase 5: Persist selected cleared entry IDs on in-progress bank reconciliations
    // without locking ledger_entries.reconciliation_id prior to completion.
    version: 183,
    statements: [
      `ALTER TABLE reconciliations
       ADD COLUMN cleared_entry_ids_json TEXT NOT NULL DEFAULT '[]'`,
    ],
  },
  {
    // Phase 7: Optional Event/Concert tagging on ledger entries and split lines,
    // optional Check # / Reference number on ledger entries, and backfill of
    // event_id on existing derived single-event ticket and checkout-donation rows.
    version: 184,
    statements: [
      `ALTER TABLE ledger_entries
       ADD COLUMN event_id TEXT`,
      `ALTER TABLE ledger_entries
       ADD COLUMN reference_number TEXT NOT NULL DEFAULT ''`,
      `ALTER TABLE ledger_entry_splits
       ADD COLUMN event_id TEXT`,
      // Access path: Event Financial Report lookup of all entries tagged to a concert.
      `CREATE INDEX idx_ledger_entries_event
       ON ledger_entries(event_id, entry_date)
       WHERE event_id IS NOT NULL`,
      // Access path: Event Financial Report lookup of split lines tagged to a concert.
      `CREATE INDEX idx_ledger_entry_splits_event
       ON ledger_entry_splits(event_id)
       WHERE event_id IS NOT NULL`,
      // Backfill event_id for existing derived single-event ticket entries (gross, buyer_fee, refund, processor_fee).
      `UPDATE ledger_entries
       SET event_id = (
         SELECT tp.event_id
         FROM ticket_purchases tp
         WHERE tp.id = ledger_entries.source_id
           AND tp.bundle_id IS NULL
         LIMIT 1
       )
       WHERE source_type = 'ticket'
         AND source_id IS NOT NULL
         AND event_id IS NULL`,
      // Backfill event_id for existing derived checkout add-on donations linked to a single-event ticket purchase.
      `UPDATE ledger_entries
       SET event_id = (
         SELECT tp.event_id
         FROM donations d
         JOIN ticket_purchases tp ON tp.id = d.ticket_purchase_id
         WHERE d.id = ledger_entries.source_id
           AND tp.bundle_id IS NULL
         LIMIT 1
       )
       WHERE source_type = 'donation'
         AND source_id IS NOT NULL
         AND event_id IS NULL`,
    ],
  },
  {
    // Configurable IRS Form 990-N (e-Postcard) gross receipts threshold (default $50,000.00).
    version: 185,
    statements: [
      `ALTER TABLE bookkeeping_settings
       ADD COLUMN form_990_n_threshold_cents INTEGER NOT NULL DEFAULT 5000000 CHECK (form_990_n_threshold_cents > 0)`,
    ],
  },
  {
    // Optional Concert Series (performance_series) tagging on ledger entries and split lines.
    version: 186,
    statements: [
      `ALTER TABLE ledger_entries
       ADD COLUMN series_id TEXT`,
      `ALTER TABLE ledger_entry_splits
       ADD COLUMN series_id TEXT`,
      // Access path: Lookup of ledger entries tagged to a concert series.
      `CREATE INDEX idx_ledger_entries_series
       ON ledger_entries(series_id, entry_date)
       WHERE series_id IS NOT NULL`,
      // Access path: Lookup of split lines tagged to a concert series.
      `CREATE INDEX idx_ledger_entry_splits_series
       ON ledger_entry_splits(series_id)
       WHERE series_id IS NOT NULL`,
    ],
  },
  {
    // Optional reason recorded when voiding a ledger entry.
    version: 187,
    statements: [
      `ALTER TABLE ledger_entries
       ADD COLUMN void_reason TEXT NOT NULL DEFAULT ''`,
    ],
  },
] as const;

export const currentOrganizationSchemaVersion = organizationSchemaMigrations.at(-1)?.version ?? 0;
