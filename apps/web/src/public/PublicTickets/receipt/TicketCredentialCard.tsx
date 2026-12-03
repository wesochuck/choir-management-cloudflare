import type { PublicTicketReceipt, TicketConfirmationSettings } from "@choir/contracts";
import { useState } from "react";
import { QRCodeImage } from "../../../shared/QRCodeImage";
import { getEventVenueDetails } from "../../venueDetails";
import {
  DEFAULT_TICKET_CONFIRMATION_SETTINGS,
  formatTicketDisplayNumber,
  isTicketEventPast,
  publicDate,
  publicDateWithWeekday,
  publicTime,
  publicTimeFromIso,
} from "../shared";
import { TicketWalletButton } from "./TicketWalletButton";

const INLINE_PRINT_WORD_PATTERN = /\b(print)\b/i;

function triggerTicketPrint(): void {
  window.print();
}

function InstructionsTextWithPrintAction({
  onPrint = triggerTicketPrint,
  text,
}: {
  readonly onPrint?: (() => void) | undefined;
  readonly text: string;
}) {
  const match = INLINE_PRINT_WORD_PATTERN.exec(text);
  if (!match) {
    return <>{text}</>;
  }
  const before = text.slice(0, match.index);
  const matchedWord = match[0];
  const after = text.slice(match.index + matchedWord.length);
  return (
    <>
      {before}
      <button className="admission-ticket__inline-print-link" onClick={onPrint} type="button">
        {matchedWord}
      </button>
      {after}
    </>
  );
}

export function PrinterIcon() {
  return (
    <svg
      aria-hidden="true"
      className="ticket-print-button__icon"
      fill="none"
      focusable="false"
      height="18"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      viewBox="0 0 24 24"
      width="18"
    >
      <path d="M6 9V2h12v7" />
      <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
      <path d="M6 14h12v8H6z" />
    </svg>
  );
}

export function TicketTimesBox({
  doorsOpenFormatted,
  startTimeFormatted,
}: {
  readonly doorsOpenFormatted: string | null;
  readonly startTimeFormatted: string;
}) {
  return (
    <div
      className={
        doorsOpenFormatted
          ? "admission-ticket__times"
          : "admission-ticket__times admission-ticket__times--single"
      }
    >
      {doorsOpenFormatted ? (
        <div className="admission-ticket__time-block">
          <span className="admission-ticket__time-label">Doors open</span>
          <span className="admission-ticket__time-value">{doorsOpenFormatted}</span>
        </div>
      ) : null}
      <div className="admission-ticket__time-block">
        <span className="admission-ticket__time-label">Concert starts</span>
        <span className="admission-ticket__time-value">{startTimeFormatted}</span>
      </div>
    </div>
  );
}

export function TicketVenueRow({
  venue,
}: {
  readonly venue: ReturnType<typeof getEventVenueDetails>;
}) {
  return (
    <div className="admission-ticket__venue">
      <span aria-hidden="true" className="admission-ticket__venue-dot">
        ●
      </span>
      <div className="admission-ticket__venue-text">
        {venue.displayName ? (
          <strong className="admission-ticket__venue-name">{venue.displayName}</strong>
        ) : null}
        {venue.venueAddress ? (
          <span className="admission-ticket__venue-address">{venue.venueAddress}</span>
        ) : null}
        {venue.googleMapsUrl ? (
          <p className="admission-ticket__map-paragraph no-print">
            <a
              className="admission-ticket__map-link"
              href={venue.googleMapsUrl}
              rel="noreferrer"
              target="_blank"
            >
              View on Google Maps
            </a>
          </p>
        ) : null}
      </div>
    </div>
  );
}

export interface SingleTicketCredentialData {
  readonly buyerName: string;
  readonly doorsOpenTime: string;
  readonly eventStartsAt: string;
  readonly eventTitle: string;
  readonly id?: string | undefined;
  readonly location: string;
  readonly quantity: number;
  readonly scanToken: string | null;
  readonly status: PublicTicketReceipt["status"];
  readonly timezone: string;
  readonly venueAddress: string;
  readonly venueName: string;
}

