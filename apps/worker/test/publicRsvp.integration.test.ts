import { env, exports } from "cloudflare:workers";
import { organizationRequest, provisionOrganization, seedAuthUser } from "@choir/testkit";
import { applyD1Migrations, reset, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, inject, it } from "vitest";

import { publicRsvpDetailsResponseSchema } from "@choir/contracts";

import { issueSignedLink } from "../src/security/signedLinks";
import type { OrganizationStore } from "../src/organization/OrganizationStore";

const ALPHA_PROFILE = "11111111-1111-4111-8111-111111111111";
const BRAVO_PROFILE = "22222222-2222-4222-8222-222222222222";
const ALPHA_EVENT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BRAVO_EVENT = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ALPHA_REHEARSAL = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

function requireBinding<T>(binding: T | undefined, name: string): T {
  if (binding === undefined) throw new Error(`The ${name} integration-test binding is missing.`);
  return binding;
}

const database = requireBinding(env.CONTROL_DB, "CONTROL_DB");
const stores = requireBinding(env.ORGANIZATION_STORE, "ORGANIZATION_STORE");
const signedLinkSecret = requireBinding(env.SIGNED_LINK_SECRET, "SIGNED_LINK_SECRET");

const api = (host: string, path: string, init?: RequestInit) =>
  organizationRequest(host, path, undefined, init);

const provision = async (id: string, slug: string, profileId: string, eventId: string) => {
  await provisionOrganization(database, stores, {
    id,
    name: `Organization ${slug}`,
    slug,
    userId: "public-rsvp",
  });
  const stub = stores.get(stores.idFromName(id));
  const now = new Date().toISOString();
  await runInDurableObject<OrganizationStore, null>(stub, (_instance, state) => {
    const startsAt = new Date(Date.now() + 10 * 24 * 60 * 60 * 1_000).toISOString();
    state.storage.sql.exec(
      `INSERT INTO profiles
        (id, display_name, voice_part, created_at, updated_at)
       VALUES (?, ?, 'S1', ?, ?)`,
      profileId,
      `${slug} Singer`,
      now,
      now,
    );
    state.storage.sql.exec(
      `INSERT INTO events
        (id, title, type, starts_at, duration_minutes, call_time, location, venue_id,
         parent_performance_id, details, set_list_json, set_list_approved,
         is_archived, created_at, updated_at)
       VALUES (?, ?, 'Performance', ?, 150, '', '', NULL, NULL, '', '[]', 0, 0, ?, ?)`,
      eventId,
      `${slug} Performance`,
      startsAt,
      now,
      now,
    );
    state.storage.sql.exec(
      `INSERT INTO event_rosters (event_id, profile_id, rsvp, rsvp_note, created_at, updated_at)
       VALUES (?, ?, 'Pending', '', ?, ?)`,
      eventId,
      profileId,
      now,
      now,
    );
    return null;
  });
};

async function issueRsvpToken(
  organizationId: string,
  eventId: string,
  profileId: string,
): Promise<string> {
  return issueSignedLink(signedLinkSecret, {
    algorithm: "HS256",
    expiresAt: Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60,
    issuedAt: Math.floor(Date.now() / 1000),
    nonce: crypto.randomUUID(),
    organizationId,
    purpose: "rsvp",
    resourceId: eventId,
    subjectId: profileId,
    version: 1,
  });
}

beforeEach(async () => {
  await applyD1Migrations(database, [...inject("controlMigrations")]);
  await seedAuthUser(database, "public-rsvp", "public.rsvp@example.test", "Public RSVP");
  await provision("organization-alpha", "alpha", ALPHA_PROFILE, ALPHA_EVENT);
  await provision("organization-bravo", "bravo", BRAVO_PROFILE, BRAVO_EVENT);
});

afterEach(async () => {
  await reset();
});

