import {
  organizationAttendanceResponseSchema,
  organizationEventSchema,
  organizationEventRsvpHistoryResponseSchema,
  organizationEventsResponseSchema,
  organizationProfileResponseSchema,
  organizationProfilesResponseSchema,
  organizationProfileStatusHistoryResponseSchema,
  organizationRosterAutomationPreviewResponseSchema,
  organizationRosterConfigurationResponseSchema,
  organizationRsvpSchema,
  organizationVenueSchema,
} from "@choir/contracts";
import {
  organizationRequest,
  provisionOrganization,
  readEmailOneTimeCode,
  seedAuthUser,
  signInWithOtp,
  writeJson,
} from "@choir/testkit";
import { env, exports } from "cloudflare:workers";
import { applyD1Migrations, reset, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, inject, it } from "vitest";

import {
  clearCapturedPlatformEmailsForTest,
  readCapturedPlatformEmailsForTest,
} from "../src/auth/platformEmail";
import type { OrganizationStore } from "../src/organization/OrganizationStore";
import {
  recalculateProfileStatuses,
  runRosterAutomations,
} from "../src/organization/statusAutomationStore";
import { readProfiles } from "../src/organization/statusAutomation/store";
import { readPerformances } from "../src/organization/statusAutomation/attendance";
import { runOrganizationAlarm } from "../src/organization/scheduler";

const USER_EMAIL = "status-automation.manager@example.test";

function requireBinding<T>(binding: T | undefined, name: string): T {
  if (binding === undefined) throw new Error(`The ${name} integration-test binding is missing.`);
  return binding;
}

const database = requireBinding(env.CONTROL_DB, "CONTROL_DB");
const stores = requireBinding(env.ORGANIZATION_STORE, "ORGANIZATION_STORE");

const api = organizationRequest;

const provision = (id: string, slug: string, role: "admin" | "member") =>
  provisionOrganization(database, stores, {
    id,
    role,
    slug,
    userId: "status-automation-manager",
  });

const signIn = () =>
  signInWithOtp(exports.default, "alpha.localhost", USER_EMAIL, (email) =>
    readEmailOneTimeCode(readCapturedPlatformEmailsForTest(), email),
  );

const write = (host: string, path: string, cookie: string, body: unknown, method = "POST") =>
  writeJson(exports.default, host, path, cookie, body, method);

async function createVenue(cookie: string, host = "alpha.localhost"): Promise<string> {
  const response = await write(host, "/api/organization/venues", cookie, {
    address: "1 Automation Way",
    name: "Automation Hall",
  });
  return organizationVenueSchema.parse(await response.json()).id;
}

beforeEach(async () => {
  await applyD1Migrations(database, [...inject("controlMigrations")]);
  clearCapturedPlatformEmailsForTest();
  await seedAuthUser(
    database,
    "status-automation-manager",
    USER_EMAIL,
    "Status Automation Manager",
  );
  await provision("organization-alpha", "alpha", "admin");
  await provision("organization-bravo", "bravo", "member");
});

afterEach(async () => {
  await reset();
});

