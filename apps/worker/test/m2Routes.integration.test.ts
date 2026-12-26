import { env, exports } from "cloudflare:workers";
import {
  inboundEmailAliasResponseSchema,
  inboundEmailAliasesResponseSchema,
} from "@choir/contracts";
import { CONTACT_IMPORT_MAX_BYTES, systemCommunicationTemplateRegistry } from "@choir/domain";
import {
  organizationRequest,
  provisionOrganization,
  readEmailOneTimeCode,
  seedAuthUser,
  signInWithOtp,
  TEST_CLIENT_IP,
} from "@choir/testkit";
import {
  applyD1Migrations,
  createExecutionContext,
  reset,
  runInDurableObject,
  waitOnExecutionContext,
} from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, inject, it, vi } from "vitest";

import worker from "../src";
import {
  clearCapturedPlatformEmailsForTest,
  readCapturedPlatformEmailsForTest,
} from "../src/auth/platformEmail";
import * as emailDispatch from "../src/communications/organizationEmailDispatch";
import type { OrganizationStore } from "../src/organization/OrganizationStore";
import { setEdgeRateLimitTestOverride } from "../src/security/edgeRateLimit";

function requireBinding<T>(binding: T | undefined, name: string): T {
  if (binding === undefined) throw new Error(`The ${name} integration-test binding is missing.`);
  return binding;
}

const database = requireBinding(env.CONTROL_DB, "CONTROL_DB");
const stores = requireBinding(env.ORGANIZATION_STORE, "ORGANIZATION_STORE");

const ADMIN_EMAIL = "m2.admin@example.test";
const SINGER_EMAIL = "m2.singer@example.test";

const api = organizationRequest;

const signInAs = (host: string, email: string) =>
  signInWithOtp(exports.default, host, email, (to) =>
    readEmailOneTimeCode(readCapturedPlatformEmailsForTest(), to),
  );

async function grantPlatformAdmin(userId: string): Promise<void> {
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const sessionRow = await database
    .prepare("SELECT id FROM session WHERE userId = ? ORDER BY createdAt DESC LIMIT 1")
    .bind(userId)
    .first<{ id: string }>();
  if (!sessionRow) throw new Error("Expected active session for platform admin grant.");
  await database.batch([
    database
      .prepare("UPDATE user SET twoFactorEnabled = 1, updatedAt = ? WHERE id = ?")
      .bind(now, userId),
    database
      .prepare(
        `INSERT INTO twoFactor
          (id, secret, backupCodes, userId, verified, failedVerificationCount, lockedUntil)
         VALUES (?, ?, ?, ?, 1, 0, NULL)`,
      )
      .bind(crypto.randomUUID(), "test-encrypted-secret", "test-encrypted-backup-codes", userId),
    database
      .prepare(
        `INSERT OR IGNORE INTO platform_administrators
          (user_id, granted_by, granted_at, mfa_enrolled_at, recovery_codes_confirmed_at)
         VALUES (?, 'bootstrap', ?, ?, ?)`,
      )
      .bind(userId, nowIso, nowIso, nowIso),
    database
      .prepare(
        `INSERT OR IGNORE INTO platform_mfa_assertions
          (session_id, user_id, method, verified_at, expires_at)
         VALUES (?, ?, 'totp', ?, ?)`,
      )
      .bind(sessionRow.id, userId, now, now + 60 * 60_000),
  ]);
}

beforeEach(async () => {
  await applyD1Migrations(database, [...inject("controlMigrations")]);
  clearCapturedPlatformEmailsForTest();
  await seedAuthUser(database, "user-m2-admin", ADMIN_EMAIL, "M2 Admin");
  await seedAuthUser(database, "user-m2-singer", SINGER_EMAIL, "M2 Singer");
  await provisionOrganization(database, stores, {
    id: "organization-alpha",
    name: "Organization Alpha",
    role: "admin",
    slug: "alpha",
    userId: "user-m2-admin",
  });
});

afterEach(async () => {
  setEdgeRateLimitTestOverride(null);
  vi.restoreAllMocks();
  await reset();
});

