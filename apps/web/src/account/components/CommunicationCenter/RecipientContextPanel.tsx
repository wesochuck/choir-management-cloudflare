import { pendingRsvpLabel } from "../RsvpManager/rsvpFormat";
import type {
  CommunicationAudienceRequest,
  CommunicationChannel,
  CommunicationMessage,
  ContactList,
  OrganizationEvent,
  OrganizationRosterConfiguration,
} from "@choir/contracts";
import type { CommunicationAudienceTarget, CommunicationReachState } from "./types";
import {
  channelFromValue,
  contactFiltersSummary,
  eventLabel,
  memberFiltersSummary,
  partitionCommunicationSelectorEvents,
  reachSummaryText,
  recipientTypeSummary,
} from "./utils";
import { CommunicationSectionPicker } from "./shared";

interface RecipientContextPanelProps {
  readonly audience: CommunicationAudienceRequest;
  readonly audienceOptions: readonly CommunicationAudienceTarget[];
  readonly channel: CommunicationChannel;
  readonly contactLists: readonly ContactList[];
  readonly events: readonly OrganizationEvent[];
  readonly eventPromotion?: CommunicationMessage["eventPromotion"] | undefined;
  readonly expanded: boolean;
  readonly idPrefix?: string | undefined;
  readonly nowMs?: number | undefined;
  readonly onChannelChange: (channel: CommunicationChannel) => void;
  readonly onToggleExpanded: (expanded: boolean) => void;
  readonly onUpdateAudience: (
    updater: (current: CommunicationAudienceRequest) => CommunicationAudienceRequest,
  ) => void;
  readonly reachState: CommunicationReachState;
  readonly rosterConfiguration: OrganizationRosterConfiguration | null;
  readonly selectedEvent: OrganizationEvent | null;
  readonly timezone?: string | null | undefined;
}

interface MemberFiltersDetailsProps {
  readonly audience: CommunicationAudienceRequest;
  readonly onToggleGlobalStatus: (status: "Active" | "Idle" | "Inactive", checked: boolean) => void;
  readonly onUpdateAudience: (
    updater: (current: CommunicationAudienceRequest) => CommunicationAudienceRequest,
  ) => void;
  readonly rosterConfiguration: OrganizationRosterConfiguration | null;
}

function MemberFiltersDetails({
  audience,
  onToggleGlobalStatus,
  onUpdateAudience,
  rosterConfiguration,
}: MemberFiltersDetailsProps) {
  const globalStatuses: readonly ("Active" | "Idle" | "Inactive")[] = [
    "Active",
    "Idle",
    "Inactive",
  ];

  return (
    <details className="communication-member-filters">
      <summary>
        <span>More member filters</span>
        <span className="communication-member-filters__hint">
          {rosterConfiguration ? "Status, sections" : "Status"}
        </span>
      </summary>
      <div className="communication-member-filters__panel">
        <fieldset className="field">
          <legend className="field-label">Member status</legend>
          <div className="checkbox-grid">
            {globalStatuses.map((status) => (
              <label className="checkbox-row" key={status}>
                <input
                  checked={audience.globalStatuses.includes(status)}
                  onChange={(event) => {
                    onToggleGlobalStatus(status, event.target.checked);
                  }}
                  type="checkbox"
                />
                {status === "Idle" ? "On Break" : status}
              </label>
            ))}
          </div>
        </fieldset>

        {rosterConfiguration ? (
          <CommunicationSectionPicker
            configuration={rosterConfiguration}
            onChange={(sections) => {
              onUpdateAudience((current) => ({
                ...current,
                voiceParts: [...sections],
              }));
            }}
            value={audience.voiceParts.join(", ")}
          />
        ) : null}
      </div>
    </details>
  );
}

interface CollapsedSummaryProps {
  readonly channel: CommunicationChannel;
  readonly filterSummary: string;
  readonly onToggleExpanded: (expanded: boolean) => void;
  readonly reachState: CommunicationReachState;
  readonly recipientSummary: string;
  readonly selectedEvent: OrganizationEvent | null;
}

