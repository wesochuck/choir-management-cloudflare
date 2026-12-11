import { expect, test, type Page, type Route } from "@playwright/test";
import { futureIsoDate } from "@choir/testkit";
import { buildRosterConfigurationResponse } from "./fixtures/builders";
import { setAppTheme } from "./fixtures/session";

// Responsive audit: renders key signed-in pages at the breakpoint ladder and
// asserts the document never overflows horizontally. API responses are mocked
// (matching the other e2e specs); the real app markup and CSS are exercised.

const requestId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const eventId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const musicId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const profileId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const seasonId = "12121212-1212-4121-8121-121212121212";
const pollId = "34343434-3434-4343-8434-343434343434";

const memberDashboardRehearsal = {
  attendanceWarning: null,
  callTime: "18:00",
  details: "Bring your music.",
  directRsvp: "Pending" as const,
  durationMinutes: 120,
  featuredAssignments: [],
  id: eventId,
  inheritedFromParent: false,
  location: "Choir Room",
  practice: { sourceEventId: null, status: "not_published" as const, trackCount: 0 },
  resolvedRsvp: "Pending" as const,
  rsvpDeadlineAt: null,
  rsvpDeadlineDate: null,
  rsvpDeadlinePassed: false,
  rsvpNote: "",
  rsvpSelfServiceOpen: true,
  seating: { status: "not_published" as const },
  setList: [],
  startsAt: "2026-08-21T23:00:00.000Z",
  title: "Weekly Rehearsal",
  type: "Rehearsal" as const,
  venueAddress: "",
  venueName: "",
};

const memberSchedulePerformance = {
  ...memberDashboardRehearsal,
  id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
  title: "Schedule Performance",
  type: "Performance" as const,
};

const memberScheduleRehearsal = {
  ...memberDashboardRehearsal,
  id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
  title: "Schedule Rehearsal",
};

const session = {
  session: {
    activeOrganizationId: null,
    createdAt: "2026-07-20T20:00:00.000Z",
    expiresAt: "2026-07-27T20:00:00.000Z",
    id: "session-responsive",
    ipAddress: "192.0.2.40",
    token: "responsive-token-not-displayed",
    updatedAt: "2026-07-20T20:00:00.000Z",
    userAgent: "Chromium browser",
    userId: "user-responsive-admin",
  },
  user: {
    createdAt: "2026-07-20T19:00:00.000Z",
    email: "responsive.admin@example.test",
    emailVerified: true,
    id: "user-responsive-admin",
    image: null,
    name: "Responsive Admin",
    twoFactorEnabled: false,
    updatedAt: "2026-07-20T19:00:00.000Z",
  },
};

const widths = [390, 640, 768, 834, 900, 1024, 1180, 1280];

async function fulfillJson(route: Route, body: unknown, status = 200): Promise<void> {
  await route.fulfill({ body: JSON.stringify(body), contentType: "application/json", status });
}

async function handleShellRoute(route: Route): Promise<boolean> {
  const pathname = new URL(route.request().url()).pathname;
  const responses: Record<string, unknown> = {
    "/api/account/organizations": {
      organizations: [
        {
          canonicalHostname: "setlist.example.test",
          canonicalStatus: "active",
          lifecycleState: "active",
          name: "Responsive Choir",
          organizationId: "org-responsive",
          profileId: null,
          role: "administrator",
          slug: "responsive",
        },
      ],
    },
    "/api/auth/get-session": session,
    "/api/account/sessions": [session.session],
    "/api/health": {
      baseHostname: "localhost",
      environment: "local",
      requestId,
      service: "choir-management-cloudflare",
      status: "ok",
      version: "browser-test",
    },
    "/api/organization/module-state": {
      modules: [
        { category: "people", enabled: true, id: "roster", label: "Roster & Members" },
        { category: "events", enabled: true, id: "events", label: "Events & Rehearsals" },
        { category: "content", enabled: true, id: "music_library", label: "Music Library" },
        { category: "finance", enabled: true, id: "communications", label: "Communications" },
        { category: "insights", enabled: true, id: "reports", label: "Reports & Analytics" },
      ],
    },
    "/api/organization/auth-status": {
      mfaRequired: false,
      mfaVerifiedUntil: null,
      organizationId: "org-responsive",
      requestId,
      role: "administrator",
      twoFactorEnabled: false,
      twoFactorVerified: false,
    },
    "/api/platform/mfa/status": {
      activePlatformAdministrator: false,
      enrollmentComplete: false,
      requestId,
      twoFactorEnabled: false,
    },
    "/api/setup/status": {
      allModulesConfigured: true,
      completedSteps: [],
      currentStep: null,
      launched: true,
      organizationId: "org-responsive",
      organizationName: "Responsive Choir",
    },
  };
  if (pathname === "/api/public/projection") {
    await route.fulfill({ status: 404 });
    return true;
  }
  const body = responses[pathname];
  if (body === undefined) return false;
  await fulfillJson(route, body);
  return true;
}

const events = [
  {
    advancePriceCents: 2500,
    callTime: "18:00",
    createdAt: "2026-07-20T20:00:00.000Z",
    dayOfPriceCents: 3000,
    details:
      "Long details text that should wrap gracefully on narrow screens without forcing the layout wider.",
    doorsOpenTime: "17:30",
    durationMinutes: 150,
    id: eventId,
    isTicketingEnabled: true,
    location: "Main Concert Hall, Downtown Performing Arts Center",
    parentPerformanceId: null,
    publicDetails: "",
    publicGraphicFileId: null,
    publishOnWebsite: false,
    setList: [
      {
        composer: "Composer A",
        id: "item-a",
        pieceId: musicId,
        title: "Opening Song",
        type: "song",
      },
      { composer: "Composer B", id: "item-b", pieceId: musicId, title: "Finale", type: "song" },
    ],
    setListApproved: true,
    startsAt: futureIsoDate({ days: 30 }),
    ticketCapacity: 500,
    title: "Summer Concert Series: An Evening of Choral Masterworks",
    type: "Performance" as const,
    venueId: null,
    updatedAt: "2026-07-20T20:00:00.000Z",
  },
  {
    advancePriceCents: 0,
    callTime: "19:00",
    createdAt: "2026-07-20T20:00:00.000Z",
    dayOfPriceCents: 0,
    details: "",
    doorsOpenTime: "",
    durationMinutes: 90,
    id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
    isTicketingEnabled: false,
    location: "Rehearsal Hall B",
    parentPerformanceId: null,
    publicDetails: "",
    publicGraphicFileId: null,
    publishOnWebsite: false,
    setList: [],
    setListApproved: false,
    startsAt: futureIsoDate({ days: 7 }),
    ticketCapacity: null,
    title: "Weekly Rehearsal",
    type: "Rehearsal" as const,
    venueId: null,
    updatedAt: "2026-07-20T20:00:00.000Z",
  },
];

