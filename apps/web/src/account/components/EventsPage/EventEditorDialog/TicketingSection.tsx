import { ticketSalesPath, utcToZonedLocalDateTime, zonedLocalDateTimeToUtc } from "@choir/domain";
import type { OrganizationEventRequest } from "@choir/contracts";
import { TabsContent } from "@choir/ui";
import type { Dispatch, MouseEvent, SetStateAction } from "react";

import { seedEmptyTimeInputToNoon } from "../../../../shared/timeInputDefaults";
import { dayOfPriceStartLabel } from "../../../eventPricing";
import { QRCodeShareCard } from "../../../QRCodeShareCard";
import type { EventsState } from "../types";
import { openingError, type SectionErrors } from "../eventSections";
import { currencyCentsFromDraft, currencyDraftFromCents, optionalInteger } from "../utils";

function isPrimaryUnmodifiedClick(clickEvent: MouseEvent<HTMLAnchorElement>): boolean {
  return (
    !clickEvent.defaultPrevented &&
    clickEvent.button === 0 &&
    !clickEvent.metaKey &&
    !clickEvent.ctrlKey &&
    !clickEvent.shiftKey &&
    !clickEvent.altKey
  );
}

function TicketSalesJumpLink({
  busy,
  editingId,
  onOpenTicketSales,
}: {
  readonly busy: boolean;
  readonly editingId: string;
  readonly onOpenTicketSales?: (() => void) | undefined;
}) {
  return (
    <a
      aria-disabled={busy ? "true" : undefined}
      className="button button--secondary button--control-height event-editor-tickets__sales-link"
      href={`/admin/tickets?eventId=${encodeURIComponent(editingId)}`}
      onClick={(clickEvent) => {
        if (busy) {
          clickEvent.preventDefault();
          return;
        }
        if (isPrimaryUnmodifiedClick(clickEvent)) {
          clickEvent.preventDefault();
          onOpenTicketSales?.();
        }
      }}
    >
      View ticket sales →
    </a>
  );
}

function resolveSavedEvent(state: EventsState, editingId: string | null) {
  if (!editingId || state.status !== "ready") return undefined;
  return state.events.find((saved) => saved.id === editingId);
}

function resolveTicketSalesEventId({
  canManageTicketing,
  editingId,
  isTicketingEnabled,
  savedEventTicketingEnabled,
}: {
  readonly canManageTicketing: boolean;
  readonly editingId: string | null;
  readonly isTicketingEnabled: boolean;
  readonly savedEventTicketingEnabled: boolean | undefined;
}): string | null {
  if (!editingId || !canManageTicketing || !isTicketingEnabled) return null;
  return (savedEventTicketingEnabled ?? true) ? editingId : null;
}

function TicketPageShareFieldset({
  editingId,
  eventTitle,
  isPastEvent,
  ticketSlug,
}: {
  readonly editingId: string | null;
  readonly eventTitle: string;
  readonly isPastEvent: boolean;
  readonly ticketSlug: string | null;
}) {
  return (
    <fieldset className="event-ticketing-links">
      <legend>Ticket page and QR code</legend>
      <p className="field-help">
        Share the ticket page with your audience or download its QR code for printed programs and
        signs.
      </p>
      {editingId ? (
        <>
          <QRCodeShareCard
            description={`Tickets for ${eventTitle}.`}
            path={ticketSalesPath({
              id: editingId,
              ticketSlug,
            })}
            title={`${eventTitle} tickets`}
          />
          {isPastEvent ? (
            <p className="notice notice--warning" role="alert">
              Ticket sales are currently closed for this link because the event date has passed. Set
              a future date above to reopen sales.
            </p>
          ) : null}
        </>
      ) : (
        <p className="ticketing-price-note" role="status">
          Save this Performance to generate its ticket page and QR code.
        </p>
      )}
    </fieldset>
  );
}

