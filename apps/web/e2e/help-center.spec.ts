import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { installOrganizationApi } from "./fixtures/apiMocks";
import { fulfillJson } from "./fixtures/session";

for (const theme of ["light", "dark"] as const) {
  test(`help drawer and help center render cleanly with interactive links in ${theme}`, async ({
    page,
  }) => {
    await installOrganizationApi(page, { role: "administrator", strict: false });
    await page.route("**/api/organization/dashboard-summary", async (route) => {
      await fulfillJson(route, {
        activeProfileCount: 2,
        doNotEmailCount: 0,
        nextEvents: [],
        recentBounceCount: 0,
        requestId: "11111111-1111-4111-8111-111111111111",
        upcomingEventCount: 0,
      });
    });

    await page.addInitScript((preferredTheme) => {
      window.localStorage.setItem(`choir-theme:${window.location.hostname}`, preferredTheme);
    }, theme);

    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto("/admin/seating");
    await expect(page.getByRole("button", { name: "Open help" })).toBeVisible();

    // Open contextual Help Drawer via header trigger
    await page.getByRole("button", { name: "Open help" }).click();
    const drawer = page.locator(".sheet--help");
    await expect(drawer).toBeVisible();
    await expect(
      drawer.getByRole("heading", { name: /Seating Charts & Formations/i }),
    ).toBeVisible();

    // Verify right-side positioning, sans-serif typography, and zero horizontal overflow
    const drawerMetrics = await drawer.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const heading = el.querySelector(".help-article__header h2");
      const headingStyle = heading ? window.getComputedStyle(heading) : null;
      const chip = el.querySelector(".help-action-chip");
      const chipStyle = chip ? window.getComputedStyle(chip) : null;
      return {
        chipBg: chipStyle?.backgroundColor ?? "",
        chipBorder: chipStyle?.borderTopWidth ?? "",
        fontFamily: headingStyle?.fontFamily ?? "",
        fontSize: headingStyle ? Number.parseFloat(headingStyle.fontSize) : 0,
        rightEdge: Math.round(rect.right),
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        viewportWidth: window.innerWidth,
      };
    });

    expect(drawerMetrics.rightEdge).toBeGreaterThanOrEqual(drawerMetrics.viewportWidth - 2);
    expect(drawerMetrics.scrollWidth).toBeLessThanOrEqual(drawerMetrics.clientWidth + 2);
    expect(drawerMetrics.fontFamily.toLowerCase()).toContain("inter");
    expect(drawerMetrics.fontSize).toBeLessThanOrEqual(24);
    expect(drawerMetrics.chipBorder).toBe("1px");
    expect(drawerMetrics.chipBg).not.toBe("rgba(0, 0, 0, 0)");

    // Accessibility check on the Help Drawer
    const drawerA11y = await new AxeBuilder({ page }).include(".sheet--help").analyze();
    expect(drawerA11y.violations).toEqual([]);

    // Navigate to full Help Center from drawer
    await drawer.getByRole("link", { name: "Help Center" }).click();
    await expect(page).toHaveURL(/\/help\/seating-and-formations$/);
    await expect(page.getByRole("heading", { name: "Seating Charts & Formations" })).toBeVisible();

    // Navigate to all guides and verify active category pill styling
    await page.getByRole("link", { name: /All guides/i }).click();
    await expect(page).toHaveURL(/\/help$/);
    const activePillBg = await page
      .locator(".help-tab-pill--active")
      .evaluate((el) => window.getComputedStyle(el).backgroundColor);
    expect(activePillBg).not.toBe("rgba(0, 0, 0, 0)");

    // Accessibility check on the Help Center main surface
    const accessibilityResults = await new AxeBuilder({ page })
      .include("#signed-in-main")
      .analyze();
    expect(accessibilityResults.violations).toEqual([]);
  });
}

async function openHelpFromHeader(page: Page): Promise<void> {
  const helpButton = page.getByRole("button", { name: "Open help" });
  const accountMenuButton = page.getByRole("button", { name: "Account and preferences" });
  await expect(helpButton.or(accountMenuButton)).toBeVisible();
  if (await helpButton.isVisible()) {
    await helpButton.click();
    return;
  }
  await accountMenuButton.click();
  await page.getByRole("menuitem", { name: "Help for this page" }).click();
}

