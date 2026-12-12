import { expect, test, type Route } from "@playwright/test";
import { setAppTheme } from "./fixtures/session";

const requestId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const eventId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const musicId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const profileId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

const session = {
  session: {
    activeOrganizationId: null,
    createdAt: "2026-07-20T20:00:00.000Z",
    expiresAt: "2026-07-27T20:00:00.000Z",
    id: "session-setlist",
    ipAddress: "192.0.2.30",
    token: "setlist-token-not-displayed",
    updatedAt: "2026-07-20T20:00:00.000Z",
    userAgent: "Chromium browser",
    userId: "user-setlist-admin",
  },
  user: {
    createdAt: "2026-07-20T19:00:00.000Z",
    email: "setlist.admin@example.test",
    emailVerified: true,
    id: "user-setlist-admin",
    image: null,
    name: "Set-list Admin",
    twoFactorEnabled: false,
    updatedAt: "2026-07-20T19:00:00.000Z",
  },
};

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
          name: "Set-list Choir",
          organizationId: "org-setlist",
          profileId: null,
          role: "administrator",
          slug: "setlist",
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
        { enabled: true, id: "events" },
        { enabled: true, id: "people" },
        { enabled: true, id: "programs" },
      ],
    },
    "/api/organization/auth-status": {
      mfaRequired: false,
      mfaVerifiedUntil: null,
      organizationId: "org-setlist",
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
      organizationId: "org-setlist",
      organizationName: "Set-list Choir",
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

async function handleDataRoute(
  route: Route,
  eventRef: { value: Record<string, unknown> },
): Promise<boolean> {
  const url = new URL(route.request().url());
  const method = route.request().method();
  if (
    url.pathname === "/api/organization/events" ||
    url.pathname === `/api/organization/events/${eventId}`
  ) {
    if (method === "PUT") {
      const body: unknown = route.request().postDataJSON();
      const updates =
        typeof body === "object" && body !== null ? Object.fromEntries(Object.entries(body)) : {};
      eventRef.value = { ...eventRef.value, ...updates, updatedAt: "2026-07-20T20:30:00.000Z" };
      await fulfillJson(route, eventRef.value);
      return true;
    }
    await fulfillJson(route, { events: [eventRef.value], requestId });
    return true;
  }
  if (url.pathname === "/api/organization/calendar-settings") {
    await fulfillJson(route, { requestId, timezone: "America/New_York" });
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
          notes: "Announce the arranger before this piece.",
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
          displayName: "Browser Singer",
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
  if (url.pathname === "/api/organization/venues") {
    await fulfillJson(route, {
      requestId,
      venues: [],
    });
    return true;
  }
  return false;
}

test("orders, copies, prints, and saves a set list on desktop and mobile", async ({ page }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const eventRef: { value: Record<string, unknown> } = {
    value: {
      advancePriceCents: 0,
      callTime: "18:00",
      dayOfPriceCents: 0,
      details: "",
      doorsOpenTime: "",
      durationMinutes: 120,
      id: eventId,
      isTicketingEnabled: false,
      location: "Main Hall",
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
      setListApproved: false,
      startsAt: "2026-08-20T23:00:00.000Z",
      ticketCapacity: null,
      title: "Browser Performance",
      type: "Performance",
      venueId: null,
      createdAt: "2026-07-20T20:00:00.000Z",
      updatedAt: "2026-07-20T20:00:00.000Z",
    },
  };
  await page.route("**/api/**", async (route) => {
    if (await handleShellRoute(route)) return;
    if (await handleDataRoute(route, eventRef)) return;
    await fulfillJson(route, { requestId });
  });

  await page.goto("/admin/setlists");
  await expect(page.getByRole("heading", { name: "Set lists" })).toBeVisible();
  await expect(page.locator(".set-list-item").first()).toContainText("Opening Song");
  await expect(
    page.getByRole("button", { name: /Move (Opening Song|Finale) (up|down)/ }),
  ).toHaveCount(0);
  const firstReorderHandle = page.locator(".set-list-drag-handle").first();
  await firstReorderHandle.focus();
  await page.keyboard.press("Space");
  await expect(firstReorderHandle).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".set-list-item").first()).toContainText("Finale");
  await page.keyboard.press("Space");
  await expect(
    page.getByText("Opening Song dropped at position 2.", { exact: true }),
  ).toBeVisible();
  const movedFirstReorderHandle = page.locator(".set-list-drag-handle").first();
  await movedFirstReorderHandle.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.locator(".set-list-item").first()).toContainText("Opening Song");
  await expect(page.locator(".set-list-item").nth(1)).toContainText("Finale");
  await page.getByRole("button", { name: "Print & Copy" }).click();
  await page.getByRole("button", { name: "Copy Plain Text" }).click();
  await expect(page.getByText("Set list copied as text.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Close" }).first().click();
  await page.getByRole("button", { name: "Save now" }).click();
  await expect(page.getByText("Set list saved.", { exact: true })).toBeVisible();

  const darkSurface = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue("--color-surface"),
  );
  await setAppTheme(page, "light");
  const lightSurface = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue("--color-surface"),
  );
  expect(lightSurface).not.toBe(darkSurface);

  await page.setViewportSize({ width: 1100, height: 871 });
  await page.reload();
  await expect(page.getByRole("heading", { name: "Set lists" })).toBeVisible();
  const setListLayoutAudit = await page.locator(".set-list-section").evaluate((section) => {
    const sectionRight = section.getBoundingClientRect().right;
    return [...section.querySelectorAll("*")]
      .filter((element) => element.getBoundingClientRect().right > sectionRight + 1)
      .map((element) => element.className);
  });
  expect(setListLayoutAudit).toEqual([]);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.getByRole("heading", { name: "Set lists" })).toBeVisible();
  await expect(page.locator(".set-list-drag-handle").first()).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Move (Opening Song|Finale) (up|down)/ }),
  ).toHaveCount(0);
});

