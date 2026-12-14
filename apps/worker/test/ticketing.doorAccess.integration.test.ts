import {
  doorAccessExchangeResponseSchema,
  doorAccessSnapshotResponseSchema,
  publicTicketPurchaseResponseSchema,
  ticketCheckoutResponseSchema,
  ticketDoorAccessStatusResponseSchema,
  ticketScanResponseSchema,
} from "@choir/contracts";
import { doorAccessPathSlug } from "@choir/domain";
import {
  futureIsoDate,
  pastIsoDate,
  readEmailOneTimeCode,
  seedAuthUser,
  signInWithOtp,
} from "@choir/testkit";
import { runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { readCapturedPlatformEmailsForTest } from "../src/auth/platformEmail";
import type { OrganizationStore } from "../src/organization/OrganizationStore";
import {
  api,
  database,
  exports,
  jsonWrite,
  setupTicketingIntegration,
  signIn,
  stores,
  teardownTicketingIntegration,
} from "./ticketing.integration.fixture";

function parseSharePath(sharePath: string): { readonly code: string; readonly slug: string } {
  const [pathname, code = ""] = sharePath.split("#");
  const slug = doorAccessPathSlug(pathname ?? "");
  if (!slug || !code) {
    throw new Error(`Invalid door share path: ${sharePath}`);
  }
  return { code, slug };
}

async function createTicketedPerformance(
  cookie: string,
  title: string,
  startsAt: string,
  ticketCapacity: number | null = 100,
): Promise<string> {
  const venueRes = await jsonWrite(
    "alpha.localhost",
    "/api/organization/venues",
    "POST",
    { address: "1 Stage Road", name: "Main Hall" },
    cookie,
  );
  expect(venueRes.status).toBe(201);
  const venue: { readonly id: string } = await venueRes.json();
  const response = await jsonWrite(
    "alpha.localhost",
    "/api/organization/events",
    "POST",
    {
      advancePriceCents: 2000,
      dayOfPriceCents: 2500,
      details: "",
      doorsOpenTime: "18:30",
      durationMinutes: 90,
      isTicketingEnabled: true,
      location: "Main Sanctuary",
      parentPerformanceId: null,
      publicDetails: "",
      publicGraphicFileId: null,
      publishOnWebsite: true,
      rsvpDeadlineDate: startsAt.slice(0, 10),
      setList: [],
      setListApproved: false,
      startsAt,
      ticketCapacity,
      title,
      type: "Performance",
      venueId: venue.id,
    },
    cookie,
  );
  expect(response.status).toBe(201);
  const body: { readonly id: string } = await response.json();
  return body.id;
}

describe("Performance Door Access QR", () => {
  beforeEach(setupTicketingIntegration);
  afterEach(teardownTicketingIntegration);

  it("supports admin generation, rotation, revocation, live redacted sales monitoring, scanning, and redacted CSV export", async () => {
    const cookie = await signIn();

    const winterId = await createTicketedPerformance(
      cookie,
      "Winter Candlelight Concert",
      futureIsoDate({ days: 10 }),
      150,
    );
    const springId = await createTicketedPerformance(
      cookie,
      "Spring Gala",
      futureIsoDate({ days: 30 }),
      120,
    );

    // Create a bundle covering both performances and sell tickets for both + gift order.
    const bundleRes = await jsonWrite(
      "alpha.localhost",
      "/api/organization/tickets/bundles",
      "POST",
      {
        capacity: 40,
        eventIds: [winterId, springId],
        isActive: true,
        priceCents: 3500,
        saleEndAt: futureIsoDate({ days: 9 }),
        title: "Season Pass",
      },
      cookie,
    );
    expect(bundleRes.status).toBe(200);
    const bundle: { readonly id: string } = await bundleRes.json();

    const singleCheckoutRes = await jsonWrite(
      "alpha.localhost",
      "/api/public/tickets/checkout",
      "POST",
      {
        buyerEmail: "alice.secret@example.test",
        buyerName: "Alice Patron",
        checkoutRequestId: crypto.randomUUID(),
        eventId: winterId,
        gift: {
          message: "Enjoy!",
          mode: "share",
          recipientName: "Bob Guest",
        },
        quantity: 2,
      },
    );
    expect(singleCheckoutRes.status).toBe(201);
    const singleCheckout = ticketCheckoutResponseSchema.parse(await singleCheckoutRes.json());

    const singleReceiptRes = await exports.default.fetch(
      api(
        "alpha.localhost",
        `/api/public/tickets/order?token=${encodeURIComponent(singleCheckout.successToken)}`,
      ),
    );
    expect(singleReceiptRes.status).toBe(200);
    const singleReceipt = publicTicketPurchaseResponseSchema.parse(await singleReceiptRes.json());
    const validScanToken = singleReceipt.scanToken ?? "";
    expect(validScanToken.length).toBeGreaterThan(10);

    const bundleCheckoutRes = await jsonWrite(
      "alpha.localhost",
      "/api/public/tickets/checkout",
      "POST",
      {
        bundleId: bundle.id,
        buyerEmail: "carol.secret@example.test",
        buyerName: "Carol Bundler",
        checkoutRequestId: crypto.randomUUID(),
        quantity: 3,
      },
    );
    expect(bundleCheckoutRes.status).toBe(201);

    const springCheckoutRes = await jsonWrite(
      "alpha.localhost",
      "/api/public/tickets/checkout",
      "POST",
      {
        buyerEmail: "dave.other@example.test",
        buyerName: "Dave SpringOnly",
        checkoutRequestId: crypto.randomUUID(),
        eventId: springId,
        quantity: 1,
      },
    );
    expect(springCheckoutRes.status).toBe(201);
    const springCheckout = ticketCheckoutResponseSchema.parse(await springCheckoutRes.json());
    const springReceiptRes = await exports.default.fetch(
      api(
        "alpha.localhost",
        `/api/public/tickets/order?token=${encodeURIComponent(springCheckout.successToken)}`,
      ),
    );
    const springReceipt = publicTicketPurchaseResponseSchema.parse(await springReceiptRes.json());

    // Initial status is "none".
    const initialStatusRes = await exports.default.fetch(
      api("alpha.localhost", `/api/organization/tickets/events/${winterId}/door-access`, cookie),
    );
    expect(initialStatusRes.status).toBe(200);
    const initialStatus = ticketDoorAccessStatusResponseSchema.parse(await initialStatusRes.json());
    expect(initialStatus.status).toBe("none");
    expect(initialStatus.active).toBe(false);
    expect(initialStatus.sharePath).toBeNull();

    // Generate Door Access QR.
    const createRes = await jsonWrite(
      "alpha.localhost",
      `/api/organization/tickets/events/${winterId}/door-access`,
      "POST",
      {},
      cookie,
    );
    expect(createRes.status).toBe(200);
    const created = ticketDoorAccessStatusResponseSchema.parse(await createRes.json());
    expect(created.active).toBe(true);
    expect(created.status).toBe("active");
    expect(created.sharePath).toMatch(/^\/door\/winter-candlelight-concert#[A-Za-z0-9_-]{22}$/);

    // Non-rotating POST returns the same active sharePath.
    const secondCreateRes = await jsonWrite(
      "alpha.localhost",
      `/api/organization/tickets/events/${winterId}/door-access`,
      "POST",
      { rotate: false },
      cookie,
    );
    expect(secondCreateRes.status).toBe(200);
    const secondCreated = ticketDoorAccessStatusResponseSchema.parse(await secondCreateRes.json());
    expect(secondCreated.sharePath).toBe(created.sharePath);

    // Exchange { slug, code } with no sign-in cookie.
    const share1 = parseSharePath(created.sharePath ?? "");
    const exchangeRes = await jsonWrite(
      "alpha.localhost",
      "/api/public/door/exchange",
      "POST",
      share1,
    );
    expect(exchangeRes.status).toBe(200);
    expect(exchangeRes.headers.get("referrer-policy")).toBe("no-referrer");
    expect(exchangeRes.headers.get("cache-control")).toBe("no-store");
    const exchanged = doorAccessExchangeResponseSchema.parse(await exchangeRes.json());

    // Cross-organization replay of both share code and exchanged token fails closed.
    const crossOrgExchange = await jsonWrite(
      "bravo.localhost",
      "/api/public/door/exchange",
      "POST",
      share1,
    );
    expect(crossOrgExchange.status).toBe(404);
    const crossOrgOrders = await jsonWrite("bravo.localhost", "/api/public/door/orders", "POST", {
      token: exchanged.token,
    });
    expect(crossOrgOrders.status).toBe(404);

    // Door sales snapshot returns only Winter Concert orders (single + bundle) and NO emails or amounts.
    const ordersRes = await jsonWrite("alpha.localhost", "/api/public/door/orders", "POST", {
      token: exchanged.token,
    });
    expect(ordersRes.status).toBe(200);
    expect(ordersRes.headers.get("referrer-policy")).toBe("no-referrer");
    const ordersRawText = await ordersRes.text();
    expect(ordersRawText).not.toContain("alice.secret@example.test");
    expect(ordersRawText).not.toContain("carol.secret@example.test");
    expect(ordersRawText).not.toContain("amountPaidCents");
    expect(ordersRawText).not.toContain("buyerEmail");
    expect(ordersRawText).not.toContain("Dave SpringOnly");

    const snapshot = doorAccessSnapshotResponseSchema.parse(JSON.parse(ordersRawText));
    expect(snapshot.performance.id).toBe(winterId);
    expect(snapshot.performance.ticketCapacity).toBe(150);
    expect(snapshot.orders).toHaveLength(2);
    expect(snapshot.orders.map((o) => o.buyerName).toSorted()).toEqual([
      "Alice Patron",
      "Carol Bundler",
    ]);

    // Scan valid ticket QR for Winter Concert -> valid!
    const scanValidRes = await jsonWrite("alpha.localhost", "/api/public/door/scan", "POST", {
      doorToken: exchanged.token,
      token: validScanToken,
    });
    expect(scanValidRes.status).toBe(200);
    expect(ticketScanResponseSchema.parse(await scanValidRes.json())).toMatchObject({
      buyerName: "Alice Patron",
      eventId: winterId,
      quantity: 2,
      valid: true,
    });

    // Scan manual 12-char ticket number -> valid!
    const manualRes = await jsonWrite("alpha.localhost", "/api/public/door/scan", "POST", {
      doorToken: exchanged.token,
      ticketNumber: singleCheckout.purchase.id.slice(-12).toUpperCase(),
    });
    expect(manualRes.status).toBe(200);
    expect(ticketScanResponseSchema.parse(await manualRes.json())).toMatchObject({
      buyerName: "Alice Patron",
      eventId: winterId,
      quantity: 2,
      valid: true,
    });

    // Scan Spring Gala ticket against Winter Concert door link -> wrong_event!
    const wrongEventRes = await jsonWrite("alpha.localhost", "/api/public/door/scan", "POST", {
      doorToken: exchanged.token,
      token: springReceipt.scanToken ?? "",
    });
    expect(wrongEventRes.status).toBe(200);
    expect(ticketScanResponseSchema.parse(await wrongEventRes.json())).toMatchObject({
      reason: "wrong_event",
      valid: false,
    });

    // Download redacted Will-Call CSV (names & quantities only — no emails, no amounts, no IDs).
    const csvRes = await jsonWrite("alpha.localhost", "/api/public/door/will-call", "POST", {
      token: exchanged.token,
    });
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get("content-type")).toContain("text/csv");
    expect(csvRes.headers.get("content-disposition")).toContain(
      "door-will-call-winter-candlelight-concert",
    );
    const csvBody = await csvRes.text();
    expect(csvBody).toContain('"Name","Last Name","Quantity","Status","Type"');
    expect(csvBody).toContain('"Carol Bundler","Bundler","3","Paid","Bundle"');
    expect(csvBody).toContain('"Alice Patron","Patron","","Gift for Bob Guest","Single"');
    expect(csvBody).toContain('"Bob Guest","Guest","2","Gift from Alice Patron","Single"');
    expect(csvBody).toContain("Export created at ");
    expect(csvBody).not.toContain("alice.secret@example.test");
    expect(csvBody).not.toContain("carol.secret@example.test");
    expect(csvBody).not.toContain("40.00");
    expect(csvBody).not.toContain(singleCheckout.purchase.id);

    // Rotate immediately invalidates old share code and old exchanged door token.
    const rotateRes = await jsonWrite(
      "alpha.localhost",
      `/api/organization/tickets/events/${winterId}/door-access`,
      "POST",
      { rotate: true },
      cookie,
    );
    expect(rotateRes.status).toBe(200);
    const rotated = ticketDoorAccessStatusResponseSchema.parse(await rotateRes.json());
    expect(rotated.sharePath).not.toBe(created.sharePath);
    expect(rotated.active).toBe(true);

    expect(
      (await jsonWrite("alpha.localhost", "/api/public/door/exchange", "POST", share1)).status,
    ).toBe(404);
    expect(
      (
        await jsonWrite("alpha.localhost", "/api/public/door/orders", "POST", {
          token: exchanged.token,
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await jsonWrite("alpha.localhost", "/api/public/door/scan", "POST", {
          doorToken: exchanged.token,
          token: "bogus.token",
        })
      ).status,
    ).toBe(404);

    // New rotated link works, then revoke immediately invalidates it too.
    const share2 = parseSharePath(rotated.sharePath ?? "");
    const exchanged2 = doorAccessExchangeResponseSchema.parse(
      await (
        await jsonWrite("alpha.localhost", "/api/public/door/exchange", "POST", share2)
      ).json(),
    );
    expect(
      (
        await jsonWrite("alpha.localhost", "/api/public/door/orders", "POST", {
          token: exchanged2.token,
        })
      ).status,
    ).toBe(200);

    const revokeRes = await exports.default.fetch(
      api("alpha.localhost", `/api/organization/tickets/events/${winterId}/door-access`, cookie, {
        method: "DELETE",
      }),
    );
    expect(revokeRes.status).toBe(200);
    const revoked = ticketDoorAccessStatusResponseSchema.parse(await revokeRes.json());
    expect(revoked.active).toBe(false);
    expect(revoked.status).toBe("revoked");
    expect(revoked.sharePath).toBeNull();

    expect(
      (await jsonWrite("alpha.localhost", "/api/public/door/exchange", "POST", share2)).status,
    ).toBe(404);
    expect(
      (
        await jsonWrite("alpha.localhost", "/api/public/door/orders", "POST", {
          token: exchanged2.token,
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await jsonWrite("alpha.localhost", "/api/public/door/will-call", "POST", {
          token: exchanged2.token,
        })
      ).status,
    ).toBe(404);

    // Verify audit trail captured creation, rotation, revocation, and door scans.
    const stub = stores.get(stores.idFromName("organization-alpha"));
    const auditActions = await runInDurableObject<OrganizationStore, readonly string[]>(
      stub,
      (_instance, state) =>
        state.storage.sql
          .exec<{ readonly action: string }>(
            `SELECT action FROM audit_events
             WHERE action LIKE 'ticket.door_access.%' OR actor_type = 'door_access'
             ORDER BY occurred_at, id`,
          )
          .toArray()
          .map((r) => r.action),
    );
    expect(auditActions).toContain("ticket.door_access.created");
    expect(auditActions).toContain("ticket.door_access.rotated");
    expect(auditActions).toContain("ticket.door_access.revoked");
    expect(auditActions).toContain("ticket.scan.validated");
  });

  it("forbids Box Office users from managing door access QR codes and blocks expired performances", async () => {
    const adminCookie = await signIn();
    const upcomingId = await createTicketedPerformance(
      adminCookie,
      "Upcoming Showcase",
      futureIsoDate({ days: 5 }),
      80,
    );
    const pastId = await createTicketedPerformance(
      adminCookie,
      "Past Concert",
      pastIsoDate({ days: 3 }),
      80,
    );

    // Performance >24h past start rejects door access generation with 409.
    const expiredRes = await jsonWrite(
      "alpha.localhost",
      `/api/organization/tickets/events/${pastId}/door-access`,
      "POST",
      {},
      adminCookie,
    );
    expect(expiredRes.status).toBe(409);

    // Seed a standalone Box Office account in Alpha and verify it gets 403 on all door-access management routes.
    await seedAuthUser(database, "box-office-user", "boxoffice@example.test", "Box Office Staff");
    await database
      .prepare(
        `INSERT INTO member (id, organizationId, userId, role, createdAt, websiteEditor, boxOffice)
         VALUES ('mem-box-office', 'organization-alpha', 'box-office-user', 'box_office', ?, 0, 0)`,
      )
      .bind(new Date().toISOString())
      .run();
    const boxOfficeCookie = await signInWithOtp(
      exports.default,
      "alpha.localhost",
      "boxoffice@example.test",
      (email) => readEmailOneTimeCode(readCapturedPlatformEmailsForTest(), email),
    );

    const getRes = await exports.default.fetch(
      api(
        "alpha.localhost",
        `/api/organization/tickets/events/${upcomingId}/door-access`,
        boxOfficeCookie,
      ),
    );
    expect(getRes.status).toBe(403);

    const postRes = await jsonWrite(
      "alpha.localhost",
      `/api/organization/tickets/events/${upcomingId}/door-access`,
      "POST",
      {},
      boxOfficeCookie,
    );
    expect(postRes.status).toBe(403);

    const deleteRes = await exports.default.fetch(
      api(
        "alpha.localhost",
        `/api/organization/tickets/events/${upcomingId}/door-access`,
        boxOfficeCookie,
        { method: "DELETE" },
      ),
    );
    expect(deleteRes.status).toBe(403);
  });

  it("reflects refunded tickets, blocks canceled performances immediately, and sets no-referrer/noindex on /door shells", async () => {
    const cookie = await signIn();
    const concertId = await createTicketedPerformance(
      cookie,
      "Autumn Recital",
      futureIsoDate({ days: 7 }),
      50,
    );

    const checkoutRes = await jsonWrite("alpha.localhost", "/api/public/tickets/checkout", "POST", {
      buyerEmail: "refund.patron@example.test",
      buyerName: "Morgan Patron",
      checkoutRequestId: crypto.randomUUID(),
      eventId: concertId,
      quantity: 2,
    });
    expect(checkoutRes.status).toBe(201);
    const checkout = ticketCheckoutResponseSchema.parse(await checkoutRes.json());
    const receiptRes = await exports.default.fetch(
      api(
        "alpha.localhost",
        `/api/public/tickets/order?token=${encodeURIComponent(checkout.successToken)}`,
      ),
    );
    const receipt = publicTicketPurchaseResponseSchema.parse(await receiptRes.json());

    const doorRes = await jsonWrite(
      "alpha.localhost",
      `/api/organization/tickets/events/${concertId}/door-access`,
      "POST",
      {},
      cookie,
    );
    const doorStatus = ticketDoorAccessStatusResponseSchema.parse(await doorRes.json());
    const share = parseSharePath(doorStatus.sharePath ?? "");

    // /door/<slug> HTML shell sets Referrer-Policy: no-referrer and X-Robots-Tag: noindex.
    const shellRes = await exports.default.fetch(api("alpha.localhost", `/door/${share.slug}`));
    expect(shellRes.status).toBe(200);
    expect(shellRes.headers.get("referrer-policy")).toBe("no-referrer");
    expect(shellRes.headers.get("x-robots-tag")).toBe("noindex");

    const exchanged = doorAccessExchangeResponseSchema.parse(
      await (await jsonWrite("alpha.localhost", "/api/public/door/exchange", "POST", share)).json(),
    );

    // Refund the ticket as admin.
    const refundRes = await exports.default.fetch(
      api("alpha.localhost", `/api/organization/tickets/${checkout.purchase.id}/refund`, cookie, {
        method: "POST",
      }),
    );
    expect(refundRes.status).toBe(200);

    // Door scan rejects the refunded ticket with not_paid, and CSV excludes refunded orders.
    const scanRes = await jsonWrite("alpha.localhost", "/api/public/door/scan", "POST", {
      doorToken: exchanged.token,
      token: receipt.scanToken ?? "",
    });
    expect(scanRes.status).toBe(200);
    expect(ticketScanResponseSchema.parse(await scanRes.json())).toMatchObject({
      reason: "not_paid",
      valid: false,
    });

    const csvRes = await jsonWrite("alpha.localhost", "/api/public/door/will-call", "POST", {
      token: exchanged.token,
    });
    expect(csvRes.status).toBe(200);
    expect(await csvRes.text()).not.toContain("Morgan Patron");

    // Canceling the performance immediately invalidates active door access tokens.
    const cancelRes = await jsonWrite(
      "alpha.localhost",
      `/api/organization/events/${concertId}/cancel`,
      "POST",
      {},
      cookie,
    );
    expect(cancelRes.status).toBe(200);

    expect(
      (
        await jsonWrite("alpha.localhost", "/api/public/door/orders", "POST", {
          token: exchanged.token,
        })
      ).status,
    ).toBe(404);
    expect(
      (await jsonWrite("alpha.localhost", "/api/public/door/exchange", "POST", share)).status,
    ).toBe(404);
  });
});