function TicketAttribution({
  buyerName,
  gift,
}: {
  readonly buyerName: string;
  readonly gift?:
    | {
        readonly recipientName?: string | undefined;
        readonly sender: string;
      }
    | undefined;
}) {
  if (!gift) {
    return (
      <p className="admission-ticket__purchaser">
        Purchased by <strong>{buyerName}</strong>
      </p>
    );
  }
  const recipientName = gift.recipientName?.trim() ?? "";
  return (
    <p className="admission-ticket__purchaser">
      {recipientName ? (
        <>
          For <strong>{recipientName}</strong> · Gift from {gift.sender}
        </>
      ) : (
        <>
          Gift from <strong>{gift.sender}</strong>
        </>
      )}
    </p>
  );
}

export function SingleTicketCredentialCard({
  doorsOpenTime,
  gift,
  purchase,
  settings,
}: {
  readonly doorsOpenTime?: string | null | undefined;
  readonly gift?:
    | {
        readonly recipientName?: string | undefined;
        readonly sender: string;
      }
    | undefined;
  readonly purchase: SingleTicketCredentialData;
  readonly settings: TicketConfirmationSettings;
}) {
  const [qrFailedToken, setQrFailedToken] = useState<string | null>(null);
  const scanToken = purchase.status === "paid" ? purchase.scanToken : null;
  const qrFailedForCurrentToken = scanToken !== null && qrFailedToken === scanToken;
  const venue = getEventVenueDetails({
    location: purchase.location,
    venueAddress: purchase.venueAddress,
    venueName: purchase.venueName,
  });

  const rawDoorsOpen =
    doorsOpenTime && doorsOpenTime.trim().length > 0 ? doorsOpenTime : purchase.doorsOpenTime;
  const doorsOpenFormatted = rawDoorsOpen ? publicTime(rawDoorsOpen) : null;
  const startTimeFormatted = publicTimeFromIso(purchase.eventStartsAt, purchase.timezone);

  const venueInstructions =
    settings.admissionInstructions &&
    settings.admissionInstructions !== DEFAULT_TICKET_CONFIRMATION_SETTINGS.admissionInstructions
      ? settings.admissionInstructions
      : "Show this ticket to staff. They can check the event, name and ticket number. Bring photo ID for Will Call.";

  return (
    <article
      aria-label={gift ? "Gift ticket admission credential" : "Ticket admission credential"}
      className="admission-ticket panel ticket-credential-card"
    >
      <div className="admission-ticket__header">
        <div className="admission-ticket__badge-row">
          <h3
            aria-label={gift ? "Your gift ticket" : "Your ticket"}
            className="admission-ticket__type"
          >
            {gift ? "Gift admission ticket" : "Admission ticket"}
          </h3>
          <span className="admission-ticket__badge">Admits {purchase.quantity}</span>
        </div>
        <h2 className="admission-ticket__event-title">{purchase.eventTitle}</h2>
        <p className="admission-ticket__date">
          {publicDateWithWeekday(purchase.eventStartsAt, purchase.timezone)}
        </p>
      </div>

      <TicketTimesBox
        doorsOpenFormatted={doorsOpenFormatted}
        startTimeFormatted={startTimeFormatted}
      />

      <TicketVenueRow venue={venue} />

      <hr className="admission-ticket__divider" />

      <div className="admission-ticket__id-row">
        <div className="admission-ticket__id-block">
          {purchase.id ? (
            <>
              <span className="admission-ticket__label">Ticket number</span>
              <span className="admission-ticket__id-value">
                {formatTicketDisplayNumber(purchase.id)}
              </span>
            </>
          ) : null}
          <TicketAttribution buyerName={purchase.buyerName} gift={gift} />
        </div>
        <div className="admission-ticket__total-block">
          <span className="admission-ticket__label">Total admission</span>
          <span className="admission-ticket__total-value">{purchase.quantity}</span>
          <span className="admission-ticket__total-unit">
            {purchase.quantity === 1 ? "guest" : "guests"}
          </span>
        </div>
      </div>

      <hr className="admission-ticket__divider admission-ticket__divider--dotted" />

      <div className="admission-ticket__entry-row">
        {scanToken ? (
          <div className="admission-ticket__qr-box">
            <QRCodeImage
              alt={`Admission QR code for ${purchase.eventTitle}`}
              className="admission-ticket__qr-image"
              errorCorrectionLevel="H"
              fallbackMessage="The QR code could not be displayed. Use the ticket link or show this page to event staff."
              margin={2}
              onError={() => {
                setQrFailedToken(scanToken);
              }}
              payload={scanToken}
              width={130}
            />
          </div>
        ) : null}
        <div className="admission-ticket__instructions-block">
          <h3 className="admission-ticket__instructions-heading">At the venue</h3>
          <p className="admission-ticket__instructions-text">
            <InstructionsTextWithPrintAction text={venueInstructions} />
          </p>
        </div>
      </div>

      <div className="admission-ticket__print-footer">
        <p>Present this ticket at admission.</p>
      </div>

      {qrFailedForCurrentToken ? (
        <details className="ticket-credential-card__fallback-disclosure">
          <summary>Manual credential</summary>
          <code className="ticket-credential">{purchase.scanToken}</code>
        </details>
      ) : null}
    </article>
  );
}

