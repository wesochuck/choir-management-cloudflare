import type { CheckoutRecoveryChoices } from "@choir/contracts";
import { publicPageHeading } from "../publicPageLabels";
import { ticketSalesPath, ticketUnitPriceCents } from "@choir/domain";
import type { PublishedOrganizationProjection, TransactionFeeSettings } from "@choir/contracts";
import { PublicGraphicImage } from "../PublicGraphicImage";
import { mediaUrl } from "../publicMedia";
import { getEventVenueDetails } from "../venueDetails";
import { TicketBundlePurchaseForm } from "./forms/TicketBundlePurchaseForm";
import { TicketPurchaseForm } from "./forms/TicketPurchaseForm";
import { TicketGift } from "./receipt/TicketGift";
import { TicketReceipt } from "./receipt/TicketReceipt";
import { money, publicDate, publicTime } from "./shared";
import { TicketLookupSection } from "./TicketLookupPanel";

function TicketOrderPage({ projection }: { projection: PublishedOrganizationProjection }) {
  const search = new URLSearchParams(window.location.search);
  const fragment = new URLSearchParams(window.location.hash.slice(1));
  if (fragment.has("gift") || fragment.has("claim"))
    return (
      <TicketGift
        projection={projection}
        verify={fragment.has("claim")}
        token={fragment.get("claim") ?? fragment.get("gift") ?? ""}
      />
    );
  return <TicketReceipt projection={projection} token={search.get("token") ?? ""} />;
}

function scheduledSales(projection: PublishedOrganizationProjection, nowMs: number) {
  const { performances, timezone } = projection.payload;
  const openings = new Map(
    performances.map((event) => [
      event.id,
      event.ticketSalesOpenAt ? Date.parse(event.ticketSalesOpenAt) : 0,
    ]),
  );
  return (ids: readonly string[], closesAt: string, title?: string) => {
    const opens = Math.max(...ids.map((id) => openings.get(id) ?? 0));
    if (opens <= nowMs) return null;
    if (opens >= Date.parse(closesAt)) return <p>Sales are unavailable.</p>;
    const formatted = new Intl.DateTimeFormat(undefined, {
      timeZone: timezone,
      month: "long",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    }).format(opens);
    const notice = (
      <p role="status">
        Sales open <time dateTime={new Date(opens).toISOString()}>{formatted}</time>.
      </p>
    );
    return title ? (
      <section className="public-section">
        <h1>{title}</h1>
        {notice}
      </section>
    ) : (
      notice
    );
  };
}

function ticketPathId(pathname: string, pattern: RegExp) {
  return pattern.exec(pathname)?.[1];
}

