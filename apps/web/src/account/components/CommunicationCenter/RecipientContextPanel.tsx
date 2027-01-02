import { pendingRsvpLabel } from "../RsvpManager/rsvpFormat";
import type {
  CommunicationAudienceRequest,
  CommunicationChannel,
  CommunicationMessage,
  ContactList,
  OrganizationEvent,
  OrganizationRosterConfiguration,
} from "@choir/contracts";
import { useState } from "react";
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
import { ContactListPicker } from "./ContactListPicker";
import { ContactSpecificPeoplePicker, MemberSpecificPeoplePicker } from "./SpecificPeoplePicker";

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
  readonly idPrefix: string;
  readonly onToggleGlobalStatus: (status: "Active" | "Idle" | "Inactive", checked: boolean) => void;
  readonly onUpdateAudience: (
    updater: (current: CommunicationAudienceRequest) => CommunicationAudienceRequest,
  ) => void;
  readonly rosterConfiguration: OrganizationRosterConfiguration | null;
}

function MemberFiltersDetails({
  audience,
  idPrefix,
  onToggleGlobalStatus,
  onUpdateAudience,
  rosterConfiguration,
}: MemberFiltersDetailsProps) {
  const [specificModeOverride, setSpecificModeOverride] = useState(false);
  const specificMembersMode = specificModeOverride || audience.profileIds.length > 0;
  const globalStatuses: readonly ("Active" | "Idle" | "Inactive")[] = [
    "Active",
    "Idle",
    "Inactive",
  ];
  const assignableSections = rosterConfiguration
    ? rosterConfiguration.sections.filter(({ trackOnly }) => !trackOnly)
    : [];
  const selectedSections = new Set(audience.voiceParts);

  function toggleSection(code: string, checked: boolean): void {
    onUpdateAudience((current) => ({
      ...current,
      voiceParts: checked
        ? [...new Set([...current.voiceParts, code])]
        : current.voiceParts.filter((item) => item !== code),
    }));
  }

  return (
    <div className="space-y-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
      <fieldset className="field">
        <legend className="field-label">Member selection</legend>
        <div className="flex flex-wrap gap-3">
          <label className="checkbox-row">
            <input
              checked={!specificMembersMode}
              name={`${idPrefix}-member-selection-mode`}
              onChange={() => {
                setSpecificModeOverride(false);
                onUpdateAudience((current) => ({
                  ...current,
                  globalStatuses: ["Active"],
                  profileIds: [],
                }));
              }}
              type="radio"
              value="all"
            />
            All matching members
          </label>
          <label className="checkbox-row">
            <input
              checked={specificMembersMode}
              name={`${idPrefix}-member-selection-mode`}
              onChange={() => {
                setSpecificModeOverride(true);
                onUpdateAudience((current) => ({
                  ...current,
                  globalStatuses: ["Active", "Idle", "Inactive"],
                  rsvp: "All",
                  voiceParts: [],
                }));
              }}
              type="radio"
              value="specific"
            />
            Specific members
          </label>
        </div>
      </fieldset>

      {specificMembersMode ? (
        <div className="space-y-2.5">
          <p className="field-hint">
            Targeted individual sends go only to the selected people and skip &apos;Receive all
            communications&apos; copies.
          </p>
          <MemberSpecificPeoplePicker
            idPrefix={idPrefix}
            onChangeSelectedIds={(nextIds) => {
              onUpdateAudience((current) => ({
                ...current,
                globalStatuses: ["Active", "Idle", "Inactive"],
                profileIds: [...nextIds],
                rsvp: "All",
                voiceParts: [],
              }));
            }}
            selectedIds={audience.profileIds}
          />
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <fieldset className="field">
            <legend className="field-label">Member status</legend>
            <div className="flex flex-wrap gap-2">
              {globalStatuses.map((status) => {
                const checked = audience.globalStatuses.includes(status);
                return (
                  <label
                    className={`inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-sm transition-colors ${
                      checked
                        ? "border-[var(--color-primary)] bg-[var(--color-surface-raised)] font-medium text-[var(--color-text)]"
                        : "border-[var(--color-border)] bg-[var(--color-background)] text-[var(--color-text-muted)]"
                    }`}
                    key={status}
                  >
                    <input
                      checked={checked}
                      className="m-0 h-4 w-4 shrink-0"
                      onChange={(event) => {
                        onToggleGlobalStatus(status, event.target.checked);
                      }}
                      type="checkbox"
                    />
                    <span>{status === "Idle" ? "On Break" : status}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          {assignableSections.length > 0 ? (
            <fieldset className="field">
              <div className="flex items-center justify-between gap-2">
                <legend className="field-label">Sections (optional)</legend>
                {audience.voiceParts.length > 0 ? (
                  <button
                    className="text-xs font-medium text-[var(--color-primary)] hover:underline"
                    onClick={() => {
                      onUpdateAudience((current) => ({ ...current, voiceParts: [] }));
                    }}
                    type="button"
                  >
                    Clear sections
                  </button>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                {assignableSections.map((section) => {
                  const checked = selectedSections.has(section.code);
                  return (
                    <label
                      className={`inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-sm transition-colors ${
                        checked
                          ? "border-[var(--color-primary)] bg-[var(--color-surface-raised)] font-medium text-[var(--color-text)]"
                          : "border-[var(--color-border)] bg-[var(--color-background)] text-[var(--color-text-muted)]"
                      }`}
                      key={section.code}
                    >
                      <input
                        checked={checked}
                        className="m-0 h-4 w-4 shrink-0"
                        onChange={(event) => {
                          toggleSection(section.code, event.target.checked);
                        }}
                        type="checkbox"
                      />
                      <span>{section.name}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          ) : null}
        </div>
      )}
    </div>
  );
}

function ContactsAudienceSection({
  audience,
  contactLists,
  idPrefix,
  nowMs,
  onChangeSelectedListIds,
  onUpdateAudience,
  showAutoEventContext,
}: {
  readonly audience: CommunicationAudienceRequest;
  readonly contactLists: readonly ContactList[];
  readonly idPrefix: string;
  readonly nowMs?: number | undefined;
  readonly onChangeSelectedListIds: (nextIds: readonly string[]) => void;
  readonly onUpdateAudience: RecipientContextPanelProps["onUpdateAudience"];
  readonly showAutoEventContext: boolean;
}) {
  const [specificModeOverride, setSpecificModeOverride] = useState(false);
  const specificContactsMode = specificModeOverride || audience.contactIds.length > 0;

  return (
    <div className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
      <fieldset className="field">
        <legend className="field-label">Contact selection</legend>
        <div className="flex flex-wrap gap-3">
          <label className="checkbox-row">
            <input
              checked={!specificContactsMode}
              name={`${idPrefix}-contact-selection-mode`}
              onChange={() => {
                setSpecificModeOverride(false);
                onUpdateAudience((current) => ({ ...current, contactIds: [] }));
              }}
              type="radio"
              value="lists"
            />
            Contact lists
          </label>
          <label className="checkbox-row">
            <input
              checked={specificContactsMode}
              name={`${idPrefix}-contact-selection-mode`}
              onChange={() => {
                setSpecificModeOverride(true);
                onUpdateAudience((current) => ({ ...current, contactListIds: [] }));
              }}
              type="radio"
              value="specific"
            />
            Specific contacts
          </label>
        </div>
      </fieldset>

      {specificContactsMode ? (
        <div className="space-y-2.5">
          <p className="field-hint">
            Targeted individual sends go only to the selected people and skip &apos;Receive all
            communications&apos; copies.
          </p>
          <ContactSpecificPeoplePicker
            idPrefix={idPrefix}
            onChangeSelectedIds={(nextIds) => {
              onUpdateAudience((current) => ({
                ...current,
                contactIds: [...nextIds],
                contactListIds: [],
              }));
            }}
            selectedIds={audience.contactIds}
          />
        </div>
      ) : (
        <ContactListPicker
          contactLists={contactLists}
          idPrefix={idPrefix}
          nowMs={nowMs}
          onChangeSelectedListIds={onChangeSelectedListIds}
          selectedListIds={audience.contactListIds}
          showAutoEventContext={showAutoEventContext}
        />
      )}
    </div>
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
          {` · ${channel}`}
          {selectedEvent ? ` · ${selectedEvent.title}` : ""}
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

function EventSelectorOptions({
  isTicketServiceNotice,
  showGroups,
  timezone,
  upcoming,
  visiblePast,
}: {
  readonly isTicketServiceNotice: boolean;
  readonly showGroups: boolean;
  readonly timezone?: string | null | undefined;
  readonly upcoming: readonly OrganizationEvent[];
  readonly visiblePast: readonly OrganizationEvent[];
}) {
  if (!showGroups) {
    return (
      <>
        {[...upcoming, ...visiblePast].map((event) => (
          <EventOption event={event} key={event.id} timezone={timezone} />
        ))}
      </>
    );
  }
  return (
    <>
      <optgroup label={isTicketServiceNotice ? "Upcoming performances" : "Upcoming events"}>
        {upcoming.map((event) => (
          <EventOption event={event} key={event.id} timezone={timezone} />
        ))}
      </optgroup>
      <optgroup label={isTicketServiceNotice ? "Past performances" : "Past events"}>
        {visiblePast.map((event) => (
          <EventOption event={event} key={event.id} timezone={timezone} />
        ))}
      </optgroup>
    </>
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
  const [showPastEvents, setShowPastEvents] = useState(false);
  const { past, upcoming } = partitionCommunicationSelectorEvents(events, nowMs);
  const visiblePast = showPastEvents ? past : past.filter((event) => event.id === audience.eventId);
  const showGroups = upcoming.length > 0 && visiblePast.length > 0;
  const labelText = isTicketServiceNotice ? "Performance (required)" : "Event (optional)";
  const pastToggleLabel = isTicketServiceNotice
    ? `Show past performances (${String(past.length)})`
    : `Show past events (${String(past.length)})`;
  const missingRequiredEvent = isTicketServiceNotice && !audience.eventId;

  return (
    <div className="field only:col-span-full">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-2">
          <label htmlFor={`${idPrefix}-event`}>{labelText}</label>
          {!isTicketServiceNotice ? (
            <span className="text-xs text-[var(--color-text-muted)]" id={`${idPrefix}-event-help`}>
              Unlocks event &amp; attendance placeholders
            </span>
          ) : null}
        </div>
        {past.length > 0 ? (
          <label className="checkbox-row shrink-0 text-xs">
            <input
              checked={showPastEvents}
              onChange={(event) => {
                setShowPastEvents(event.target.checked);
              }}
              type="checkbox"
            />
            {pastToggleLabel}
          </label>
        ) : null}
      </div>
      <select
        aria-describedby={
          missingRequiredEvent
            ? `${idPrefix}-event-help ${idPrefix}-event-error`
            : `${idPrefix}-event-help`
        }
        aria-invalid={missingRequiredEvent ? true : undefined}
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
        <EventSelectorOptions
          isTicketServiceNotice={isTicketServiceNotice}
          showGroups={showGroups}
          timezone={timezone}
          upcoming={upcoming}
          visiblePast={visiblePast}
        />
      </select>
      {isTicketServiceNotice ? (
        <p className="field-hint" id={`${idPrefix}-event-help`}>
          Choose the performance whose current paid ticket holders should receive this notice.
          Canceled performances remain available for cancellation notices.
        </p>
      ) : null}
      {missingRequiredEvent ? (
        <p className="field-hint" id={`${idPrefix}-event-error`} role="alert">
          Select the affected performance to contact its ticket holders.
        </p>
      ) : null}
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
    <div className="grid min-w-0 gap-x-md gap-y-sm md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] md:items-end">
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

function deriveConcertEventId(
  contactLists: readonly ContactList[],
  selectedListIds: readonly string[],
): string | null {
  const byId = new Map(contactLists.map((list) => [list.id, list]));
  const concertEventIds: string[] = [];
  for (const id of selectedListIds) {
    const eventId = byId.get(id)?.eventId;
    if (eventId && !concertEventIds.includes(eventId)) {
      concertEventIds.push(eventId);
    }
  }
  return concertEventIds.length === 1 ? (concertEventIds[0] ?? null) : null;
}

type StandardRecipientMode = "members" | "contacts" | "service_notice";

function resolveStandardRecipientMode(audience: CommunicationAudienceRequest): {
  readonly isLegacyMultiOrMarketing: boolean;
  readonly mode: StandardRecipientMode;
} {
  if (audience.ticketBuyerMode === "ticket_service") {
    return { isLegacyMultiOrMarketing: false, mode: "service_notice" };
  }
  const hasLegacyMarketing =
    audience.targetAudiences.includes("Ticket Buyers") ||
    audience.targetAudiences.includes("Donors");
  const isMulti = audience.targetAudiences.length > 1;
  if (isMulti || hasLegacyMarketing) {
    return {
      isLegacyMultiOrMarketing: true,
      mode: audience.targetAudiences.includes("Contacts") ? "contacts" : "members",
    };
  }
  return {
    isLegacyMultiOrMarketing: false,
    mode: audience.targetAudiences[0] === "Contacts" ? "contacts" : "members",
  };
}

const STANDARD_MODE_OPTIONS = [
  { key: "members", label: "Members", description: "Roster by status, section & RSVP" },
  {
    key: "contacts",
    label: "Contacts & Lists",
    description: "Auto-managed buyer/donor & custom lists",
  },
  {
    key: "service_notice",
    label: "Ticket-holder notice",
    description: "Urgent event updates (Email only)",
  },
] as const;

function RecipientTypeField({
  audience,
  audienceOptions,
  idPrefix,
  isTicketServiceNotice,
  onSelectStandardMode,
  onToggleTarget,
  standardMode,
  useRadioSelector,
}: {
  readonly audience: CommunicationAudienceRequest;
  readonly audienceOptions: readonly CommunicationAudienceTarget[];
  readonly idPrefix: string;
  readonly isTicketServiceNotice: boolean;
  readonly onSelectStandardMode: (mode: StandardRecipientMode) => void;
  readonly onToggleTarget: (target: CommunicationAudienceTarget, checked: boolean) => void;
  readonly standardMode: StandardRecipientMode;
  readonly useRadioSelector: boolean;
}) {
  if (useRadioSelector) {
    return (
      <fieldset className="field">
        <legend className="field-label">Recipient type</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {STANDARD_MODE_OPTIONS.map((option) => {
            const active = standardMode === option.key;
            return (
              <label
                className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-sm transition-colors ${
                  active
                    ? "border-[var(--color-primary)] bg-[var(--color-surface-raised)] text-[var(--color-text)]"
                    : "border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text)] hover:bg-[var(--color-surface-raised)]"
                }`}
                key={option.key}
              >
                <input
                  checked={active}
                  className="mt-0.5 h-4 w-4 shrink-0"
                  name={`${idPrefix}-recipient-mode`}
                  onChange={() => {
                    onSelectStandardMode(option.key);
                  }}
                  type="radio"
                  value={option.key}
                />
                <span className="min-w-0">
                  <span className="block font-semibold leading-tight">{option.label}</span>
                  <span className="mt-0.5 block text-xs text-[var(--color-text-muted)]">
                    {option.description}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
    );
  }
  return (
    <fieldset className="field">
      <legend className="field-label">Recipient type</legend>
      <div className="checkbox-grid">
        {audienceOptions.map((option) => (
          <label className="checkbox-row" key={option}>
            <input
              checked={audience.targetAudiences.includes(option)}
              onChange={(event) => {
                onToggleTarget(option, event.target.checked);
              }}
              disabled={isTicketServiceNotice && option !== "Ticket Buyers"}
              type="checkbox"
            />
            {option}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function TicketServiceNoticePanel({
  audience,
  events,
  idPrefix,
  nowMs,
  onUpdateAudience,
  timezone,
}: {
  readonly audience: CommunicationAudienceRequest;
  readonly events: readonly OrganizationEvent[];
  readonly idPrefix: string;
  readonly nowMs?: number | undefined;
  readonly onUpdateAudience: RecipientContextPanelProps["onUpdateAudience"];
  readonly timezone?: string | null | undefined;
}) {
  return (
    <div className="space-y-3 rounded-lg border border-[var(--color-attendance-warning)] bg-[var(--color-surface)] p-4">
      <p className="field-hint">
        <strong>Ticket-holder service notice:</strong> Sends one email per deliverable paid ticket
        holder for the selected performance, even if they did not opt in to marketing email.
        Provider and administrative suppressions remain in effect.
      </p>
      <EventSelector
        audience={audience}
        events={events}
        idPrefix={idPrefix}
        isTicketServiceNotice
        nowMs={nowMs}
        onUpdateAudience={onUpdateAudience}
        timezone={timezone}
      />
    </div>
  );
}

function RecipientReachBadge({
  channel,
  reachState,
  ticketBuyerMode,
}: {
  readonly channel: CommunicationChannel;
  readonly reachState: CommunicationReachState;
  readonly ticketBuyerMode: CommunicationAudienceRequest["ticketBuyerMode"];
}) {
  return (
    <div aria-live="polite" className="communication-recipient-reach-badge" role="status">
      {reachState.loading ? (
        <span className="reach-loading">Calculating audience reach…</span>
      ) : reachState.error ? (
        <span className="reach-error">{reachState.error}</span>
      ) : reachState.data ? (
        <span className="reach-text">
          <strong>Reach:</strong> {reachSummaryText(reachState.data, channel, ticketBuyerMode)}
        </span>
      ) : (
        <span className="reach-text">Reach ready on message creation</span>
      )}
    </div>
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
  const standardMode = resolveStandardRecipientMode(audience);
  const useRadioSelector = !isEventPromotion && !standardMode.isLegacyMultiOrMarketing;

  function selectStandardMode(mode: StandardRecipientMode) {
    if (mode === "service_notice") {
      if (channel !== "Email") onChannelChange("Email");
      onUpdateAudience((current) => ({
        ...current,
        rsvp: "All",
        targetAudiences: ["Ticket Buyers"],
        ticketBuyerMode: "ticket_service",
      }));
      return;
    }
    if (mode === "contacts") {
      onUpdateAudience((current) => ({
        ...current,
        eventId: deriveConcertEventId(contactLists, current.contactListIds),
        rsvp: "All",
        targetAudiences: ["Contacts"],
        ticketBuyerMode: "marketing",
      }));
      return;
    }
    onUpdateAudience((current) => ({
      ...current,
      targetAudiences: ["Members"],
      ticketBuyerMode: "marketing",
    }));
  }

  function handleContactListSelectionChange(nextIds: readonly string[]) {
    onUpdateAudience((current) => {
      const autoEventId =
        !isEventPromotion && !standardMode.isLegacyMultiOrMarketing
          ? deriveConcertEventId(contactLists, nextIds)
          : current.eventId;
      return {
        ...current,
        contactListIds: [...nextIds],
        eventId: autoEventId,
      };
    });
  }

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
          <div className="communication-recipient-editor__header flex flex-wrap items-center justify-between gap-2">
            <h3>Recipients &amp; Delivery</h3>
            <div className="flex flex-wrap items-center gap-3">
              {isEventPromotion ? (
                <span className="text-xs text-[var(--color-text-muted)]">
                  Email · marketing communication
                </span>
              ) : (
                <label className="inline-flex items-center gap-2 text-xs text-[var(--color-text-muted)]">
                  <span className="sr-only">Delivery channel</span>
                  <select
                    aria-label="Delivery channel"
                    className="h-8 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-xs text-[var(--color-text)]"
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
                </label>
              )}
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
          </div>

          <div className="communication-recipient-editor__grid">
            <RecipientTypeField
              audience={audience}
              audienceOptions={audienceOptions}
              idPrefix={idPrefix}
              isTicketServiceNotice={isTicketServiceNotice}
              onSelectStandardMode={selectStandardMode}
              onToggleTarget={toggleTarget}
              standardMode={standardMode.mode}
              useRadioSelector={useRadioSelector}
            />

            {!useRadioSelector && isTicketBuyersSelected ? (
              <TicketBuyerModeField
                canSelectTicketServiceNotice={canSelectTicketServiceNotice}
                channel={channel}
                idPrefix={idPrefix}
                isTicketServiceNotice={isTicketServiceNotice}
                onUpdateAudience={onUpdateAudience}
                promotion={isEventPromotion}
              />
            ) : null}

            {useRadioSelector && standardMode.mode === "service_notice" ? (
              <TicketServiceNoticePanel
                audience={audience}
                events={events}
                idPrefix={idPrefix}
                nowMs={nowMs}
                onUpdateAudience={onUpdateAudience}
                timezone={timezone}
              />
            ) : (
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
            )}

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
                idPrefix={idPrefix}
                onToggleGlobalStatus={toggleGlobalStatus}
                onUpdateAudience={onUpdateAudience}
                rosterConfiguration={rosterConfiguration}
              />
            ) : null}

            {isContactsSelected ? (
              <ContactsAudienceSection
                audience={audience}
                contactLists={contactLists}
                idPrefix={idPrefix}
                nowMs={nowMs}
                onChangeSelectedListIds={handleContactListSelectionChange}
                onUpdateAudience={onUpdateAudience}
                showAutoEventContext={useRadioSelector}
              />
            ) : null}
          </div>

          <RecipientReachBadge
            channel={channel}
            reachState={reachState}
            ticketBuyerMode={audience.ticketBuyerMode}
          />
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