function TicketOpening({
  event,
  setEvent,
  state,
  error,
  showErrorBadges,
}: {
  readonly event: OrganizationEventRequest;
  readonly setEvent: Dispatch<SetStateAction<OrganizationEventRequest>>;
  readonly state: EventsState;
  readonly error: string | null;
  readonly showErrorBadges: boolean;
}) {
  const scheduled = event.ticketSalesOpenAt != null;
  const timezone = state.status === "ready" ? state.timezone : "";
  const opening = event.ticketSalesOpenAt ?? "";
  const showOpeningError = Boolean(error && (opening || showErrorBadges));
  return (
    <div className="field form-grid__wide">
      <label className="checkbox-row">
        <input
          type="checkbox"
          checked={scheduled}
          onChange={(change) => {
            const next = change.currentTarget.checked ? "" : null;
            setEvent((current) => ({ ...current, ticketSalesOpenAt: next }));
          }}
        />
        Schedule ticket sales
      </label>
      {scheduled ? (
        <>
          <label htmlFor="events-page-ticket-opening">Sales open ({timezone})</label>
          <input
            id="events-page-ticket-opening"
            type="datetime-local"
            required
            aria-invalid={showOpeningError}
            aria-describedby={showOpeningError ? "ticket-opening-error" : "ticket-opening-help"}
            value={
              opening.endsWith("Z") ? (utcToZonedLocalDateTime(opening, timezone) ?? "") : opening
            }
            onPointerDown={seedEmptyTimeInputToNoon}
            onChange={(change) => {
              const local = change.currentTarget.value;
              const next = zonedLocalDateTimeToUtc(local, timezone) ?? local;
              setEvent((current) => ({ ...current, ticketSalesOpenAt: next }));
            }}
          />
          {showOpeningError ? (
            <p className="notice notice--error" role="alert" id="ticket-opening-error">
              {error}
            </p>
          ) : null}
          <p className="field-help" id="ticket-opening-help">
            The performance appears on the website when you save. Passes wait for the latest opening
            among their performances. A past opening time starts sales immediately.
          </p>
        </>
      ) : (
        <p className="field-help">Leave unchecked to start sales as soon as you save.</p>
      )}
    </div>
  );
}