test("shows music library notes on the set list only when the announcer toggle is on", async ({
  page,
}) => {
  const eventRef: { value: Record<string, unknown> } = {
    value: {
      advancePriceCents: 0,
      callTime: "",
      dayOfPriceCents: 0,
      details: "",
      doorsOpenTime: "",
      durationMinutes: null,
      id: eventId,
      isTicketingEnabled: false,
      location: "Main Hall",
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
      ],
      setListApproved: false,
      startsAt: "2026-08-20T23:00:00.000Z",
      ticketCapacity: null,
      title: "Browser Performance",
      type: "Performance",
      venueId: null,
      createdAt: "2026-07-20T20:00:00.000Z",
      updatedAt: "2026-07-20T20:00:00.000Z",
    },
  };
  await page.route("**/api/**", async (route) => {
    if (await handleShellRoute(route)) return;
    if (await handleDataRoute(route, eventRef)) return;
    await fulfillJson(route, { requestId });
  });

  await page.goto("/admin/setlists");
  await expect(page.locator(".set-list-item").first()).toContainText("Opening Song");

  // Notes stay hidden until the announcer toggle is enabled.
  await expect(page.locator(".set-list-item-notes")).toHaveCount(0);
  await page.getByRole("checkbox", { name: /Show announcer notes/i }).check();
  await expect(page.locator(".set-list-item-notes")).toHaveText(
    "Announce the arranger before this piece.",
  );

  // The printable preview carries the same notes (the hidden print sheet is
  // also mounted, so scope to the dialog).
  await page.getByRole("button", { name: "Print & Copy" }).click();
  const printDialog = page.getByRole("dialog", { name: "Printable Set List" });
  await expect(printDialog.locator(".set-list-preview__note")).toContainText(
    "Announce the arranger before this piece.",
  );
  await printDialog.locator(".dialog__actions").getByRole("button", { name: "Close" }).click();

  await page.getByRole("checkbox", { name: /Show announcer notes/i }).uncheck();
  await expect(page.locator(".set-list-item-notes")).toHaveCount(0);
});

