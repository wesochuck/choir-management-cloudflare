import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it } from "vitest";

import { toSupportedValue } from "../organization/contactTestkit";
import {
  authorizeOrganization,
  authorizeOrganizationAuthStatus,
  authorizeOrganizationMember,
  MEMBER_ACTIVITY_TOUCH_INTERVAL_MS,
  type OrganizationAuthDatabase,
} from "./authorizeOrganization";

function readMemberLastActiveAt(raw: DatabaseSync, memberId: string): number | null {
  const row: unknown = raw.prepare("SELECT lastActiveAt FROM member WHERE id = ?").get(memberId);
  if (typeof row === "object" && row !== null && "lastActiveAt" in row) {
    return typeof row.lastActiveAt === "number" ? row.lastActiveAt : null;
  }
  return null;
}

function createControlD1Harness(): {
  readonly close: () => void;
  readonly database: OrganizationAuthDatabase;
  readonly raw: DatabaseSync;
} {
  const raw = new DatabaseSync(":memory:");
  const directory = new URL("../control/migrations/", import.meta.url);
  for (const file of readdirSync(directory)
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    raw.exec(readFileSync(new URL(file, directory), "utf8"));
  }

  const database: OrganizationAuthDatabase = {
    prepare(query: string) {
      return {
        bind(...values: unknown[]) {
          const boundValues: SQLInputValue[] = values.map(toSupportedValue);
          return {
            first<T = Record<string, unknown>>() {
              const row = raw.prepare(query).get(...boundValues);
              // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Node SQLite test adapter mirrors D1's caller-declared row shape.
              return Promise.resolve((row ?? null) as T | null);
            },
            run() {
              const info = raw.prepare(query).run(...boundValues);
              return Promise.resolve({
                meta: { changes: Number(info.changes) },
                results: [],
                success: true,
              });
            },
          };
        },
      };
    },
  };

  return {
    close: () => {
      raw.close();
    },
    database,
    raw,
  };
}

describe("authorizeOrganization", () => {
  const membership = {
    active: true,
    mfaRequired: false,
    organizationId: "organization-alpha",
    profileLinked: true,
    role: "administrator",
    userId: "user-1",
  } as const;

  it("accepts a membership only for the host-resolved Organization", () => {
    expect(authorizeOrganization("organization-alpha", membership)).toEqual({
      ok: true,
      value: membership,
    });
  });

  it("rejects a membership from another Organization", () => {
    expect(authorizeOrganization("organization-bravo", membership)).toMatchObject({
      error: { code: "forbidden" },
      ok: false,
    });
  });
});

