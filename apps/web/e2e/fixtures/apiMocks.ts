import { expect, type Page } from "@playwright/test";
import {
  communicationReachResponseSchema,
  donationResponseSchema,
  donationThankYouBulkSendRequestSchema,
  donationThankYouBulkSendResponseSchema,
  donationThankYouEmailSendRequestSchema,
  donationThankYouPreviewRequestSchema,
  donationThankYouPreviewResponseSchema,
  donationThankYouUpdateRequestSchema,
  manualDonationCreateRequestSchema,
  organizationAttendanceBulkRequestSchema,
  seatingConfigurationRequestSchema,
  type AccountOrganization,
  type DonationRecord,
  type MemberDashboardResponse,
  type MemberProfile,
  type OrganizationAttendanceRow,
  type OrganizationEvent,
  type OrganizationNotification,
  type OrganizationProfile,
  type OrganizationSeatingChart,
  type SingerEvent,
  type SingerLearningTrackPiece,
} from "@choir/contracts";
import {
  buildAttendanceRow,
  buildCalendarSettingsResponse,
  buildComplianceAssigneesResponse,
  buildDirectoryAltoProfile,
  buildDonation,
  buildMemberProfile,
  buildNonprofitComplianceSettingsResponse,
  buildOrganizationEvent,
  buildOrganizationMfaPolicyResponse,
  buildOrganizationMfaVerificationResponse,
  buildOrganizationProfile,
  buildOrganizationProvisionResponse,
  buildPlatformOrganizationPublicDomainsResponse,
  buildPlatformOrganizationStripeConnectResponse,
  buildFleetSchemaStatusResponse,
  buildHealthResponse,
  buildPlatformContextResponse,
  buildPlatformDeadLettersResponse,
  buildPlatformElevationRevocationResponse,
  buildPlatformMfaEnrollmentResponse,
  buildPlatformMfaStatusResponse,
  buildPlatformOrganizationContextResponse,
  buildPlatformOrganizationsResponse,
  buildRehearsalSingerEvent,
  buildRosterConfigurationResponse,
  buildRsvpHistoryEntry,
  buildSeatingChart,
  buildSeatingConfiguration,
  buildSingerEvent,
  buildSingerSeatingResponse,
  buildUnassignedAttendanceRow,
  buildUnassignedProfile,
  buildUnexpectedAttendanceRow,
  buildUnexpectedProfile,
  buildVenue,
  buildVenueDeleteResponse,
  createMutableState,
  defaultFixtureRequestId,
  fixtureIds,
  organizationAlphaId,
  type MutableState,
} from "./builders";
import {
  fulfillJson,
  installSessionShell,
  type SessionShell,
  type SessionUserOverrides,
} from "./session";
import {
  installInvitationMocks,
  installOrganizationShell,
  type InvitationMocks,
  type OrganizationRole,
  type OrganizationShell,
} from "./organization";

export type { OrganizationRole };

export interface StrictGuard {
  readonly unexpectedRequests: readonly string[];
  assertNoUnexpectedRequests(): void;
}

/**
 * Standalone strict mock scope for specs that compose smaller installs instead of
 * installOrganizationApi. Register first: later spec routes shadow the guard, so only genuinely
 * unmocked app `/api/**` requests are recorded (served 404) and reported by the assertion.
 */
export async function installStrictGuard(page: Page): Promise<StrictGuard> {
  const unexpectedRequests: string[] = [];
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    unexpectedRequests.push(`${route.request().method()} ${url.pathname}${url.search}`);
    await fulfillJson(route, { requestId: defaultFixtureRequestId }, 404);
  });
  return {
    assertNoUnexpectedRequests: () => {
      expect(
        unexpectedRequests,
        `Unexpected app API requests escaped the mocked fixture boundary: ${unexpectedRequests.join(", ")}. ` +
          `Register them in apps/web/e2e/fixtures/ or mark the suite non-strict (see fixtures README).`,
      ).toEqual([]);
    },
    unexpectedRequests,
  };
}

export interface OrganizationApiOptions {
  /** Health hostname to model a tenant host or the product base host in browser tests. */
  readonly baseHostname?: string;
  readonly role?: OrganizationRole;
  readonly modules?: readonly string[];
  readonly organizationId?: string;
  readonly memberships?: readonly AccountOrganization[];
  readonly user?: SessionUserOverrides;
  readonly initiallySignedIn?: boolean;
  /**
   * Strict mock scope: any app `/api/**` request that reaches no registered mock is recorded
   * and served a 404. Finish the test with `await api.assertNoUnexpectedRequests()` to fail on
   * leaks. Register spec-specific routes after install: later registrations shadow the guard.
   */
  readonly strict?: boolean;
}