describe("roster status automation", () => {
  it("previews, applies, reconciles, expires, and isolates the automation rules", async () => {
    const cookie = await signIn();
    const missingHistoryResponse = await exports.default.fetch(
      api(
        "alpha.localhost",
        `/api/organization/profiles/${crypto.randomUUID()}/status-history`,
        cookie,
      ),
    );
    expect(missingHistoryResponse.status).toBe(404);
    await expect(missingHistoryResponse.json()).resolves.toMatchObject({ code: "not_found" });
    const profile = organizationProfileResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/profiles", cookie, {
          displayName: "Automation Singer",
          voicePart: "S1",
        })
      ).json(),
    );
    expect(profile.id).toBeTruthy();

    const venueId = await createVenue(cookie);
    const pastPerformanceIds: string[] = [];
    for (let index = 1; index <= 3; index += 1) {
      const event = organizationEventSchema.parse(
        await (
          await write("alpha.localhost", "/api/organization/events", cookie, {
            durationMinutes: 120,
            startsAt: new Date(Date.now() - index * 3 * 86_400_000).toISOString(),
            title: `Missed Performance ${String(index)}`,
            type: "Performance",
            rsvpDeadlineDate: "2030-01-01",
            venueId,
          })
        ).json(),
      );
      pastPerformanceIds.push(event.id);
      expect(
        organizationRsvpSchema.parse(
          await (
            await write(
              "alpha.localhost",
              `/api/organization/events/${event.id}/rsvp`,
              cookie,
              { profileId: profile.id, rsvp: "No" },
              "PUT",
            )
          ).json(),
        ).rsvp,
      ).toBe("No");
    }

    const profiles = organizationProfilesResponseSchema.parse(
      await (
        await exports.default.fetch(api("alpha.localhost", "/api/organization/profiles", cookie))
      ).json(),
    );
    expect(profiles.profiles.find(({ id }) => id === profile.id)).toMatchObject({
      globalStatus: "Inactive",
      statusIsManual: false,
    });
    const history = organizationProfileStatusHistoryResponseSchema.parse(
      await (
        await exports.default.fetch(
          api("alpha.localhost", `/api/organization/profiles/${profile.id}/status-history`, cookie),
        )
      ).json(),
    );
    expect(history.entries[0]).toMatchObject({
      newStatus: "Inactive",
      triggerType: "performance_miss",
    });

    const roster = organizationRosterConfigurationResponseSchema.parse(
      await (
        await exports.default.fetch(
          api("alpha.localhost", "/api/organization/roster-configuration", cookie),
        )
      ).json(),
    );
    const preview = organizationRosterAutomationPreviewResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/roster-configuration/preview", cookie, {
          configuration: roster,
          profileId: profile.id,
        })
      ).json(),
    );
    expect(preview.selectedProfile).toMatchObject({
      currentStatus: "Inactive",
      nextStatus: "Inactive",
    });

    const futurePerformance = organizationEventSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/events", cookie, {
          startsAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
          title: "Recovery Performance",
          type: "Performance",
          rsvpDeadlineDate: "2030-01-01",
          venueId,
        })
      ).json(),
    );
    await write(
      "alpha.localhost",
      `/api/organization/events/${futurePerformance.id}/rsvp`,
      cookie,
      { profileId: profile.id, rsvp: "Yes" },
      "PUT",
    );
    const recovered = organizationProfilesResponseSchema.parse(
      await (
        await exports.default.fetch(api("alpha.localhost", "/api/organization/profiles", cookie))
      ).json(),
    );
    expect(recovered.profiles.find(({ id }) => id === profile.id)?.globalStatus).toBe("Active");
    const recoveredProfile = recovered.profiles.find(({ id }) => id === profile.id);
    if (!recoveredProfile) throw new Error("The recovered Profile was not returned.");
    const manuallyManaged = organizationProfileResponseSchema.parse(
      await (
        await write(
          "alpha.localhost",
          `/api/organization/profiles/${profile.id}`,
          cookie,
          { ...recoveredProfile, globalStatus: "Idle", statusIsManual: true },
          "PUT",
        )
      ).json(),
    );
    expect(manuallyManaged).toMatchObject({ globalStatus: "Idle", statusIsManual: true });
    const manualHistory = organizationProfileStatusHistoryResponseSchema.parse(
      await (
        await exports.default.fetch(
          api("alpha.localhost", `/api/organization/profiles/${profile.id}/status-history`, cookie),
        )
      ).json(),
    );
    expect(manualHistory.entries[0]).toMatchObject({
      newStatus: "Idle",
      triggerType: "manual_status_selection",
    });

    const expiryPerformance = organizationEventSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/events", cookie, {
          startsAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
          title: "Expiry Performance",
          type: "Performance",
          rsvpDeadlineDate: new Date(Date.now() - 86_400_000).toISOString().slice(0, 10),
          venueId,
        })
      ).json(),
    );
    await runInDurableObject<OrganizationStore, null>(
      stores.get(stores.idFromName("organization-alpha")),
      (_instance, state) => {
        runRosterAutomations(state.storage, "organization-alpha", new Date());
        return null;
      },
    );
    const expiredRows = organizationAttendanceResponseSchema.parse(
      await (
        await exports.default.fetch(
          api(
            "alpha.localhost",
            `/api/organization/events/${expiryPerformance.id}/attendance`,
            cookie,
          ),
        )
      ).json(),
    );
    expect(expiredRows.rows.find(({ profileId }) => profileId === profile.id)?.rsvp).toBe("No");
    const expiryHistory = organizationEventRsvpHistoryResponseSchema.parse(
      await (
        await exports.default.fetch(
          api(
            "alpha.localhost",
            `/api/organization/events/${expiryPerformance.id}/rsvp-history`,
            cookie,
          ),
        )
      ).json(),
    );
    expect(expiryHistory.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ automatic: true, newRsvp: "No", profileId: profile.id }),
      ]),
    );

    const pastPendingPerformance = organizationEventSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/events", cookie, {
          startsAt: new Date(Date.now() - 3 * 86_400_000).toISOString(),
          title: "Past Pending Performance",
          type: "Performance",
          rsvpDeadlineDate: "2030-01-01",
          venueId,
        })
      ).json(),
    );
    await runInDurableObject<OrganizationStore, null>(
      stores.get(stores.idFromName("organization-alpha")),
      (_instance, state) => {
        runRosterAutomations(state.storage, "organization-alpha", new Date());
        return null;
      },
    );
    const pastPendingRows = organizationAttendanceResponseSchema.parse(
      await (
        await exports.default.fetch(
          api(
            "alpha.localhost",
            `/api/organization/events/${pastPendingPerformance.id}/attendance`,
            cookie,
          ),
        )
      ).json(),
    );
    expect(pastPendingRows.rows.find(({ profileId }) => profileId === profile.id)?.rsvp).toBe(
      "Pending",
    );

    const linkedPerformance = organizationEventSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/events", cookie, {
          startsAt: new Date(Date.now() + 40 * 86_400_000).toISOString(),
          title: "Linked Performance",
          type: "Performance",
          rsvpDeadlineDate: "2030-01-01",
          venueId,
        })
      ).json(),
    );
    const linkedRehearsal = organizationEventSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/events", cookie, {
          parentPerformanceId: linkedPerformance.id,
          startsAt: new Date(Date.now() + 35 * 86_400_000).toISOString(),
          title: "Linked Rehearsal",
          type: "Rehearsal",
          venueId,
        })
      ).json(),
    );
    const attendance = await write(
      "alpha.localhost",
      `/api/organization/events/${linkedRehearsal.id}/attendance`,
      cookie,
      { updates: [{ attendance: "Present", profileId: profile.id }] },
      "PUT",
    );
    expect(attendance.status).toBe(200);
    const parentRoster = organizationAttendanceResponseSchema.parse(
      await (
        await exports.default.fetch(
          api(
            "alpha.localhost",
            `/api/organization/events/${linkedPerformance.id}/attendance`,
            cookie,
          ),
        )
      ).json(),
    );
    expect(parentRoster.rows.find(({ profileId }) => profileId === profile.id)?.rsvp).toBe("Yes");
    const rehearsalHistory = organizationEventRsvpHistoryResponseSchema.parse(
      await (
        await exports.default.fetch(
          api(
            "alpha.localhost",
            `/api/organization/events/${linkedRehearsal.id}/rsvp-history`,
            cookie,
          ),
        )
      ).json(),
    );
    expect(rehearsalHistory.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ automatic: true, newRsvp: "Yes", profileId: profile.id }),
      ]),
    );

    const canceledPerformance = organizationEventSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/events", cookie, {
          startsAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
          title: "Canceled Performance",
          type: "Performance",
          rsvpDeadlineDate: "2030-01-01",
          venueId,
        })
      ).json(),
    );
    const canceledRehearsal = organizationEventSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/events", cookie, {
          parentPerformanceId: canceledPerformance.id,
          startsAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
          title: "Canceled Rehearsal",
          type: "Rehearsal",
          venueId,
        })
      ).json(),
    );
    const cancelResponse = await write(
      "alpha.localhost",
      `/api/organization/events/${canceledPerformance.id}/cancel`,
      cookie,
      {},
    );
    expect(cancelResponse.status).toBe(200);
    const canceledEvents = organizationEventsResponseSchema.parse(
      await (
        await exports.default.fetch(api("alpha.localhost", "/api/organization/events", cookie))
      ).json(),
    ).events;
    expect(canceledEvents.find(({ id }) => id === canceledPerformance.id)).toMatchObject({
      isCanceled: true,
      rsvpDeadlineAt: null,
      rsvpSelfServiceOpen: false,
    });
    expect(canceledEvents.find(({ id }) => id === canceledRehearsal.id)?.isCanceled).toBe(true);
    await runInDurableObject<OrganizationStore, null>(
      stores.get(stores.idFromName("organization-alpha")),
      (_instance, state) => {
        runRosterAutomations(state.storage, "organization-alpha", new Date());
        return null;
      },
    );
    const canceledRows = organizationAttendanceResponseSchema.parse(
      await (
        await exports.default.fetch(
          api(
            "alpha.localhost",
            `/api/organization/events/${canceledPerformance.id}/attendance`,
            cookie,
          ),
        )
      ).json(),
    );
    expect(canceledRows.rows.find(({ profileId }) => profileId === profile.id)?.rsvp).toBe(
      "Pending",
    );

    const bravoPreview = await write(
      "bravo.localhost",
      "/api/organization/roster-configuration/preview",
      cookie,
      { configuration: roster, profileId: profile.id },
    );
    expect(bravoPreview.status).toBe(403);
    expect(pastPerformanceIds).toHaveLength(3);
  });

  it("applies the On Break timeout to an automatically managed Idle profile", async () => {
    const cookie = await signIn();
    const profile = organizationProfileResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/profiles", cookie, {
          displayName: "On Break Singer",
          voicePart: "S1",
        })
      ).json(),
    );
    const roster = organizationRosterConfigurationResponseSchema.parse(
      await (
        await exports.default.fetch(
          api("alpha.localhost", "/api/organization/roster-configuration", cookie),
        )
      ).json(),
    );
    const saved = await write(
      "alpha.localhost",
      "/api/organization/roster-configuration",
      cookie,
      { ...roster, onBreakTimeoutDays: 30 },
      "PUT",
    );
    expect(saved.status).toBe(200);
    await runInDurableObject<OrganizationStore, null>(
      stores.get(stores.idFromName("organization-alpha")),
      (_instance, state) => {
        state.storage.sql.exec(
          `UPDATE profiles SET global_status = 'Idle', status_is_manual = 0,
             status_changed_at = ?, status_change_reason = 'Planned leave'
           WHERE id = ?`,
          new Date(Date.now() - 60 * 86_400_000).toISOString(),
          profile.id,
        );
        return null;
      },
    );
    await runInDurableObject<OrganizationStore, null>(
      stores.get(stores.idFromName("organization-alpha")),
      (_instance, state) => {
        runRosterAutomations(state.storage, "organization-alpha", new Date());
        return null;
      },
    );
    const profiles = organizationProfilesResponseSchema.parse(
      await (
        await exports.default.fetch(api("alpha.localhost", "/api/organization/profiles", cookie))
      ).json(),
    );
    expect(profiles.profiles.find(({ id }) => id === profile.id)?.globalStatus).toBe("Inactive");
    const history = organizationProfileStatusHistoryResponseSchema.parse(
      await (
        await exports.default.fetch(
          api("alpha.localhost", `/api/organization/profiles/${profile.id}/status-history`, cookie),
        )
      ).json(),
    );
    expect(history.entries[0]).toMatchObject({
      newStatus: "Inactive",
      reason: "On Break has reached its 30-day timeout.",
      triggerType: "on_break_timeout",
    });
  });

  it("seeds only a marked hidden fixture before running the real timeout rule", async () => {
    const cookie = await signIn();
    const profile = organizationProfileResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/profiles", cookie, {
          displayName: "QUAL-STATUS-AUTOMATION-local",
          doNotEmail: true,
          globalStatus: "Idle",
          showInDirectory: false,
          statusIsManual: false,
          voicePart: "S1",
        })
      ).json(),
    );
    expect(profile).toMatchObject({
      doNotEmail: true,
      globalStatus: "Idle",
      showInDirectory: false,
      statusIsManual: false,
      voicePart: "S1",
    });

    const disabledRoute = await write(
      "alpha.localhost",
      "/api/platform/maintenance/status-automation-fixture",
      cookie,
      { profileId: profile.id },
    );
    expect(disabledRoute.status).toBe(404);

    const disabledDeadLetterFixtureRoute = await write(
      "alpha.localhost",
      "/api/platform/maintenance/queue-dead-letter-fixture",
      cookie,
      {},
    );
    expect(disabledDeadLetterFixtureRoute.status).toBe(404);

    const crossOrganizationFixture = await stores
      .get(stores.idFromName("organization-alpha"))
      .fetch("https://organization.internal/internal/roster/status-automation-fixture", {
        body: JSON.stringify({
          actorUserId: "status-automation-manager",
          organizationId: "organization-bravo",
          profileId: profile.id,
          requestId: crypto.randomUUID(),
        }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });
    expect(crossOrganizationFixture.status).toBe(404);
    await expect(crossOrganizationFixture.json()).resolves.toMatchObject({
      code: "organization_not_found",
    });

    const unmarked = organizationProfileResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/profiles", cookie, {
          displayName: "Unmarked Status Automation Profile",
          globalStatus: "Idle",
          showInDirectory: false,
          statusIsManual: false,
          voicePart: "S1",
        })
      ).json(),
    );
    const invalidFixture = await stores
      .get(stores.idFromName("organization-alpha"))
      .fetch("https://organization.internal/internal/roster/status-automation-fixture", {
        body: JSON.stringify({
          actorUserId: "status-automation-manager",
          organizationId: "organization-alpha",
          profileId: unmarked.id,
          requestId: crypto.randomUUID(),
        }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });
    expect(invalidFixture.status).toBe(409);
    await expect(invalidFixture.json()).resolves.toMatchObject({
      code: "invalid_status_automation_fixture",
    });

    const fixture = await stores
      .get(stores.idFromName("organization-alpha"))
      .fetch("https://organization.internal/internal/roster/status-automation-fixture", {
        body: JSON.stringify({
          actorUserId: "status-automation-manager",
          organizationId: "organization-alpha",
          profileId: profile.id,
          requestId: crypto.randomUUID(),
        }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });
    expect(fixture.status).toBe(200);
    await expect(fixture.json()).resolves.toMatchObject({
      fixture: true,
      profileId: profile.id,
      timeoutDays: 365,
    });

    const roster = organizationRosterConfigurationResponseSchema.parse(
      await (
        await exports.default.fetch(
          api("alpha.localhost", "/api/organization/roster-configuration", cookie),
        )
      ).json(),
    );
    const preview = organizationRosterAutomationPreviewResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/roster-configuration/preview", cookie, {
          configuration: roster,
          profileId: profile.id,
        })
      ).json(),
    );
    expect(preview.selectedProfile).toMatchObject({
      currentStatus: "Idle",
      nextStatus: "Inactive",
    });

    const maintenance = await write("alpha.localhost", "/api/platform/maintenance/run", cookie, {});
    expect(maintenance.status).toBe(200);
    const updated = organizationProfilesResponseSchema.parse(
      await (
        await exports.default.fetch(api("alpha.localhost", "/api/organization/profiles", cookie))
      ).json(),
    );
    expect(updated.profiles.find(({ id }) => id === profile.id)).toMatchObject({
      globalStatus: "Inactive",
      statusIsManual: false,
    });
    const history = organizationProfileStatusHistoryResponseSchema.parse(
      await (
        await exports.default.fetch(
          api("alpha.localhost", `/api/organization/profiles/${profile.id}/status-history`, cookie),
        )
      ).json(),
    );
    expect(history.entries[0]).toMatchObject({
      actorType: "system",
      newStatus: "Inactive",
      triggerType: "on_break_timeout",
    });
  });

  it("processes automation profiles across the supported 500-profile envelope", async () => {
    const cookie = await signIn();
    const tailProfileId = "00000000-0000-4000-8000-000000000500";
    await runInDurableObject<OrganizationStore, null>(
      stores.get(stores.idFromName("organization-alpha")),
      (_instance, state) => {
        const createdAt = new Date("2025-01-01T00:00:00.000Z").toISOString();
        for (let offset = 0; offset < 499; offset += 25) {
          const rows = Array.from({ length: Math.min(25, 499 - offset) }, (_, index) => {
            const sequence = String(offset + index).padStart(4, "0");
            return [
              `scale-status-profile-${sequence}`,
              `Scale Status Profile ${sequence}`,
              createdAt,
              createdAt,
            ] as const;
          });
          const placeholders = rows.map(() => "(?, ?, ?, ?)").join(", ");
          state.storage.sql.exec(
            `INSERT INTO profiles (id, display_name, created_at, updated_at)
             VALUES ${placeholders}`,
            ...rows.flat(),
          );
        }
        state.storage.sql.exec(
          `INSERT INTO profiles
             (id, display_name, voice_part, global_status, status_is_manual,
              status_changed_at, status_change_reason, created_at, updated_at)
           VALUES (?, ?, 'S1', 'Idle', 0, ?, 'Planned leave', ?, ?)`,
          tailProfileId,
          "zz-scale-status-tail",
          new Date("2025-01-01T00:00:00.000Z").toISOString(),
          createdAt,
          createdAt,
        );
        state.storage.sql.exec(
          `UPDATE profiles SET voice_part = 'S1', global_status = 'Idle', status_is_manual = 0,
             status_changed_at = ?, status_change_reason = 'Planned leave'
           WHERE id LIKE 'scale-status-profile-%'`,
          new Date("2025-01-01T00:00:00.000Z").toISOString(),
        );
        return null;
      },
    );

    const roster = organizationRosterConfigurationResponseSchema.parse(
      await (
        await exports.default.fetch(
          api("alpha.localhost", "/api/organization/roster-configuration", cookie),
        )
      ).json(),
    );
    const preview = organizationRosterAutomationPreviewResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/roster-configuration/preview", cookie, {
          configuration: roster,
          profileId: tailProfileId,
        })
      ).json(),
    );
    expect(preview.selectedProfile).toMatchObject({
      currentStatus: "Idle",
      id: tailProfileId,
      nextStatus: "Inactive",
    });
    expect(preview).toMatchObject({
      affectedProfileCount: 500,
      onBreakTimeoutCount: 500,
      statusChangeCount: 500,
    });

    const result = await runInDurableObject<
      OrganizationStore,
      { readonly profileStatusChanges: number }
    >(stores.get(stores.idFromName("organization-alpha")), (_instance, state) =>
      runRosterAutomations(
        state.storage,
        "organization-alpha",
        new Date("2031-02-01T00:00:00.000Z"),
      ),
    );
    expect(result.profileStatusChanges).toBe(500);
    await expect(
      runInDurableObject<OrganizationStore, { readonly globalStatus: string }>(
        stores.get(stores.idFromName("organization-alpha")),
        (_instance, state) =>
          state.storage.sql
            .exec<{ readonly globalStatus: string }>(
              "SELECT global_status AS globalStatus FROM profiles WHERE id = ?",
              tailProfileId,
            )
            .one(),
      ),
    ).resolves.toEqual({ globalStatus: "Inactive" });
  });

  it("leaves manually managed and non-performer profiles untouched by automation runs", async () => {
    const cookie = await signIn();
    const manual = organizationProfileResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/profiles", cookie, {
          displayName: "Manual Singer",
          voicePart: "S2",
        })
      ).json(),
    );
    const staff = organizationProfileResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/profiles", cookie, {
          displayName: "Staff Member",
        })
      ).json(),
    );
    const venueId = await createVenue(cookie);
    for (let index = 1; index <= 3; index += 1) {
      const event = organizationEventSchema.parse(
        await (
          await write("alpha.localhost", "/api/organization/events", cookie, {
            startsAt: new Date(Date.now() - index * 3 * 86_400_000).toISOString(),
            title: `Staff Missed Performance ${String(index)}`,
            type: "Performance",
            rsvpDeadlineDate: "2030-01-01",
            venueId,
          })
        ).json(),
      );
      await write(
        "alpha.localhost",
        `/api/organization/events/${event.id}/rsvp`,
        cookie,
        { profileId: staff.id, rsvp: "No" },
        "PUT",
      );
    }
    await runInDurableObject<OrganizationStore, null>(
      stores.get(stores.idFromName("organization-alpha")),
      (_instance, state) => {
        state.storage.sql.exec(
          `UPDATE profiles SET global_status = 'Idle', status_is_manual = 1,
             status_changed_at = ?, status_change_reason = 'Manual hold'
           WHERE id = ?`,
          new Date(Date.now() - 60 * 86_400_000).toISOString(),
          manual.id,
        );
        return null;
      },
    );
    await runInDurableObject<OrganizationStore, null>(
      stores.get(stores.idFromName("organization-alpha")),
      (_instance, state) => {
        runRosterAutomations(state.storage, "organization-alpha", new Date());
        return null;
      },
    );
    const profiles = organizationProfilesResponseSchema.parse(
      await (
        await exports.default.fetch(api("alpha.localhost", "/api/organization/profiles", cookie))
      ).json(),
    );
    expect(profiles.profiles.find(({ id }) => id === manual.id)?.globalStatus).toBe("Idle");
    expect(profiles.profiles.find(({ id }) => id === staff.id)?.globalStatus).toBe("Active");
  });

  it("does not expire pending RSVPs when RSVP expiry is disabled", async () => {
    const cookie = await signIn();
    await write("alpha.localhost", "/api/organization/profiles", cookie, {
      displayName: "Expiry Disabled Singer",
      voicePart: "S1",
    });
    const roster = organizationRosterConfigurationResponseSchema.parse(
      await (
        await exports.default.fetch(
          api("alpha.localhost", "/api/organization/roster-configuration", cookie),
        )
      ).json(),
    );
    const saved = await write(
      "alpha.localhost",
      "/api/organization/roster-configuration",
      cookie,
      { ...roster, rsvpExpiryEnabled: false },
      "PUT",
    );
    expect(saved.status).toBe(200);
    const venueId = await createVenue(cookie);
    const future = organizationEventSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/events", cookie, {
          startsAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
          title: "Expiry Disabled Performance",
          type: "Performance",
          rsvpDeadlineDate: "2030-01-01",
          venueId,
        })
      ).json(),
    );
    await runInDurableObject<OrganizationStore, null>(
      stores.get(stores.idFromName("organization-alpha")),
      (_instance, state) => {
        runRosterAutomations(state.storage, "organization-alpha", new Date());
        return null;
      },
    );
    const rows = organizationAttendanceResponseSchema.parse(
      await (
        await exports.default.fetch(
          api("alpha.localhost", `/api/organization/events/${future.id}/attendance`, cookie),
        )
      ).json(),
    );
    expect(rows.rows.every((row) => row.rsvp === "Pending")).toBe(true);
  });

  it("does not change statuses when status automation is disabled", async () => {
    const cookie = await signIn();
    const profile = organizationProfileResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/profiles", cookie, {
          displayName: "Automation Disabled Singer",
          voicePart: "S1",
        })
      ).json(),
    );
    const roster = organizationRosterConfigurationResponseSchema.parse(
      await (
        await exports.default.fetch(
          api("alpha.localhost", "/api/organization/roster-configuration", cookie),
        )
      ).json(),
    );
    const saved = await write(
      "alpha.localhost",
      "/api/organization/roster-configuration",
      cookie,
      { ...roster, statusAutomationEnabled: false },
      "PUT",
    );
    expect(saved.status).toBe(200);
    const venueId = await createVenue(cookie);
    for (let index = 1; index <= 3; index += 1) {
      const event = organizationEventSchema.parse(
        await (
          await write("alpha.localhost", "/api/organization/events", cookie, {
            startsAt: new Date(Date.now() - index * 3 * 86_400_000).toISOString(),
            title: `Disabled Missed Performance ${String(index)}`,
            type: "Performance",
            rsvpDeadlineDate: "2030-01-01",
            venueId,
          })
        ).json(),
      );
      await write(
        "alpha.localhost",
        `/api/organization/events/${event.id}/rsvp`,
        cookie,
        { profileId: profile.id, rsvp: "No" },
        "PUT",
      );
    }
    await runInDurableObject<OrganizationStore, null>(
      stores.get(stores.idFromName("organization-alpha")),
      (_instance, state) => {
        runRosterAutomations(state.storage, "organization-alpha", new Date());
        return null;
      },
    );
    const profiles = organizationProfilesResponseSchema.parse(
      await (
        await exports.default.fetch(api("alpha.localhost", "/api/organization/profiles", cookie))
      ).json(),
    );
    expect(profiles.profiles.find(({ id }) => id === profile.id)?.globalStatus).toBe("Active");
  });

  it("marks a performer Inactive after three Absent attendances", async () => {
    const cookie = await signIn();
    const profile = organizationProfileResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/profiles", cookie, {
          displayName: "Absent Singer",
          voicePart: "S1",
        })
      ).json(),
    );
    const venueId = await createVenue(cookie);
    for (let index = 1; index <= 3; index += 1) {
      const event = organizationEventSchema.parse(
        await (
          await write("alpha.localhost", "/api/organization/events", cookie, {
            startsAt: new Date(Date.now() - index * 3 * 86_400_000).toISOString(),
            title: `Absent Performance ${String(index)}`,
            type: "Performance",
            rsvpDeadlineDate: "2030-01-01",
            venueId,
          })
        ).json(),
      );
      const attendance = await write(
        "alpha.localhost",
        `/api/organization/events/${event.id}/attendance`,
        cookie,
        { updates: [{ attendance: "Absent", profileId: profile.id }] },
        "PUT",
      );
      expect(attendance.status).toBe(200);
    }
    const profiles = organizationProfilesResponseSchema.parse(
      await (
        await exports.default.fetch(api("alpha.localhost", "/api/organization/profiles", cookie))
      ).json(),
    );
    expect(profiles.profiles.find(({ id }) => id === profile.id)?.globalStatus).toBe("Inactive");
    const history = organizationProfileStatusHistoryResponseSchema.parse(
      await (
        await exports.default.fetch(
          api("alpha.localhost", `/api/organization/profiles/${profile.id}/status-history`, cookie),
        )
      ).json(),
    );
    expect(history.entries[0]).toMatchObject({
      newStatus: "Inactive",
      triggerType: "performance_miss",
    });
  });

  it("previews pending status changes, On Break timeouts, and RSVP expiries", async () => {
    const cookie = await signIn();
    const missed = organizationProfileResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/profiles", cookie, {
          displayName: "Preview Missed Singer",
          voicePart: "S1",
        })
      ).json(),
    );
    const onBreak = organizationProfileResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/profiles", cookie, {
          displayName: "Preview On Break Singer",
          voicePart: "S2",
        })
      ).json(),
    );
    const venueId = await createVenue(cookie);
    const missedEventIds: string[] = [];
    for (let index = 1; index <= 3; index += 1) {
      const event = organizationEventSchema.parse(
        await (
          await write("alpha.localhost", "/api/organization/events", cookie, {
            startsAt: new Date(Date.now() - index * 3 * 86_400_000).toISOString(),
            title: `Preview Missed Performance ${String(index)}`,
            type: "Performance",
            rsvpDeadlineDate: "2030-01-01",
            venueId,
          })
        ).json(),
      );
      missedEventIds.push(event.id);
    }
    const now = new Date().toISOString();
    await runInDurableObject<OrganizationStore, null>(
      stores.get(stores.idFromName("organization-alpha")),
      (_instance, state) => {
        for (const eventId of missedEventIds) {
          state.storage.sql.exec(
            `INSERT INTO event_rosters (event_id, profile_id, rsvp, attendance, created_at, updated_at)
             VALUES (?, ?, 'No', 'Pending', ?, ?)`,
            eventId,
            missed.id,
            now,
            now,
          );
        }
        state.storage.sql.exec(
          `UPDATE profiles SET global_status = 'Idle', status_is_manual = 0,
             status_changed_at = ?, status_change_reason = 'Planned leave'
           WHERE id = ?`,
          new Date(Date.now() - 60 * 86_400_000).toISOString(),
          onBreak.id,
        );
        return null;
      },
    );
    await write("alpha.localhost", "/api/organization/events", cookie, {
      startsAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
      title: "Preview Expiry Performance",
      type: "Performance",
      rsvpDeadlineDate: new Date(Date.now() - 86_400_000).toISOString().slice(0, 10),
      venueId,
    });
    const roster = organizationRosterConfigurationResponseSchema.parse(
      await (
        await exports.default.fetch(
          api("alpha.localhost", "/api/organization/roster-configuration", cookie),
        )
      ).json(),
    );
    const preview = organizationRosterAutomationPreviewResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/roster-configuration/preview", cookie, {
          configuration: { ...roster, onBreakTimeoutDays: 30 },
          profileId: null,
        })
      ).json(),
    );
    expect(preview).toMatchObject({
      affectedProfileCount: 2,
      onBreakTimeoutCount: 1,
      rsvpExpiryCount: 2,
      statusChangeCount: 2,
    });
    expect(preview.selectedProfile).toBeNull();
  });

  it("applies the On Break timeout when the roster configuration is saved", async () => {
    const cookie = await signIn();
    const profile = organizationProfileResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/profiles", cookie, {
          displayName: "Config Save Singer",
          voicePart: "S1",
        })
      ).json(),
    );
    await runInDurableObject<OrganizationStore, null>(
      stores.get(stores.idFromName("organization-alpha")),
      (_instance, state) => {
        state.storage.sql.exec(
          `UPDATE profiles SET global_status = 'Idle', status_is_manual = 0,
             status_changed_at = ?, status_change_reason = 'Planned leave'
           WHERE id = ?`,
          new Date(Date.now() - 60 * 86_400_000).toISOString(),
          profile.id,
        );
        return null;
      },
    );
    const roster = organizationRosterConfigurationResponseSchema.parse(
      await (
        await exports.default.fetch(
          api("alpha.localhost", "/api/organization/roster-configuration", cookie),
        )
      ).json(),
    );
    const saved = await write(
      "alpha.localhost",
      "/api/organization/roster-configuration",
      cookie,
      { ...roster, onBreakTimeoutDays: 30 },
      "PUT",
    );
    expect(saved.status).toBe(200);
    const profiles = organizationProfilesResponseSchema.parse(
      await (
        await exports.default.fetch(api("alpha.localhost", "/api/organization/profiles", cookie))
      ).json(),
    );
    expect(profiles.profiles.find(({ id }) => id === profile.id)?.globalStatus).toBe("Inactive");
  });

  it("writes audit events for automated RSVP and status changes", async () => {
    const cookie = await signIn();
    const profile = organizationProfileResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/profiles", cookie, {
          displayName: "Audit Singer",
          voicePart: "S1",
        })
      ).json(),
    );
    const venueId = await createVenue(cookie);
    for (let index = 1; index <= 3; index += 1) {
      const event = organizationEventSchema.parse(
        await (
          await write("alpha.localhost", "/api/organization/events", cookie, {
            startsAt: new Date(Date.now() - index * 3 * 86_400_000).toISOString(),
            title: `Audit Missed Performance ${String(index)}`,
            type: "Performance",
            rsvpDeadlineDate: "2030-01-01",
            venueId,
          })
        ).json(),
      );
      await write(
        "alpha.localhost",
        `/api/organization/events/${event.id}/rsvp`,
        cookie,
        { profileId: profile.id, rsvp: "No" },
        "PUT",
      );
    }
    await write("alpha.localhost", "/api/organization/events", cookie, {
      startsAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
      title: "Audit Expiry Performance",
      type: "Performance",
      rsvpDeadlineDate: new Date(Date.now() - 86_400_000).toISOString().slice(0, 10),
      venueId,
    });
    await runInDurableObject<OrganizationStore, null>(
      stores.get(stores.idFromName("organization-alpha")),
      (_instance, state) => {
        runRosterAutomations(state.storage, "organization-alpha", new Date());
        return null;
      },
    );
    const auditActions: string[] = [];
    const auditActorTypes: string[] = [];
    await runInDurableObject<OrganizationStore, null>(
      stores.get(stores.idFromName("organization-alpha")),
      (_instance, state) => {
        for (const row of state.storage.sql
          .exec<{ readonly action: string; readonly actorType: string }>(
            "SELECT action, actor_type AS actorType FROM audit_events",
          )
          .toArray()) {
          auditActions.push(row.action);
          auditActorTypes.push(row.actorType);
        }
        return null;
      },
    );
    expect(auditActions).toContain("profile.status.automated");
    expect(auditActions).toContain("event.rsvp.automated");
    const automatedIndexes = auditActions
      .map((action, index) =>
        action === "profile.status.automated" || action === "event.rsvp.automated" ? index : -1,
      )
      .filter((index) => index >= 0);
    for (const index of automatedIndexes) {
      expect(auditActorTypes[index]).toBe("system");
    }
  });

  it("evaluates only specified profile IDs during single or bulk mutations without full roster scan", async () => {
    const orgId = "organization-alpha";
    const cookie = await signIn();

    // Create Profile 1 and Profile 2 as active performers
    const profile1 = organizationProfileResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/profiles", cookie, {
          displayName: "Performer One",
          voicePart: "S1",
        })
      ).json(),
    );
    const profile2 = organizationProfileResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/profiles", cookie, {
          displayName: "Performer Two",
          voicePart: "A1",
        })
      ).json(),
    );

    // Create 3 past performance events and record "Absent" attendance for both profiles
    const venueId = await createVenue(cookie);
    const now = Date.now();
    const eventIds: string[] = [];
    for (let i = 1; i <= 3; i++) {
      const event = organizationEventSchema.parse(
        await (
          await write("alpha.localhost", "/api/organization/events", cookie, {
            durationMinutes: 60,
            rsvpDeadlineDate: "2030-01-01",
            startsAt: new Date(now - (4 - i) * 86_400_000).toISOString(),
            title: `Past Performance ${String(i)}`,
            type: "Performance",
            venueId,
          })
        ).json(),
      );
      eventIds.push(event.id);
    }

    const stub = stores.get(stores.idFromName(orgId));
    await runInDurableObject<OrganizationStore, null>(stub, (_instance, state) => {
      for (const eventId of eventIds) {
        state.storage.sql.exec(
          `INSERT OR REPLACE INTO event_rosters (event_id, profile_id, rsvp, attendance, created_at, updated_at)
           VALUES (?, ?, 'No', 'Absent', ?, ?), (?, ?, 'No', 'Absent', ?, ?)`,
          eventId,
          profile1.id,
          new Date(now).toISOString(),
          new Date(now).toISOString(),
          eventId,
          profile2.id,
          new Date(now).toISOString(),
          new Date(now).toISOString(),
        );
      }
      return null;
    });

    // Both profiles are still Active
    const readStatuses = async (): Promise<{ p1: string; p2: string }> => {
      return runInDurableObject<OrganizationStore, { p1: string; p2: string }>(
        stub,
        (_instance, state) => {
          const rows = state.storage.sql
            .exec<{ readonly id: string; readonly global_status: string }>(
              "SELECT id, global_status FROM profiles WHERE id IN (?, ?)",
              profile1.id,
              profile2.id,
            )
            .toArray();
          const p1 = rows.find((r) => r.id === profile1.id)?.global_status ?? "";
          const p2 = rows.find((r) => r.id === profile2.id)?.global_status ?? "";
          return { p1, p2 };
        },
      );
    };

    expect(await readStatuses()).toEqual({ p1: "Active", p2: "Active" });

    // Recalculate ONLY profile 1
    await runInDurableObject<OrganizationStore, null>(stub, (_instance, state) => {
      recalculateProfileStatuses(state.storage, orgId, new Date(), "req-target-1", [profile1.id]);
      return null;
    });

    // Profile 1 became Inactive due to 3 missed performances; Profile 2 is UNTOUCHED and remains Active!
    expect(await readStatuses()).toEqual({ p1: "Inactive", p2: "Active" });

    // Now recalculate profile 2
    await runInDurableObject<OrganizationStore, null>(stub, (_instance, state) => {
      recalculateProfileStatuses(state.storage, orgId, new Date(), "req-target-2", [profile2.id]);
      return null;
    });

    // Profile 2 is now also Inactive
    expect(await readStatuses()).toEqual({ p1: "Inactive", p2: "Inactive" });
  });

  it("does not re-evaluate global status automations on outbox continuation wakes until nextDueAt", async () => {
    const orgId = "organization-alpha";
    const cookie = await signIn();

    const profile = organizationProfileResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/profiles", cookie, {
          displayName: "Continuation Singer",
          voicePart: "T1",
        })
      ).json(),
    );

    const venueId = await createVenue(cookie);
    const now = Date.now();
    // Create an event whose RSVP deadline has passed
    const event = organizationEventSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/events", cookie, {
          durationMinutes: 120,
          rsvpDeadlineDate: new Date(now - 86_400_000).toISOString().slice(0, 10),
          startsAt: new Date(now + 3 * 86_400_000).toISOString(),
          title: "Continuation Performance",
          type: "Performance",
          venueId,
        })
      ).json(),
    );

    const stub = stores.get(stores.idFromName(orgId));

    // First, run full alarm to establish scheduler_state with nextDueAt in the future
    await runInDurableObject<OrganizationStore, null>(stub, (_instance, state) => {
      const queue = requireBinding(env.JOBS_QUEUE, "JOBS_QUEUE");
      return runOrganizationAlarm(state.storage, queue, new Date(now), { force: true }).then(
        () => null,
      );
    });

    // Insert pending outbox jobs and an event_rosters row with 'Pending' RSVP
    await runInDurableObject<OrganizationStore, null>(stub, (_instance, state) => {
      state.storage.sql.exec(
        `INSERT OR REPLACE INTO event_rosters (event_id, profile_id, rsvp, attendance, created_at, updated_at)
         VALUES (?, ?, 'Pending', 'Pending', ?, ?)`,
        event.id,
        profile.id,
        new Date(now).toISOString(),
        new Date(now).toISOString(),
      );
      state.storage.sql.exec(
        `INSERT INTO scheduled_job_outbox (job_id, kind, idempotency_key, due_at, created_at)
         VALUES ('job-cont-1', 'ticket_notification', 'key-cont-1', ?, ?)`,
        new Date(now - 1_000).toISOString(),
        new Date(now - 1_000).toISOString(),
      );
      return null;
    });

    // Run alarm 1 second later without force (simulating 1-second continuation wake to drain outbox)
    await runInDurableObject<OrganizationStore, null>(stub, (_instance, state) => {
      const queue = requireBinding(env.JOBS_QUEUE, "JOBS_QUEUE");
      return runOrganizationAlarm(state.storage, queue, new Date(now + 1_000), {
        force: false,
      }).then(() => null);
    });

    // Assert the outbox job was enqueued, but RSVP was NOT expired because isDue was false
    const rsvpStatusAfterContinuation = await runInDurableObject<OrganizationStore, string>(
      stub,
      (_instance, state) => {
        const outboxJob = state.storage.sql
          .exec<{ readonly enqueued_at: string | null }>(
            "SELECT enqueued_at FROM scheduled_job_outbox WHERE job_id = 'job-cont-1'",
          )
          .one();
        expect(outboxJob.enqueued_at).not.toBeNull();

        const roster = state.storage.sql
          .exec<{ readonly rsvp: string }>(
            "SELECT rsvp FROM event_rosters WHERE event_id = ? AND profile_id = ?",
            event.id,
            profile.id,
          )
          .one();
        return roster.rsvp;
      },
    );
    expect(rsvpStatusAfterContinuation).toBe("Pending");

    // When forced or due, it DOES run the automation and expires the RSVP to 'No'
    await runInDurableObject<OrganizationStore, null>(stub, (_instance, state) => {
      const queue = requireBinding(env.JOBS_QUEUE, "JOBS_QUEUE");
      return runOrganizationAlarm(state.storage, queue, new Date(now + 1_000), {
        force: true,
      }).then(() => null);
    });

    const rsvpStatusAfterForced = await runInDurableObject<OrganizationStore, string>(
      stub,
      (_instance, state) => {
        const roster = state.storage.sql
          .exec<{ readonly rsvp: string }>(
            "SELECT rsvp FROM event_rosters WHERE event_id = ? AND profile_id = ?",
            event.id,
            profile.id,
          )
          .one();
        return roster.rsvp;
      },
    );
    expect(rsvpStatusAfterForced).toBe("No");
  });
});

