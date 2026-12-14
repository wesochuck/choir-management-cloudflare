import { expect, test } from "@playwright/test";
import { publicWebsiteSettingsResponseSchema } from "@choir/contracts";
import { installOrganizationApi } from "./fixtures/apiMocks";

const fileId = "77777777-7777-4777-8777-777777777777";
const requestId = "11111111-1111-4111-8111-111111111111";

test("crops and repositions cover photo non-destructively and publishes to public site", async ({
  page,
}) => {
  const api = await installOrganizationApi(page, { role: "administrator", strict: true });
  let saved = publicWebsiteSettingsResponseSchema.parse({
    organizationName: "Community Chorus",
    heroHeadline: "Community Chorus",
    heroSubtitle: "Singing together.",
    heroFileId: fileId,
    heroPosition: { x: 50, y: 50 },
    draftRevision: 0,
    publicationVersion: 4,
    publishedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    requestId,
  });
  let published = saved;
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="800"><rect width="100%" height="100%" fill="#42848c"/><rect width="100%" height="25%" fill="#dbb04a"/></svg>';
  await page.route(`**/api/organization/files/${fileId}`, (route) =>
    route.fulfill({ contentType: "image/svg+xml", body: svg }),
  );
  await page.route(`**/api/public/media/*/${fileId}`, (route) =>
    route.fulfill({ contentType: "image/svg+xml", body: svg }),
  );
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
    route.fulfill({ json: { performances: [], timezone: "America/New_York", requestId } }),
  );
  await page.route("**/api/organization/website/publish", async (route) => {
    published = { ...saved, publicationVersion: 5 };
    await route.fulfill({
      json: { version: 5, publishedAt: new Date().toISOString(), requestId },
    });
  });
  await page.route("**/api/public/projection*", (route) =>
    route.fulfill({
      json: {
        version: 5,
        generatedAt: new Date().toISOString(),
        organizationId: "organization-alpha",
        payload: {
          settings: published,
          organizationName: published.organizationName,
          timezone: "America/New_York",
          performances: [],
          ticketBundles: [],
          mediaFileIds: [fileId],
        },
      },
    }),
  );

  await page.goto("/admin/website");
  await expect(page.getByTestId("website-visual-editor")).toBeVisible();

  // Click cover photo to reveal contextual photo toolbar, then open Crop dialog
  await page.getByRole("button", { name: "Cover photo", exact: true }).click();
  await page.getByRole("button", { name: "Crop", exact: true }).click();
  const cropDialog = page.getByRole("dialog", { name: "Crop and reposition photo" });
  await expect(cropDialog).toBeVisible();

  // Switch between desktop and mobile crop previews and adjust focal point via keyboard
  await cropDialog.getByRole("button", { name: "Mobile preview" }).click();
  const horizontal = cropDialog.getByRole("slider", { name: /Horizontal position/ });
  const vertical = cropDialog.getByRole("slider", { name: /Vertical position/ });
  await horizontal.focus();
  await page.keyboard.press("Home");
  await vertical.focus();
  await page.keyboard.press("End");
  await cropDialog.getByRole("button", { name: "Apply crop" }).click();

  await expect(page.getByRole("status").filter({ hasText: "Draft saved" })).toBeVisible();
  expect(saved.heroPosition?.x).toBe(0);
  expect(saved.heroPosition?.y).toBe(100);

  // Publish and confirm focal point persists on live homepage
  await page.getByRole("button", { name: "Publish changes", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Publish changes to your website?" })
    .getByRole("button", { name: "Publish changes" })
    .click();
  await expect(page.getByRole("status").filter({ hasText: "Published" })).toBeVisible();

  await page.goto("/");
  await expect(page.locator(".public-hero")).toHaveCSS("background-position", "0% 100%");
  api.assertNoUnexpectedRequests();
});
