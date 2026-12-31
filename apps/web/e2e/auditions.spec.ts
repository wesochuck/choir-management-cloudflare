import AxeBuilder from "@axe-core/playwright";
import { moduleIdSchema } from "@choir/contracts";
import { buildModuleStateResponse } from "./fixtures/builders";
import { fulfillJson } from "./fixtures/session";
import { expect, test } from "@playwright/test";

const requestId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const sessionResponse = {
  session: {
    activeOrganizationId: null,
    createdAt: "2026-07-20T20:00:00.000Z",
    expiresAt: "2026-07-27T20:00:00.000Z",
    id: "session-audition-admin",
    ipAddress: "192.0.2.20",
    token: "audition-admin-token-not-displayed",
    updatedAt: "2026-07-20T20:00:00.000Z",
    userAgent: "Chromium browser",
    userId: "user-audition-admin",
  },
  user: {
    createdAt: "2026-07-20T19:00:00.000Z",
    email: "audition.admin@example.test",
    emailVerified: true,
    id: "user-audition-admin",
    image: null,
    name: "Audition Admin",
    twoFactorEnabled: false,
    updatedAt: "2026-07-20T20:00:00.000Z",
  },
};

const organizationsResponse = {
  organizations: [
    {
      canonicalHostname: "audition.example.test",
      canonicalStatus: "active",
      lifecycleState: "active",
      name: "Audition Choir",
      organizationId: "org-audition-test",
      profileId: null,
      role: "administrator",
      slug: "audition",
    },
  ],
};

const authStatusResponse = {
  mfaRequired: false,
  mfaVerifiedUntil: null,
  organizationId: "org-audition-test",
  requestId,
  role: "administrator",
  twoFactorEnabled: false,
  twoFactorVerified: false,
};

const sessionsListResponse = [
  {
    activeOrganizationId: null,
    createdAt: "2026-07-20T20:00:00.000Z",
    expiresAt: "2026-07-27T20:00:00.000Z",
    id: "session-audition-admin",
    ipAddress: "192.0.2.20",
    token: "audition-admin-token-not-displayed",
    updatedAt: "2026-07-20T20:00:00.000Z",
    userAgent: "Chromium browser",
    userId: "user-audition-admin",
  },
];

const organizationContextResponse = {
  organizationId: "org-audition-test",
  requestId,
  role: "administrator",
  userId: "user-audition-admin",
};

const auditionList = [
  {
    adminNotes: "",
    availabilityNotes: "",
    createdAt: "2026-07-22T10:00:00.000Z",
    email: "singer.one@example.test",
    id: "audition-001",
    name: "Singer One",
    phone: "555-0101",
    slots: [],
    status: "pending",
    updatedAt: "2026-07-22T10:00:00.000Z",
    voicePart: "Soprano",
  },
  {
    adminNotes: "Strong candidate",
    availabilityNotes: "Weekdays only",
    createdAt: "2026-07-23T14:00:00.000Z",
    email: "singer.two@example.test",
    id: "audition-002",
    name: "Singer Two",
    phone: "",
    slots: [],
    status: "scheduled",
    updatedAt: "2026-07-23T14:00:00.000Z",
    voicePart: "Bass",
  },
];