it("bounds decision histories and supports a 500-profile bulk attendance update", async () => {
  const cookie = await signIn();
  const stub = stores.getByName("organization-alpha");
  const fixture = await runInDurableObject<
    OrganizationStore,
    { profileIds: string[]; eventId: string }
  >(stub, (_instance, state) => {
    const at = new Date().toISOString();
    const profileIds = Array.from({ length: 500 }, () => crypto.randomUUID());
    for (const [index, id] of profileIds.entries()) {
      state.storage.sql.exec(
        "INSERT INTO profiles (id, display_name, voice_part, created_at, updated_at) VALUES (?, ?, 'S1', ?, ?)",
        id,
        `Bounded Singer ${String(index)}`,
        at,
        at,
      );
    }
    const eventIds: string[] = [];
    for (let index = 0; index < 201; index += 1) {
      const id = crypto.randomUUID();
      eventIds.push(id);
      state.storage.sql.exec(
        "INSERT INTO events (id, title, type, starts_at, duration_minutes, created_at, updated_at) VALUES (?, ?, 'Performance', ?, 60, ?, ?)",
        id,
        `History ${String(index)}`,
        new Date(Date.now() - (index + 3) * 86400000).toISOString(),
        at,
        at,
      );
    }
    const recoveringId = profileIds[499];
    if (!recoveringId) throw new Error("missing recovery profile");
    state.storage.sql.exec(
      "UPDATE profiles SET global_status = 'Inactive' WHERE id = ?",
      recoveringId,
    );
    let earliestYes = "";
    for (let index = 1; index <= 25; index += 1) {
      const id = crypto.randomUUID();
      if (index === 1) earliestYes = id;
      state.storage.sql.exec(
        "INSERT INTO events (id, title, type, starts_at, duration_minutes, created_at, updated_at) VALUES (?, ?, 'Performance', ?, 60, ?, ?)",
        id,
        `Future ${String(index)}`,
        new Date(Date.now() + index * 86400000).toISOString(),
        at,
        at,
      );
      state.storage.sql.exec(
        "INSERT INTO event_rosters (event_id, profile_id, rsvp, attendance, created_at, updated_at) VALUES (?, ?, 'Yes', 'Pending', ?, ?)",
        id,
        recoveringId,
        at,
        at,
      );
    }
    expect(readProfiles(state.storage, profileIds.slice(0, 101))).toHaveLength(101);
    expect(readProfiles(state.storage, [...profileIds, ...profileIds])).toHaveLength(500);
    expect(readProfiles(state.storage, [])).toEqual([]);
    const histories = readPerformances(state.storage, profileIds);
    expect(histories.length).toBeLessThanOrEqual(500 * 21);
    expect(histories.some((row) => row.profileId === recoveringId && row.id === earliestYes)).toBe(
      true,
    );
    expect(
      recalculateProfileStatuses(
        state.storage,
        "organization-alpha",
        new Date(),
        "bounded-recovery",
        profileIds,
      ),
    ).toBe(1);
    expect(
      state.storage.sql
        .exec<{ readonly triggerId: string }>(
          "SELECT trigger_id AS triggerId FROM profile_status_history WHERE profile_id = ? ORDER BY occurred_at DESC LIMIT 1",
          recoveringId,
        )
        .one().triggerId,
    ).toBe(earliestYes);
    const eventId = eventIds[0];
    if (!eventId) throw new Error("missing event");
    return { profileIds, eventId };
  });
  const response = await write(
    "alpha.localhost",
    `/api/organization/events/${fixture.eventId}/attendance`,
    cookie,
    { updates: fixture.profileIds.map((profileId) => ({ profileId, attendance: "Present" })) },
    "PUT",
  );
  expect(response.status).toBe(200);
});