test("updates between-song transition time, reflects in timing breakdown, end time, and copy summary", async ({
  page,
}, testInfo) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const eventRef: { value: Record<string, unknown> } = {
    value: {
      advancePriceCents: 0,
      callTime: "18:00",
      dayOfPriceCents: 0,
      details: "",
      doorsOpenTime: "",
      durationMinutes: 10,
      id: eventId,
      isTicketingEnabled: false,
      location: "Main Hall",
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
      setListApproved: false,
      setListDefaultTransitionSeconds: 0,
      startsAt: "2026-08-20T20:00:00.000Z",
      ticketCapacity: null,
      title: "Browser Performance",
      type: "Performance",
      venueId: null,
      createdAt: "2026-07-20T20:00:00.000Z",
      updatedAt: "2026-07-20T20:00:00.000Z",
    },
  };
  await page.route("**/api/**", async (route) => {
    if (await handleShellRoute(route)) return;
    if (await handleDataRoute(route, eventRef)) return;
    await fulfillJson(route, { requestId });
  });

  await page.goto("/admin/setlists");
  await expect(page.getByRole("heading", { name: "Set lists" })).toBeVisible();

  // Songs duration: 2 pieces of 180s = 360s = 6:00. Transition is 0 so between-song is hidden.
  await expect(page.locator(".set-list-summary")).toContainText("Songs 6:00");
  await expect(page.locator(".set-list-summary")).not.toContainText("Between-song time");
  await expect(page.locator(".set-list-summary")).toContainText("Estimated runtime 6:00");
  await expect(page.locator(".set-list-summary")).toContainText("Scheduled duration 10:00");
  await expect(page.locator(".set-list-summary")).toContainText("Remaining time 4:00");

  // Update default transition time to 45 seconds.
  const transitionInput = page.locator("#set-list-transition-seconds");
  await expect(transitionInput).toHaveAccessibleDescription(
    "Transition time applies between songs, except within a work or around custom entries.",
  );
  await expect(page.locator(".set-list-toolbar details")).toHaveCount(0);
  await expect(transitionInput).toHaveValue("0");
  await transitionInput.fill("45");

  // Summary breakdown should now show Between-song time: 1 transition * 45s = 0:45
  // Total estimated runtime: 6:45
  await expect(page.locator(".set-list-summary__transition-label + dd")).toHaveText("0:45");
  await expect(page.locator(".set-list-summary")).toContainText("1 transition × 45 sec");
  await expect(page.locator(".set-list-summary")).toContainText("Estimated runtime 6:45");
  await expect(page.locator(".set-list-summary")).toContainText("Remaining time 3:15");

  const summary = page.locator(".set-list-summary");
  await expect(summary.getByRole("region", { name: "Set list summary" })).toBeVisible();
  await expect(summary.getByRole("region", { name: "Set list timing" })).toBeVisible();
  const originalViewport = page.viewportSize();
  for (const width of [1920, 1280, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    for (const theme of ["light", "dark"]) {
      await page.evaluate((value) => {
        document.documentElement.setAttribute("data-theme", value);
      }, theme);
      await expect
        .poll(() => summary.evaluate((element) => element.scrollWidth <= element.clientWidth))
        .toBe(true);
      for (const group of [".set-list-summary__breakdown", ".set-list-summary__timing"]) {
        // Every metric shares a label column and a value edge at all viewport sizes.
        const edges = await summary
          .locator(`${group} > div > dd:first-of-type`)
          .evaluateAll((values) => values.map((value) => value.getBoundingClientRect().right));
        expect(Math.max(...edges) - Math.min(...edges)).toBeLessThanOrEqual(1);
        const rows = await summary.locator(`${group} > div`).evaluateAll((elements) =>
          elements.map((element) => {
            const label = element.querySelector("dt")?.getBoundingClientRect();
            const value = element.querySelector("dd")?.getBoundingClientRect();
            return (
              label &&
              value &&
              label.right < value.left &&
              label.top < value.bottom &&
              value.top < label.bottom
            );
          }),
        );
        expect(rows.every(Boolean)).toBe(true);
      }
      const transitionHelp = page.locator("#set-list-transition-help");
      if (width >= 1280) {
        const fitsOneLine = await transitionHelp.evaluate(
          (element) =>
            element.getBoundingClientRect().height <=
            Number.parseFloat(getComputedStyle(element).lineHeight) + 1,
        );
        expect(fitsOneLine).toBe(true);
      }
      await testInfo.attach(`set-list-toolbar-${theme}-${String(width)}`, {
        body: await page.locator(".set-list-toolbar").screenshot({
          path: testInfo.outputPath(`set-list-toolbar-${theme}-${String(width)}.png`),
        }),
        contentType: "image/png",
      });
      await testInfo.attach(`runtime-summary-${theme}-${String(width)}`, {
        body: await summary.screenshot({
          path: testInfo.outputPath(`runtime-summary-${theme}-${String(width)}.png`),
        }),
        contentType: "image/png",
      });
    }
  }
  if (originalViewport) await page.setViewportSize(originalViewport);

  // Insert a custom entry after Opening Song (between the two songs)
  await page.getByRole("button", { name: "Insert item after 1. Opening Song" }).click();
  await page.getByRole("menuitem", { name: "Custom entry", exact: true }).click();
  const editDialog = page.getByRole("dialog", { name: "Insert custom entry" });
  await editDialog.getByRole("button", { name: "Insert entry" }).click();

  // Now the items are: Opening Song (song), Intermission (custom), Finale (song).
  // No two songs are directly adjacent, so automatic between-song time drops to 0 and hides!
  await expect(page.locator(".set-list-summary")).not.toContainText("Between-song time");

  // Intermission has no duration set, so missing duration warning is displayed.
  await expect(page.locator(".set-list-duration-warning")).toContainText(
    "1 Custom entry has no duration and is not included in the estimated runtime.",
  );

  // Check Print & Copy dialog
  await page.getByRole("button", { name: "Print & Copy" }).click();
  const printDialog = page.getByRole("dialog", { name: "Printable Set List" });
  await expect(printDialog.locator(".set-list-preview__timing")).toContainText(
    "Estimated runtime: 6:00",
  );
  await expect(printDialog.locator(".set-list-preview__timing")).toContainText(
    "Default between-song time: 0:45",
  );
  await printDialog.locator(".dialog__actions").getByRole("button", { name: "Close" }).click();

  // Save now and verify persistence
  await page.getByRole("button", { name: "Save now" }).click();
  await expect(page.getByText("Set list saved.", { exact: true })).toBeVisible();
  expect(eventRef.value.setListDefaultTransitionSeconds).toBe(45);
});

