import { expect, test } from "@playwright/test";
import { futureIsoDate, pastIsoDate } from "@choir/testkit";
import { publishedOrganizationProjectionSchema } from "@choir/contracts";
import { mockAnonymousSession, mockHealth } from "./support/testWorld";

const firstId = "11111111-1111-4111-8111-111111111111";
const legacyId = "22222222-2222-4222-8222-222222222222";
const freeId = "33333333-3333-4333-8333-333333333333";
const graphicId = "44444444-4444-4444-8444-444444444444";
const wideGraphicId = "55555555-5555-4555-8555-555555555555";
const performance = {
  advancePriceCents: 1500,
  dayOfPriceCents: 2000,
  doorsOpenTime: "",
  graphicFileId: null,
  isTicketingEnabled: true,
  location: "Community Hall",
  publicDetails: "",
  startsAt: futureIsoDate({ days: 60 }),
  ticketCapacity: null,
  venueAddress: "100 Main St, Lancaster, OH",
  venueName: "Community Hall",
};
const projection = publishedOrganizationProjectionSchema.parse({
  version: 1,
  organizationId: "organization-alpha",
  generatedAt: new Date().toISOString(),
  payload: {
    organizationName: "Community Chorus",
    timezone: "America/New_York",
    mediaFileIds: [graphicId, wideGraphicId],
    settings: {},
    ticketBundles: [],
    performances: [
      {
        ...performance,
        id: freeId,
        title: "Free Community Concert",
        publicDetails: "[Free event details](https://partner.example.test/notes)",
        isTicketingEnabled: false,
        startsAt: futureIsoDate({ days: 1 }),
      },
      {
        ...performance,
        id: firstId,
        title: "Winter Concert",
        ticketSlug: "winter-concert",
        graphicFileId: graphicId,
        publicDetails: "[Program notes](https://partner.example.test/notes)",
      },
      {
        ...performance,
        id: legacyId,
        title: "Legacy Concert",
        ticketSlug: null,
        graphicFileId: wideGraphicId,
      },
    ],
  },
});

for (const projectionStatus of [200, 404, 503]) {
  test(`public homepage handles projection ${String(projectionStatus)} independently of session failures`, async ({
    page,
  }) => {
    await mockHealth(page, { baseHostname: "musicsite.org" });
    await page.route("**/api/auth/get-session", (route) =>
      route.fulfill({ status: 403, json: { code: "canonical_host_required" } }),
    );
    let status = projectionStatus;
    await page.route("**/api/public/projection", (route) =>
      route.fulfill({ status, json: status === 200 ? projection : { code: "not_found" } }),
    );
    await page.route("**/api/public/logo", (route) => route.fulfill({ status: 404 }));
    await page.route(`**/api/public/media/1/${graphicId}`, (route) =>
      route.fulfill({ status: 404 }),
    );
    await page.goto("/");
    await expect(
      page.getByRole("heading", {
        name: projectionStatus === 200 ? "Upcoming Performances" : "Website unavailable",
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "We couldn’t confirm your sign-in." }),
    ).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Retry session check" })).toHaveCount(0);
    if (projectionStatus !== 200) {
      status = 200;
      await page.getByRole("button", { name: "Retry website" }).click();
      await expect(page.getByRole("heading", { name: "Upcoming Performances" })).toBeVisible();
    }
  });
}

test("anonymous cold visit to published homepage issues exactly 1 projection API call and skips health and get-session", async ({
  page,
}) => {
  const apiCalls: string[] = [];
  page.on("request", (req) => {
    const url = new URL(req.url());
    if (url.pathname.startsWith("/api/")) {
      apiCalls.push(url.pathname);
    }
  });

  await mockHealth(page, { baseHostname: "musicsite.org" });
  await mockAnonymousSession(page);
  await page.route("**/api/public/projection", (route) => route.fulfill({ json: projection }));
  await page.route("**/api/public/logo", (route) => route.fulfill({ status: 404 }));
  await page.route(`**/api/public/media/1/${graphicId}`, (route) => route.fulfill({ status: 404 }));

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Upcoming Performances" })).toBeVisible();

  // Verify that get-session and health were never called
  expect(apiCalls.filter((path) => path === "/api/health")).toHaveLength(0);
  expect(apiCalls.filter((path) => path === "/api/auth/get-session")).toHaveLength(0);
  // Verify projection was called exactly once (no duplicate invocation from App or PublicOrganizationSite)
  expect(apiCalls.filter((path) => path === "/api/public/projection")).toHaveLength(1);
});