const responsivePolls = [
  {
    archivedAt: "",
    createdAt: "2026-07-20T20:00:00.000Z",
    expiresAt: "2026-07-23T20:00:00.000Z",
    id: pollId,
    responseCount: 0,
    title: "Responsive poll",
  },
];

const responsiveManagerResponses: Record<string, unknown> = {
  "/api/organization/dues": { dues: [], requestId },
  "/api/singer/dues": {
    dues: [],
    requestId,
    seasons: [
      {
        createdAt: "2026-07-20T20:00:00.000Z",
        duesAmountCents: 100,
        endsAt: "2026-12-31T23:59:59.000Z",
        id: seasonId,
        isActive: true,
        name: "Responsive dues season",
        startsAt: "2026-08-01T00:00:00.000Z",
        updatedAt: "2026-07-20T20:00:00.000Z",
      },
    ],
    transactionFeeSettings: { fixedCents: 0, passFeeToDonor: true, percentage: 33 },
  },
  "/api/organization/donation-settings": {
    buttonText: "Give now",
    description: "Support our choir.",
    levels: [],
    requestId,
  },
  "/api/organization/donations": { donations: [], requestId },
  "/api/organization/contacts": {
    contacts: [
      {
        createdAt: "2026-08-01T00:00:00.000Z",
        displayName: "Dr. Alexander Montgomery-Wellington III",
        email: "alexander.montgomery-wellington.the.third@very-long-subdomain.choir-example.test",
        firstName: "Alexander",
        id: "11111111-1111-4111-8111-111111111111",
        lastName: "Montgomery-Wellington",
        normalizedEmail:
          "alexander.montgomery-wellington.the.third@very-long-subdomain.choir-example.test",
        phone: "+1 (555) 234-5678 ext. 9012",
        profileId: null,
        source: "Annual Gala Benefit Donor Card",
        updatedAt: "2026-08-02T00:00:00.000Z",
      },
    ],
    hasMore: false,
    memberships: [],
    nextCursor: null,
    preferences: [
      {
        channel: "email",
        contactId: "11111111-1111-4111-8111-111111111111",
        observedAt: "2026-08-01T00:00:00.000Z",
        source: null,
        status: "subscribed",
      },
    ],
    requestId,
    totalCount: 1,
  },
  "/api/organization/contact-lists": {
    lists: [
      {
        createdAt: "2026-08-01T00:00:00.000Z",
        description: "General Audience & Supporters",
        id: "22222222-2222-4222-8222-222222222222",
        name: "General Supporters",
        updatedAt: "2026-08-01T00:00:00.000Z",
      },
    ],
    requestId,
  },
  "/api/organization/profiles": {
    profiles: [],
    requestId,
  },
  "/api/organization/email-settings": {
    requestId,
    settings: {
      customDomain: null,
      customDomainStatus: "none",
      dnsRecords: [],
      fromName: null,
      lastCheckedAt: null,
      replyToEmail: null,
      verifiedAt: null,
    },
  },
  "/api/organization/patrons": { patrons: [], requestId },
  "/api/organization/polls": { polls: responsivePolls, requestId },
  "/api/organization/payment-settings": {
    activations: { donations: false, dues: false, tickets: false },
    environment: "local",
    externalEffectsMode: "fake",
    globalPaymentsEnabled: true,
    organizationName: "Responsive Choir",
    readiness: {
      brevoConfigured: true,
      stripeAccountReady: false,
      stripeConfigured: true,
      webhookConfigured: true,
    },
    requestId,
    stripe: {
      accountId: null,
      chargesEnabled: false,
      detailsSubmitted: false,
      payoutsEnabled: false,
      requirementsDue: [],
      status: "not_started",
    },
  },
  "/api/organization/roster-configuration": buildRosterConfigurationResponse(),
  "/api/organization/members": { memberships: [], truncated: false, requestId },
  "/api/organization/auditions": { auditions: [], requestId },
  "/api/organization/calendar-settings": { requestId, timezone: "America/New_York" },
  "/api/organization/transaction-fee-settings": {
    fixedCents: 30,
    passFeeToDonor: false,
    percentage: 2.9,
    requestId,
  },
  "/api/organization/website": {
    aboutUsText: "",
    bodyFont: "friendly-sans",
    contactEmail: "hello@responsive.example.test",
    enabledNavigation: [],
    headerFont: "modern-serif",
    heroFileId: null,
    heroHeadline: "Responsive Choir",
    heroSubtitle: "Voices together.",
    historyText: "",
    logoFileId: null,
    organizationName: "Responsive Choir",
    publicationVersion: 0,
    publishedAt: null,
    requestId,
    showBrandingHeaderFooter: false,
    updatedAt: "2026-07-20T20:00:00.000Z",
  },
  "/api/organization/seasons": {
    requestId,
    seasons: [
      {
        createdAt: "2026-07-20T20:00:00.000Z",
        duesAmountCents: 12000,
        endsAt: "2026-12-31T23:59:59.000Z",
        id: seasonId,
        isActive: true,
        name: "Fall season",
        startsAt: "2026-08-01T00:00:00.000Z",
        updatedAt: "2026-07-20T20:00:00.000Z",
      },
    ],
  },
  "/api/organization/ticket-confirmation-settings": {
    pendingMessage: "Your order is pending.",
    qrCodeInstructions: "Show this code at the door.",
    requestId,
    successMessage: "Your order is confirmed.",
    willCallInstructions: "Pick up tickets at will call.",
  },
  "/api/organization/tickets/bundles": { bundles: [], requestId },
  "/api/organization/tickets/orders": { orders: [], requestId },
};

