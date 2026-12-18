import { checkoutRecoveryFormDefaults, checkoutRecoveryTotalChanged } from "@choir/domain";
import type { CheckoutRecoveryChoices } from "@choir/contracts";
import { PublicCopy } from "../../PublicCopy";
import { NumberInput } from "@choir/ui";
import type { PublishedOrganizationProjection, TransactionFeeSettings } from "@choir/contracts";
import { isSupportedPaidCheckoutAmount, ticketUnitPriceCents } from "@choir/domain";
import { useState, type SyntheticEvent } from "react";

import { TicketPriceSummary } from "./TicketPriceSummary";
import { EMPTY_CHECKOUT_DONATION, type CheckoutDonationSelection } from "./checkoutDonationState";
import { TicketCheckoutDonationFields } from "./TicketCheckoutDonationFields";
import { TicketGiftFields } from "./TicketGiftFields";
import type { TicketCheckoutRequest } from "@choir/contracts";
import { AuthApiError } from "../../../api/client";
import { quotePublicTicketCheckout, createPublicTicketCheckout } from "../../../api/ticketing";
import { shouldStartNewTicketCheckoutAttempt } from "../../checkoutAttempt";
import { PublicGraphicImage } from "../../PublicGraphicImage";
import { mediaUrl } from "../../publicMedia";
import { getEventVenueDetails } from "../../venueDetails";
import { TicketDiscountControls } from "../discounts/TicketDiscountControls";
import { useTicketDiscountQuote } from "../discounts/useTicketDiscountQuote";
import { money, publicDate, publicTime } from "../shared";
import { TicketBundleSuggestions } from "./TicketBundleSuggestions";
import { TicketCheckoutFooter } from "./TicketCheckoutFooter";

