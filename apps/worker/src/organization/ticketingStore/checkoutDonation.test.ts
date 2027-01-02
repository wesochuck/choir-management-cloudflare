import { futureIsoDate } from "@choir/testkit";
import { describe, expect, it } from "vitest";
import {
  countFor,
  createFreshContactContext,
  dbAllUnknown,
  DEFAULT_CONTACT_TEST_ORG_ID as organizationId,
  isPlanDetailRow,
} from "../contactTestkit";
import { updateDonationSettingsInStore } from "../donationSettingsStore";
import { refundDonation } from "../donation/mutations";
import { listDonationsFromStore, listPatronsFromStore } from "../donation/queries";
import { listRecognitionListings } from "../donationRecognitionStore";
import { reconcileProviderRefundWithMetadataInStore } from "../paymentRefundStore";
import { createFakeCheckout, quoteTicketCheckout } from "./checkout";
import {
  attachStripeSession,
  completeStripeTicketPurchase,
  expireStripeTicketPurchase,
  refundFakePurchase,
  refundStripeTicketPurchases,
} from "./payments";
import { discountCodeRows } from "./readModel";

/** Commerce store functions take DurableObjectStorage; the test adapter serves the exercised sql/transactionSync surface. */
function toDurableObjectStorage(
  contactStorage: ReturnType<typeof createFreshContactContext>["storage"],
): DurableObjectStorage {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- test-only structural adapter for the sql/transactionSync surface; call-site compatibility is verified by typecheck.
  return contactStorage as unknown as DurableObjectStorage;
}

function setupTicketingContext(options?: {
  readonly advancePriceCents?: number;
  readonly checkoutDonationEnabled?: boolean;
  readonly passFeeToDonor?: boolean;
}) {
  const ctx = createFreshContactContext();
  const storage = toDurableObjectStorage(ctx.storage);
  const eventId = crypto.randomUUID();
  const startsAt = futureIsoDate({ days: 14 });
  const now = new Date().toISOString();

  ctx.db
    .prepare(
      `INSERT INTO events
        (id, title, type, starts_at, location, advance_price_cents, day_of_price_cents,
         is_ticketing_enabled, publish_on_website, is_archived, is_canceled, created_at, updated_at)
       VALUES (?, 'Spring Concert', 'Performance', ?, 'Town Hall', ?, ?, 1, 1, 0, 0, ?, ?)`,
    )
    .run(
      eventId,
      startsAt,
      options?.advancePriceCents ?? 2_000,
      options?.advancePriceCents ?? 2_000,
      now,
      now,
    );

  if (options?.passFeeToDonor !== undefined) {
    ctx.db.prepare("UPDATE organization_metadata SET transaction_fee_settings_json = ?").run(
      JSON.stringify({
        fixedCents: 30,
        passFeeToDonor: options.passFeeToDonor,
        percentage: 2.9,
      }),
    );
  }

  if (options?.checkoutDonationEnabled !== false) {
    updateDonationSettingsInStore(
      storage,
      organizationId,
      {
        buttonText: "Support our Music",
        checkoutDonation: {
          description: "Add an optional gift to your order.",
          enabled: true,
          heading: "Support our music",
          suggestedAmountsCents: [500, 1_000, 2_500, 5_000],
        },
        description: "Support our choir.",
        levels: [],
        thankYouMessage: "Thank you!",
      },
      { actorUserId: "admin-1", requestId: crypto.randomUUID() },
    );
  }

  const identity = { organizationId, timezone: "America/Los_Angeles" };
  return { ...ctx, eventId, identity, storage };
}