async function handleDataRoute(route: Route): Promise<boolean> {
  const url = new URL(route.request().url());
  if (url.pathname === "/api/organization/events") {
    await fulfillJson(route, { events, requestId });
    return true;
  }
  if (url.pathname === `/api/organization/events/${eventId}`) {
    await fulfillJson(route, events[0]);
    return true;
  }
  if (url.pathname === "/api/organization/polls") {
    await fulfillJson(route, {
      polls:
        url.searchParams.get("archived") === "true"
          ? [
              {
                archivedAt: "2026-07-25T20:00:00.000Z",
                createdAt: "2026-07-20T20:00:00.000Z",
                expiresAt: "2026-07-23T20:00:00.000Z",
                id: "45454545-4545-4454-8454-454545454545",
                responseCount: 3,
                title: "Archived responsive poll",
              },
            ]
          : responsivePolls,
      requestId,
    });
    return true;
  }
  if (url.pathname === "/api/organization/music") {
    await fulfillJson(route, {
      pieces: [
        {
          arranger: "",
          catalogId: "",
          composer: "Composer A",
          copies: null,
          createdAt: "2026-07-20T20:00:00.000Z",
          durationSeconds: 180,
          genres: [],
          id: musicId,
          lastPerformedAt: null,
          notes: "",
          parentId: null,
          performanceCount: 1,
          purchaseDate: null,
          sectionBuckets: [],
          title: "Opening Song",
          trackFileIds: {},
          updatedAt: "2026-07-20T20:00:00.000Z",
        },
      ],
      requestId,
    });
    return true;
  }
  if (url.pathname === "/api/organization/profiles") {
    await fulfillJson(route, {
      profiles: [
        {
          createdAt: "2026-07-20T20:00:00.000Z",
          displayName: "Responsive Singer",
          doNotEmail: false,
          globalStatus: "Active",
          id: profileId,
          isSectionLeader: false,
          notes: "",
          phone: "",
          receiveAdminNotifications: true,
          receiveAttendanceReports: true,
          receiveFinancialAlerts: false,
          receiveRsvpDeclineNotices: false,
          showInDirectory: true,
          updatedAt: "2026-07-20T20:00:00.000Z",
          voicePart: "Soprano",
        },
      ],
      requestId,
    });
    return true;
  }
  const managerResponse = responsiveManagerResponses[url.pathname];
  if (managerResponse !== undefined) {
    await fulfillJson(route, managerResponse);
    return true;
  }
  if (url.pathname === "/api/organization/venues") {
    await fulfillJson(route, {
      requestId,
      venues: [
        {
          address: "1 Music Way",
          createdAt: "2026-07-20T20:00:00.000Z",
          id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
          name: "Main Concert Hall",
          updatedAt: "2026-07-20T20:00:00.000Z",
        },
      ],
    });
    return true;
  }
  if (url.pathname === "/api/organization/dashboard-summary") {
    await fulfillJson(route, {
      activeProfileCount: 42,
      nextEvents: events.slice(0, 2),
      requestId,
      upcomingEventCount: 6,
    });
    return true;
  }
  if (url.pathname === "/api/singer/dashboard") {
    await fulfillJson(route, {
      activeSeason: null,
      activeSeasonState: "disabled",
      bulletins: [],
      bulletinsState: "ready",
      events: [memberDashboardRehearsal],
      modules: [
        { enabled: true, id: "events" },
        { enabled: true, id: "people" },
        { enabled: true, id: "programs" },
      ],
      organizationName: "Responsive Choir",
      performerLabel: "Singer",
      polls: [],
      pollsState: "ready",
      profile: { displayName: "Responsive Singer", id: profileId, voicePart: "Soprano" },
      profileLinkRequired: false,
      requestId,
      resources: [],
      resourcesState: "ready",
      timezone: "America/New_York",
    });
    return true;
  }
  if (url.pathname === "/api/singer/events") {
    await fulfillJson(route, {
      events: [memberSchedulePerformance, memberScheduleRehearsal],
      profileId,
      requestId,
      timezone: "America/New_York",
    });
    return true;
  }
  return false;
}

async function assertStackedFields(
  page: Page,
  selector: string,
  expectedCount: number,
): Promise<void> {
  const fieldsLocator = page.locator(selector);
  await expect(fieldsLocator).toHaveCount(expectedCount);
  const filterFields = await fieldsLocator.evaluateAll((fields) =>
    fields.map((field) => {
      const rect = field.getBoundingClientRect();
      return { bottom: rect.bottom, top: rect.top };
    }),
  );
  expect(filterFields).toHaveLength(expectedCount);
  for (let index = 1; index < filterFields.length; index += 1) {
    expect(filterFields[index]?.top).toBeGreaterThanOrEqual(
      (filterFields[index - 1]?.bottom ?? 0) - 1,
    );
  }
}

async function assertSeasonsLayout(page: Page, width: number): Promise<void> {
  await expect(page.getByRole("tab", { name: "Seasons", exact: true })).toBeVisible();
  if (width <= 1024) {
    await assertStackedFields(page, "#dues-records-panel .dues-records-toolbar > .field", 2);
    return;
  }

  await page.getByRole("tab", { name: "Seasons", exact: true }).click();
  const addSeason = page.getByRole("button", { name: "Add season", exact: true });
  await expect(addSeason).toBeVisible();
  const [tabsBox, addSeasonBox] = await Promise.all([
    page.locator(".seasons-manager-tabs").boundingBox(),
    addSeason.boundingBox(),
  ]);
  expect(tabsBox).not.toBeNull();
  expect(addSeasonBox).not.toBeNull();
  if (tabsBox && addSeasonBox) {
    const tabsCenter = tabsBox.y + tabsBox.height / 2;
    const addSeasonCenter = addSeasonBox.y + addSeasonBox.height / 2;
    expect(Math.abs(tabsCenter - addSeasonCenter)).toBeLessThanOrEqual(2);
  }
  await page.getByRole("tab", { name: "Dues records", exact: true }).click();
}