test("shows recording coverage and plays inline audio previews in set list builder", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const playingMedia = new WeakSet<HTMLMediaElement>();
    Object.defineProperty(HTMLMediaElement.prototype, "duration", {
      configurable: true,
      get() {
        return 180;
      },
    });
    Object.defineProperty(HTMLMediaElement.prototype, "paused", {
      configurable: true,
      get(this: HTMLMediaElement) {
        return !playingMedia.has(this);
      },
    });
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      playingMedia.add(this);
      this.dispatchEvent(new Event("loadedmetadata"));
      this.dispatchEvent(new Event("canplay"));
      this.dispatchEvent(new Event("play"));
      this.dispatchEvent(new Event("playing"));
      return Promise.resolve();
    };
    HTMLMediaElement.prototype.pause = function (this: HTMLMediaElement) {
      playingMedia.delete(this);
      this.dispatchEvent(new Event("pause"));
    };
  });

  const piece1Id = "11111111-1111-4111-8111-111111111111";
  const piece2Id = "22222222-2222-4222-8222-222222222222";
  const piece3Id = "33333333-3333-4333-8333-333333333333";
  const trackFileId1 = "44444444-4444-4444-8444-444444444444";
  const trackFileId2 = "55555555-5555-4555-8555-555555555555";

  const eventRef = {
    value: {
      advancePriceCents: 0,
      callTime: "",
      dayOfPriceCents: 0,
      details: "",
      doorsOpenTime: "",
      durationMinutes: 10,
      id: eventId,
      isTicketingEnabled: false,
      location: "Main Sanctuary",
      parentPerformanceId: null,
      publicDetails: "",
      publicGraphicFileId: null,
      publishOnWebsite: false,
      rsvpDeadlineDate: null,
      rsvpFollowUpLeadHours: null,
      rsvpFollowUpMode: "inherit",
      setList: [
        { id: "item-1", pieceId: piece1Id, title: "Carol of the Bells", type: "song" },
        { id: "item-2", title: "Intermission", type: "intermission" },
        { id: "item-3", pieceId: piece2Id, title: "Silent Night", type: "song" },
        { id: "item-4", pieceId: piece3Id, title: "O Holy Night", type: "song" },
      ],
      setListApproved: true,
      setListDefaultTransitionSeconds: 0,
      startsAt: "2026-07-20T20:00:00.000Z",
      ticketCapacity: null,
      title: "Holiday Concert",
      type: "Performance",
      venueId: null,
      createdAt: "2026-07-20T20:00:00.000Z",
      updatedAt: "2026-07-20T20:00:00.000Z",
    },
  };

  await page.route("**/api/**", async (route) => {
    if (await handleShellRoute(route)) return;
    const url = new URL(route.request().url());
    if (url.pathname === "/api/organization/calendar-settings") {
      await fulfillJson(route, { requestId, timezone: "America/New_York" });
      return true;
    }
    if (url.pathname === "/api/organization/music") {
      await fulfillJson(route, {
        pieces: [
          {
            arranger: "",
            catalogId: "",
            composer: "Leontovych",
            copies: null,
            createdAt: "2026-07-20T20:00:00.000Z",
            durationSeconds: 180,
            genres: [],
            id: piece1Id,
            lastPerformedAt: null,
            notes: "",
            parentId: null,
            performanceCount: 1,
            purchaseDate: null,
            sectionBuckets: [],
            title: "Carol of the Bells",
            trackFileIds: { tutti: trackFileId1 },
            updatedAt: "2026-07-20T20:00:00.000Z",
          },
          {
            arranger: "",
            catalogId: "",
            composer: "Gruber",
            copies: null,
            createdAt: "2026-07-20T20:00:00.000Z",
            durationSeconds: 180,
            genres: [],
            id: piece2Id,
            lastPerformedAt: null,
            notes: "",
            parentId: null,
            performanceCount: 1,
            purchaseDate: null,
            sectionBuckets: [],
            title: "Silent Night",
            trackFileIds: {},
            updatedAt: "2026-07-20T20:00:00.000Z",
          },
          {
            arranger: "",
            catalogId: "",
            composer: "Adam",
            copies: null,
            createdAt: "2026-07-20T20:00:00.000Z",
            durationSeconds: 240,
            genres: [],
            id: piece3Id,
            lastPerformedAt: null,
            notes: "",
            parentId: null,
            performanceCount: 1,
            purchaseDate: null,
            sectionBuckets: [],
            title: "O Holy Night",
            trackFileIds: { tenor: trackFileId2 },
            updatedAt: "2026-07-20T20:00:00.000Z",
          },
        ],
        requestId,
      });
      return;
    }
    if (url.pathname.startsWith("/api/organization/files/")) {
      await route.fulfill({
        body: Buffer.from("mock-audio"),
        contentType: "audio/mpeg",
        status: 200,
      });
      return;
    }
    if (await handleDataRoute(route, eventRef)) return;
    await fulfillJson(route, { requestId });
  });

  await page.goto("/admin/setlists");
  await expect(page.getByRole("heading", { name: "Set lists" })).toBeVisible();

  // Item count and recording coverage share one row; custom entries are excluded from coverage.
  await expect(page.locator(".set-list-summary__breakdown")).toContainText("2/3 recorded");
  await expect(page.locator(".set-list-summary__counts")).toContainText("2/3 recorded · 1 missing");
  await expect(
    page.locator(".set-list-summary dt").filter({ hasText: /^Recordings$/ }),
  ).toHaveCount(0);

  // Row 1 (Carol of the Bells) has Tutti recording player and practice link, but no redundant summary status text
  const item1 = page.locator(".set-list-item").first();
  await expect(item1).toContainText("Carol of the Bells");
  await expect(item1).not.toContainText("Recording: Tutti");
  const playButton1 = item1.getByRole("button", {
    name: "Play Tutti recording for Carol of the Bells",
  });
  await expect(playButton1).toBeVisible();
  await expect(item1.getByRole("link", { name: "Open practice" })).toBeVisible();

  // Row 2 (Intermission) is a custom entry - no recording status or playback controls
  const item2 = page.locator(".set-list-item").nth(1);
  await expect(item2).toContainText("Custom entry");
  await expect(item2).not.toContainText("Recording");
  await expect(item2).not.toContainText("No recording");
  await expect(item2.getByRole("button", { name: /Play/ })).not.toBeVisible();

  // Row 3 (Silent Night) has no recording - no playback controls or summary status text
  const item3 = page.locator(".set-list-item").nth(2);
  await expect(item3).toContainText("Silent Night");
  await expect(item3).not.toContainText("No recording");
  await expect(item3.getByRole("button", { name: /Play/ })).not.toBeVisible();

  // Row 4 (O Holy Night) has Tenor fallback recording player, but no redundant summary status text
  const item4 = page.locator(".set-list-item").nth(3);
  await expect(item4).toContainText("O Holy Night");
  await expect(item4).not.toContainText("Recording: Tenor");
  const playButton4 = item4.getByRole("button", {
    name: "Play Tenor recording for O Holy Night",
  });
  await expect(playButton4).toBeVisible();

  // Click Play on row 1 - plays inline without navigating away
  await playButton1.click();
  await expect(
    item1.getByRole("button", { name: "Pause Tutti recording for Carol of the Bells" }),
  ).toBeVisible();
  expect(page.url()).toContain("/admin/setlists");

  // Click Play on row 4 - plays row 4 and stops row 1
  await playButton4.click();
  await expect(
    item4.getByRole("button", { name: "Pause Tenor recording for O Holy Night" }),
  ).toBeVisible();
  await expect(
    item1.getByRole("button", { name: /(Play|Resume) Tutti recording for Carol of the Bells/ }),
  ).toBeVisible();
  await expect(item1.getByRole("button", { name: /Pause Tutti/ })).not.toBeVisible();
});

