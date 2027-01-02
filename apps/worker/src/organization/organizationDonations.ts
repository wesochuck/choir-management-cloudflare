import { readOrganizationCalendarSettings } from "../calendar/organizationCalendar";
import {
  donationCheckoutRequestSchema,
  donationRecordSchema,
  donationRecordsResponseSchema,
  publicDonationReceiptResponseSchema,
  patronRecordsResponseSchema,
  type DonationCheckoutRequest,
  type DonationRecord,
  type PatronRecord,
} from "@choir/contracts";
import {
  renderDonationCsv,
  withCsvExportTimestamp,
  timestampedExportFilename,
  type DonationExportRow,
} from "@choir/domain";
import { z } from "zod";

import type { Env } from "../env";
import { issueSignedLink, verifySignedLinkScope } from "../security/signedLinks";
import {
  createStripeCheckoutSession,
  retrieveStripeCheckoutSession,
  StripeCheckoutError,
} from "../payments/stripeConnect";
import { TicketCheckoutUnavailableError, ticketCheckoutMode } from "../payments/ticketCheckout";
import { readOrganizationPaymentActivations } from "./organizationPaymentSettings";
import { PaymentRefundError, requestOrganizationProviderRefund } from "../payments/refundRequest";
import { invokeOrganizationRpc, organizationStoreStub } from "./rpc/client";
import { mutateOrganizationStore, readOrganizationStore, storeErrorCode } from "./rpc/repository";
import { queueDonationAlert } from "./donationAlerts";
import type { FinancialAlertDatabase } from "./ticketSaleAlerts";

interface ActorContext {
  readonly actorUserId: string;
  readonly organizationId: string;
  readonly requestId: string;
}

const internalDonationRecordSchema = donationRecordSchema.extend({
  providerPaymentId: z.string().default(""),
  providerSessionId: z.string().default(""),
});

export class DonationError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "DonationError";
  }
}

async function expirePendingDonationCheckout(
  env: Pick<Env, "ORGANIZATION_STORE">,
  organizationId: string,
  donationId: string,
  checkoutRequestId: string,
  providerSessionId: string,
): Promise<void> {
  const response = await mutateOrganizationStore(
    env,
    organizationId,
    "/internal/donations/manage",
    {
      action: "stripe_donation_expired",
      checkoutRequestId,
      organizationId,
      providerPaymentId: "",
      providerSessionId,
      stripeEventId: `checkout-failed:${donationId}`,
    },
  );
  if (!response.ok)
    throw new DonationError(
      "donation_checkout_cleanup_failed",
      503,
      "The donation checkout could not be cleaned up.",
    );
}

type CheckoutMode = "disabled" | "fake" | "stripe";

function donationCheckoutMode(
  env: Pick<Env, "APP_ENV" | "EXTERNAL_EFFECTS_MODE" | "STRIPE_PAYMENTS_ENABLED">,
): CheckoutMode {
  try {
    return ticketCheckoutMode(env);
  } catch (error: unknown) {
    if (error instanceof TicketCheckoutUnavailableError) return "disabled";
    throw error;
  }
}