export interface OrganizationApi {
  readonly session: SessionShell;
  readonly organization: OrganizationShell;
  readonly invitations: InvitationMocks["invitations"];
  readonly profiles: MutableState<OrganizationProfile[]>;
  readonly memberProfile: MutableState<MemberProfile>;
  readonly events: MutableState<OrganizationEvent[]>;
  readonly attendanceRows: MutableState<Map<string, OrganizationAttendanceRow>>;
  readonly seatingCharts: MutableState<OrganizationSeatingChart[]>;
  readonly seatingConfiguration: MutableState<ReturnType<typeof buildSeatingConfiguration>>;
  readonly singerEvents: MutableState<SingerEvent[]>;
  readonly learningTracks: MutableState<SingerLearningTrackPiece[]>;
  readonly donations: MutableState<DonationRecord[]>;
  readonly notifications?: readonly OrganizationNotification[];
  readonly unexpectedRequests: readonly string[];
  assertNoUnexpectedRequests(): void;
  setNotifications?(list: OrganizationNotification[]): void;
  setSingerDashboard(response: MemberDashboardResponse | null): void;
}

/**
 * Full mocked workspace: session shell + organization shell + the roster/events/attendance/
 * seating/singer collections previously inlined in every large spec, plus donation and member
 * dashboard handles. Feature specs express only the behavior that differs for that test, e.g.
 * `api.donations.set([buildDonation({ buyerName: "Ada Donor" })])`.
 *
 * Served bytes for fixture-defined payloads are identical to the pre-extraction specs; every
 * builder validates through its contract schema so drift fails at fixture definition.
 * Request-driven echo routes (PUT/POST handlers reflecting the browser body) are intentionally
 * not schema-validated: their shape is owned by the live request.
 */