export function TicketsContent({
  recovery,
  feeSettings,
  pathname,
  projection,
  nowMs,
}: {
  readonly recovery?: CheckoutRecoveryChoices | undefined;
  readonly feeSettings: TransactionFeeSettings;
  readonly pathname: string;
  readonly projection: PublishedOrganizationProjection;
  readonly nowMs: number;
}) {
  if (pathname === "/tickets/order/success") return <TicketOrderPage projection={projection} />;
  const scheduled = scheduledSales(projection, nowMs);
  const bundleId = ticketPathId(pathname, /^\/tickets\/bundles\/([a-z0-9-]+)$/i);
  if (bundleId) {
    const bundle = projection.payload.ticketBundles.find(
      (candidate) => candidate.id === bundleId || candidate.ticketSlug === bundleId,
    );
    return bundle && new Date(bundle.saleEndAt).getTime() > nowMs ? (
      (scheduled(bundle.eventIds, bundle.saleEndAt, bundle.title) ?? (
        <TicketBundlePurchaseForm
          recovery={recovery}
          bundle={bundle}
          feeSettings={feeSettings}
          projection={projection}
        />
      ))
    ) : (
      <p className="notice notice--error">This ticket bundle is no longer available.</p>
    );
  }
  const eventId = ticketPathId(pathname, /^\/tickets\/([a-z0-9-]+)$/i);
  if (eventId) {
    const event = projection.payload.performances.find(
      (candidate) => candidate.id === eventId || candidate.ticketSlug === eventId,
    );
    return event?.isTicketingEnabled && new Date(event.startsAt).getTime() > nowMs ? (
      (scheduled([event.id], event.startsAt, event.title) ?? (
        <TicketPurchaseForm
          recovery={recovery}
          event={event}
          feeSettings={feeSettings}
          nowMs={nowMs}
          projection={projection}
        />
      ))
    ) : (
      <p className="notice notice--error">Ticket sales are closed for this performance.</p>
    );
  }
  if (!["/tickets", "/tickets/"].includes(pathname)) {
    return <p className="notice notice--error">This ticket page is not available.</p>;
  }
  const events = projection.payload.performances
    .filter((event) => event.isTicketingEnabled && new Date(event.startsAt).getTime() > nowMs)
    .sort((a, b) => {
      const diff = new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime();
      return diff !== 0 ? diff : a.title.localeCompare(b.title);
    });
  const bundles = projection.payload.ticketBundles
    .filter((bundle) => new Date(bundle.saleEndAt).getTime() > nowMs)
    .sort((a, b) => {
      const diff = new Date(a.saleEndAt).getTime() - new Date(b.saleEndAt).getTime();
      return diff !== 0 ? diff : a.title.localeCompare(b.title);
    });
  return (
    <section className="public-section public-section--tickets">
      <h1>{publicPageHeading(projection.payload.settings, "tickets", "Tickets")}</h1>
      <TicketLookupSection />
      {events.length === 0 && bundles.length === 0 ? (
        <p>No tickets are currently available.</p>
      ) : (
        <div className="public-performance-grid">
          {bundles.map((bundle) => (
            <article
              className="public-performance-card public-performance-card--ticket"
              key={bundle.id}
            >
              {bundle.graphicFileId ? (
                <PublicGraphicImage
                  alt={bundle.title}
                  src={mediaUrl(projection, bundle.graphicFileId)}
                  wrapperClassName="public-performance-card__artwork"
                />
              ) : null}
              <div className="public-performance-card__body">
                <div className="public-performance-card__content min-w-0">
                  <p>Multi-performance pass</p>
                  <h2>{bundle.title}</h2>
                </div>
                <div className="public-performance-card__purchase mt-auto pt-lg">
                  <p>{money(bundle.priceCents)} per pass</p>
                  {scheduled(bundle.eventIds, bundle.saleEndAt) ?? (
                    <a
                      className="button button--primary ticket-card__link"
                      href={ticketSalesPath(bundle, "bundle")}
                    >
                      Buy pass
                    </a>
                  )}
                </div>
              </div>
            </article>
          ))}
          {events.map((event) => {
            const venueDetails = getEventVenueDetails(event);
            const priceCents = ticketUnitPriceCents({
              advancePriceCents: event.advancePriceCents,
              dayOfPriceCents: event.dayOfPriceCents,
              now: new Date(nowMs),
              startsAt: event.startsAt,
              timezone: projection.payload.timezone,
            });
            return (
              <article
                className="public-performance-card public-performance-card--ticket"
                key={event.id}
              >
                {event.graphicFileId ? (
                  <PublicGraphicImage
                    alt={event.title}
                    src={mediaUrl(projection, event.graphicFileId)}
                    wrapperClassName="public-performance-card__artwork"
                  />
                ) : null}
                <div className="public-performance-card__body">
                  <div className="public-performance-card__content min-w-0">
                    <p>{publicDate(event.startsAt, projection.payload.timezone)}</p>
                    <h2>{event.title}</h2>
                    {event.doorsOpenTime ? (
                      <p>Doors open at {publicTime(event.doorsOpenTime)}.</p>
                    ) : null}
                    {venueDetails.displayName || venueDetails.venueAddress ? (
                      <div className="public-performance-venue">
                        {venueDetails.displayName ? (
                          <p className="public-performance-location">{venueDetails.displayName}</p>
                        ) : null}
                        {venueDetails.venueAddress ? (
                          <p className="public-performance-address">{venueDetails.venueAddress}</p>
                        ) : null}
                        {venueDetails.googleMapsUrl ? (
                          <p>
                            <a
                              className="public-performance-map-link"
                              href={venueDetails.googleMapsUrl}
                              rel="noopener noreferrer"
                              target="_blank"
                            >
                              View on Google Maps
                            </a>
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                  <div className="public-performance-card__purchase mt-auto pt-lg">
                    <p>From {money(priceCents)}</p>
                    {scheduled([event.id], event.startsAt) ?? (
                      <a
                        className="button button--primary ticket-card__link"
                        href={ticketSalesPath(event)}
                      >
                        Buy tickets
                      </a>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