describe("M2 route security, bounding, recovery, lookup, and alias regression suite", () => {
  it("enforces POST JSON validation on /api/platform/maintenance/run and rejects GET (R3 #1)", async () => {
    const cookie = await signInAs("alpha.localhost", ADMIN_EMAIL);

    const getRes = await exports.default.fetch(
      api("alpha.localhost", "/api/platform/maintenance/run", cookie),
    );
    expect([404, 405]).toContain(getRes.status);

    const invalidJsonRes = await exports.default.fetch(
      api("alpha.localhost", "/api/platform/maintenance/run", cookie, {
        body: "{bad json",
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(invalidJsonRes.status).toBe(400);

    const invalidSchemaRes = await exports.default.fetch(
      api("alpha.localhost", "/api/platform/maintenance/run", cookie, {
        body: JSON.stringify({ reset: "yes" }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(invalidSchemaRes.status).toBe(400);

    const okRes = await exports.default.fetch(
      api("alpha.localhost", "/api/platform/maintenance/run", cookie, {
        body: JSON.stringify({}),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toMatchObject({
      organizationId: "organization-alpha",
      success: true,
    });
  });

  it("rate-limits POST /api/singer/profile/email-change before email change execution (R3 #2)", async () => {
    const now = Date.now();
    await database
      .prepare(
        `INSERT INTO member (id, organizationId, userId, role, createdAt, profileId)
         VALUES ('mem-m2-singer', 'organization-alpha', 'user-m2-singer', 'member', ?, ?)`,
      )
      .bind(now, crypto.randomUUID())
      .run();
    const singerCookie = await signInAs("alpha.localhost", SINGER_EMAIL);

    setEdgeRateLimitTestOverride((options) =>
      options.operation === "member_email_change" ? { success: false } : null,
    );
    const res = await exports.default.fetch(
      api("alpha.localhost", "/api/singer/profile/email-change", singerCookie, {
        body: JSON.stringify({ email: "new.singer@example.test" }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(res.status).toBe(429);
    const requests = await database
      .prepare(
        "SELECT COUNT(*) AS count FROM email_change_requests WHERE user_id = 'user-m2-singer'",
      )
      .first<{ count: number }>();
    expect(requests?.count).toBe(0);
  });

  it("streams CSV import bodies via readBoundedBody without Content-Length and rejects oversized/invalid UTF-8 (R3 #5)", async () => {
    const cookie = await signInAs("alpha.localhost", ADMIN_EMAIL);

    const makeOversizedStream = (bytes: number) =>
      new ReadableStream<Uint8Array>({
        start(controller) {
          const chunk = new Uint8Array(500_000).fill(0x41);
          let sent = 0;
          while (sent < bytes) {
            const slice = sent + chunk.byteLength > bytes ? chunk.subarray(0, bytes - sent) : chunk;
            controller.enqueue(slice);
            sent += slice.byteLength;
          }
          controller.close();
        },
      });

    for (const [path, maxBytes, contentType] of [
      ["/api/organization/contact-imports", CONTACT_IMPORT_MAX_BYTES, "text/csv"],
      ["/api/organization/music/import", 2_000_000, "text/csv"],
      ["/api/organization/profiles/import", 2_000_000, "text/csv"],
    ] as const) {
      const ctx = createExecutionContext();
      const oversizedReq = new Request(`http://alpha.localhost${path}`, {
        body: makeOversizedStream(maxBytes + 64),
        duplex: "half",
        headers: {
          "cf-connecting-ip": TEST_CLIENT_IP,
          "content-type": contentType,
          cookie,
          origin: "http://alpha.localhost",
        },
        method: "POST",
      } as RequestInit);
      const oversizedRes = await worker.fetch(oversizedReq, env, ctx);
      await waitOnExecutionContext(ctx);
      expect(oversizedRes.status, `${path} oversized`).toBe(413);

      const badUtf8Res = await exports.default.fetch(
        api("alpha.localhost", path, cookie, {
          body: new Uint8Array([0xff, 0xfe, 0x80]),
          headers: { "content-type": contentType },
          method: "POST",
        }),
      );
      expect(badUtf8Res.status, `${path} invalid utf8`).toBe(400);
    }
  });

  it("writes ISO 8601 occurred_at in authorizePlatformScopedRead platform_audit_events (R3 #7)", async () => {
    // Sign in as user-m2-singer (no membership in organization-alpha) so /api/organization/module-state
    // falls through authorizeCalendarRoute into authorizePlatformScopedRead.
    const cookie = await signInAs("alpha.localhost", SINGER_EMAIL);
    await grantPlatformAdmin("user-m2-singer");

    const res = await exports.default.fetch(
      api("alpha.localhost", "/api/organization/module-state", cookie),
    );
    expect(res.status).toBe(200);

    const audit = await database
      .prepare(
        `SELECT occurred_at FROM platform_audit_events
         WHERE organization_id = 'organization-alpha' AND action = 'organization.overview.read'
         LIMIT 1`,
      )
      .first<{ occurred_at: string | number }>();
    expect(typeof audit?.occurred_at).toBe("string");
    expect(String(audit?.occurred_at)).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("authorizes before parsing, preserves existingProfileId, and guards concurrent admin recovery (R3 #8)", async () => {
    // 1. Unauthenticated caller with invalid body gets 401 (not 400 validation_failed)
    const unauthRes = await exports.default.fetch(
      api("alpha.localhost", "/api/setup/recover-admin", undefined, {
        body: JSON.stringify({ email: "not-an-email" }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(unauthRes.status).toBe(401);

    // 2. Recover when org has no owner/admin, recovering an existing member who already has a profileId
    const existingProfileId = crypto.randomUUID();
    const now = Date.now();
    await runInDurableObject<OrganizationStore, null>(
      stores.get(stores.idFromName("organization-alpha")),
      (_instance, state) => {
        const nowIso = new Date().toISOString();
        state.storage.sql.exec(
          `INSERT INTO setup_state
            (organization_id, organization_name, completed_steps, current_step,
             launched, module_config, theme_config, created_at, updated_at)
           VALUES ('organization-alpha', 'Organization Alpha', '[]', NULL, 1, '{}', '{}', ?, ?)
           ON CONFLICT(organization_id) DO UPDATE SET launched = 1, updated_at = excluded.updated_at`,
          nowIso,
          nowIso,
        );
        state.storage.sql.exec(
          `INSERT INTO profiles (id, display_name, phone, voice_part, global_status, created_at, updated_at)
           VALUES (?, 'Existing Member Profile', '', '', 'Active', ?, ?)`,
          existingProfileId,
          nowIso,
          nowIso,
        );
        return null;
      },
    );
    await database
      .prepare(
        `INSERT INTO member (id, organizationId, userId, role, createdAt, profileId)
         VALUES ('mem-recover-existing', 'organization-alpha', 'user-m2-singer', 'member', ?, ?)`,
      )
      .bind(now, existingProfileId)
      .run();

    // Remove all existing owner/admin memberships so recovery is needed
    await database
      .prepare(
        "DELETE FROM member WHERE organizationId = 'organization-alpha' AND role IN ('owner', 'admin')",
      )
      .run();

    const adminCookie = await signInAs("alpha.localhost", ADMIN_EMAIL);
    await grantPlatformAdmin("user-m2-admin");
    const sessionRow = await database
      .prepare(
        "SELECT id FROM session WHERE userId = 'user-m2-admin' ORDER BY createdAt DESC LIMIT 1",
      )
      .first<{ id: string }>();
    await database
      .prepare(
        `INSERT INTO platform_elevations
          (id, user_id, organization_id, request_id, expires_at, revoked_at, created_at, session_id)
         VALUES (?, 'user-m2-admin', 'organization-alpha', ?, ?, NULL, ?, ?)`,
      )
      .bind(
        crypto.randomUUID(),
        crypto.randomUUID(),
        new Date(now + 15 * 60_000).toISOString(),
        new Date(now).toISOString(),
        sessionRow?.id ?? "",
      )
      .run();

    const recoverRes = await exports.default.fetch(
      api("alpha.localhost", "/api/setup/recover-admin", adminCookie, {
        body: JSON.stringify({ displayName: "Recovered Admin", email: SINGER_EMAIL }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(recoverRes.status).toBe(200);

    const recoveredMember = await database
      .prepare("SELECT role, profileId FROM member WHERE id = 'mem-recover-existing'")
      .first<{ profileId: string | null; role: string }>();
    expect(recoveredMember?.role).toBe("admin");
    expect(recoveredMember?.profileId).toBe(existingProfileId);

    // 3. Second recovery attempt is rejected with 409 admin_recovery_not_required
    const secondRecoverRes = await exports.default.fetch(
      api("alpha.localhost", "/api/setup/recover-admin", adminCookie, {
        body: JSON.stringify({ displayName: "Another Admin", email: "other.admin@example.test" }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(secondRecoverRes.status).toBe(409);
  });

  it("greets gift ticket recipients by recipientName instead of purchaser buyerName (R3 #9)", async () => {
    const giftEmail = "gift.recipient@example.test";
    const nowIso = new Date().toISOString();
    const futureStartsAt = new Date(Date.now() + 7 * 24 * 60 * 60_000).toISOString();

    await runInDurableObject<OrganizationStore, null>(
      stores.get(stores.idFromName("organization-alpha")),
      (_instance, state) => {
        state.storage.sql.exec(
          `UPDATE communication_templates
           SET content_markdown = ?
           WHERE id = ?`,
          "Hello {recipientName},\n\n{{TICKET_LOOKUP_LIST}}",
          systemCommunicationTemplateRegistry.ticketLookup.id,
        );
        state.storage.sql.exec(
          `INSERT INTO ticket_purchases
            (id, checkout_request_id, event_id, event_title, event_starts_at, event_timezone,
             buyer_name, buyer_email, quantity, unit_price_cents, fee_cents, amount_paid_cents,
             provider_session_id, provider_payment_id, status, gift_mode, recipient_name, recipient_email,
             created_at, updated_at)
           VALUES (?, ?, ?, 'Holiday Concert', ?, 'America/New_York',
                   'Purchaser Pat', 'purchaser@example.test', 2, 2500, 0, 5000,
                   'fake_cs_gift', 'fake_pi_gift', 'paid', 'email', 'Recipient Riley', ?,
                   ?, ?)`,
          crypto.randomUUID(),
          crypto.randomUUID(),
          crypto.randomUUID(),
          futureStartsAt,
          giftEmail,
          nowIso,
          nowIso,
        );
        return null;
      },
    );

    const dispatchSpy = vi.spyOn(emailDispatch, "dispatchOrganizationEmail");

    const lookupRes = await exports.default.fetch(
      api("alpha.localhost", "/api/public/tickets/lookup", undefined, {
        body: JSON.stringify({ email: giftEmail }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(lookupRes.status).toBe(200);
    expect(dispatchSpy).toHaveBeenCalledTimes(1);
    const dispatchArg = dispatchSpy.mock.calls[0]?.[1];
    expect(dispatchArg?.recipientName).toBe("Recipient Riley");
    expect(dispatchArg?.contentMarkdown).toContain("Hello Recipient Riley,");
    expect(dispatchArg?.contentMarkdown).not.toContain("Purchaser Pat");
  });

  it("rolls back DO inbound alias update and returns 409 when D1 route sync conflicts (R3 #12)", async () => {
    const cookie = await signInAs("alpha.localhost", ADMIN_EMAIL);
    const createRes = await exports.default.fetch(
      api("alpha.localhost", "/api/organization/communications/inbound-aliases", cookie, {
        body: JSON.stringify({
          globalStatuses: ["Active"],
          kind: "roster_group",
          label: "Original Label",
          rsvpFilter: "All",
        }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(createRes.status).toBe(201);
    const { alias } = inboundEmailAliasResponseSchema.parse(await createRes.json());

    // Simulate a D1 conflict by reassigning the route row's organization_id in D1
    // so PATCH's UPDATE misses and INSERT hits UNIQUE(routing_tag).
    await provisionOrganization(database, stores, {
      id: "organization-bravo",
      name: "Organization Bravo",
      role: "admin",
      slug: "bravo",
      userId: "user-m2-admin",
    });
    await database
      .prepare(
        "UPDATE inbound_email_alias_routes SET organization_id = 'organization-bravo' WHERE alias_id = ?",
      )
      .bind(alias.id)
      .run();

    const patchRes = await exports.default.fetch(
      api(
        "alpha.localhost",
        `/api/organization/communications/inbound-aliases/${alias.id}`,
        cookie,
        {
          body: JSON.stringify({ enabled: false, label: "Mutated Label" }),
          headers: { "content-type": "application/json" },
          method: "PATCH",
        },
      ),
    );
    expect(patchRes.status).toBe(409);

    const listRes = await exports.default.fetch(
      api("alpha.localhost", "/api/organization/communications/inbound-aliases", cookie),
    );
    const { aliases } = inboundEmailAliasesResponseSchema.parse(await listRes.json());
    const persisted = aliases.find((a) => a.id === alias.id);
    expect(persisted).toMatchObject({
      enabled: true,
      id: alias.id,
      label: "Original Label",
    });
  });
});