// eslint-disable-next-line complexity -- coordinates the fake and Stripe Connect checkout paths.
export async function createDonationCheckoutSession(
  env: Pick<
    Env,
    | "APP_ENV"
    | "EXTERNAL_EFFECTS_MODE"
    | "ORGANIZATION_STORE"
    | "SIGNED_LINK_SECRET"
    | "STRIPE_PAYMENTS_ENABLED"
    | "STRIPE_SECRET_KEY"
  > & { readonly CONTROL_DB?: FinancialAlertDatabase },
  organizationId: string,
  origin: string,
  checkout: DonationCheckoutRequest,
) {
  const validated = donationCheckoutRequestSchema.parse(checkout);
  const checkoutMode = donationCheckoutMode(env);
  if (checkoutMode === "disabled") {
    throw new DonationError("donations_disabled", 501, "Donations are disabled.");
  }
  const donationId = crypto.randomUUID();
  if (checkoutMode === "stripe") {
    const settings = await readOrganizationPaymentActivations(env, organizationId);
    if (!settings.activations.donations) {
      throw new DonationError(
        "payments_not_activated",
        409,
        "Online donation payments are not enabled for this Organization.",
      );
    }
    const stripeStatusResponse = await invokeOrganizationRpc(
      organizationStoreStub(env, organizationId),
      `https://organization.internal/internal/stripe-connect?organizationId=${encodeURIComponent(organizationId)}`,
    );
    const stripeStatus = z
      .object({
        accountId: z
          .string()
          .regex(/^acct_[A-Za-z0-9]+$/)
          .nullable(),
        status: z.enum(["not_started", "onboarding", "restricted", "ready"]),
      })
      .safeParse(await stripeStatusResponse.json().catch(() => null));
    const secretKey = env.STRIPE_SECRET_KEY?.trim() ?? "";
    if (!stripeStatusResponse.ok || !stripeStatus.success || stripeStatus.data.status !== "ready") {
      throw new DonationError(
        "stripe_account_not_ready",
        409,
        "Online donations are not available until the Organization finishes Stripe setup.",
      );
    }
    if (!secretKey || !stripeStatus.data.accountId) {
      throw new DonationError("stripe_not_configured", 503, "Online donations are not configured.");
    }
    const pendingSessionId = `pending_${donationId}`;
    const pendingResponse = await mutateOrganizationStore(
      env,
      organizationId,
      "/internal/donations/manage",
      {
        action: "create_stripe_pending_donation",
        checkout: validated,
        donationId,
        organizationId,
        providerSessionId: pendingSessionId,
      },
    );
    if (!pendingResponse.ok) {
      throw new DonationError(
        await storeErrorCode(pendingResponse, "donation_error"),
        pendingResponse.status,
        "The donation could not be reserved.",
      );
    }
    const isNewReservation = pendingResponse.status === 201;
    const pendingDonation = internalDonationRecordSchema.parse(await pendingResponse.json());
    if (pendingDonation.status === "expired") {
      throw new DonationError(
        "donation_checkout_expired",
        409,
        "This donation attempt has expired. Please start a new checkout.",
      );
    }
    const issuedAt = Math.floor(new Date(pendingDonation.createdAt).getTime() / 1000);
    const successToken = await issueSignedLink(env.SIGNED_LINK_SECRET, {
      algorithm: "HS256",
      expiresAt: issuedAt + 7 * 24 * 60 * 60,
      issuedAt,
      nonce: pendingDonation.id,
      organizationId,
      purpose: "donation_receipt",
      resourceId: pendingDonation.id,
      version: 1,
    });
    const successUrl = new URL("/donate/success", origin);
    successUrl.searchParams.set("token", successToken);
    if (pendingDonation.status === "paid") {
      return {
        checkoutMode,
        donation: donationRecordSchema.parse(pendingDonation),
        successToken,
        url: successUrl.href,
      };
    }

    const alreadyAttached =
      Boolean(pendingDonation.providerSessionId) &&
      !pendingDonation.providerSessionId.startsWith("pending_");
    if (alreadyAttached) {
      try {
        const existingSession = await retrieveStripeCheckoutSession(
          secretKey,
          stripeStatus.data.accountId,
          pendingDonation.providerSessionId,
        );
        await organizationStoreStub(env, organizationId).capturePaymentResourceReminder({
          organizationId,
          kind: "donation",
          resourceId: pendingDonation.id,
        });
        return {
          checkoutMode,
          donation: donationRecordSchema.parse(pendingDonation),
          successToken,
          url: existingSession.url,
        };
      } catch {
        // Fall back to creation or recovery via idempotency key
      }
    }

    const lineItems = [
      { productName: "Donation", quantity: 1, unitAmountCents: pendingDonation.amountCents },
      ...(pendingDonation.feeCents > 0
        ? [
            {
              productName: "Processing fee",
              productDescription: "Covers payment processing costs",
              quantity: 1,
              unitAmountCents: pendingDonation.feeCents,
            },
          ]
        : []),
    ];
    let stripeSession: { readonly id: string; readonly url: string };
    try {
      stripeSession = await createStripeCheckoutSession(secretKey, stripeStatus.data.accountId, {
        createdAt: pendingDonation.createdAt,
        cancelUrl: new URL("/donate", origin).href,
        currency: "usd",
        customerEmail: pendingDonation.buyerEmail,
        lineItems,
        metadata: {
          checkout_request_id: validated.checkoutRequestId,
          donation_id: pendingDonation.id,
          organization_id: organizationId,
          payment_type: "donation",
        },
        organizationName: settings.organizationName,
        successUrl: successUrl.href,
      });
    } catch (error: unknown) {
      if (isNewReservation) {
        await expirePendingDonationCheckout(
          env,
          organizationId,
          pendingDonation.id,
          validated.checkoutRequestId,
          pendingSessionId,
        );
      }
      if (error instanceof StripeCheckoutError) {
        throw new DonationError(
          "stripe_checkout_unavailable",
          503,
          "Stripe checkout is unavailable.",
        );
      }
      throw error;
    }
    const attachedResponse = await mutateOrganizationStore(
      env,
      organizationId,
      "/internal/donations/manage",
      {
        action: "attach_stripe_donation_session",
        donationId: pendingDonation.id,
        organizationId,
        providerSessionId: stripeSession.id,
      },
    );
    if (!attachedResponse.ok) {
      if (isNewReservation) {
        await expirePendingDonationCheckout(
          env,
          organizationId,
          pendingDonation.id,
          validated.checkoutRequestId,
          pendingSessionId,
        );
      }
      throw new DonationError(
        "donation_checkout_attach_failed",
        503,
        "Stripe checkout could not be attached.",
      );
    }
    await organizationStoreStub(env, organizationId).capturePaymentResourceReminder({
      organizationId,
      kind: "donation",
      resourceId: pendingDonation.id,
    });
    return {
      checkoutMode,
      donation: donationRecordSchema.parse(await attachedResponse.json()),
      successToken,
      url: stripeSession.url,
    };
  }
  const providerSessionId = `fake_session_${crypto.randomUUID()}`;
  const response = await mutateOrganizationStore(
    env,
    organizationId,
    "/internal/donations/manage",
    {
      action: "create_donation_checkout",
      checkout: validated,
      donationId,
      organizationId,
      providerSessionId,
    },
  );
  if (!response.ok) {
    const code = await storeErrorCode(response, "donation_error");
    throw new DonationError(code, response.status, "The donation could not be completed.");
  }
  const donation = donationRecordSchema.parse(await response.json());
  if (donation.status === "paid") {
    try {
      await queueDonationAlert(env, {
        actorUserId: "public_guest",
        amountCents: donation.amountCents,
        buyerEmail: donation.buyerEmail,
        buyerName: donation.buyerName,
        currency: "USD",
        donationId: donation.id,
        feeCents: donation.feeCents,
        includesProgramAd: donation.includesProgramAd,
        orderUrl: `${origin}/admin/donations`,
        organizationId,
        organizationOrigin: origin,
        paymentMethod: donation.paymentMethod,
        paymentReference: donation.paymentReference,
        requestId: crypto.randomUUID(),
        selectedLevelName: donation.selectedLevelName,
        sponsorName: donation.sponsorName,
        tributeName: donation.tributeName,
        tributeType: donation.tributeType,
      });
    } catch {
      // Best-effort alert queueing; don't fail checkout if alert queueing fails
    }
  }
  const issuedAt = Math.floor(Date.now() / 1000);
  const successToken = await issueSignedLink(env.SIGNED_LINK_SECRET, {
    algorithm: "HS256",
    expiresAt: issuedAt + 7 * 24 * 60 * 60,
    issuedAt,
    nonce: crypto.randomUUID(),
    organizationId,
    purpose: "donation_receipt",
    resourceId: donation.id,
    version: 1,
  });
  const url = new URL("/donate/success", origin);
  url.searchParams.set("token", successToken);
  return {
    checkoutMode,
    donation: donationRecordSchema.parse(donation),
    successToken,
    url: url.href,
  };
}