function CollapsedRecipientSummary({
  channel,
  filterSummary,
  onToggleExpanded,
  reachState,
  recipientSummary,
  selectedEvent,
}: CollapsedSummaryProps) {
  const reachDisplay = reachState.loading
    ? "Calculating reach…"
    : (reachState.error ??
      (reachState.data ? reachSummaryText(reachState.data, channel) : "Unknown reach"));

  return (
    <div className="communication-recipient-summary">
      <div className="communication-recipient-summary__info">
        <p className="summary-value">
          <strong>To: {recipientSummary}</strong>
          {filterSummary ? ` · ${filterSummary}` : ""}
          {` · ${channel} · ${selectedEvent?.title ?? "No event"}`}
        </p>
        <p aria-live="polite" className="summary-value" role="status">
          {reachDisplay}
        </p>
      </div>
      <button
        className="button button--secondary button--sm"
        onClick={() => {
          onToggleExpanded(true);
        }}
        type="button"
      >
        Edit recipients
      </button>
    </div>
  );
}

function TicketBuyerModeField({
  canSelectTicketServiceNotice,
  channel,
  isTicketServiceNotice,
  idPrefix,
  onUpdateAudience,
  promotion = false,
}: {
  readonly canSelectTicketServiceNotice: boolean;
  readonly channel: CommunicationChannel;
  readonly isTicketServiceNotice: boolean;
  readonly idPrefix: string;
  readonly onUpdateAudience: RecipientContextPanelProps["onUpdateAudience"];
  readonly promotion?: boolean;
}) {
  if (promotion) {
    return (
      <p className="field-hint">
        Promotion emails use the existing marketing consent and suppression rules.
      </p>
    );
  }
  return (
    <fieldset className="field">
      <legend className="field-label">Ticket buyer audience</legend>
      <label className="checkbox-row">
        <input
          checked={!isTicketServiceNotice}
          name={`${idPrefix}-ticket-buyer-mode`}
          onChange={() => {
            onUpdateAudience((current) => ({ ...current, ticketBuyerMode: "marketing" }));
          }}
          type="radio"
          value="marketing"
        />
        Marketing / general communication
      </label>
      <label className="checkbox-row">
        <input
          checked={isTicketServiceNotice}
          disabled={!canSelectTicketServiceNotice && !isTicketServiceNotice}
          name={`${idPrefix}-ticket-buyer-mode`}
          onChange={() => {
            onUpdateAudience((current) => ({ ...current, ticketBuyerMode: "ticket_service" }));
          }}
          type="radio"
          value="ticket_service"
        />
        Important notice for current ticket holders
      </label>
      <p className="field-hint">
        Includes all paid ticket holders for the selected performance, even if they did not opt in
        to marketing email. Use for cancellations, schedule changes, venue changes, and other
        ticket-related service notices.
      </p>
      {!canSelectTicketServiceNotice && !isTicketServiceNotice ? (
        <p className="field-hint">
          {channel !== "Email"
            ? "Switch delivery channel to Email to enable ticket-holder notices."
            : "Choose Ticket Buyers only to enable ticket-holder notices."}
        </p>
      ) : null}
      {isTicketServiceNotice ? (
        <p className="field-hint">
          This mode sends one email per deliverable ticket-holder address and keeps administrative
          and provider suppressions in effect.
        </p>
      ) : null}
    </fieldset>
  );
}

function EventOption({
  event,
  timezone,
}: {
  readonly event: OrganizationEvent;
  readonly timezone?: string | null | undefined;
}) {
  return (
    <option value={event.id}>
      {event.isCanceled ? `${eventLabel(event, timezone)} (canceled)` : eventLabel(event, timezone)}
    </option>
  );
}