for (const pathname of ["/", "/performances"] as const) {
  for (const theme of ["light", "dark"] as const) {
    test(`${pathname} performance cards navigate by pointer and keyboard in ${theme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: theme });
      await mockHealth(page);
      await mockAnonymousSession(page);
      await page.route("**/api/public/logo", (route) => route.fulfill({ status: 404 }));
      await page.route("**/api/public/projection", (route) => route.fulfill({ json: projection }));
      await page.route("**/api/public/commerce-projection", (route) =>
        route.fulfill({ json: projection }),
      );
      await page.route("**/api/public/transaction-fee-settings", (route) =>
        route.fulfill({ status: 404 }),
      );
      await page.route(`**/api/public/media/1/${graphicId}`, (route) =>
        route.fulfill({
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="500" height="600"><rect width="500" height="600" fill="#397a81"/></svg>',
        }),
      );
      await page.route(`**/api/public/media/1/${wideGraphicId}`, (route) =>
        route.fulfill({
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="350"><rect width="600" height="350" fill="#397a81"/></svg>',
        }),
      );
      await page
        .context()
        .route("https://partner.example.test/notes", (route) =>
          route.fulfill({ contentType: "text/html", body: "Program notes" }),
        );
      await page
        .context()
        .route("https://www.google.com/maps/**", (route) =>
          route.fulfill({ contentType: "text/html", body: "Map preview" }),
        );
      await page.goto(pathname);
      await expect(page.locator(".public-performance-card h3")).toHaveText([
        "Winter Concert",
        "Legacy Concert",
        "Free Community Concert",
      ]);
      const card = page.locator(`#performance-${firstId}`);
      const artwork = card.getByRole("img", { name: "Winter Concert", exact: true });
      await expect(artwork).toBeVisible();
      await expect
        .poll(() =>
          artwork.evaluate((image: HTMLImageElement) => {
            const box = image.getBoundingClientRect();
            return image.naturalWidth > 0
              ? Math.abs(box.width / box.height - image.naturalWidth / image.naturalHeight)
              : 1;
          }),
        )
        .toBeLessThan(0.01);
      if (await page.evaluate(() => matchMedia("(width > 48rem)").matches)) {
        await expect(page.getByRole("img", { name: "Legacy Concert", exact: true })).toBeVisible();
        const bodies = page.locator(".public-performance-card__body");
        await expect(bodies).toHaveCount(3);
        await expect
          .poll(() =>
            bodies.evaluateAll((entries) => {
              const tops = entries.map((entry) => entry.getBoundingClientRect().top);
              return Math.max(...tops) - Math.min(...tops);
            }),
          )
          .toBeLessThan(1);
      }
      const mapUrl =
        "https://www.google.com/maps/search/?api=1&query=100%20Main%20St%2C%20Lancaster%2C%20OH";
      for (const venueCard of [card, page.locator(`#performance-${freeId}`)]) {
        const mapLink = venueCard.getByRole("link", {
          name: "Community Hall on Google Maps (opens in a new tab)",
          exact: true,
        });
        await expect(mapLink).toHaveAttribute("href", mapUrl);
        for (const activation of ["pointer", "keyboard"] as const) {
          const mapPopupEvent = page.waitForEvent("popup");
          if (activation === "pointer") await mapLink.click();
          else {
            await mapLink.focus();
            await expect(mapLink).toBeFocused();
            await page.keyboard.press("Enter");
          }
          const mapPopup = await mapPopupEvent;
          await expect(mapPopup).toHaveURL(mapUrl);
          await mapPopup.close();
          await expect(page).toHaveURL(new RegExp(`${pathname}$`));
        }
      }
      const title = card.getByRole("link", { name: "Winter Concert", exact: true });
      await expect(title).toHaveAttribute("href", "/tickets/winter-concert");
      await expect(card).toContainText("View tickets");
      await title.focus();
      await expect(title).toBeFocused();
      expect(await card.evaluate((element) => getComputedStyle(element).outlineStyle)).not.toBe(
        "none",
      );
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(/\/tickets\/winter-concert$/);
      await page.goto(pathname);
      // The image and empty card area are covered by the native title link.
      await card.scrollIntoViewIfNeeded();
      await expect(card.getByRole("img")).toBeVisible();
      await card.click({ position: { x: 30, y: 30 } });
      await expect(page).toHaveURL(/\/tickets\/winter-concert$/);
      await page.goto(pathname);
      const popupEvent = page.waitForEvent("popup");
      await card.getByRole("link", { name: "Program notes", exact: true }).click();
      const popup = await popupEvent;
      await expect(popup).toHaveURL("https://partner.example.test/notes");
      await popup.close();
      await expect(page).toHaveURL(new RegExp(`${pathname}$`));
      const legacy = page.locator(`#performance-${legacyId}`);
      await expect(
        legacy.getByRole("link", { name: "Legacy Concert", exact: true }),
      ).toHaveAttribute("href", `/tickets/${legacyId}`);
      await legacy.click({ position: { x: 10, y: 10 } });
      await expect(page).toHaveURL(new RegExp(`/tickets/${legacyId}$`));
      await page.goto(pathname);
      const free = page.locator(`#performance-${freeId}`);
      await expect(
        free.getByRole("heading", { name: "Free Community Concert", exact: true }),
      ).toBeVisible();
      await expect(
        free.getByRole("link", { name: "Free Community Concert", exact: true }),
      ).toHaveCount(0);
      await expect(free).not.toContainText("View performance");
      await expect(free).not.toHaveClass(/public-performance-card--linked/);
      await free.click({ position: { x: 10, y: 10 } });
      await expect(page).toHaveURL(new RegExp(`${pathname}$`));
      const freeDetails = free.getByRole("link", { name: "Free event details" });
      await freeDetails.focus();
      await expect(freeDetails).toBeFocused();
      const freePopupEvent = page.waitForEvent("popup");
      await page.keyboard.press("Enter");
      const freePopup = await freePopupEvent;
      await expect(freePopup).toHaveURL("https://partner.example.test/notes");
      await freePopup.close();
      const viewAll = page.getByRole("link", { name: "View all performances", exact: true });
      if (pathname === "/") {
        await expect(viewAll).toHaveAttribute("href", "/performances");
        await viewAll.focus();
        await expect(viewAll).toBeFocused();
        await page.keyboard.press("Enter");
        await expect(page).toHaveURL(/\/performances$/);
        await expect(
          page.getByRole("heading", { name: "Performances", exact: true }),
        ).toBeVisible();
      } else {
        await expect(viewAll).toHaveCount(0);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    });
  }
}