it("pages past ongoing performances and preserves local-day and tie ordering", async () => {
  await runInDurableObject<OrganizationStore, null>(
    stores.getByName("organization-alpha"),
    (_instance, state) => {
      const now = new Date("2026-09-30T12:00:00.000Z");
      const at = now.toISOString();
      const profileId = crypto.randomUUID();
      state.storage.sql.exec(
        "INSERT INTO profiles (id, display_name, voice_part, created_at, updated_at) VALUES (?, 'Paging Singer', 'S1', ?, ?)",
        profileId,
        at,
        at,
      );
      for (let index = 0; index < 101; index += 1) {
        state.storage.sql.exec(
          "INSERT INTO events (id, title, type, starts_at, duration_minutes, created_at, updated_at) VALUES (?, 'Ongoing', 'Performance', '2026-09-30T11:00:00.000Z', 120, ?, ?)",
          crypto.randomUUID(),
          at,
          at,
        );
      }
      state.storage.sql.exec(
        "INSERT INTO events (id, title, type, starts_at, created_at, updated_at) VALUES (?, 'No duration today', 'Performance', '2026-09-30T08:00:00.000Z', ?, ?)",
        crypto.randomUUID(),
        at,
        at,
      );
      const endedIds = Array.from({ length: 4 }, () => crypto.randomUUID())
        .sort()
        .reverse();
      for (const id of endedIds) {
        state.storage.sql.exec(
          "INSERT INTO events (id, title, type, starts_at, duration_minutes, created_at, updated_at) VALUES (?, 'Ended', 'Performance', '2026-09-29T08:00:00.000Z', 60, ?, ?)",
          id,
          at,
          at,
        );
      }
      for (const flag of ["is_archived", "is_canceled"] as const) {
        state.storage.sql.exec(
          `INSERT INTO events (id, title, type, starts_at, duration_minutes, ${flag}, created_at, updated_at) VALUES (?, 'Excluded', 'Performance', '2026-09-30T06:00:00.000Z', 60, 1, ?, ?)`,
          crypto.randomUUID(),
          at,
          at,
        );
      }
      const histories = readPerformances(state.storage, [profileId], {
        now,
        timezone: "America/New_York",
        endedLimit: 3,
        includeRecent: false,
      });
      expect(histories.map((row) => row.id)).toEqual(endedIds.slice(0, 3));
      return null;
    },
  );
});