function EventSelector({
  audience,
  events,
  idPrefix,
  isTicketServiceNotice,
  nowMs,
  onUpdateAudience,
  timezone,
}: {
  readonly audience: CommunicationAudienceRequest;
  readonly events: readonly OrganizationEvent[];
  readonly idPrefix: string;
  readonly isTicketServiceNotice: boolean;
  readonly nowMs?: number | undefined;
  readonly onUpdateAudience: RecipientContextPanelProps["onUpdateAudience"];
  readonly timezone?: string | null | undefined;
}) {
  const { past, upcoming } = partitionCommunicationSelectorEvents(events, nowMs);
  const showGroups = upcoming.length > 0 && past.length > 0;

  return (
    <div className="field only:col-span-full">
      <label htmlFor={`${idPrefix}-event`}>
        Event {isTicketServiceNotice ? "(required)" : "(optional)"}
      </label>
      <select
        aria-describedby={
          isTicketServiceNotice && !audience.eventId
            ? `${idPrefix}-event-help ${idPrefix}-event-error`
            : `${idPrefix}-event-help`
        }
        aria-invalid={isTicketServiceNotice && !audience.eventId ? true : undefined}
        id={`${idPrefix}-event`}
        onChange={(event) => {
          const eventId = event.target.value || null;
          onUpdateAudience((current) => ({
            ...current,
            eventId,
            rsvp: eventId && current.targetAudiences.includes("Members") ? "Yes" : "All",
          }));
        }}
        value={audience.eventId ?? ""}
      >
        <option value="">
          {isTicketServiceNotice ? "Select the affected performance" : "No event selected"}
        </option>
        {showGroups ? (
          <>
            <optgroup label="Upcoming events">
              {upcoming.map((event) => (
                <EventOption event={event} key={event.id} timezone={timezone} />
              ))}
            </optgroup>
            <optgroup label="Past events">
              {past.map((event) => (
                <EventOption event={event} key={event.id} timezone={timezone} />
              ))}
            </optgroup>
          </>
        ) : (
          [...upcoming, ...past].map((event) => (
            <EventOption event={event} key={event.id} timezone={timezone} />
          ))
        )}
      </select>
      <p className="field-hint" id={`${idPrefix}-event-help`}>
        {isTicketServiceNotice
          ? "Choose the performance whose current paid ticket holders should receive this notice. Canceled performances remain available for cancellation notices."
          : "Selecting an event unlocks event and attendance placeholders."}
      </p>
      {isTicketServiceNotice && !audience.eventId ? (
        <p className="field-hint" id={`${idPrefix}-event-error`} role="alert">
          Select the affected performance to contact its ticket holders.
        </p>
      ) : null}
    </div>
  );
}

function RecipientChannelField({
  channel,
  idPrefix,
  isEventPromotion,
  isTicketServiceNotice,
  onChannelChange,
}: {
  readonly channel: CommunicationChannel;
  readonly idPrefix: string;
  readonly isEventPromotion: boolean;
  readonly isTicketServiceNotice: boolean;
  readonly onChannelChange: RecipientContextPanelProps["onChannelChange"];
}) {
  return (
    <div className="field">
      {isEventPromotion ? (
        <>
          <span className="field-label">Delivery channel</span>
          <p className="field-hint">Email · marketing communication</p>
        </>
      ) : (
        <>
          <label htmlFor={`${idPrefix}-channel-select`}>Delivery channel</label>
          <select
            id={`${idPrefix}-channel-select`}
            onChange={(event) => {
              onChannelChange(channelFromValue(event.target.value));
            }}
            value={channel}
          >
            <option value="Email">Email</option>
            <option disabled={isTicketServiceNotice} value="SMS">
              SMS
            </option>
            <option disabled={isTicketServiceNotice} value="Both">
              Both (Email &amp; SMS)
            </option>
          </select>
        </>
      )}
    </div>
  );
}

