import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import type { SingerEvent } from "@choir/contracts";
import { installOrganizationApi } from "./fixtures/apiMocks";
import { fulfillJson } from "./fixtures/session";
import { buildSingerDashboardResponse } from "./fixtures/builders";

const event: SingerEvent = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  title: "2026 Holiday Parade",
  type: "Performance",
  startsAt: "2026-11-21T15:00:00.000Z",
  callTime: "09:30",
  durationMinutes: 120,
  location: "",
  venueName: "Fairfield County Fairgrounds",
  venueAddress: "157 E Fair Ave, Lancaster, Ohio 43130",
  details: "",
  directRsvp: "Yes",
  resolvedRsvp: "Yes",
  inheritedFromParent: false,
  rsvpSelfServiceOpen: true,
  rsvpDeadlineAt: "2026-11-02T04:59:59.000Z",
  rsvpDeadlineDate: "2026-11-01",
  rsvpDeadlinePassed: false,
  rsvpNote: "",
  seating: { status: "not_assigned" },
  setList: [
    {
      type: "song",
      title: "Opening Song",
      pieceId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
      duration: "2:30",
    },
  ],
  practice: {
    sourceEventId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    status: "available",
    trackCount: 3,
  },
  attendanceWarning: null,
  featuredAssignments: [],
};

async function installCalendarFeed(page: Page) {
  await page.route("**/api/singer/calendar-feed-url**", async (route) => {
    await fulfillJson(route, {
      expiresAt: "2027-10-21T12:00:00.000Z",
      httpsUrl: "https://calendar.example.test/feed.ics?token=calendar-fixture",
      webcalUrl: "webcal://calendar.example.test/feed.ics?token=calendar-fixture",
      requestId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    });
  });
}

for (const path of ["/schedule", "/dashboard"]) {
  test(`${path} shows compact event details and practice without disclosure in both themes`, async ({
    page,
  }) => {
    const api = await installOrganizationApi(page, { role: "member", strict: true });
    api.singerEvents.set([event]);
    await installCalendarFeed(page);
    api.setSingerDashboard(
      buildSingerDashboardResponse({
        events: [
          {
            ...event,
            directRsvp: "Pending",
            resolvedRsvp: "Pending",
            rsvpSelfServiceOpen: false,
            rsvpDeadlinePassed: true,
          },
          {
            ...event,
            id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
            type: "Rehearsal",
            title: "Parade rehearsal",
            setList: [],
            details: "Enter through the west door.",
            seating: { status: "not_published" },
          },
        ],
        timezone: "America/New_York",
      }),
    );
    for (const width of [1519, 900, 390]) {
      await page.setViewportSize({ width, height: 1036 });
      await page.goto(path);
      const card = page.locator(".member-event-card").first();
      await expect(card).toBeVisible();
      await expect(card.getByText("Arrive 9:30 AM")).toBeVisible();
      await expect(card.getByText("Starts 10:00 AM EST")).toBeVisible();
      await expect(card.getByText("2 hours")).toBeVisible();
      if (path === "/schedule")
        await expect(card.getByRole("link", { name: "Seat not assigned" })).toBeVisible();
      else {
        const button = card.getByRole("button", { name: "View details" });
        await button.click();
        const sheet = page.getByRole("dialog", { name: "Event details" });
        await expect(sheet.getByText("Enter through the west door.")).toBeVisible();
        await expect(sheet.getByText(event.venueAddress)).toBeVisible();
        const bounds = await sheet.boundingBox();
        expect(bounds && Math.round(bounds.x + bounds.width)).toBe(width);
        if (width === 390) expect(bounds?.x).toBe(0);
        else expect(bounds?.x).toBeGreaterThan(0);
        const audit = await new AxeBuilder({ page }).include(".sheet--event-details").analyze();
        expect(
          audit.violations.filter(({ impact }) => impact === "serious" || impact === "critical"),
        ).toEqual([]);
        await page.keyboard.press("Escape");
        await expect(button).toBeFocused();
      }
      const mapLink = card.getByRole("link", {
        name: /Fairfield County Fairgrounds, 157 E Fair Ave, Lancaster, Ohio 43130 on Google Maps/i,
      });
      await expect(mapLink).toBeVisible();
      await expect(mapLink).toHaveAttribute(
        "href",
        "https://www.google.com/maps/search/?api=1&query=157%20E%20Fair%20Ave%2C%20Lancaster%2C%20Ohio%2043130",
      );
      await expect(mapLink).toHaveAttribute("target", "_blank");
      await expect(mapLink).toHaveAttribute("rel", "noopener noreferrer");
      if (path === "/dashboard") {
        await expect(page.getByText("No response")).toBeVisible();
        await expect(
          page.getByText("RSVP closed on Nov 1, 2026. Contact your director to make changes."),
        ).toBeVisible();
        const heroMapLink = page.locator(".member-concert-hero").getByRole("link", {
          name: /Fairfield County Fairgrounds on Google Maps/i,
        });
        await expect(heroMapLink).toBeVisible();
        await expect(heroMapLink).toHaveAttribute(
          "href",
          "https://www.google.com/maps/search/?api=1&query=157%20E%20Fair%20Ave%2C%20Lancaster%2C%20Ohio%2043130",
        );
        await expect(heroMapLink).toHaveAttribute("target", "_blank");
        await expect(heroMapLink).toHaveAttribute("rel", "noopener noreferrer");
      }
      await expect(card.getByRole("button", { name: "Open practice player" })).toBeVisible();
      await expect(card.locator('[data-feature-icon="headphones"]')).toHaveCount(1);
      await expect(card.getByText("Event details", { exact: true })).toHaveCount(0);
      for (const theme of ["light", "dark"]) {
        await page.evaluate((value) => {
          document.documentElement.dataset.theme = value;
          document.querySelector(".signed-in-shell")?.setAttribute("data-theme", value);
        }, theme);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        ).toBe(true);
        await page.evaluate(async () => {
          await new Promise<void>((resolve) =>
            requestAnimationFrame(() =>
              requestAnimationFrame(() => {
                resolve();
              }),
            ),
          );
          for (const animation of document.getAnimations()) {
            if (animation.effect?.getComputedTiming().iterations !== Infinity) animation.finish();
          }
        });
        const audit = await new AxeBuilder({ page })
          .include(path === "/schedule" ? ".account-section--my-schedule" : ".member-dashboard")
          .analyze();
        expect(
          audit.violations.filter(({ impact }) => impact === "serious" || impact === "critical"),
        ).toEqual([]);
        if (path === "/schedule") {
          await page.locator(".calendar-subscription-card").screenshot({
            path: `/tmp/calendar-panel-${String(width)}-${theme}.png`,
            animations: "disabled",
          });
        }
        await page.screenshot({
          path: `/tmp/member-events-${path.slice(1)}-${String(width)}-${theme}.png`,
          fullPage: true,
          animations: "disabled",
        });
      }
      if (path === "/dashboard" && width === 1519) {
        const events = await page.locator(".member-dashboard__events").boundingBox();
        const updates = await page
          .getByRole("complementary", { name: "Member updates" })
          .boundingBox();
        if (!events || !updates) throw new Error("Dashboard columns must be visible");
        expect(updates.x).toBeGreaterThan(events.x + events.width - 1);
      }
    }
    api.assertNoUnexpectedRequests();
  });
}

