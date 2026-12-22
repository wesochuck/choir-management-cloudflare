import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

const requestId = "99999999-9999-4999-8999-999999999999";
const profileId = "11111111-1111-4111-8111-111111111111";
const firstEventId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const secondEventId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const donationId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const ticketOrderId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const ticketBundleId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const selectedEventIds = [firstEventId, secondEventId];

const currentSession = {
  activeOrganizationId: "organization-alpha",
  createdAt: "2026-07-20T20:00:00.000Z",
  expiresAt: "2026-07-27T20:00:00.000Z",
  id: "session-current",
  ipAddress: "192.0.2.10",
  token: "browser-session-token-not-displayed",
  updatedAt: "2026-07-20T20:00:00.000Z",
  userAgent: "Chromium browser",
  userId: "user-browser-admin",
} as const;

const currentUser = {
  createdAt: "2026-07-20T19:00:00.000Z",
  email: "browser.admin@example.test",
  emailVerified: true,
  id: "user-browser-admin",
  image: null,
  name: "Browser Administrator",
  twoFactorEnabled: false,
  updatedAt: "2026-07-20T19:00:00.000Z",
} as const;

const profile = {
  createdAt: "2026-07-20T20:00:00.000Z",
  displayName: "Ada Adams",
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
  statusIsManual: false,
  updatedAt: "2026-07-20T20:00:00.000Z",
  voicePart: "S1",
} as const;