export async function installOrganizationApi(
  page: Page,
  options: OrganizationApiOptions = {},
): Promise<OrganizationApi> {
  const guard = options.strict ? await installStrictGuard(page) : null;

  const session = await installSessionShell(page, {
    initiallySignedIn: options.initiallySignedIn,
    user: options.user,
  });
  // Mocked Organization journeys run on the preview server's loopback address.
  // Keep the product base explicit so tests can model tenant and platform hosts.
  await page.route("**/api/health", async (route) => {
    await fulfillJson(
      route,
      buildHealthResponse({ baseHostname: options.baseHostname ?? "localhost" }),
    );
  });
  const organization = await installOrganizationShell(page, {
    memberships: options.memberships,
    modules: options.modules,
    organizationId: options.organizationId ?? organizationAlphaId,
    role: options.role,
  });
  const { invitations } = await installInvitationMocks(page, {});

  const requestId = "99999999-9999-4999-8999-999999999999";
  const profiles = createMutableState<OrganizationProfile[]>([
    buildOrganizationProfile({}),
    buildUnexpectedProfile(),
  ]);
  const memberProfile = createMutableState<MemberProfile>(buildMemberProfile({}));
  const events = createMutableState<OrganizationEvent[]>([buildOrganizationEvent({})]);
  const attendanceRows = createMutableState<Map<string, OrganizationAttendanceRow>>(
    new Map([
      [fixtureIds.browserProfileId, buildAttendanceRow({})],
      [fixtureIds.unexpectedProfileId, buildUnexpectedAttendanceRow()],
    ]),
  );
  const seatingCharts = createMutableState<OrganizationSeatingChart[]>([]);
  const seatingConfiguration = createMutableState(buildSeatingConfiguration());
  const singerEvents = createMutableState<SingerEvent[]>([
    buildSingerEvent({}),
    buildRehearsalSingerEvent(),
  ]);
  const learningTracks = createMutableState<SingerLearningTrackPiece[]>([]);
  const donations = createMutableState<DonationRecord[]>([]);
  let singerDashboard: MemberDashboardResponse | null = null;

  // Mutable platform MFA status shadowing the shell default so TOTP lifecycle tests can flip it.
  const platformMfaState = createMutableState({
    activePlatformAdministrator: false,
    enrollmentComplete: false,
    twoFactorEnabled: false,
  });
  await page.route("**/api/platform/mfa/status", async (route) => {
    await fulfillJson(route, { ...platformMfaState.get(), requestId });
  });
  const organizationRecoveryCodes = Array.from(
    { length: 10 },
    (_, index) => `organization-recovery-${String(index + 1).padStart(2, "0")}`,
  );
  await page.route("**/api/auth/two-factor/enable", async (route) => {
    await fulfillJson(route, buildPlatformMfaEnrollmentResponse(organizationRecoveryCodes));
  });
  await page.route("**/api/auth/two-factor/verify-totp", async (route) => {
    platformMfaState.update({ twoFactorEnabled: true });
    organization.authStatus.update({ twoFactorEnabled: true, twoFactorVerified: true });
    await fulfillJson(route, { status: true });
  });
  await page.route("**/api/organization/mfa/verify", async (route) => {
    const expiresAt = "2026-07-21T08:00:00.000Z";
    organization.authStatus.update({ mfaVerifiedUntil: expiresAt });
    await fulfillJson(route, buildOrganizationMfaVerificationResponse(expiresAt, requestId));
  });
  const mfaPolicyState = createMutableState({ mfaRequired: false });
  await page.route("**/api/organization/auth-policy", async (route) => {
    const next = !mfaPolicyState.get().mfaRequired;
    mfaPolicyState.set({ mfaRequired: next });
    organization.authStatus.update({ mfaRequired: next, mfaVerifiedUntil: null });
    await fulfillJson(
      route,
      buildOrganizationMfaPolicyResponse(next, "55555555-5555-4555-8555-555555555555"),
    );
  });

  await page.route("**/api/organization/profiles", async (route) => {
    if (route.request().method() === "POST") {
      const body: unknown = route.request().postDataJSON();
      const profileData = typeof body === "object" && body !== null ? body : {};
      const newProfile = buildOrganizationProfile({
        ...profileData,
        id: crypto.randomUUID(),
      });
      profiles.set([...profiles.get(), newProfile]);
      await fulfillJson(route, { ...newProfile, requestId });
      return;
    }
    const base = profiles.get();
    await fulfillJson(route, {
      profiles: page.url().includes("/admin/rsvp") ? [...base, buildUnassignedProfile()] : base,
      requestId,
    });
  });
  await page.route("**/api/organization/profiles/*", async (route) => {
    const url = route.request().url();
    const id = url.split("/").pop()?.split("?")[0] ?? fixtureIds.browserProfileId;
    const body: unknown = route.request().postDataJSON();
    const update = typeof body === "object" && body !== null ? body : {};
    profiles.set(
      profiles
        .get()
        .map((candidate) => (candidate.id === id ? { ...candidate, ...update } : candidate)),
    );
    const existing = profiles.get().find((candidate) => candidate.id === id);
    await fulfillJson(route, {
      ...(existing ?? update),
      createdAt: "2026-07-20T20:00:00.000Z",
      id,
      requestId,
      updatedAt: "2026-07-20T20:15:00.000Z",
    });
  });
  await page.route("**/api/organization/profiles/*/status-history", async (route) => {
    const url = route.request().url();
    const parts = url.split("/");
    const idIndex = parts.indexOf("profiles");
    const rawId = idIndex >= 0 ? parts[idIndex + 1] : undefined;
    const profileId =
      rawId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawId)
        ? rawId
        : fixtureIds.browserProfileId;
    await fulfillJson(route, { entries: [], profileId, requestId });
  });
  await page.route("**/api/organization/profiles/*/deliveries", async (route) => {
    await fulfillJson(route, { deliveries: [], requestId });
  });
  await page.route("**/api/organization/profiles/*/activity", async (route) => {
    const url = route.request().url();
    const parts = url.split("/");
    const idIndex = parts.indexOf("profiles");
    const rawId = idIndex >= 0 ? parts[idIndex + 1] : undefined;
    const profileId =
      rawId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawId)
        ? rawId
        : fixtureIds.browserProfileId;
    await fulfillJson(route, {
      attendance: {
        lastAttendedEvent: null,
        recentRehearsals: { absentCount: 0, pendingCount: 0, presentCount: 0, totalCount: 0 },
      },
      emailHealth: {
        bounceReason: "",
        doNotEmail: false,
        lastBounceAt: null,
        lastDeliveredAt: null,
        providerEmailSuppressed: false,
      },
      lastPollResponseAt: null,
      lastRsvpResponseAt: null,
      portal: {
        emailVerified: true,
        hasGoogleAccount: false,
        hasPassword: true,
        joinedAt: "2026-07-20T20:00:00.000Z",
        joinedViaInviteLink: false,
        lastActiveAt: "2026-07-21T18:00:00.000Z",
        linked: true,
        passkeyCount: 1,
        pendingInvitation: null,
        role: "member",
        twoFactorEnabled: false,
      },
      profileCreatedAt: "2026-07-20T20:00:00.000Z",
      profileId,
      profileUpdatedAt: "2026-07-20T20:15:00.000Z",
      requestId,
      timeline: [
        {
          actorType: "member",
          detail: "Linked Organization portal account",
          id: "portal_joined",
          kind: "portal_joined",
          occurredAt: "2026-07-20T20:00:00.000Z",
          title: "Joined Organization portal",
        },
        {
          actorType: null,
          detail: "",
          id: "profile_created",
          kind: "profile_created",
          occurredAt: "2026-07-20T20:00:00.000Z",
          title: "Profile created",
        },
      ],
    });
  });
  await page.route("**/api/singer/profile", async (route) => {
    if (route.request().method() === "PUT") {
      const body: unknown = route.request().postDataJSON();
      if (typeof body === "object" && body !== null) {
        const update = Object.fromEntries(Object.entries(body));
        memberProfile.update({
          displayName:
            typeof update.displayName === "string"
              ? update.displayName
              : memberProfile.get().displayName,
          phone: typeof update.phone === "string" ? update.phone : memberProfile.get().phone,
          showEmailInDirectory:
            typeof update.showEmailInDirectory === "boolean"
              ? update.showEmailInDirectory
              : memberProfile.get().showEmailInDirectory,
          showPhoneInDirectory:
            typeof update.showPhoneInDirectory === "boolean"
              ? update.showPhoneInDirectory
              : memberProfile.get().showPhoneInDirectory,
          showInDirectory:
            typeof update.showInDirectory === "boolean"
              ? update.showInDirectory
              : memberProfile.get().showInDirectory,
        });
      }
    }
    await fulfillJson(route, { ...memberProfile.get(), requestId });
  });
  await page.route("**/api/singer/directory", async (route) => {
    const current = memberProfile.get();
    await fulfillJson(route, {
      profiles: [
        ...(current.showInDirectory
          ? [
              {
                displayName: current.displayName,
                email: current.showEmailInDirectory ? current.email : "",
                id: current.id,
                phone: current.showPhoneInDirectory ? current.phone : "",
                voicePart: current.voicePart,
              },
            ]
          : []),
        buildDirectoryAltoProfile(),
      ],
      requestId,
    });
  });
  await page.route("**/api/organization/venues", async (route) => {
    await fulfillJson(route, { requestId, venues: [buildVenue({})] });
  });
  await page.route("**/api/organization/venues/*", async (route) => {
    await fulfillJson(route, buildVenueDeleteResponse(fixtureIds.venueId, requestId));
  });
  await page.route("**/api/organization/events", async (route) => {
    await fulfillJson(route, { events: events.get(), requestId });
  });
  await page.route("**/api/organization/events/*/attendance", async (route) => {
    if (route.request().method() === "PUT") {
      const body: unknown = route.request().postDataJSON();
      const parsed = organizationAttendanceBulkRequestSchema.safeParse(body);
      // Mirror the pre-extraction mock: only the first update in a batch is applied. The
      // attendance manager issues follow-up requests for the remaining rows, and the split
      // specs assert the intermediate single-row states.
      const update = parsed.success ? parsed.data.updates[0] : undefined;
      if (update) {
        const current = attendanceRows.get().get(update.profileId);
        if (current) {
          attendanceRows.get().set(update.profileId, {
            ...current,
            attendance: update.attendance,
            rsvp: update.attendance === "Present" ? "Yes" : current.rsvp,
            updatedAt: new Date().toISOString(),
          });
        }
      }
    }
    await fulfillJson(route, {
      eventId: fixtureIds.concertEventId,
      requestId,
      rows: page.url().includes("/admin/rsvp")
        ? [...attendanceRows.get().values(), buildUnassignedAttendanceRow()]
        : [...attendanceRows.get().values()],
    });
  });
  await page.route("**/api/organization/events/*/rsvp-history", async (route) => {
    await fulfillJson(route, {
      entries: [
        buildRsvpHistoryEntry({}),
        buildRsvpHistoryEntry({
          actorType: "system",
          automatic: true,
          displayName: "Unexpected Singer",
          newRsvp: "No",
          occurredAt: "2026-07-20T20:05:00.000Z",
          profileId: fixtureIds.unexpectedProfileId,
          reason: "RSVP deadline passed.",
        }),
      ],
      eventId: fixtureIds.concertEventId,
      requestId,
    });
  });
  await page.route("**/api/organization/audition-settings", async (route) => {
    await fulfillJson(route, {
      adminNotifyEnabled: false,
      adminNotifyUsers: [],
      confirmationMessage: "",
      defaultPerformanceId: null,
      enabled: false,
      migrationReviews: [],
      mode: "open_inquiry",
      rehearsalNotes: "",
      rehearsalSchedule: [],
      requestId,
      slots: [],
      startDate: null,
      venueId: null,
    });
  });
  await page.route("**/api/organization/calendar-settings", async (route) => {
    await fulfillJson(route, buildCalendarSettingsResponse());
  });
  await page.route("**/api/organization/communications/inbound-aliases*", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        aliases: [],
        configured: true,
        inboundBaseAddress: "groups@invalid.example",
        recentEvents: [],
        requestId: "00000000-0000-4000-8000-000000000001",
      }),
      status: 200,
    });
  });

  await page.route("**/api/organization/communications/reach-preview", async (route) => {
    await fulfillJson(
      route,
      communicationReachResponseSchema.parse({
        both: 0,
        email: 0,
        requestId,
        sms: 0,
        ticketBuyerPurchasesOverLimit: 0,
        total: 0,
        undeliverableTicketBuyerPurchases: 0,
        unreachable: 0,
      }),
    );
  });
  await page.route("**/api/organization/compliance", async (route) => {
    if (route.request().method() !== "GET") {
      await route.fallback();
      return;
    }
    await fulfillJson(route, buildNonprofitComplianceSettingsResponse());
  });
  await page.route("**/api/organization/compliance/assignees", async (route) => {
    if (route.request().method() !== "GET") {
      await route.fallback();
      return;
    }
    await fulfillJson(route, buildComplianceAssigneesResponse());
  });
  await page.route("**/api/organization/roster-configuration", async (route) => {
    const configuration =
      route.request().method() === "PUT"
        ? route.request().postDataJSON()
        : buildRosterConfigurationResponse();
    await fulfillJson(route, {
      ...(typeof configuration === "object" && configuration !== null ? configuration : {}),
      requestId,
    });
  });
  await page.route("**/api/organization/seating-configuration", async (route) => {
    if (route.request().method() === "PUT") {
      const parsed = seatingConfigurationRequestSchema.safeParse(route.request().postDataJSON());
      if (parsed.success) {
        seatingConfiguration.set(parsed.data);
      }
    }
    await fulfillJson(route, {
      configuration: seatingConfiguration.get(),
      requestId,
    });
  });
  await page.route("**/api/organization/events/*/seating-charts**", async (route) => {
    if (route.request().url().endsWith("/order")) {
      const body: unknown = route.request().postDataJSON();
      const chartIds =
        typeof body === "object" &&
        body !== null &&
        "chartIds" in body &&
        Array.isArray(body.chartIds)
          ? body.chartIds.filter((value): value is string => typeof value === "string")
          : [];
      const byId = new Map<string, OrganizationSeatingChart>(
        seatingCharts.get().map((chart) => [chart.id, chart]),
      );
      seatingCharts.set(
        chartIds.flatMap((chartId, index) => {
          const chart = byId.get(chartId);
          return chart ? [{ ...chart, sortOrder: index }] : [];
        }),
      );
      await fulfillJson(route, { charts: seatingCharts.get(), requestId });
      return;
    }
    const method = route.request().method();
    if (method === "GET") {
      await fulfillJson(route, { charts: seatingCharts.get(), requestId });
      return;
    }
    if (method === "DELETE") {
      seatingCharts.set([]);
      await fulfillJson(route, {
        chartId: fixtureIds.seatingChartId,
        requestId,
        status: "deleted",
      });
      return;
    }
    const body: unknown = route.request().postDataJSON();
    const chart = buildEchoedSeatingChart(body);
    seatingCharts.set([chart]);
    await fulfillJson(route, chart, method === "POST" ? 201 : 200);
  });
  await page.route(/\/api\/singer\/events(?:\?.*)?$/, async (route) => {
    await fulfillJson(route, {
      events: singerEvents.get(),
      profileId: fixtureIds.browserProfileId,
      requestId,
      timezone: "America/New_York",
    });
  });
  await page.route(/\/api\/singer\/music(?:\?.*)?$/, async (route) => {
    await fulfillJson(route, {
      pieces: learningTracks.get(),
      requestId,
    });
  });
  await page.route("**/api/singer/events/*/seating", async (route) => {
    await fulfillJson(route, buildSingerSeatingResponse());
  });
  await page.route("**/api/singer/events/*/rsvp", async (route) => {
    const body: unknown = route.request().postDataJSON();
    const rsvp =
      typeof body === "object" && body !== null && "rsvp" in body && typeof body.rsvp === "string"
        ? body.rsvp
        : "Pending";
    await fulfillJson(route, {
      eventId: fixtureIds.rehearsalEventId,
      profileId: fixtureIds.browserProfileId,
      requestId,
      rsvp,
      rsvpNote:
        typeof body === "object" &&
        body !== null &&
        "rsvpNote" in body &&
        typeof body.rsvpNote === "string" &&
        rsvp === "No"
          ? body.rsvpNote
          : "",
      updatedAt: "2026-07-20T20:10:00.000Z",
    });
  });
  await page.route("**/api/singer/calendar-feed-url**", async (route) => {
    await fulfillJson(route, { requestId }, 200);
  });
  await page.route("**/api/singer/dashboard", async (route) => {
    if (singerDashboard) {
      await fulfillJson(route, singerDashboard);
      return;
    }
    await fulfillJson(route, { requestId }, 404);
  });

  // New finance reads remain inside the strict shared fixture boundary.
  await page.route("**/api/organization/donation-publications**", async (route) => {
    if (route.request().method() !== "GET") {
      await route.fallback();
      return;
    }
    await fulfillJson(route, { publications: [], current: null, nextCursor: null });
  });
  await page.route("**/api/organization/donation-publication-review**", async (route) => {
    if (route.request().method() !== "GET") {
      await route.fallback();
      return;
    }
    await fulfillJson(route, { donations: [], nextCursor: null });
  });
  await page.route("**/api/organization/donation-recognition**", async (route) => {
    if (route.request().method() !== "GET") {
      await route.fallback();
      return;
    }
    await fulfillJson(route, {
      awaitingCount: 0,
      currentPublication: null,
      includedCount: 0,
      inReviewCount: 0,
      listings: [],
      publications: [],
    });
  });
  await page.route("**/api/organization/checkout-reminder-settings", async (route) => {
    if (route.request().method() !== "GET") {
      await route.fallback();
      return;
    }
    await fulfillJson(route, {
      enabled: true,
      enabledSince: new Date().toISOString(),
      generation: 0,
      requestId,
    });
  });

  // Donations collection for finance specs, e.g. `api.donations.set([buildDonation({...})])`.
  await page.route("**/api/organization/donation-settings", async (route) => {
    await fulfillJson(route, {
      buttonText: "Give now",
      description: "Support our choir.",
      levels: [],
      requestId,
    });
  });
  await page.route("**/api/organization/payment-settings", async (route) => {
    await fulfillJson(route, {
      activations: { donations: true, dues: true, tickets: true },
      environment: "local",
      externalEffectsMode: "fake",
      globalPaymentsEnabled: true,
      organizationName: "Example Choir",
      readiness: {
        brevoConfigured: true,
        stripeAccountReady: true,
        stripeConfigured: true,
        webhookConfigured: true,
      },
      requestId,
      stripe: {
        accountId: "acct_mock123",
        chargesEnabled: true,
        detailsSubmitted: true,
        payoutsEnabled: true,
        requirementsDue: [],
        status: "ready",
      },
    });
  });
  await page.route("**/api/organization/patrons", async (route) => {
    await fulfillJson(route, { patrons: [], requestId });
  });
  await page.route("**/api/organization/donations", async (route) => {
    if (route.request().method() !== "GET") {
      await route.fallback();
      return;
    }
    await fulfillJson(route, { donations: donations.get(), requestId });
  });
  await page.route("**/api/organization/donations/manual", async (route) => {
    const parsed = manualDonationCreateRequestSchema.safeParse(route.request().postDataJSON());
    if (!parsed.success) {
      await fulfillJson(
        route,
        { code: "validation_failed", message: "Invalid manual donation payload.", requestId },
        400,
      );
      return;
    }
    const created = buildDonation({
      buyerEmail: parsed.data.buyerEmail,
      buyerName: parsed.data.buyerName,
      paymentMethod: parsed.data.paymentMethod,
      paymentReference: parsed.data.paymentReference,
      thankYouEmailStatus: parsed.data.sendThankYouEmail ? "queued" : null,
      thankYouMethod: parsed.data.sendThankYouEmail
        ? "email"
        : parsed.data.thankYouSent
          ? "manual"
          : null,
      thankYouSentAt:
        parsed.data.sendThankYouEmail || parsed.data.thankYouSent
          ? "2026-07-23T15:00:00.000Z"
          : null,
    });
    donations.set([created, ...donations.get()]);
    const response = donationResponseSchema.parse({ donation: created, requestId });
    await fulfillJson(route, response, 201);
  });
  await page.route("**/api/organization/donations/thank-you/preview", async (route) => {
    const parsed = donationThankYouPreviewRequestSchema.safeParse(route.request().postDataJSON());
    if (!parsed.success) {
      await fulfillJson(
        route,
        { code: "validation_failed", message: "Invalid thank-you preview request.", requestId },
        400,
      );
      return;
    }
    const target = donations.get().find((donation) => donation.id === parsed.data.donationId);
    if (!target) {
      await fulfillJson(
        route,
        { code: "donation_not_found", message: "Donation not found.", requestId },
        404,
      );
      return;
    }
    const response = donationThankYouPreviewResponseSchema.parse({
      contentMarkdown: `Hi ${target.buyerName},\n\nThank you for your generous gift.${parsed.data.personalNote ? `\n\n${parsed.data.personalNote}` : ""}`,
      recipientEmail: target.buyerEmail,
      recipientName: target.buyerName,
      requestId,
      subject: "Thank you for supporting Cascade Chorale",
      taxAcknowledgmentConfigured: false,
      templateId: "5f0ca4a5-7e4c-4e1a-9a1c-000000000021",
    });
    await fulfillJson(route, response);
  });
  await page.route("**/api/organization/donations/thank-you/email", async (route) => {
    const parsed = donationThankYouEmailSendRequestSchema.safeParse(route.request().postDataJSON());
    if (!parsed.success) {
      await fulfillJson(
        route,
        { code: "validation_failed", message: "Invalid thank-you email request.", requestId },
        400,
      );
      return;
    }
    const updated = donations.get().map((donation) =>
      donation.id === parsed.data.donationId
        ? buildDonation({
            ...donation,
            thankYouEmailStatus: "queued",
            thankYouMethod: "email",
            thankYouSentAt: "2026-07-23T15:00:00.000Z",
          })
        : donation,
    );
    donations.set(updated);
    const current = updated.find((donation) => donation.id === parsed.data.donationId);
    if (!current) {
      await fulfillJson(
        route,
        { code: "donation_not_found", message: "Donation not found.", requestId },
        404,
      );
      return;
    }
    const response = donationResponseSchema.parse({ donation: current, requestId });
    await fulfillJson(route, response);
  });
  await page.route("**/api/organization/donations/thank-you/bulk-email", async (route) => {
    const parsed = donationThankYouBulkSendRequestSchema.safeParse(route.request().postDataJSON());
    if (!parsed.success) {
      await fulfillJson(
        route,
        { code: "validation_failed", message: "Invalid bulk thank-you request.", requestId },
        400,
      );
      return;
    }
    const idSet = new Set(parsed.data.donationIds);
    const queued: DonationRecord[] = [];
    const updated = donations.get().map((donation) => {
      if (
        idSet.has(donation.id) &&
        donation.status === "paid" &&
        donation.buyerEmail &&
        !donation.thankYouSentAt
      ) {
        const next = buildDonation({
          ...donation,
          thankYouEmailStatus: "queued",
          thankYouMethod: "email",
          thankYouSentAt: "2026-07-23T15:00:00.000Z",
        });
        queued.push(next);
        return next;
      }
      return donation;
    });
    donations.set(updated);
    const response = donationThankYouBulkSendResponseSchema.parse({
      donations: queued,
      queuedCount: queued.length,
      requestId,
      skipped: [],
    });
    await fulfillJson(route, response);
  });
  await page.route("**/api/organization/donations/thank-you", async (route) => {
    const parsed = donationThankYouUpdateRequestSchema.safeParse(route.request().postDataJSON());
    if (!parsed.success) {
      await fulfillJson(
        route,
        { code: "validation_failed", message: "Invalid thank-you update payload.", requestId },
        400,
      );
      return;
    }
    const updated = donations.get().map((donation) =>
      donation.id === parsed.data.donationId
        ? buildDonation({
            ...donation,
            thankYouSentAt: parsed.data.thankYouSent ? "2026-07-23T15:00:00.000Z" : null,
          })
        : donation,
    );
    donations.set(updated);
    const current = updated.find((donation) => donation.id === parsed.data.donationId);
    if (!current) {
      await fulfillJson(
        route,
        { code: "not_found", message: "Donation not found.", requestId },
        404,
      );
      return;
    }
    const response = donationResponseSchema.parse({ donation: current, requestId });
    await fulfillJson(route, response);
  });

  await page.route("**/api/organization/website/documents", async (route) => {
    await fulfillJson(route, { documents: [], requestId });
  });

  await page.route("**/api/organization/website/performances", async (route) => {
    await fulfillJson(route, { performances: [], timezone: "America/New_York", requestId });
  });

  let notifications: OrganizationNotification[] = [];

  await page.route("**/api/notifications**", async (route) => {
    if (route.request().method() === "GET") {
      await fulfillJson(route, {
        hasMoreUnread: false,
        nextCursor: null,
        notifications,
        requestId,
        snapshotBoundary: new Date().toISOString(),
        unreadCount: notifications.filter((n) => !n.readAt).length,
      });
      return;
    }
    if (route.request().method() === "POST") {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith("/read-all")) {
        const count = notifications.filter((n) => !n.readAt).length;
        notifications = notifications.map((n) => ({
          ...n,
          readAt: n.readAt ?? new Date().toISOString(),
        }));
        await fulfillJson(route, {
          markedCount: count,
          requestId,
          success: true,
        });
        return;
      }
      const match = /\/api\/notifications\/([^/]+)\/read/.exec(url.pathname);
      const targetId = match?.[1];
      const target = notifications.find((n) => n.id === targetId);
      const updated: OrganizationNotification = target
        ? { ...target, readAt: new Date().toISOString() }
        : {
            body: "",
            createdAt: new Date().toISOString(),
            destinationPath: null,
            expiresAt: new Date(Date.now() + 90 * 86400 * 1000).toISOString(),
            id: targetId ?? "mock-notif",
            kind: "audition",
            readAt: new Date().toISOString(),
            title: "Notification",
          };
      await fulfillJson(route, {
        notification: updated,
        requestId,
        success: true,
      });
      return;
    }
    await fulfillJson(route, { requestId }, 404);
  });

  return {
    assertNoUnexpectedRequests: () => {
      guard?.assertNoUnexpectedRequests();
    },
    attendanceRows,
    donations,
    events,
    invitations,
    memberProfile,
    notifications,
    organization,
    profiles,
    seatingCharts,
    seatingConfiguration,
    session,
    setNotifications: (list: OrganizationNotification[]) => {
      notifications = list;
    },
    setSingerDashboard: (response: MemberDashboardResponse | null) => {
      singerDashboard = response;
    },
    singerEvents,
    learningTracks,
    unexpectedRequests: guard?.unexpectedRequests ?? [],
  };
}