async function assertOrganizationSettingsLayout(
  page: Page,
  path: string,
  width: number,
): Promise<void> {
  if (path !== "/admin/settings" || width !== widths[0]) return;
  const organizationSettings = [
    ["Payments", "Online payment settings"],
    ["Payments", "Transaction processing fees"],
    ["General", "Calendar settings"],
    ["Email", "Email & Sender Settings"],
    ["Data export", "Export Organization data"],
  ] as const;
  for (const [tab, name] of organizationSettings) {
    await page.getByRole("tab", { name: tab, exact: true }).click();
    const group = page.getByRole("group", { name });
    await expect(group).toBeVisible();
    await expect(group.locator("legend")).toHaveText(name);
    await expect(group.locator("h2")).toHaveCount(0);
  }
  await expect(page.locator(".eyebrow")).toHaveCount(0);
}

async function assertModuleSettingsLayout(page: Page, path: string, width: number): Promise<void> {
  if (path !== "/admin/settings/modules" || width !== widths[0]) return;
  for (const name of [
    "People",
    "Events",
    "Music & Content",
    "Communications & Finance",
    "Insights & Reports",
  ]) {
    const group = page.getByRole("group", { name });
    await expect(group).toBeVisible();
    await expect(group.locator("legend")).toHaveText(name);
  }
}

async function assertEventsLayout(page: Page, width: number): Promise<void> {
  if (width > 640) {
    const actionRows = await page
      .locator(".data-table td.data-table__cell--actions > .table-actions")
      .evaluateAll((containers) =>
        containers.map((container) => {
          const tops = [...container.querySelectorAll("a, button")].map((control) =>
            Math.round(control.getBoundingClientRect().top),
          );
          const minTop = Math.min(...tops);
          const maxTop = Math.max(...tops);
          return { count: tops.length, spread: maxTop - minTop };
        }),
      );
    expect(actionRows.length).toBeGreaterThan(0);
    for (const row of actionRows) {
      expect(row.count).toBeGreaterThan(0);
      expect(row.spread, `Events table actions wrapped at ${String(width)}px`).toBeLessThanOrEqual(
        2,
      );
    }
  }
  if (width <= 768) {
    const searchFieldSize = await page
      .locator(".event-manager-search .search-field")
      .evaluate((label) => ({
        inputHeight: label.querySelector("input")?.getBoundingClientRect().height ?? 0,
        labelHeight: label.getBoundingClientRect().height,
      }));
    expect(searchFieldSize.labelHeight).toBeLessThanOrEqual(searchFieldSize.inputHeight + 1);
  }
}