describe("public RSVP signed flow", () => {
  it("resolves RSVP details for a valid token", async () => {
    const token = await issueRsvpToken("organization-alpha", ALPHA_EVENT, ALPHA_PROFILE);
    const response = await exports.default.fetch(
      api("alpha.localhost", "/api/public/rsvp-details", {
        body: JSON.stringify({ token }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(response.status).toBe(200);
    const body: unknown = await response.json();
    expect(body).toMatchObject({
      canSubmit: true,
      event: { id: ALPHA_EVENT, title: "alpha Performance" },
      profileId: ALPHA_PROFILE,
      profileName: "alpha Singer",
      rsvp: "Pending",
    });

    const canonicalResponse = await exports.default.fetch(
      api("alpha.localhost", "/api/public/rsvp-details", {
        body: JSON.stringify({ token }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(canonicalResponse.status).toBe(200);
    expect(await canonicalResponse.json()).toMatchObject({
      event: { id: ALPHA_EVENT },
      profileId: ALPHA_PROFILE,
      rsvp: "Pending",
    });
  });

  it.each(["America/New_York", "America/Los_Angeles", "UTC"])(
    "returns only the matching Organization timezone (%s)",
    async (timezone) => {
      const stub = stores.get(stores.idFromName("organization-alpha"));
      await runInDurableObject<OrganizationStore, undefined>(stub, (_instance, state) => {
        state.storage.sql.exec("UPDATE organization_metadata SET timezone = ?", timezone);
        state.storage.sql.exec(
          "UPDATE events SET starts_at = ? WHERE id = ?",
          "2026-10-11T22:30:00.000Z",
          ALPHA_EVENT,
        );
      });
      const token = await issueRsvpToken("organization-alpha", ALPHA_EVENT, ALPHA_PROFILE);
      const response = await exports.default.fetch(
        api("alpha.localhost", "/api/public/rsvp-details", {
          body: JSON.stringify({ token }),
          headers: { "content-type": "application/json" },
          method: "POST",
        }),
      );
      expect(response.status).toBe(200);
      const parsed = publicRsvpDetailsResponseSchema.parse(await response.json());
      expect(parsed.event.timezone).toBe(timezone);
      expect(parsed.event.startsAt).toBe("2026-10-11T22:30:00.000Z");
      expect(
        publicRsvpDetailsResponseSchema.safeParse({
          ...parsed,
          event: { ...parsed.event, timezone: undefined },
        }).success,
      ).toBe(false);
      for (const invalidTimezone of [null, "", "Invalid/Timezone"]) {
        expect(
          publicRsvpDetailsResponseSchema.safeParse({
            ...parsed,
            event: { ...parsed.event, timezone: invalidTimezone },
          }).success,
        ).toBe(false);
      }
      const bravoToken = await issueRsvpToken("organization-bravo", BRAVO_EVENT, BRAVO_PROFILE);
      const bravo = await exports.default.fetch(
        api("bravo.localhost", "/api/public/rsvp-details", {
          body: JSON.stringify({ token: bravoToken }),
          headers: { "content-type": "application/json" },
          method: "POST",
        }),
      );
      expect(publicRsvpDetailsResponseSchema.parse(await bravo.json()).event.timezone).toBe("UTC");
    },
  );

  it("rejects a token used on the wrong hostname", async () => {
    const token = await issueRsvpToken("organization-alpha", ALPHA_EVENT, ALPHA_PROFILE);
    const response = await exports.default.fetch(
      api("bravo.localhost", "/api/public/rsvp-details", {
        body: JSON.stringify({ token }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(response.status).toBe(404);
  });

  it("rejects a completely bogus token", async () => {
    const response = await exports.default.fetch(
      api("alpha.localhost", "/api/public/rsvp-details", {
        body: JSON.stringify({ token: "bogus-token-value" }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(response.status).toBe(404);
  });

  it("rejects an expired token", async () => {
    const token = await issueSignedLink(signedLinkSecret, {
      algorithm: "HS256",
      expiresAt: Math.floor(Date.now() / 1000) - 60,
      issuedAt: Math.floor(Date.now() / 1000) - 120,
      nonce: crypto.randomUUID(),
      organizationId: "organization-alpha",
      purpose: "rsvp",
      resourceId: ALPHA_EVENT,
      subjectId: ALPHA_PROFILE,
      version: 1,
    });
    const response = await exports.default.fetch(
      api("alpha.localhost", "/api/public/rsvp-details", {
        body: JSON.stringify({ token }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(response.status).toBe(404);
  });

  it("rejects a token for a non-existent event", async () => {
    const token = await issueSignedLink(signedLinkSecret, {
      algorithm: "HS256",
      expiresAt: Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60,
      issuedAt: Math.floor(Date.now() / 1000),
      nonce: crypto.randomUUID(),
      organizationId: "organization-alpha",
      purpose: "rsvp",
      resourceId: "00000000-0000-0000-0000-000000000000",
      subjectId: ALPHA_PROFILE,
      version: 1,
    });
    const response = await exports.default.fetch(
      api("alpha.localhost", "/api/public/rsvp-details", {
        body: JSON.stringify({ token }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(response.status).toBe(404);
  });

  it("submits a quick RSVP and persists it", async () => {
    const token = await issueRsvpToken("organization-alpha", ALPHA_EVENT, ALPHA_PROFILE);
    const submitResponse = await exports.default.fetch(
      api("alpha.localhost", "/api/public/quick-rsvp", {
        body: JSON.stringify({ rsvp: "No", rsvpNote: "Family event", token }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(submitResponse.status).toBe(200);
    const submitBody: unknown = await submitResponse.json();
    expect(submitBody).toMatchObject({ rsvp: "No" });

    const row = await runInDurableObject<
      OrganizationStore,
      { rsvp: string; rsvpNote: string } | null
    >(
      stores.get(stores.idFromName("organization-alpha")),
      (_instance, state) =>
        state.storage.sql
          .exec<{ rsvp: string; rsvpNote: string }>(
            `SELECT rsvp, rsvp_note AS rsvpNote FROM event_rosters
             WHERE event_id = ? AND profile_id = ?`,
            ALPHA_EVENT,
            ALPHA_PROFILE,
          )
          .toArray()
          .at(0) ?? null,
    );
    expect(row).toEqual({ rsvp: "No", rsvpNote: "Family event" });
  });

  it("requires a note when a public RSVP declines a rehearsal", async () => {
    await runInDurableObject<OrganizationStore, null>(
      stores.get(stores.idFromName("organization-alpha")),
      (_instance, state) => {
        const now = new Date().toISOString();
        state.storage.sql.exec(
          `INSERT INTO events
            (id, title, type, starts_at, duration_minutes, call_time, location, venue_id,
             parent_performance_id, details, set_list_json, set_list_approved,
             is_archived, created_at, updated_at)
           VALUES (?, 'alpha Rehearsal', 'Rehearsal', ?, 120, '', '', NULL, NULL, '', '[]', 0, 0, ?, ?)`,
          ALPHA_REHEARSAL,
          new Date(Date.now() + 10 * 24 * 60 * 60 * 1_000).toISOString(),
          now,
          now,
        );
        return null;
      },
    );
    const token = await issueRsvpToken("organization-alpha", ALPHA_REHEARSAL, ALPHA_PROFILE);
    const missingNote = await exports.default.fetch(
      api("alpha.localhost", "/api/public/quick-rsvp", {
        body: JSON.stringify({ rsvp: "No", rsvpNote: "   ", token }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(missingNote.status).toBe(400);
    await expect(missingNote.json()).resolves.toMatchObject({
      code: "rsvp_decline_note_required",
    });

    const submitted = await exports.default.fetch(
      api("alpha.localhost", "/api/public/quick-rsvp", {
        body: JSON.stringify({ rsvp: "No", rsvpNote: "Family event", token }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(submitted.status).toBe(200);
    await expect(submitted.json()).resolves.toMatchObject({ rsvp: "No" });
  });

  it("marks RSVP details as closed after the event starts", async () => {
    await runInDurableObject<OrganizationStore, null>(
      stores.get(stores.idFromName("organization-alpha")),
      (_instance, state) => {
        state.storage.sql.exec(
          "UPDATE events SET starts_at = ? WHERE id = ?",
          new Date(Date.now() - 60 * 60 * 1_000).toISOString(),
          ALPHA_EVENT,
        );
        return null;
      },
    );
    const token = await issueRsvpToken("organization-alpha", ALPHA_EVENT, ALPHA_PROFILE);
    const response = await exports.default.fetch(
      api("alpha.localhost", "/api/public/rsvp-details", {
        body: JSON.stringify({ token }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ canSubmit: false });
  });

  it("revokes signed RSVP access after the event is archived", async () => {
    await runInDurableObject<OrganizationStore, null>(
      stores.get(stores.idFromName("organization-alpha")),
      (_instance, state) => {
        state.storage.sql.exec("UPDATE events SET is_archived = 1 WHERE id = ?", ALPHA_EVENT);
        return null;
      },
    );
    const token = await issueRsvpToken("organization-alpha", ALPHA_EVENT, ALPHA_PROFILE);
    const detailsResponse = await exports.default.fetch(
      api("alpha.localhost", "/api/public/rsvp-details", {
        body: JSON.stringify({ token }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(detailsResponse.status).toBe(404);
    await expect(detailsResponse.json()).resolves.toMatchObject({
      code: "profile_event_rsvp_not_found",
    });

    const mutationResponse = await exports.default.fetch(
      api("alpha.localhost", "/api/public/quick-rsvp", {
        body: JSON.stringify({ rsvp: "Yes", rsvpNote: "", token }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(mutationResponse.status).toBe(404);
    await expect(mutationResponse.json()).resolves.toMatchObject({ code: "event_not_found" });
  });

  it("keeps the canonical quick-RSVP path tenant-bound", async () => {
    const token = await issueRsvpToken("organization-alpha", ALPHA_EVENT, ALPHA_PROFILE);
    const response = await exports.default.fetch(
      api("alpha.localhost", "/api/public/quick-rsvp", {
        body: JSON.stringify({ rsvp: "Yes", rsvpNote: "", token }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ rsvp: "Yes" });

    const crossTenantResponse = await exports.default.fetch(
      api("bravo.localhost", "/api/public/quick-rsvp", {
        body: JSON.stringify({ rsvp: "Yes", rsvpNote: "", token }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(crossTenantResponse.status).toBe(404);
  });

  it("rejects quick RSVP with an invalid token", async () => {
    const response = await exports.default.fetch(
      api("alpha.localhost", "/api/public/quick-rsvp", {
        body: JSON.stringify({ rsvp: "Yes", rsvpNote: "", token: "bogus" }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(response.status).toBe(404);
  });

  it("isolates RSVP tokens between organizations", async () => {
    const alphaToken = await issueRsvpToken("organization-alpha", ALPHA_EVENT, ALPHA_PROFILE);
    const bravoResponse = await exports.default.fetch(
      api("bravo.localhost", "/api/public/quick-rsvp", {
        body: JSON.stringify({ rsvp: "Yes", rsvpNote: "", token: alphaToken }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(bravoResponse.status).toBe(404);

    const alphaRow = await runInDurableObject<OrganizationStore, string>(
      stores.get(stores.idFromName("organization-alpha")),
      (_instance, state) =>
        state.storage.sql
          .exec<{ rsvp: string }>(
            `SELECT rsvp FROM event_rosters WHERE event_id = ? AND profile_id = ?`,
            ALPHA_EVENT,
            ALPHA_PROFILE,
          )
          .toArray()
          .at(0)?.rsvp ?? "missing",
    );
    expect(alphaRow).toBe("Pending");
  });

  it("rejects a token used for the wrong purpose", async () => {
    const token = await issueSignedLink(signedLinkSecret, {
      algorithm: "HS256",
      expiresAt: Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60,
      issuedAt: Math.floor(Date.now() / 1000),
      nonce: crypto.randomUUID(),
      organizationId: "organization-alpha",
      purpose: "audition",
      resourceId: ALPHA_EVENT,
      subjectId: ALPHA_PROFILE,
      version: 1,
    });
    const response = await exports.default.fetch(
      api("alpha.localhost", "/api/public/rsvp-details", {
        body: JSON.stringify({ token }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(response.status).toBe(404);
  });

  it("supports one-way emergency cancellation after RSVP deadline when Yes, with required reason and history", async () => {
    const yesterday = new Date(Date.now() - 2 * 24 * 60 * 60 * 1_000).toISOString().slice(0, 10);
    await runInDurableObject<OrganizationStore, null>(
      stores.get(stores.idFromName("organization-alpha")),
      (_instance, state) => {
        state.storage.sql.exec(
          `UPDATE events SET rsvp_deadline_date = ? WHERE id = ?`,
          yesterday,
          ALPHA_EVENT,
        );
        state.storage.sql.exec(
          `UPDATE event_rosters SET rsvp = 'Yes', rsvp_note = '', attendance = 'Pending'
           WHERE event_id = ? AND profile_id = ?`,
          ALPHA_EVENT,
          ALPHA_PROFILE,
        );
        return null;
      },
    );

    const token = await issueRsvpToken("organization-alpha", ALPHA_EVENT, ALPHA_PROFILE);
    const detailsResponse = await exports.default.fetch(
      api("alpha.localhost", "/api/public/rsvp-details", {
        body: JSON.stringify({ token }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(detailsResponse.status).toBe(200);
    await expect(detailsResponse.json()).resolves.toMatchObject({
      canEmergencyCancel: true,
      canSubmit: false,
      rsvp: "Yes",
    });

    // Normal decline without emergencyCancel flag is rejected
    const normalDecline = await exports.default.fetch(
      api("alpha.localhost", "/api/public/quick-rsvp", {
        body: JSON.stringify({ rsvp: "No", rsvpNote: "Sick", token }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(normalDecline.status).toBe(409);
    await expect(normalDecline.json()).resolves.toMatchObject({ code: "rsvp_closed" });

    // Emergency cancel with blank note is rejected
    const blankNote = await exports.default.fetch(
      api("alpha.localhost", "/api/public/quick-rsvp", {
        body: JSON.stringify({ emergencyCancel: true, rsvp: "No", rsvpNote: "   ", token }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(blankNote.status).toBe(400);
    await expect(blankNote.json()).resolves.toMatchObject({
      code: "rsvp_emergency_note_required",
    });

    // Emergency cancel with reason succeeds
    const emergencyResponse = await exports.default.fetch(
      api("alpha.localhost", "/api/public/quick-rsvp", {
        body: JSON.stringify({
          emergencyCancel: true,
          rsvp: "No",
          rsvpNote: "Woke up with a fever",
          token,
        }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(emergencyResponse.status).toBe(200);

    const stored = await runInDurableObject<
      OrganizationStore,
      { readonly historyReason: string | null; readonly rsvp: string; readonly rsvpNote: string }
    >(stores.get(stores.idFromName("organization-alpha")), (_instance, state) => {
      const roster = state.storage.sql
        .exec<{ readonly rsvp: string; readonly rsvpNote: string }>(
          `SELECT rsvp, rsvp_note AS rsvpNote FROM event_rosters WHERE event_id = ? AND profile_id = ?`,
          ALPHA_EVENT,
          ALPHA_PROFILE,
        )
        .one();
      const history = state.storage.sql
        .exec<{ readonly reason: string }>(
          `SELECT reason FROM event_rsvp_history
           WHERE event_id = ? AND profile_id = ?
           ORDER BY occurred_at DESC LIMIT 1`,
          ALPHA_EVENT,
          ALPHA_PROFILE,
        )
        .toArray()
        .at(0);
      return {
        historyReason: history?.reason ?? null,
        rsvp: roster.rsvp,
        rsvpNote: roster.rsvpNote,
      };
    });
    expect(stored).toEqual({
      historyReason: "Member submitted emergency cancellation after RSVP deadline.",
      rsvp: "No",
      rsvpNote: "Woke up with a fever",
    });

    // One-way lock: details no longer allow emergency cancel and self-flip back to Yes is rejected
    const afterDetails = await exports.default.fetch(
      api("alpha.localhost", "/api/public/rsvp-details", {
        body: JSON.stringify({ token }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    await expect(afterDetails.json()).resolves.toMatchObject({
      canEmergencyCancel: false,
      canSubmit: false,
      rsvp: "No",
    });
    const flipBack = await exports.default.fetch(
      api("alpha.localhost", "/api/public/quick-rsvp", {
        body: JSON.stringify({ emergencyCancel: true, rsvp: "Yes", rsvpNote: "Better", token }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(flipBack.status).toBe(409);
  });

  it("blocks emergency cancellation when disabled in org settings or when marked Present", async () => {
    const yesterday = new Date(Date.now() - 2 * 24 * 60 * 60 * 1_000).toISOString().slice(0, 10);
    await runInDurableObject<OrganizationStore, null>(
      stores.get(stores.idFromName("organization-alpha")),
      (_instance, state) => {
        state.storage.sql.exec(
          `UPDATE events SET rsvp_deadline_date = ? WHERE id = ?`,
          yesterday,
          ALPHA_EVENT,
        );
        state.storage.sql.exec(
          `UPDATE event_rosters SET rsvp = 'Yes', attendance = 'Pending'
           WHERE event_id = ? AND profile_id = ?`,
          ALPHA_EVENT,
          ALPHA_PROFILE,
        );
        const currentConfig = state.storage.sql
          .exec<{ readonly json: string }>(
            `SELECT roster_configuration_json AS json FROM organization_metadata LIMIT 1`,
          )
          .one().json;
        const parsed: unknown = JSON.parse(currentConfig);
        const record = typeof parsed === "object" && parsed !== null ? { ...parsed } : {};
        state.storage.sql.exec(
          `UPDATE organization_metadata SET roster_configuration_json = ?`,
          JSON.stringify({ ...record, rsvpEmergencyCancelEnabled: false }),
        );
        return null;
      },
    );

    const token = await issueRsvpToken("organization-alpha", ALPHA_EVENT, ALPHA_PROFILE);
    const disabledAttempt = await exports.default.fetch(
      api("alpha.localhost", "/api/public/quick-rsvp", {
        body: JSON.stringify({ emergencyCancel: true, rsvp: "No", rsvpNote: "Emergency", token }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(disabledAttempt.status).toBe(409);

    // Re-enable toggle, but mark attendance Present -> still blocked
    await runInDurableObject<OrganizationStore, null>(
      stores.get(stores.idFromName("organization-alpha")),
      (_instance, state) => {
        const currentConfig = state.storage.sql
          .exec<{ readonly json: string }>(
            `SELECT roster_configuration_json AS json FROM organization_metadata LIMIT 1`,
          )
          .one().json;
        const parsed: unknown = JSON.parse(currentConfig);
        const record = typeof parsed === "object" && parsed !== null ? { ...parsed } : {};
        state.storage.sql.exec(
          `UPDATE organization_metadata SET roster_configuration_json = ?`,
          JSON.stringify({ ...record, rsvpEmergencyCancelEnabled: true }),
        );
        state.storage.sql.exec(
          `UPDATE event_rosters SET attendance = 'Present' WHERE event_id = ? AND profile_id = ?`,
          ALPHA_EVENT,
          ALPHA_PROFILE,
        );
        return null;
      },
    );

    const presentAttempt = await exports.default.fetch(
      api("alpha.localhost", "/api/public/quick-rsvp", {
        body: JSON.stringify({ emergencyCancel: true, rsvp: "No", rsvpNote: "Emergency", token }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(presentAttempt.status).toBe(409);
    await expect(presentAttempt.json()).resolves.toMatchObject({
      code: "rsvp_closed",
      message: "RSVP responses are closed for this event.",
    });
  });

  it("supports Other events and respects other_event_rsvp_mode = 'off'", async () => {
    const otherEventId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
    await runInDurableObject<OrganizationStore, null>(
      stores.get(stores.idFromName("organization-alpha")),
      (_instance, state) => {
        const now = new Date().toISOString();
        state.storage.sql.exec(
          `INSERT INTO events
            (id, title, type, starts_at, duration_minutes, call_time, location, venue_id,
             parent_performance_id, details, set_list_json, set_list_approved,
             other_event_rsvp_mode, is_archived, created_at, updated_at)
           VALUES (?, 'alpha Social', 'Other', ?, 90, '', '', NULL, NULL, '', '[]', 0, 'optional', 0, ?, ?)`,
          otherEventId,
          new Date(Date.now() + 10 * 24 * 60 * 60 * 1_000).toISOString(),
          now,
          now,
        );
        return null;
      },
    );

    const token = await issueRsvpToken("organization-alpha", otherEventId, ALPHA_PROFILE);
    const openResponse = await exports.default.fetch(
      api("alpha.localhost", "/api/public/rsvp-details", {
        body: JSON.stringify({ token }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(openResponse.status).toBe(200);
    const openParsed = publicRsvpDetailsResponseSchema.parse(await openResponse.json());
    expect(openParsed.event.type).toBe("Other");
    expect(openParsed.canSubmit).toBe(true);

    await runInDurableObject<OrganizationStore, null>(
      stores.get(stores.idFromName("organization-alpha")),
      (_instance, state) => {
        state.storage.sql.exec(
          "UPDATE events SET other_event_rsvp_mode = 'off' WHERE id = ?",
          otherEventId,
        );
        return null;
      },
    );

    const closedResponse = await exports.default.fetch(
      api("alpha.localhost", "/api/public/rsvp-details", {
        body: JSON.stringify({ token }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(closedResponse.status).toBe(200);
    const closedParsed = publicRsvpDetailsResponseSchema.parse(await closedResponse.json());
    expect(closedParsed.event.type).toBe("Other");
    expect(closedParsed.canSubmit).toBe(false);

    const submitClosed = await exports.default.fetch(
      api("alpha.localhost", "/api/public/quick-rsvp", {
        body: JSON.stringify({ rsvp: "Yes", rsvpNote: "", token }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(submitClosed.status).toBe(409);
    await expect(submitClosed.json()).resolves.toMatchObject({
      code: "rsvp_closed",
      message: "RSVP responses are closed for this event.",
    });
  });

  it("returns an actionable message when a profile lacks a voice part", async () => {
    await runInDurableObject<OrganizationStore, null>(
      stores.get(stores.idFromName("organization-alpha")),
      (_instance, state) => {
        state.storage.sql.exec("UPDATE profiles SET voice_part = '' WHERE id = ?", ALPHA_PROFILE);
        return null;
      },
    );
    const token = await issueRsvpToken("organization-alpha", ALPHA_EVENT, ALPHA_PROFILE);
    const response = await exports.default.fetch(
      api("alpha.localhost", "/api/public/quick-rsvp", {
        body: JSON.stringify({ rsvp: "Yes", rsvpNote: "", token }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({
      code: "rsvp_voice_part_required",
      message:
        "A voice part must be assigned to your profile before you can RSVP for this event. Contact an Organization manager.",
    });
  });
});
