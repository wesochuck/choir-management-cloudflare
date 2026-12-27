import { expect, test, type Page } from "@playwright/test";
import { publishedOrganizationProjectionSchema } from "@choir/contracts";
import { futureIsoDate, pastIsoDate } from "@choir/testkit";
import { mockAnonymousSession, mockHealth } from "./support/testWorld";

const pastWithArtId = "11111111-1111-4111-8111-111111111111";
const upcomingWithArtId = "22222222-2222-4222-8222-222222222222";
const textOnlyId = "33333333-3333-4333-8333-333333333333";
const bundleId = "44444444-4444-4444-8444-444444444444";
const posterGraphicId = "55555555-5555-4555-8555-555555555555";
const heroPhotoId = "66666666-6666-4666-8666-666666666666";
const sectionPhotoId = "77777777-7777-4777-8777-777777777777";

const landscapeProjection = publishedOrganizationProjectionSchema.parse({
  version: 1,
  organizationId: "org-landscape-public",
  generatedAt: "2026-09-20T00:00:00Z",
  payload: {
    organizationName: "Landscape Chorus",
    timezone: "America/New_York",
    mediaFileIds: [posterGraphicId, heroPhotoId, sectionPhotoId],
    settings: {
      enabledNavigation: ["tickets", "donations", "auditions"],
      pages: [
        {
          id: "about",
          slug: "about",
          title: "About Us",
          body: "",
          showInNavigation: true,
          sections: [
            {
              id: "about-hero",
              type: "hero",
              layout: "photo_beside_text",
              headline: "Voices in Harmony",
              subtitle: "Celebrating choral music across our community.",
              imageFileId: heroPhotoId,
              imageAlt: "Choir performing on stage",
              buttons: [],
            },
            {
              id: "about-split",
              type: "image_text",
              layout: "image_left",
              heading: "Our Rehearsals",
              body: "We gather every Tuesday evening to prepare seasonal concerts.",
              fileId: sectionPhotoId,
              alt: "Rehearsal hall",
            },
            {
              id: "about-photo",
              type: "image",
              fileId: sectionPhotoId,
              alt: "Choir portrait",
              aspect: "square",
              caption: "Annual winter concert ensemble",
            },
          ],
        },
        {
          id: "sing-with-us",
          slug: "sing-with-us",
          title: "Sing With Us",
          showInNavigation: true,
          body: "Come sing.",
        },
        {
          id: "history",
          slug: "history",
          title: "History",
          showInNavigation: true,
          body: "Founded 1984.",
        },
        {
          id: "board",
          slug: "board",
          title: "Leadership",
          showInNavigation: true,
          body: "Meet our board.",
        },
      ],
      homeSections: [
        {
          id: "home-past",
          type: "upcoming_performances",
          heading: "Past Performances",
          scope: "past",
          maxItems: 6,
        },
      ],
    },
    ticketBundles: [
      {
        id: bundleId,
        title: "2026–27 Season Pass",
        priceCents: 4500,
        capacity: 50,
        saleEndAt: futureIsoDate({ days: 120 }),
        eventIds: [upcomingWithArtId],
        graphicFileId: posterGraphicId,
      },
    ],
    performances: [
      {
        id: upcomingWithArtId,
        title: "Winter Gala Concert",
        ticketSlug: "winter-gala",
        startsAt: futureIsoDate({ days: 45 }),
        advancePriceCents: 2000,
        dayOfPriceCents: 2500,
        doorsOpenTime: "18:30",
        graphicFileId: posterGraphicId,
        isTicketingEnabled: true,
        location: "Symphony Hall",
        publicDetails: "Seasonal choral classics and orchestral accompaniment.",
        ticketCapacity: 200,
        venueName: "Symphony Hall",
        venueAddress: "100 Concert Way, Columbus, OH 43215",
      },
      {
        id: textOnlyId,
        title: "Community Sing-Along",
        startsAt: futureIsoDate({ days: 60 }),
        advancePriceCents: 0,
        dayOfPriceCents: 0,
        doorsOpenTime: "",
        graphicFileId: null,
        isTicketingEnabled: false,
        location: "Town Square",
        publicDetails: "Free open rehearsal and community gathering.",
        ticketCapacity: null,
        venueName: "Town Square",
        venueAddress: "200 Main St, Columbus, OH 43215",
      },
      {
        id: pastWithArtId,
        title: "Holiday Around the World",
        startsAt: pastIsoDate({ days: 30 }),
        advancePriceCents: 1800,
        dayOfPriceCents: 2200,
        doorsOpenTime: "",
        graphicFileId: posterGraphicId,
        isTicketingEnabled: false,
        location: "Symphony Hall",
        publicDetails: "An evening of seasonal choral favorites from five continents.",
        ticketCapacity: null,
        venueName: "Symphony Hall",
        venueAddress: "100 Concert Way, Columbus, OH 43215",
      },
    ],
  },
});