async function assertBreakpointSpecificLayout(
  page: Page,
  path: string,
  width: number,
): Promise<void> {
  await assertOrganizationSettingsLayout(page, path, width);
  await assertModuleSettingsLayout(page, path, width);
  if (path === "/admin/events") {
    await assertEventsLayout(page, width);
  }
  if (path === "/admin/seasons") {
    await assertSeasonsLayout(page, width);
  }
  if (path === "/admin/donations" && width <= 1024) {
    await assertStackedFields(page, ".donation-dashboard__filters > .field", 6);
  }
  if (path === "/admin/donations" && width === widths[0]) {
    const donationSummary = page.getByRole("group", { name: "Donation summary" });
    await expect(donationSummary).toBeVisible();
    await expect(donationSummary.locator("legend")).toHaveText("Donation summary");
    await expect(donationSummary.locator("h3")).toHaveCount(0);
    const donationRegister = page.getByRole("group", { name: "Donations register" });
    await expect(donationRegister).toBeVisible();
    await expect(donationRegister.locator("legend")).toHaveText("Donations register");
    await expect(donationRegister.locator("h3")).toHaveCount(0);
    await page.getByRole("tab", { name: "Donor levels", exact: true }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Donor levels" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 3, name: "Program ad levels" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 3, name: "Year-round giving" })).toBeVisible();
    await page.getByRole("tab", { name: "Donation History", exact: true }).click();
    await page.getByRole("tab", { name: "Public portal", exact: true }).click();
    const publicDonationPage = page.getByRole("group", { name: "Public donation page" });
    await expect(publicDonationPage).toBeVisible();
    await expect(publicDonationPage.locator("legend")).toHaveText("Public donation page");
    await expect(publicDonationPage.locator("h3")).toHaveCount(0);
    await page.getByRole("tab", { name: "Page settings", exact: true }).click();
    const donationPageSettings = page.getByRole("group", { name: "Donation page settings" });
    await expect(donationPageSettings).toBeVisible();
    await expect(donationPageSettings.locator("legend")).toHaveText("Donation page settings");
    await expect(donationPageSettings.locator("h3")).toHaveCount(0);
    await page.getByRole("tab", { name: "Donation History", exact: true }).click();
  }
  if (path === "/admin/tickets" && width <= 1024) {
    const metricsLocator = page.locator(
      ".ticket-dashboard:not(.donation-dashboard) .ticket-dashboard__metric",
    );
    await expect(metricsLocator).toHaveCount(6);
    const metrics = await metricsLocator.evaluateAll((cards) =>
      cards.map((card) => {
        const cardRight = card.getBoundingClientRect().right;
        const overflowingDescendant = [...card.querySelectorAll("*")].some(
          (descendant) => descendant.getBoundingClientRect().right > cardRight + 1,
        );
        return { overflowingDescendant };
      }),
    );
    expect(metrics.map(({ overflowingDescendant }) => overflowingDescendant)).not.toContain(true);
  }
  if (path === "/admin/polls" && width > 640) {
    await expect(page.getByRole("columnheader", { name: "Sharing" })).toHaveCount(0);
    await expect(page.getByRole("columnheader", { name: "Actions" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Share with members" })).toBeVisible();
  }
  if (path === "/admin/website" && width <= 1024) {
    await page.getByRole("tab", { name: "Appearance", exact: true }).click();
    await expect(page.locator(".website-font-preview")).toHaveCount(2);
  }
}

async function assertInlineControlRowAlignment(
  page: Page,
  label: string,
  width: number,
): Promise<void> {
  const misalignments = await page.evaluate(() => {
    interface ControlEntry {
      desc: string;
      mid: number;
      rect: DOMRect;
    }

    function resolveCheckboxControl(
      selector: string,
      child: HTMLElement,
      childRect: DOMRect,
      issues: string[],
    ): ControlEntry | null {
      if (child.querySelector(".choice-field__content, .field-help, small") !== null) {
        return null;
      }
      const checkboxInput = child.querySelector<HTMLElement>('input[type="checkbox"]');
      if (checkboxInput) {
        const boxRect = checkboxInput.getBoundingClientRect();
        const labelMid = childRect.top + childRect.height / 2;
        const boxMid = boxRect.top + boxRect.height / 2;
        if (childRect.height <= 44 && Math.abs(labelMid - boxMid) > 2) {
          issues.push(
            `${selector}: checkbox input midline (${boxMid.toFixed(1)}) misaligned with its label midline (${labelMid.toFixed(1)})`,
          );
        }
      }
      const firstClass = child.className.split(" ")[0] ?? "";
      return {
        desc: `checkbox-label.${firstClass.length > 0 ? firstClass : "label"}`,
        mid: childRect.top + childRect.height / 2,
        rect: childRect,
      };
    }

    function resolveChildControl(
      selector: string,
      child: HTMLElement,
      issues: string[],
    ): ControlEntry | null {
      const childRect = child.getBoundingClientRect();
      if (childRect.width === 0 || childRect.height === 0) return null;

      const isCheckboxLabel =
        child.matches(".checkbox-row, .checkbox-field, .checkbox-label, .field-checkbox") ||
        (child.tagName === "LABEL" &&
          child.querySelector(':scope > input[type="checkbox"]') !== null);
      if (isCheckboxLabel) {
        return resolveCheckboxControl(selector, child, childRect, issues);
      }

      if (child.matches("button.button, a.button")) {
        return {
          desc: `button(${child.textContent.trim().slice(0, 20)})`,
          mid: childRect.top + childRect.height / 2,
          rect: childRect,
        };
      }

      const target =
        child.tagName === "DETAILS"
          ? child.querySelector<HTMLElement>(":scope > summary")
          : child.querySelector<HTMLElement>(
              'select, details > summary, input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"])',
            );
      if (!target) return null;
      const r = target.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return null;
      return {
        desc: target.tagName.toLowerCase(),
        mid: r.top + r.height / 2,
        rect: r,
      };
    }

    function compareRowControls(selector: string, controls: ControlEntry[], issues: string[]) {
      for (let i = 0; i < controls.length; i += 1) {
        for (let j = i + 1; j < controls.length; j += 1) {
          const a = controls[i];
          const b = controls[j];
          if (!a || !b) continue;
          const horizontallySeparated =
            a.rect.right <= b.rect.left + 2 || b.rect.right <= a.rect.left + 2;
          const verticallyOverlapping =
            a.rect.bottom > b.rect.top + 4 && b.rect.bottom > a.rect.top + 4;
          if (horizontallySeparated && verticallyOverlapping && Math.abs(a.mid - b.mid) > 2) {
            issues.push(
              `${selector}: ${a.desc} midline (${a.mid.toFixed(1)}) != ${b.desc} midline (${b.mid.toFixed(1)})`,
            );
          }
        }
      }
    }

    const rowSelectors = [
      ".roster-filter-row",
      ".roster-configuration-row",
      ".music-catalog-toolbar",
      ".reports-toolbar",
      ".practice-player__filters-row",
      ".set-list-save-row",
      ".set-list-copy-row",
      ".profile-folder-row",
    ];
    const issues: string[] = [];

    for (const selector of rowSelectors) {
      for (const row of document.querySelectorAll<HTMLElement>(selector)) {
        const rowRect = row.getBoundingClientRect();
        if (rowRect.width === 0 || rowRect.height === 0) continue;
        const controls: ControlEntry[] = [];
        for (const child of row.children) {
          if (!(child instanceof HTMLElement)) continue;
          const entry = resolveChildControl(selector, child, issues);
          if (entry) controls.push(entry);
        }
        compareRowControls(selector, controls, issues);
      }
    }
    return issues;
  });

  expect(
    misalignments,
    `${label} @ ${String(width)}px has misaligned inline controls: ${misalignments.join("; ")}`,
  ).toEqual([]);
}

test("signed-in pages never overflow horizontally at any breakpoint", async ({
  page,
}, testInfo) => {
  testInfo.setTimeout(60_000);
  await page.route("**/api/**", async (route) => {
    if (await handleShellRoute(route)) return;
    if (await handleDataRoute(route)) return;
    await fulfillJson(route, { requestId });
  });

  const pages = [
    { path: "/dashboard", label: "member dashboard" },
    { path: "/admin", label: "admin overview" },
    { path: "/admin/roster", label: "roster" },
    { path: "/admin/donations", label: "donations" },
    { path: "/admin/events", label: "events" },
    { path: "/admin/polls", label: "polls" },
    { path: "/admin/tickets", label: "ticketing" },
    { path: "/admin/seasons", label: "seasons and dues" },
    { path: "/admin/setlists", label: "set lists" },
    { path: "/admin/settings", label: "organization settings" },
    { path: "/admin/settings/modules", label: "module settings" },
    { path: "/admin/website", label: "public website" },
    { path: "/admin/contacts", label: "contacts" },
  ];

  for (const { path, label } of pages) {
    await page.goto(path);
    // The signed-in shell must render. The header stays visible at every
    // breakpoint (the sidebar nav collapses to a hamburger below 48rem).
    await expect(
      page.locator(".signed-in-header"),
      `${label}: signed-in shell did not render`,
    ).toBeVisible();
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(120);
      await assertBreakpointSpecificLayout(page, path, width);
      await assertInlineControlRowAlignment(page, label, width);
      if (["roster", "events", "contacts"].includes(label)) {
        await expect(page.getByText(/could not be loaded/)).toHaveCount(0);
      }
      if (
        width === 834 &&
        ["roster", "contacts", "events", "ticketing", "donations"].includes(label)
      ) {
        await page.screenshot({ path: testInfo.outputPath(`tablet-${label}.png`), fullPage: true });
      }
      const audit = await page.evaluate(() => {
        const viewport = window.innerWidth;
        const scrollWidth = document.documentElement.scrollWidth;
        const offenders = [...document.querySelectorAll("body *")]
          .filter((element) => {
            const rect = element.getBoundingClientRect();
            return rect.right > viewport + 1 && getComputedStyle(element).position !== "fixed";
          })
          .slice(0, 8)
          .map((element) => {
            const rect = element.getBoundingClientRect();
            const style = getComputedStyle(element);
            const chain = [];
            let parent = element.parentElement;
            for (let i = 0; i < 3 && parent; i += 1) {
              const pr = parent.getBoundingClientRect();
              const parentClass = typeof parent.className === "string" ? parent.className : "";
              chain.push(
                `${parent.tagName.toLowerCase()}.${parentClass.split(" ").slice(0, 2).join(".")}[${String(Math.round(pr.left))}-${String(Math.round(pr.right))}]`,
              );
              parent = parent.parentElement;
            }
            const elementClass = typeof element.className === "string" ? element.className : "";
            const left = String(Math.round(rect.left));
            const right = String(Math.round(rect.right));
            return `${element.tagName.toLowerCase()}.${elementClass.split(" ").slice(0, 2).join(".")}[${left}-${right}] margin:${style.marginLeft}/${style.marginRight} chain:${chain.join(" > ")}`;
          });
        return { overflow: scrollWidth > viewport, offenders };
      });
      expect(
        audit.overflow,
        `${label} @ ${String(width)}px overflows horizontally: ${audit.offenders.join(", ")}`,
      ).toBe(false);
    }
  }
});

test("underlined tabs use the Roster gap in both themes", async ({ page }) => {
  await page.route("**/api/**", async (route) => {
    if (await handleShellRoute(route)) return;
    if (await handleDataRoute(route)) return;
    await fulfillJson(route, { requestId });
  });

  for (const [path, label] of [
    ["/admin/roster", "Roster sections"],
    ["/admin/seasons", "Seasons and dues views"],
    ["/admin/auditions", "Audition sections"],
  ] as const) {
    await page.goto(path);
    const tabList = page.getByRole("tablist", { name: label });
    const tabs = tabList.getByRole("tab");
    for (const theme of ["light", "dark"] as const) {
      await setAppTheme(page, theme);
      await expect(tabList).toHaveCSS("column-gap", "6px");
      const firstTab = await tabs.nth(0).boundingBox();
      const secondTab = await tabs.nth(1).boundingBox();
      if (!firstTab || !secondTab) throw new Error(`${label}: expected adjacent visible tabs`);
      expect(secondTab.x - (firstTab.x + firstTab.width)).toBeCloseTo(6, 1);
    }
    if (path === "/admin/seasons") {
      await tabs.nth(0).focus();
      await tabs.nth(0).press("ArrowRight");
      await expect(tabs.nth(1)).toBeFocused();
      await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
      await expect(tabs.nth(1)).toHaveCSS("outline-style", "solid");
    }
  }
});

test("public website font selectors show live samples", async ({ page }) => {
  await page.route("**/api/**", async (route) => {
    if (await handleShellRoute(route)) return;
    if (await handleDataRoute(route)) return;
    await fulfillJson(route, { requestId });
  });

  await page.goto("/admin/website");
  await page.getByRole("tab", { name: "Appearance", exact: true }).click();
  await expect(page.locator(".website-font-preview")).toHaveCount(2);

  const headingSample = page.locator(
    "#website-header-font + .website-font-preview .website-font-preview__sample",
  );
  const bodySample = page.locator(
    "#website-body-font + .website-font-preview .website-font-preview__sample",
  );
  await expect(headingSample).toContainText("The quick brown fox jumps over the lazy dog.");
  await expect(bodySample).toContainText("The quick brown fox jumps over the lazy dog.");
  await expect(headingSample).toHaveCSS("font-family", /Iowan Old Style/);
  await expect(bodySample).toHaveCSS("font-family", /Trebuchet MS/);

  await page.locator("#website-header-font").selectOption("formal-script");
  await page.locator("#website-body-font").selectOption("formal-sans");
  await expect(headingSample).toHaveCSS("font-family", /Brush Script MT/);
  await expect(bodySample).toHaveCSS("font-family", /Arial/);
});

test("first-run setup remains usable and resumable on a narrow viewport", async ({ page }) => {
  await page.route("**/api/**", async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname === "/api/setup/status" && new URL(page.url()).pathname === "/setup") {
      await fulfillJson(route, {
        allModulesConfigured: false,
        completedSteps: [],
        currentStep: "organization_info",
        launched: false,
        organizationId: "org-responsive",
        organizationName: "Responsive Choir",
        requestId,
      });
      return;
    }
    if (pathname === "/api/setup/progress" && route.request().method() === "POST") {
      await fulfillJson(route, { requestId, saved: true });
      return;
    }
    if (await handleShellRoute(route)) return;
    await fulfillJson(route, { requestId });
  });

  await page.setViewportSize({ height: 844, width: 390 });
  await page.goto("/setup");
  await expect(page.getByRole("heading", { name: "Welcome to your Organization" })).toBeVisible();
  await page.getByLabel("Organization name").fill("Responsive Choir");
  await page.getByLabel("Slug").fill("responsive");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Modules" })).toBeVisible();

  const layout = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
  }));
  expect(layout.scrollWidth).toBeLessThanOrEqual(layout.viewportWidth);
});

