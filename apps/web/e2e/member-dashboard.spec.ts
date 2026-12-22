import { expect, test } from "@playwright/test";
import { installOrganizationApi } from "./fixtures/apiMocks";
import { buildSingerDashboardResponse } from "./fixtures/builders";
import { fulfillJson, installSessionShell } from "./fixtures/session";

const requestId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const dashboardRequestId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

test("explains how to start when no Organization is active", async ({ page }) => {
  let singerDashboardRequested = false;

  await installSessionShell(page, {
    baseHostname: "localhost",
    user: {
      email: "member.dashboard@example.test",
      name: "Member Dashboard User",
      sessionId: "session-member-dashboard",
      userId: "user-member-dashboard",
    },
  });
  await page.route("**/api/account/organizations", async (route) => {
    await fulfillJson(route, { organizations: [] });
  });
  await page.route("**/api/organization/auth-status", async (route) => {
    await fulfillJson(
      route,
      {
        code: "not_found",
        message: "No canonical Organization hostname is active.",
        requestId,
      },
      404,
    );
  });
  await page.route("**/api/organization/module-state", async (route) => {
    await fulfillJson(route, { requestId }, 404);
  });
  await page.route("**/api/setup/status", async (route) => {
    await fulfillJson(route, { requestId }, 404);
  });
  await page.route("**/api/platform/mfa/status", async (route) => {
    await fulfillJson(route, {
      activePlatformAdministrator: false,
      enrollmentComplete: false,
      requestId,
      twoFactorEnabled: false,
    });
  });
  await page.route("**/api/singer/dashboard", async (route) => {
    singerDashboardRequested = true;
    await fulfillJson(route, { requestId }, 404);
  });

  await page.goto("/dashboard");

  await expect(
    page.getByRole("heading", { name: "Choose an Organization to get started" }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Your member workspace shows schedules, RSVPs, practice tracks, and Organization updates after you open an active Organization Membership.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "View your Organizations" })).toBeVisible();
  expect(singerDashboardRequested).toBe(false);

  await page.getByRole("button", { name: "View your Organizations" }).click();
  await expect(page).toHaveURL(/\/account\/organizations$/);
  await expect(page.getByRole("heading", { name: "Your Organizations" })).toBeVisible();
  await expect(
    page.getByText(/You do not have an active Organization Membership yet/),
  ).toBeVisible();
});

test("offers published practice and set-list actions before RSVP", async ({ page }) => {
  const eventId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

  const api = await installOrganizationApi(page, {
    modules: [],
    role: "member",
    strict: true,
    user: {
      email: "member.dashboard@example.test",
      name: "Member Dashboard User",
      sessionId: "session-member-dashboard",
      userId: "user-member-dashboard",
    },
  });
  api.setSingerDashboard(
    buildSingerDashboardResponse({
      bulletinsState: "ready",
      events: [
        {
          attendanceWarning: null,
          callTime: "18:00",
          details: "",
          directRsvp: "Pending",
          durationMinutes: 120,
          featuredAssignments: [],
          id: eventId,
          inheritedFromParent: false,
          location: "Main Hall",
          practice: { sourceEventId: eventId, status: "available", trackCount: 1 },
          resolvedRsvp: "Pending",
          rsvpDeadlineAt: null,
          rsvpDeadlineDate: null,
          rsvpDeadlinePassed: false,
          rsvpNote: "",
          rsvpSelfServiceOpen: true,
          seating: { status: "not_published" },
          setList: [
            {
              pieceId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
              title: "Opening Song",
              type: "song",
            },
          ],
          startsAt: "2026-09-01T23:00:00.000Z",
          title: "Published Performance",
          type: "Performance",
          venueAddress: "",
          venueName: "Main Hall",
        },
      ],
      organizationName: "Lancaster Men's Chorus",
      profile: {
        displayName: "Wes Osborn",
        id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        voicePart: "S",
      },
      requestId: dashboardRequestId,
      timezone: "UTC",
    }),
  );

  await page.goto("/dashboard");

  await expect(page.getByRole("heading", { name: "Dashboard", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Welcome back/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Refresh", exact: true })).toHaveCount(0);
  await expect(
    page.getByRole("button", {
      name: "Open Practice Player for Published Performance",
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: /Practice Opening Song/ })).toHaveAttribute(
    "href",
    `/practice?eventId=${eventId}&pieceId=eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee`,
  );
  const help = page.getByRole("button", { name: "Open help" });
  if (await help.isVisible()) await help.click();
  else {
    await page.getByRole("button", { name: "Account and preferences" }).click();
    await page.getByRole("menuitem", { name: "Help for this page" }).click();
  }
  const drawer = page.locator(".sheet--help");
  await expect(drawer.getByText(/Choose View details for the address/)).toBeVisible();
  await expect(drawer.getByRole("link", { name: "Open Dashboard", exact: true })).toHaveAttribute(
    "href",
    "/dashboard",
  );
  await drawer.getByRole("link", { name: "Help Center", exact: true }).click();
  await page.getByRole("link", { name: /All guides/i }).click();
  await page.getByRole("searchbox").fill("attire");
  await page.getByRole("link", { name: "Using the Member Portal" }).click();
  await page.getByRole("link", { name: "Open Dashboard", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Published Performance" })).toBeVisible();
  api.assertNoUnexpectedRequests();
});

test("paid dues are clearly confirmed at the bottom while unpaid dues remain first", async ({
  page,
}, info) => {
  const api = await installOrganizationApi(page, { role: "member", strict: true });
  for (const theme of ["light", "dark"] as const) {
    for (const duesStatus of ["paid", null] as const) {
      api.setSingerDashboard(
        buildSingerDashboardResponse({
          activeSeasonState: "ready",
          activeSeason: {
            duesStatus,
            season: {
              id: "33333333-3333-4333-8333-333333333333",
              name: "Current season",
              createdAt: "2026-08-01T00:00:00.000Z",
              updatedAt: "2026-08-01T00:00:00.000Z",
              startsAt: "2026-09-01T00:00:00.000Z",
              endsAt: "2027-05-01T00:00:00.000Z",
              duesAmountCents: 2000,
              isActive: true,
            },
          },
        }),
      );
      await page.goto("/dashboard");
      await expect(page.getByText("Current season", { exact: true })).toBeVisible();
      const toggle = page.getByRole("button", { name: `Switch to ${theme} theme` });
      if (await toggle.isVisible()) await toggle.click();
      const widgets = page
        .getByRole("complementary", { name: "Member updates" })
        .getByRole("group");
      if (duesStatus === "paid") {
        await expect(widgets.last()).toHaveAccessibleName("Season dues");
        await expect(widgets.last().getByText("Paid in full")).toBeVisible();
        await expect(
          widgets.last().getByText("Thank you! Your dues are paid for this season."),
        ).toBeVisible();
      } else {
        await expect(widgets.first()).toHaveAccessibleName("Season dues");
        await expect(widgets.first().getByText("Not paid", { exact: true })).toBeVisible();
        await expect(page.getByText("Paid in full", { exact: true })).toHaveCount(0);
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
      await page.screenshot({
        path: info.outputPath(`dues-${duesStatus ?? "unpaid"}-${theme}.png`),
        fullPage: true,
      });
    }
  }
  api.assertNoUnexpectedRequests();
});
