import { expect, test, type Page } from "@playwright/test";
import { futureIsoDate } from "@choir/testkit";
import { fulfillJson, mockAnonymousSession, mockHealth } from "./support/testWorld";
import { receiptResponse } from "./support/ticketingFixtures";

const eventId = "aa47e064-75b9-47e9-97e6-c28f5430bee0";
const bundleId = "bb6b6bf8-c618-4bcd-b452-3aadebd28aa6";

const spacingProjection = {
  generatedAt: "2026-09-20T00:00:00Z",
  organizationId: "org-spacing-test",
  payload: {
    mediaFileIds: ["d47e0640-75b9-47e9-97e6-c28f5430bee2", "c47e0640-75b9-47e9-97e6-c28f5430bee1"],
    organizationName: "Lancaster Community Chorus",
    performances: [
      {
        advancePriceCents: 1500,
        dayOfPriceCents: 2000,
        doorsOpenTime: "19:00",
        graphicFileId: "c47e0640-75b9-47e9-97e6-c28f5430bee1",
        id: eventId,
        isTicketingEnabled: true,
        location: "",
        publicDetails: "",
        startsAt: futureIsoDate({ days: 300 }),
        ticketCapacity: 200,
        title: "Singing the 70s: A Deliberately Long Concert Title for Layout Coverage",
        venueAddress: "123 Main Street",
        venueName: "Grand Auditorium",
      },
    ],
    settings: {
      aboutUsText: "",
      bodyFont: "system",
      contactEmail: "",
      enabledNavigation: ["tickets"],
      headerFont: "system",
      heroFileId: null,
      heroHeadline: "Lancaster Community Chorus",
      heroSubtitle: "",
      historyText: "",
      logoFileId: "d47e0640-75b9-47e9-97e6-c28f5430bee2",
      showBrandingHeaderFooter: false,
    },
    ticketBundles: [
      {
        capacity: 100,
        eventIds: [eventId],
        graphicFileId: null,
        id: bundleId,
        priceCents: 2500,
        saleEndAt: futureIsoDate({ days: 280 }),
        title: "Season Pass",
      },
    ],
    timezone: "America/New_York",
  },
  version: 1,
};

const PIXEL_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWxsjtQAAAABJRU5ErkJggg==";