describe("ticket checkout add-on donations", () => {
  it("uses idx_donations_ticket_purchase for linked donation point lookups", () => {
    const { db } = setupTicketingContext();
    const plan = dbAllUnknown(
      db,
      "EXPLAIN QUERY PLAN SELECT id FROM donations WHERE ticket_purchase_id = 'purchase-1' LIMIT 1",
    ).filter(isPlanDetailRow);
    expect(plan.some((row) => row.detail.includes("idx_donations_ticket_purchase"))).toBe(true);
  });

  it("rejects checkout donations with 409 when disabled in Organization settings", () => {
    const { eventId, identity, storage } = setupTicketingContext({
      checkoutDonationEnabled: false,
    });
    const response = createFakeCheckout(
      storage,
      {
        action: "create_fake_checkout",
        checkout: {
          buyerEmail: "patron@example.test",
          buyerName: "Alex Donor",
          checkoutRequestId: crypto.randomUUID(),
          donation: { amountCents: 1_000, recognitionOptIn: false },
          eventId,
          marketingOptIn: false,
          quantity: 1,
        },
        organizationId,
        providerSessionId: `fake_session_${crypto.randomUUID()}`,
        purchaseId: crypto.randomUUID(),
      },
      identity,
    );
    expect(response.status).toBe(409);
  });

  it("quotes donation fee pass-through only when passFeeToDonor is enabled", async () => {
    const absorbed = setupTicketingContext({ passFeeToDonor: false });
    const absorbedRes = quoteTicketCheckout(
      absorbed.storage,
      {
        action: "quote_ticket_checkout",
        checkout: {
          bundleId: null,
          donationAmountCents: 1_000,
          eventId: absorbed.eventId,
          quantity: 1,
        },
        organizationId,
      },
      absorbed.identity,
    );
    const absorbedQuote = await absorbedRes.json<{
      donationAmountCents: number;
      donationFeeCents: number;
      feeCents: number;
      ticketFeeCents: number;
      totalCents: number;
    }>();
    expect(absorbedQuote.donationAmountCents).toBe(1_000);
    expect(absorbedQuote.donationFeeCents).toBe(0);
    expect(absorbedQuote.feeCents).toBe(absorbedQuote.ticketFeeCents);

    const passed = setupTicketingContext({ passFeeToDonor: true });
    const passedRes = quoteTicketCheckout(
      passed.storage,
      {
        action: "quote_ticket_checkout",
        checkout: {
          bundleId: null,
          donationAmountCents: 1_000,
          eventId: passed.eventId,
          quantity: 1,
        },
        organizationId,
      },
      passed.identity,
    );
    const passedQuote = await passedRes.json<{
      donationFeeCents: number;
      feeCents: number;
      ticketFeeCents: number;
    }>();
    expect(passedQuote.donationFeeCents).toBeGreaterThan(0);
    expect(passedQuote.feeCents).toBe(passedQuote.ticketFeeCents + passedQuote.donationFeeCents);
  });

  it("upgrades $0 free tickets with a donation into a pending Stripe checkout and fulfills both atomically", async () => {
    const { db, eventId, identity, storage } = setupTicketingContext({
      advancePriceCents: 0,
      passFeeToDonor: false,
    });
    const purchaseId = crypto.randomUUID();
    const checkoutRequestId = crypto.randomUUID();

    const pendingRes = createFakeCheckout(
      storage,
      {
        action: "create_stripe_pending",
        checkout: {
          buyerEmail: "generous@example.test",
          buyerName: "Jordan Free",
          checkoutRequestId,
          donation: {
            amountCents: 1_500,
            recognitionDisplayName: "The Jordan Family",
            recognitionOptIn: true,
          },
          eventId,
          marketingOptIn: false,
          quantity: 2,
        },
        organizationId,
        providerSessionId: `pending_${purchaseId}`,
        purchaseId,
      },
      identity,
    );
    expect(pendingRes.status).toBe(201);
    const pendingBody = await pendingRes.json<{
      amountPaidCents: number;
      checkoutMode: string;
      discountedSubtotalCents: number;
      donationAmountCents: number;
      donationId: string | null;
      status: string;
    }>();
    expect(pendingBody.status).toBe("pending");
    expect(pendingBody.checkoutMode).toBe("stripe");
    expect(pendingBody.discountedSubtotalCents).toBe(0);
    expect(pendingBody.donationAmountCents).toBe(1_500);
    expect(pendingBody.amountPaidCents).toBe(1_500);
    const linkedDonationId = pendingBody.donationId;
    expect(linkedDonationId).toBeTruthy();

    attachStripeSession(storage, {
      action: "attach_stripe_session",
      organizationId,
      providerSessionId: "cs_test_combo_1",
      purchaseId,
    });

    const mismatched = completeStripeTicketPurchase(storage, {
      action: "stripe_ticket_completed",
      amountTotalCents: 1499,
      currency: "usd",
      checkoutRequestId,
      organizationId,
      providerPaymentId: "pi_test_combo_1",
      providerSessionId: "cs_test_combo_1",
      stripeEventId: "evt_combo_1",
    });
    expect(mismatched.response.status).toBe(409);
    expect(mismatched.schedulerWorkQueued).toBe(false);

    const completed = completeStripeTicketPurchase(storage, {
      action: "stripe_ticket_completed",
      amountTotalCents: 1500,
      currency: "usd",
      checkoutRequestId,
      organizationId,
      providerPaymentId: "pi_test_combo_1",
      providerSessionId: "cs_test_combo_1",
      stripeEventId: "evt_combo_1",
    });
    expect(completed.response.status).toBe(200);

    const donationsRes = await listDonationsFromStore(storage, organizationId).json<{
      donations: { id: string; status: string; amountCents: number; ticketPurchaseId: string }[];
    }>();
    expect(donationsRes.donations).toHaveLength(1);
    expect(donationsRes.donations[0]?.status).toBe("paid");
    expect(donationsRes.donations[0]?.amountCents).toBe(1_500);
    expect(donationsRes.donations[0]?.ticketPurchaseId).toBe(purchaseId);

    const patronsRes = await listPatronsFromStore(storage, organizationId).json<{
      patrons: { totalDonatedCents: number; donationCount: number }[];
    }>();
    expect(patronsRes.patrons).toHaveLength(1);
    expect(patronsRes.patrons[0]?.totalDonatedCents).toBe(1_500);
    expect(patronsRes.patrons[0]?.donationCount).toBe(1);

    const recognitionRes = await listRecognitionListings(storage, {
      organizationId,
    }).json<{
      listings: { displayName: string; totalAmountCents: number }[];
    }>();
    expect(recognitionRes.listings).toHaveLength(1);
    expect(recognitionRes.listings[0]?.displayName).toBe("The Jordan Family");
    expect(recognitionRes.listings[0]?.totalAmountCents).toBe(1_500);

    expect(countFor(db, "SELECT COUNT(*) AS count FROM ticket_notifications")).toBe(1);
    expect(countFor(db, "SELECT COUNT(*) AS count FROM payment_notifications")).toBe(0);

    // Standalone donation refund is blocked with 409.
    const standaloneRefund = refundDonation(storage, {
      action: "refund_donation",
      actorUserId: "admin-1",
      donationId: linkedDonationId ?? "",
      organizationId,
      requestId: crypto.randomUUID(),
    });
    expect(standaloneRefund.status).toBe(409);

    // Metadata-less Stripe refund reconciliation resolves unambiguously to ticket and refunds both.
    const reconciledRefund = reconcileProviderRefundWithMetadataInStore(storage, {
      action: "reconcile_provider_refund",
      organizationId,
      providerPaymentId: "pi_test_combo_1",
      stripeEventId: "evt_refund_combo_1",
    });
    expect(reconciledRefund.response.status).toBe(200);

    const afterDonations = await listDonationsFromStore(storage, organizationId).json<{
      donations: { status: string }[];
    }>();
    expect(afterDonations.donations[0]?.status).toBe("refunded");
    const afterPatrons = await listPatronsFromStore(storage, organizationId).json<{
      patrons: { totalDonatedCents: number; donationCount: number }[];
    }>();
    expect(afterPatrons.patrons[0]?.totalDonatedCents).toBe(0);
    expect(afterPatrons.patrons[0]?.donationCount).toBe(0);
    const afterRecognition = await listRecognitionListings(storage, {
      organizationId,
    }).json<{
      listings: unknown[];
    }>();
    expect(afterRecognition.listings).toHaveLength(0);
  });

  it("expires linked donations when a pending Stripe ticket checkout expires", async () => {
    const { eventId, identity, storage } = setupTicketingContext();
    const purchaseId = crypto.randomUUID();
    const checkoutRequestId = crypto.randomUUID();

    createFakeCheckout(
      storage,
      {
        action: "create_stripe_pending",
        checkout: {
          buyerEmail: "expiring@example.test",
          buyerName: "Taylor Expire",
          checkoutRequestId,
          donation: { amountCents: 500, recognitionOptIn: false },
          eventId,
          marketingOptIn: false,
          quantity: 1,
        },
        organizationId,
        providerSessionId: `pending_${purchaseId}`,
        purchaseId,
      },
      identity,
    );

    const expired = expireStripeTicketPurchase(storage, {
      action: "stripe_ticket_expired",
      checkoutRequestId,
      organizationId,
      providerPaymentId: "",
      providerSessionId: `pending_${purchaseId}`,
      stripeEventId: "evt_expire_1",
    });
    expect(expired.status).toBe(200);

    const donationsRes = await listDonationsFromStore(storage, organizationId).json<{
      donations: { status: string }[];
    }>();
    expect(donationsRes.donations[0]?.status).toBe("expired");
  });

  it("refunds both ticket and linked donation in fake mode and Stripe refund handler", async () => {
    const { eventId, identity, storage } = setupTicketingContext();
    const purchaseId = crypto.randomUUID();

    const created = createFakeCheckout(
      storage,
      {
        action: "create_fake_checkout",
        checkout: {
          buyerEmail: "fake@example.test",
          buyerName: "Casey Fake",
          checkoutRequestId: crypto.randomUUID(),
          donation: { amountCents: 2_500, recognitionOptIn: true },
          eventId,
          marketingOptIn: false,
          quantity: 1,
        },
        organizationId,
        providerSessionId: `fake_session_${purchaseId}`,
        purchaseId,
      },
      identity,
    );
    expect(created.status).toBe(201);

    const refunded = refundFakePurchase(storage, {
      action: "refund_fake_purchase",
      actorUserId: "admin-1",
      organizationId,
      purchaseId,
      requestId: crypto.randomUUID(),
    });
    expect(refunded.response.status).toBe(200);

    const donationsRes = await listDonationsFromStore(storage, organizationId).json<{
      donations: { status: string }[];
    }>();
    expect(donationsRes.donations[0]?.status).toBe("refunded");
    const duplicateRefund = refundStripeTicketPurchases(storage, {
      action: "stripe_ticket_refunded",
      organizationId,
      providerPaymentId: `fake_payment_${purchaseId}`,
      stripeEventId: "evt_already_refunded",
    });
    expect(duplicateRefund.response.status).toBe(200);
    expect(await duplicateRefund.response.json()).toEqual({ refunded: 0, duplicate: true });
  });

  it("excludes checkout donations and donation fees from discount code ticket revenue", () => {
    const { db, eventId, identity, storage } = setupTicketingContext({
      advancePriceCents: 2_000,
      passFeeToDonor: true,
    });
    const now = new Date().toISOString();
    const compCodeId = crypto.randomUUID();
    db.prepare(
      `INSERT INTO discount_codes
        (id, normalized_code, display_code, item_type, event_id, bundle_id, discount_type,
         discount_value, redemption_limit, active, created_by, created_at, updated_at)
       VALUES (?, 'COMP100', 'COMP100', 'performance', ?, NULL, 'percentage', 100, 10, 1, 'admin-1', ?, ?)`,
    ).run(compCodeId, eventId, now, now);

    const purchaseId = crypto.randomUUID();
    const created = createFakeCheckout(
      storage,
      {
        action: "create_fake_checkout",
        checkout: {
          buyerEmail: "comp-donor@example.test",
          buyerName: "Morgan Comp",
          checkoutRequestId: crypto.randomUUID(),
          discountCode: "COMP100",
          donation: { amountCents: 2_500, recognitionOptIn: false },
          eventId,
          marketingOptIn: false,
          quantity: 2,
        },
        organizationId,
        providerSessionId: `fake_session_${purchaseId}`,
        purchaseId,
      },
      identity,
    );
    expect(created.status).toBe(201);

    const rows = discountCodeRows(storage);
    const compRow = rows.find((row) => row.id === compCodeId);
    expect(compRow).toBeDefined();
    expect(compRow?.redemptionCount).toBe(1);
    expect(compRow?.originalRevenueCents).toBe(4_000);
    expect(compRow?.discountAmountCents).toBe(4_000);
    expect(compRow?.revenueCents).toBe(0);
  });
});