export function TicketingSection({
  advancePriceDraft,
  busy = false,
  canManageTicketing = true,
  dayOfPriceDraft,
  editingId,
  event,
  eventStart,
  isPastEvent,
  onOpenTicketSales,
  sectionErrors,
  setAdvancePriceDraft,
  setDayOfPriceDraft,
  setEvent,
  showErrorBadges,
  state,
  tbdInfo,
}: {
  readonly advancePriceDraft: string;
  readonly busy?: boolean | undefined;
  readonly canManageTicketing?: boolean | undefined;
  readonly dayOfPriceDraft: string;
  readonly editingId: string | null;
  readonly event: OrganizationEventRequest;
  readonly eventStart: string;
  readonly isPastEvent: boolean;
  readonly onOpenTicketSales?: (() => void) | undefined;
  readonly sectionErrors: SectionErrors;
  readonly setAdvancePriceDraft: (value: string) => void;
  readonly setDayOfPriceDraft: (value: string) => void;
  readonly setEvent: Dispatch<SetStateAction<OrganizationEventRequest>>;
  readonly showErrorBadges: boolean;
  readonly state: EventsState;
  readonly tbdInfo: { readonly isTbd: boolean };
}) {
  const savedEvent = resolveSavedEvent(state, editingId);
  const error = openingError(event, eventStart, state);
  const ticketError = sectionErrors.tickets.find((message) => message !== error);
  const ticketSalesEventId = resolveTicketSalesEventId({
    canManageTicketing,
    editingId,
    isTicketingEnabled: event.isTicketingEnabled,
    savedEventTicketingEnabled: savedEvent?.isTicketingEnabled,
  });

  return (
    <TabsContent
      aria-labelledby="event-editor-tickets-tab"
      className="event-editor-panel"
      id="event-editor-tickets-panel"
      value="tickets"
    >
      <div className="event-editor-panel__header">
        <div className="event-editor-panel__title-row">
          <h3 className="event-editor-panel__title" id="events-section-tickets-heading">
            Ticket sales
          </h3>
          <span className="event-editor__badge event-editor__badge--optional">Optional</span>
        </div>
        <p className="event-editor-panel__description">
          Prices, capacity, and QR sharing for Performances.
        </p>
      </div>
      <section
        aria-labelledby="events-section-tickets-heading"
        className="event-editor-section event-editor-section--tickets"
        data-section="tickets"
        id="event-editor-section-tickets"
        tabIndex={-1}
      >
        <div className="event-editor-tickets__toolbar">
          <label className="checkbox-row">
            <input
              checked={event.isTicketingEnabled}
              id="events-page-enable-ticketing"
              onChange={(change) => {
                setEvent((current) => ({
                  ...current,
                  isTicketingEnabled: change.target.checked,
                  ticketSalesOpenAt: null,
                  publishOnWebsite: change.target.checked || current.publishOnWebsite,
                }));
              }}
              type="checkbox"
            />
            Enable ticket sales
          </label>
          {ticketSalesEventId ? (
            <TicketSalesJumpLink
              busy={busy}
              editingId={ticketSalesEventId}
              onOpenTicketSales={onOpenTicketSales}
            />
          ) : null}
        </div>
        {event.isTicketingEnabled ? (
          <div className="form-grid">
            {isPastEvent ? (
              <p className="notice notice--warning form-grid__wide" role="alert">
                <strong>Ticket sales inactive:</strong> This performance date has already passed.
                Ticket sales will remain closed to the public until the event date is set to a
                future date and time.
              </p>
            ) : null}
            <p className="notice notice--info form-grid__wide" role="status">
              Enabling ticket sales also enables public website visibility. After saving this event,
              the published website schedule updates automatically.
            </p>
            <TicketOpening
              event={event}
              setEvent={setEvent}
              state={state}
              error={error}
              showErrorBadges={showErrorBadges}
            />
            {tbdInfo.isTbd ? (
              <p className="notice notice--info form-grid__wide" role="status">
                <strong>TBD venue:</strong> ticket buyers will see “TBD” without a physical address
                or map pin until the actual venue is assigned.
              </p>
            ) : null}
            <div className="field">
              <label htmlFor="events-page-capacity">Ticket capacity</label>
              <input
                id="events-page-capacity"
                min={1}
                onChange={(change) => {
                  setEvent((current) => ({
                    ...current,
                    ticketCapacity: optionalInteger(change.target.value),
                  }));
                }}
                type="number"
                value={event.ticketCapacity ?? ""}
              />
            </div>
            <div className="field">
              <label htmlFor="events-page-advance-price">Advance price (USD)</label>
              <input
                id="events-page-advance-price"
                inputMode="decimal"
                onChange={(change) => {
                  setAdvancePriceDraft(change.target.value);
                }}
                onBlur={() => {
                  const cents = currencyCentsFromDraft(advancePriceDraft);
                  setAdvancePriceDraft(currencyDraftFromCents(cents));
                  setEvent((current) => ({ ...current, advancePriceCents: cents }));
                }}
                step="0.01"
                type="text"
                value={advancePriceDraft}
              />
            </div>
            <div className="field">
              <label htmlFor="events-page-day-price">Day-of price (USD)</label>
              <input
                id="events-page-day-price"
                inputMode="decimal"
                onChange={(change) => {
                  setDayOfPriceDraft(change.target.value);
                }}
                onBlur={() => {
                  const cents = currencyCentsFromDraft(dayOfPriceDraft);
                  setDayOfPriceDraft(currencyDraftFromCents(cents));
                  setEvent((current) => ({ ...current, dayOfPriceCents: cents }));
                }}
                step="0.01"
                type="text"
                value={dayOfPriceDraft}
              />
            </div>
            {state.status === "ready" ? (
              <p className="ticketing-price-note" role="status">
                {dayOfPriceStartLabel(eventStart, state.timezone) ??
                  "Choose an event start to confirm when day-of pricing begins."}
              </p>
            ) : null}
            {ticketError && showErrorBadges ? (
              <p className="notice notice--error form-grid__wide" role="alert">
                {ticketError}
              </p>
            ) : null}
            <TicketPageShareFieldset
              editingId={editingId}
              eventTitle={event.title}
              isPastEvent={isPastEvent}
              ticketSlug={savedEvent?.ticketSlug ?? null}
            />
          </div>
        ) : null}
      </section>
    </TabsContent>
  );
}