function EventAudienceContext({
  audience,
  events,
  idPrefix,
  isEventPromotion,
  isMembersSelected,
  isTicketBuyersSelected,
  isTicketServiceNotice,
  nowMs,
  onUpdateAudience,
  timezone,
}: {
  readonly audience: CommunicationAudienceRequest;
  readonly events: readonly OrganizationEvent[];
  readonly idPrefix: string;
  readonly isEventPromotion: boolean;
  readonly isMembersSelected: boolean;
  readonly isTicketBuyersSelected: boolean;
  readonly isTicketServiceNotice: boolean;
  readonly nowMs?: number | undefined;
  readonly onUpdateAudience: RecipientContextPanelProps["onUpdateAudience"];
  readonly timezone?: string | null | undefined;
}) {
  if (isEventPromotion || (!isMembersSelected && !isTicketBuyersSelected)) return null;
  return (
    <div className="grid min-w-0 gap-x-md gap-y-sm md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <EventSelector
        audience={audience}
        events={events}
        idPrefix={idPrefix}
        isTicketServiceNotice={isTicketServiceNotice}
        nowMs={nowMs}
        onUpdateAudience={onUpdateAudience}
        timezone={timezone}
      />
      {isMembersSelected && audience.eventId ? (
        <div className="field">
          <label htmlFor={`${idPrefix}-rsvp-select`}>Member RSVP response</label>
          <select
            id={`${idPrefix}-rsvp-select`}
            onChange={(event) => {
              const value = event.target.value;
              onUpdateAudience((current) => ({
                ...current,
                rsvp: value === "Yes" || value === "No" || value === "Pending" ? value : "All",
              }));
            }}
            value={audience.rsvp}
          >
            <option value="All">Any response</option>
            <option value="Yes">Yes</option>
            <option value="No">No</option>
            <option value="Pending">
              {pendingRsvpLabel(
                events.find((event) => event.id === audience.eventId)?.rsvpDeadlinePassed,
              )}
            </option>
          </select>
        </div>
      ) : null}
    </div>
  );
}

function PromotionAudienceContext({
  audience,
  eventPromotion,
  onUpdateAudience,
}: {
  readonly audience: CommunicationAudienceRequest;
  readonly eventPromotion: CommunicationMessage["eventPromotion"];
  readonly onUpdateAudience: RecipientContextPanelProps["onUpdateAudience"];
}) {
  if (!eventPromotion) return null;
  return (
    <EventPromotionAudienceFields
      audience={audience}
      eventPromotion={eventPromotion}
      onUpdateAudience={onUpdateAudience}
    />
  );
}

function EventPromotionAudienceFields({
  audience,
  eventPromotion,
  onUpdateAudience,
}: {
  readonly audience: CommunicationAudienceRequest;
  readonly eventPromotion: NonNullable<CommunicationMessage["eventPromotion"]>;
  readonly onUpdateAudience: RecipientContextPanelProps["onUpdateAudience"];
}) {
  return (
    <>
      <label className="checkbox-row">
        <input
          checked={audience.excludeTicketBuyersForEventId === eventPromotion.eventId}
          onChange={(change) => {
            onUpdateAudience((current) => ({
              ...current,
              excludeTicketBuyersForEventId: change.target.checked ? eventPromotion.eventId : null,
              ticketBuyerPastEventsOnly: true,
              ticketBuyerSourceEventIds: [],
            }));
          }}
          type="checkbox"
        />
        Exclude people who already bought tickets for this event
      </label>
      <p className="field-hint">
        This also applies to people selected through Contacts. Existing email suppression and
        unsubscribe rules still apply.
      </p>
    </>
  );
}

