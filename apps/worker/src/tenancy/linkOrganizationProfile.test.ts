import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";

import type { Env } from "../env";
import { descriptorValue, toSupportedValue } from "../organization/contactTestkit";
import { linkOrganizationProfile } from "./linkOrganizationProfile";

function createMigratedControlDb() {
  const raw = new DatabaseSync(":memory:");
  const directory = new URL("../control/migrations/", import.meta.url);
  for (const file of readdirSync(directory)
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    raw.exec(readFileSync(new URL(file, directory), "utf8"));
  }

  function makePrepared(query: string, bound: readonly SQLInputValue[] = []) {
    return {
      bind(...values: readonly unknown[]) {
        return makePrepared(query, values.map(toSupportedValue));
      },
      first<T>() {
        const row = raw.prepare(query).get(...bound);
        // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Node SQLite test adapter mirrors D1's caller-declared row shape.
        return Promise.resolve((row ?? null) as T | null);
      },
      run() {
        const info = raw.prepare(query).run(...bound);
        return Promise.resolve({
          meta: {
            changed_db: info.changes > 0,
            changes: Number(info.changes),
            duration: 0,
            last_row_id: Number(info.lastInsertRowid),
            rows_read: 0,
            rows_written: Number(info.changes),
            size_after: 0,
          },
          results: [],
          success: true,
        });
      },
    };
  }

  const db = {
    prepare(query: string) {
      return makePrepared(query);
    },
    async batch(statements: readonly ReturnType<typeof makePrepared>[]) {
      const results = [];
      for (const stmt of statements) {
        results.push(await stmt.run());
      }
      return results;
    },
  };

  return {
    close: () => {
      raw.close();
    },
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- test-only SQLite-backed D1 adapter
    db: db as unknown as D1Database,
    raw,
  };
}

describe("linkOrganizationProfile (R3 #16)", () => {
  it("applies reconciliation guard and checks meta.changes === 1 even for manual links", async () => {
    const harness = createMigratedControlDb();
    try {
      const now = "2026-06-01T00:00:00.000Z";
      harness.raw
        .prepare(
          `INSERT INTO organizations (id, slug, name, lifecycle_state, durable_object_key, created_at, updated_at)
           VALUES ('org-1', 'alpha', 'Alpha Choir', 'active', 'org-1', ?, ?)`,
        )
        .run(now, now);
      harness.raw
        .prepare(
          `INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt)
           VALUES ('user-1', 'Singer', 'singer@example.test', 1, 1, 1)`,
        )
        .run();
      harness.raw
        .prepare(
          `INSERT INTO member (id, organizationId, userId, role, createdAt, profileId)
           VALUES ('mem-1', 'org-1', 'user-1', 'member', 1, NULL)`,
        )
        .run();

      const profileId = "11111111-1111-4111-8111-111111111111";
      const stub = {
        profileRpc: vi.fn(() =>
          Promise.resolve({
            headers: [],
            ok: true,
            status: 200,
            value: { id: profileId },
          }),
        ),
        resolveCanonicalProfileId: vi.fn(() => {
          harness.raw
            .prepare(
              `INSERT INTO organization_profile_reconciliations
                (id, organization_id, membership_id, source_profile_id, target_profile_id,
                 idempotency_key, state, preview_revision, request_digest, actor_user_id, created_at, updated_at)
               VALUES ('rec-race', 'org-1', 'mem-1', ?, ?, 'race-key', 'reserved', 'rev', 'digest', 'user-1', 1, 1)`,
            )
            .run(profileId, "22222222-2222-4222-8222-222222222222");
          return Promise.resolve(profileId);
        }),
      };

      // Inject a concurrent reconciliation row after the preflight check by intercepting resolveCanonicalProfileId
      // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- test-only partial Env
      const fakeEnv = {
        CONTROL_DB: harness.db,
        ORGANIZATION_STORE: {
          getByName: () => stub,
        },
      } as unknown as Env;

      const result = await linkOrganizationProfile(fakeEnv, {
        actorUserId: "user-1",
        membershipId: "mem-1",
        organizationId: "org-1",
        profileId,
        requestId: "33333333-3333-4333-8333-333333333333",
        requireUnlinked: false,
        source: "manual",
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("conflict");
      }
      const member = harness.raw.prepare("SELECT profileId FROM member WHERE id = 'mem-1'").get();
      expect(member ? descriptorValue(member, "profileId") : undefined).toBeNull();
    } finally {
      harness.close();
    }
  });

  it("rejects linking a profile to a standalone treasurer membership without hitting the D1 CHECK constraint (BUG-001)", async () => {
    const harness = createMigratedControlDb();
    try {
      const now = "2026-06-01T00:00:00.000Z";
      harness.raw
        .prepare(
          `INSERT INTO organizations (id, slug, name, lifecycle_state, durable_object_key, created_at, updated_at)
           VALUES ('org-1', 'alpha', 'Alpha Choir', 'active', 'org-1', ?, ?)`,
        )
        .run(now, now);
      harness.raw
        .prepare(
          `INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt)
           VALUES ('user-t', 'Treasurer', 'treasurer@example.test', 1, 1, 1)`,
        )
        .run();
      harness.raw
        .prepare(
          `INSERT INTO member (id, organizationId, userId, role, createdAt, profileId)
           VALUES ('mem-t', 'org-1', 'user-t', 'treasurer', 1, NULL)`,
        )
        .run();

      const profileId = "11111111-1111-4111-8111-111111111111";
      const stub = {
        profileRpc: vi.fn(() =>
          Promise.resolve({
            headers: [],
            ok: true,
            status: 200,
            value: { id: profileId },
          }),
        ),
      };
      // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- test-only partial Env
      const fakeEnv = {
        CONTROL_DB: harness.db,
        ORGANIZATION_STORE: { getByName: () => stub },
      } as unknown as Env;

      const manualResult = await linkOrganizationProfile(fakeEnv, {
        actorUserId: "user-t",
        membershipId: "mem-t",
        organizationId: "org-1",
        profileId,
        requestId: "33333333-3333-4333-8333-333333333333",
        requireUnlinked: false,
        source: "manual",
      });
      expect(manualResult.ok).toBe(false);
      if (!manualResult.ok) expect(manualResult.error.code).toBe("not_found");

      const inviteResult = await linkOrganizationProfile(fakeEnv, {
        actorUserId: "user-t",
        membershipId: "mem-t",
        organizationId: "org-1",
        profileId,
        requestId: "44444444-4444-4444-8444-444444444444",
        requireUnlinked: true,
        source: "organization_invitation",
      });
      expect(inviteResult.ok).toBe(false);
      if (!inviteResult.ok) expect(inviteResult.error.code).toBe("not_found");
    } finally {
      harness.close();
    }
  });
});