test("poll creation requires and defaults an expiration date", async ({ page }) => {
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (await handleShellRoute(route)) return;
    if (url.pathname === "/api/organization/polls" && route.request().method() === "POST") {
      await fulfillJson(route, {
        archivedAt: "",
        createdAt: "2026-08-08T12:34:56.000Z",
        createdBy: "user-responsive-admin",
        description: "",
        expiresAt: "2026-08-11T12:34:56.000Z",
        id: pollId,
        multipleChoice: false,
        options: [
          { id: "a0000000-0000-4000-8000-000000000001", label: "Yes", sortOrder: 0 },
          { id: "a0000000-0000-4000-8000-000000000002", label: "No", sortOrder: 1 },
        ],
        title: "New poll",
        updatedAt: "2026-08-08T12:34:56.000Z",
      });
      return;
    }
    if (await handleDataRoute(route)) return;
    await fulfillJson(route, { requestId });
  });

  await page.setViewportSize({ height: 480, width: 900 });
  await page.goto("/admin/polls");
  await page.getByRole("button", { name: "Create poll", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Create poll" });
  const expiration = dialog.locator('input[type="datetime-local"]');
  await expect(expiration).toHaveAttribute("required", "");
  const value = await expiration.inputValue();
  const expirationTime = await page.evaluate(
    (dateTimeLocal) => new Date(dateTimeLocal).getTime(),
    value,
  );
  // datetime-local values truncate seconds/milliseconds (up to 59,999 ms rounding floor).
  // Allow up to 120_000 ms (2 minutes) to prevent flaking when the dialog opens near minute boundaries.
  expect(Math.abs(expirationTime - Date.now() - 3 * 24 * 60 * 60 * 1_000)).toBeLessThan(120_000);

  // Verify sticky modal action bar spans full width flush to the bottom of .dialog__body with zero peek gap
  const footerGeometry = await dialog.evaluate((dialogEl) => {
    const body = dialogEl.querySelector<HTMLElement>(".dialog__body");
    const actions = dialogEl.querySelector<HTMLElement>(".dialog__actions");
    if (!body || !actions) return null;
    body.scrollTop = Math.min(24, Math.max(0, body.scrollHeight - body.clientHeight));
    const bodyRect = body.getBoundingClientRect();
    const actionsRect = actions.getBoundingClientRect();
    return {
      bottomGap: Math.abs(bodyRect.bottom - actionsRect.bottom),
      leftGap: Math.abs(actionsRect.left - bodyRect.left),
      rightGap: Math.abs(bodyRect.right - actionsRect.right),
    };
  });
  expect(footerGeometry).not.toBeNull();
  expect(footerGeometry?.bottomGap).toBeLessThanOrEqual(1.5);
  expect(footerGeometry?.leftGap).toBeLessThanOrEqual(1.5);
  expect(footerGeometry?.rightGap).toBeLessThanOrEqual(1.5);
});

