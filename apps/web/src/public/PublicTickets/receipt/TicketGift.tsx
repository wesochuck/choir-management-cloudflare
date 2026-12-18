import { useEffect, useState } from "react";
import {
  recipientTicketSchema,
  type PublicTicketReceipt,
  type PublishedOrganizationProjection,
} from "@choir/contracts";
import type { z } from "zod";
import { getPublishedOrganizationProjection } from "../../../api/public";
import { getPublicTicketConfirmationSettings } from "../../../api/ticketing";
import { PublicGraphicImage } from "../../PublicGraphicImage";
import { mediaUrl } from "../../publicMedia";
import { getEventVenueDetails } from "../../venueDetails";
import {
  DEFAULT_TICKET_CONFIRMATION_SETTINGS,
  formatTicketDisplayNumber,
  isTicketEventPast,
  publicDateWithWeekday,
  publicTime,
  publicTimeFromIso,
} from "../shared";
import {
  PrinterIcon,
  SingleTicketCredentialCard,
  type SingleTicketCredentialData,
} from "./TicketCredentialCard";
import { TicketWalletButton } from "./TicketWalletButton";

type RecipientTicket = z.infer<typeof recipientTicketSchema>;

function trimmedOrFallback(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim() ?? "";
  return trimmed.length > 0 ? trimmed : fallback;
}

async function giftRequest(action: string, token: string, email?: string): Promise<unknown> {
  const response = await fetch("/api/public/tickets/gift", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, token, email }),
  });
  if (!response.ok)
    throw new Error(
      response.status === 409
        ? "A verification was recently requested or this gift is already claimed."
        : "This gift link is unavailable.",
    );
  return response.json();
}

function resolveGiftGraphicUrl(
  projection: PublishedOrganizationProjection | null | undefined,
  eventId: string | undefined,
): string | null {
  if (!projection || !eventId) return null;
  const matchingPerformance = projection.payload.performances.find(
    (candidate) => candidate.id === eventId,
  );
  const graphicFileId = matchingPerformance?.graphicFileId ?? null;
  return graphicFileId ? mediaUrl(projection, graphicFileId) : null;
}