async function mockLandscapeSite(page: Page): Promise<void> {
  await mockHealth(page);
  await mockAnonymousSession(page);
  await page.route("**/api/public/projection", (route) =>
    route.fulfill({ json: landscapeProjection }),
  );
  await page.route("**/api/public/commerce-projection", (route) =>
    route.fulfill({ json: landscapeProjection }),
  );
  await page.route("**/api/public/transaction-fee-settings", (route) =>
    route.fulfill({ json: { fixedCents: 30, passFeeToDonor: false, percentage: 2.9 } }),
  );
  await page.route("**/api/public/logo", (route) => route.fulfill({ status: 404 }));
  await page.route(`**/api/public/media/1/${posterGraphicId}`, (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800"><rect width="800" height="800" fill="#f8fafc"/><circle cx="400" cy="400" r="300" fill="#0369a1"/></svg>',
    }),
  );
  await page.route(`**/api/public/media/1/${heroPhotoId}`, (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="1200" height="800" fill="#1e3a5f"/></svg>',
    }),
  );
  await page.route(`**/api/public/media/1/${sectionPhotoId}`, (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900"><rect width="900" height="900" fill="#0f766e"/></svg>',
    }),
  );
}

test.describe("public website landscape phone experience", () => {
  for (const theme of ["light", "dark"] as const) {
    for (const viewport of [
      { width: 734, height: 330 },
      { width: 844, height: 390 },
    ]) {
      test(`renders horizontal split performance cards in ${theme} theme at ${String(viewport.width)}x${String(viewport.height)}`, async ({
        page,
      }) => {
        await page.emulateMedia({ colorScheme: theme });
        await page.setViewportSize(viewport);
        await mockLandscapeSite(page);
        await page.goto("/");

        const card = page.locator(`#performance-${pastWithArtId}`);
        const image = card.getByRole("img", { name: "Holiday Around the World", exact: true });
        const heading = card.getByRole("heading", { name: "Holiday Around the World" });

        await expect(image).toBeVisible();
        await expect(heading).toBeVisible();

        // Wait for SVG dimensions to settle and assert aspect ratio preservation
        await expect
          .poll(() =>
            image.evaluate((img: HTMLImageElement) => {
              const box = img.getBoundingClientRect();
              return img.naturalWidth > 0 && box.height > 0
                ? Math.abs(box.width / box.height - img.naturalWidth / img.naturalHeight)
                : 1;
            }),
          )
          .toBeLessThan(0.01);

        const metrics = await card.evaluate((el) => {
          const cardBox = el.getBoundingClientRect();
          const artBox = el
            .querySelector(".public-performance-card__artwork")
            ?.getBoundingClientRect();
          const imgBox = el
            .querySelector(".public-performance-card__artwork img")
            ?.getBoundingClientRect();
          const bodyBox = el
            .querySelector(".public-performance-card__body")
            ?.getBoundingClientRect();
          const titleBox = el.querySelector("h3")?.getBoundingClientRect();
          return {
            cardBox,
            artBox,
            imgBox,
            bodyBox,
            titleBox,
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
          };
        });

        expect(metrics.artBox).toBeDefined();
        expect(metrics.imgBox).toBeDefined();
        expect(metrics.bodyBox).toBeDefined();
        expect(metrics.titleBox).toBeDefined();
        if (!metrics.artBox || !metrics.imgBox || !metrics.bodyBox || !metrics.titleBox) return;

        // Horizontal split: artwork sits to the left of body, sharing vertical band
        expect(metrics.artBox.right).toBeLessThanOrEqual(metrics.bodyBox.left + 2);
        expect(metrics.bodyBox.top).toBeLessThan(metrics.artBox.bottom);
        // Poster height is capped relative to the short landscape viewport
        expect(metrics.imgBox.height).toBeLessThanOrEqual(viewport.height * 0.6);
        // Both artwork and title are visible together above the fold without scrolling
        expect(metrics.titleBox.bottom).toBeLessThanOrEqual(viewport.height);
        // Zero horizontal overflow
        expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
      });
    }
  }

  test("keeps text-only cards full width and preserves whole-card navigation on /performances in landscape", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 734, height: 330 });
    await mockLandscapeSite(page);
    await page.goto("/performances");

    const artCard = page.locator(`#performance-${upcomingWithArtId}`);
    const textOnlyCard = page.locator(`#performance-${textOnlyId}`);

    await expect(artCard).toBeVisible();
    await expect(textOnlyCard).toBeVisible();

    const textOnlyMetrics = await textOnlyCard.evaluate((el) => {
      const cardBox = el.getBoundingClientRect();
      const bodyBox = el.querySelector(".public-performance-card__body")?.getBoundingClientRect();
      return { cardWidth: cardBox.width, bodyWidth: bodyBox?.width ?? 0 };
    });
    expect(textOnlyMetrics.bodyWidth).toBeGreaterThan(textOnlyMetrics.cardWidth * 0.9);

    // Clicking the artwork area still follows the stretched card link to tickets
    await artCard.scrollIntoViewIfNeeded();
    await artCard.locator(".public-performance-card__artwork").click({ force: true });
    await expect(page).toHaveURL(/\/tickets\/winter-gala$/);

    // Ticket checkout hero graphic stays bounded on short landscape viewports
    const heroImg = page.locator(".ticket-purchase-hero__image");
    await expect(heroImg).toBeVisible();
    const heroBox = await heroImg.boundingBox();
    expect(heroBox).not.toBeNull();
    if (heroBox) {
      expect(heroBox.height).toBeLessThanOrEqual(330 * 0.6);
    }
  });

  test("renders horizontal ticket cards on /tickets in landscape and 2-column grid on medium portrait viewports", async ({
    page,
  }) => {
    await mockLandscapeSite(page);

    // Landscape phone: horizontal split ticket cards
    await page.setViewportSize({ width: 734, height: 330 });
    await page.goto("/tickets");

    const bundleCard = page.locator(".public-performance-card--ticket").first();
    await expect(bundleCard.getByRole("link", { name: "Buy pass" })).toBeVisible();

    const landscapeTicket = await bundleCard.evaluate((el) => {
      const artBox = el.querySelector(".public-performance-card__artwork")?.getBoundingClientRect();
      const bodyBox = el.querySelector(".public-performance-card__body")?.getBoundingClientRect();
      const imgBox = el
        .querySelector(".public-performance-card__artwork img")
        ?.getBoundingClientRect();
      return {
        artBox,
        bodyBox,
        imgBox,
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      };
    });
    expect(landscapeTicket.artBox).toBeDefined();
    expect(landscapeTicket.bodyBox).toBeDefined();
    expect(landscapeTicket.imgBox).toBeDefined();
    if (landscapeTicket.artBox && landscapeTicket.bodyBox && landscapeTicket.imgBox) {
      expect(landscapeTicket.artBox.right).toBeLessThanOrEqual(landscapeTicket.bodyBox.left + 2);
      expect(landscapeTicket.imgBox.height).toBeLessThanOrEqual(330 * 0.6);
    }
    expect(landscapeTicket.scrollWidth).toBeLessThanOrEqual(landscapeTicket.innerWidth);

    // Medium-width portrait/tablet (36rem–60rem): 2-column grid
    await page.setViewportSize({ width: 700, height: 900 });
    await page.goto("/tickets");
    const columns = await page
      .locator(".public-performance-grid")
      .evaluate((el) => getComputedStyle(el).gridTemplateColumns.trim().split(/\s+/).length);
    expect(columns).toBe(2);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  });

  test("keeps split hero/image-text side-by-side, bounds standalone images, and constrains mobile nav drawer in landscape", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 734, height: 330 });
    await mockLandscapeSite(page);
    await page.goto("/about");

    // 1. Mobile nav drawer stays bounded and scrollable inside short landscape viewport
    await page.getByRole("button", { name: "Open navigation menu" }).click();
    const drawer = page.locator("#public-site-nav-links");
    await expect(drawer).toHaveAttribute("data-open", "true");
    const drawerMetrics = await drawer.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return { bottom: box.bottom, overflowY: style.overflowY };
    });
    expect(drawerMetrics.overflowY).toBe("auto");
    expect(drawerMetrics.bottom).toBeLessThanOrEqual(330);
    await page.keyboard.press("Escape");

    // 2. photo_beside_text hero stays 2-column side-by-side
    const heroCols = await page
      .locator(".public-hero--photo-beside .public-hero__split-inner")
      .evaluate((el) => getComputedStyle(el).gridTemplateColumns.trim().split(/\s+/).length);
    expect(heroCols).toBe(2);

    // 3. image_text section stays 2-column side-by-side
    const splitCols = await page
      .locator(".public-image-text")
      .evaluate((el) => getComputedStyle(el).gridTemplateColumns.trim().split(/\s+/).length);
    expect(splitCols).toBe(2);

    // 4. Standalone square image section stays bounded to <= 65% of viewport height
    const standaloneImg = page.locator(".public-image-section__figure img");
    await standaloneImg.scrollIntoViewIfNeeded();
    const standaloneBox = await standaloneImg.boundingBox();
    expect(standaloneBox).not.toBeNull();
    if (standaloneBox) {
      expect(standaloneBox.height).toBeLessThanOrEqual(330 * 0.65);
    }

    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  });
});