test("poll archive filter loads archived polls", async ({ page }) => {
  await page.route("**/api/**", async (route) => {
    if (await handleShellRoute(route)) return;
    if (await handleDataRoute(route)) return;
    await fulfillJson(route, { requestId });
  });

  await page.goto("/admin/polls");
  const archivedToggle = page.getByRole("checkbox", { name: "Show archived polls" });
  await expect(archivedToggle).not.toBeChecked();
  await archivedToggle.check();
  await expect(archivedToggle).toBeChecked();
  await expect(page.locator("body")).toContainText("Archived responsive poll");
  await expect(page.locator("body")).not.toContainText("Responsive poll");
});

test("member dues keeps payment controls beside amounts at compact widths", async ({ page }) => {
  await page.route("**/api/**", async (route) => {
    if (await handleShellRoute(route)) return;
    if (await handleDataRoute(route)) return;
    await fulfillJson(route, { requestId });
  });

  await page.goto("/dues");
  await expect(page.locator(".signed-in-header")).toBeVisible();
  const duesRow = page.locator(".member-dues-row");
  await expect(duesRow).toBeVisible();

  for (const width of [768, 900, 1024]) {
    await page.setViewportSize({ height: 900, width });
    const layout = await duesRow.evaluate((row) => {
      const amounts = row.querySelector<HTMLElement>(".member-dues-row__amounts");
      const action = row.querySelector<HTMLElement>(".member-dues-row__action");
      if (!amounts || !action) return null;
      const amountsRect = amounts.getBoundingClientRect();
      const actionRect = action.getBoundingClientRect();
      return {
        actionBottom: actionRect.bottom,
        actionTop: actionRect.top,
        amountsBottom: amountsRect.bottom,
        amountsTop: amountsRect.top,
      };
    });
    expect(layout).not.toBeNull();
    expect(layout?.actionTop).toBeLessThan(layout?.amountsBottom ?? 0);
    expect(layout?.actionBottom).toBeGreaterThan(layout?.amountsTop ?? Number.POSITIVE_INFINITY);
  }
});

test("member RSVP actions show feedback and use a decline modal", async ({ page }) => {
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (await handleShellRoute(route)) return;
    if (url.pathname === `/api/singer/events/${eventId}/rsvp`) {
      const body: unknown = route.request().postDataJSON();
      const rsvp =
        typeof body === "object" &&
        body !== null &&
        "rsvp" in body &&
        (body.rsvp === "No" || body.rsvp === "Yes")
          ? body.rsvp
          : "Pending";
      const rsvpNote =
        typeof body === "object" &&
        body !== null &&
        "rsvpNote" in body &&
        typeof body.rsvpNote === "string"
          ? body.rsvpNote
          : "";
      await fulfillJson(route, {
        eventId,
        profileId,
        requestId,
        rsvp,
        rsvpNote,
        updatedAt: "2026-07-20T20:10:00.000Z",
      });
      return;
    }
    if (await handleDataRoute(route)) return;
    await fulfillJson(route, { requestId });
  });

  await page.goto("/dashboard");
  const eventCard = page.locator(".member-event-card").filter({ hasText: "Weekly Rehearsal" });
  await expect(eventCard).toBeVisible();
  await eventCard.getByRole("button", { name: "Attend", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Your RSVP was updated.");

  await eventCard.getByRole("button", { name: "Decline", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Decline rehearsal" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Decline rehearsal" })).toBeDisabled();
  await dialog.getByLabel("Note").fill("Travel conflict");
  await dialog.getByRole("button", { name: "Decline rehearsal" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("status")).toContainText("Your RSVP was updated.");
});