function performanceOption(
  id: string,
  title: string,
  startsAt: string,
  assignedFolderCount: number,
) {
  return {
    assignedFolderCount,
    id,
    isArchived: false,
    isCanceled: false,
    startsAt,
    title,
  };
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-10T18:00:00.000Z"));
  await page.route("**/api/health", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        baseHostname: "localhost",
        environment: "local",
        requestId,
        service: "choir-management-cloudflare",
        status: "ok",
        version: "browser-test",
      }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/auth/get-session", async (route) => {
    await route.fulfill({
      body: JSON.stringify({ session: currentSession, user: currentUser }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/public/projection", async (route) => {
    await route.fulfill({ status: 404 });
  });
  await page.route("**/api/account/organizations", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        organizations: [
          {
            canonicalHostname: "alpha.example.test",
            canonicalStatus: "active",
            lifecycleState: "active",
            name: "Organization Alpha",
            organizationId: "organization-alpha",
            profileId,
            role: "administrator",
            slug: "alpha",
          },
        ],
      }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/platform/mfa/status", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        activePlatformAdministrator: false,
        enrollmentComplete: false,
        requestId,
        twoFactorEnabled: false,
      }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/organization/auth-status", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        mfaRequired: false,
        mfaVerifiedUntil: null,
        organizationId: "organization-alpha",
        requestId,
        role: "administrator",
        twoFactorEnabled: false,
        twoFactorVerified: false,
      }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/organization/module-state", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        modules: [
          { enabled: true, id: "events" },
          { enabled: true, id: "people" },
          { enabled: true, id: "programs" },
        ],
      }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/setup/status", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        allModulesConfigured: true,
        completedSteps: [],
        currentStep: null,
        launched: true,
        organizationId: "organization-alpha",
        organizationName: "Organization Alpha",
      }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/organization/roster-configuration", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        attendanceReportWarningThreshold: 2,
        onBreakTimeoutDays: 90,
        onBreakTimeoutEnabled: false,
        performerLabel: "Performer",
        requestId,
        rsvpExpiryEnabled: false,
        rsvpFollowUpEnabled: false,
        rsvpFollowUpLeadHours: 48,
        sections: [{ code: "S", color: "#1b4d3e", name: "Sopranos", trackOnly: false }],
        statusAutomationEnabled: false,
        statusAutomationMissThreshold: 3,
        statusAutomationRecoveryEnabled: true,
        voiceParts: [{ fullName: "Soprano 1", label: "S1", sectionCode: "S" }],
      }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/organization/branding", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        brandColor: null,
        heroFileId: null,
        heroHeadline: null,
        heroSubtitle: null,
        logoFileId: null,
        organizationName: "Organization Alpha",
        requestId,
      }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/organization/profiles", async (route) => {
    await route.fulfill({
      body: JSON.stringify({ profiles: [profile], requestId }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/organization/music", async (route) => {
    await route.fulfill({
      body: JSON.stringify({ pieces: [], requestId }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/organization/events", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        events: [
          {
            createdAt: "2026-07-20T20:00:00.000Z",
            id: firstEventId,
            rsvpDeadlinePassed: true,
            rsvpSelfServiceOpen: false,
            isCanceled: false,
            startsAt: "2026-05-01T23:00:00.000Z",
            title: "Spring Concert",
            type: "Performance",
            updatedAt: "2026-07-20T20:00:00.000Z",
          },
          {
            createdAt: "2026-07-20T20:00:00.000Z",
            id: secondEventId,
            isCanceled: false,
            startsAt: "2026-04-01T23:00:00.000Z",
            title: "Community Concert",
            type: "Performance",
            updatedAt: "2026-07-20T20:00:00.000Z",
          },
        ],
        requestId,
      }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/organization/calendar-settings", (route) =>
    route.fulfill({ json: { requestId, timezone: "America/New_York" } }),
  );
  await page.route("**/api/organization/reports/commerce?*", (route) => {
    const query = new URL(route.request().url()).searchParams;
    const source = query.get("source");
    const from = query.get("from") ?? "";
    const before = query.get("before") ?? "";
    const donation = {
      amountCents: 2500,
      anonymous: false,
      buyerEmail: "donor@example.test",
      buyerName: "Dana Donor",
      createdAt: "2026-12-10T04:59:59.999Z",
      feeCents: 50,
      id: donationId,
      status: "paid",
      tributeName: "In honor of the choir",
    };
    const order = {
      amountPaidCents: 3000,
      bundleTitle: "",
      buyerEmail: "buyer@example.test",
      buyerName: "Beatrice Buyer",
      checkoutMode: "fake",
      createdAt: "2026-12-10T05:00:00.000Z",
      eventTitle: "Spring Concert",
      feeCents: 75,
      id: ticketOrderId,
      quantity: 2,
      status: "paid",
    };
    const rows =
      source === "donations"
        ? [
            donation,
            {
              ...donation,
              buyerName: "Earlier Donor",
              id: "44444444-4444-4444-8444-444444444444",
              createdAt: "2026-09-11T20:00:00.000Z",
            },
          ]
        : source === "dues"
          ? [
              {
                id: "b2b0f490-256e-4a53-a9d7-e86d707475ee",
                buyerName: "Morgan Member",
                buyerEmail: "",
                seasonName: "Fall",
                amountCents: 5000,
                feeCents: 0,
                processorFeeCents: null,
                paymentMethod: "cash",
                status: "paid",
                createdAt: "2026-12-02T17:00:00.000Z",
              },
            ]
          : [order];
    const matches = rows.filter((row) => row.createdAt >= from && row.createdAt < before);
    const cursorId = query.get("cursorId");
    const next = cursorId
      ? matches.slice(matches.findIndex((row) => row.id === cursorId) + 1)
      : matches;
    const row = next[0];
    return route.fulfill({
      json: {
        source,
        rows: row ? [row] : [],
        nextCursor: row && next.length > 1 ? { createdAt: row.createdAt, id: row.id } : null,
        requestId,
      },
    });
  });
  await page.route("**/api/organization/reports/commerce/first-sale?*", (route) => {
    const query = new URL(route.request().url()).searchParams;
    const firstSaleAt =
      query.get("kind") === "bundle" && query.get("id") === ticketBundleId
        ? "2026-12-01T18:00:00.000Z"
        : query.get("kind") === "concert" && query.get("id") === firstEventId
          ? "2026-12-10T05:00:00.000Z"
          : null;
    return route.fulfill({ json: { firstSaleAt, requestId } });
  });
  await page.route("**/api/organization/tickets/bundles", (route) =>
    route.fulfill({
      json: {
        bundles: [
          {
            id: ticketBundleId,
            title: "Two Concerts",
            eventIds: [firstEventId, secondEventId],
            saleEndAt: "2026-12-10T22:00:00.000Z",
            priceCents: 6000,
            createdAt: "2026-12-01T16:00:00.000Z",
            updatedAt: "2026-12-01T16:00:00.000Z",
          },
        ],
        requestId,
      },
    }),
  );
  await page.route("**/api/organization/reports/music-folders/query", async (route) => {
    const body: unknown = route.request().postDataJSON();
    const eventIds =
      typeof body === "object" &&
      body !== null &&
      "eventIds" in body &&
      Array.isArray(body.eventIds)
        ? body.eventIds.filter((value): value is string => typeof value === "string")
        : [];
    const selected = eventIds.length > 0;
    await route.fulfill({
      body: JSON.stringify({
        performanceOptions: [
          performanceOption(secondEventId, "Summer Concert", "2026-08-01T23:00:00.000Z", 0),
          performanceOption(firstEventId, "Spring Concert", "2026-05-01T23:00:00.000Z", 1),
        ],
        requestId,
        selectedEventIds: eventIds,
        summaries: selected
          ? [
              {
                assigned: 1,
                displayName: "Ada Adams",
                globalStatus: "Active",
                notAssigned: 0,
                outstanding: 1,
                profileId,
                returnRate: 0,
                returned: 0,
              },
            ]
          : [],
        totals: selected
          ? { assigned: 1, notAssigned: 0, outstanding: 1, returnRate: 0, returned: 0 }
          : { assigned: 0, notAssigned: 0, outstanding: 0, returnRate: 0, returned: 0 },
      }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/organization/reports/music-folders/profiles/*", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        displayName: "Ada Adams",
        globalStatus: "Active",
        profileId,
        requestId,
        rows: [
          {
            eventId: firstEventId,
            eventTitle: "Spring Concert",
            folderNumber: "A-12",
            folderReturned: false,
            isArchived: false,
            isCanceled: false,
            profileId,
            returnedAt: null,
            startsAt: "2026-05-01T23:00:00.000Z",
            status: "outstanding",
            updatedAt: "2026-07-20T20:00:00.000Z",
          },
          {
            eventId: secondEventId,
            eventTitle: "Summer Concert",
            folderNumber: "",
            folderReturned: false,
            isArchived: false,
            isCanceled: false,
            profileId,
            returnedAt: null,
            startsAt: "2026-08-01T23:00:00.000Z",
            status: "not_assigned",
            updatedAt: "2026-07-20T20:00:00.000Z",
          },
        ],
        selectedEventIds,
      }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/organization/reports/music-folders/folder-numbers", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        requestId,
        results: [
          {
            code: null,
            eventId: firstEventId,
            message: "Folder Number saved.",
            profileId,
            result: "applied",
            row: {
              eventId: firstEventId,
              eventTitle: "Spring Concert",
              folderNumber: "B-4",
              folderReturned: false,
              isArchived: false,
              isCanceled: false,
              profileId,
              returnedAt: null,
              startsAt: "2026-05-01T23:00:00.000Z",
              status: "outstanding",
              updatedAt: "2026-07-20T20:10:00.000Z",
            },
          },
        ],
      }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route(
    "**/api/organization/profiles/*/folder-numbers/*/return-status",
    async (route) => {
      await route.fulfill({
        body: JSON.stringify({
          requestId,
          row: {
            eventId: firstEventId,
            eventTitle: "Spring Concert",
            folderNumber: "B-4",
            folderReturned: true,
            isArchived: false,
            isCanceled: false,
            profileId,
            returnedAt: "2026-07-20T20:20:00.000Z",
            startsAt: "2026-05-01T23:00:00.000Z",
            status: "returned",
            updatedAt: "2026-07-20T20:20:00.000Z",
          },
        }),
        contentType: "application/json",
        status: 200,
      });
    },
  );
  await page.route("**/api/organization/reports/music-folders/export.csv", async (route) => {
    await route.fulfill({
      body: '"Profile","Performance"\r\n"Ada Adams","Spring Concert"\r\n',
      contentType: "text/csv; charset=utf-8",
      headers: { "content-disposition": 'attachment; filename="music_folder_report.csv"' },
      status: 200,
    });
  });
});

test("defaults attendance to the next linked performance and honors manual choices", async ({
  page,
}) => {
  const performance = {
    createdAt: "2026-07-20T20:00:00.000Z",
    updatedAt: "2026-07-20T20:00:00.000Z",
    type: "Performance",
    isCanceled: false,
    id: firstEventId,
    title: "Parade",
    startsAt: "2026-12-12T18:00:00.000Z",
  };
  await page.route("**/api/organization/events", (route) =>
    route.fulfill({
      json: {
        requestId,
        events: [
          performance,
          {
            ...performance,
            id: secondEventId,
            title: "Concert",
            startsAt: "2026-12-18T18:00:00.000Z",
          },
          {
            ...performance,
            id: "33333333-3333-4333-8333-333333333333",
            type: "Rehearsal",
            title: "Dress rehearsal",
            parentPerformanceId: secondEventId,
            startsAt: "2026-12-09T18:00:00.000Z",
          },
        ],
      },
    }),
  );
  await page.route("**/api/organization/events/*/attendance-report", (route) =>
    route.fulfill({ json: { requestId, eventId: secondEventId, rows: [], totalRehearsals: 1 } }),
  );
  await page.goto("/admin/reports");
  const picker = page.getByRole("combobox", { name: "Linked performance" });
  await expect(picker).toHaveValue(secondEventId);
  await picker.selectOption(firstEventId);
  await expect(page.getByText("No rehearsals are linked to this performance.")).toBeVisible();
  await page.getByRole("tab", { name: "Roster", exact: true }).click();
  await page.getByRole("tab", { name: "Rehearsal Attendance" }).click();
  await expect(picker).toHaveValue(firstEventId);
});

test("filters RSVP rows and CSV exports from the summary cards", async ({ page }) => {
  await page.route("**/api/organization/events/*/attendance", async (route) => {
    const eventId = new URL(route.request().url()).pathname.split("/").at(-2);
    const profiles = [
      { displayName: "Ada Adams", profileId, rsvp: "Yes" },
      {
        displayName: "Bea Brown",
        profileId: "22222222-2222-4222-8222-222222222222",
        rsvp: "No",
      },
      {
        displayName: "Cora Clark",
        profileId: "33333333-3333-4333-8333-333333333333",
        rsvp: "Pending",
      },
    ];
    await route.fulfill({
      json: {
        eventId,
        requestId,
        rows: (eventId === firstEventId ? profiles : profiles.slice(0, 1)).map((profile) => ({
          ...profile,
          attendance: "Pending",
          updatedAt: null,
          voicePart: "S1",
        })),
      },
    });
  });

  await page.goto("/admin/reports");
  await page.getByRole("tab", { name: "RSVP", exact: true }).click();
  const panel = page.getByRole("tabpanel", { name: "RSVP", exact: true });
  const summary = panel.getByRole("group", { name: "RSVP summary" });
  const visibleNames = panel.locator(".data-table-container strong:visible");
  const all = summary.getByRole("button", { name: "3 Total responses" });
  const yes = summary.getByRole("button", { name: "1 Yes" });
  await expect(all).toHaveAttribute("aria-pressed", "true");
  await expect(visibleNames).toHaveText(["Ada Adams", "Bea Brown", "Cora Clark"]);

  await yes.press("Enter");
  await expect(yes).toBeFocused();
  await expect(yes).toHaveAttribute("aria-pressed", "true");
  await expect(all).toHaveAttribute("aria-pressed", "false");
  await expect(visibleNames).toHaveText(["Ada Adams"]);
  const downloadEvent = page.waitForEvent("download");
  const exportButton = panel.getByRole("button", { name: "Export CSV" });
  await exportButton.click();
  const download = await downloadEvent;
  const csv = await readFile(await download.path(), "utf8");
  expect(csv).toContain("Ada Adams");
  expect(csv).toMatch(
    /"Export created at \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} (?:AM|PM) E[DS]T \(America\/New_York\)"$/,
  );
  expect(csv).not.toContain("Bea Brown");
  expect(csv).not.toContain("Cora Clark");

  await summary.getByRole("button", { name: "1 No", exact: true }).click();
  await expect(visibleNames).toHaveText(["Bea Brown"]);
  const pending = summary.getByRole("button", { name: "1 No response" });
  await pending.click();
  await expect(visibleNames).toHaveText(["Cora Clark"]);
  await expect(
    panel
      .locator(".data-table-container")
      .getByText("No response", { exact: true })
      .filter({ visible: true }),
  ).toBeVisible();
  const pendingDownload = page.waitForEvent("download");
  await exportButton.click();
  const pendingCsv = await readFile(await (await pendingDownload).path(), "utf8");
  expect(pendingCsv).toContain("Cora Clark");
  expect(pendingCsv).toContain("Pending");
  expect(pendingCsv).not.toContain("No response");
  await all.click();
  await expect(visibleNames).toHaveText(["Ada Adams", "Bea Brown", "Cora Clark"]);

  await pending.click();
  await panel
    .getByRole("combobox", { name: "Performance", exact: true })
    .selectOption(secondEventId);
  await expect(summary.getByRole("button", { name: "1 Total responses" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(visibleNames).toHaveText(["Ada Adams"]);
  await summary.getByRole("button", { name: "0 Pending" }).click();
  await expect(panel.getByText("No Pending RSVP responses for this performance.")).toBeVisible();
  await expect(exportButton).toBeDisabled();
});

test("combines donations, dues and ticket sales and filters each source", async ({ page }) => {
  await page.goto("/admin/reports");
  const commerceTab = page.getByRole("tab", { name: "Financial Summary" });
  await expect(commerceTab).toHaveAttribute("aria-controls", "report-donations-tickets-panel");
  await commerceTab.click();

  const filterGroup = page.getByRole("group", { name: "Commerce report source" });
  await expect(filterGroup.getByRole("button", { name: "All", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator("strong:visible", { hasText: "Dana Donor" }).first()).toBeVisible();
  await expect(page.locator("strong:visible", { hasText: "Beatrice Buyer" }).first()).toBeVisible();

  await filterGroup.getByRole("button", { name: "Dues", exact: true }).click();
  await expect(page.locator(".data-table-container strong:visible")).toHaveText(["Morgan Member"]);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV" }).click();
  const csv = await readFile(await (await download).path(), "utf8");
  expect(csv).toContain("Fall · Cash");
  expect(csv).toContain("$50.00");
  expect(csv).not.toContain("Dana Donor");
  expect(csv).not.toContain("Beatrice Buyer");

  await filterGroup.getByRole("button", { name: "Donations", exact: true }).click();
  await expect(page.locator("strong:visible", { hasText: "Dana Donor" }).first()).toBeVisible();
  await expect(page.locator("strong:visible", { hasText: "Beatrice Buyer" })).toHaveCount(0);

  await filterGroup.getByRole("button", { name: "Ticket sales", exact: true }).click();
  await expect(page.locator("strong:visible", { hasText: "Dana Donor" })).toHaveCount(0);
  await expect(page.locator("strong:visible", { hasText: "Beatrice Buyer" }).first()).toBeVisible();
});

test("filters the commerce summary, rows, and CSV by inclusive organization dates", async ({
  page,
}) => {
  await page.goto("/admin/reports?tab=donations-tickets");
  const panel = page.getByRole("tabpanel", { name: "Financial Summary" });
  const from = panel.getByLabel("From", { exact: true });
  const through = panel.getByLabel("Through", { exact: true });
  const names = panel.locator(".data-table-container strong:visible");
  const summary = panel.getByRole("group", { name: "Transaction summary" });
  const transactions = summary.locator(".reports-kpi").filter({ hasText: "Transactions" });
  await expect(from).toHaveValue("2026-09-12");
  await expect(through).toHaveValue("2026-12-10");
  await expect(names).toHaveText(["Beatrice Buyer", "Dana Donor", "Morgan Member"]);
  await expect(transactions.locator("strong")).toHaveText("3");

  const target = panel.getByRole("combobox", { name: "Concert or ticket bundle", exact: true });
  const shortcut = panel.getByRole("button", { name: "Use first sale" });
  await target.selectOption(`concert:${secondEventId}`);
  await expect(panel.getByText("No completed ticket sales were found.")).toBeVisible();
  await expect(shortcut).toBeDisabled();
  await target.selectOption(`concert:${firstEventId}`);
  await shortcut.click();
  await expect(from).toHaveValue("2026-12-10");
  await expect(through).toHaveValue("2026-12-10");
  await expect(names).toHaveText(["Beatrice Buyer"]);
  await expect(transactions.locator("strong")).toHaveText("1");

  const downloadEvent = page.waitForEvent("download");
  await panel.getByRole("button", { name: "Export CSV" }).click();
  const csv = await readFile(await (await downloadEvent).path(), "utf8");
  expect(csv).toContain("Beatrice Buyer");
  expect(csv).not.toContain("Dana Donor");

  await from.fill("2026-09-11");
  await through.fill("2026-12-09");
  await expect(names).toHaveText(["Dana Donor", "Morgan Member", "Earlier Donor"]);
  await from.fill("2026-12-10");
  await expect(panel.getByText("Enter a From date on or before the Through date.")).toBeVisible();
  await expect(panel.getByRole("button", { name: "Export CSV" })).toBeDisabled();
  await panel.getByRole("button", { name: "Last 90 days" }).click();
  await expect(names).toHaveText(["Beatrice Buyer", "Dana Donor", "Morgan Member"]);

  await target.selectOption(`bundle:${ticketBundleId}`);
  await shortcut.click();
  await expect(from).toHaveValue("2026-12-01");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => window.innerWidth),
  );
});

test("rejects incomplete dues data instead of exporting partial financial totals", async ({
  page,
}) => {
  await page.route("**/api/organization/reports/commerce?*", (route) => {
    if (new URL(route.request().url()).searchParams.get("source") !== "dues")
      return route.fallback();
    return route.fulfill({
      json: { requestId, source: "dues", nextCursor: null, rows: [{ status: "pending" }] },
    });
  });
  await page.goto("/admin/reports?tab=donations-tickets");
  const panel = page.getByRole("tabpanel", { name: "Financial Summary" });
  await expect(panel.getByText("This report could not be loaded. Try again.")).toBeVisible();
  await expect(panel.getByRole("button", { name: "Export CSV" })).toBeDisabled();
});

test("links the Financial Summary report to its date filter help", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto("/admin/reports?tab=donations-tickets");
  await page.getByRole("button", { name: "Open help" }).click();
  const drawer = page.locator(".sheet--help");
  await expect(
    drawer.getByRole("heading", { name: "Filter and export Financial Summary" }),
  ).toBeVisible();
  const link = drawer
    .locator("#transaction-date-range")
    .getByRole("link", { name: "Open Financial Summary" });
  await expect(link).toHaveAttribute("href", "/admin/reports?tab=donations-tickets");
  await drawer.getByRole("link", { name: "Help Center", exact: true }).click();
  await page.getByRole("link", { name: /All guides/i }).click();
  await page.getByRole("searchbox").fill("financial summary");
  await page.getByRole("link", { name: "Reports & Financial Summary" }).click();
  await page
    .locator("#transaction-date-range")
    .getByRole("link", { name: "Open Financial Summary" })
    .click();

  await expect(page.getByRole("tabpanel", { name: "Financial Summary" })).toBeVisible();
});

test("supports multi-Performance history, staged edits, and immediate return updates", async ({
  page,
}) => {
  await page.goto("/admin/reports");
  await expect(page.getByRole("heading", { name: "Reports" })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("tab", { name: "Rehearsal Attendance" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByRole("combobox", { name: "Linked performance" })).toBeVisible();
  await expect(page.locator(".reports-intro")).toHaveCount(0);
  const [pageHeadingBox, tabsBox] = await Promise.all([
    page.locator(".page-heading").boundingBox(),
    page.locator(".reports-tabs").boundingBox(),
  ]);
  expect(pageHeadingBox).not.toBeNull();
  expect(tabsBox).not.toBeNull();
  if (pageHeadingBox && tabsBox) {
    expect(tabsBox.y - (pageHeadingBox.y + pageHeadingBox.height)).toBeGreaterThanOrEqual(16);
  }
  const musicFolderTab = page.getByRole("tab", { name: "Music Folder Report" });
  await expect(musicFolderTab).toHaveAttribute("aria-controls", "report-music-folders-panel");
  await musicFolderTab.click();
  await expect(page.locator("#report-music-folders-panel")).toHaveAttribute(
    "aria-labelledby",
    "report-music-folders-tab",
  );
  await expect(
    page.getByText("Choose one or more Performances to see who has returned"),
  ).toBeVisible();

  await page.locator(".music-folder-report__picker > summary").click();
  await expect(page.getByText("Summer Concert")).toBeVisible();
  const performanceCheckboxes = page.locator(".music-folder-report__performance-option input");
  await performanceCheckboxes.nth(0).check();
  await performanceCheckboxes.nth(1).check();

  const expandAda = page.locator('button[aria-label="Expand Ada Adams"]:visible').first();
  await expect(expandAda).toBeVisible();
  await expect(page.locator("strong:visible", { hasText: "Ada Adams" }).first()).toBeVisible();
  await expandAda.click();
  await expect(
    page.locator('button[aria-label="Collapse Ada Adams"]:visible').first(),
  ).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("heading", { name: "Ada Adams" })).toBeVisible();
  await expect(
    page.locator(".music-folder-report__status:visible", { hasText: "Outstanding" }).first(),
  ).toBeVisible();

  const folderNumber = page
    .locator("label", { hasText: "Folder Number for Spring Concert" })
    .locator("input:visible")
    .first();
  await folderNumber.fill("B-4");
  await expect(page.getByRole("button", { name: "Save changes" })).toBeVisible();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(folderNumber).toHaveValue("B-4");

  await page.getByRole("button", { name: "Mark returned" }).click();
  await expect(page.getByRole("button", { name: "Mark outstanding" }).first()).toBeVisible();

  await folderNumber.fill("");
  const clearDialog = page.getByRole("dialog", { name: "Clear this Folder Number?" });
  await expect(clearDialog).toBeVisible();
  await clearDialog.getByRole("button", { name: "Cancel" }).click();
  await expect(folderNumber).toHaveValue("B-4");

  await expect(page.getByRole("button", { name: /Mark all/ })).toHaveCount(0);
});

test("appends a readable timestamp to report download filenames", async ({ page }) => {
  await page.goto("/admin/reports");
  await page.getByRole("tab", { name: "Financial Summary" }).click();
  const downloadEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV", exact: true }).click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toMatch(
    /^financial-summary-report_[0-9]{4}-[A-Z][a-z]{2}-[0-9]{2}_[0-9]{2}-[0-9]{2}-[0-9]{2}-(AM|PM)-E[DS]T\.csv$/,
  );
});
