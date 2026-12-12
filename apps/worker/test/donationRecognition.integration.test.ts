import { futureDateString } from "@choir/testkit";
import { runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  donationPublicationsResponseSchema,
  recognitionListingsResponseSchema,
} from "@choir/contracts";
import { renderRecognitionCsv } from "@choir/domain";
import { createDonationCheckout } from "../src/organization/donation/checkout";
import { createManualDonation } from "../src/organization/donation/manual";
import { refundDonation } from "../src/organization/donation/mutations";
import { completeStripeDonation } from "../src/organization/donation/stripeLifecycle";
import { updateDonationSettingsInStore } from "../src/organization/donationSettingsStore";
import {
  setupTicketingIntegration,
  stores,
  teardownTicketingIntegration,
} from "./ticketing.integration.fixture";

const org = "organization-alpha";
const actor = "recognition-admin";
const stub = () => stores.getByName(org);

async function openProgram(
  name: string,
  recognitionDate: string | null = futureDateString({ days: 30 }),
  artworkDate: string | null = futureDateString({ days: 20 }),
) {
  const id = crypto.randomUUID();
  const res = await stub().saveDonationPublication({
    organizationId: org,
    actorUserId: actor,
    mutation: {
      id,
      name,
      recognitionDate,
      artworkDate,
      expectedRevision: 0,
      requestId: crypto.randomUUID(),
    },
  });
  expect(res.status).toBe(200);
  const parsed = donationPublicationsResponseSchema.parse(await res.json());
  if (!parsed.current) throw new Error("Expected current publication");
  return parsed.current;
}

async function closeProgram(id: string, expectedRevision: number) {
  const res = await stub().closeDonationPublication({
    organizationId: org,
    actorUserId: actor,
    mutation: {
      id,
      expectedRevision,
      requestId: crypto.randomUUID(),
    },
  });
  expect(res.status).toBe(200);
}

async function listRecognition(
  input: {
    status?: "awaiting_next_program" | "in_review" | "included";
    publicationId?: string;
  } = {},
) {
  const res = await stub().listRecognitionListings({
    organizationId: org,
    ...input,
  });
  expect(res.status).toBe(200);
  return recognitionListingsResponseSchema.parse(await res.json());
}

async function seedLevels() {
  await runInDurableObject(stub(), (_instance, state) => {
    const res = updateDonationSettingsInStore(
      state.storage,
      org,
      {
        buttonText: "Support our Music",
        description: "Support the chorus anytime.",
        thankYouMessage: "Thank you!",
        levels: [
          {
            id: "level-friend",
            label: "Friend",
            amountCents: 2_500,
            benefit: "Program listing",
            eligibleForProgramRecognition: true,
            includesProgramAd: false,
            artworkInstructions: "",
          },
          {
            id: "level-supporter",
            label: "Supporter",
            amountCents: 5_000,
            benefit: "Program listing",
            eligibleForProgramRecognition: true,
            includesProgramAd: false,
            artworkInstructions: "",
          },
          {
            id: "level-sponsor",
            label: "Program Ad Sponsor",
            amountCents: 25_000,
            benefit: "Half-page ad",
            eligibleForProgramRecognition: true,
            includesProgramAd: true,
            artworkInstructions: "PDF 300 DPI",
          },
        ],
      },
      { actorUserId: actor, requestId: crypto.randomUUID() },
    );
    expect(res.status).toBe(200);
  });
}

beforeEach(async () => {
  await setupTicketingIntegration();
  await seedLevels();
});
afterEach(teardownTicketingIntegration);