export interface PlatformAdminMocksOptions {
  readonly userId: string;
  readonly contextScope?:
    { kind: "product_base" } | { kind: "organization"; organizationId: string } | undefined;
  readonly mfaStatus?: {
    activePlatformAdministrator?: boolean;
    enrollmentComplete?: boolean;
    hasPasskey?: boolean;
    twoFactorEnabled?: boolean;
  };
  /**
   * Whether /api/platform/context requires a fresh MFA verification first (default true,
   * the enrollment journey). The scoped edit-access journey serves an already-verified
   * session, so it passes false.
   */
  readonly gatePlatformContext?: boolean;
}

/**
 * Platform administration surface for /platform/* specs: MFA enrollment/verification gates,
 * read-only/edit elevations, provisioning, queue dead letters, email suppressions, and domain
 * management.
 */
export async function installPlatformAdminMocks(
  page: Page,
  options: PlatformAdminMocksOptions,
): Promise<void> {
  const requestId = "33333333-3333-4333-8333-333333333333";
  let assertionReady = false;
  let enrollmentComplete = false;
  let twoFactorEnabled = false;
  let canEdit = false;
  let schemaPreparationStarted = false;
  const elevationId = "88888888-8888-4888-8888-888888888888";
  const recoveryCodes = Array.from(
    { length: 10 },
    (_, index) => `recovery-${String(index + 1).padStart(2, "0")}`,
  );

  await page.route("**/api/platform/mfa/status", async (route) => {
    await fulfillJson(
      route,
      buildPlatformMfaStatusResponse({
        activePlatformAdministrator: options.mfaStatus?.activePlatformAdministrator ?? true,
        enrollmentComplete: enrollmentComplete || options.mfaStatus?.enrollmentComplete === true,
        hasPasskey: options.mfaStatus?.hasPasskey ?? false,
        twoFactorEnabled: twoFactorEnabled || options.mfaStatus?.twoFactorEnabled === true,
      }),
    );
  });
  await page.route("**/api/auth/two-factor/enable", async (route) => {
    await fulfillJson(route, buildPlatformMfaEnrollmentResponse(recoveryCodes));
  });
  await page.route("**/api/auth/two-factor/verify-totp", async (route) => {
    twoFactorEnabled = true;
    await fulfillJson(route, { status: true });
  });
  await page.route("**/api/platform/mfa/confirm-enrollment", async (route) => {
    enrollmentComplete = true;
    await fulfillJson(route, { status: "confirmed" });
  });
  await page.route("**/api/platform/mfa/verify", async (route) => {
    assertionReady = true;
    await fulfillJson(route, { expiresAt: "2026-07-20T20:15:00.000Z", status: "verified" });
  });
  await page.route("**/api/platform/context", async (route) => {
    if ((options.gatePlatformContext ?? true) && !assertionReady) {
      await fulfillJson(
        route,
        {
          code: "unauthorized",
          message: "A recent Platform Administrator MFA verification is required.",
          requestId,
        },
        401,
      );
      return;
    }
    await fulfillJson(
      route,
      buildPlatformContextResponse(
        options.contextScope ?? { kind: "product_base" },
        options.userId,
      ),
    );
  });
  await page.route("**/api/platform/organization-context", async (route) => {
    await fulfillJson(
      route,
      buildPlatformOrganizationContextResponse({
        canEdit,
        elevationExpiresAt: canEdit ? "2026-07-20T20:15:00.000Z" : null,
        elevationId: canEdit ? elevationId : null,
        userId: options.userId,
      }),
    );
  });
  await page.route("**/api/platform/elevations", async (route) => {
    if (route.request().method() !== "POST") {
      await fulfillJson(route, { requestId }, 404);
      return;
    }
    canEdit = true;
    await fulfillJson(
      route,
      {
        canEdit: true,
        elevationExpiresAt: "2026-07-20T20:15:00.000Z",
        elevationId,
        organizationId: organizationAlphaId,
        requestId,
        userId: options.userId,
      },
      201,
    );
  });
  await page.route("**/api/platform/elevations/*", async (route) => {
    canEdit = false;
    await fulfillJson(route, buildPlatformElevationRevocationResponse(elevationId));
  });
  await page.route("**/api/platform/organizations", async (route) => {
    if (route.request().method() === "POST") {
      await fulfillJson(route, buildOrganizationProvisionResponse(), 202);
      return;
    }
    await fulfillJson(route, buildPlatformOrganizationsResponse());
  });
  await page.route("**/api/platform/organizations/*/public-domains", async (route) => {
    await fulfillJson(route, buildPlatformOrganizationPublicDomainsResponse());
  });
  await page.route("**/api/platform/organizations/*/stripe-connect", async (route) => {
    const url = new URL(route.request().url());
    const segments = url.pathname.split("/");
    const orgIndex = segments.indexOf("organizations");
    const organizationId =
      orgIndex >= 0 && segments[orgIndex + 1] ? segments[orgIndex + 1] : organizationAlphaId;
    await fulfillJson(route, buildPlatformOrganizationStripeConnectResponse(organizationId));
  });
  await page.route("**/api/platform/job-dead-letters**", async (route) => {
    await fulfillJson(route, buildPlatformDeadLettersResponse());
  });
  await page.route("**/api/platform/fleet-schema-preparation", async (route) => {
    if (route.request().method() === "POST") {
      schemaPreparationStarted = true;
    }
    await fulfillJson(
      route,
      buildFleetSchemaStatusResponse(schemaPreparationStarted),
      route.request().method() === "POST" ? 202 : 200,
    );
  });
}