test("displays public audition inquiry form and accepts a submission", async ({ page }) => {
  let inquiryReceived: { name: string; email: string } | null = null;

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
    await route.fulfill({ body: "null", contentType: "application/json", status: 200 });
  });
  await page.route("**/api/public/projection", async (route) => {
    await route.fulfill({ status: 404 });
  });
  await page.route("**/api/public/audition-settings", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        confirmationMessage: "Your custom confirmation message.",
        defaultPerformanceId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        enabled: true,
        performance: null,
        sections: [],
        slots: [
          {
            endsAt: "2099-09-01T15:30:00.000Z",
            id: "slot-001",
            startsAt: "2099-09-01T15:00:00.000Z",
          },
        ],
        timezone: "UTC",
        venue: null,
        voiceParts: [],
      }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/public/audition-inquiry", async (route) => {
    const body: unknown = route.request().postDataJSON();
    if (
      typeof body === "object" &&
      body !== null &&
      "name" in body &&
      typeof body.name === "string" &&
      "email" in body &&
      typeof body.email === "string"
    ) {
      inquiryReceived = { email: body.email, name: body.name };
    }
    await route.fulfill({
      body: JSON.stringify({ id: "audition-new-001", requestId }),
      contentType: "application/json",
      status: 201,
    });
  });

  await page.goto("/auditions");

  await expect(page.getByRole("heading", { name: "Audition Inquiry" })).toBeVisible();
  await expect(page.getByText("Interested in joining?")).toBeVisible();
  await expect(page.getByText("Your custom confirmation message.", { exact: true })).toHaveCount(0);

  await page.getByLabel("Name *").fill("Jane Singer");
  await page.getByLabel("Email *").fill("jane.singer@example.test");
  await page.getByLabel("Phone").fill("555-0200");
  await page.getByLabel("Section").selectOption({ value: "" });
  await page.getByLabel("Musical Experience").fill("Five years of choir experience.");
  await page.getByRole("button", { name: /Submit (Audition Request|Inquiry)/ }).click();

  await expect(page.getByRole("heading", { name: "Inquiry Received" })).toBeVisible();
  await expect(page.getByText("Your custom confirmation message.", { exact: true })).toBeVisible();
  expect(inquiryReceived).toEqual({
    email: "jane.singer@example.test",
    name: "Jane Singer",
  });
});

test("shows configured public audition availability and scheduled details", async ({ page }) => {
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
    await route.fulfill({ body: "null", contentType: "application/json", status: 200 });
  });
  await page.route("**/api/public/projection", async (route) => {
    await route.fulfill({ status: 404 });
  });
  await page.route("**/api/public/audition-settings", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        confirmationMessage: "Choose a time",
        defaultPerformanceId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        enabled: true,
        performance: null,
        sections: [],
        slots: [
          {
            endsAt: "2099-09-01T15:30:00.000Z",
            id: "slot-001",
            startsAt: "2099-09-01T15:00:00.000Z",
          },
        ],
        timezone: "UTC",
        venue: null,
        voiceParts: [],
      }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.goto("/auditions");
  await expect(page.getByRole("heading", { name: "Audition Inquiry" })).toBeVisible();
  await expect(page.getByText("Choose a time", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("checkbox")).toHaveCount(1);

  await page.route("**/api/public/audition-details", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        createdAt: "2026-07-22T10:00:00.000Z",
        email: "scheduled@example.test",
        id: "audition-scheduled",
        name: "Scheduled Singer",
        requestedSlots: ["2026-08-01T15:00:00.000Z"],
        scheduledTimeSlot: "2026-08-01T15:00:00.000Z",
        slots: [],
        status: "scheduled",
      }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.goto("/auditions?token=scheduled-token");
  await expect(page.getByRole("heading", { name: "Your Audition" })).toBeVisible();
  await expect(page.getByText(/Scheduled audition:/)).toBeVisible();
});

test("shows the first rehearsal date and official venue for an open inquiry", async ({
  page,
}, testInfo) => {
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
    await route.fulfill({ body: "null", contentType: "application/json", status: 200 });
  });
  await page.route("**/api/public/projection", async (route) => {
    await route.fulfill({ status: 404 });
  });
  await page.route("**/api/public/audition-settings", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        confirmationMessage: "We will be in touch.",
        defaultPerformanceId: null,
        enabled: true,
        mode: "open_inquiry",
        performance: null,
        rehearsalNotes: "We welcome singers throughout the season.",
        rehearsalSchedule: [
          {
            dayOfWeek: "tuesday",
            endTime: "21:30",
            locationName: "",
            startTime: "19:00",
            venue: {
              address: "123 Rehearsal Lane",
              name: "Rehearsal Hall",
            },
            venueId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          },
        ],
        sections: [],
        slots: [],
        startDate: "2026-09-08",
        timezone: "UTC",
        venue: null,
        voiceParts: [],
      }),
      contentType: "application/json",
      status: 200,
    });
  });

  await page.goto("/auditions");

  await expect(page.getByRole("heading", { name: "Come sing with us!" })).toBeVisible();
  await expect(page.getByText(/September 8, 2026/)).toBeVisible();
  const schedule = page.getByRole("region", { name: "Regular rehearsal schedule" });
  await expect(schedule.getByText("First rehearsal")).toBeVisible();
  await expect(schedule.getByText("Tuesdays, 7:00 PM–9:30 PM")).toBeVisible();
  await expect(schedule.getByText("Rehearsal Hall")).toBeVisible();
  await expect(schedule.getByText("123 Rehearsal Lane")).toBeVisible();
  await expect(page.getByText("We welcome singers throughout the season.")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect((await new AxeBuilder({ page }).include(".join-card").analyze()).violations).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath("join-schedule.png"), scale: "css" });
});