function ContactListFilters({
  audience,
  contactLists,
  onUpdateAudience,
  selected,
}: {
  readonly audience: CommunicationAudienceRequest;
  readonly contactLists: readonly ContactList[];
  readonly onUpdateAudience: RecipientContextPanelProps["onUpdateAudience"];
  readonly selected: boolean;
}) {
  if (!selected) return null;
  return (
    <fieldset className="field">
      <legend className="field-label">Contact lists</legend>
      {contactLists.length === 0 ? (
        <p className="field-hint" role="note">
          No contact lists yet. The message will reach all eligible contacts.
        </p>
      ) : (
        <div className="checkbox-grid">
          {contactLists.map((list) => (
            <label className="checkbox-row" key={list.id}>
              <input
                checked={audience.contactListIds.includes(list.id)}
                onChange={(event) => {
                  const checked = event.target.checked;
                  onUpdateAudience((current) => ({
                    ...current,
                    contactListIds: checked
                      ? [...new Set([...current.contactListIds, list.id])]
                      : current.contactListIds.filter((id) => id !== list.id),
                  }));
                }}
                type="checkbox"
              />
              {list.name}
            </label>
          ))}
        </div>
      )}
      <p className="field-hint">
        {audience.contactListIds.length === 0
          ? "All eligible contacts are included. Select lists to narrow the audience."
          : "Only contacts in the selected lists are included. A contact in several selected lists still receives one copy."}
      </p>
    </fieldset>
  );
}

function MixedAudienceNotice({ isMixedAudience }: { readonly isMixedAudience: boolean }) {
  if (!isMixedAudience) return null;
  return (
    <div className="notice notice--info communication-mixed-audience-notice">
      <p>
        <strong>Multiple groups selected.</strong> Placeholders must be compatible with all selected
        groups.
      </p>
    </div>
  );
}