function isSeatMap(value: unknown): value is Record<string, string> {
  if (typeof value !== "object" || value === null) return false;
  return Object.values(value).every((entry): entry is string => typeof entry === "string");
}

function isRowCounts(value: unknown): value is number[] {
  return Array.isArray(value) && value.every((entry): entry is number => typeof entry === "number");
}

// Request-driven echo route helper (see builders.ts): the browser owns the posted shape. Known
// chart fields are narrowed out of the live body over validated builder defaults so the served
// bytes match the pre-extraction mock without type assertions.
function buildEchoedSeatingChart(body: unknown): OrganizationSeatingChart {
  const record: Record<string, unknown> = {};
  if (typeof body === "object" && body !== null) {
    for (const [key, value] of Object.entries(body)) {
      record[key] = value;
    }
  }
  const baseChart = buildSeatingChart({
    eventId: fixtureIds.concertEventId,
    id: fixtureIds.seatingChartId,
  });
  return {
    ...baseChart,
    ...(typeof record.name === "string" ? { name: record.name } : {}),
    ...(typeof record.formationId === "string" ? { formationId: record.formationId } : {}),
    ...(isSeatMap(record.assignments) ? { assignments: record.assignments } : {}),
    ...(isRowCounts(record.rowCounts) ? { rowCounts: record.rowCounts } : {}),
    ...(isSeatMap(record.sectionSuggestions)
      ? { sectionSuggestions: record.sectionSuggestions }
      : {}),
    ...(typeof record.sortOrder === "number" ? { sortOrder: record.sortOrder } : {}),
    ...(record.venueId === null || typeof record.venueId === "string"
      ? { venueId: record.venueId }
      : {}),
  };
}