export async function listOrganizationDonations(
  env: Pick<Env, "ORGANIZATION_STORE">,
  organizationId: string,
): Promise<readonly DonationRecord[]> {
  const response = await readOrganizationStore(env, organizationId, "/internal/donations/list");
  if (!response.ok) throw new DonationError("donations_unavailable", 503, "Donations unavailable.");
  return donationRecordsResponseSchema.omit({ requestId: true }).parse(await response.json())
    .donations;
}

export async function readOrganizationDonationCsv(
  env: Pick<Env, "ORGANIZATION_STORE">,
  organizationId: string,
): Promise<{ readonly content: string; readonly filename: string }> {
  const donations = await listOrganizationDonations(env, organizationId);
  const rows: DonationExportRow[] = donations.map((donation) => ({
    amountPaidCents: donation.amountCents,
    anonymous: donation.anonymous,
    createdAt: donation.createdAt,
    donorEmail: donation.anonymous ? "" : donation.buyerEmail,
    donorName: donation.anonymous ? "Anonymous" : donation.buyerName,
    id: donation.id,
    paymentMethod: donation.paymentMethod,
    paymentReference: donation.paymentReference,
    status: donation.status,
    thankYouSentAt: donation.thankYouSentAt,
    tributeName: donation.tributeName,
    tributeType: donation.tributeType,
  }));
  const { timezone } = await readOrganizationCalendarSettings(env, organizationId);
  const createdAt = new Date();
  return {
    content: withCsvExportTimestamp(renderDonationCsv(rows), createdAt, timezone),
    filename: timestampedExportFilename("donations.csv", createdAt, timezone),
  };
}