interface BundlePassEvent {
  readonly event: PublicTicketReceipt["includedEvents"][number];
  readonly venue: ReturnType<typeof getEventVenueDetails>;
}

interface BundlePassVenueSummary {
  readonly displayName: string | null;
  readonly address: string | null;
  readonly commonMapUrl: string | null;
  readonly eventMapUrl: string | null;
  readonly commonMapLabel: string;
}

function sharedVenueValue(values: readonly string[]): string | null {
  const first = values[0];
  return first && values.every((value) => value === first) ? first : null;
}

function getBundlePassEvents(purchase: PublicTicketReceipt): readonly BundlePassEvent[] {
  return [...purchase.includedEvents]
    .sort((a, b) => {
      const diff = new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime();
      return diff !== 0 ? diff : a.title.localeCompare(b.title);
    })
    .map((event) => ({
      event,
      venue: getEventVenueDetails({
        location: event.location,
        venueAddress: event.venueAddress,
        venueName: event.venueName,
      }),
    }));
}

function getBundlePassVenueSummary(events: readonly BundlePassEvent[]): BundlePassVenueSummary {
  const displayName = sharedVenueValue(events.map(({ venue }) => venue.displayName));
  const address = sharedVenueValue(events.map(({ venue }) => venue.venueAddress));
  const eventMapUrl = sharedVenueValue(events.map(({ venue }) => venue.googleMapsUrl ?? ""));
  const addressMapUrl = address
    ? getEventVenueDetails({ venueAddress: address }).googleMapsUrl
    : null;
  const commonMapUrl = eventMapUrl ?? (displayName === null ? addressMapUrl : null);

  return {
    address,
    commonMapLabel:
      eventMapUrl !== null ? "View on Google Maps" : "View shared address on Google Maps",
    commonMapUrl,
    displayName,
    eventMapUrl,
  };
}

function BundlePassEventVenue({
  venue,
  sharedVenue,
}: {
  readonly venue: ReturnType<typeof getEventVenueDetails>;
  readonly sharedVenue: BundlePassVenueSummary;
}) {
  const shouldShowName = sharedVenue.displayName === null && venue.displayName !== "";
  const shouldShowAddress = sharedVenue.address === null && venue.venueAddress !== "";
  return (
    <>
      {shouldShowName ? (
        <p>
          <strong>{venue.displayName}</strong>
        </p>
      ) : null}
      {shouldShowAddress ? <p>{venue.venueAddress}</p> : null}
      {venue.googleMapsUrl && venue.googleMapsUrl !== sharedVenue.eventMapUrl ? (
        <p>
          <a href={venue.googleMapsUrl} rel="noreferrer" target="_blank">
            View on Google Maps
          </a>
        </p>
      ) : null}
    </>
  );
}

