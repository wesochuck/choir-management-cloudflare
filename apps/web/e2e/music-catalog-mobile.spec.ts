import { expect, test } from "@playwright/test";
import { installOrganizationApi } from "./fixtures/apiMocks";
import { fulfillJson } from "./fixtures/session";

const requestId = "91919191-9191-4191-8191-919191919191";

for (const theme of ["light", "dark"] as const) {
  test(`renders compact mobile music library controls and piece cards in ${theme} theme`, async ({
    page,
  }, testInfo) => {
    await installOrganizationApi(page, { role: "administrator", strict: false });
    await page.route("**/api/organization/music/settings", (route) =>
      fulfillJson(route, {
        defaultPageSize: 100,
        genres: ["Broadway", "Holiday"],
        loudnessTargetLufs: -16,
        publisherSearchTemplate: "",
        requestId,
      }),
    );
    await page.route("**/api/organization/music", (route) =>
      fulfillJson(route, {
        pieces: [
          {
            arranger: "Strommen",
            catalogId: "CH9906",
            composer: "Dubin / Warren",
            copies: null,
            createdAt: "2026-08-17T00:00:00.000Z",
            durationSeconds: null,
            genres: ["Broadway"],
            id: "11111111-1111-4111-8111-111111111111",
            lastPerformedAt: null,
            notes: "",
            parentId: null,
            performanceCount: 0,
            purchaseDate: null,
            scoreFileIds: {},
            sectionBuckets: [],
            title: "42nd Street",
            trackFileIds: {},
            trackMetadata: {},
            updatedAt: "2026-08-17T00:00:00.000Z",
          },
          {
            arranger: "Stickles",
            catalogId: "HL08742",
            composer: "Meredith Willson",
            copies: 48,
            createdAt: "2026-08-17T00:00:00.000Z",
            durationSeconds: 195,
            genres: ["Broadway"],
            id: "22222222-2222-4222-8222-222222222222",
            lastPerformedAt: null,
            notes: "",
            parentId: null,
            performanceCount: 4,
            purchaseDate: null,
            scoreFileIds: {},
            sectionBuckets: [],
            title: "Seventy-Six Trombones",
            trackFileIds: {},
            trackMetadata: {},
            updatedAt: "2026-08-17T00:00:00.000Z",
          },
        ],
        requestId,
      }),
    );
    await page.addInitScript((value) => {
      window.localStorage.setItem(`choir-theme:${window.location.hostname}`, value);
    }, theme);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/admin/library");

    // Compact mobile controls: Search, Genres, + Add, and Library tools menu
    await expect(page.getByPlaceholder("Search catalog…")).toBeVisible();
    await expect(page.getByRole("button", { name: "Add music piece" })).toBeVisible();
    const toolsTrigger = page.getByRole("button", { name: "Library tools" });
    await expect(toolsTrigger).toBeVisible();

    await toolsTrigger.click();
    await expect(page.getByRole("menuitem", { name: "Import CSV" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Export CSV" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Bulk upload practice tracks" })).toBeVisible();
    await page.keyboard.press("Escape");

    // Compact custom piece cards without legacy key-value dividers
    const cards = page.locator(".music-catalog-table .data-table-card--custom");
    await expect(cards.first()).toBeVisible();
    await expect(page.locator(".music-catalog-table .data-table-card__field")).toHaveCount(0);

    // Contextual bulk bar appears only when pieces are selected
    await expect(page.getByRole("region", { name: "Selected music actions" })).toHaveCount(0);
    await page.locator(".music-catalog-mobile-bar__select-all input[type='checkbox']").check();
    const bulkBar = page.getByRole("region", { name: "Selected music actions" });
    await expect(bulkBar).toBeVisible();
    await bulkBar.getByRole("button", { name: "Clear" }).click();
    await expect(bulkBar).toHaveCount(0);

    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: testInfo.outputPath(`music-library-mobile-${theme}.png`) });
  });
}
