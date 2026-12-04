import type { TicketCheckoutQuote } from "@choir/contracts";
import { money } from "../shared";
export function TicketPriceSummary({
  quote,
  checkoutAmountSupported,
}: {
  quote: TicketCheckoutQuote;
  checkoutAmountSupported: boolean;
}) {
  const donationAmountCents = quote.donationAmountCents ?? 0;
  return (
    <div className="ticket-price-summary" aria-live="polite">
      <p>
        Tickets ({quote.quantity} × {money(quote.originalUnitPriceCents)}){" "}
        <span>{money(quote.originalSubtotalCents)}</span>
      </p>
      {quote.discountCode ? (
        <p>
          Discount ({quote.discountCode}): -{money(quote.discountAmountCents)}
        </p>
      ) : null}
      {donationAmountCents > 0 ? (
        <p>
          Optional donation <span>{money(donationAmountCents)}</span>
        </p>
      ) : null}
      <p>
        Processing fee <span>{money(quote.feeCents)}</span>
      </p>
      <p className="ticket-price-total">
        Total <strong>{money(quote.totalCents)}</strong>
      </p>
      {!checkoutAmountSupported ? (
        <p className="notice notice--error" id="single-ticket-minimum-payment" role="alert">
          Card payments must total at least $0.50. Increase the quantity or remove the discount
          code.
        </p>
      ) : null}
    </div>
  );
}