function BundlePassSharedVenue({ venue }: { readonly venue: BundlePassVenueSummary }) {
  const hasSharedDetails = [venue.displayName, venue.address, venue.commonMapUrl].some(Boolean);
  if (!hasSharedDetails) {
    return null;
  }

  return (
    <section
      aria-label="Venue details shared by all included concerts"
      className="ticket-pass-card__shared-venue"
    >
      <h4>Shared venue</h4>
      {venue.displayName ? (
        <p>
          <strong>{venue.displayName}</strong>
        </p>
      ) : null}
      {venue.address ? <p>{venue.address}</p> : null}
      {venue.commonMapUrl ? (
        <p>
          <a href={venue.commonMapUrl} rel="noreferrer" target="_blank">
            {venue.commonMapLabel}
          </a>
        </p>
      ) : null}
    </section>
  );
}

function BundlePassEventItem({
  event,
  isPast,
  sharedVenue,
  timezone,
  venue,
  walletToken,
}: {
  readonly event: PublicTicketReceipt["includedEvents"][number];
  readonly isPast: boolean;
  readonly sharedVenue: BundlePassVenueSummary;
  readonly timezone: string;
  readonly venue: ReturnType<typeof getEventVenueDetails>;
  readonly walletToken?: string | null | undefined;
}) {
  const HeadingTag = isPast ? "h5" : "h4";
  return (
    <li className={isPast ? "ticket-pass-event ticket-pass-event--past" : "ticket-pass-event"}>
      <div className="ticket-pass-event__header">
        <HeadingTag>{event.title}</HeadingTag>
        {isPast ? <span className="ticket-pass-event__status">Past</span> : null}
      </div>
      <p>{publicDate(event.startsAt, timezone)}</p>
      <BundlePassEventVenue sharedVenue={sharedVenue} venue={venue} />
      {!isPast && walletToken ? (
        <TicketWalletButton
          className="ticket-pass-event__wallet"
          compact
          eventId={event.id}
          eventTitle={event.title}
          token={walletToken}
        />
      ) : null}
    </li>
  );
}

function BundlePassIncludedEvents({
  events,
  nowMs,
  sharedVenue,
  timezone,
  walletToken,
}: {
  readonly events: readonly BundlePassEvent[];
  readonly nowMs: number;
  readonly sharedVenue: BundlePassVenueSummary;
  readonly timezone: string;
  readonly walletToken?: string | null | undefined;
}) {
  const upcomingEvents: BundlePassEvent[] = [];
  const pastEvents: BundlePassEvent[] = [];
  for (const entry of events) {
    if (isTicketEventPast(entry.event.startsAt, nowMs)) {
      pastEvents.push(entry);
    } else {
      upcomingEvents.push(entry);
    }
  }

  return (
    <section aria-label="Included concerts" className="ticket-pass-card__events">
      <h3>Included concerts</h3>
      {events.length > 0 ? (
        <>
          {upcomingEvents.length > 0 ? (
            <>
              <ul className="ticket-pass-event-list">
                {upcomingEvents.map(({ event, venue }) => (
                  <BundlePassEventItem
                    event={event}
                    isPast={false}
                    key={event.id}
                    sharedVenue={sharedVenue}
                    timezone={timezone}
                    venue={venue}
                    walletToken={walletToken}
                  />
                ))}
              </ul>
              {walletToken ? (
                <p className="field-help no-print ticket-pass-card__wallet-help">
                  Save each concert to Apple Wallet or Google Wallet as its own pass. Each pass
                  expires after its concert.
                </p>
              ) : null}
            </>
          ) : null}
          {pastEvents.length > 0 ? (
            <div className="ticket-pass-card__past-events">
              <h4 className="ticket-pass-card__past-heading">Past concerts</h4>
              <ul className="ticket-pass-event-list ticket-pass-event-list--past">
                {pastEvents.map(({ event, venue }) => (
                  <BundlePassEventItem
                    event={event}
                    isPast
                    key={event.id}
                    sharedVenue={sharedVenue}
                    timezone={timezone}
                    venue={venue}
                  />
                ))}
              </ul>
            </div>
          ) : null}
        </>
      ) : (
        <p>Concert details are not available yet.</p>
      )}
      <BundlePassSharedVenue venue={sharedVenue} />
    </section>
  );
}

