import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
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