test("calendar reminder link leads to subscription options after sign-in", async ({ page }) => {
  const api = await installOrganizationApi(page, {
    initiallySignedIn: false,
    role: "member",
    strict: true,
  });
  api.singerEvents.set([event]);
  await installCalendarFeed(page);
  await page.goto("/calendar");
  await page.getByLabel("Email address").fill(api.session.user.email);
  await page.getByRole("button", { name: "Send sign-in code" }).click();
  await page.getByLabel("6-digit sign-in code").fill("123456");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/calendar$/);
  const calendar = page.getByRole("region", { name: "Add to your calendar" });
  await expect(
    page.getByRole("region", { name: "My schedule" }).locator(":scope > :first-child"),
  ).toHaveAccessibleName("Add to your calendar");
  await expect(calendar.getByRole("link", { name: "Google Calendar" })).toBeVisible();
  await expect(calendar.getByRole("link", { name: "Apple Calendar / Other app" })).toHaveAttribute(
    "href",
    /^webcal:/,
  );
  await expect(calendar.getByLabel("Calendar subscription link")).toBeHidden();
  const options = calendar.locator("summary");
  await options.focus();
  await page.keyboard.press("Enter");
  await expect(calendar.getByLabel("Calendar subscription link")).toBeVisible();
  await expect(
    calendar.getByText("Anyone with this link can view your calendar. Do not share it."),
  ).toBeVisible();
  await calendar.getByRole("button", { name: "Copy link" }).click();
  await expect(calendar.getByRole("button", { name: "✓ Copied!" })).toBeVisible();
  await calendar.getByRole("button", { name: "Reset calendar address" }).click();
  const dialog = page.getByRole("dialog", { name: "Reset calendar address?" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("all your devices");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await calendar.screenshot({ path: "/tmp/calendar-other-options.png", animations: "disabled" });
  await options.focus();
  await page.keyboard.press("Enter");
  await expect(calendar.getByLabel("Calendar subscription link")).toBeHidden();
  api.assertNoUnexpectedRequests();
});

test("closed schedule cards show one status and keep the deadline beside practice on desktop", async ({
  page,
}) => {
  const api = await installOrganizationApi(page, { role: "member", strict: true });
  api.singerEvents.set([
    {
      ...event,
      setList: [],
      directRsvp: "Pending",
      resolvedRsvp: "Pending",
      rsvpSelfServiceOpen: false,
      rsvpDeadlinePassed: true,
    },
  ]);
  await installCalendarFeed(page);
  await page.goto("/schedule");
  const card = page.locator(".schedule-rsvp").first();
  const badge = card.locator(".rsvp-status-badge");
  await expect(badge).toHaveCount(1);
  await expect(badge).toHaveText("No response");
  const deadline = card.getByText(
    "RSVP closed on Nov 1, 2026. Contact your director to make changes.",
  );
  const practice = card.getByRole("button", { name: "Open practice player" });
  await expect(deadline).toBeVisible();
  await expect(practice).toBeVisible();
  await expect(card.locator(".notice")).toHaveCount(0);
  for (const width of [1096, 390]) {
    await page.setViewportSize({ width, height: 1054 });
    for (const theme of ["dark", "light"]) {
      await page.evaluate((value) => {
        document.documentElement.dataset.theme = value;
        document.querySelector(".signed-in-shell")?.setAttribute("data-theme", value);
      }, theme);
      await expect(card).toHaveCSS(
        "background-color",
        await page
          .locator(".calendar-subscription-card")
          .evaluate((node) => getComputedStyle(node).backgroundColor),
      );
      expect(await card.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
      if (width === 1096) {
        const action = await practice.boundingBox();
        const label = await deadline.boundingBox();
        if (!action || !label) throw new Error("Expected visible schedule footer controls");
        expect(label.x + label.width).toBeLessThanOrEqual(action.x);
        const centerOffset = label.y + label.height / 2 - (action.y + action.height / 2);
        expect(Math.abs(centerOffset)).toBeLessThan(1);
      }
    }
  }
});

test("My schedule opens the set list and restores focus after keyboard dismissal", async ({
  page,
}, testInfo) => {
  const api = await installOrganizationApi(page, { role: "member", strict: true });
  api.singerEvents.set([
    {
      ...event,
      resolvedRsvp: "Pending",
      directRsvp: "Pending",
      rsvpSelfServiceOpen: false,
      rsvpDeadlinePassed: true,
      setList: [
        {
          type: "song",
          title: "Opening Song",
          duration: "2:30",
          pieceId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
          scoreAvailable: true,
          isFeaturedNumber: true,
          performerCredits: [{ kind: "guest", displayName: "Alex Morgan" }],
        },
        { title: "Winter Evening", type: "song", duration: "3:45", composer: "Sam Taylor" },
      ],
    },
  ]);
  await installCalendarFeed(page);
  await page.goto("/schedule");
  const card = page.locator(".schedule-rsvp").first();
  const trigger = card.getByRole("button", { name: "Set list" });
  const practice = card.getByRole("button", { name: "Open practice player" });
  await expect(trigger).toBeVisible();
  const a = await trigger.boundingBox();
  const b = await practice.boundingBox();
  if (!a || !b) throw new Error("Missing schedule actions");
  expect(a.x).toBeLessThan(b.x);
  expect(a.y).toBe(b.y);
  await card.screenshot({
    path: `/tmp/member-set-card-${testInfo.project.name}.png`,
    animations: "disabled",
    scale: "css",
  });
  await trigger.focus();
  await page.keyboard.press("Enter");
  const panel = page.getByRole("dialog", { name: "Set list" });
  await expect(panel.getByText(event.title)).toBeVisible();
  await expect(panel.getByRole("list")).toHaveCSS("list-style-type", "decimal");
  await expect(panel.getByRole("listitem")).toHaveCount(2);
  await expect(panel.getByRole("listitem").first()).toContainText("Featured: Alex Morgan");
  await expect(panel.getByText("2:30")).toBeVisible();
  await expect(panel.getByRole("link", { name: "Score (PDF)" })).toHaveCount(1);
  await expect(panel.getByRole("link", { name: "Download score bundle (ZIP)" })).toHaveAttribute(
    "href",
    `/api/singer/events/${event.id}/scores/bundle`,
  );
  expect(await panel.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  await panel.screenshot({
    path: `/tmp/member-set-panel-${testInfo.project.name}.png`,
    animations: "disabled",
    scale: "css",
  });
  const audit = await new AxeBuilder({ page }).include(".sheet--schedule-set-list").analyze();
  expect(
    audit.violations.filter(({ impact }) => impact === "serious" || impact === "critical"),
  ).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
});

test("members can find set list guidance from My schedule", async ({ page }) => {
  const api = await installOrganizationApi(page, { role: "member", strict: true });
  api.singerEvents.set([event]);
  await installCalendarFeed(page);
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto("/schedule");
  await page.getByRole("button", { name: "Open help" }).click();
  const drawer = page.locator(".sheet--help");
  await expect(drawer.getByRole("heading", { name: "Find the set list and scores" })).toBeVisible();
  await drawer.getByRole("link", { name: "Help Center", exact: true }).click();
  await page.getByRole("link", { name: /All guides/i }).click();
  await page.getByRole("searchbox").fill("set list");
  await page.getByRole("link", { name: "My Schedule & Linked Rehearsal RSVPs" }).click();
  await page.getByRole("link", { name: "View My Schedule", exact: true }).click();
  await expect(page.getByRole("button", { name: "Set list", exact: true })).toBeVisible();
});