export function BundlePassCredentialCard({
  nowMs: providedNowMs,
  purchase,
  settings,
  walletToken,
}: {
  readonly nowMs?: number | undefined;
  readonly purchase: PublicTicketReceipt;
  readonly settings: TicketConfirmationSettings;
  readonly walletToken?: string | null | undefined;
}) {
  const [defaultNowMs] = useState(() => Date.now());
  const nowMs = providedNowMs ?? defaultNowMs;
  const [qrFailedToken, setQrFailedToken] = useState<string | null>(null);
  const events = getBundlePassEvents(purchase);
  const sharedVenue = getBundlePassVenueSummary(events);
  const hasScanCredential = purchase.status === "paid" && purchase.scanToken !== null;
  const qrFailedForCurrentToken = hasScanCredential && qrFailedToken === purchase.scanToken;
  const qrInstructions = settings.qrCodeInstructions.trim()
    ? settings.qrCodeInstructions
    : "Present this pass QR code at the door for admission.";

  return (
    <article
      aria-label="Bundle pass admission credential"
      className="admission-ticket panel ticket-credential-card ticket-pass-card"
    >
      <header className="ticket-pass-card__header admission-ticket__header">
        <div className="admission-ticket__badge-row">
          <h2 aria-label="Your bundle pass" className="admission-ticket__type">
            Your bundle pass
          </h2>
          <span className="admission-ticket__badge">Admits {purchase.quantity}</span>
        </div>
        <h3 className="admission-ticket__event-title">{purchase.bundleTitle}</h3>
        <p className="admission-ticket__date">
          Includes <strong>{events.length}</strong> {events.length === 1 ? "concert" : "concerts"}
        </p>
      </header>

      <div className="admission-ticket__id-row">
        <div className="admission-ticket__id-block">
          <span className="admission-ticket__label">Pass number</span>
          <span className="admission-ticket__id-value">
            {formatTicketDisplayNumber(purchase.id)}
          </span>
          <p className="admission-ticket__purchaser">
            Purchased by <strong>{purchase.buyerName}</strong>
          </p>
        </div>
        <div className="admission-ticket__total-block">
          <span className="admission-ticket__label">Total admission</span>
          <span className="admission-ticket__total-value">{purchase.quantity}</span>
          <span className="admission-ticket__total-unit">
            {purchase.quantity === 1 ? "guest" : "guests"}
          </span>
        </div>
      </div>

      <BundlePassIncludedEvents
        events={events}
        nowMs={nowMs}
        sharedVenue={sharedVenue}
        timezone={purchase.timezone}
        walletToken={walletToken}
      />

      <hr className="admission-ticket__divider admission-ticket__divider--dotted" />

      {hasScanCredential ? (
        <div className="admission-ticket__entry-row">
          <div className="admission-ticket__qr-box">
            <QRCodeImage
              alt={`Bundle pass QR code for ${purchase.bundleTitle}; valid for all ${String(events.length)} included concerts`}
              className="ticket-credential-card__qr-image admission-ticket__qr-image"
              errorCorrectionLevel="H"
              fallbackMessage="The QR code could not be displayed. Use the ticket link or show this page to event staff."
              margin={2}
              onError={() => {
                setQrFailedToken(purchase.scanToken);
              }}
              payload={purchase.scanToken ?? ""}
              width={130}
            />
          </div>
          <div className="admission-ticket__instructions-block">
            <h3 className="admission-ticket__instructions-heading">At the venue</h3>
            <p className="admission-ticket__instructions-text">
              <InstructionsTextWithPrintAction
                text={`${qrInstructions} This same pass QR code is valid for every included concert.`}
              />
            </p>
          </div>
        </div>
      ) : null}

      <div className="admission-ticket__print-footer">
        <p>Present this ticket at admission.</p>
      </div>

      {qrFailedForCurrentToken ? (
        <details className="ticket-credential-card__fallback-disclosure">
          <summary>Manual credential</summary>
          <code className="ticket-credential">{purchase.scanToken}</code>
        </details>
      ) : null}
    </article>
  );
}
