import { expect, test } from "@playwright/test";
import { installOrganizationApi } from "./fixtures/apiMocks";
import { fulfillJson } from "./fixtures/session";
import { adminOrder } from "./support/ticketingFixtures";

const requestId = "92929292-9292-4292-8292-929292929292";

for (const theme of ["light", "dark"] as const) {
  test(`renders compact mobile dues and seasons cards in ${theme} theme`, async ({
    page,
  }, testInfo) => {
    const api = await installOrganizationApi(page, { role: "administrator", strict: false });
    const seasonId = "11111111-1111-4111-8111-111111111111";
    const profileId = api.profiles.get()[0]?.id ?? "22222222-2222-4222-8222-222222222222";
    await page.route("**/api/organization/seasons", (route) =>
      fulfillJson(route, {
        requestId,
        seasons: [
          {
            createdAt: "2026-08-01T00:00:00.000Z",
            duesAmountCents: 2000,
            endsAt: "2027-05-31T00:00:00.000Z",
            id: seasonId,
            isActive: true,
            name: "Christmas '26/ H&E '27",
            startsAt: "2026-09-01T00:00:00.000Z",
            updatedAt: "2026-08-01T00:00:00.000Z",
          },
        ],
      }),
    );
    await page.route("**/api/organization/dues", (route) =>
      fulfillJson(route, {
        dues: [
          {
            amountCents: 2000,
            createdAt: "2026-10-27T12:00:00.000Z",
            feeCents: 0,
            id: "33333333-3333-4333-8333-333333333333",
            paidAt: "2026-10-27T12:00:00.000Z",
            paymentMethod: "cash",
            profileId,
            seasonId,
            sharedCheckout: false,
            status: "paid",
            updatedAt: "2026-10-27T12:00:00.000Z",
          },
        ],
        requestId,
      }),
    );

    await page.addInitScript((value) => {
      window.localStorage.setItem(`choir-theme:${window.location.hostname}`, value);
    }, theme);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/admin/seasons");

    await expect(page.locator(".dues-mobile-summary")).toBeVisible();
    const duesCards = page.locator(".data-table-card--custom");
    await expect(duesCards.first()).toBeVisible();
    await expect(page.locator(".data-table-card__field")).toHaveCount(0);

    // Inline Refund confirmation opens inside the card
    await duesCards.first().getByRole("button", { name: "Refund", exact: true }).click();
    await expect(page.getByRole("button", { name: "Confirm refund" })).toBeVisible();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();

    // Switch to Seasons tab and verify compact season card + overflow menu
    await page.getByRole("tab", { name: "Seasons" }).click();
    const seasonCard = page.locator(".season-mobile-card").first();
    await expect(seasonCard).toBeVisible();
    await seasonCard.getByRole("button", { name: /Actions for/i }).click();
    await expect(page.getByRole("menuitem", { name: "Edit season" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Delete season" })).toBeVisible();
    await page.keyboard.press("Escape");

    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: testInfo.outputPath(`dues-mobile-${theme}.png`) });
  });

  test(`renders compact mobile live ticket sales feed in ${theme} theme`, async ({
    page,
  }, testInfo) => {
    const api = await installOrganizationApi(page, { role: "administrator", strict: false });
    const concert = api.events.get()[0];
    if (concert) {
      api.events.set([
        { ...concert, isTicketingEnabled: true, ticketCapacity: 250 },
        ...api.events.get().slice(1),
      ]);
    }
    await page.route("**/api/organization/tickets/orders**", (route) =>
      fulfillJson(route, {
        orders: [
          {
            ...adminOrder,
            amountPaidCents: 1066,
            buyerEmail: "rathgaberc@aol.com",
            buyerName: "Christie Rathgaber",
            eventId: concert?.id ?? adminOrder.eventId,
            eventTitle: concert?.title ?? adminOrder.eventTitle,
            quantity: 1,
          },
        ],
        requestId,
      }),
    );

    await page.addInitScript((value) => {
      window.localStorage.setItem(`choir-theme:${window.location.hostname}`, value);
    }, theme);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/admin/ticketing");

    await expect(page.locator(".ticket-mobile-live-pill")).toBeVisible();
    await expect(page.locator(".ticket-mobile-kpis")).toBeVisible();

    const orderCard = page.locator(".ticketing-sales-table .data-table-card--custom").first();
    await expect(orderCard).toBeVisible();
    await expect(page.locator(".ticketing-sales-table .data-table-card__field")).toHaveCount(0);

    // Tap card to expand order details and reveal Resend + Refund order
    await orderCard.click();
    const details = page.locator(".data-table-card__expanded .ticket-sales-details").first();
    await expect(details).toBeVisible();
    await expect(details.getByRole("button", { name: "Resend" })).toBeVisible();
    await expect(details.getByRole("button", { name: "Refund order" })).toBeVisible();

    // Refunded pill toggles aria-pressed cleanly
    const refundedToggle = page.getByRole("button", { name: "Refunded", exact: true });
    await expect(refundedToggle).toHaveAttribute("aria-pressed", "false");
    await refundedToggle.click();
    await expect(refundedToggle).toHaveAttribute("aria-pressed", "true");

    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: testInfo.outputPath(`tickets-mobile-${theme}.png`) });
  });
}