async function mockSpacingPage(page: Page): Promise<void> {
  await mockHealth(page);
  await mockAnonymousSession(page);
  await page.route("**/api/public/projection", async (route) => {
    await fulfillJson(route, spacingProjection);
  });
  // Keep the page hermetic: live commerce data would merge over the fixture.
  await page.route("**/api/public/commerce-projection", async (route) => {
    await route.fulfill({ body: "null", contentType: "application/json", status: 404 });
  });
  await page.route("**/api/public/tickets/order*", async (route) => {
    await route.fulfill({
      body: JSON.stringify(receiptResponse),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/public/media/**", async (route) => {
    await route.fulfill({
      body: Buffer.from(PIXEL_PNG_BASE64, "base64"),
      contentType: "image/png",
      status: 200,
    });
  });
}

async function getLandmarkY(page: Page, selector: string): Promise<number> {
  const box = await page.locator(selector).boundingBox();
  if (!box) {
    throw new Error(`Bounding box not found for ${selector}`);
  }
  return box.y;
}

async function headerToContentGap(page: Page, contentSelector: string): Promise<number> {
  return page.evaluate((selector) => {
    const header = document.querySelector(".public-site-header");
    const content = document.querySelector(selector);
    if (!(header instanceof HTMLElement) || !(content instanceof HTMLElement)) {
      throw new Error("Missing checkout landmarks");
    }
    return content.getBoundingClientRect().top - header.getBoundingClientRect().bottom;
  }, contentSelector);
}

test.describe("public ticket checkout top spacing", () => {
  for (const viewport of [
    { height: 900, width: 1280 },
    { height: 844, width: 390 },
  ]) {
    test(`keeps a compact header gap on event and bundle pages at ${String(viewport.width)}px`, async ({
      page,
    }) => {
      await mockSpacingPage(page);
      await page.setViewportSize(viewport);

      await page.goto(`/tickets/${eventId}`);
      const breadcrumb = page.getByRole("link", { name: "← All tickets" });
      await expect(breadcrumb).toBeVisible();
      await expect(page.getByRole("button", { name: "Continue to secure payment" })).toBeVisible();
      const eventGap = await headerToContentGap(
        page,
        ".public-section--ticket-checkout > a[href='/tickets']",
      );
      expect(eventGap).toBeGreaterThan(0);
      expect(eventGap).toBeLessThan(40);

      await page.goto(`/tickets/bundles/${bundleId}`);
      await expect(breadcrumb).toBeVisible();
      const bundleGap = await headerToContentGap(
        page,
        ".public-section--ticket-checkout > a[href='/tickets']",
      );
      expect(bundleGap).toBeGreaterThan(0);
      expect(bundleGap).toBeLessThan(40);

      await page.goto("/tickets/order/success?token=tok-spacing-test");
      await expect(
        page.getByRole("heading", { name: "You're all set. Your tickets are ready." }),
      ).toBeVisible();

      if (viewport.width === 390) {
        const cardBox = await page.locator(".admission-ticket").first().boundingBox();
        expect(cardBox).not.toBeNull();
        if (cardBox) {
          // Ensure admission ticket card fits mobile screens cleanly without double-nested margins
          expect(cardBox.width).toBeGreaterThanOrEqual(350);
          expect(cardBox.x).toBeLessThanOrEqual(20);
        }
      }

      const successGap = await headerToContentGap(
        page,
        ".ticket-confirmation-section .ticket-confirmation-badge",
      );
      expect(successGap).toBeGreaterThan(0);
      expect(successGap).toBeLessThan(40);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(overflow).toBe(false);
    });
  }

  test("matches the tickets landing page top spacing", async ({ page }) => {
    await mockSpacingPage(page);
    await page.setViewportSize({ height: 900, width: 1280 });

    await page.goto("/tickets");
    await expect(page.getByRole("heading", { name: "Tickets" })).toBeVisible();
    const landingGap = await headerToContentGap(page, ".public-section--tickets > h1");

    await page.goto(`/tickets/${eventId}`);
    await expect(page.getByRole("link", { name: "← All tickets" })).toBeVisible();
    const checkoutGap = await headerToContentGap(
      page,
      ".public-section--ticket-checkout > a[href='/tickets']",
    );

    expect(Math.abs(checkoutGap - landingGap)).toBeLessThanOrEqual(8);
  });

  test("orders mobile ticket receipt landmarks with ticket first, then print, notices, summary, and return button", async ({
    page,
  }) => {
    await mockSpacingPage(page);
    await page.setViewportSize({ height: 844, width: 390 });
    await page.goto("/tickets/order/success?token=tok-spacing-test");

    await expect(
      page.getByRole("heading", { name: "You're all set. Your tickets are ready." }),
    ).toBeVisible();

    const headerY = await getLandmarkY(page, ".ticket-confirmation-hero__header");
    const ticketY = await getLandmarkY(page, ".admission-ticket");
    const printY = await getLandmarkY(page, ".ticket-confirmation-actions--mobile");
    const noticesY = await getLandmarkY(page, ".ticket-confirmation-notices");
    const summaryY = await getLandmarkY(page, ".ticket-order-summary");
    const returnY = await getLandmarkY(page, ".ticket-receipt-actions");

    expect(headerY).toBeLessThan(ticketY);
    expect(ticketY).toBeLessThan(printY);
    expect(printY).toBeLessThan(noticesY);
    expect(noticesY).toBeLessThan(summaryY);
    expect(summaryY).toBeLessThan(returnY);
  });
});

test("reviews concert gift pricing and opens a price-free gift after reload", async ({ page }) => {
  await mockSpacingPage(page);
  const quote = {
    discountAmountCents: 0,
    discountCode: null,
    discountType: null,
    discountValue: null,
    discountedSubtotalCents: 1000,
    feeCents: 66,
    originalSubtotalCents: 1000,
    originalUnitPriceCents: 1000,
    quantity: 1,
    totalCents: 1066,
  };
  await page.route("**/api/public/tickets/quote", (route) => route.fulfill({ json: quote }));
  await page.goto(`/tickets/${eventId}`);
  await expect(page.getByText("$10.00 per ticket")).toBeVisible();
  await expect(page.locator(".ticket-price-total")).toHaveText("Total $10.66");
  const headingSizes = await page.evaluate(() => {
    const h1 = document.querySelector(".public-section--ticket-checkout > h1");
    const h2 = document.querySelector(".public-section--ticket-checkout form h2");
    if (!(h1 instanceof HTMLElement) || !(h2 instanceof HTMLElement)) {
      throw new Error("Expected ticket checkout h1 and form h2");
    }
    return {
      h1: Number.parseFloat(getComputedStyle(h1).fontSize),
      h2: Number.parseFloat(getComputedStyle(h2).fontSize),
    };
  });
  expect(headingSizes.h1).toBeGreaterThan(headingSizes.h2);
  await page.getByRole("checkbox", { name: "Give as a gift" }).check();
  await expect(page.getByLabel("Recipient email")).toBeVisible();
  await page.getByRole("radio", { name: /share it myself/ }).check();
  await expect(page.getByLabel("Recipient email")).toHaveCount(0);
  await page.route("**/api/public/tickets/gift", (route) =>
    route.fulfill({
      json: {
        sender: "Wes",
        message: "Enjoy the concert!",
        title: "Winter Concert",
        startsAt: futureIsoDate({ days: 20 }),
        timezone: "America/New_York",
        venue: "Concert Hall",
        quantity: 2,
        scanToken: "test-gift-admission",
        walletAvailable: true,
        canClaim: true,
      },
    }),
  );
  await page.goto("/tickets/order/success#gift=test-gift");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Your gift tickets" })).toBeVisible();
  await page.getByText("View tickets", { exact: true }).click();
  await expect(page.getByRole("img", { name: "Concert admission QR code" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add to Wallet" })).toBeVisible();
  await expect(page.getByText(/\$\d/)).toHaveCount(0);
});

test("asks the buyer to review a new total before submitting an emailed gift", async ({ page }) => {
  await mockSpacingPage(page);
  let unit = 1000;
  const totals: number[] = [];
  await page.route("**/api/public/tickets/quote", (route) =>
    route.fulfill({
      json: {
        discountAmountCents: 0,
        discountCode: null,
        discountType: null,
        discountValue: null,
        discountedSubtotalCents: unit,
        feeCents: 50,
        originalSubtotalCents: unit,
        originalUnitPriceCents: unit,
        quantity: 1,
        totalCents: unit + 50,
      },
    }),
  );
  await page.route("**/api/public/tickets/checkout", async (route) => {
    const body: unknown = route.request().postDataJSON();
    if (
      typeof body !== "object" ||
      body === null ||
      !("expectedTotalCents" in body) ||
      typeof body.expectedTotalCents !== "number"
    )
      throw new Error("Missing reviewed total");
    expect(body).toMatchObject({
      gift: {
        mode: "email",
        recipientName: "Jamie",
        recipientEmail: "jamie@example.test",
        message: "Enjoy the concert!",
      },
    });
    totals.push(body.expectedTotalCents);
    if (totals.length === 1) {
      unit = 1200;
      await route.fulfill({
        status: 409,
        json: {
          code: "ticket_price_changed",
          message: "Review the updated total.",
          requestId: crypto.randomUUID(),
        },
      });
      return;
    }
    await route.fulfill({
      status: 409,
      json: {
        code: "ticket_sales_closed",
        message: "Sales closed.",
        requestId: crypto.randomUUID(),
      },
    });
  });
  await page.goto(`/tickets/${eventId}`);
  await expect(page.locator(".ticket-price-total")).toContainText("$10.50");
  await page.getByLabel("Name on order").fill("Buyer");
  await page.getByLabel("Email", { exact: true }).fill("buyer@example.test");
  await page.getByLabel("Confirm email").fill("buyer@example.test");
  await page.getByLabel("Give as a gift").check();
  await page.getByLabel("Recipient name").fill("Jamie");
  await page.getByLabel("Recipient email").fill("jamie@example.test");
  await page.getByLabel("Gift message").fill("Enjoy the concert!");
  const submit = page.getByRole("button", { name: "Pay & email gift" });
  await submit.click();
  await expect(page.locator(".ticket-price-total")).toContainText("$12.50");
  expect(totals).toEqual([1050]);
  await submit.click();
  await expect(page.getByRole("alert")).toContainText("Sales closed.");
  expect(totals).toEqual([1050, 1250]);
});