test("member schedule uses Yes and No buttons for RSVP choices", async ({ page }) => {
  let scheduleRsvp: "No" | "Pending" | "Yes" = "Pending";
  let scheduleRsvpNote = "";
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (await handleShellRoute(route)) return;
    if (url.pathname === "/api/singer/events") {
      await fulfillJson(route, {
        events: [
          memberSchedulePerformance,
          {
            ...memberScheduleRehearsal,
            directRsvp: scheduleRsvp,
            inheritedFromParent: scheduleRsvp === "Pending",
            resolvedRsvp: scheduleRsvp,
            rsvpNote: scheduleRsvp === "No" ? scheduleRsvpNote : "",
          },
        ],
        profileId,
        requestId,
        timezone: "America/New_York",
      });
      return;
    }
    if (url.pathname.endsWith("/rsvp")) {
      const body: unknown = route.request().postDataJSON();
      const rsvp =
        typeof body === "object" &&
        body !== null &&
        "rsvp" in body &&
        (body.rsvp === "No" || body.rsvp === "Yes")
          ? body.rsvp
          : "Pending";
      scheduleRsvp = rsvp;
      scheduleRsvpNote =
        typeof body === "object" &&
        body !== null &&
        "rsvpNote" in body &&
        typeof body.rsvpNote === "string"
          ? body.rsvpNote
          : "";
      await fulfillJson(route, {
        eventId: memberScheduleRehearsal.id,
        profileId,
        requestId,
        rsvp,
        rsvpNote: scheduleRsvpNote,
        updatedAt: "2026-07-20T20:10:00.000Z",
      });
      return;
    }
    if (await handleDataRoute(route)) return;
    await fulfillJson(route, { requestId });
  });

  await page.goto("/schedule");
  const scheduleRehearsal = page
    .locator(".schedule-list > li")
    .filter({ hasText: "Schedule Rehearsal" });
  await expect(scheduleRehearsal).toBeVisible();
  await expect(page.locator(".schedule-rsvp select")).toHaveCount(0);
  await expect(scheduleRehearsal.getByRole("button", { name: "Yes", exact: true })).toBeVisible();
  await expect(scheduleRehearsal.getByRole("button", { name: "No", exact: true })).toBeVisible();

  await scheduleRehearsal.getByRole("button", { name: "No", exact: true }).click();
  const declineDialog = page.getByRole("dialog", { name: "Decline rehearsal" });
  await expect(declineDialog).toBeVisible();
  const declineNote = declineDialog.getByLabel("Note", { exact: true });
  await expect(declineNote).toBeVisible();
  await expect(declineDialog.getByRole("button", { name: "Decline rehearsal" })).toBeDisabled();
  await declineNote.fill("Travel conflict");
  await declineDialog.getByRole("button", { name: "Decline rehearsal" }).click();
  await expect(page.getByRole("status")).toContainText("Your RSVP was updated.");
  await expect(scheduleRehearsal.locator(".schedule-rsvp .schedule-card__badge")).toContainText(
    "Declined",
  );
  await expect(scheduleRehearsal.locator(".schedule-rsvp__note")).toContainText("Travel conflict");
});

test("layout wrapping audit: catches text overflow, wrapped controls, and artificial description constraints", async ({
  page,
}) => {
  await page.route("**/api/**", async (route) => {
    if (await handleShellRoute(route)) return;
    if (await handleDataRoute(route)) return;
    await fulfillJson(route, { requestId });
  });

  const auditWidths = [1440, 1024, 768, 390];

  for (const width of auditWidths) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/admin/contacts");
    await expect(page.locator(".signed-in-header")).toBeVisible();

    // 1. Page description must not have an artificial 48rem restriction
    const description = page.locator(".page-heading__description");
    await expect(description).toBeVisible();
    const descInfo = await description.evaluate((el) => {
      const computed = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      const parentRect = el.parentElement?.getBoundingClientRect();
      return {
        maxWidth: computed.maxWidth,
        parentWidth: parentRect?.width ?? 0,
        width: rect.width,
      };
    });
    expect(descInfo.maxWidth).toBe("none");
    if (width >= 1024) {
      // At desktop viewports, description spans the full available heading container width
      expect(descInfo.width).toBeGreaterThanOrEqual(descInfo.parentWidth - 2);
    }

    // 2. Short controls (buttons, tabs, badges) must preserve text on a single line
    const controls = await page.evaluate(() => {
      const buttons = [...document.querySelectorAll(".button, .text-button")];
      const tabs = [...document.querySelectorAll('[role="tab"], .ticketing-tabs button')];
      const badges = [...document.querySelectorAll(".badge, .status-pill")];
      const visible = [...buttons, ...tabs, ...badges].filter((el) => {
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      });
      return visible.map((el) => {
        const style = getComputedStyle(el);
        return {
          className: el.className,
          tag: el.tagName.toLowerCase(),
          text: el.textContent.trim(),
          whiteSpace: style.whiteSpace,
        };
      });
    });
    for (const ctrl of controls) {
      expect(
        ctrl.whiteSpace,
        `Control <${ctrl.tag} class="${ctrl.className}"> "${ctrl.text}" should have white-space: nowrap`,
      ).toBe("nowrap");
    }

    // 3. User data in cards or tables must not overflow its container or the viewport
    const containerOverflow = await page.evaluate(() => {
      const viewport = window.innerWidth;
      const elements = [
        ...document.querySelectorAll(".data-table-card, .data-table, .page-heading"),
      ];
      return elements.map((container) => {
        const containerRect = container.getBoundingClientRect();
        const overflowChild = [...container.querySelectorAll("*")].find((child) => {
          const r = child.getBoundingClientRect();
          return r.right > Math.min(containerRect.right, viewport) + 1.5;
        });
        return {
          hasOverflow: Boolean(overflowChild),
          overflowChild: overflowChild
            ? `${overflowChild.tagName.toLowerCase()}.${overflowChild.className}`
            : null,
          tag: container.tagName.toLowerCase(),
        };
      });
    });
    for (const item of containerOverflow) {
      expect(
        item.hasOverflow,
        `Container <${item.tag}> has overflowing child: ${item.overflowChild ?? "none"}`,
      ).toBe(false);
    }
  }
});