function SuccessCheckIcon() {
  return (
    <svg
      aria-hidden="true"
      className="ticket-confirmation-badge__icon"
      fill="none"
      focusable="false"
      height="16"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2.5"
      viewBox="0 0 24 24"
      width="16"
    >
      <circle cx="12" cy="12" r="10" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

function GiftPrintActions({ variant }: { readonly variant: "desktop" | "mobile" }) {
  return (
    <div className={`ticket-confirmation-actions ticket-confirmation-actions--${variant} no-print`}>
      <button
        className="button button--primary ticket-print-button"
        onClick={() => {
          window.print();
        }}
        type="button"
      >
        <PrinterIcon />
        Print / Save as PDF
      </button>
      <p className="ticket-print-helper">
        Prints a one-page admission ticket, not the whole webpage.
      </p>
    </div>
  );
}

export function GiftShareLink({
  recipientName,
  url,
}: {
  readonly recipientName?: string | undefined;
  readonly url: string;
}) {
  const [copied, setCopied] = useState(false);
  const recipientLabel = trimmedOrFallback(recipientName, "your recipient");
  return (
    <div className="ticket-gift-share form-stack">
      <div className="ticket-gift-share__field">
        <label className="field" htmlFor="ticket-gift-share-url">
          Private gift link
          <div className="ticket-gift-share__row">
            <input
              id="ticket-gift-share-url"
              readOnly
              value={url}
              onFocus={(e) => {
                e.target.select();
              }}
            />
            <button
              className="button button--primary button--control-height"
              onClick={() =>
                void navigator.clipboard
                  .writeText(url)
                  .then(() => {
                    setCopied(true);
                  })
                  .catch(() => {
                    setCopied(false);
                  })
              }
              type="button"
            >
              {copied ? "Copied" : "Copy gift link"}
            </button>
          </div>
        </label>
        <p className="field-help">
          Send this private link to {recipientLabel} by text, email, or card. Price is hidden.
        </p>
      </div>
      <div className="ticket-gift-share__secondary">
        <a
          className="button button--secondary"
          href={url}
          rel="noopener noreferrer"
          target="_blank"
        >
          Open gift ticket
        </a>
        <p className="field-help">
          Preview or print a one-page admission ticket to hand over in person.
        </p>
      </div>
    </div>
  );
}

function GiftDeliveryDetails({
  purchase,
  recipientEmail,
}: {
  readonly purchase: PublicTicketReceipt;
  readonly recipientEmail: string;
}) {
  if (purchase.giftMode === "email") {
    return (
      <div className="ticket-gift-card__status-box">
        <span className="ticket-gift-card__label">Delivery</span>
        {purchase.status === "paid" ? (
          <>
            <p className="ticket-gift-card__status-title">
              {recipientEmail ? `Emailed to ${recipientEmail}` : "Emailed to recipient"}
            </p>
            <p className="ticket-gift-card__status-help">
              Your recipient receives their own gift ticket link and admission QR code with no price
              shown.
            </p>
          </>
        ) : purchase.status === "pending" ? (
          <p className="ticket-gift-card__status-help">
            {recipientEmail
              ? `Will be emailed to ${recipientEmail} as soon as payment clears.`
              : "Will be emailed as soon as payment clears."}
          </p>
        ) : (
          <p className="ticket-gift-card__status-help">This gift order expired before delivery.</p>
        )}
      </div>
    );
  }
  if (purchase.status === "paid" && purchase.giftUrl) {
    return <GiftShareLink recipientName={purchase.recipientName} url={purchase.giftUrl} />;
  }
  return (
    <div className="ticket-gift-card__status-box">
      <span className="ticket-gift-card__label">Delivery</span>
      <p className="ticket-gift-card__status-help">
        {purchase.status === "pending"
          ? "Your private share link will appear here once payment clears."
          : "This gift order expired before a share link could be created."}
      </p>
    </div>
  );
}

export function GiftOrderSummaryCard({
  doorsOpenTime,
  purchase,
}: {
  readonly doorsOpenTime?: string | null | undefined;
  readonly purchase: PublicTicketReceipt;
}) {
  const venue = getEventVenueDetails({
    location: purchase.location,
    venueAddress: purchase.venueAddress,
    venueName: purchase.venueName,
  });
  const rawDoorsOpen = trimmedOrFallback(doorsOpenTime ?? undefined, purchase.doorsOpenTime);
  const doorsOpenFormatted = rawDoorsOpen ? publicTime(rawDoorsOpen) : null;
  const startTimeFormatted = publicTimeFromIso(purchase.eventStartsAt, purchase.timezone);
  const recipientName = trimmedOrFallback(purchase.recipientName, "Your recipient");
  const recipientEmail = purchase.recipientEmail?.trim() ?? "";
  const giftMessage = purchase.giftMessage?.trim() ?? "";

  return (
    <article aria-label="Gift order details" className="panel ticket-gift-card">
      <div className="ticket-gift-card__header">
        <div className="ticket-gift-card__badge-row">
          <span className="ticket-gift-card__type">Gift details</span>
          <span className="ticket-gift-card__pill">Admits {purchase.quantity}</span>
        </div>
        <h2 className="ticket-gift-card__event-title">{purchase.eventTitle}</h2>
        <p className="ticket-gift-card__date">
          {publicDateWithWeekday(purchase.eventStartsAt, purchase.timezone)}
        </p>
      </div>

      <div className="ticket-gift-card__meta">
        <div className="ticket-gift-card__times">
          {doorsOpenFormatted ? (
            <div>
              <span className="ticket-gift-card__label">Doors open</span>
              <strong>{doorsOpenFormatted}</strong>
            </div>
          ) : null}
          <div>
            <span className="ticket-gift-card__label">Concert starts</span>
            <strong>{startTimeFormatted}</strong>
          </div>
        </div>
        {venue.displayName || venue.venueAddress ? (
          <div className="ticket-gift-card__venue">
            {venue.displayName ? <strong>{venue.displayName}</strong> : null}
            {venue.venueAddress ? <span>{venue.venueAddress}</span> : null}
            {venue.googleMapsUrl ? (
              <a href={venue.googleMapsUrl} rel="noreferrer" target="_blank">
                View on Google Maps
              </a>
            ) : null}
          </div>
        ) : null}
      </div>

      <hr className="ticket-gift-card__divider" />

      <div className="ticket-gift-card__delivery">
        <div className="ticket-gift-card__recipient-row">
          <span className="ticket-gift-card__label">Recipient</span>
          <strong className="ticket-gift-card__recipient-name">{recipientName}</strong>
        </div>
        <GiftDeliveryDetails purchase={purchase} recipientEmail={recipientEmail} />
      </div>

      {giftMessage ? (
        <>
          <hr className="ticket-gift-card__divider" />
          <div className="ticket-gift-card__message">
            <span className="ticket-gift-card__label">Your gift message</span>
            <blockquote className="ticket-gift-note">{giftMessage}</blockquote>
          </div>
        </>
      ) : null}

      <hr className="ticket-gift-card__divider" />

      <div className="ticket-gift-card__footer">
        <div>
          <span className="ticket-gift-card__label">Order number</span>
          <span className="ticket-gift-card__order-id">
            {formatTicketDisplayNumber(purchase.id)}
          </span>
        </div>
        <p className="ticket-gift-card__footer-note">
          This page is your purchase confirmation. Admission requires the recipient&apos;s gift
          ticket.
        </p>
      </div>
    </article>
  );
}

function GiftVerifySection({
  busy,
  done,
  onSubmit,
  status,
}: {
  readonly busy: boolean;
  readonly done: boolean;
  readonly onSubmit: () => void;
  readonly status: string;
}) {
  return (
    <section className="public-section public-section--narrow form-stack">
      <h1>Verify your gift ticket email</h1>
      {!done ? (
        <form
          className="form-stack"
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
        >
          <p>Confirm this email address so you can recover your gift tickets anytime.</p>
          <button className="button button--primary" disabled={busy} type="submit">
            Confirm email
          </button>
        </form>
      ) : null}
      {status ? <p role="status">{status}</p> : null}
    </section>
  );
}

function GiftRecoveryCard({
  busy,
  canClaim,
  done,
  email,
  onEmailChange,
  onSubmit,
  status,
}: {
  readonly busy: boolean;
  readonly canClaim: boolean;
  readonly done: boolean;
  readonly email: string;
  readonly onEmailChange: (nextEmail: string) => void;
  readonly onSubmit: () => void;
  readonly status: string;
}) {
  return (
    <aside
      aria-label="Ticket recovery"
      className="ticket-order-summary ticket-gift-recovery no-print"
    >
      {canClaim && !done ? (
        <form
          className="form-stack"
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
        >
          <h2 className="ticket-order-summary__heading">Save your email for recovery</h2>
          <label className="field">
            Email for ticket recovery
            <input
              type="email"
              required
              maxLength={320}
              value={email}
              onChange={(e) => {
                onEmailChange(e.target.value);
              }}
            />
          </label>
          <button className="button button--secondary" disabled={busy} type="submit">
            Send verification email
          </button>
        </form>
      ) : null}
      {status ? <p role="status">{status}</p> : null}
      <div className="ticket-gift-recovery__lookup">
        <strong>Need your tickets again?</strong>
        <p>
          Use <a href="/tickets#find-tickets">Find my tickets</a> to receive a private link by
          email.
        </p>
      </div>
    </aside>
  );
}

function GiftRecipientDetailsCard({
  gift,
  graphicUrl,
}: {
  readonly gift: RecipientTicket;
  readonly graphicUrl: string | null;
}) {
  const recipientName = gift.recipientName?.trim() ?? "";
  const giftMessage = gift.message.trim();
  return (
    <section
      aria-label="Gift details"
      className="ticket-order-summary ticket-gift-summary no-print"
    >
      {graphicUrl ? (
        <div className="ticket-order-summary__artwork no-print">
          <PublicGraphicImage
            alt={gift.title}
            className="ticket-receipt-graphic__image"
            src={graphicUrl}
            wrapperClassName="ticket-receipt-graphic"
          />
        </div>
      ) : null}
      <h2 className="ticket-order-summary__heading">Gift details</h2>
      <p>
        From: <strong>{gift.sender}</strong>
      </p>
      {recipientName ? (
        <p>
          For: <strong>{recipientName}</strong>
        </p>
      ) : null}
      <p>
        Quantity: <strong>{gift.quantity}</strong>
      </p>
      {giftMessage ? <blockquote className="ticket-gift-note">{giftMessage}</blockquote> : null}
    </section>
  );
}

export function TicketGift({
  projection: initialProjection,
  token,
  verify,
}: {
  readonly projection?: PublishedOrganizationProjection | null | undefined;
  readonly token: string;
  readonly verify: boolean;
}) {
  const [nowMs] = useState(() => Date.now());
  const [gift, setGift] = useState<RecipientTicket>();
  const [confirmationSettings, setConfirmationSettings] = useState(
    DEFAULT_TICKET_CONFIRMATION_SETTINGS,
  );
  const [fetchedProjection, setFetchedProjection] =
    useState<PublishedOrganizationProjection | null>(null);
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const projection = initialProjection ?? fetchedProjection;

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    if (!verify) {
      void giftRequest("read", token)
        .then((data) => {
          if (active) setGift(recipientTicketSchema.parse(data));
        })
        .catch(() => {
          if (active) setStatus("This gift link is unavailable.");
        });
      void getPublicTicketConfirmationSettings(controller.signal)
        .then((nextSettings) => {
          if (active) setConfirmationSettings(nextSettings);
        })
        .catch(() => {
          // Keeps default settings
        });
      if (!initialProjection) {
        void getPublishedOrganizationProjection(controller.signal)
          .then((nextProjection) => {
            if (active && nextProjection) setFetchedProjection(nextProjection);
          })
          .catch(() => {
            // Optional enhancement if projection is unavailable
          });
      }
    }
    return () => {
      active = false;
      controller.abort();
    };
  }, [initialProjection, token, verify]);

  async function submit() {
    setBusy(true);
    try {
      await giftRequest(verify ? "verify" : "claim", token, verify ? undefined : email);
      setDone(true);
      setStatus(
        verify
          ? "Email verified. Use Find my tickets to recover your gift."
          : "Check your inbox to verify your email.",
      );
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Verification failed.");
    } finally {
      setBusy(false);
    }
  }

  if (verify) {
    return (
      <GiftVerifySection
        busy={busy}
        done={done}
        onSubmit={() => {
          void submit();
        }}
        status={status}
      />
    );
  }

  if (!gift) {
    return status ? (
      <section className="public-section public-section--narrow">
        <p className="notice notice--error" role="status">
          {status}
        </p>
      </section>
    ) : (
      <p className="notice notice--info" role="status">
        Loading gift…
      </p>
    );
  }

  const matchedPerformance = gift.eventId
    ? projection?.payload.performances.find((candidate) => candidate.id === gift.eventId)
    : undefined;
  const doorsOpenTime = trimmedOrFallback(
    gift.doorsOpenTime,
    matchedPerformance?.doorsOpenTime ?? "",
  );
  const graphicUrl = resolveGiftGraphicUrl(projection, gift.eventId);

  const credentialData: SingleTicketCredentialData = {
    buyerName: gift.sender,
    doorsOpenTime,
    eventStartsAt: gift.startsAt,
    eventTitle: gift.title,
    id: gift.purchaseId,
    location: trimmedOrFallback(gift.location, gift.venue),
    quantity: gift.quantity,
    scanToken: gift.scanToken,
    status: "paid",
    timezone: gift.timezone,
    venueAddress: gift.venueAddress,
    venueName: trimmedOrFallback(gift.venueName, gift.venue),
  };

  return (
    <section className="public-section ticket-confirmation-section">
      <div className="ticket-confirmation-layout">
        <div className="ticket-confirmation-hero">
          <div className="ticket-confirmation-hero__header no-print">
            <div className="ticket-confirmation-badge ticket-confirmation-badge--success">
              <SuccessCheckIcon />
              Gift ticket
            </div>
            <h1 className="ticket-confirmation-hero__title">
              {gift.quantity === 1 ? "Your gift ticket is ready." : "Your gift tickets are ready."}
            </h1>
            <p className="ticket-confirmation-hero__description">
              {gift.sender} sent you{" "}
              {gift.quantity === 1
                ? "a concert ticket"
                : `${String(gift.quantity)} concert tickets`}
              . Keep this page or save a PDF for admission.
            </p>
          </div>

          <GiftPrintActions variant="desktop" />
          <GiftRecipientDetailsCard gift={gift} graphicUrl={graphicUrl} />
          <GiftRecoveryCard
            busy={busy}
            canClaim={gift.canClaim}
            done={done}
            email={email}
            onEmailChange={setEmail}
            onSubmit={() => {
              void submit();
            }}
            status={status}
          />
        </div>

        <div className="ticket-confirmation-ticket">
          <SingleTicketCredentialCard
            doorsOpenTime={doorsOpenTime}
            gift={{ recipientName: gift.recipientName, sender: gift.sender }}
            purchase={credentialData}
            settings={confirmationSettings}
          />
          {gift.walletAvailable && !isTicketEventPast(gift.startsAt, nowMs) ? (
            <div className="ticket-confirmation-wallet no-print">
              <TicketWalletButton eventId={gift.eventId} token={token} />
            </div>
          ) : null}
          <GiftPrintActions variant="mobile" />
        </div>
      </div>
    </section>
  );
}