for (const theme of ["light", "dark"] as const) {
  test(`separates upcoming performances from the archive in ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await mockHealth(page);
    await mockAnonymousSession(page);
    const archivedProjection = {
      ...projection,
      generatedAt: pastIsoDate({ days: 100 }),
      payload: {
        ...projection.payload,
        performances: [
          {
            ...performance,
            id: "55555555-5555-4555-8555-555555555555",
            title: "Older concert",
            startsAt: pastIsoDate({ days: 90 }),
          },
          ...projection.payload.performances,
          {
            ...performance,
            id: "66666666-6666-4666-8666-666666666666",
            title: "Recent concert",
            startsAt: pastIsoDate({ days: 1 }),
          },
        ],
      },
    };
    await page.route("**/api/public/projection", (route) =>
      route.fulfill({ json: archivedProjection }),
    );
    await page.route("**/api/public/logo", (route) => route.fulfill({ status: 404 }));
    await page.route(`**/api/public/media/1/${graphicId}`, (route) =>
      route.fulfill({ status: 404 }),
    );
    await page.goto("/performances");
    const upcoming = page.getByRole("region", { name: "Upcoming performances", exact: true });
    const past = page.getByRole("region", { name: "Past performances", exact: true });
    await expect(upcoming).toBeVisible();
    await expect(past).toBeVisible();
    await expect(upcoming.getByRole("heading", { level: 3 })).toHaveText([
      "Winter Concert",
      "Legacy Concert",
      "Free Community Concert",
    ]);
    await expect(past.getByRole("heading", { level: 3 })).toHaveText([
      "Recent concert",
      "Older concert",
    ]);
    await expect(past.locator(".public-performance-card--linked")).toHaveCount(0);
    await expect(past.getByText("View tickets", { exact: false })).toHaveCount(0);
    const map = past
      .getByRole("link", {
        name: "Community Hall on Google Maps (opens in a new tab)",
        exact: true,
      })
      .first();
    await map.focus();
    await expect(map).toBeFocused();
    await expect(map).toHaveAttribute("href", /google.com\/maps\/search/);
    expect(await past.evaluate((element) => getComputedStyle(element).borderTopStyle)).toBe(
      "solid",
    );
    const titleSize = await page
      .getByRole("heading", { level: 1 })
      .evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize));
    const sectionSize = await upcoming
      .getByRole("heading", { level: 2 })
      .evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize));
    expect(sectionSize).toBeLessThanOrEqual(titleSize);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({
      path: test.info().outputPath("performance-sections.png"),
      fullPage: true,
    });
  });
}
