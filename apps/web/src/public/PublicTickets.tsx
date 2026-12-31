import { datePartInTimeZone, zonedLocalDateTimeToUtc } from "@choir/domain";
import "../styles/components/ticket-credentials.css";
import "../styles/components/public-ticket-receipts.css";
import { GoogleAdsTag } from "./GoogleAdsTag";
import type { CheckoutRecoveryChoices } from "@choir/contracts";
import type { PublishedOrganizationProjection } from "@choir/contracts";
import { useEffect, useState } from "react";
import {
  getPublicCommerceProjection,
  getPublicTransactionFeeSettings,
  getPublishedOrganizationProjection,
} from "../api/public";
import { OrganizationLayout, PublicTransactionLayout } from "./PublicOrganizationSite";
import {
  type TicketDiscountState,
  TicketDiscountControls,
} from "./PublicTickets/discounts/TicketDiscountControls";
import { TicketBundlePurchaseForm } from "./PublicTickets/forms/TicketBundlePurchaseForm";
import { TicketCheckoutFooter } from "./PublicTickets/forms/TicketCheckoutFooter";
import { TicketReceipt } from "./PublicTickets/receipt/TicketReceipt";
import { DEFAULT_TRANSACTION_FEE_SETTINGS, type LoadState } from "./PublicTickets/shared";
import { TicketsContent } from "./PublicTickets/TicketsContent";

export {
  type TicketDiscountState,
  TicketCheckoutFooter,
  TicketDiscountControls,
  TicketReceipt,
  TicketBundlePurchaseForm,
  TicketsContent,
};

function mergePerformances(
  published:
    readonly PublishedOrganizationProjection["payload"]["performances"][number][] | undefined,
  commerce:
    readonly PublishedOrganizationProjection["payload"]["performances"][number][] | undefined,
): PublishedOrganizationProjection["payload"]["performances"][number][] {
  const map = new Map<string, PublishedOrganizationProjection["payload"]["performances"][number]>();
  for (const item of published ?? []) {
    map.set(item.id, item);
  }
  for (const item of commerce ?? []) {
    map.set(item.id, item);
  }
  return Array.from(map.values());
}

function combineProjections(
  published: PublishedOrganizationProjection | null,
  commerce: PublishedOrganizationProjection | null,
): PublishedOrganizationProjection {
  if (!published) {
    if (!commerce) {
      throw new Error("Projection unavailable");
    }
    return commerce;
  }
  if (!commerce) {
    return published;
  }
  const mediaFileIds = Array.from(
    new Set([...published.payload.mediaFileIds, ...commerce.payload.mediaFileIds]),
  );
  return {
    ...published,
    payload: {
      ...published.payload,
      ...(commerce.payload.checkoutDonation
        ? { checkoutDonation: commerce.payload.checkoutDonation }
        : {}),
      mediaFileIds,
      performances: mergePerformances(
        published.payload.performances,
        commerce.payload.performances,
      ),
      // A live commerce response is authoritative: omitted bundles are no longer offered.
      ticketBundles: commerce.payload.ticketBundles,
    },
    version: commerce.version,
  };
}

export function PublicTickets({
  pathname,
  recovery,
  embedded = false,
}: {
  readonly pathname: string;
  readonly recovery?: CheckoutRecoveryChoices | undefined;
  readonly embedded?: boolean;
}) {
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (state.status !== "ready") return;
    const { performances, ticketBundles, timezone } = state.projection.payload;
    let next = Infinity;
    function consider(time: number) {
      if (time > nowMs && time < next) next = time;
    }
    for (const event of performances) {
      if (event.ticketSalesOpenAt) consider(Date.parse(event.ticketSalesOpenAt));
      const start = Date.parse(event.startsAt);
      if (start > nowMs) {
        consider(start);
        const day = datePartInTimeZone(new Date(start), timezone);
        const midnight = zonedLocalDateTimeToUtc(day + "T00:00", timezone);
        if (midnight) consider(Date.parse(midnight));
      }
    }
    for (const bundle of ticketBundles) consider(Date.parse(bundle.saleEndAt));
    const refresh = () => {
      setNowMs(Date.now());
    };
    const timer = Number.isFinite(next)
      ? window.setTimeout(refresh, Math.max(0, Math.min(next - Date.now(), 2147483647)))
      : undefined;
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [nowMs, state]);
  const recovering = recovery !== undefined;
  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([
      Promise.resolve()
        .then(() => getPublishedOrganizationProjection(controller.signal))
        .catch(() => null),
      Promise.resolve()
        .then(() => getPublicCommerceProjection(controller.signal))
        .catch(() => null),
    ])
      .then(async ([published, commerce]) => {
        if (recovering && !commerce)
          throw new Error("Current ticket availability could not be loaded.");
        const projection = combineProjections(published, commerce);
        const feeSettings = await getPublicTransactionFeeSettings(controller.signal).catch(
          () => DEFAULT_TRANSACTION_FEE_SETTINGS,
        );
        setState({ feeSettings, projection, status: "ready" });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ status: "error" });
      });
    return () => {
      controller.abort();
    };
  }, [recovering]);

  useEffect(() => {
    if (state.status !== "ready") return;
    const orgName = state.projection.payload.organizationName;
    if (!orgName) return;
    const previousTitle = document.title;
    document.title = `Tickets · ${orgName}`;
    return () => {
      document.title = previousTitle;
    };
  }, [state]);
  const Container = embedded ? "section" : "main";
  if (state.status === "loading")
    return (
      <Container className="auth-layout">
        <p className="notice notice--info">Loading tickets…</p>
      </Container>
    );
  if (state.status === "error")
    return (
      <Container className="auth-layout">
        <p className="notice notice--error">Tickets are unavailable.</p>
      </Container>
    );
  const settings = state.projection.payload.settings;
  const content = (
    <>
      {!recovering && pathname !== "/tickets/order/success" ? (
        <GoogleAdsTag tagId={settings.googleAdsTagId} />
      ) : null}
      <TicketsContent
        recovery={recovery}
        feeSettings={state.feeSettings}
        nowMs={nowMs}
        pathname={pathname}
        projection={state.projection}
      />
    </>
  );

  if (embedded) return content;
  return settings.showBrandingHeaderFooter ? (
    <OrganizationLayout pathname={pathname} projection={state.projection}>
      {content}
    </OrganizationLayout>
  ) : (
    <PublicTransactionLayout projection={state.projection}>{content}</PublicTransactionLayout>
  );
}
