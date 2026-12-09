import { expect, test } from "@playwright/test";
import { installOrganizationApi } from "./fixtures/apiMocks";

for (const theme of ["light", "dark"] as const) {
  test(`renders compact mobile events layout and controls in ${theme} theme`, async ({
    page,
  }, testInfo) => {
    await installOrganizationApi(page, { role: "administrator", strict: true });
    await page.addInitScript((value) => {
      window.localStorage.setItem(`choir-theme:${window.location.hostname}`, value);
    }, theme);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/admin/events");

    const headerBox = await page.locator(".signed-in-header").boundingBox();
    expect(headerBox).not.toBeNull();
    if (headerBox) {
      expect(headerBox.height).toBeLessThanOrEqual(64);
    }

    // Streamlined mobile toolbar: search + Past toggle + New menu on one row
    const searchInput = page.getByPlaceholder("Search events");
    const pastToggle = page.getByRole("button", { name: "Past", exact: true });
    const newButton = page.getByRole("button", { name: "Create event" });
    await expect(searchInput).toBeVisible();
    await expect(pastToggle).toBeVisible();
    await expect(newButton).toBeVisible();
    await expect(pastToggle).toHaveAttribute("aria-pressed", "false");

    await pastToggle.click();
    await expect(pastToggle).toHaveAttribute("aria-pressed", "true");

    // + New dropdown exposes Single event and Bulk add rehearsals
    await newButton.click();
    await expect(page.getByRole("menuitem", { name: "Single event" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Bulk add rehearsals" })).toBeVisible();
    await page.keyboard.press("Escape");

    // Compact custom event cards without legacy key-value dividers
    const cards = page.locator(".data-table-card--custom");
    await expect(cards.first()).toBeVisible();
    await expect(page.locator(".data-table-card__field")).toHaveCount(0);
    await expect(cards.first().locator(".event-mobile-card__date-badge")).toBeVisible();
    await expect(cards.first().locator(".event-mobile-card__actions")).toBeVisible();

    // Zero horizontal overflow
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: testInfo.outputPath(`events-mobile-${theme}.png`) });
  });
}
