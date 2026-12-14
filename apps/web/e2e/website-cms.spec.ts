import AxeBuilder from "@axe-core/playwright";
import { publicWebsiteSettingsResponseSchema } from "@choir/contracts";
import { expect, test } from "@playwright/test";
import { installOrganizationApi } from "./fixtures/apiMocks";

for (const websiteOnly of [true, false]) {
  test(`opens the visual Website Editor workspace with ${websiteOnly ? "website-only" : "existing member"} access`, async ({
    page,
  }) => {
    const api = await installOrganizationApi(page, {
      modules: websiteOnly ? ["public_website"] : ["public_website", "events", "roster"],
      role: "member",
    });
    api.organization.authStatus.update({ websiteEditor: true, websiteOnly });
    const settings = publicWebsiteSettingsResponseSchema.parse({
      organizationName: "Example Chorus",
      publicationVersion: 0,
      draftRevision: 0,
      publishedAt: null,
      updatedAt: "2026-10-31T12:00:00Z",
      requestId: "11111111-1111-4111-8111-111111111111",
    });
    await page.route("**/api/organization/website", (route) => route.fulfill({ json: settings }));
    await page.route("**/api/organization/website/documents", (route) =>
      route.fulfill({ json: { documents: [], requestId: settings.requestId } }),
    );
    await page.route("**/api/organization/website/performances", (route) =>
      route.fulfill({ json: { performances: [], timezone: "UTC", requestId: settings.requestId } }),
    );

    await page.goto("/admin/website");
    await expect(page.getByTestId("website-visual-editor")).toBeVisible();
    await expect(page.getByRole("button", { name: "Publish changes", exact: true })).toBeVisible();
    if (websiteOnly) {
      await expect(page.getByRole("button", { name: "Back to dashboard" })).toHaveCount(0);
    } else {
      await expect(page.getByRole("button", { name: "Back to dashboard" })).toBeVisible();
    }

    const mobilePagesBtn = page.getByRole("button", { name: "Toggle pages menu" });
    if (await mobilePagesBtn.isVisible()) await mobilePagesBtn.click();
    await page.getByRole("button", { name: "Website settings" }).click();
    const dialog = page.getByRole("dialog", { name: "Website settings" });
    await dialog.getByRole("tab", { name: "Advanced" }).click();
    await expect(dialog.getByLabel("Google Ads tag ID")).toHaveCount(0);
    await dialog.getByRole("tab", { name: "Files & documents" }).click();
    await expect(dialog.getByRole("heading", { name: "Hosted documents" })).toBeVisible();
    await dialog.getByRole("button", { name: "Done" }).click();

    await page.goto("/admin/roster");
    await expect(page.getByRole("heading", { name: /do not have access/ })).toBeVisible();
    await page.goto("/schedule");
    if (websiteOnly) {
      await expect(page.getByRole("heading", { name: /do not have access/ })).toBeVisible();
    } else {
      await expect(page.getByRole("heading", { name: /my schedule/i })).toBeVisible();
    }
  });
}

