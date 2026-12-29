import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";

const migrationDirectory = new URL("./migrations/", import.meta.url);
const migrationFiles = readdirSync(migrationDirectory)
  .filter((file) => file.endsWith(".sql"))
  .sort();
const baseline = "0025_checkout_reminder_email_routes.sql";

const populatedUpgrades = [
  {
    file: "0026_member_last_active_at.sql",
    exercise: (db: DatabaseSync, upgrade: () => void) => {
      const date = "2026-01-01T00:00:00.000Z";
      db.prepare(
        `INSERT INTO organizations (id, slug, name, lifecycle_state, durable_object_key, created_at, updated_at)
         VALUES ('org-1', 'alpha', 'Alpha Choir', 'active', 'org-1', ?, ?)`,
      ).run(date, date);
      db.prepare(
        `INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt)
         VALUES ('user-1', 'Singer One', 'singer@example.test', 1, ?, ?)`,
      ).run(date, date);
      db.prepare(
        `INSERT INTO member (id, organizationId, userId, role, createdAt, profileId)
         VALUES ('mem-1', 'org-1', 'user-1', 'member', ?, '11111111-1111-4111-8111-111111111111')`,
      ).run(date);

      // The membership projection used by code that predates lastActiveAt.
      const readMembership = () =>
        db
          .prepare("SELECT id, organizationId, profileId, userId, role FROM member WHERE id = ?")
          .get("mem-1");
      const membership = readMembership();
      expect(membership).toEqual({
        id: "mem-1",
        organizationId: "org-1",
        profileId: "11111111-1111-4111-8111-111111111111",
        role: "member",
        userId: "user-1",
      });

      upgrade();

      const readActivity = () =>
        db.prepare("SELECT lastActiveAt FROM member WHERE id = ?").get("mem-1");
      expect(readActivity()).toEqual({ lastActiveAt: null });
      const timestamp = 1_780_000_000_000;
      db.prepare("UPDATE member SET lastActiveAt = ? WHERE id = ?").run(timestamp, "mem-1");
      expect(readActivity()).toEqual({ lastActiveAt: timestamp });
      expect(readMembership()).toEqual(membership);
    },
  },
  {
    file: "0027_member_website_editor.sql",
    exercise: (db: DatabaseSync, upgrade: () => void) => {
      db.exec(`
        INSERT INTO organizations (id, slug, name, lifecycle_state, durable_object_key, created_at, updated_at)
          VALUES ('org', 'alpha', 'Alpha', 'active', 'org', '2026-01-01', '2026-01-01');
        INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt)
          VALUES ('user', 'Singer', 'singer@example.test', 1, 1, 1),
                 ('editor', 'Editor', 'editor@example.test', 1, 1, 1);
        INSERT INTO member (id, organizationId, userId, role, createdAt, profileId, lastActiveAt)
          VALUES ('member', 'org', 'user', 'member', 1, 'profile', 2);
        INSERT INTO invitation (id, organizationId, email, role, status, expiresAt, createdAt, inviterId)
          VALUES ('invite', 'org', 'editor@example.test', 'member', 'pending', 2, 1, 'user');
        INSERT INTO organization_roster_invite_links
          (id, organization_id, label, created_by_user_id, created_at, expires_at, nonce)
          VALUES ('link', 'org', 'Join', 'user', 1, 2, 'nonce');
        INSERT INTO organization_roster_invite_enrollments
          (id, organization_id, link_id, user_id, profile_id, membership_id, idempotency_key,
           request_digest, state, reservation_lease_expires_at, created_at, updated_at, canonical_profile_id, profile_mode)
          VALUES ('enrollment', 'org', 'link', 'user', 'profile', 'member', 'key', 'digest', 'completed', 2, 1, 1, 'profile', 'existing');
        INSERT INTO organization_profile_reconciliations
          (id, organization_id, membership_id, source_profile_id, target_profile_id, idempotency_key,
           state, preview_revision, request_digest, actor_user_id, created_at, updated_at, field_choices_json)
          VALUES ('reconcile', 'org', 'member', 'source', 'profile', 'key', 'completed', 'revision', 'digest', 'user', 1, 1, '{}');
      `);
      const readPrevious = () => [
        db.prepare("SELECT id, role, profileId, lastActiveAt FROM member").all(),
        db.prepare("SELECT * FROM invitation").all(),
        db.prepare("SELECT * FROM organization_roster_invite_enrollments").all(),
        db.prepare("SELECT * FROM organization_profile_reconciliations").all(),
      ];
      const prior = readPrevious();
      upgrade();
      expect(readPrevious()).toEqual(prior);
      db.exec(`
        UPDATE member SET websiteEditor = 1 WHERE id = 'member';
        UPDATE invitation SET role = 'website_editor' WHERE id = 'invite';
        INSERT INTO member (id, organizationId, userId, role, createdAt)
          VALUES ('editor', 'org', 'editor', 'website_editor', 1);
      `);
      expect(
        db.prepare("SELECT role, websiteEditor FROM member WHERE id = 'member'").get(),
      ).toEqual({ role: "member", websiteEditor: 1 });
      expect(() => {
        db.exec("UPDATE member SET profileId = 'other' WHERE id = 'editor'");
      }).toThrow();
    },
  },
  {
    file: "0028_member_box_office.sql",
    exercise: (db: DatabaseSync, upgrade: () => void) => {
      db.exec(`
        INSERT INTO organizations (id, slug, name, lifecycle_state, durable_object_key, created_at, updated_at)
          VALUES ('org', 'alpha', 'Alpha', 'active', 'org', '2026-01-01', '2026-01-01');
        INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt)
          VALUES ('user', 'Singer', 'singer@example.test', 1, 1, 1),
                 ('editor', 'Editor', 'editor@example.test', 1, 1, 1),
                 ('boxoffice', 'Box Office', 'boxoffice@example.test', 1, 1, 1);
        INSERT INTO member (id, organizationId, userId, role, createdAt, profileId, lastActiveAt, websiteEditor)
          VALUES ('member', 'org', 'user', 'member', 1, 'profile', 2, 1),
                 ('editor', 'org', 'editor', 'website_editor', 1, NULL, NULL, 0);
        INSERT INTO invitation (id, organizationId, email, role, status, expiresAt, createdAt, inviterId)
          VALUES ('invite', 'org', 'boxoffice@example.test', 'website_editor', 'pending', 2, 1, 'user');
        INSERT INTO organization_roster_invite_links
          (id, organization_id, label, created_by_user_id, created_at, expires_at, nonce)
          VALUES ('link', 'org', 'Join', 'user', 1, 2, 'nonce');
        INSERT INTO organization_roster_invite_enrollments
          (id, organization_id, link_id, user_id, profile_id, membership_id, idempotency_key,
           request_digest, state, reservation_lease_expires_at, created_at, updated_at, canonical_profile_id, profile_mode)
          VALUES ('enrollment', 'org', 'link', 'user', 'profile', 'member', 'key', 'digest', 'completed', 2, 1, 1, 'profile', 'existing');
        INSERT INTO organization_profile_reconciliations
          (id, organization_id, membership_id, source_profile_id, target_profile_id, idempotency_key,
           state, preview_revision, request_digest, actor_user_id, created_at, updated_at, field_choices_json)
          VALUES ('reconcile', 'org', 'member', 'source', 'profile', 'key', 'completed', 'revision', 'digest', 'user', 1, 1, '{}');
      `);
      const readPrevious = () => [
        db
          .prepare(
            "SELECT id, role, profileId, lastActiveAt, websiteEditor FROM member ORDER BY id",
          )
          .all(),
        db.prepare("SELECT * FROM invitation").all(),
        db.prepare("SELECT * FROM organization_roster_invite_enrollments").all(),
        db.prepare("SELECT * FROM organization_profile_reconciliations").all(),
      ];
      const prior = readPrevious();
      upgrade();
      expect(readPrevious()).toEqual(prior);
      db.exec(`
        UPDATE member SET boxOffice = 1 WHERE id = 'member';
        UPDATE invitation SET role = 'box_office' WHERE id = 'invite';
        INSERT INTO member (id, organizationId, userId, role, createdAt)
          VALUES ('boxoffice', 'org', 'boxoffice', 'box_office', 1);
      `);
      expect(
        db.prepare("SELECT role, websiteEditor, boxOffice FROM member WHERE id = 'member'").get(),
      ).toEqual({ boxOffice: 1, role: "member", websiteEditor: 1 });
      expect(() => {
        db.exec("UPDATE member SET profileId = 'other' WHERE id = 'boxoffice'");
      }).toThrow();
    },
  },
  {
    file: "0029_inbound_email_aliases.sql",
    exercise(db: DatabaseSync, upgrade: () => void) {
      db.exec(`
        INSERT INTO organizations (id, name, slug, lifecycle_state, durable_object_key, created_at, updated_at)
          VALUES ('org-a', 'Choir A', 'choir-a', 'active', 'org-a', 1, 1);
        INSERT INTO organizations (id, name, slug, lifecycle_state, durable_object_key, created_at, updated_at)
          VALUES ('org-b', 'Choir B', 'choir-b', 'active', 'org-b', 1, 1);
        INSERT INTO email_provider_routes
          (id, provider, source_kind, source_id, organization_id, destination, provider_message_id, state, created_at, accepted_at, updated_at)
          VALUES ('route-1', 'cloudflare_email', 'communication_delivery', 'del-1', 'org-a', 'singer@example.test', 'msg-1', 'accepted', '2026-12-13T00:00:00.000Z', '2026-12-13T00:00:01.000Z', '2026-12-13T00:00:01.000Z');
      `);
      const priorRoutes = db
        .prepare(
          "SELECT id, source_kind, destination, state FROM email_provider_routes ORDER BY id",
        )
        .all();
      upgrade();
      expect(
        db
          .prepare(
            "SELECT id, source_kind, destination, state FROM email_provider_routes ORDER BY id",
          )
          .all(),
      ).toEqual(priorRoutes);
      db.exec(`
        INSERT INTO email_provider_routes
          (id, provider, source_kind, source_id, organization_id, destination, provider_message_id, state, created_at, accepted_at, updated_at)
          VALUES ('route-2', 'cloudflare_email', 'inbound_relay_receipt', 'receipt-1', 'org-a', 'director@example.test', 'msg-2', 'accepted', '2026-12-13T00:00:00.000Z', '2026-12-13T00:00:01.000Z', '2026-12-13T00:00:01.000Z');
        INSERT INTO inbound_email_alias_routes
          (id, organization_id, alias_id, routing_tag, status, created_at, updated_at)
          VALUES ('alias-route-1', 'org-a', 'alias-1', 'winter-concert-k7m2x9pq', 'active', '2026-12-13T00:00:00.000Z', '2026-12-13T00:00:00.000Z');
      `);
      expect(() => {
        db.exec(`
          INSERT INTO inbound_email_alias_routes
            (id, organization_id, alias_id, routing_tag, status, created_at, updated_at)
            VALUES ('alias-route-2', 'org-b', 'alias-2', 'winter-concert-k7m2x9pq', 'active', '2026-12-13T00:00:00.000Z', '2026-12-13T00:00:00.000Z');
        `);
      }).toThrow();
    },
  },
  {
    file: "0030_unified_email_routes.sql",
    exercise(db: DatabaseSync, upgrade: () => void) {
      db.exec(`
        INSERT INTO organizations (id, name, slug, lifecycle_state, durable_object_key, created_at, updated_at)
          VALUES ('org-a', 'Choir A', 'choir-a', 'active', 'org-a', 1, 1);
        INSERT INTO email_provider_routes
          (id, provider, source_kind, source_id, organization_id, destination, provider_message_id, state, created_at, accepted_at, updated_at)
          VALUES ('route-1', 'cloudflare_email', 'communication_delivery', 'del-1', 'org-a', 'singer@example.test', 'msg-1', 'accepted', '2026-12-23T00:00:00.000Z', '2026-12-23T00:00:01.000Z', '2026-12-23T00:00:01.000Z');
      `);
      const priorRoutes = db
        .prepare(
          "SELECT id, source_kind, destination, state FROM email_provider_routes ORDER BY id",
        )
        .all();
      upgrade();
      expect(
        db
          .prepare(
            "SELECT id, source_kind, destination, state FROM email_provider_routes ORDER BY id",
          )
          .all(),
      ).toEqual(priorRoutes);
      db.exec(`
        INSERT INTO email_provider_routes
          (id, provider, source_kind, source_id, organization_id, destination, provider_message_id, state, created_at, accepted_at, updated_at)
          VALUES
            ('route-2', 'cloudflare_email', 'ticket_gift', 'gift-1', 'org-a', 'friend@example.test', 'msg-2', 'accepted', '2026-12-23T00:00:00.000Z', '2026-12-23T00:00:01.000Z', '2026-12-23T00:00:01.000Z'),
            ('route-3', 'cloudflare_email', 'ticket_lookup', 'lookup-1', 'org-a', 'buyer@example.test', 'msg-3', 'accepted', '2026-12-23T00:00:00.000Z', '2026-12-23T00:00:01.000Z', '2026-12-23T00:00:01.000Z'),
            ('route-4', 'cloudflare_email', 'organization_invitation', 'inv-1', 'org-a', 'new@example.test', 'msg-4', 'accepted', '2026-12-23T00:00:00.000Z', '2026-12-23T00:00:01.000Z', '2026-12-23T00:00:01.000Z');
      `);
    },
  },
  {
    file: "0031_member_treasurer.sql",
    exercise: (db: DatabaseSync, upgrade: () => void) => {
      db.exec(`
        INSERT INTO organizations (id, name, slug, lifecycle_state, durable_object_key, created_at, updated_at)
          VALUES ('org-a', 'Choir A', 'choir-a', 'active', 'org-a', 1, 1);
        INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt)
          VALUES
            ('user-owner', 'Owner', 'owner@example.test', 1, 1, 1),
            ('user-member', 'Member', 'member@example.test', 1, 1, 1),
            ('user-treasurer', 'Treasurer', 'treasurer@example.test', 1, 1, 1);
        INSERT INTO member (id, organizationId, userId, role, createdAt, profileId, websiteEditor, boxOffice)
          VALUES
            ('mem-owner', 'org-a', 'user-owner', 'owner', 1, 'profile-owner', 0, 0),
            ('mem-member', 'org-a', 'user-member', 'member', 1, 'profile-member', 1, 1);
        INSERT INTO invitation (id, organizationId, email, role, status, expiresAt, createdAt, inviterId)
          VALUES ('inv-1', 'org-a', 'invitee@example.test', 'box_office', 'pending', 9999999999999, 1, 'user-owner');
      `);
      upgrade();
      const priorMember = db
        .prepare(
          "SELECT role, websiteEditor, boxOffice, treasurer FROM member WHERE id = 'mem-member'",
        )
        .get() as { boxOffice: number; role: string; treasurer: number; websiteEditor: number };
      expect(priorMember).toEqual({ role: "member", websiteEditor: 1, boxOffice: 1, treasurer: 0 });
      db.exec(`
        INSERT INTO member (id, organizationId, userId, role, createdAt, profileId, treasurer)
          VALUES ('mem-treasurer', 'org-a', 'user-treasurer', 'treasurer', 1, NULL, 1);
        INSERT INTO invitation (id, organizationId, email, role, status, expiresAt, createdAt, inviterId)
          VALUES ('inv-treasurer', 'org-a', 'books@example.test', 'treasurer', 'pending', 9999999999999, 1, 'user-owner');
      `);
      expect(() => {
        db.exec(`
          INSERT INTO member (id, organizationId, userId, role, createdAt, profileId)
            VALUES ('mem-bad', 'org-a', 'user-treasurer', 'treasurer', 1, 'profile-should-fail');
        `);
      }).toThrow();
    },
  },
];

it("requires a populated upgrade and prior-schema compatibility case for each new D1 migration", () => {
  expect(migrationFiles).toContain(baseline);
  expect(migrationFiles.filter((file) => file > baseline)).toEqual(
    populatedUpgrades.map(({ file }) => file),
  );
});

it.each(populatedUpgrades)(
  "upgrades populated control-plane data with $file",
  ({ file, exercise }) => {
    const db = new DatabaseSync(":memory:");
    try {
      const apply = (name: string): void => {
        db.exec(readFileSync(new URL(name, migrationDirectory), "utf8"));
      };
      for (const migration of migrationFiles) {
        if (migration >= file) break;
        apply(migration);
      }
      exercise(db, () => {
        apply(file);
      });
      expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    } finally {
      db.close();
    }
  },
);
