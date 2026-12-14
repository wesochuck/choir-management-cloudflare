import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import {
  publicWebsiteSettingsResponseSchema,
  publishedOrganizationProjectionSchema,
} from "@choir/contracts";
import { futureIsoDate } from "@choir/testkit";
import { installOrganizationApi } from "./fixtures/apiMocks";

const requestId = "11111111-1111-4111-8111-111111111111";
const logoId = "33333333-3333-4333-8333-333333333333";
const eventId = "22222222-2222-4222-8222-222222222222";

for (const theme of ["light", "dark"] as const) {
  test(`configures hero buttons, featured performance, and navigation labels in ${theme} theme`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.addInitScript((mode) => {
      localStorage.setItem(`choir-theme:${location.hostname}`, mode);
    }, theme);
    const api = await installOrganizationApi(page, { role: "administrator", strict: true });
    let saved = publicWebsiteSettingsResponseSchema.parse({
      organizationName: "Community Chorus",
      publicationVersion: 4,
      draftRevision: 0,
      publishedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      requestId,
      aboutUsText: "Support our music",
      historyText: "Our original history.",
      footerText: "Come sing with our community.",
      enabledNavigation: ["tickets", "donations", "auditions"],
      showBrandingHeaderFooter: true,
    });
    let published = saved;
    const performances = [
      {
        id: eventId,
        title: "Winter Concert",
        ticketSlug: "winter-concert",
        startsAt: futureIsoDate({ days: 30 }),
        isTicketingEnabled: true,
        publicDetails: "Join us for our winter program.",
        venueName: "Symphony Hall",
        venueAddress: "100 Main St",
        location: "Symphony Hall",
        graphicFileId: null,
        ticketCapacity: 250,
        advancePriceCents: 1500,
        dayOfPriceCents: 2000,
        doorsOpenTime: "18:30",
      },
    ];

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
      route.fulfill({ json: { performances, timezone: "UTC", requestId } }),
    );
    await page.route("**/api/organization/website/publish", async (route) => {
      published = { ...saved, publicationVersion: 5 };
      await route.fulfill({
        json: { version: 5, publishedAt: new Date().toISOString(), requestId },
      });
    });
    const projection = () =>
      publishedOrganizationProjectionSchema.parse({
        version: 5,
        generatedAt: new Date().toISOString(),
        organizationId: "organization-alpha",
        payload: {
          settings: { ...published, logoFileId: logoId },
          organizationName: "Community Chorus",
          timezone: "UTC",
          mediaFileIds: [logoId],
          ticketBundles: [],
          performances,
        },
      });
    await page.route(`**/api/public/media/*/${logoId}`, (route) =>
      route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="#456789"/></svg>',
      }),
    );
    await page.route("**/api/public/projection*", (route) => route.fulfill({ json: projection() }));

    await page.goto("/admin/website");
    await expect(page.getByTestId("website-visual-editor")).toBeVisible();

    // Add a CTA button directly on the Home hero section
    await page.getByRole("button", { name: "Add button" }).first().click();
    const buttonDialog = page.getByRole("dialog", { name: "Add button" });
    await buttonDialog.getByLabel("Button text").fill("Buy concert tickets");
    await buttonDialog.getByLabel("Where should this button go?").selectOption("tickets");
    await buttonDialog.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByRole("button", { name: "Buy concert tickets" })).toBeVisible();

    // Publish and verify button renders as an accessible link on the public homepage
    await expect(page.getByRole("status").filter({ hasText: "Draft saved" })).toBeVisible();
    await page.getByRole("button", { name: "Publish changes", exact: true }).click();
    await page
      .getByRole("dialog", { name: "Publish changes to your website?" })
      .getByRole("button", { name: "Publish changes" })
      .click();
    await expect(page.getByRole("status").filter({ hasText: "Published" })).toBeVisible();

    await page.goto("/");
    await expect(page.getByRole("link", { name: "Buy concert tickets" })).toHaveAttribute(
      "href",
      "/tickets",
    );
    await expect(page.getByRole("link", { name: "Winter Concert" })).toBeVisible();

    const accessibility = await new AxeBuilder({ page }).analyze();
    expect(accessibility.violations).toEqual([]);
    api.assertNoUnexpectedRequests();
  });
}