export async function listOrganizationPatrons(
  env: Pick<Env, "ORGANIZATION_STORE">,
  organizationId: string,
): Promise<readonly PatronRecord[]> {
  const response = await readOrganizationStore(env, organizationId, "/internal/donations/patrons");
  if (!response.ok) throw new DonationError("patrons_unavailable", 503, "Patrons unavailable.");
  return patronRecordsResponseSchema.omit({ requestId: true }).parse(await response.json()).patrons;
}

export async function readPublicDonationReceipt(
  env: Pick<Env, "ORGANIZATION_STORE" | "SIGNED_LINK_SECRET">,
  organizationId: string,
  token: string,
) {
  const envelope = await verifySignedLinkScope(env.SIGNED_LINK_SECRET, token, {
    expectedOrganizationId: organizationId,
    expectedPurpose: "donation_receipt",
  });
  if (!envelope?.resourceId || !z.uuid().safeParse(envelope.resourceId).success) {
    throw new DonationError("donation_receipt_invalid", 404, "Donation receipt not found.");
  }
  const url = new URL("https://organization.internal/internal/donations/donation");
  url.searchParams.set("donationId", envelope.resourceId);
  url.searchParams.set("organizationId", organizationId);
  const response = await invokeOrganizationRpc(organizationStoreStub(env, organizationId), url);
  if (!response.ok) throw new DonationError("donation_not_found", 404, "Donation not found.");
  const donation = donationRecordSchema.parse(await response.json());
  const sponsorToken =
    donation.includesProgramAd && donation.status === "paid"
      ? await issueSignedLink(env.SIGNED_LINK_SECRET, {
          algorithm: "HS256",
          expiresAt: Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60,
          issuedAt: Math.floor(Date.now() / 1000),
          nonce: crypto.randomUUID(),
          organizationId,
          purpose: "donation_sponsor_artwork",
          resourceId: donation.id,
          version: 1,
        })
      : null;
  return publicDonationReceiptResponseSchema.parse({
    ...donation,
    requestId: crypto.randomUUID(),
    sponsorToken,
  });
}

export async function readOrganizationDonationById(
  env: Pick<Env, "ORGANIZATION_STORE">,
  organizationId: string,
  donationId: string,
): Promise<DonationRecord | null> {
  const url = new URL("https://organization.internal/internal/donations/donation");
  url.searchParams.set("donationId", donationId);
  url.searchParams.set("organizationId", organizationId);
  const response = await invokeOrganizationRpc(organizationStoreStub(env, organizationId), url);
  if (response.status === 404) return null;
  if (!response.ok) throw new DonationError("donation_not_found", 404, "Donation not found.");
  return donationRecordSchema.parse(await response.json());
}

export async function attachOrganizationDonationArtwork(
  env: Pick<Env, "ORGANIZATION_STORE">,
  actor: {
    readonly actorType: "organization_member" | "public_sponsor";
    readonly actorUserId: string;
    readonly donationId: string;
    readonly fileId: string;
    readonly organizationId: string;
    readonly requestId: string;
  },
): Promise<DonationRecord> {
  const response = await mutateOrganizationStore(
    env,
    actor.organizationId,
    "/internal/donations/manage",
    {
      action: "attach_donation_artwork",
      actorType: actor.actorType,
      actorUserId: actor.actorUserId,
      donationId: actor.donationId,
      fileId: actor.fileId,
      organizationId: actor.organizationId,
      requestId: actor.requestId,
    },
  );
  if (!response.ok) {
    const code = await storeErrorCode(response, "donation_error");
    throw new DonationError(code, response.status, "The donation artwork could not be updated.");
  }
  return donationRecordSchema.parse(await response.json());
}

