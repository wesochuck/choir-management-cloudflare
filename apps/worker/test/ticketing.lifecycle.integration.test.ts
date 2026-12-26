import {
  organizationEventSchema,
  organizationTicketOrderSchema,
  organizationTicketOrdersResponseSchema,
  organizationVenueSchema,
  publicTicketPurchaseResponseSchema,
  publishedOrganizationProjectionSchema,
  ticketCheckoutResponseSchema,
  ticketScanResponseSchema,
} from "@choir/contracts";
import { env, exports } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { router } from "../src/router";
import { issueSignedLink } from "../src/security/signedLinks";
import type { OrganizationStore } from "../src/organization/OrganizationStore";
import {
  setupTicketingIntegration,
  teardownTicketingIntegration,
  stores,
  api,
  jsonWrite,
  signIn,
  deliverQueuedTicketNotification,
} from "./ticketing.integration.fixture";

beforeEach(async () => setupTicketingIntegration());
afterEach(async () => teardownTicketingIntegration());

describe("Organization ticketing lifecycle", () => {
  it("creates replay-safe isolated fake orders with capacity and signed receipt protection", async () => {
    const cookie = await signIn();
    const setupHealth = await exports.default.fetch(
      api("alpha.localhost", "/api/setup/health", cookie),
    );
    expect(setupHealth.status).toBe(200);
    expect(await setupHealth.json()).toMatchObject({ organizationId: "organization-alpha" });
    const maintenance = await jsonWrite(
      "alpha.localhost",
      "/api/platform/maintenance/run",
      "POST",
      {},
      cookie,
    );
    expect(maintenance.status).toBe(200);
    expect(await maintenance.json()).toMatchObject({
      organizationId: "organization-alpha",
      success: true,
    });
    const stripeWebhook = await jsonWrite("alpha.localhost", "/api/webhook/stripe", "POST", {
      id: "evt_fake",
      type: "checkout.session.completed",
    });
    expect(stripeWebhook.status).toBe(200);
    expect(await stripeWebhook.json()).toMatchObject({ mode: "fake", received: true });
    const venue = organizationVenueSchema.parse(
      await (
        await jsonWrite(
          "alpha.localhost",
          "/api/organization/venues",
          "POST",
          { address: "1 Stage Road", name: "Main Hall" },
          cookie,
        )
      ).json(),
    );
    const event = organizationEventSchema.parse(
      await (
        await jsonWrite(
          "alpha.localhost",
          "/api/organization/events",
          "POST",
          {
            advancePriceCents: 2_000,
            dayOfPriceCents: 2_500,
            details: "Private backstage details",
            doorsOpenTime: "",
            durationMinutes: 90,
            isTicketingEnabled: true,
            location: "Downtown",
            parentPerformanceId: null,
            publicDetails: "A public concert.",
            publicGraphicFileId: null,
            publishOnWebsite: true,
            setList: [],
            setListApproved: false,
            startsAt: "2027-12-20T00:00:00.000Z",
            ticketCapacity: 3,
            title: "Winter Tickets",
            type: "Performance",
            rsvpDeadlineDate: "2030-01-01",
            venueId: venue.id,
          },
          cookie,
        )
      ).json(),
    );
    expect(
      (
        await exports.default.fetch(
          api("alpha.localhost", "/api/organization/website/publish", cookie, { method: "POST" }),
        )
      ).status,
    ).toBe(200);
    const projection = publishedOrganizationProjectionSchema.parse(
      await (
        await exports.default.fetch(api("tickets.example.test", "/api/public/projection"))
      ).json(),
    );
    expect(projection.payload.performances[0]).toMatchObject({
      advancePriceCents: 2_000,
      id: event.id,
      isTicketingEnabled: true,
      ticketCapacity: 3,
    });
    expect(JSON.stringify(projection)).not.toContain("Private backstage details");

    const checkoutRequestId = "88888888-8888-4888-8888-888888888888";
    const checkoutBody = {
      buyerEmail: "buyer@example.test",
      buyerName: "Ticket Buyer",
      gift: { mode: "share", recipientName: "Concert Guest", message: "Enjoy the show!" },
      checkoutRequestId,
      eventId: event.id,
      marketingOptIn: true,
      quantity: 2,
    };
    const priceMismatch = await stores
      .get(stores.idFromName("organization-alpha"))
      .fetch("https://organization.internal/internal/ticketing/manage", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "create_fake_checkout",
          organizationId: "organization-alpha",
          purchaseId: crypto.randomUUID(),
          providerSessionId: "fake_price_review",
          checkout: { ...checkoutBody, expectedTotalCents: 1 },
        }),
      });
    expect(priceMismatch.status).toBe(409);
    expect(await priceMismatch.json()).toMatchObject({ code: "ticket_price_changed" });
    const firstResponse = await jsonWrite(
      "tickets.example.test",
      "/api/public/tickets/checkout",
      "POST",
      checkoutBody,
    );
    expect(firstResponse.status).toBe(201);
    const first = ticketCheckoutResponseSchema.parse(await firstResponse.json());
    expect(first).toMatchObject({
      checkoutMode: "fake",
      purchase: {
        buyerName: "Ticket Buyer",
        eventId: event.id,
        quantity: 2,
        status: "paid",
        unitPriceCents: 2_000,
        venueAddress: "1 Stage Road",
        venueName: "Main Hall",
      },
    });
    expect(first.url).toContain("http://tickets.example.test/tickets/order/success?token=");
    await deliverQueuedTicketNotification("organization-alpha");
    expect(
      await runInDurableObject<OrganizationStore, Record<string, SqlStorageValue>>(
        stores.get(stores.idFromName("organization-alpha")),
        (_instance, state) =>
          state.storage.sql
            .exec<Record<string, SqlStorageValue>>(
              `SELECT kind, status, provider_message_id AS providerMessageId
               FROM ticket_notifications WHERE purchase_id = ?`,
              first.purchase.id,
            )
            .one(),
      ),
    ).toMatchObject({
      kind: "confirmation",
      providerMessageId: expect.stringContaining("fake:"),
      status: "sent",
    });
    expect(
      (
        await exports.default.fetch(
          api(
            "alpha.localhost",
            `/api/organization/tickets/${first.purchase.id}/confirmation`,
            cookie,
            { method: "POST" },
          ),
        )
      ).status,
    ).toBe(200);
    await deliverQueuedTicketNotification("organization-alpha");
    expect(
      await runInDurableObject<OrganizationStore, number>(
        stores.get(stores.idFromName("organization-alpha")),
        (_instance, state) =>
          state.storage.sql
            .exec<Record<string, SqlStorageValue> & { count: number }>(
              "SELECT COUNT(*) AS count FROM ticket_notifications WHERE purchase_id = ? AND kind = 'confirmation' AND status = 'sent'",
              first.purchase.id,
            )
            .one().count,
      ),
    ).toBe(2);
    const resend = await jsonWrite(
      "alpha.localhost",
      `/api/organization/tickets/${encodeURIComponent(first.purchase.id)}/confirmation`,
      "POST",
      { recipientEmail: "replacement@example.test" },
      cookie,
    );
    expect(resend.status).toBe(200);
    expect(
      await runInDurableObject<OrganizationStore, string>(
        stores.get(stores.idFromName("organization-alpha")),
        (_instance, state) =>
          state.storage.sql
            .exec<{ destination: string }>(
              "SELECT destination FROM ticket_notifications WHERE purchase_id = ? ORDER BY created_at DESC LIMIT 1",
              first.purchase.id,
            )
            .one().destination,
      ),
    ).toBe("replacement@example.test");

    expect(
      (
        await jsonWrite(
          "alpha.localhost",
          `/api/organization/events/${event.id}`,
          "PUT",
          { ...event, ticketCapacity: 1 },
          cookie,
        )
      ).status,
    ).toBe(409);

    const replay = ticketCheckoutResponseSchema.parse(
      await (
        await jsonWrite("alpha.localhost", "/api/public/tickets/checkout", "POST", checkoutBody)
      ).json(),
    );
    expect(replay.purchase.id).toBe(first.purchase.id);
    expect(
      (
        await jsonWrite("alpha.localhost", "/api/public/tickets/checkout", "POST", {
          ...checkoutBody,
          quantity: 1,
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await jsonWrite("tickets.example.test", "/api/public/tickets/checkout", "POST", {
          ...checkoutBody,
          checkoutRequestId: crypto.randomUUID(),
          quantity: 2,
        })
      ).status,
    ).toBe(409);

    const receipt = publicTicketPurchaseResponseSchema.parse(
      await (
        await exports.default.fetch(
          api(
            "tickets.example.test",
            `/api/public/tickets/order?token=${encodeURIComponent(first.successToken)}`,
          ),
        )
      ).json(),
    );
    expect(receipt.id).toBe(first.purchase.id);
    expect(receipt.scanToken).toBeTruthy();
    expect(receipt.walletAvailable).toBe(false);
    expect(receipt.giftMode).toBe("share");
    expect(receipt.recipientName).toBe("Concert Guest");
    expect(receipt.giftMessage).toBe("Enjoy the show!");
    expect(receipt.recipientEmail).toBeUndefined();
    const giftToken = new URLSearchParams(new URL(receipt.giftUrl ?? "").hash.slice(1)).get("gift");
    if (!giftToken) throw new Error("Missing gift link");
    const giftStore = stores.get(stores.idFromName("organization-alpha"));
    const claimKey = { organizationId: "organization-alpha", purchaseId: receipt.id };
    const postGift = (body: Record<string, unknown>) =>
      jsonWrite("tickets.example.test", "/api/public/tickets/gift", "POST", body);
    const giftRead = { action: "read", token: giftToken };
    const giftResponse = await jsonWrite(
      "tickets.example.test",
      "/api/public/tickets/gift",
      "POST",
      giftRead,
    );
    expect(giftResponse.status).toBe(200);
    const recipient = await giftResponse.json();
    expect(recipient).toMatchObject({
      purchaseId: receipt.id,
      eventId: receipt.eventId,
      recipientName: "Concert Guest",
      message: "Enjoy the show!",
      scanToken: receipt.scanToken,
      canClaim: true,
    });
    expect(recipient).not.toHaveProperty("amountPaidCents");
    expect(
      (await postGift({ action: "claim", token: giftToken, email: "gift@example.test" })).status,
    ).toBe(200);
    const pending = await giftStore.readTicketGift(claimKey);
    if (!pending?.nonce) throw new Error("Missing pending verification");
    expect(pending.email).toBe("");
    const now = Math.floor(Date.now() / 1000);
    const verifyToken = await issueSignedLink(env.SIGNED_LINK_SECRET, {
      version: 1,
      algorithm: "HS256",
      purpose: "ticket_gift_claim",
      issuedAt: now,
      expiresAt: now + 1800,
      nonce: pending.nonce,
      resourceId: receipt.id,
      organizationId: claimKey.organizationId,
    });
    expect((await postGift({ action: "verify", token: verifyToken })).status).toBe(200);
    expect((await postGift({ action: "verify", token: verifyToken })).status).toBe(404);
    const receiptAfterClaim = publicTicketPurchaseResponseSchema.parse(
      await (
        await exports.default.fetch(
          api(
            "tickets.example.test",
            `/api/public/tickets/order?token=${encodeURIComponent(first.successToken)}`,
          ),
        )
      ).json(),
    );
    expect(receiptAfterClaim.recipientEmail).toBeUndefined();
    const found = await giftStore.lookupUpcomingTicketsByEmail({
      clientKey: "gift",
      emailKey: "gift",
      organizationId: claimKey.organizationId,
      normalizedEmail: "gift@example.test",
      nowMs: Date.now(),
    });
    expect(found).toMatchObject({
      state: "ok",
      buyerEmail: "gift@example.test",
      orders: [{ id: receipt.id, recipientMatch: true }],
    });
    expect(
      (await jsonWrite("bravo.localhost", "/api/public/tickets/gift", "POST", giftRead)).status,
    ).toBe(404);
    expect(
      (
        await exports.default.fetch(
          api("tickets.example.test", `/api/public/tickets/order?token=${giftToken}`),
        )
      ).status,
    ).toBe(404);
    const walletRoute = "/api/public/tickets/wallet";
    expect(
      (await jsonWrite("bravo.localhost", walletRoute, "POST", { token: first.successToken }))
        .status,
    ).toBe(404);
    expect(
      (await jsonWrite("tickets.example.test", walletRoute, "POST", { token: receipt.scanToken }))
        .status,
    ).toBe(404);
    expect(
      (await jsonWrite("tickets.example.test", walletRoute, "POST", { token: first.successToken }))
        .status,
    ).toBe(503);
    const walletStore = stores.getByName("organization-alpha");
    const orderKey = {
      eventId: event.id,
      organizationId: "organization-alpha",
      purchaseId: receipt.id,
    };
    const claim = orderKey;
    expect(
      (await walletStore.claimTicketWalletPass({ ...claim, organizationId: "organization-bravo" }))
        .state,
    ).toBe("unavailable");
    const claims = await Promise.all([
      walletStore.claimTicketWalletPass(claim),
      walletStore.claimTicketWalletPass(claim),
    ]);
    expect(claims.map((result) => result.state).sort()).toEqual(["claimed", "unavailable"]);
    expect(claims.find((result) => result.state === "claimed")?.details).toEqual([
      { id: event.id, details: "A public concert." },
    ]);
    // A second concert on the same purchase claims independently.
    const secondEventClaim = { ...orderKey, eventId: "other-concert" };
    expect((await walletStore.claimTicketWalletPass(secondEventClaim)).state).toBe("claimed");
    const shareUrl = "https://pass.walletwallet.dev/p/test-order";
    await walletStore.finishTicketWalletPass({ ...orderKey, retryAfter: 0 });
    const provider = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ serialNumber: "serial-1", shareUrl }), {
        headers: { "content-type": "application/json" },
      }),
    );
    try {
      const configuredEnv = {
        ...env,
        APP_ENV: "staging",
        EXTERNAL_EFFECTS_MODE: "sandbox",
        WALLETWALLET_API_KEY: "provider-fixture",
      } as const;
      const requestWallet = (body: Record<string, unknown> = { token: first.successToken }) =>
        router.fetch(
          api("tickets.example.test", walletRoute, undefined, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          }),
          configuredEnv,
        );
      expect(
        (await requestWallet({ eventId: "not-in-order", token: first.successToken })).status,
      ).toBe(404);
      expect(await (await requestWallet()).json()).toEqual({ shareUrl });
      expect(
        await (await requestWallet({ eventId: event.id, token: first.successToken })).json(),
      ).toEqual({
        shareUrl,
      });
      expect(provider).toHaveBeenCalledTimes(1);
      const payload = provider.mock.calls[0]?.[1]?.body;
      expect(typeof payload).toBe("string");
      expect(payload).toContain("A public concert.");
      expect(payload).not.toContain("Private backstage details");
      expect(payload).not.toContain("buyer@example.test");

      // Past concerts (>24h after start) return 410 without calling the wallet provider
      // even when the receipt token itself is still valid (e.g. a mid-season bundle pass).
      const afterConcertMs = Date.parse("2027-12-21T00:00:01.000Z");
      const longLivedReceiptToken = await issueSignedLink(env.SIGNED_LINK_SECRET, {
        algorithm: "HS256",
        expiresAt: Math.floor(afterConcertMs / 1_000) + 7 * 24 * 60 * 60,
        issuedAt: Math.floor(afterConcertMs / 1_000),
        nonce: crypto.randomUUID(),
        organizationId: "organization-alpha",
        purpose: "ticket_receipt",
        resourceId: receipt.id,
        version: 1,
      });
      vi.useFakeTimers({ now: afterConcertMs, toFake: ["Date"] });
      try {
        const expiredResponse = await requestWallet({
          eventId: event.id,
          token: longLivedReceiptToken,
        });
        expect(expiredResponse.status).toBe(410);
        expect(await expiredResponse.json()).toMatchObject({ code: "ticket_wallet_expired" });
        expect(provider).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    } finally {
      provider.mockRestore();
    }
    expect(await walletStore.claimTicketWalletPass(claim)).toEqual({ state: "ready", shareUrl });

    // Public email ticket lookup: validation, anti-enumeration, tenant isolation, and signed link delivery.
    const lookupRoute = "/api/public/tickets/lookup";
    expect(
      (await jsonWrite("tickets.example.test", lookupRoute, "POST", { email: "bad" })).status,
    ).toBe(400);
    expect(
      (
        await jsonWrite("unknown.example.test", lookupRoute, "POST", {
          email: "buyer@example.test",
        })
      ).status,
    ).toBe(404);
    const unknownEmailLookup = await jsonWrite("tickets.example.test", lookupRoute, "POST", {
      email: "nobody@example.test",
    });
    expect(unknownEmailLookup.status).toBe(200);
    expect(await unknownEmailLookup.json()).toMatchObject({ accepted: true });
    const crossTenantLookup = await jsonWrite("bravo.localhost", lookupRoute, "POST", {
      email: "buyer@example.test",
    });
    expect(crossTenantLookup.status).toBe(200);
    expect(await crossTenantLookup.json()).toMatchObject({ accepted: true });
    const validLookup = await jsonWrite("tickets.example.test", lookupRoute, "POST", {
      email: "BUYER@example.test",
    });
    expect(validLookup.status).toBe(200);
    expect(await validLookup.json()).toMatchObject({ accepted: true });
    const lookupOrders = await walletStore.lookupUpcomingTicketsByEmail({
      clientKey: "test-client",
      emailKey: "test-email",
      normalizedEmail: "buyer@example.test",
      nowMs: Date.now(),
      organizationId: "organization-alpha",
    });
    expect(lookupOrders.state).toBe("ok");
    if (lookupOrders.state === "ok") {
      expect(lookupOrders.orders).toHaveLength(1);
      expect(lookupOrders.orders[0]?.id).toBe(receipt.id);
    }
    // Simulate a printed legacy code issued long before the event, with its old timeout elapsed.
    const legacyIssuedAt = Math.floor(Date.now() / 1000) - 86400 * 365;
    const legacyNonce = crypto.randomUUID();
    await runInDurableObject(
      stores.get(stores.idFromName("organization-alpha")),
      (_instance: OrganizationStore, state) => {
        state.storage.sql.exec(
          "UPDATE ticket_purchases SET scan_credential_nonce = ?, scan_credential_issued_at = ?, scan_credential_expires_at = ? WHERE id = ?",
          legacyNonce,
          legacyIssuedAt,
          legacyIssuedAt + 900,
          receipt.id,
        );
      },
    );
    const printedToken = await issueSignedLink(env.SIGNED_LINK_SECRET, {
      algorithm: "HS256",
      expiresAt: legacyIssuedAt + 900,
      issuedAt: legacyIssuedAt,
      nonce: legacyNonce,
      organizationId: "organization-alpha",
      purpose: "ticket_scan",
      resourceId: receipt.id,
      version: 1,
    });
    const reopened = publicTicketPurchaseResponseSchema.parse(
      await (
        await exports.default.fetch(
          api(
            "tickets.example.test",
            `/api/public/tickets/order?token=${encodeURIComponent(first.successToken)}`,
          ),
        )
      ).json(),
    );
    expect(reopened.scanToken).toBe(printedToken);
    receipt.scanToken = printedToken;

    expect(receipt.venueName).toBe("Main Hall");
    expect(receipt.venueAddress).toBe("1 Stage Road");
    expect(JSON.stringify(receipt)).not.toContain("buyer@example.test");
    expect(
      (
        await exports.default.fetch(
          api(
            "bravo.localhost",
            `/api/public/tickets/order?token=${encodeURIComponent(first.successToken)}`,
          ),
        )
      ).status,
    ).toBe(404);

    const ticketNumber = first.purchase.id.slice(-12).toUpperCase();
    const manual = (number: string, eventId = event.id, host = "alpha.localhost") =>
      jsonWrite(
        host,
        "/api/organization/tickets/scan",
        "POST",
        { eventId, ticketNumber: number },
        cookie,
      );
    expect(await (await manual(" " + ticketNumber + " ")).json()).toMatchObject({
      valid: true,
      quantity: 2,
      purchaseId: first.purchase.id,
    });
    expect(await (await manual(ticketNumber, crypto.randomUUID())).json()).toMatchObject({
      valid: false,
      reason: "wrong_event",
    });
    expect((await manual(ticketNumber, event.id, "bravo.localhost")).status).toBe(403);
    expect((await manual(ticketNumber.slice(1))).status).toBe(400);
    expect(
      (
        await jsonWrite(
          "alpha.localhost",
          "/api/organization/tickets/scan",
          "POST",
          { ticketNumber, eventId: event.id, token: receipt.scanToken },
          cookie,
        )
      ).status,
    ).toBe(400);
    const unknownNumber = (ticketNumber.startsWith("0") ? "1" : "0") + ticketNumber.slice(1);
    expect(await (await manual(unknownNumber)).json()).toMatchObject({
      valid: false,
      reason: "not_found",
    });
    const scan = ticketScanResponseSchema.parse(
      await (
        await jsonWrite(
          "alpha.localhost",
          "/api/organization/tickets/scan",
          "POST",
          { eventId: event.id, token: receipt.scanToken },
          cookie,
        )
      ).json(),
    );
    expect(scan).toMatchObject({
      buyerName: "Ticket Buyer",
      eventId: event.id,
      purchaseId: first.purchase.id,
      quantity: 2,
      valid: true,
    });
    expect(
      ticketScanResponseSchema.parse(
        await (
          await jsonWrite(
            "alpha.localhost",
            "/api/organization/tickets/scan",
            "POST",
            { eventId: crypto.randomUUID(), token: receipt.scanToken },
            cookie,
          )
        ).json(),
      ),
    ).toMatchObject({ reason: "wrong_event", valid: false });
    expect(
      (
        await jsonWrite(
          "bravo.localhost",
          "/api/organization/tickets/scan",
          "POST",
          { eventId: event.id, token: receipt.scanToken },
          cookie,
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await jsonWrite(
          "alpha.localhost",
          "/api/organization/tickets/scan",
          "POST",
          { eventId: event.id, token: `${receipt.scanToken}x` },
          cookie,
        )
      ).status,
    ).toBe(404);

    // A second purchase with the same display number must never resolve to the first buyer.
    const collisionId = crypto.randomUUID().slice(0, -12) + ticketNumber.toLowerCase();
    await runInDurableObject(walletStore, (_instance: OrganizationStore, state) => {
      state.storage.sql.exec(
        `INSERT INTO ticket_purchases
        (id,checkout_request_id,event_id,event_title,event_starts_at,event_timezone,buyer_name,buyer_email,quantity,unit_price_cents,fee_cents,amount_paid_cents,currency,provider_session_id,status,created_at,updated_at)
        SELECT ?,?,event_id,event_title,event_starts_at,event_timezone,buyer_name,buyer_email,quantity,unit_price_cents,fee_cents,amount_paid_cents,currency,?,status,created_at,updated_at
        FROM ticket_purchases WHERE id=?`,
        collisionId,
        crypto.randomUUID(),
        crypto.randomUUID(),
        first.purchase.id,
      );
    });
    expect(await (await manual(ticketNumber)).json()).toMatchObject({
      valid: false,
      reason: "not_found",
    });
    await runInDurableObject(walletStore, (_instance: OrganizationStore, state) => {
      state.storage.sql.exec("DELETE FROM ticket_purchases WHERE id=?", collisionId);
    });

    const willCall = await exports.default.fetch(
      api(
        "alpha.localhost",
        `/api/organization/tickets/will-call?eventId=${encodeURIComponent(event.id)}`,
        cookie,
      ),
    );
    expect(willCall.status).toBe(200);
    expect(willCall.headers.get("content-type")).toContain("text/csv");
    expect(willCall.headers.get("content-disposition")).toMatch(
      /will-call-winter-tickets_[0-9]{4}-[A-Z][a-z]{2}-[0-9]{2}_[0-9]{2}-[0-9]{2}-[0-9]{2}-(AM|PM)-UTC\.csv/,
    );
    const willCallCsv = await willCall.text();
    expect(willCallCsv.trimEnd()).toMatch(
      /"Export created at \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} (?:AM|PM) UTC \(UTC\)"$/,
    );
    const orderNumber = first.purchase.id.slice(0, 8).toUpperCase();
    expect(willCallCsv).toContain(
      `"Ticket Buyer","Buyer","","Gift for Concert Guest","#${orderNumber}","","buyer@example.test"`,
    );
    expect(willCallCsv).toContain(
      `"Concert Guest","Guest","2","Gift from Ticket Buyer","#${orderNumber}","`,
    );
    expect(willCallCsv.split(`,"Single","${first.purchase.id}"\r\n`)).toHaveLength(3);
    expect(
      (
        await exports.default.fetch(
          api(
            "bravo.localhost",
            `/api/organization/tickets/will-call?eventId=${encodeURIComponent(event.id)}`,
            cookie,
          ),
        )
      ).status,
    ).toBe(403);
    expect(
      (await jsonWrite("unknown.localhost", "/api/public/tickets/checkout", "POST", checkoutBody))
        .status,
    ).toBe(404);

    const ordersResponse = await exports.default.fetch(
      api("alpha.localhost", "/api/organization/tickets/orders", cookie),
    );
    expect(ordersResponse.status).toBe(200);
    const orders = organizationTicketOrdersResponseSchema.parse(await ordersResponse.json()).orders;
    expect(orders).toHaveLength(1);
    expect(orders[0]?.buyerEmail).toBe("buyer@example.test");
    expect(
      (
        await exports.default.fetch(
          api("bravo.localhost", "/api/organization/tickets/orders", cookie),
        )
      ).status,
    ).toBe(403);

    const refundResponse = await exports.default.fetch(
      api("alpha.localhost", `/api/organization/tickets/${first.purchase.id}/refund`, cookie, {
        method: "POST",
      }),
    );
    expect(refundResponse.status).toBe(200);
    expect(await (await manual(ticketNumber)).json()).toMatchObject({
      valid: false,
      reason: "not_paid",
    });
    expect((await postGift(giftRead)).status).toBe(404);
    expect((await walletStore.claimTicketWalletPass(claim)).state).toBe("unavailable");
    expect(organizationTicketOrderSchema.parse(await refundResponse.json()).status).toBe(
      "refunded",
    );
    expect(
      ticketScanResponseSchema.parse(
        await (
          await jsonWrite(
            "alpha.localhost",
            "/api/organization/tickets/scan",
            "POST",
            { eventId: event.id, token: receipt.scanToken },
            cookie,
          )
        ).json(),
      ),
    ).toMatchObject({ reason: "not_paid", valid: false });
    expect(
      (
        await exports.default.fetch(
          api("alpha.localhost", `/api/organization/tickets/${first.purchase.id}/refund`, cookie, {
            method: "POST",
          }),
        )
      ).status,
    ).toBe(200);
    const concurrentStatuses = await Promise.all(
      [crypto.randomUUID(), crypto.randomUUID()].map(
        async (requestId) =>
          (
            await jsonWrite("tickets.example.test", "/api/public/tickets/checkout", "POST", {
              ...checkoutBody,
              checkoutRequestId: requestId,
              quantity: 2,
            })
          ).status,
      ),
    );
    expect(concurrentStatuses.toSorted()).toEqual([201, 409]);

    const canonicalCheckout = await jsonWrite(
      "tickets.example.test",
      "/api/public/tickets/checkout",
      "POST",
      {
        buyerEmail: "buyer2@example.test",
        buyerName: "Second Buyer",
        checkoutRequestId: crypto.randomUUID(),
        eventId: event.id,
        marketingOptIn: false,
        quantity: 1,
      },
    );
    expect(canonicalCheckout.status).toBe(201);

    const actions = await runInDurableObject<OrganizationStore, string[]>(
      stores.get(stores.idFromName("organization-alpha")),
      (_instance, state) =>
        state.storage.sql
          .exec<Record<string, SqlStorageValue> & { action: string }>(
            `SELECT action FROM audit_events
             WHERE action LIKE 'ticket.%' ORDER BY occurred_at, id`,
          )
          .toArray()
          .map(({ action }) => action),
    );
    expect(actions).toEqual([
      "ticket.purchase.fulfilled",
      "ticket.confirmation.queued",
      "ticket.confirmation.queued",
      "ticket.scan_credential.issued",
      "ticket.scan.validated",
      "ticket.scan.replayed",
      "ticket.scan.validated",
      "ticket.scan.replayed",
      "ticket.scan.validated",
      "ticket.scan.replayed",
      "ticket.scan.validated",
      "ticket.refund.notification.queued",
      "ticket.purchase.refunded",
      "ticket.scan.replayed",
      "ticket.scan.validated",
      "ticket.scan.replayed",
      "ticket.scan.validated",
      "ticket.purchase.fulfilled",
      "ticket.purchase.fulfilled",
    ]);
  });

  it("handles receipt lifecycle across pending, paid, refunded, and expired states with scanToken invariants", async () => {
    const cookie = await signIn();
    const receiptVenue = organizationVenueSchema.parse(
      await (
        await jsonWrite(
          "alpha.localhost",
          "/api/organization/venues",
          "POST",
          { address: "3 Receipt Way", name: "Receipt Hall" },
          cookie,
        )
      ).json(),
    );
    const event = organizationEventSchema.parse(
      await (
        await jsonWrite(
          "alpha.localhost",
          "/api/organization/events",
          "POST",
          {
            advancePriceCents: 2_000,
            callTime: "18:00",
            dayOfPriceCents: 2_500,
            details: "Receipt lifecycle performance",
            doorsOpenTime: "",
            durationMinutes: 90,
            isTicketingEnabled: true,
            location: "Hall A",
            parentPerformanceId: null,
            publicDetails: "Public notes",
            publicGraphicFileId: null,
            publishOnWebsite: true,
            rsvpDeadlineDate: "2027-10-10",
            rsvpFollowUpLeadHours: null,
            rsvpFollowUpMode: "inherit",
            setList: [],
            setListApproved: false,
            startsAt: "2027-10-15T19:00:00Z",
            ticketCapacity: 50,
            title: "Receipt Invariant Concert",
            type: "Performance",
            venueId: receiptVenue.id,
          },
          cookie,
        )
      ).json(),
    );

    const pendingPurchaseId = crypto.randomUUID();
    const checkoutRequestId = crypto.randomUUID();
    const stub = stores.get(stores.idFromName("organization-alpha"));
    const pendingSessionId = `pending_${pendingPurchaseId}`;

    // 1. Create a real Stripe pending purchase
    const pendingResponse = await stub.fetch(
      "https://organization.internal/internal/ticketing/manage",
      {
        body: JSON.stringify({
          action: "create_stripe_pending",
          checkout: {
            buyerEmail: "pending.buyer@example.test",
            buyerName: "Pending Buyer",
            gift: {
              mode: "email",
              recipientName: "Concert Guest",
              recipientEmail: "concert@example.test",
              message: "Enjoy!",
            },
            checkoutRequestId,
            eventId: event.id,
            marketingOptIn: false,
            quantity: 1,
          },
          organizationId: "organization-alpha",
          providerSessionId: pendingSessionId,
          purchaseId: pendingPurchaseId,
        }),
        headers: { "content-type": "application/json" },
        method: "POST",
      },
    );
    expect(pendingResponse.status).toBe(201);
    const { amountPaidCents } = await pendingResponse.json<{ amountPaidCents: number }>();
    const giftJobs = () =>
      runInDurableObject<OrganizationStore, number>(
        stub,
        (_instance, state) =>
          state.storage.sql
            .exec<{ n: number }>(
              "SELECT count(*) AS n FROM scheduled_job_outbox WHERE idempotency_key=?",
              `ticket-gift:${pendingPurchaseId}`,
            )
            .one().n,
      );
    expect(await giftJobs()).toBe(0);

    const issuedAt = Math.floor(Date.now() / 1000);
    const receiptToken = await issueSignedLink(env.SIGNED_LINK_SECRET, {
      algorithm: "HS256",
      expiresAt: issuedAt + 86400,
      issuedAt,
      nonce: crypto.randomUUID(),
      organizationId: "organization-alpha",
      purpose: "ticket_receipt",
      resourceId: pendingPurchaseId,
      version: 1,
    });

    // 2. Pending purchase -> 200, status: "pending", scanToken: null
    const pendingReceiptRes = await exports.default.fetch(
      api(
        "tickets.example.test",
        `/api/public/tickets/order?token=${encodeURIComponent(receiptToken)}`,
      ),
    );
    expect(pendingReceiptRes.status).toBe(200);
    const pendingReceipt = publicTicketPurchaseResponseSchema.parse(await pendingReceiptRes.json());
    expect(pendingReceipt.id).toBe(pendingPurchaseId);
    expect(pendingReceipt.status).toBe("pending");
    expect(pendingReceipt.scanToken).toBeNull();

    // 3. Invalid receipt token -> 404
    const invalidTokenRes = await exports.default.fetch(
      api("tickets.example.test", `/api/public/tickets/order?token=invalid.tampered.token`),
    );
    expect(invalidTokenRes.status).toBe(404);
    expect(await invalidTokenRes.json()).toMatchObject({ code: "not_found" });

    // 4. Valid token on wrong Organization host -> 404
    const wrongHostRes = await exports.default.fetch(
      api("bravo.localhost", `/api/public/tickets/order?token=${encodeURIComponent(receiptToken)}`),
    );
    expect(wrongHostRes.status).toBe(404);
    expect(await wrongHostRes.json()).toMatchObject({ code: "not_found" });

    // 5. Complete payment -> 200, status: "paid", non-empty scanToken
    const completeResponse = await stub.fetch(
      "https://organization.internal/internal/ticketing/manage",
      {
        body: JSON.stringify({
          action: "stripe_ticket_completed",
          amountTotalCents: amountPaidCents,
          currency: "usd",
          checkoutRequestId,
          organizationId: "organization-alpha",
          providerPaymentId: `pi_${pendingPurchaseId}`,
          providerSessionId: pendingSessionId,
          stripeEventId: crypto.randomUUID(),
        }),
        headers: { "content-type": "application/json" },
        method: "POST",
      },
    );
    expect(completeResponse.status).toBe(200);
    expect(await giftJobs()).toBe(1);
    await deliverQueuedTicketNotification("organization-alpha", "ticket_gift");
    await deliverQueuedTicketNotification("organization-alpha", "ticket_notification");
    const buyerGiftNotification = await runInDurableObject(stub, (_instance, state) =>
      state.storage.sql
        .exec<{ renderedSubject: string | null; renderedContentMarkdown: string | null }>(
          `SELECT rendered_subject AS renderedSubject, rendered_content_markdown AS renderedContentMarkdown
           FROM ticket_notifications
           WHERE purchase_id = ? AND kind = 'confirmation'
           LIMIT 1`,
          pendingPurchaseId,
        )
        .toArray()
        .at(0),
    );
    expect(buyerGiftNotification?.renderedSubject).toContain("Gift ticket receipt:");
    expect(buyerGiftNotification?.renderedContentMarkdown).toContain(
      "[View gift order receipt](#)",
    );
    expect(buyerGiftNotification?.renderedContentMarkdown).not.toContain("View ticket / QR code");
    expect(buyerGiftNotification?.renderedContentMarkdown).not.toContain("WalletWallet");

    const paidReceiptRes = await exports.default.fetch(
      api(
        "tickets.example.test",
        `/api/public/tickets/order?token=${encodeURIComponent(receiptToken)}`,
      ),
    );
    expect(paidReceiptRes.status).toBe(200);
    const paidReceipt = publicTicketPurchaseResponseSchema.parse(await paidReceiptRes.json());
    expect(paidReceipt.status).toBe("paid");
    expect(paidReceipt.giftMode).toBe("email");
    expect(paidReceipt.recipientName).toBe("Concert Guest");
    expect(paidReceipt.recipientEmail).toBe("concert@example.test");
    expect(paidReceipt.giftMessage).toBe("Enjoy!");
    expect(typeof paidReceipt.scanToken === "string" && paidReceipt.scanToken.length > 0).toBe(
      true,
    );

    // 6. Refund purchase -> 200, status: "refunded", scanToken: null
    const refundResponse = await stub.fetch(
      "https://organization.internal/internal/ticketing/manage",
      {
        body: JSON.stringify({
          action: "stripe_ticket_refunded",
          checkoutRequestId,
          organizationId: "organization-alpha",
          providerPaymentId: `pi_${pendingPurchaseId}`,
          providerSessionId: pendingSessionId,
          stripeEventId: crypto.randomUUID(),
        }),
        headers: { "content-type": "application/json" },
        method: "POST",
      },
    );
    expect(refundResponse.status).toBe(200);

    const refundedReceiptRes = await exports.default.fetch(
      api(
        "tickets.example.test",
        `/api/public/tickets/order?token=${encodeURIComponent(receiptToken)}`,
      ),
    );
    expect(refundedReceiptRes.status).toBe(200);
    const refundedReceipt = publicTicketPurchaseResponseSchema.parse(
      await refundedReceiptRes.json(),
    );
    expect(refundedReceipt.status).toBe("refunded");
    expect(refundedReceipt.scanToken).toBeNull();

    // 7. Expired purchase -> 200, status: "expired", scanToken: null
    const expiredPurchaseId = crypto.randomUUID();
    const expiredCheckoutRequestId = crypto.randomUUID();
    const expiredSessionId = `pending_${expiredPurchaseId}`;
    await stub.fetch("https://organization.internal/internal/ticketing/manage", {
      body: JSON.stringify({
        action: "create_stripe_pending",
        checkout: {
          buyerEmail: "expired.buyer@example.test",
          buyerName: "Expired Buyer",
          checkoutRequestId: expiredCheckoutRequestId,
          eventId: event.id,
          marketingOptIn: false,
          quantity: 1,
        },
        organizationId: "organization-alpha",
        providerSessionId: expiredSessionId,
        purchaseId: expiredPurchaseId,
      }),
      headers: { "content-type": "application/json" },
      method: "POST",
    });
    await stub.fetch("https://organization.internal/internal/ticketing/manage", {
      body: JSON.stringify({
        action: "stripe_ticket_expired",
        checkoutRequestId: expiredCheckoutRequestId,
        organizationId: "organization-alpha",
        providerPaymentId: "",
        providerSessionId: expiredSessionId,
        stripeEventId: crypto.randomUUID(),
      }),
      headers: { "content-type": "application/json" },
      method: "POST",
    });
    const expiredToken = await issueSignedLink(env.SIGNED_LINK_SECRET, {
      algorithm: "HS256",
      expiresAt: issuedAt + 86400,
      issuedAt,
      nonce: crypto.randomUUID(),
      organizationId: "organization-alpha",
      purpose: "ticket_receipt",
      resourceId: expiredPurchaseId,
      version: 1,
    });
    const expiredReceiptRes = await exports.default.fetch(
      api(
        "tickets.example.test",
        `/api/public/tickets/order?token=${encodeURIComponent(expiredToken)}`,
      ),
    );
    expect(expiredReceiptRes.status).toBe(200);
    const expiredReceipt = publicTicketPurchaseResponseSchema.parse(await expiredReceiptRes.json());
    expect(expiredReceipt.status).toBe("expired");
    expect(expiredReceipt.scanToken).toBeNull();

    // 8. Injected internal receipt-service failure -> 503 rather than being masked as 404
    await runInDurableObject(stub, (_instance, state) => {
      state.storage.sql.exec(
        "UPDATE ticket_purchases SET event_starts_at = 'invalid-datetime' WHERE id = ?",
        pendingPurchaseId,
      );
    });
    const errorReceiptRes = await exports.default.fetch(
      api(
        "tickets.example.test",
        `/api/public/tickets/order?token=${encodeURIComponent(receiptToken)}`,
      ),
    );
    expect(errorReceiptRes.status).toBe(503);
    expect(await errorReceiptRes.json()).toMatchObject({ code: "ticket_order_unavailable" });
  });
});