test("shows not-found state for an invalid audition token", async ({ page }) => {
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
    await route.fulfill({ body: "null", contentType: "application/json", status: 200 });
  });
  await page.route("**/api/public/projection", async (route) => {
    await route.fulfill({ status: 404 });
  });
  await page.route("**/api/public/audition-details", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        code: "invalid_link",
        message: "This audition link is invalid or expired.",
        requestId,
      }),
      contentType: "application/json",
      status: 404,
    });
  });

  await page.goto("/auditions?token=invalid-token-12345");

  await expect(page.getByRole("heading", { name: "Link Not Found" })).toBeVisible();
  await expect(page.getByText("This audition link is invalid or expired.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Return to the Organization site" })).toBeVisible();
});

test("admin manages auditions: list, edit, and save", async ({ page }, testInfo) => {
  await page.route("**/api/organization/module-state", async (route) => {
    await fulfillJson(route, buildModuleStateResponse(moduleIdSchema.options));
  });
  const updatedAudition: {
    value: { id: string; status: string; adminNotes?: string } | null;
  } = { value: null };
  const rehearsalVenue = {
    address: "123 Rehearsal Lane",
    createdAt: "2026-07-20T19:00:00.000Z",
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    name: "Rehearsal Hall",
    updatedAt: "2026-07-20T19:00:00.000Z",
  };
  const addedVenue = {
    address: "456 Community Street",
    createdAt: "2026-07-24T19:00:00.000Z",
    id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    name: "Community Arts Center",
    updatedAt: "2026-07-24T19:00:00.000Z",
  };
  let savedSettingsBody: Record<string, unknown> | null = null;
  const reviewId = "f645a890-07f7-4ff8-a2bb-91dcccba816a";
  const oldAddress = "old-recipient@example.test";
  let dismissalAttempts = 0;
  let warningDismissed = false;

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
      body: JSON.stringify(sessionResponse),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/public/projection", async (route) => {
    await route.fulfill({ status: 404 });
  });
  await page.route("**/api/account/organizations", async (route) => {
    await route.fulfill({
      body: JSON.stringify(organizationsResponse),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/account/sessions", async (route) => {
    await route.fulfill({
      body: JSON.stringify(sessionsListResponse),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/organization/auth-status", async (route) => {
    await route.fulfill({
      body: JSON.stringify(authStatusResponse),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/organization/context", async (route) => {
    await route.fulfill({
      body: JSON.stringify(organizationContextResponse),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/organization/auditions", async (route) => {
    await route.fulfill({
      body: JSON.stringify({ auditions: auditionList, requestId }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/organization/auditions/*", async (route) => {
    if (route.request().method() === "PUT") {
      const body: unknown = route.request().postDataJSON();
      const id = route.request().url().split("/").pop() ?? "";
      const existingAudition = auditionList.find((a) => a.id === id);
      const bodyRecord: Record<string, unknown> = {};
      if (typeof body === "object" && body !== null) {
        for (const [key, value] of Object.entries(body)) {
          bodyRecord[key] = value;
        }
      }
      const adminNotesVal =
        "adminNotes" in bodyRecord && typeof bodyRecord.adminNotes === "string"
          ? bodyRecord.adminNotes
          : undefined;
      const statusVal =
        "status" in bodyRecord && typeof bodyRecord.status === "string"
          ? bodyRecord.status
          : (existingAudition?.status ?? "pending");
      updatedAudition.value = {
        ...(adminNotesVal !== undefined ? { adminNotes: adminNotesVal } : {}),
        id,
        status: statusVal,
      };
      await route.fulfill({
        body: JSON.stringify({ ...existingAudition, ...bodyRecord }),
        contentType: "application/json",
        status: 200,
      });
      return;
    }
    await route.continue();
  });
  await page.route("**/api/organization/audition-settings", async (route) => {
    if (route.request().method() === "PUT") {
      const body: unknown = route.request().postDataJSON();
      const responseBody: Record<string, unknown> = {};
      if (typeof body === "object" && body !== null && !Array.isArray(body)) {
        Object.assign(responseBody, body);
      }
      savedSettingsBody = responseBody;
      await route.fulfill({
        body: JSON.stringify({ ...responseBody, requestId }),
        contentType: "application/json",
        status: 200,
      });
      return;
    }
    await route.fulfill({
      body: JSON.stringify({
        adminNotifyEnabled: false,
        adminNotifyUsers: [],
        confirmationMessage: "We will be in touch.",
        defaultPerformanceId: null,
        enabled: true,
        migrationReviews: warningDismissed
          ? []
          : [{ id: reviewId, email: oldAddress, reason: "unmatched" }],
        mode: "open_inquiry",
        rehearsalNotes: "",
        rehearsalSchedule: [],
        requestId,
        slots: [],
        startDate: null,
        venueId: null,
      }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route(
    "**/api/organization/audition-settings/dismiss-migration-review",
    async (route) => {
      expect(route.request().method()).toBe("POST");
      expect(route.request().postDataJSON()).toEqual({ reviewId });
      dismissalAttempts += 1;
      if (dismissalAttempts === 1) {
        await fulfillJson(
          route,
          {
            code: "service_unavailable",
            message: "The audition migration warning could not be dismissed. Try again.",
            requestId,
          },
          503,
        );
        return;
      }
      warningDismissed = true;
      await route.fulfill({ status: 204 });
    },
  );
  await page.route("**/api/organization/venues", async (route) => {
    if (route.request().method() === "POST") {
      await route.fulfill({
        body: JSON.stringify({ ...addedVenue, requestId }),
        contentType: "application/json",
        status: 201,
      });
      return;
    }
    await route.fulfill({
      body: JSON.stringify({ requestId, venues: [rehearsalVenue] }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/organization/events", async (route) => {
    await route.fulfill({
      body: JSON.stringify({ events: [], requestId }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/organization/calendar-settings", async (route) => {
    await route.fulfill({
      body: JSON.stringify({ requestId, timezone: "UTC" }),
      contentType: "application/json",
      status: 200,
    });
  });

  await page.goto("/admin/auditions");

  await expect(page.getByRole("heading", { name: "Auditions" })).toBeVisible();
  const visibleAuditions = page.locator(".data-table:visible, .data-table-cards:visible");
  await expect(visibleAuditions.getByText("Singer One")).toBeVisible();
  await expect(visibleAuditions.getByText("Singer Two")).toBeVisible();
  await expect(visibleAuditions.getByText("Soprano")).toBeVisible();

  const isMobile =
    testInfo.project.name.includes("mobile") || (page.viewportSize()?.width ?? 1280) <= 640;
  const firstAuditionRow = visibleAuditions.locator(".audition-table__row").first();
  const secondAuditionRow = visibleAuditions.locator(".audition-table__row").nth(1);

  await expect(firstAuditionRow.getByRole("button", { name: "Message" })).toBeVisible();
  await expect(firstAuditionRow.getByRole("button", { name: "Schedule" })).toHaveCount(0);
  await expect(firstAuditionRow.getByRole("button", { name: "Convert to Profile" })).toHaveCount(0);
  await expect(secondAuditionRow.getByRole("button", { name: "Convert to Profile" })).toBeVisible();
  await expect(secondAuditionRow.getByRole("button", { name: "Schedule" })).toHaveCount(0);

  if (isMobile) {
    await firstAuditionRow.locator(".data-table-card__value").first().click();
  } else {
    await firstAuditionRow.getByRole("cell").first().click();
  }
  const rowActionDialog = page.getByRole("dialog", { name: "Edit inquiry" });
  await expect(rowActionDialog).toBeVisible();
  await rowActionDialog.getByRole("button", { name: "Cancel" }).click();
  await firstAuditionRow.focus();
  await firstAuditionRow.press("Enter");
  await expect(rowActionDialog).toBeVisible();
  await rowActionDialog.getByRole("button", { name: "Cancel" }).click();

  await firstAuditionRow.getByRole("button", { name: "More actions for Singer One" }).click();
  await expect(page.getByRole("menuitem", { exact: true, name: "Edit" })).toBeVisible();
  await expect(page.getByRole("menuitem", { exact: true, name: "Schedule" })).toBeVisible();
  await expect(
    page.getByRole("menuitem", { exact: true, name: "Convert to Profile" }),
  ).toBeVisible();
  await expect(page.getByRole("menuitem", { exact: true, name: "Delete" })).toBeVisible();
  await page.getByRole("menuitem", { exact: true, name: "Delete" }).click();
  const deleteDialog = page.getByRole("dialog", { name: "Delete audition?" });
  await expect(deleteDialog).toBeVisible();
  await deleteDialog.getByRole("button", { name: "Cancel" }).click();

  await secondAuditionRow.getByRole("button", { name: "More actions for Singer Two" }).click();
  await expect(page.getByRole("menuitem", { exact: true, name: "Edit" })).toBeVisible();
  await expect(page.getByRole("menuitem", { exact: true, name: "Reschedule" })).toBeVisible();
  await expect(
    page.getByRole("menuitem", { exact: true, name: "Convert to Profile" }),
  ).toBeVisible();
  await expect(page.getByRole("menuitem", { exact: true, name: "Delete" })).toBeVisible();
  await page.keyboard.press("Escape");
  await firstAuditionRow.getByRole("button", { name: "Edit" }).click({ force: true });
  const editDialog = page.getByRole("dialog", { name: "Edit inquiry" });
  await expect(editDialog).toBeVisible();
  await editDialog.getByLabel("Status").selectOption("scheduled");
  await editDialog.getByLabel("Admin notes").fill("Promising candidate");
  await editDialog.getByRole("button", { exact: true, name: "Save" }).click();

  await expect(page.getByText("Audition updated.")).toBeVisible();
  expect(updatedAudition.value).not.toBeNull();
  if (updatedAudition.value !== null) {
    expect(updatedAudition.value.status).toBe("scheduled");
    expect(updatedAudition.value.adminNotes).toBe("Promising candidate");
  }

  await page.getByRole("tab", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Audition settings" })).toBeVisible();
  const rehearsalGrid = page.locator(".audition-rehearsal-grid");
  const rehearsalEndTime = await rehearsalGrid.getByLabel("End time").boundingBox();
  const rehearsalVenueBox = await rehearsalGrid.locator("#intake-rehearsal-venue").boundingBox();
  expect(rehearsalEndTime).not.toBeNull();
  expect(rehearsalVenueBox).not.toBeNull();
  if (!rehearsalEndTime || !rehearsalVenueBox) {
    throw new Error("Rehearsal controls should have visible geometry");
  }
  expect(Math.abs(rehearsalVenueBox.y - rehearsalEndTime.y)).toBeLessThanOrEqual(1);
  await page.getByLabel("Start Date / First Rehearsal Date").fill("2026-09-07");
  await expect(page.locator(".floating-save-bar")).toContainText("You have unsaved changes");
  const openWorkspaceNavigation = page.getByRole("button", {
    name: "Open workspace navigation",
  });
  if (await openWorkspaceNavigation.isVisible()) {
    await openWorkspaceNavigation.click();
    const navigationDrawer = page.getByRole("dialog");
    await navigationDrawer.getByRole("button", { name: "Communications", exact: true }).click();
    const communicationsLink = navigationDrawer.getByRole("link", {
      name: "Communications",
      exact: true,
    });
    await communicationsLink.focus();
    await communicationsLink.press("Enter");
  } else {
    await page.getByRole("button", { name: "Communications", exact: true }).click();
    await page.getByRole("link", { name: "Communications", exact: true }).click();
  }
  const navigationDialog = page.getByRole("dialog");
  await expect(navigationDialog).toContainText("Leave with unsaved changes?");
  await navigationDialog.getByRole("button", { name: "Cancel" }).click();
  // Dirty-cancel from the drawer keeps the route and leaves usable navigation:
  // the drawer stays open (modal, so background is inert) until dismissed.
  const workspaceDrawer = page.getByRole("dialog", { name: "Workspace navigation" });
  if (await workspaceDrawer.isVisible()) {
    await expect(workspaceDrawer).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(workspaceDrawer).toHaveCount(0);
  }
  await expect(page.getByRole("heading", { name: "Audition settings" })).toBeVisible();
  await page.getByRole("tab", { name: "Inquiries" }).click();
  const tabDialog = page.getByRole("dialog");
  await expect(tabDialog).toContainText("Leave audition settings?");
  await tabDialog.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("heading", { name: "Audition settings" })).toBeVisible();
  await page.getByRole("button", { name: "Add a new venue" }).click({ force: true });
  await page.getByLabel("Venue name").fill(addedVenue.name);
  await page.getByLabel("Address (optional)").fill(addedVenue.address);
  await page.getByRole("button", { name: "Add venue" }).click();
  await expect(page.locator("#intake-rehearsal-venue")).toHaveValue(addedVenue.id);
  await page.getByLabel("Start Date / First Rehearsal Date").fill("2026-09-08");
  await page.getByRole("button", { name: "Add regular rehearsal day" }).click({ force: true });
  const saveBar = page.locator(".floating-save-bar");
  await expect(saveBar).toBeVisible();
  const notifications = page.getByRole("group", { name: "Audition notifications" });
  await expect(notifications.getByRole("link", { name: "Contacts" })).toHaveAttribute(
    "href",
    "/admin/contacts",
  );
  await expect(notifications.getByRole("link", { name: "Roster" })).toHaveAttribute(
    "href",
    "/admin/roster",
  );
  const dismiss = notifications.getByRole("button", { name: `Dismiss warning for ${oldAddress}` });
  await dismiss.focus();
  await dismiss.press("Enter");
  await expect(notifications.getByRole("alert")).toContainText("could not be dismissed");
  await dismiss.press("Enter");
  await expect(notifications.getByRole("status")).toHaveText("Migration warning dismissed.");
  await expect(dismiss).toHaveCount(0);
  await expect(page.getByLabel("Start Date / First Rehearsal Date")).toHaveValue("2026-09-08");
  await expect(saveBar).toBeVisible();
  const saveButton = saveBar.getByRole("button", { name: "Save changes" });
  await saveButton.focus();
  await saveButton.press("Enter");

  await expect(page.getByText("Audition settings saved.")).toBeVisible();
  await expect(saveBar).toHaveCount(0);
  expect(savedSettingsBody).toMatchObject({
    mode: "open_inquiry",
    rehearsalSchedule: [
      {
        dayOfWeek: "tuesday",
        endTime: "21:30",
        locationName: "",
        startTime: "19:00",
        venueId: addedVenue.id,
      },
    ],
    startDate: "2026-09-08",
  });
});

for (const theme of ["light", "dark"] as const) {
  test(`admin sees empty state and a heading action in ${theme}`, async ({ page }, testInfo) => {
    await page.addInitScript((value) => {
      localStorage.setItem(`choir-theme:${location.hostname}`, value);
    }, theme);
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
        body: JSON.stringify(sessionResponse),
        contentType: "application/json",
        status: 200,
      });
    });
    await page.route("**/api/public/projection", async (route) => {
      await route.fulfill({ status: 404 });
    });
    await page.route("**/api/account/organizations", async (route) => {
      await route.fulfill({
        body: JSON.stringify(organizationsResponse),
        contentType: "application/json",
        status: 200,
      });
    });
    await page.route("**/api/account/sessions", async (route) => {
      await route.fulfill({
        body: JSON.stringify(sessionsListResponse),
        contentType: "application/json",
        status: 200,
      });
    });
    await page.route("**/api/organization/auth-status", async (route) => {
      await route.fulfill({
        body: JSON.stringify(authStatusResponse),
        contentType: "application/json",
        status: 200,
      });
    });
    await page.route("**/api/organization/context", async (route) => {
      await route.fulfill({
        body: JSON.stringify(organizationContextResponse),
        contentType: "application/json",
        status: 200,
      });
    });
    await page.route("**/api/organization/auditions", async (route) => {
      await route.fulfill({
        body: JSON.stringify({ auditions: [], requestId }),
        contentType: "application/json",
        status: 200,
      });
    });

    await page.route("**/api/organization/calendar-settings", async (route) => {
      await route.fulfill({ json: { requestId, timezone: "America/New_York" } });
    });

    await page.goto("/admin/auditions");

    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await expect(
      page.getByRole("heading", { name: "Auditions & Inquiries", exact: true }),
    ).toHaveCount(1);
    const heading = page.locator(".page-heading--actions");
    const action = heading.getByRole("button", { name: "New audition", exact: true });
    await expect(action).toBeVisible();
    const textBox = await heading.locator(":scope > div").boundingBox();
    const actionBox = await action.boundingBox();
    if (!textBox || !actionBox) throw new Error("Audition heading is missing");
    expect(actionBox.x).toBeGreaterThanOrEqual(textBox.x + textBox.width);
    expect(actionBox.y + actionBox.height / 2).toBeGreaterThanOrEqual(textBox.y);
    expect(actionBox.y + actionBox.height / 2).toBeLessThanOrEqual(textBox.y + textBox.height);
    await heading.screenshot({ path: testInfo.outputPath("audition-heading.png") });
    await expect(page.getByText("No audition inquiries yet.")).toBeVisible();
    await action.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "New audition", exact: true });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(dialog).toHaveCount(0);
  });
}

test("admin inquiries filters and table stay contained at narrower desktop viewports", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1024, height: 800 });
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
      body: JSON.stringify(sessionResponse),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/public/projection", async (route) => {
    await route.fulfill({ status: 404 });
  });
  await page.route("**/api/account/organizations", async (route) => {
    await route.fulfill({
      body: JSON.stringify(organizationsResponse),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/account/sessions", async (route) => {
    await route.fulfill({
      body: JSON.stringify(sessionsListResponse),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/organization/auth-status", async (route) => {
    await route.fulfill({
      body: JSON.stringify(authStatusResponse),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/organization/context", async (route) => {
    await route.fulfill({
      body: JSON.stringify(organizationContextResponse),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/organization/auditions", async (route) => {
    await route.fulfill({
      body: JSON.stringify({ auditions: auditionList, requestId }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/organization/audition-settings", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        confirmationMessage: "",
        defaultPerformanceId: null,
        enabled: true,
        mode: "open_inquiry",
        notificationEmails: [],
        rehearsalSchedule: [],
        slots: [],
        startDate: null,
        venueId: null,
      }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/organization/calendar-settings", async (route) => {
    await route.fulfill({ json: { requestId, timezone: "America/New_York" } });
  });

  await page.goto("/admin/auditions");

  const panel = page.locator(".audition-inquiries__panel");
  const filters = panel.locator(".ticket-dashboard__filters");
  const statusSelect = filters.getByLabel("Audition filter");
  const tableScroll = panel.locator(".table-scroll");
  await expect(statusSelect).toBeVisible();
  await expect(tableScroll).toBeVisible();

  const panelBox = await panel.boundingBox();
  const filtersBox = await filters.boundingBox();
  const selectBox = await statusSelect.boundingBox();
  const scrollBox = await tableScroll.boundingBox();
  if (!panelBox || !filtersBox || !selectBox || !scrollBox) {
    throw new Error("Expected inquiries panel, filters, select, and table scroll bounding boxes");
  }

  expect(filtersBox.x + filtersBox.width).toBeLessThanOrEqual(panelBox.x + panelBox.width + 1);
  expect(selectBox.x + selectBox.width).toBeLessThanOrEqual(filtersBox.x + filtersBox.width + 1);
  expect(scrollBox.x + scrollBox.width).toBeLessThanOrEqual(panelBox.x + panelBox.width + 1);

  const tableMinWidth = await panel
    .locator("table")
    .evaluate((element) => Number.parseFloat(getComputedStyle(element).minWidth));
  expect(tableMinWidth).toBeLessThanOrEqual(672);

  await panel.screenshot({ path: testInfo.outputPath("auditions-narrow-desktop.png") });
});
