import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { publicWebsiteSettingsResponseSchema } from "@choir/contracts";
import { installOrganizationApi } from "./fixtures/apiMocks";

const settings = publicWebsiteSettingsResponseSchema.parse({
  aboutUsText: "We love singing together.",
  bodyFont: "system",
  contactEmail: "choir@example.test",
  draftRevision: 0,
  enabledNavigation: [],
  headerFont: "system",
  heroFileId: null,
  heroHeadline: "Welcome to Our Choir",
  heroSubtitle: "Voices united in harmony.",
  historyText: "",
  logoFileId: null,
  organizationName: "Example Chorus",
  publicationVersion: 4,
  publishedAt: "2026-08-11T12:00:00.000Z",
  requestId: "11111111-1111-4111-8111-111111111111",
  showBrandingHeaderFooter: false,
  updatedAt: "2026-08-11T12:00:00.000Z",
});

for (const theme of ["light", "dark"] as const) {
  test(`renders full-screen visual editor, settings tabs, and zero horizontal overflow in ${theme} mode`, async ({
    page,
  }, testInfo) => {
    await page.addInitScript((mode) => {
      localStorage.setItem(`choir-theme:${location.hostname}`, mode);
    }, theme);
    const api = await installOrganizationApi(page, { role: "administrator", strict: true });
    await page.route("**/api/organization/website", (route) => route.fulfill({ json: settings }));
    await page.route("**/api/organization/website/performances", (route) =>
      route.fulfill({ json: { performances: [], timezone: "UTC", requestId: settings.requestId } }),
    );

    await page.goto("/admin/website");
    await expect(page.getByTestId("website-visual-editor")).toBeVisible();
    await expect(page.getByText("Welcome to Our Choir")).toBeVisible();

    // Standard admin sidebar is hidden in full-screen website editor mode
    await expect(page.locator(".signed-in-sidebar")).toHaveCount(0);

    // Viewport toggle works cleanly
    await page.getByRole("button", { name: "Mobile view" }).click();
    await expect(page.getByRole("button", { name: "Mobile view" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.getByRole("button", { name: "Desktop view" }).click();

    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);

    // Open Website settings dialog and verify accessible categories
    const mobilePagesBtn = page.getByRole("button", { name: "Toggle pages menu" });
    if (await mobilePagesBtn.isVisible()) await mobilePagesBtn.click();
    await page.getByRole("button", { name: "Website settings" }).click();
    const dialog = page.getByRole("dialog", { name: "Website settings" });
    await expect(dialog.getByRole("tab", { name: "Appearance" })).toBeVisible();
    await dialog.getByRole("tab", { name: "Navigation" }).click();
    await expect(
      dialog.getByRole("group", { name: "Where is your main website hosted?" }),
    ).toBeVisible();
    await expect(dialog.getByRole("button", { name: /Hosted here/i })).toBeVisible();
    await expect(dialog.getByRole("button", { name: /Hosted elsewhere/i })).toBeVisible();
    await dialog.getByRole("tab", { name: "Advanced" }).click();
    await expect(dialog.getByLabel("Google Ads tag ID")).toBeVisible();
    await dialog.getByRole("button", { name: "Done" }).click();

    // Verify in-app Help drawer opens the updated public-website-editor guide from /admin/website
    const openHelpBtn = page.getByRole("button", { name: "Open help" });
    if (await openHelpBtn.isVisible()) {
      await openHelpBtn.click();
      const helpDrawer = page.getByRole("dialog", { name: "Help and documentation" });
      await expect(
        helpDrawer.getByRole("heading", { name: "Structured Public Website & Custom Domains" }),
      ).toBeVisible();
      await expect(
        helpDrawer.getByRole("heading", { name: /Editing directly on your public website/i }),
      ).toBeVisible();
      await expect(helpDrawer.getByText(/\+ Add section/i).first()).toBeVisible();
      await expect(helpDrawer.getByText(/Publish changes/i).first()).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(helpDrawer).toHaveCount(0);
    }

    await page.screenshot({ path: testInfo.outputPath("website-editor.png"), fullPage: true });
    const accessibility = await new AxeBuilder({ page })
      .include('[data-testid="website-visual-editor"]')
      .analyze();
    expect(accessibility.violations).toEqual([]);
    api.assertNoUnexpectedRequests();
  });
}

for (const theme of ["light", "dark"] as const) {
  test(`edits and autosaves Organization footer embeds in ${theme} mode`, async ({ page }) => {
    await page.addInitScript((mode) => {
      localStorage.setItem(`choir-theme:${location.hostname}`, mode);
    }, theme);
    const api = await installOrganizationApi(page, { role: "administrator", strict: true });
    let saved = settings;
    await page.route("**/api/organization/website", async (route) => {
      if (route.request().method() === "PUT") {
        saved = publicWebsiteSettingsResponseSchema.parse({
          ...saved,
          ...route.request().postDataJSON(),
          draftRevision: (saved.draftRevision ?? 0) + 1,
        });
      }
      await route.fulfill({ json: saved });
    });
    await page.route("**/api/organization/website/performances", (route) =>
      route.fulfill({ json: { performances: [], timezone: "UTC", requestId: settings.requestId } }),
    );
    await page.route("https://widgets.example.test/**", (route) =>
      route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="150" height="150"><rect width="150" height="150" fill="silver"/></svg>',
      }),
    );

    await page.goto("/admin/website");
    await expect(page.getByTestId("website-visual-editor")).toBeVisible();
    const mobilePagesBtn = page.getByRole("button", { name: "Toggle pages menu" });
    if (await mobilePagesBtn.isVisible()) await mobilePagesBtn.click();
    await page.getByRole("button", { name: "Website settings" }).click();
    const dialog = page.getByRole("dialog", { name: "Website settings" });
    await dialog.getByRole("tab", { name: "Footer" }).click();
    await dialog.getByLabel("Footer text (Markdown)").fill("**Supported by our community**");
    await dialog
      .getByLabel("Import embed code")
      .fill(
        '<a href="https://app.candid.org/profile/123"><img src="https://widgets.example.test/seal.svg" alt="Our silver seal"></a>',
      );
    await dialog.getByRole("button", { name: "Import embed" }).click();
    await dialog.getByRole("button", { name: "Done" }).click();

    await expect(page.getByRole("status").filter({ hasText: "Draft saved" })).toBeVisible();
    expect(saved.footerEmbeds).toHaveLength(1);
    expect(saved.footerText).toBe("**Supported by our community**");
    api.assertNoUnexpectedRequests();
  });
}