export function TicketPurchaseForm({
  recovery,
  event,
  feeSettings,
  nowMs,
  projection,
}: {
  readonly recovery?: CheckoutRecoveryChoices | undefined;
  readonly event: PublishedOrganizationProjection["payload"]["performances"][number];
  readonly feeSettings: TransactionFeeSettings;
  readonly nowMs: number;
  readonly projection: PublishedOrganizationProjection;
}) {
  const [gift, setGift] = useState<TicketCheckoutRequest["gift"]>();
  const [donation, setDonation] = useState<CheckoutDonationSelection>(EMPTY_CHECKOUT_DONATION);
  const restored = checkoutRecoveryFormDefaults(recovery);
  const [buyerName, setBuyerName] = useState("");
  const [buyerEmail, setBuyerEmail] = useState(restored.email);
  const [checkoutRequestId, setCheckoutRequestId] = useState(() => crypto.randomUUID());
  const [confirmEmail, setConfirmEmail] = useState(restored.email);
  const [quantity, setQuantity] = useState(restored.quantity);
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const unitPriceCents = ticketUnitPriceCents({
    advancePriceCents: event.advancePriceCents,
    dayOfPriceCents: event.dayOfPriceCents,
    now: new Date(nowMs),
    startsAt: event.startsAt,
    timezone: projection.payload.timezone,
  });
  const discount = useTicketDiscountQuote({
    donationAmountCents: donation.amountCents,
    initialCode: restored.discountCode,
    feeSettings,
    quantity,
    target: { eventId: event.id },
    unitPriceCents,
  });
  const displayedQuote = discount.displayQuote;
  const checkoutAmountSupported = isSupportedPaidCheckoutAmount(displayedQuote.totalCents);

  async function submit(formEvent: SyntheticEvent<HTMLFormElement>) {
    formEvent.preventDefault();
    if (!checkoutAmountSupported) {
      setError(
        "Card payments must total at least $0.50. Increase the quantity or remove the discount code.",
      );
      return;
    }
    if (buyerEmail.trim().toLowerCase() !== confirmEmail.trim().toLowerCase()) {
      setError("Email addresses must match.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await createPublicTicketCheckout({
        ...(gift ? { gift } : {}),
        ...(donation.amountCents >= 100
          ? {
              donation: {
                amountCents: donation.amountCents,
                ...(donation.recognitionDisplayName.trim()
                  ? { recognitionDisplayName: donation.recognitionDisplayName.trim() }
                  : {}),
                recognitionOptIn: donation.recognitionOptIn,
              },
            }
          : {}),
        expectedTotalCents: displayedQuote.totalCents,
        buyerEmail: buyerEmail.trim(),
        buyerName: buyerName.trim(),
        checkoutRequestId,
        eventId: event.id,
        marketingOptIn,
        quantity,
        ...(discount.appliedCode ? { discountCode: discount.appliedCode } : {}),
      });
      window.location.assign(result.url);
    } catch (failure: unknown) {
      if (failure instanceof AuthApiError && failure.code === "ticket_price_changed") {
        try {
          discount.updateQuote(
            await quotePublicTicketCheckout({
              eventId: event.id,
              bundleId: null,
              ...(donation.amountCents >= 100 ? { donationAmountCents: donation.amountCents } : {}),
              quantity,
              ...(discount.appliedCode ? { discountCode: discount.appliedCode } : {}),
            }),
          );
        } catch {
          setError("Current prices could not be loaded. Refresh to try again.");
          setBusy(false);
          return;
        }
      }
      if (shouldStartNewTicketCheckoutAttempt(failure)) {
        setCheckoutRequestId(crypto.randomUUID());
      }
      setError(
        failure instanceof Error ? failure.message : "The ticket order could not be completed.",
      );
      setBusy(false);
    }
  }

  return (
    <section className="public-section public-section--narrow public-section--ticket-checkout">
      <a href="/tickets">← All tickets</a>
      {event.graphicFileId ? (
        <PublicGraphicImage
          alt={event.title}
          className="ticket-purchase-hero__image"
          src={mediaUrl(projection, event.graphicFileId)}
          wrapperClassName="ticket-purchase-hero"
        />
      ) : null}
      <h1>{event.title}</h1>
      <p>{publicDate(event.startsAt, projection.payload.timezone)}</p>
      {(() => {
        const venueDetails = getEventVenueDetails(event);
        if (!venueDetails.displayName && !venueDetails.venueAddress) return null;
        return (
          <div className="public-performance-venue">
            {venueDetails.displayName ? (
              <p className="public-performance-venue__name">{venueDetails.displayName}</p>
            ) : null}
            {venueDetails.venueAddress ? (
              <p className="public-performance-venue__address">{venueDetails.venueAddress}</p>
            ) : null}
            {venueDetails.googleMapsUrl ? (
              <p>
                <a
                  className="public-performance-venue__map-link"
                  href={venueDetails.googleMapsUrl}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  View on Google Maps
                </a>
              </p>
            ) : null}
          </div>
        );
      })()}
      {event.doorsOpenTime ? <p>Doors open at {publicTime(event.doorsOpenTime)}.</p> : null}
      <PublicCopy text={event.publicDetails} />
      <TicketBundleSuggestions
        bundles={projection.payload.ticketBundles}
        eventId={event.id}
        nowMs={nowMs}
      />
      {checkoutRecoveryTotalChanged(recovery, displayedQuote.totalCents) ? (
        <p className="notice notice--info" role="status">
          Your checkout total has changed. Review current prices, fees, and discounts below before
          continuing.
        </p>
      ) : null}
      <form className="panel form-stack" onSubmit={(formEvent) => void submit(formEvent)}>
        {error ? (
          <p className="notice notice--error" id="single-ticket-order-error" role="alert">
            {error}
          </p>
        ) : null}
        <label className="field">
          Name on order
          <input
            aria-describedby={error ? "single-ticket-order-error" : undefined}
            maxLength={200}
            onChange={(e) => {
              setBuyerName(e.target.value);
            }}
            required
            value={buyerName}
          />
        </label>
        <label className="field">
          Email
          <input
            aria-describedby={error ? "single-ticket-order-error" : undefined}
            onChange={(e) => {
              setBuyerEmail(e.target.value);
            }}
            required
            type="email"
            value={buyerEmail}
          />
        </label>
        <label className="field">
          Confirm email
          <input
            aria-describedby={error ? "single-ticket-order-error" : undefined}
            aria-invalid={Boolean(error?.toLowerCase().includes("email"))}
            onChange={(e) => {
              setConfirmEmail(e.target.value);
            }}
            required
            type="email"
            value={confirmEmail}
          />
        </label>
        <TicketGiftFields gift={gift} onChange={setGift} />
        <h2>Tickets</h2>
        <div className="ticket-price-entry">
          <label className="field">
            Quantity
            <NumberInput
              max="10"
              min="1"
              onChange={(e) => {
                const raw = Number(e.target.value);
                const clamped = Number.isFinite(raw)
                  ? Math.min(Math.max(1, Math.trunc(raw)), 10)
                  : 1;
                setQuantity(clamped);
              }}
              step="1"
              value={quantity}
            />
          </label>
          <div>
            <strong>{money(displayedQuote.originalUnitPriceCents)} per ticket</strong>
            {displayedQuote.feeCents > 0 && <small>Plus a processing fee</small>}
          </div>
        </div>
        <TicketDiscountControls state={discount} />
        <TicketCheckoutDonationFields
          config={projection.payload.checkoutDonation}
          nowMs={nowMs}
          onChange={setDonation}
          value={donation}
        />
        <label className="checkbox-row">
          <input
            checked={marketingOptIn}
            onChange={(e) => {
              setMarketingOptIn(e.target.checked);
            }}
            type="checkbox"
          />
          <span>I would like to receive updates about future events and programs</span>
        </label>
        <TicketPriceSummary
          quote={displayedQuote}
          checkoutAmountSupported={checkoutAmountSupported}
        />
        <TicketCheckoutFooter
          paymentLabel={gift?.mode === "email" ? "Pay & email gift" : undefined}
          busy={busy}
          disabled={busy || discount.quoteBusy || !checkoutAmountSupported}
          totalCents={displayedQuote.totalCents}
        />
      </form>
    </section>
  );
}
