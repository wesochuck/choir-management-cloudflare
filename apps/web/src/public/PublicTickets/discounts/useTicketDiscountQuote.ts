import type {
  TicketCheckoutQuote,
  TicketCheckoutQuoteRequest,
  TransactionFeeSettings,
} from "@choir/contracts";
import { ticketOrderQuote } from "@choir/domain";
import { useEffect, useState } from "react";
import {
  getPublicTicketDiscountAvailability,
  quotePublicTicketCheckout,
} from "../../../api/ticketing";

export interface TicketDiscountTarget {
  readonly bundleId?: string;
  readonly eventId?: string;
}

export interface TicketDiscountState {
  readonly appliedCode: string | null;
  readonly applyCode: () => void;
  readonly clearCode: () => void;
  readonly codeInput: string;
  readonly displayQuote: TicketCheckoutQuote;
  readonly hasRedeemableCode: boolean;
  readonly quoteBusy: boolean;
  readonly quoteError: string | null;
  readonly setCodeInput: (value: string) => void;
}

export function useTicketDiscountQuote({
  donationAmountCents = 0,
  initialCode = "",
  feeSettings,
  quantity,
  target,
  unitPriceCents,
}: {
  readonly donationAmountCents?: number;
  readonly initialCode?: string;
  readonly feeSettings: TransactionFeeSettings;
  readonly quantity: number;
  readonly target: TicketDiscountTarget;
  readonly unitPriceCents: number;
}): TicketDiscountState & { updateQuote: (quote: TicketCheckoutQuote) => void } {
  const [hasRedeemableCode, setHasRedeemableCode] = useState(false);
  const normalizedInitialCode = initialCode.trim();
  const [codeInput, setCodeInput] = useState(normalizedInitialCode);
  const [appliedCode, setAppliedCode] = useState<string | null>(normalizedInitialCode || null);
  const [quote, setQuote] = useState<TicketCheckoutQuote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const bundleId = target.bundleId;
  const eventId = target.eventId;

  useEffect(() => {
    const controller = new AbortController();
    void getPublicTicketDiscountAvailability(
      {
        ...(bundleId ? { bundleId } : {}),
        ...(eventId ? { eventId } : {}),
      },
      controller.signal,
    )
      .then((available) => {
        if (!controller.signal.aborted) setHasRedeemableCode(available);
      })
      .catch(() => {
        if (!controller.signal.aborted) setHasRedeemableCode(false);
      });
    return () => {
      controller.abort();
    };
  }, [bundleId, eventId]);

  useEffect(() => {
    if (!appliedCode && !eventId) return;
    const controller = new AbortController();
    void Promise.resolve()
      .then(() =>
        quotePublicTicketCheckout(
          {
            bundleId: bundleId ?? null,
            ...(appliedCode ? { discountCode: appliedCode } : {}),
            ...(donationAmountCents > 0 ? { donationAmountCents } : {}),
            eventId: eventId ?? null,
            quantity,
          } satisfies TicketCheckoutQuoteRequest,
          controller.signal,
        ),
      )
      .then((nextQuote) => {
        if (controller.signal.aborted) return;
        setQuote(nextQuote);
        setQuoteError(null);
      })
      .catch((failure: unknown) => {
        if (controller.signal.aborted) return;
        setQuote(null);
        setAppliedCode(null);
        if (!appliedCode) return;
        setQuoteError(
          failure instanceof Error ? failure.message : "This code is not valid for this purchase.",
        );
      });
    return () => {
      controller.abort();
    };
  }, [appliedCode, bundleId, donationAmountCents, eventId, quantity]);

  const computedLocal = ticketOrderQuote(
    {
      discountType: "fixed",
      discountValue: 0,
      donationAmountCents,
      quantity,
      unitPriceCents,
    },
    feeSettings,
  );
  const localQuote: TicketCheckoutQuote = {
    discountAmountCents: computedLocal.discountAmountCents,
    discountCode: null,
    discountType: null,
    discountValue: null,
    discountedSubtotalCents: computedLocal.discountedSubtotalCents,
    donationAmountCents: computedLocal.donationAmountCents,
    donationFeeCents: computedLocal.donationFeeCents,
    feeCents: computedLocal.feeCents,
    originalSubtotalCents: computedLocal.originalSubtotalCents,
    originalUnitPriceCents: unitPriceCents,
    quantity,
    ticketFeeCents: computedLocal.ticketFeeCents,
    totalCents: computedLocal.totalCents,
  };

  const matchingQuote =
    quote?.quantity === quantity &&
    (quote.donationAmountCents ?? 0) === donationAmountCents &&
    (quote.discountCode ?? "").toUpperCase() === (appliedCode ?? "").toUpperCase()
      ? quote
      : null;
  return {
    appliedCode,
    applyCode: () => {
      const nextCode = codeInput.trim();
      setQuoteError(null);
      if (!nextCode) {
        setAppliedCode(null);
        setQuote(null);
        return;
      }
      setAppliedCode(nextCode);
    },
    clearCode: () => {
      setCodeInput("");
      setAppliedCode(null);
      setQuote(null);
      setQuoteError(null);
    },
    codeInput,
    updateQuote: setQuote,
    displayQuote: matchingQuote ?? localQuote,
    hasRedeemableCode: hasRedeemableCode || Boolean(initialCode),
    quoteBusy: Boolean(appliedCode && !matchingQuote),
    quoteError,
    setCodeInput,
  };
}