test("keeps song rows compact while insert zones stay usable", async ({ page }, testInfo) => {
  const denseSetList = Array.from({ length: 20 }, (_, index) => ({
    composer: `Composer ${String(index + 1)}`,
    id: `dense-item-${String(index + 1)}`,
    pieceId: musicId,
    title:
      index === 4
        ? "A Deliberately Long Song Title That Wraps Across Lines for Layout Coverage"
        : `Song ${String(index + 1)}`,
    type: "song",
  }));
  const eventRef: { value: Record<string, unknown> } = {
    value: {
      advancePriceCents: 0,
      callTime: "18:00",
      dayOfPriceCents: 0,
      details: "",
      doorsOpenTime: "",
      durationMinutes: 120,
      id: eventId,
      isTicketingEnabled: false,
      location: "Main Hall",
      parentPerformanceId: null,
      publicDetails: "",
      publicGraphicFileId: null,
      publishOnWebsite: false,
      setList: denseSetList,
      setListApproved: false,
      startsAt: "2026-08-20T23:00:00.000Z",
      ticketCapacity: null,
      title: "Browser Performance",
      type: "Performance",
      venueId: null,
      createdAt: "2026-07-20T20:00:00.000Z",
      updatedAt: "2026-07-20T20:00:00.000Z",
    },
  };
  await page.route("**/api/**", async (route) => {
    if (await handleShellRoute(route)) return;
    if (new URL(route.request().url()).pathname === "/api/organization/music") {
      await fulfillJson(route, {
        requestId,
        pieces: Array.from({ length: 60 }, (_, index) => ({
          id: index === 0 ? musicId : `cccccccc-cccc-4ccc-8ccc-${String(index).padStart(12, "0")}`,
          title:
            index === 0
              ? "Opening Song"
              : `A Holiday Road of Carols with a deliberately long title ${String(index)}`,
          composer: "Composer A with a long credit that wraps on narrow screens",
          arranger: "Greg Gilpin with another long arranger credit",
          createdAt: "2026-07-20T20:00:00.000Z",
          updatedAt: "2026-07-20T20:00:00.000Z",
          catalogId: "",
          copies: null,
          durationSeconds: 203,
          genres: [],
          lastPerformedAt: null,
          notes: "",
          parentId: null,
          performanceCount: 0,
          purchaseDate: null,
          sectionBuckets: [],
          trackFileIds: {},
        })),
      });
      return;
    }
    if (await handleDataRoute(route, eventRef)) return;
    await fulfillJson(route, { requestId });
  });

  await page.setViewportSize({ height: 1000, width: 1280 });
  await page.goto("/admin/setlists");
  await expect(page.getByRole("heading", { name: "Set lists" })).toBeVisible();
  await expect(page.locator(".set-list-item")).toHaveCount(20);
  await expect(page.locator(".set-list-insert-zone")).toHaveCount(20);

  const metrics = await page
    .locator(".set-list-item")
    .first()
    .evaluate((item) => {
      const rootFont = Number.parseFloat(
        getComputedStyle(document.documentElement).fontSize.replace("px", ""),
      );
      const token = getComputedStyle(document.documentElement)
        .getPropertyValue("--font-size-md")
        .trim();
      const list = item.closest(".set-list-items");
      const title = item.querySelector(".set-list-item-title strong");
      const summary = item.querySelector(".set-list-item-summary");
      const heading = item.querySelector<HTMLElement>(".set-list-item-heading");
      const itemStyle = getComputedStyle(item);
      return {
        expectedSummaryFont: `${String(Number.parseFloat(token) * rootFont)}px`,
        headingMarginBottom: heading ? getComputedStyle(heading).marginBottom : null,
        itemHeight: item.getBoundingClientRect().height,
        itemPaddingTop: itemStyle.paddingTop,
        listFont: list ? getComputedStyle(list).fontSize : null,
        summaryFont: summary ? getComputedStyle(summary).fontSize : null,
        titleFont: title ? getComputedStyle(title).fontSize : null,
      };
    });
  // Inside-card density: 8px block padding with a 6px heading gap, while text
  // keeps its inherited sizes (title at the list base size, summary at the
  // --font-size-md token).
  expect(metrics.itemPaddingTop).toBe("8px");
  expect(metrics.headingMarginBottom).toBe("6px");
  expect(metrics.titleFont).toBe(metrics.listFont);
  expect(metrics.summaryFont).toBe(metrics.expectedSummaryFont);
  expect(metrics.itemHeight).toBeLessThan(110);

  const zoneMetrics = await page
    .locator(".set-list-insert-zone")
    .first()
    .evaluate((zone) => {
      const button = zone.querySelector("button");
      return {
        buttonHeight: button?.getBoundingClientRect().height ?? 0,
        zoneHeight: zone.getBoundingClientRect().height,
      };
    });
  expect(zoneMetrics.zoneHeight).toBeLessThanOrEqual(24);
  expect(zoneMetrics.buttonHeight).toBeGreaterThanOrEqual(16);

  // Hover reveals the insert action without shifting any card.
  const firstZone = page.locator(".set-list-insert-zone").first();
  await firstZone.scrollIntoViewIfNeeded();
  const topsBefore = await page
    .locator(".set-list-item")
    .evaluateAll((items) => items.map((item) => item.getBoundingClientRect().top));
  await firstZone.getByRole("button").hover();
  await expect(
    firstZone.getByRole("button", { name: "Insert item after 1. Song 1" }),
  ).toBeVisible();
  const topsAfter = await page
    .locator(".set-list-item")
    .evaluateAll((items) => items.map((item) => item.getBoundingClientRect().top));
  expect(topsAfter).toEqual(topsBefore);

  await firstZone.getByRole("button").click();
  await page.getByRole("menuitem", { name: "Song from music library" }).click();
  const libraryDialog = page.getByRole("dialog", { name: "Insert song" });
  await expect(libraryDialog).toContainText("After Song 1");
  await expect(libraryDialog.getByRole("button", { name: "Insert song" })).toBeDisabled();
  await libraryDialog.getByRole("searchbox").fill("no matching piece");
  await expect(libraryDialog).toContainText("No matching music pieces.");
  await libraryDialog.getByRole("searchbox").fill("Composer A");
  await libraryDialog.getByRole("radio").first().check();
  for (const theme of ["light", "dark"]) {
    await page.evaluate((value) => {
      document.documentElement.setAttribute("data-theme", value);
    }, theme);
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const geometry = await libraryDialog.locator(".set-list-insert-results").evaluate((list) => {
        const rows = Array.from(list.querySelectorAll("label"));
        return rows.every((row, index) => {
          const rect = row.getBoundingClientRect();
          const content = row.querySelector(".choice-field__content")?.getBoundingClientRect();
          const next = rows[index + 1]?.getBoundingClientRect();
          return (
            content !== undefined &&
            content.bottom <= rect.bottom + 1 &&
            content.right <= rect.right + 1 &&
            (!next || rect.bottom <= next.top)
          );
        });
      });
      expect(geometry).toBe(true);
    }
    await testInfo.attach(`insert-song-${theme}`, {
      body: await libraryDialog.screenshot({
        path: testInfo.outputPath(`insert-song-${theme}.png`),
      }),
      contentType: "image/png",
    });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(libraryDialog).toBeInViewport();
  await expect(libraryDialog.getByRole("button", { name: "Insert song" })).toBeInViewport();
  await testInfo.attach("insert-song-narrow", {
    body: await page.screenshot({ path: testInfo.outputPath("insert-song-narrow.png") }),
    contentType: "image/png",
  });
  await page.setViewportSize({ width: 1280, height: 1000 });
  await libraryDialog.getByRole("button", { name: "Insert song" }).click();
  await expect(libraryDialog.getByRole("alert")).toContainText("already in this set list");
  await libraryDialog.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Discard changes", exact: true }).click();
  await expect(firstZone.getByRole("button")).toBeFocused();
  await expect(page.locator(".set-list-item")).toHaveCount(20);

  // The entry form is a draft until submitted.
  await firstZone.getByRole("button", { name: "Insert item after 1. Song 1" }).click();
  await page.getByRole("menuitem", { name: "Custom entry", exact: true }).click();
  await expect(page.locator(".set-list-item")).toHaveCount(20);
  await testInfo.attach("insert-custom-entry", {
    body: await page
      .getByRole("dialog", { name: "Insert custom entry" })
      .screenshot({ path: testInfo.outputPath("insert-custom-entry.png") }),
    contentType: "image/png",
  });
  await page
    .getByRole("dialog", { name: "Insert custom entry" })
    .getByRole("button", { name: "Insert entry" })
    .click();
  await expect(page.locator(".set-list-item")).toHaveCount(21);
  await expect(page.locator(".set-list-item").nth(1)).toContainText("Intermission");
  await expect(firstZone.getByRole("button")).toBeFocused();

  // Keyboard focus reaches the next boundary and Enter inserts there.
  const secondZoneButton = page
    .locator(".set-list-insert-zone")
    .nth(1)
    .getByRole("button", { name: "Insert item after Intermission" });
  await secondZoneButton.focus();
  await expect(secondZoneButton).toBeFocused();
  await expect(secondZoneButton).toBeVisible();
  await page.keyboard.press("Enter");
  await page.getByRole("menuitem", { name: "Custom entry", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Insert custom entry" })
    .getByRole("button", { name: "Insert entry" })
    .click();
  await expect(page.locator(".set-list-item")).toHaveCount(22);
  await expect(page.locator(".set-list-item").nth(2)).toContainText("Intermission");
  await expect(secondZoneButton).toBeFocused();

  // Touch-style tap on a zone inserts without hover.
  await page.setViewportSize({ height: 844, width: 390 });
  await page.locator(".set-list-insert-zone").first().getByRole("button").click();
  await page.getByRole("menuitem", { name: "Custom entry", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Insert custom entry" })
    .getByRole("button", { name: "Insert entry" })
    .click();
  await expect(page.locator(".set-list-item")).toHaveCount(23);

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(overflow).toBe(false);
});

test("creates and edits Quick cues, omits them from print and copy, and uses date-first event options", async ({
  page,
}) => {
  const eventRef: { value: Record<string, unknown> } = {
    value: {
      advancePriceCents: 0,
      callTime: "18:00",
      dayOfPriceCents: 0,
      details: "",
      doorsOpenTime: "",
      durationMinutes: 120,
      id: eventId,
      isTicketingEnabled: false,
      location: "Main Hall",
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
        { composer: "Composer B", duration: "3:00", id: "item-b", title: "Finale", type: "song" },
      ],
      setListApproved: false,
      startsAt: "2026-12-13T19:00:00.000Z",
      ticketCapacity: null,
      title: "Holiday Stroll",
      type: "Performance",
      venueId: null,
      createdAt: "2026-07-20T20:00:00.000Z",
      updatedAt: "2026-07-20T20:00:00.000Z",
    },
  };
  await page.route("**/api/**", async (route) => {
    if (await handleShellRoute(route)) return;
    if (await handleDataRoute(route, eventRef)) return;
    await fulfillJson(route, { requestId });
  });

  await page.setViewportSize({ height: 1000, width: 1280 });
  await page.goto("/admin/setlists");
  await expect(page.getByRole("heading", { name: "Set lists" })).toBeVisible();

  // 1. Event selector formats date-first: "Dec 13, 2026 · Holiday Stroll"
  const selectOption = page.locator('select option[value="' + eventId + '"]').first();
  await expect(selectOption).toContainText("Dec 13, 2026 · Holiday Stroll");

  // Insert between songs, leaving the final song available for another cue after it.
  const insertAfterOpening = page.getByRole("button", {
    name: "Insert item after 1. Opening Song",
    exact: true,
  });
  await insertAfterOpening.focus();
  await insertAfterOpening.press("Enter");
  await page.getByRole("menuitem", { name: "Custom entry", exact: true }).click();
  const editDialog = page.getByRole("dialog", { name: "Insert custom entry" });
  await expect(editDialog).toBeVisible();

  // Timed cue is default
  const timedRadio = editDialog.getByRole("radio", { name: "Timed cue" });
  const quickRadio = editDialog.getByRole("radio", { name: "Quick cue" });
  await expect(timedRadio).toBeChecked();
  await expect(editDialog.getByLabel("Duration")).toBeVisible();

  // Switch to Quick cue: duration input disappears, instruction input appears
  await quickRadio.check();
  await expect(quickRadio).toBeChecked();
  await expect(editDialog.getByLabel("Duration")).toHaveCount(0);
  await expect(editDialog.getByLabel("Instruction (optional)")).toBeVisible();

  // Fill in Quick cue fields
  await editDialog.getByLabel("Title").fill("Director Welcome");
  await editDialog
    .getByLabel("Instruction (optional)")
    .fill("Welcome guests and introduce guest soloist");
  await editDialog.getByRole("button", { name: "Insert entry" }).click();
  await expect(editDialog).not.toBeVisible();

  // 3. Verify compact Quick cue row in list
  const quickCueRow = page.locator(".set-list-item--quick-cue");
  await expect(quickCueRow).toBeVisible();
  await expect(quickCueRow).toContainText("Director Welcome");
  await expect(quickCueRow).toContainText("Quick cue");
  await expect(quickCueRow).toContainText("Welcome guests and introduce guest soloist");
  await expect(quickCueRow.locator(".set-list-item-duration")).toHaveText("0:00");
  await page
    .getByRole("button", { name: "Insert item after 1. Opening Song", exact: true })
    .click();
  await expect(page.getByRole("menuitem", { name: "Custom entry", exact: true })).toBeDisabled();
  await expect(page.getByRole("menuitem", { name: "Song from music library" })).toBeEnabled();
  await page.keyboard.press("Escape");

  // Verify Quick cue row height is compact (~40-48px)
  const cueHeight = await quickCueRow.evaluate((el) => el.getBoundingClientRect().height);
  expect(cueHeight).toBeLessThan(60);

  // Quick cue does not produce missing duration warning
  await expect(page.locator(".set-list-duration-warning")).toHaveCount(0);

  // Summary breakdown displays Quick cues count
  await expect(page.locator(".set-list-summary__breakdown")).toContainText("Quick cues 1");

  // 4. Edit Quick cue
  await quickCueRow.getByRole("button", { name: "Edit" }).click();
  const existingItemDialog = page.getByRole("dialog", { name: "Edit set-list item" });
  await expect(existingItemDialog).toBeVisible();
  await expect(existingItemDialog.getByRole("radio", { name: "Quick cue" })).toBeChecked();
  await expect(existingItemDialog.getByLabel("Duration")).toHaveCount(0);
  await expect(existingItemDialog.getByLabel("Instruction (optional)")).toHaveValue(
    "Welcome guests and introduce guest soloist",
  );

  // Update instruction
  await existingItemDialog
    .getByLabel("Instruction (optional)")
    .fill("Updated: Welcome guests and announce intermission");
  await existingItemDialog.getByRole("button", { name: "Save item" }).click();
  await expect(existingItemDialog).not.toBeVisible();

  await expect(quickCueRow).toContainText("Updated: Welcome guests and announce intermission");

  // Actions after a cue must still address the original song index.
  const finale = page
    .getByRole("list", { name: "Ordered set-list items" })
    .getByRole("listitem")
    .filter({ hasText: "Finale" });
  await finale.getByRole("button", { name: "Set list details" }).click();
  await expect(existingItemDialog.getByLabel("Title")).toHaveValue("Finale");
  await page.keyboard.press("Escape");
  await expect(existingItemDialog).not.toBeVisible();

  // 5. Test CustomItemDialog (via "+ Add new song" -> change type to Custom entry)
  await page.getByRole("button", { name: "+ Add new song" }).click();
  const customDialog = page.getByRole("dialog", { name: "Add custom item" });
  await expect(customDialog).toBeVisible();
  await customDialog.getByLabel("Type").selectOption("intermission");
  await expect(customDialog.getByRole("radio", { name: "Timed cue" })).toBeChecked();
  await customDialog.getByRole("radio", { name: "Quick cue" }).check();
  await expect(customDialog.getByLabel("Duration")).toHaveCount(0);
  await expect(customDialog.getByLabel("Instruction (optional)")).toBeVisible();
  await customDialog.getByLabel("Title").fill("Closing Cue");
  await customDialog.getByLabel("Instruction (optional)").fill("Direct applause to choir");
  await customDialog.getByRole("button", { name: "Add item" }).click();
  await expect(customDialog).not.toBeVisible();

  // Summary breakdown displays Quick cues count of 2
  await expect(page.locator(".set-list-summary__breakdown")).toContainText("Quick cues 2");

  // Quick Cues suppress announcement time but are omitted from program output.
  await page.getByRole("button", { name: "Print & Copy" }).click();
  const printDialog = page.getByRole("dialog", { name: "Printable Set List" });
  await expect(printDialog).toBeVisible();
  await expect(printDialog).not.toContainText("Director Welcome");
  await expect(printDialog).not.toContainText("Closing Cue");
  await expect(printDialog).not.toContainText("Updated: Welcome guests and announce intermission");
  await expect(printDialog).not.toContainText("Direct applause to choir");
  await expect(printDialog).toContainText("Opening Song");
  await expect(printDialog).toContainText("Finale");
  await printDialog.getByRole("button", { name: "Copy Plain Text" }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain("Opening Song");
  expect(copied).toContain("Finale");
  expect(copied).not.toContain("Director Welcome");
  expect(copied).not.toContain("Closing Cue");
  expect(copied).not.toContain("Updated: Welcome guests and announce intermission");
  expect(copied).not.toContain("Direct applause to choir");
  await page.keyboard.press("Escape");
  await expect(printDialog).not.toBeVisible();
});