test("finds the visual message editor instructions from Communications", async ({ page }) => {
  await installOrganizationApi(page, { role: "administrator", strict: false });
  await page.goto("/admin/communications?tab=compose");
  await openHelpFromHeader(page);
  const drawer = page.locator(".sheet--help");
  await expect(
    drawer.getByText(/Choose Show Markdown to edit the formatting syntax/),
  ).toBeVisible();
  await drawer.getByRole("link", { name: "Help Center", exact: true }).click();
  await page.getByRole("link", { name: /All guides/i }).click();
  await page.getByRole("searchbox").fill("visual editor");
  await page
    .getByRole("link", { name: "Communications, Custom Email Domains & Templates" })
    .click();
  await page.getByRole("link", { name: "Compose Communication", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/communications\?tab=compose$/);
  await expect(page.getByRole("button", { name: "Show Markdown" })).toBeVisible();
});

test("finds audition warning instructions from the Auditions page and Help Center search", async ({
  page,
}) => {
  await installOrganizationApi(page, { role: "administrator", strict: false });
  await page.goto("/admin/auditions");
  await openHelpFromHeader(page);
  const drawer = page.locator(".sheet--help");
  await expect(
    drawer.getByRole("heading", { name: "Resolve migrated audition notification recipients" }),
  ).toBeVisible();
  await drawer.getByRole("link", { name: "Help Center", exact: true }).click();
  await page.getByRole("link", { name: /All guides/i }).click();
  await page.getByRole("searchbox").fill("audition notification warning");
  await page.getByRole("link", { name: "Auditions & New Member Inquiries" }).click();
  await page
    .locator("#audition-notification-warnings")
    .getByRole("link", { name: "Open Roster", exact: true })
    .click();
  await expect(page).toHaveURL(/\/admin\/roster$/);
  await expect(page.getByRole("heading", { name: "Roster", exact: true })).toBeVisible();
});

test("member help omits unavailable related guides and offers the center on unmatched pages", async ({
  page,
}) => {
  await installOrganizationApi(page, {
    role: "member",
    modules: ["roster", "events", "practice_player", "music_library"],
  });
  await page.goto("/practice");
  await openHelpFromHeader(page);
  const drawer = page.locator(".sheet--help");
  await expect(
    drawer.getByRole("heading", { name: "Practice Player, Digital Scores & Offline Copies" }),
  ).toBeVisible();
  await expect(
    drawer.getByRole("link", { name: "Music Library, Digital Scores & Set Lists" }),
  ).toHaveCount(0);
  await page.goto("/help");
  await openHelpFromHeader(page);
  await expect(drawer.getByRole("heading", { name: "Getting started for Members" })).toBeVisible();
  await expect(
    drawer.getByRole("heading", { name: /Getting started for Organization Administrators/ }),
  ).toHaveCount(0);
});

test("finds scheduled sales from Events help", async ({ page }) => {
  await installOrganizationApi(page, { role: "administrator", strict: false });
  await page.goto("/admin/events");
  await openHelpFromHeader(page);
  const drawer = page.locator(".sheet--help");
  await expect(drawer.getByText(/To open later, check/)).toBeVisible();
  await drawer.getByLabel("Search help guides").fill("schedule ticket sales");
  await drawer
    .getByRole("button", { name: /Events, RSVP Deadlines & Attendance Reconciliation/ })
    .click();
  await drawer
    .locator("#scheduling-events")
    .getByRole("link", { name: "Manage Events", exact: true })
    .click();
  await expect(page).toHaveURL(/\/admin\/events$/);
});

test("searches for the Help Center and gift workflow in the command palette", async ({ page }) => {
  await installOrganizationApi(page, { role: "administrator", strict: false });
  await page.route("**/api/organization/search?**", (route) =>
    fulfillJson(route, { results: [], requestId: "11111111-1111-4111-8111-111111111111" }),
  );
  await page.goto("/admin/seating");
  await expect(
    page
      .getByRole("button", { name: "Open help" })
      .or(page.getByRole("button", { name: "Account and preferences" })),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /Quick search/i }).first()).toBeVisible();
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Command Palette" });
  const search = palette.getByRole("combobox");
  await search.fill("Help Center");
  await expect(palette.getByText("Help Center", { exact: true })).toBeVisible();
  await search.fill("ticket gifting");
  await palette.getByText("Help: Giving & Claiming Gift Tickets", { exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Help a buyer give tickets and a recipient claim them" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Check in a gift order once at the door" }),
  ).toBeVisible();
});

test("finds ticket number guidance from the scanner and returns through the guide", async ({
  page,
}) => {
  await installOrganizationApi(page, { role: "administrator", strict: false });
  await page.goto("/admin/tickets/scan");
  await openHelpFromHeader(page);
  const drawer = page.locator(".sheet--help");
  await expect(
    drawer.getByRole("heading", { name: "Scanning ticket QR codes at the door" }),
  ).toBeVisible();
  await drawer.getByRole("link", { name: "Help Center", exact: true }).click();
  await page.getByRole("link", { name: /All guides/i }).click();
  await page.getByRole("searchbox").fill("ticket number");
  await page
    .getByRole("link", { name: "Box Office & Show-Day Ticket Check-In", exact: true })
    .click();
  await page.getByRole("link", { name: "Open Ticket Scanner", exact: true }).first().click();
  await expect(page).toHaveURL(/\/admin\/tickets\/scan$/);
});
