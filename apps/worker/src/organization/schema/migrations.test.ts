import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";

import { createContactTestAdapter, DEFAULT_CONTACT_TEST_ORG_ID } from "../contactTestkit";
import { organizationSchemaMigrations } from "./migrations";

function setupThrough(version: number): ReturnType<typeof createContactTestAdapter> {
  const db = new DatabaseSync(":memory:");
  const adapter = createContactTestAdapter(db);
  // Statements only: seed apply() callbacks populate template content that
  // this migration-shape test does not need.
  adapter.storage.transactionSync(() => {
    for (const migration of organizationSchemaMigrations) {
      if (migration.version > version) break;
      for (const statement of migration.statements) {
        adapter.storage.sql.exec(statement);
      }
    }
  });
  adapter.storage.sql.exec(
    `INSERT INTO organization_metadata
      (organization_id, name, slug, timezone, created_at, updated_at)
     VALUES (?, 'Test Choir', 'test-choir', 'America/New_York', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
    DEFAULT_CONTACT_TEST_ORG_ID,
  );
  return adapter;
}

function applyVersion(adapter: ReturnType<typeof createContactTestAdapter>, version: number): void {
  const migration = organizationSchemaMigrations.find((entry) => entry.version === version);
  expect(migration).toBeDefined();
  adapter.storage.transactionSync(() => {
    for (const statement of migration?.statements ?? []) {
      adapter.storage.sql.exec(statement);
    }
  });
}

function readTaskApplicable(
  adapter: ReturnType<typeof createContactTestAdapter>,
  id: string,
): number | null {
  const rows = adapter.storage.sql
    .exec<{ readonly applicable: number }>(
      "SELECT applicable FROM organization_compliance_tasks WHERE id = ?",
      id,
    )
    .toArray();
  return rows[0]?.applicable ?? null;
}

function isSqlStorage(value: unknown): value is SqlStorage {
  if (typeof value !== "object" || value === null) return false;
  return "exec" in value && typeof value.exec === "function";
}

describe("organization schema migrations", () => {
  it("v130 preserves populated legacy website settings and distinguishes NULL from an empty collection", () => {
    const adapter = setupThrough(129);
    adapter.storage.sql.exec(
      "UPDATE public_website_settings SET history_text = 'Our original story', publication_version = 4 WHERE singleton = 1",
    );
    applyVersion(adapter, 130);
    expect(
      adapter.storage.sql
        .exec(
          "SELECT history_text, pages_json, draft_revision, publication_version FROM public_website_settings",
        )
        .toArray(),
    ).toEqual([
      {
        history_text: "Our original story",
        pages_json: null,
        draft_revision: 0,
        publication_version: 4,
      },
    ]);
    adapter.storage.sql.exec(
      "UPDATE public_website_settings SET pages_json = '[]', draft_revision = 1",
    );
    expect(
      adapter.storage.sql
        .exec("SELECT pages_json, history_text FROM public_website_settings")
        .toArray(),
    ).toEqual([{ pages_json: "[]", history_text: "Our original story" }]);
    adapter.db.close();
  });
  it("v128 stores canonical event promotion context and enforces one initial per event", () => {
    const adapter = setupThrough(127);
    applyVersion(adapter, 128);
    const columns = adapter.storage.sql
      .exec<{ readonly name: string }>("PRAGMA table_info(communication_messages)")
      .toArray();
    expect(columns.map(({ name }) => name)).toContain("event_promotion_json");
    expect(columns.map(({ name }) => name)).toContain("draft_revision");

    adapter.storage.sql.exec(
      `INSERT INTO events (id, title, type, starts_at, created_at, updated_at)
       VALUES ('event-1', 'Winter Lights', 'Performance', '2027-12-01', '2026-10-29', '2026-10-29')`,
    );
    for (const id of ["message-1", "message-2", "message-3"]) {
      adapter.storage.sql.exec(
        `INSERT INTO communication_messages
          (id, channel, status, audience_json, reach_json, created_by, created_at, updated_at)
         VALUES (?, 'Email', 'Draft', '{}', '{}', 'user-1', '2026-10-29', '2026-10-29')`,
        id,
      );
    }
    adapter.storage.sql.exec(
      `INSERT INTO event_communication_links
        (event_id, message_id, announcement_kind, parent_message_id, created_at)
       VALUES ('event-1', 'message-1', 'initial', NULL, '2026-10-29')`,
    );
    expect(() =>
      adapter.storage.sql.exec(
        `INSERT INTO event_communication_links
          (event_id, message_id, announcement_kind, parent_message_id, created_at)
         VALUES ('event-1', 'message-2', 'initial', NULL, '2026-10-29')`,
      ),
    ).toThrow();
    expect(() =>
      adapter.storage.sql.exec(
        `INSERT INTO event_communication_links
          (event_id, message_id, announcement_kind, parent_message_id, created_at)
         VALUES ('event-1', 'message-3', 'follow_up', 'message-2', '2026-10-29')`,
      ),
    ).not.toThrow();
  });

  it("v123 preserves Organization metadata and defaults the practice target to -18", () => {
    const adapter = setupThrough(122);
    applyVersion(adapter, 123);
    expect(
      adapter.storage.sql
        .exec("SELECT name, practice_loudness_target_lufs FROM organization_metadata")
        .toArray(),
    ).toEqual([{ name: "Test Choir", practice_loudness_target_lufs: -18 }]);
    expect(() =>
      adapter.storage.sql.exec(
        "UPDATE organization_metadata SET practice_loudness_target_lufs = -9",
      ),
    ).toThrow();
    expect(() =>
      adapter.storage.sql.exec(
        "UPDATE organization_metadata SET practice_loudness_target_lufs = -31",
      ),
    ).toThrow();
  });

  it("v127 stores retry-safe roster invite matching and prevents replacement of reused Profiles", () => {
    const adapter = setupThrough(126);
    applyVersion(adapter, 127);
    const columns = adapter.storage.sql
      .exec<{ readonly name: string; readonly dflt_value: string | null }>(
        "PRAGMA table_info(prepared_roster_invite_enrollments)",
      )
      .toArray();
    expect(columns.find((column) => column.name === "profile_mode")?.dflt_value).toBe("'new'");
    expect(columns).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ dflt_value: "'new'", name: "profile_mode" }),
        expect.objectContaining({ name: "verified_email" }),
      ]),
    );
    adapter.storage.sql.exec(
      `INSERT INTO profiles (id, display_name, created_at, updated_at)
       VALUES ('guarded-profile', 'Existing Singer', '2026-01-01', '2026-01-01')`,
    );
    adapter.storage.sql.exec(
      `INSERT INTO roster_invite_profile_link_guards (profile_id, created_at)
       VALUES ('guarded-profile', '2026-01-02')`,
    );
    expect(() =>
      adapter.storage.sql.exec(
        `INSERT OR REPLACE INTO profiles (id, display_name, created_at, updated_at)
         VALUES ('guarded-profile', 'Overwritten Singer', '2026-01-03', '2026-01-03')`,
      ),
    ).toThrow();
    expect(
      adapter.storage.sql
        .exec<{ readonly display_name: string }>(
          "SELECT display_name FROM profiles WHERE id = 'guarded-profile'",
        )
        .toArray()
        .at(0)?.display_name,
    ).toBe("Existing Singer");
  });

  it("v122 defaults existing and new directory contacts to visible without changing directory opt-in", () => {
    const adapter = setupThrough(121);
    adapter.storage.sql.exec(
      "INSERT INTO profiles (id, display_name, show_in_directory, created_at, updated_at) VALUES ('existing', 'Existing', 0, '2026-01-01', '2026-01-01')",
    );
    applyVersion(adapter, 122);
    adapter.storage.sql.exec(
      "INSERT INTO profiles (id, display_name, created_at, updated_at) VALUES ('new', 'New', '2026-01-01', '2026-01-01')",
    );
    expect(
      adapter.storage.sql
        .exec(
          "SELECT id, show_in_directory, show_email_in_directory, show_phone_in_directory FROM profiles ORDER BY id",
        )
        .toArray(),
    ).toEqual([
      {
        id: "existing",
        show_in_directory: 0,
        show_email_in_directory: 1,
        show_phone_in_directory: 1,
      },
      { id: "new", show_in_directory: 1, show_email_in_directory: 1, show_phone_in_directory: 1 },
    ]);
    expect(() =>
      adapter.storage.sql.exec("UPDATE profiles SET show_email_in_directory = 2 WHERE id = 'new'"),
    ).toThrow();
  });

  it("v118 marks existing ticket-enabled Performances public without changing other events", () => {
    const adapter = setupThrough(117);
    for (const [id, type, ticketing, published] of [
      ["ticketed", "Performance", 1, 0],
      ["private", "Performance", 0, 0],
      ["public", "Performance", 0, 1],
      ["rehearsal", "Rehearsal", 0, 0],
    ] as const) {
      adapter.storage.sql.exec(
        "INSERT INTO events (id, title, type, starts_at, is_ticketing_enabled, publish_on_website, created_at, updated_at) VALUES (?, ?, ?, '2027-01-01T18:00:00Z', ?, ?, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')",
        id,
        id,
        type,
        ticketing,
        published,
      );
    }
    applyVersion(adapter, 118);
    expect(
      adapter.storage.sql
        .exec<{ id: string; publish_on_website: number }>(
          "SELECT id, publish_on_website FROM events ORDER BY id",
        )
        .toArray(),
    ).toEqual([
      { id: "private", publish_on_website: 0 },
      { id: "public", publish_on_website: 1 },
      { id: "rehearsal", publish_on_website: 0 },
      { id: "ticketed", publish_on_website: 1 },
    ]);
  });

  it("v117 preserves website content while defaulting custom page labels to empty", () => {
    const adapter = setupThrough(116);
    adapter.storage.sql.exec(
      "UPDATE public_website_settings SET history_text = 'Our original story' WHERE singleton = 1",
    );
    applyVersion(adapter, 117);
    expect(
      adapter.storage.sql
        .exec<{ history_text: string; page_labels_json: string }>(
          "SELECT history_text, page_labels_json FROM public_website_settings WHERE singleton = 1",
        )
        .toArray()
        .at(0),
    ).toEqual({ history_text: "Our original story", page_labels_json: "{}" });
  });
  it("v116 preserves populated website drafts and gives existing heroes a centered focal point", () => {
    const adapter = setupThrough(115);
    adapter.storage.sql.exec(
      "UPDATE public_website_settings SET hero_headline = 'Existing concert' WHERE singleton = 1",
    );
    applyVersion(adapter, 116);
    const row = adapter.storage.sql
      .exec<{ hero_headline: string; hero_position_x: number; hero_position_y: number }>(
        "SELECT hero_headline, hero_position_x, hero_position_y FROM public_website_settings WHERE singleton = 1",
      )
      .toArray()
      .at(0);
    expect(row).toEqual({
      hero_headline: "Existing concert",
      hero_position_x: 50,
      hero_position_y: 50,
    });
  });
  it("v115 adds empty footer defaults while preserving a populated website draft", () => {
    const adapter = setupThrough(114);
    adapter.storage.sql.exec(
      "UPDATE public_website_settings SET hero_headline = 'Existing choir' WHERE singleton = 1",
    );
    applyVersion(adapter, 115);
    const row = adapter.storage.sql
      .exec<{ hero_headline: string; footer_text: string; footer_embeds_json: string }>(
        "SELECT hero_headline, footer_text, footer_embeds_json FROM public_website_settings WHERE singleton = 1",
      )
      .toArray()
      .at(0);
    expect(row).toEqual({
      hero_headline: "Existing choir",
      footer_text: "",
      footer_embeds_json: "[]",
    });
  });
  it("v112 expands existing music rows and cleans saved movement references on reparent and delete", () => {
    const adapter = setupThrough(111);
    for (const [id, parentId] of [
      ["parent", null],
      ["child-a", "parent"],
      ["child-b", "parent"],
    ]) {
      adapter.storage.sql.exec(
        "INSERT INTO music_pieces (id, title, parent_id, created_at, updated_at) VALUES (?, ?, ?, '2026-01-01', '2026-01-01')",
        id,
        id,
        parentId,
      );
    }
    applyVersion(adapter, 112);
    const order = () =>
      adapter.storage.sql
        .exec<{ readonly value: string }>(
          "SELECT movement_order_json AS value FROM music_pieces WHERE id = 'parent'",
        )
        .toArray()
        .at(0)?.value ?? "null";
    expect(JSON.parse(order())).toEqual([]);
    adapter.storage.sql.exec(
      "UPDATE music_pieces SET movement_order_json = ? WHERE id = 'parent'",
      JSON.stringify(["child-b", "child-a"]),
    );
    adapter.storage.sql.exec("UPDATE music_pieces SET parent_id = NULL WHERE id = 'child-a'");
    expect(JSON.parse(order())).toEqual(["child-b"]);
    adapter.storage.sql.exec("DELETE FROM music_pieces WHERE id = 'child-b'");
    expect(JSON.parse(order())).toEqual([]);
  });
  it("v107 carries the Ohio backfill on the migration path", () => {
    const versions = organizationSchemaMigrations.map((entry) => entry.version);
    expect(versions).toEqual([...versions].sort((left, right) => left - right));
    const v107 = organizationSchemaMigrations.find((entry) => entry.version === 107);
    expect(v107?.statements).toEqual([]);
    expect(typeof v107?.apply).toBe("function");
  });

  it("v106 clamps legacy applicable values outside 0/1 instead of failing the DO barrier", () => {
    const adapter = setupThrough(105);
    adapter.storage.sql.exec(
      `INSERT INTO organization_compliance_tasks
        (id, kind, title, applicable, recurrence_months, next_due_date,
         last_completed_date, next_reminder_at, reminder_interval_days,
         created_at, updated_at)
       VALUES
         ('legacy-dirty', 'dirty_kind', 'Dirty', 2, 12, NULL, NULL, NULL, 7,
           '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
         ('legacy-clean', 'clean_kind', 'Clean', 1, 12, NULL, NULL, NULL, 7,
           '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
    );

    applyVersion(adapter, 106);

    // Readers treat only 1 as applicable, so clamping anything else to 0
    // preserves every existing read while satisfying the new CHECK.
    expect(readTaskApplicable(adapter, "legacy-dirty")).toBe(0);
    expect(readTaskApplicable(adapter, "legacy-clean")).toBe(1);
  });

  it("v106 succeeds when tasks have existing completions under enforced foreign keys", () => {
    const adapter = setupThrough(105);
    adapter.db.exec("PRAGMA foreign_keys = ON");
    adapter.storage.sql.exec(
      `INSERT INTO organization_compliance_tasks
        (id, kind, title, applicable, recurrence_months, next_due_date,
         last_completed_date, next_reminder_at, reminder_interval_days,
         created_at, updated_at)
       VALUES
         ('task-1', 'kind_1', 'Task 1', 1, 12, NULL, NULL, NULL, 7,
           '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
    );
    adapter.storage.sql.exec(
      `INSERT INTO organization_compliance_completions
        (id, task_id, cycle_due_date, completed_date, completed_by_user_id, created_at)
       VALUES
         ('comp-1', 'task-1', '2026-01-01', '2026-01-01', 'user-1', '2026-01-01T00:00:00Z')`,
    );

    expect(() => {
      applyVersion(adapter, 106);
    }).not.toThrow();
  });

  it("v111 migration is registered forward-only with apply hook", () => {
    const versions = organizationSchemaMigrations.map((entry) => entry.version);
    expect(versions).toEqual([...versions].sort((left, right) => left - right));
    const v111 = organizationSchemaMigrations.find((entry) => entry.version === 111);
    expect(v111?.statements).toEqual([]);
    expect(typeof v111?.apply).toBe("function");
  });

  it("v124 creates public_website_documents and public_website_document_slugs tables and indexes", () => {
    const adapter = setupThrough(123);
    applyVersion(adapter, 124);

    expect(() => {
      adapter.storage.sql.exec(
        `INSERT INTO private_files (id, storage_key, file_name, content_type, size_bytes, status, uploaded_by, request_id, created_at)
         VALUES ('file-1', 'orgs/test/file-1', 'doc.pdf', 'application/pdf', 1024, 'ready', 'user-1', 'req-1', '2026-01-01T00:00:00Z')`,
      );
      adapter.storage.sql.exec(
        `INSERT INTO public_website_documents (id, slug, title, file_id, file_name, content_type, size_bytes, sort_order, created_at, updated_at)
         VALUES ('doc-1', 'donation-form', 'Donation Form', 'file-1', 'doc.pdf', 'application/pdf', 1024, 0, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
      );
      adapter.storage.sql.exec(
        `INSERT INTO public_website_document_slugs (document_id, slug, base, suffix)
         VALUES ('doc-1', 'donation-form', 'donation-form', 1)`,
      );
    }).not.toThrow();

    const docRows = adapter.storage.sql
      .exec("SELECT id, slug, title, content_type FROM public_website_documents WHERE id = 'doc-1'")
      .toArray();
    expect(docRows).toEqual([
      {
        content_type: "application/pdf",
        id: "doc-1",
        slug: "donation-form",
        title: "Donation Form",
      },
    ]);
  });

  it("v125 adds program ad sponsorship columns and artwork file index to donations table", () => {
    const adapter = setupThrough(124);
    applyVersion(adapter, 125);

    expect(() => {
      adapter.storage.sql.exec(
        `INSERT INTO private_files (id, storage_key, file_name, content_type, size_bytes, status, uploaded_by, request_id, created_at)
         VALUES ('file-art-1', 'orgs/test/file-art-1', 'ad.pdf', 'application/pdf', 1024, 'ready', 'user-1', 'req-1', '2026-01-01T00:00:00Z')`,
      );
      adapter.storage.sql.exec(
        `INSERT INTO donations (
          id, checkout_request_id, amount_cents, status, provider_session_id,
          buyer_name, buyer_email, created_at, updated_at,
          selected_level_id, selected_level_name, includes_program_ad, sponsor_name,
          artwork_file_id, artwork_status, artwork_instructions, artwork_uploaded_at
        ) VALUES (
          'don-1', 'req-1', 25000, 'paid', 'cs_test_123',
          'Jane Donor', 'jane@example.test', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z',
          'lvl-sponsor', 'Gold Sponsor', 1, 'Jane Donor Business',
          'file-art-1', 'received', '300 DPI PDF', '2026-01-01T00:00:00Z'
        )`,
      );
    }).not.toThrow();

    const row = adapter.storage.sql
      .exec<{
        readonly includes_program_ad: number;
        readonly selected_level_name: string;
        readonly sponsor_name: string;
        readonly artwork_status: string;
      }>(
        "SELECT includes_program_ad, selected_level_name, sponsor_name, artwork_status FROM donations WHERE id = 'don-1'",
      )
      .toArray()
      .at(0);

    expect(row).toEqual({
      artwork_status: "received",
      includes_program_ad: 1,
      selected_level_name: "Gold Sponsor",
      sponsor_name: "Jane Donor Business",
    });
  });

  it("v131 migrates audition notifications, sets inbox_start_at, and handles cutover matching", () => {
    const adapter = setupThrough(130);
    // Insert profiles and contacts
    const p1 = "11111111-1111-4111-8111-111111111111";
    const p2a = "22222222-2222-4222-8222-222222222222";
    const p2b = "33333333-3333-4333-8333-333333333333";
    const now = "2026-01-01T00:00:00.000Z";

    adapter.storage.sql.exec(
      `INSERT INTO profiles (id, display_name, created_at, updated_at) VALUES
       (?, 'Alice', ?, ?), (?, 'Bob 1', ?, ?), (?, 'Bob 2', ?, ?)`,
      p1,
      now,
      now,
      p2a,
      now,
      now,
      p2b,
      now,
      now,
    );

    adapter.storage.sql.exec(
      `INSERT INTO contacts (id, profile_id, email, created_at, updated_at) VALUES
       ('c-1', ?, 'alice@example.test', ?, ?),
       ('c-2', ?, 'bob@example.test', ?, ?),
       ('c-3', ?, 'bob@example.test', ?, ?)`,
      p1,
      now,
      now,
      p2a,
      now,
      now,
      p2b,
      now,
      now,
    );

    // Audition settings with adminNotifyEnabled
    const auditionSettings = JSON.stringify({
      adminNotifyEnabled: true,
      adminNotifyUsers: ["alice@example.test", "bob@example.test", "nobody@example.test"],
      confirmationMessage: "",
      defaultPerformanceId: null,
      enabled: true,
      mode: "audition",
      rehearsalNotes: "",
      rehearsalSchedule: [],
      slots: [],
      startDate: null,
      venueId: null,
    });

    adapter.storage.sql.exec(
      "UPDATE organization_metadata SET audition_settings_json = ? WHERE organization_id = ?",
      auditionSettings,
      DEFAULT_CONTACT_TEST_ORG_ID,
    );

    // Apply v131 and v132
    applyVersion(adapter, 131);
    applyVersion(adapter, 132);
    const migration132 = organizationSchemaMigrations.find((entry) => entry.version === 132);
    if (isSqlStorage(adapter.storage.sql)) {
      migration132?.apply?.(adapter.storage.sql);
    }

    // Check profile receive_audition_notifications
    const alice = adapter.storage.sql
      .exec<{ readonly receive: number }>(
        "SELECT receive_audition_notifications AS receive FROM profiles WHERE id = ?",
        p1,
      )
      .toArray()
      .at(0);
    expect(alice?.receive).toBe(1);

    const bobA = adapter.storage.sql
      .exec<{ readonly receive: number }>(
        "SELECT receive_audition_notifications AS receive FROM profiles WHERE id = ?",
        p2a,
      )
      .toArray()
      .at(0);
    expect(bobA?.receive).toBe(0);

    // Check migration reviews
    const reviews = adapter.storage.sql
      .exec<{ readonly email: string; readonly reason: string }>(
        "SELECT email, reason FROM audition_migration_reviews ORDER BY email ASC",
      )
      .toArray();
    expect(reviews).toEqual([
      { email: "bob@example.test", reason: "ambiguous" },
      { email: "nobody@example.test", reason: "unmatched" },
    ]);

    // Check metadata markers
    const meta = adapter.storage.sql
      .exec<{ readonly inbox_start_at: string; readonly audition_cutover_completed_at: string }>(
        "SELECT inbox_start_at, audition_cutover_completed_at FROM organization_metadata WHERE organization_id = ?",
        DEFAULT_CONTACT_TEST_ORG_ID,
      )
      .toArray()
      .at(0);
    expect(meta?.inbox_start_at).toBeTruthy();
    expect(meta?.audition_cutover_completed_at).toBeTruthy();
  });

  it("applies migration 137 widening notification_receipts.kind with preserved data and indexes", () => {
    const adapter = setupThrough(136);
    const profileId = crypto.randomUUID();
    adapter.storage.sql.exec(
      `INSERT INTO profiles (id, display_name, phone, voice_part, global_status, notes, show_in_directory, do_not_email, receive_attendance_reports, receive_rsvp_decline_notices, receive_admin_notifications, receive_audition_notifications, receive_financial_alerts, is_section_leader, receive_rehearsal_reminders, receive_performance_reminders, receive_other_event_reminders, status_is_manual, status_changed_at, status_change_reason, created_at, updated_at, hidden)
       VALUES (?, 'Test User', '', 'Tenor', 'Active', '', 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, '2026-01-01T00:00:00Z', '', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', 0)`,
      profileId,
    );
    const existingReceiptId = crypto.randomUUID();
    adapter.storage.sql.exec(
      `INSERT INTO notification_receipts
        (id, recipient_profile_id, kind, source_key, title, body, destination_path, created_at, expires_at, read_at)
       VALUES (?, ?, 'donation', 'source-pre-137', 'Donation received', 'A gift was made', '/admin/donations', '2026-07-01T00:00:00Z', '2026-10-01T00:00:00Z', NULL)`,
      existingReceiptId,
      profileId,
    );

    applyVersion(adapter, 137);

    // Preserved data
    const existing = adapter.storage.sql
      .exec<{ readonly id: string; readonly kind: string }>(
        "SELECT id, kind FROM notification_receipts WHERE id = ?",
        existingReceiptId,
      )
      .toArray()
      .at(0);
    expect(existing?.id).toBe(existingReceiptId);
    expect(existing?.kind).toBe("donation");

    // Can insert rsvp_decline and compliance
    const rsvpId = crypto.randomUUID();
    adapter.storage.sql.exec(
      `INSERT INTO notification_receipts
        (id, recipient_profile_id, kind, source_key, title, body, destination_path, created_at, expires_at, read_at)
       VALUES (?, ?, 'rsvp_decline', 'rsvp:1', 'RSVP declined', 'Singer declined', '/admin/rsvp', '2026-07-01T00:00:00Z', '2026-10-01T00:00:00Z', NULL)`,
      rsvpId,
      profileId,
    );
    const complianceId = crypto.randomUUID();
    adapter.storage.sql.exec(
      `INSERT INTO notification_receipts
        (id, recipient_profile_id, kind, source_key, title, body, destination_path, created_at, expires_at, read_at)
       VALUES (?, ?, 'compliance', 'compliance:1', 'Compliance due', 'Filing due', '/admin/settings', '2026-07-01T00:00:00Z', '2026-10-01T00:00:00Z', NULL)`,
      complianceId,
      profileId,
    );

    // Disallowed kind fails check constraint
    expect(() => {
      adapter.storage.sql.exec(
        `INSERT INTO notification_receipts
          (id, recipient_profile_id, kind, source_key, title, body, destination_path, created_at, expires_at, read_at)
         VALUES (?, ?, 'invalid_kind', 'invalid:1', 'Invalid', 'Invalid', NULL, '2026-07-01T00:00:00Z', '2026-10-01T00:00:00Z', NULL)`,
        crypto.randomUUID(),
        profileId,
      );
    }).toThrow();

    // Unique index on recipient_profile_id, source_key is enforced
    expect(() => {
      adapter.storage.sql.exec(
        `INSERT INTO notification_receipts
          (id, recipient_profile_id, kind, source_key, title, body, destination_path, created_at, expires_at, read_at)
         VALUES (?, ?, 'compliance', 'compliance:1', 'Duplicate', 'Duplicate', NULL, '2026-07-01T00:00:00Z', '2026-10-01T00:00:00Z', NULL)`,
        crypto.randomUUID(),
        profileId,
      );
    }).toThrow();
  });

  it("upgrades populated communication data cleanly at v168 and indexes inbound email paths", () => {
    const adapter = setupThrough(167);

    const messageId = crypto.randomUUID();
    const eventId = crypto.randomUUID();
    adapter.storage.sql.exec(
      `INSERT INTO events (id, title, type, starts_at, created_at, updated_at)
       VALUES (?, 'Winter Concert', 'Performance', '2026-12-20T19:00:00.000Z', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')`,
      eventId,
    );
    adapter.storage.sql.exec(
      `INSERT INTO communication_messages
        (id, channel, status, subject, content_markdown, audience_json, reach_json, created_by, created_at, updated_at)
       VALUES (?, 'Email', 'Sent', 'Existing Notice', 'Hello', '{}', '{}', 'user-1', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')`,
      messageId,
    );

    applyVersion(adapter, 168);

    const existing = adapter.storage.sql
      .exec<{ readonly id: string; readonly inboundRelayJson: string | null }>(
        "SELECT id, inbound_relay_json AS inboundRelayJson FROM communication_messages WHERE id = ?",
        messageId,
      )
      .toArray()
      .at(0);
    expect(existing).toEqual({ id: messageId, inboundRelayJson: null });

    const aliasId = crypto.randomUUID();
    adapter.storage.sql.exec(
      `INSERT INTO inbound_email_aliases
        (id, label, routing_tag, kind, event_id, rsvp_filter, global_statuses_json, voice_parts_json, enabled, created_by, created_at, updated_at)
       VALUES (?, 'Winter Concert — Attending', 'winter-concert-k7m2x9pq', 'event_rsvp', ?, 'Yes', '["Active"]', '[]', 1, 'user-1', '2026-12-13T00:00:00.000Z', '2026-12-13T00:00:00.000Z')`,
      aliasId,
      eventId,
    );
    adapter.storage.sql.exec(
      `INSERT INTO communication_message_attachments
        (id, message_id, filename, content_type, size_bytes, r2_key, created_at)
       VALUES (?, ?, 'score.pdf', 'application/pdf', 1024, 'org/org-1/inbound-attachments/m1/a1', '2026-12-13T00:00:00.000Z')`,
      crypto.randomUUID(),
      messageId,
    );

    const cleanupPlan = adapter.storage.sql
      .exec<{ readonly detail: string }>(
        `EXPLAIN QUERY PLAN
         SELECT id, r2_key FROM communication_message_attachments
         WHERE cleaned_up_at IS NULL AND created_at <= '2026-12-01T00:00:00.000Z'
         ORDER BY created_at, id LIMIT 25`,
      )
      .toArray()
      .map((row) => row.detail)
      .join(" ");
    expect(cleanupPlan).toContain("idx_comm_attachments_pending_cleanup");

    const eventLookupPlan = adapter.storage.sql
      .exec<{ readonly detail: string }>(
        `EXPLAIN QUERY PLAN
         SELECT id FROM inbound_email_aliases WHERE event_id = ?`,
        eventId,
      )
      .toArray()
      .map((row) => row.detail)
      .join(" ");
    expect(eventLookupPlan).toContain("idx_inbound_email_aliases_event");
  });

  it("v181 adds performance_series table, nullable events columns, and partial indexes", () => {
    const adapter = setupThrough(180);
    const existingEventId = crypto.randomUUID();
    adapter.storage.sql.exec(
      `INSERT INTO events (id, title, type, starts_at, created_at, updated_at)
       VALUES (?, 'Winter Concert', 'Performance', '2027-12-01T19:30:00.000Z', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')`,
      existingEventId,
    );

    applyVersion(adapter, 181);

    const existing = adapter.storage.sql
      .exec<{
        readonly id: string;
        readonly linkedSeriesId: string | null;
        readonly seriesId: string | null;
      }>(
        "SELECT id, series_id AS seriesId, linked_series_id AS linkedSeriesId FROM events WHERE id = ?",
        existingEventId,
      )
      .toArray()
      .at(0);
    expect(existing).toEqual({
      id: existingEventId,
      linkedSeriesId: null,
      seriesId: null,
    });

    const seriesId = crypto.randomUUID();
    adapter.storage.sql.exec(
      `INSERT INTO performance_series (id, name, created_at, updated_at)
       VALUES (?, 'Winter Run', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')`,
      seriesId,
    );
    adapter.storage.sql.exec(
      "UPDATE events SET series_id = ? WHERE id = ?",
      seriesId,
      existingEventId,
    );

    const seriesLookupPlan = adapter.storage.sql
      .exec<{ readonly detail: string }>(
        `EXPLAIN QUERY PLAN
         SELECT id FROM events WHERE series_id = ? ORDER BY starts_at`,
        seriesId,
      )
      .toArray()
      .map((row) => row.detail)
      .join(" ");
    expect(seriesLookupPlan).toContain("idx_events_series_id");

    const rehearsalLookupPlan = adapter.storage.sql
      .exec<{ readonly detail: string }>(
        `EXPLAIN QUERY PLAN
         SELECT id FROM events WHERE linked_series_id = ? ORDER BY starts_at`,
        seriesId,
      )
      .toArray()
      .map((row) => row.detail)
      .join(" ");
    expect(rehearsalLookupPlan).toContain("idx_events_linked_series_id");
    adapter.db.close();
  });

  it("v182 adds bookkeeping tables, constraints, and justified indexes", () => {
    const adapter = setupThrough(181);
    applyVersion(adapter, 182);

    const catId = crypto.randomUUID();
    adapter.storage.sql.exec(
      `INSERT INTO bookkeeping_categories
        (id, name, kind, form990_line, functional_class, system_key, built_in, archived, sort_order, created_at, updated_at)
       VALUES (?, 'Ticket sales', 'income', 'program_service_revenue', NULL, 'tickets', 1, 0, 20, '2026-12-29T00:00:00.000Z', '2026-12-29T00:00:00.000Z')`,
      catId,
    );
    // Expense category requires functional_class
    expect(() => {
      adapter.storage.sql.exec(
        `INSERT INTO bookkeeping_categories
          (id, name, kind, form990_line, functional_class, system_key, built_in, archived, sort_order, created_at, updated_at)
         VALUES (?, 'Bad expense', 'expense', NULL, NULL, NULL, 0, 0, 10, '2026-12-29T00:00:00.000Z', '2026-12-29T00:00:00.000Z')`,
        crypto.randomUUID(),
      );
    }).toThrow();

    // Unique derived entry source key prevents duplicate postings
    const entryId = crypto.randomUUID();
    adapter.storage.sql.exec(
      `INSERT INTO ledger_entries
        (id, account, entry_date, amount_cents, entry_kind, category_id, source_type, source_id, source_role, created_by, updated_by, created_at, updated_at)
       VALUES (?, 'stripe_balance', '2026-01-15', 5000, 'income', ?, 'ticket', 'order-1', 'gross', 'sys', 'sys', '2026-01-15T00:00:00.000Z', '2026-01-15T00:00:00.000Z')`,
      entryId,
      catId,
    );
    expect(() => {
      adapter.storage.sql.exec(
        `INSERT INTO ledger_entries
          (id, account, entry_date, amount_cents, entry_kind, category_id, source_type, source_id, source_role, created_by, updated_by, created_at, updated_at)
         VALUES (?, 'stripe_balance', '2026-01-15', 5000, 'income', ?, 'ticket', 'order-1', 'gross', 'sys', 'sys', '2026-01-15T00:00:00.000Z', '2026-01-15T00:00:00.000Z')`,
        crypto.randomUUID(),
        catId,
      );
    }).toThrow();

    const plan = adapter.storage.sql
      .exec<{ readonly detail: string }>(
        `EXPLAIN QUERY PLAN
         SELECT id, amount_cents FROM ledger_entries
         WHERE account = 'bank' AND entry_date >= '2026-01-01'
         ORDER BY entry_date, id`,
      )
      .toArray()
      .map((row) => row.detail)
      .join(" ");
    expect(plan).toContain("idx_ledger_entries_account_date");
    adapter.db.close();
  });

  it("v183 adds cleared_entry_ids_json to reconciliations while preserving existing rows", () => {
    const adapter = setupThrough(182);
    const recId = crypto.randomUUID();
    adapter.storage.sql.exec(
      `INSERT INTO reconciliations
        (id, account, statement_end_date, opening_balance_cents, statement_ending_balance_cents, cleared_net_cents, status, created_at)
       VALUES (?, 'bank', '2026-01-31', 10000, 15000, 5000, 'completed', '2026-02-01T00:00:00.000Z')`,
      recId,
    );
    applyVersion(adapter, 183);

    const row = adapter.storage.sql
      .exec<{
        readonly cleared_entry_ids_json: string;
        readonly id: string;
        readonly status: string;
      }>("SELECT id, status, cleared_entry_ids_json FROM reconciliations WHERE id = ?", recId)
      .toArray()
      .at(0);
    expect(row).toEqual({
      cleared_entry_ids_json: "[]",
      id: recId,
      status: "completed",
    });
    adapter.db.close();
  });
});