describe("authorizeOrganizationMember lastActiveAt tracking", () => {
  it("records org-scoped lastActiveAt, throttles updates within the window, and never touches other orgs", async () => {
    const harness = createControlD1Harness();
    try {
      const { database, raw } = harness;
      raw
        .prepare(
          `INSERT INTO organizations (id, slug, name, lifecycle_state, durable_object_key, created_at, updated_at, mfa_required)
           VALUES
             ('org-alpha', 'alpha', 'Alpha Choir', 'active', 'org-alpha', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', 0),
             ('org-bravo', 'bravo', 'Bravo Choir', 'active', 'org-bravo', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', 0)`,
        )
        .run();
      raw
        .prepare(
          `INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt)
           VALUES ('user-1', 'Singer One', 'singer@example.test', 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
        )
        .run();
      raw
        .prepare(
          `INSERT INTO member (id, organizationId, userId, role, createdAt)
           VALUES
             ('mem-alpha', 'org-alpha', 'user-1', 'member', '2026-01-02T00:00:00.000Z'),
             ('mem-bravo', 'org-bravo', 'user-1', 'member', '2026-01-02T00:00:00.000Z')`,
        )
        .run();

      const t0 = new Date("2026-06-01T12:00:00.000Z");
      const first = await authorizeOrganizationMember(database, "org-alpha", "sess-1", "user-1", {
        now: t0,
      });
      expect(first.ok).toBe(true);

      expect(readMemberLastActiveAt(raw, "mem-alpha")).toBe(t0.getTime());
      expect(readMemberLastActiveAt(raw, "mem-bravo")).toBeNull();

      // Within the 15-minute throttle window, lastActiveAt does not rewrite.
      const tWithin = new Date(t0.getTime() + MEMBER_ACTIVITY_TOUCH_INTERVAL_MS - 1_000);
      await authorizeOrganizationMember(database, "org-alpha", "sess-1", "user-1", {
        now: tWithin,
      });
      expect(readMemberLastActiveAt(raw, "mem-alpha")).toBe(t0.getTime());

      // Once the throttle window elapses, lastActiveAt advances.
      const tLater = new Date(t0.getTime() + MEMBER_ACTIVITY_TOUCH_INTERVAL_MS);
      await authorizeOrganizationMember(database, "org-alpha", "sess-1", "user-1", {
        now: tLater,
      });
      expect(readMemberLastActiveAt(raw, "mem-alpha")).toBe(tLater.getTime());
    } finally {
      harness.close();
    }
  });

  it("does not stamp lastActiveAt when MFA is required and not yet satisfied", async () => {
    const harness = createControlD1Harness();
    try {
      const { database, raw } = harness;
      raw
        .prepare(
          `INSERT INTO organizations (id, slug, name, lifecycle_state, durable_object_key, created_at, updated_at, mfa_required)
           VALUES ('org-mfa', 'mfa', 'MFA Choir', 'active', 'org-mfa', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', 1)`,
        )
        .run();
      raw
        .prepare(
          `INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt)
           VALUES ('user-1', 'Admin One', 'admin@example.test', 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
        )
        .run();
      raw
        .prepare(
          `INSERT INTO member (id, organizationId, userId, role, createdAt)
           VALUES ('mem-mfa', 'org-mfa', 'user-1', 'admin', '2026-01-02T00:00:00.000Z')`,
        )
        .run();

      const t0 = new Date("2026-06-01T12:00:00.000Z");
      const statusCheck = await authorizeOrganizationMember(
        database,
        "org-mfa",
        "sess-1",
        "user-1",
        { enforceMfa: false, now: t0 },
      );
      expect(statusCheck.ok).toBe(true);
      expect(readMemberLastActiveAt(raw, "mem-mfa")).toBeNull();
    } finally {
      harness.close();
    }
  });
});

describe("authorizeOrganizationMember scoped Box Office and Website Editor access", () => {
  it("isolates box_office, website_editor, and additive Member grants across scopes", async () => {
    const harness = createControlD1Harness();
    try {
      const { database, raw } = harness;
      raw
        .prepare(
          `INSERT INTO organizations (id, slug, name, lifecycle_state, durable_object_key, created_at, updated_at, mfa_required)
           VALUES ('org-alpha', 'alpha', 'Alpha Choir', 'active', 'org-alpha', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', 0)`,
        )
        .run();
      raw
        .prepare(
          `INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt)
           VALUES
             ('user-plain', 'Plain Member', 'plain@example.test', 1, '2026-01-01', '2026-01-01'),
             ('user-bo-member', 'Member BO', 'member-bo@example.test', 1, '2026-01-01', '2026-01-01'),
             ('user-both', 'Member Both', 'both@example.test', 1, '2026-01-01', '2026-01-01'),
             ('user-bo-only', 'BO Only', 'bo-only@example.test', 1, '2026-01-01', '2026-01-01'),
             ('user-web-only', 'Web Only', 'web-only@example.test', 1, '2026-01-01', '2026-01-01')`,
        )
        .run();
      raw
        .prepare(
          `INSERT INTO member (id, organizationId, userId, role, createdAt, websiteEditor, boxOffice)
           VALUES
             ('mem-plain', 'org-alpha', 'user-plain', 'member', '2026-01-02', 0, 0),
             ('mem-bo-member', 'org-alpha', 'user-bo-member', 'member', '2026-01-02', 0, 1),
             ('mem-both', 'org-alpha', 'user-both', 'member', '2026-01-02', 1, 1),
             ('mem-bo-only', 'org-alpha', 'user-bo-only', 'box_office', '2026-01-02', 0, 0),
             ('mem-web-only', 'org-alpha', 'user-web-only', 'website_editor', '2026-01-02', 0, 0)`,
        )
        .run();

      // Standalone box_office fails closed on default & website scopes, succeeds on shell/box_office/member_or_box_office.
      expect(
        (await authorizeOrganizationMember(database, "org-alpha", "s1", "user-bo-only")).ok,
      ).toBe(false);
      expect(
        (
          await authorizeOrganizationMember(database, "org-alpha", "s1", "user-bo-only", {
            scope: "website",
          })
        ).ok,
      ).toBe(false);
      for (const scope of ["shell", "box_office", "member_or_box_office"] as const) {
        const res = await authorizeOrganizationMember(database, "org-alpha", "s1", "user-bo-only", {
          scope,
        });
        expect(res).toMatchObject({
          ok: true,
          value: { boxOffice: true, boxOfficeOnly: true, role: "member" },
        });
      }

      // Standalone website_editor cannot enter box_office or member_or_box_office scopes.
      for (const scope of ["box_office", "member_or_box_office"] as const) {
        expect(
          (
            await authorizeOrganizationMember(database, "org-alpha", "s1", "user-web-only", {
              scope,
            })
          ).ok,
        ).toBe(false);
      }

      // Plain member is denied box_office scope, allowed member_or_box_office.
      expect(
        await authorizeOrganizationMember(database, "org-alpha", "s1", "user-plain", {
          scope: "box_office",
        }),
      ).toMatchObject({ error: { code: "forbidden" }, ok: false });
      expect(
        (
          await authorizeOrganizationMember(database, "org-alpha", "s1", "user-plain", {
            scope: "member_or_box_office",
          })
        ).ok,
      ).toBe(true);

      // Member with boxOffice=1 succeeds on default and box_office, denied on website.
      const boMember = await authorizeOrganizationMember(
        database,
        "org-alpha",
        "s1",
        "user-bo-member",
        { scope: "box_office" },
      );
      expect(boMember).toMatchObject({ ok: true, value: { boxOffice: true, role: "member" } });
      if (boMember.ok) expect(boMember.value.boxOfficeOnly).toBeUndefined();
      expect(
        (
          await authorizeOrganizationMember(database, "org-alpha", "s1", "user-bo-member", {
            scope: "website",
          })
        ).ok,
      ).toBe(false);

      // Member holding both grants succeeds on both website and box_office.
      expect(
        await authorizeOrganizationMember(database, "org-alpha", "s1", "user-both", {
          scope: "website",
        }),
      ).toMatchObject({
        ok: true,
        value: { boxOffice: true, role: "member", websiteEditor: true },
      });
      expect(
        await authorizeOrganizationMember(database, "org-alpha", "s1", "user-both", {
          scope: "box_office",
        }),
      ).toMatchObject({
        ok: true,
        value: { boxOffice: true, role: "member", websiteEditor: true },
      });
    } finally {
      harness.close();
    }
  });
});

describe("authorizeOrganizationAuthStatus consolidated lookup", () => {
  it("combines membership, org MFA, platform MFA, passkey state, and defers lastActiveAt via waitUntil", async () => {
    const harness = createControlD1Harness();
    try {
      const { database, raw } = harness;
      raw
        .prepare(
          `INSERT INTO organizations (id, slug, name, lifecycle_state, durable_object_key, created_at, updated_at, mfa_required)
           VALUES ('org-alpha', 'alpha', 'Alpha Choir', 'active', 'org-alpha', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', 1)`,
        )
        .run();
      raw
        .prepare(
          `INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt, twoFactorEnabled)
           VALUES ('user-admin', 'Platform Admin', 'pa@example.test', 1, '2026-01-01', '2026-01-01', 1)`,
        )
        .run();
      raw
        .prepare(
          `INSERT INTO twoFactor (id, secret, backupCodes, userId, verified)
           VALUES ('tf-1', 'secret', '[]', 'user-admin', 1)`,
        )
        .run();
      raw
        .prepare(
          `INSERT INTO member (id, organizationId, userId, profileId, role, createdAt)
           VALUES ('mem-admin', 'org-alpha', 'user-admin', 'profile-123', 'admin', '2026-01-02')`,
        )
        .run();
      raw
        .prepare(
          `INSERT INTO platform_administrators
             (user_id, granted_by, granted_at, mfa_enrolled_at, recovery_codes_confirmed_at, revoked_at)
           VALUES ('user-admin', 'system', '2026-01-01', '2026-01-01', '2026-01-01', NULL)`,
        )
        .run();
      raw
        .prepare(
          `INSERT INTO passkey (id, name, publicKey, userId, credentialID, counter, deviceType, backedUp, createdAt)
           VALUES ('pk-1', 'Laptop', 'pubkey', 'user-admin', 'cred-1', 0, 'singleDevice', 0, '2026-01-01')`,
        )
        .run();
      const t0 = new Date("2026-06-01T12:00:00.000Z");
      raw
        .prepare(
          `INSERT INTO session (id, expiresAt, token, createdAt, updatedAt, userId)
           VALUES ('sess-1', ?, 'tok-1', ?, ?, 'user-admin')`,
        )
        .run(t0.getTime() + 3_600_000, t0.getTime(), t0.getTime());
      raw
        .prepare(
          `INSERT INTO organization_mfa_assertions (session_id, organization_id, user_id, method, verified_at, expires_at)
           VALUES ('sess-1', 'org-alpha', 'user-admin', 'totp', ?, ?)`,
        )
        .run(t0.getTime(), t0.getTime() + 60_000);

      const backgroundTasks: Promise<unknown>[] = [];
      const result = await authorizeOrganizationAuthStatus(
        database,
        "org-alpha",
        "sess-1",
        "user-admin",
        {
          now: t0,
          scope: "shell",
          waitUntil: (promise) => {
            backgroundTasks.push(promise);
          },
        },
      );

      expect(result).toEqual({
        ok: true,
        value: {
          authorization: {
            active: true,
            mfaRequired: true,
            organizationId: "org-alpha",
            profileId: "profile-123",
            profileLinked: true,
            role: "administrator",
            userId: "user-admin",
          },
          mfaRequired: true,
          mfaSatisfied: true,
          mfaSatisfiedBy: "totp",
          mfaVerifiedUntil: t0.getTime() + 60_000,
          platformMfaStatus: {
            activePlatformAdministrator: true,
            enrollmentComplete: true,
            hasPasskey: true,
            twoFactorEnabled: true,
          },
          twoFactorEnabled: true,
          twoFactorVerified: true,
        },
      });
      expect(backgroundTasks).toHaveLength(1);
      await Promise.all(backgroundTasks);
      expect(readMemberLastActiveAt(raw, "mem-admin")).toBe(t0.getTime());
    } finally {
      harness.close();
    }
  });
});