describe("year-round donor recognition queue", () => {
  it("runs the first-test lifecycle: close winter -> queue opted-in paid gift only -> open spring -> export -> include -> does not roll into fall", async () => {
    const winter = await openProgram("Winter Program");
    await closeProgram(winter.id, winter.revision);

    // Re-read current publication to get bumped revision after close.
    const pubsRes = await stub().listDonationPublications({ organizationId: org });
    const closedWinter = donationPublicationsResponseSchema.parse(await pubsRes.json()).current;
    expect(closedWinter?.closedAt).toBeTruthy();

    // 1) Opted-in paid gift (fake immediate paid)
    // 2) Anonymous / opted-out paid gift
    // 3) Pending Stripe payment (opted in, not yet paid)
    await runInDurableObject(stub(), (_instance, state) => {
      const optedIn = createDonationCheckout(state.storage, {
        action: "create_donation_checkout",
        organizationId: org,
        donationId: crypto.randomUUID(),
        providerSessionId: "sess-opted-in",
        checkout: {
          amountCents: 2_500,
          anonymous: false,
          recognitionOptIn: true,
          buyerEmail: "jamie@example.test",
          buyerName: "Jamie Rivera",
          checkoutRequestId: crypto.randomUUID(),
          levelId: "level-friend",
          marketingConsent: false,
          publicationId: closedWinter?.id ?? null,
          publicationRevision: closedWinter?.revision ?? null,
          tributeName: "",
          tributeNotifyEmail: "",
          tributeType: "none",
        },
      });
      expect(optedIn.status).toBe(201);

      const anon = createDonationCheckout(state.storage, {
        action: "create_donation_checkout",
        organizationId: org,
        donationId: crypto.randomUUID(),
        providerSessionId: "sess-anon",
        checkout: {
          amountCents: 2_500,
          anonymous: true,
          recognitionOptIn: false,
          buyerEmail: "anon@example.test",
          buyerName: "Anonymous Donor",
          checkoutRequestId: crypto.randomUUID(),
          levelId: "level-friend",
          marketingConsent: false,
          publicationId: closedWinter?.id ?? null,
          publicationRevision: closedWinter?.revision ?? null,
          tributeName: "",
          tributeNotifyEmail: "",
          tributeType: "none",
        },
      });
      expect(anon.status).toBe(201);

      const pending = createDonationCheckout(state.storage, {
        action: "create_stripe_pending_donation",
        organizationId: org,
        donationId: crypto.randomUUID(),
        providerSessionId: "sess-pending",
        checkout: {
          amountCents: 2_500,
          anonymous: false,
          recognitionOptIn: true,
          buyerEmail: "pending@example.test",
          buyerName: "Pending Donor",
          checkoutRequestId: crypto.randomUUID(),
          levelId: "level-friend",
          marketingConsent: false,
          publicationId: closedWinter?.id ?? null,
          publicationRevision: closedWinter?.revision ?? null,
          tributeName: "",
          tributeNotifyEmail: "",
          tributeType: "none",
        },
      });
      expect(pending.status).toBe(201);
    });

    // Only Jamie Rivera should appear in Awaiting next program.
    const awaiting = await listRecognition({ status: "awaiting_next_program" });
    expect(awaiting.awaitingCount).toBe(1);
    expect(awaiting.listings).toHaveLength(1);
    expect(awaiting.listings[0]?.displayName).toBe("Jamie Rivera");
    expect(awaiting.listings[0]?.givingLevelName).toBe("Friend");

    // Open Spring Program -> Jamie moves into Spring review.
    const spring = await openProgram("Spring Program");
    const awaitingAfterSpring = await listRecognition({ status: "awaiting_next_program" });
    expect(awaitingAfterSpring.awaitingCount).toBe(0);

    const springReview = await listRecognition({ status: "in_review", publicationId: spring.id });
    expect(springReview.listings).toHaveLength(1);
    const jamieListing = springReview.listings[0];
    expect(jamieListing?.displayName).toBe("Jamie Rivera");
    expect(jamieListing?.publicationName).toBe("Spring Program");

    // Export CSV -> verify content and that status remains in_review.
    const csv = renderRecognitionCsv(springReview.listings);
    expect(csv).toContain('"Jamie Rivera","Friend","1","","In review (Spring Program)"');
    const stillInReview = await listRecognition({ status: "in_review", publicationId: spring.id });
    expect(stillInReview.listings).toHaveLength(1);

    // Mark as included in Spring.
    if (!jamieListing) throw new Error("Expected Jamie listing in review");
    const incRes = await stub().markRecognitionListingsIncluded({
      organizationId: org,
      actorUserId: actor,
      mutation: {
        listingIds: [jamieListing.id],
        publicationId: spring.id,
        requestId: crypto.randomUUID(),
      },
    });
    expect(incRes.status).toBe(200);

    const springIncluded = await listRecognition({ status: "included", publicationId: spring.id });
    expect(springIncluded.listings).toHaveLength(1);
    expect(springIncluded.listings[0]?.status).toBe("included");

    // Open Fall Program -> Jamie must NOT roll into Fall.
    const fall = await openProgram("Fall Program");
    const fallReview = await listRecognition({ status: "in_review", publicationId: fall.id });
    expect(fallReview.listings).toHaveLength(0);
  });

  it("auto-groups repeat paid gifts and sums amounts to determine giving level without merging donations", async () => {
    const winter = await openProgram("Winter Program");
    await closeProgram(winter.id, winter.revision);
    const closedWinter = donationPublicationsResponseSchema.parse(
      await (await stub().listDonationPublications({ organizationId: org })).json(),
    ).current;
    if (!closedWinter) throw new Error("Expected closed winter publication");

    const gift1Id = crypto.randomUUID();
    const gift2Id = crypto.randomUUID();

    await runInDurableObject(stub(), (_instance, state) => {
      for (const [id, sess] of [
        [gift1Id, "sess-repeat-1"],
        [gift2Id, "sess-repeat-2"],
      ] as const) {
        const res = createDonationCheckout(state.storage, {
          action: "create_donation_checkout",
          organizationId: org,
          donationId: id,
          providerSessionId: sess,
          checkout: {
            amountCents: 2_500,
            anonymous: false,
            recognitionOptIn: true,
            buyerEmail: "jamie@example.test",
            buyerName: "Jamie Rivera",
            checkoutRequestId: crypto.randomUUID(),
            levelId: "level-friend",
            marketingConsent: false,
            publicationId: closedWinter.id,
            publicationRevision: closedWinter.revision,
            tributeName: "",
            tributeNotifyEmail: "",
            tributeType: "none",
          },
        });
        expect(res.status).toBe(201);
      }
    });

    const awaiting = await listRecognition({ status: "awaiting_next_program" });
    expect(awaiting.listings).toHaveLength(1);
    const listing = awaiting.listings[0];
    if (!listing) throw new Error("Expected awaiting listing");
    expect(listing.giftCount).toBe(2);
    expect(listing.totalAmountCents).toBe(5_000);
    // Two $25 Friend gifts sum to $50 -> Supporter!
    expect(listing.givingLevelName).toBe("Supporter");
    expect(listing.gifts.map((g) => g.donationId).sort()).toEqual([gift1Id, gift2Id].sort());

    // Staff can edit display name and split/combine without losing underlying gifts.
    const updateRes = await stub().updateRecognitionListing({
      organizationId: org,
      actorUserId: actor,
      mutation: {
        listingId: listing.id,
        displayName: "Jamie & Alex Rivera",
        expectedRevision: listing.revision,
        requestId: crypto.randomUUID(),
      },
    });
    expect(updateRes.status).toBe(200);

    const afterEdit = await listRecognition({ status: "awaiting_next_program" });
    expect(afterEdit.listings[0]?.displayName).toBe("Jamie & Alex Rivera");

    // Refunding one gift keeps the other gift in the listing and recalculates tier to Friend.
    await runInDurableObject(stub(), (_instance, state) => {
      const ref = refundDonation(state.storage, {
        action: "refund_donation",
        organizationId: org,
        actorUserId: actor,
        donationId: gift2Id,
        requestId: crypto.randomUUID(),
      });
      expect(ref.status).toBe(200);
    });

    const afterRefund = await listRecognition({ status: "awaiting_next_program" });
    expect(afterRefund.listings).toHaveLength(1);
    expect(afterRefund.listings[0]?.giftCount).toBe(1);
    expect(afterRefund.listings[0]?.givingLevelName).toBe("Friend");
  });

  it("rejects program-ad checkout when no program is accepting ads and uses date received for manual gifts", async () => {
    // No program open -> ad checkout rejected.
    await runInDurableObject(stub(), (_instance, state) => {
      const blocked = createDonationCheckout(state.storage, {
        action: "create_donation_checkout",
        organizationId: org,
        donationId: crypto.randomUUID(),
        providerSessionId: "sess-ad-blocked",
        checkout: {
          amountCents: 25_000,
          anonymous: false,
          recognitionOptIn: true,
          buyerEmail: "biz@example.test",
          buyerName: "Biz Sponsor",
          checkoutRequestId: crypto.randomUUID(),
          levelId: "level-sponsor",
          marketingConsent: false,
          tributeName: "",
          tributeNotifyEmail: "",
          tributeType: "none",
        },
      });
      expect(blocked.status).toBe(409);
    });

    // Open a program with cutoff in the past (2025-01-01) -> manual gift received before cutoff goes to in_review,
    // manual gift received after cutoff goes to awaiting_next_program.
    const pub = await openProgram("Archive Program", "2025-06-01", null);
    await runInDurableObject(stub(), (_instance, state) => {
      createManualDonation(state.storage, {
        action: "create_manual_donation",
        organizationId: org,
        actorUserId: actor,
        requestId: crypto.randomUUID(),
        donationId: crypto.randomUUID(),
        donation: {
          amountCents: 2_500,
          anonymous: false,
          recognitionOptIn: true,
          buyerEmail: "early@example.test",
          buyerName: "Early Check Donor",
          marketingConsent: false,
          paymentMethod: "check",
          paymentReference: "Check #101",
          receivedAt: "2025-05-15T12:00:00Z",
          thankYouSent: false,
          tributeName: "",
          tributeNotifyEmail: "",
          tributeType: "none",
        },
      });
      createManualDonation(state.storage, {
        action: "create_manual_donation",
        organizationId: org,
        actorUserId: actor,
        requestId: crypto.randomUUID(),
        donationId: crypto.randomUUID(),
        donation: {
          amountCents: 2_500,
          anonymous: false,
          recognitionOptIn: true,
          buyerEmail: "late@example.test",
          buyerName: "Late Check Donor",
          marketingConsent: false,
          paymentMethod: "check",
          paymentReference: "Check #102",
          receivedAt: "2025-06-15T12:00:00Z",
          thankYouSent: false,
          tributeName: "",
          tributeNotifyEmail: "",
          tributeType: "none",
        },
      });
    });

    const inReview = await listRecognition({ status: "in_review", publicationId: pub.id });
    expect(inReview.listings.map((l) => l.displayName)).toEqual(["Early Check Donor"]);
    const awaiting = await listRecognition({ status: "awaiting_next_program" });
    expect(awaiting.listings.map((l) => l.displayName)).toEqual(["Late Check Donor"]);
  });

  it("enqueues a pending Stripe donation once its webhook completes payment", async () => {
    const winter = await openProgram("Winter Program");
    await closeProgram(winter.id, winter.revision);
    const closedWinter = donationPublicationsResponseSchema.parse(
      await (await stub().listDonationPublications({ organizationId: org })).json(),
    ).current;
    if (!closedWinter) throw new Error("Expected closed winter publication");

    const donationId = crypto.randomUUID();
    const checkoutRequestId = crypto.randomUUID();
    await runInDurableObject(stub(), (_instance, state) => {
      const pending = createDonationCheckout(state.storage, {
        action: "create_stripe_pending_donation",
        organizationId: org,
        donationId,
        providerSessionId: "sess-stripe-1",
        checkout: {
          amountCents: 2_500,
          anonymous: false,
          recognitionOptIn: true,
          buyerEmail: "stripe@example.test",
          buyerName: "Stripe Donor",
          checkoutRequestId,
          levelId: "level-friend",
          marketingConsent: false,
          publicationId: closedWinter.id,
          publicationRevision: closedWinter.revision,
          tributeName: "",
          tributeNotifyEmail: "",
          tributeType: "none",
        },
      });
      expect(pending.status).toBe(201);
    });

    expect((await listRecognition({ status: "awaiting_next_program" })).awaitingCount).toBe(0);

    await runInDurableObject(stub(), (_instance, state) => {
      const completed = completeStripeDonation(state.storage, {
        action: "stripe_donation_completed",
        amountTotalCents: 2500,
        currency: "usd",
        organizationId: org,
        stripeEventId: "evt_rec_1",
        providerSessionId: "sess-stripe-1",
        providerPaymentId: "pi_rec_1",
        checkoutRequestId,
        paidAt: new Date().toISOString(),
      });
      expect(completed.status).toBe(200);
    });

    const awaiting = await listRecognition({ status: "awaiting_next_program" });
    expect(awaiting.awaitingCount).toBe(1);
    expect(awaiting.listings[0]?.displayName).toBe("Stripe Donor");
  });
});