for (const theme of ["light", "dark"] as const) {
  test(`creates a page, adds sections, previews, and publishes in ${theme}`, async ({ page }) => {
    await page.addInitScript((mode) => {
      localStorage.setItem(`choir-theme:${location.hostname}`, mode);
    }, theme);
    const api = await installOrganizationApi(page, { role: "administrator", strict: true });
    let saved = publicWebsiteSettingsResponseSchema.parse({
      organizationName: "Example Chorus",
      publicationVersion: 0,
      draftRevision: 0,
      publishedAt: null,
      updatedAt: "2026-10-31T12:00:00Z",
      requestId: "11111111-1111-4111-8111-111111111111",
      historyText: "For 60 years, we have brought the joy of singing to our community.",
    });
    let published = saved;
    await page.route("**/api/organization/website", async (route) => {
      if (route.request().method() === "PUT") {
        const body: unknown = route.request().postDataJSON();
        saved = publicWebsiteSettingsResponseSchema.parse({
          ...saved,
          ...(typeof body === "object" ? body : {}),
          draftRevision: (saved.draftRevision ?? 0) + 1,
        });
      }
      await route.fulfill({ json: saved });
    });
    await page.route("**/api/organization/website/documents", (route) =>
      route.fulfill({
        json: {
          documents: [
            {
              id: "22222222-2222-4222-8222-222222222222",
              fileId: "33333333-3333-4333-8333-333333333333",
              title: "Scholarship application",
              downloadPath: "/documents/scholarship-application.pdf",
              fileName: "application.pdf",
              slug: "scholarship-application",
              sizeBytes: 245760,
              contentType: "application/pdf",
              sortOrder: 0,
              createdAt: "2026-10-31T12:00:00Z",
              updatedAt: "2026-10-31T12:00:00Z",
            },
          ],
          requestId: saved.requestId,
        },
      }),
    );
    await page.route("**/api/organization/website/performances", (route) =>
      route.fulfill({ json: { performances: [], timezone: "UTC", requestId: saved.requestId } }),
    );
    await page.route("**/api/organization/website/publish", async (route) => {
      published = { ...saved, publicationVersion: 1 };
      await route.fulfill({
        json: { version: 1, publishedAt: "2026-10-31T13:00:00Z", requestId: saved.requestId },
      });
    });
    await page.route("**/api/public/projection*", (route) =>
      route.fulfill({
        json: {
          organizationId: "organization-alpha",
          version: published.publicationVersion || 1,
          generatedAt: "2026-10-31T13:00:00Z",
          payload: {
            settings: published,
            organizationName: published.organizationName,
            timezone: "UTC",
            mediaFileIds: [],
            performances: [],
            ticketBundles: [],
          },
        },
      }),
    );

    await page.goto("/admin/website");
    await expect(page.getByTestId("website-visual-editor")).toBeVisible();

    const mobilePagesBtn = page.getByRole("button", { name: "Toggle pages menu" });
    if (await mobilePagesBtn.isVisible()) await mobilePagesBtn.click();
    await page.getByRole("button", { name: "Add page", exact: true }).click();
    const addDialog = page.getByRole("dialog", { name: "Add a page" });
    await addDialog.getByLabel("Page name").fill("Scholarships");
    await expect(addDialog.getByLabel("Page URL")).toHaveValue("scholarships");
    await addDialog.getByRole("button", { name: "Add page" }).click();

    await expect(page.getByRole("heading", { name: "Scholarships" }).first()).toBeVisible();

    // Add a Documents & downloads section and attach the hosted document
    await page.getByRole("button", { name: "Add section" }).first().click();
    const gallery = page.getByRole("dialog", { name: "Add a section" });
    await gallery.getByRole("button", { name: /Documents & downloads/i }).click();
    const inspector = page.getByRole("dialog", { name: /Documents & downloads options/i });
    await inspector.getByRole("checkbox", { name: "Scholarship application" }).check();
    await inspector.getByRole("button", { name: "Done" }).click();

    // Wait for autosave to complete
    await expect(page.getByRole("status").filter({ hasText: "Draft saved" })).toBeVisible();

    // Preview mode hides editing controls
    await page.getByRole("button", { name: "Preview", exact: true }).click();
    await expect(page.getByRole("button", { name: "Back to editing" })).toBeVisible();
    await expect(page.getByText("Scholarship application")).toBeVisible();
    await page.getByRole("button", { name: "Back to editing" }).click();

    // Publish via confirmation dialog
    await page.getByRole("button", { name: "Publish changes", exact: true }).click();
    const publishDialog = page.getByRole("dialog", { name: "Publish changes to your website?" });
    await publishDialog.getByRole("button", { name: "Publish changes" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Published" })).toBeVisible();

    const accessibility = await new AxeBuilder({ page })
      .include('[data-testid="website-visual-editor"]')
      .analyze();
    expect(accessibility.violations).toEqual([]);

    // Verify published custom page renders live
    await page.goto("/scholarships");
    await expect(page.getByRole("heading", { name: "Scholarships" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Download" })).toHaveAttribute(
      "href",
      "/documents/scholarship-application.pdf",
    );
    api.assertNoUnexpectedRequests();
  });
}