export function RecipientContextPanel({
  audience,
  audienceOptions,
  channel,
  contactLists,
  events,
  eventPromotion = null,
  expanded,
  idPrefix = "communication",
  nowMs,
  onChannelChange,
  onToggleExpanded,
  onUpdateAudience,
  reachState,
  rosterConfiguration,
  selectedEvent,
  timezone,
}: RecipientContextPanelProps) {
  const isMembersSelected = audience.targetAudiences.includes("Members");
  const isContactsSelected = audience.targetAudiences.includes("Contacts");
  const isTicketBuyersSelected = audience.targetAudiences.includes("Ticket Buyers");
  const isMixedAudience = audience.targetAudiences.length > 1;
  const isTicketServiceNotice = audience.ticketBuyerMode === "ticket_service";
  const isEventPromotion = eventPromotion !== null;
  const canSelectTicketServiceNotice = channel === "Email" && !isMixedAudience;

  function toggleTarget(target: CommunicationAudienceTarget, checked: boolean) {
    onUpdateAudience((current) => {
      let next = checked
        ? [...new Set([...current.targetAudiences, target])]
        : current.targetAudiences.filter((t) => t !== target);

      if (next.length === 0) {
        if (isEventPromotion) {
          const alternative = audienceOptions.find((opt) => opt !== target);
          next = alternative ? [alternative] : [target];
        } else {
          next = ["Members"];
        }
      }

      return {
        ...current,
        ticketBuyerMode: next.includes("Ticket Buyers") ? current.ticketBuyerMode : "marketing",
        ticketBuyerPastEventsOnly: isEventPromotion ? true : current.ticketBuyerPastEventsOnly,
        ticketBuyerSourceEventIds: isEventPromotion ? [] : current.ticketBuyerSourceEventIds,
        targetAudiences: next,
      };
    });
  }

  function toggleGlobalStatus(status: "Active" | "Idle" | "Inactive", checked: boolean) {
    onUpdateAudience((current) => {
      const next = checked
        ? [...new Set([...current.globalStatuses, status])]
        : current.globalStatuses.filter((s) => s !== status);
      return {
        ...current,
        globalStatuses: next.length > 0 ? next : ["Active"],
      };
    });
  }

  const recipientSummary = recipientTypeSummary(audience);
  const memberSummary = isMembersSelected
    ? memberFiltersSummary(audience, rosterConfiguration)
    : "";
  const contactSummary = isContactsSelected
    ? contactFiltersSummary(audience, new Map(contactLists.map((list) => [list.id, list.name])))
    : "";

  return (
    <section aria-label="Recipient context" className="communication-recipient-panel">
      {expanded ? (
        <div className="communication-recipient-editor">
          <div className="communication-recipient-editor__header">
            <h3>Recipients &amp; Delivery</h3>
            <button
              className="button button--secondary button--sm"
              onClick={() => {
                onToggleExpanded(false);
              }}
              type="button"
            >
              Done editing
            </button>
          </div>

          <div className="communication-recipient-editor__grid">
            {/* Target Audience Types */}
            <fieldset className="field">
              <legend className="field-label">Recipient type</legend>
              <div className="checkbox-grid">
                {audienceOptions.map((option) => (
                  <label className="checkbox-row" key={option}>
                    <input
                      checked={audience.targetAudiences.includes(option)}
                      onChange={(event) => {
                        toggleTarget(option, event.target.checked);
                      }}
                      disabled={isTicketServiceNotice && option !== "Ticket Buyers"}
                      type="checkbox"
                    />
                    {option}
                  </label>
                ))}
              </div>
            </fieldset>

            {isTicketBuyersSelected ? (
              <TicketBuyerModeField
                canSelectTicketServiceNotice={canSelectTicketServiceNotice}
                channel={channel}
                idPrefix={idPrefix}
                isTicketServiceNotice={isTicketServiceNotice}
                onUpdateAudience={onUpdateAudience}
                promotion={isEventPromotion}
              />
            ) : null}

            <RecipientChannelField
              channel={channel}
              idPrefix={idPrefix}
              isEventPromotion={isEventPromotion}
              isTicketServiceNotice={isTicketServiceNotice}
              onChannelChange={onChannelChange}
            />

            <EventAudienceContext
              audience={audience}
              events={events}
              idPrefix={idPrefix}
              isEventPromotion={isEventPromotion}
              isMembersSelected={isMembersSelected}
              isTicketBuyersSelected={isTicketBuyersSelected}
              isTicketServiceNotice={isTicketServiceNotice}
              nowMs={nowMs}
              onUpdateAudience={onUpdateAudience}
              timezone={timezone}
            />

            <PromotionAudienceContext
              audience={audience}
              eventPromotion={eventPromotion}
              onUpdateAudience={onUpdateAudience}
            />

            {/* Mixed Audience Helper Notice */}
            <MixedAudienceNotice isMixedAudience={isMixedAudience} />

            {/* Progressive Disclosure: Member Filters */}
            {isMembersSelected ? (
              <MemberFiltersDetails
                audience={audience}
                onToggleGlobalStatus={toggleGlobalStatus}
                onUpdateAudience={onUpdateAudience}
                rosterConfiguration={rosterConfiguration}
              />
            ) : null}

            <ContactListFilters
              audience={audience}
              contactLists={contactLists}
              onUpdateAudience={onUpdateAudience}
              selected={isContactsSelected}
            />
          </div>

          {/* Automatic Reach Summary */}
          <div aria-live="polite" className="communication-recipient-reach-badge" role="status">
            {reachState.loading ? (
              <span className="reach-loading">Calculating audience reach…</span>
            ) : reachState.error ? (
              <span className="reach-error">{reachState.error}</span>
            ) : reachState.data ? (
              <span className="reach-text">
                <strong>Reach:</strong>{" "}
                {reachSummaryText(reachState.data, channel, audience.ticketBuyerMode)}
              </span>
            ) : (
              <span className="reach-text">Reach ready on message creation</span>
            )}
          </div>
        </div>
      ) : (
        <CollapsedRecipientSummary
          channel={channel}
          filterSummary={[memberSummary, contactSummary].filter(Boolean).join(" · ")}
          onToggleExpanded={onToggleExpanded}
          reachState={reachState}
          recipientSummary={recipientSummary}
          selectedEvent={selectedEvent}
        />
      )}
    </section>
  );
}