export async function recordManualOrganizationDonation(
  env: Pick<Env, "ORGANIZATION_STORE"> & {
    readonly CONTROL_DB?: FinancialAlertDatabase;
    readonly SIGNED_LINK_SECRET?: string;
  },
  actor: ActorContext & { readonly organizationOrigin?: string },
  donation: unknown,
): Promise<DonationRecord> {
  const response = await mutateOrganizationStore(
    env,
    actor.organizationId,
    "/internal/donations/manage",
    {
      action: "create_manual_donation",
      ...actor,
      donation,
      donationId: crypto.randomUUID(),
    },
  );
  if (!response.ok) {
    const code = await storeErrorCode(response, "donation_error");
    throw new DonationError(code, response.status, "The manual donation could not be recorded.");
  }
  const created = donationRecordSchema.parse(await response.json());
  if (created.status === "paid" && env.SIGNED_LINK_SECRET) {
    try {
      const origin = actor.organizationOrigin ?? `https://${actor.organizationId}`;
      await queueDonationAlert(
        {
          ...(env.CONTROL_DB ? { CONTROL_DB: env.CONTROL_DB } : {}),
          ORGANIZATION_STORE: env.ORGANIZATION_STORE,
          SIGNED_LINK_SECRET: env.SIGNED_LINK_SECRET,
        },
        {
          actorUserId: actor.actorUserId,
          amountCents: created.amountCents,
          buyerEmail: created.buyerEmail,
          buyerName: created.buyerName,
          currency: "USD",
          donationId: created.id,
          feeCents: created.feeCents,
          includesProgramAd: created.includesProgramAd,
          orderUrl: `${origin}/admin/donations`,
          organizationId: actor.organizationId,
          organizationOrigin: origin,
          paymentMethod: created.paymentMethod,
          paymentReference: created.paymentReference,
          requestId: actor.requestId,
          selectedLevelName: created.selectedLevelName,
          sponsorName: created.sponsorName,
          tributeName: created.tributeName,
          tributeType: created.tributeType,
        },
      );
    } catch {
      // Best-effort alert queueing; don't fail recording if alert queueing fails
    }
  }
  return created;
}

export async function updateOrganizationDonationThankYou(
  env: Pick<Env, "ORGANIZATION_STORE">,
  actor: ActorContext,
  payload: { readonly donationId: string; readonly thankYouSent: boolean },
): Promise<DonationRecord> {
  const response = await mutateOrganizationStore(
    env,
    actor.organizationId,
    "/internal/donations/manage",
    {
      action: "update_donation_thank_you",
      ...actor,
      donationId: payload.donationId,
      thankYouSent: payload.thankYouSent,
    },
  );
  if (!response.ok) {
    const code = await storeErrorCode(response, "donation_error");
    throw new DonationError(
      code,
      response.status,
      code === "refunded_donation_thank_you_not_allowed"
        ? "A thank-you letter cannot be marked as sent for a refunded donation."
        : "The thank-you letter status could not be updated.",
    );
  }
  return donationRecordSchema.parse(await response.json());
}

export async function refundOrganizationDonation(
  env: Pick<Env, "APP_ENV" | "EXTERNAL_EFFECTS_MODE" | "ORGANIZATION_STORE" | "STRIPE_SECRET_KEY">,
  actor: ActorContext,
  donationId: string,
): Promise<DonationRecord> {
  const current = (await listOrganizationDonations(env, actor.organizationId)).find(
    ({ id }) => id === donationId,
  );
  if (!current) throw new DonationError("donation_not_found", 404, "Donation not found.");
  if (current.ticketPurchaseId) {
    throw new DonationError(
      "linked_ticket_order_refund_required",
      409,
      "This donation was added to a ticket order. Refund the linked ticket order to refund the full payment.",
    );
  }
  if (current.paymentMethod === "stripe") {
    let refundRequest: { readonly fake: boolean };
    try {
      refundRequest = await requestOrganizationProviderRefund(env, {
        actorUserId: actor.actorUserId,
        organizationId: actor.organizationId,
        paymentType: "donation",
        requestId: actor.requestId,
        resourceId: z.uuid().parse(donationId),
      });
    } catch (error: unknown) {
      if (error instanceof PaymentRefundError) {
        throw new DonationError(error.code, error.status, error.message);
      }
      throw error;
    }
    if (!refundRequest.fake) return { ...current, refundRequested: true };
  }
  const response = await mutateOrganizationStore(
    env,
    actor.organizationId,
    "/internal/donations/manage",
    {
      action: "refund_donation",
      ...actor,
      donationId: z.uuid().parse(donationId),
    },
  );
  if (!response.ok) {
    const code = await storeErrorCode(response, "donation_error");
    throw new DonationError(code, response.status, "The donation could not be refunded.");
  }
  return donationRecordSchema.parse(await response.json());
}
