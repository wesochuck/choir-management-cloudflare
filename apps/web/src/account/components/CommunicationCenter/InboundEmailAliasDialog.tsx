import {
  inboundEmailAliasRsvpFilterSchema,
  type InboundEmailAlias,
  type InboundEmailAliasCreateRequest,
  type InboundEmailAliasGlobalStatus,
  type InboundEmailAliasKind,
  type InboundEmailAliasRsvpFilter,
  type InboundEmailAliasUpdateRequest,
  type OrganizationEvent,
  type OrganizationRosterConfiguration,
} from "@choir/contracts";
import {
  audienceFromInboundEmailAlias,
  formatInboundRsvpFilterLabel,
  getAssignableVoiceParts,
} from "@choir/domain";
import { Dialog } from "@choir/ui";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState, type SyntheticEvent } from "react";

import { previewOrganizationCommunicationReach } from "../../../api";

interface InboundEmailAliasDialogProps {
  readonly busy: boolean;
  readonly defaultEventId?: string | null | undefined;
  readonly editingAlias?: InboundEmailAlias | null | undefined;
  readonly error: string | null;
  readonly events: readonly OrganizationEvent[];
  readonly onClose: () => void;
  readonly onCreate: (input: InboundEmailAliasCreateRequest) => Promise<void>;
  readonly onUpdate: (aliasId: string, input: InboundEmailAliasUpdateRequest) => Promise<void>;
  readonly open: boolean;
  readonly rosterConfiguration: OrganizationRosterConfiguration | null;
}

const ALL_STATUSES: readonly {
  readonly label: string;
  readonly value: InboundEmailAliasGlobalStatus;
}[] = [
  { label: "Active", value: "Active" },
  { label: "On Break", value: "Idle" },
  { label: "Inactive", value: "Inactive" },
];

const RSVP_OPTIONS: readonly {
  readonly label: string;
  readonly value: InboundEmailAliasRsvpFilter;
}[] = [
  { label: "Attending (Yes)", value: "Yes" },
  { label: "Pending", value: "Pending" },
  { label: "Declined (No)", value: "No" },
  { label: "All RSVPs", value: "All" },
];

function suggestLabel(
  kind: InboundEmailAliasKind,
  event: OrganizationEvent | undefined,
  rsvpFilter: InboundEmailAliasRsvpFilter,
  voiceParts: readonly string[],
): string {
  if (kind === "event_rsvp" && event) {
    const rsvpPart = formatInboundRsvpFilterLabel(rsvpFilter).split(" ")[0] ?? rsvpFilter;
    return `${event.title} — ${rsvpPart}`.slice(0, 120);
  }
  if (voiceParts.length > 0) {
    return voiceParts.slice(0, 3).join(", ").slice(0, 120);
  }
  return "All Active Members";
}

function initialDraftValues(
  editingAlias: InboundEmailAlias | null,
  defaultEventId: string | null,
  activeEvents: readonly OrganizationEvent[],
) {
  const kind: InboundEmailAliasKind = editingAlias
    ? editingAlias.kind
    : defaultEventId || activeEvents.length > 0
      ? "event_rsvp"
      : "roster_group";
  const eventId = editingAlias
    ? (editingAlias.eventId ?? "")
    : (defaultEventId ?? activeEvents[0]?.id ?? "");
  const rsvpFilter: InboundEmailAliasRsvpFilter = editingAlias
    ? editingAlias.rsvpFilter
    : kind === "event_rsvp"
      ? "Yes"
      : "All";
  const globalStatuses: readonly InboundEmailAliasGlobalStatus[] = editingAlias
    ? editingAlias.globalStatuses
    : ["Active"];
  const voiceParts: readonly string[] = editingAlias ? editingAlias.voiceParts : [];
  return { eventId, globalStatuses, kind, rsvpFilter, voiceParts };
}

function EventRsvpFields({
  activeEvents,
  editing,
  eventId,
  onEventChange,
  onRsvpChange,
  rsvpFilter,
}: {
  readonly activeEvents: readonly OrganizationEvent[];
  readonly editing: boolean;
  readonly eventId: string;
  readonly onEventChange: (eventId: string) => void;
  readonly onRsvpChange: (filter: InboundEmailAliasRsvpFilter) => void;
  readonly rsvpFilter: InboundEmailAliasRsvpFilter;
}) {
  return (
    <>
      {!editing ? (
        <label className="field">
          <span>Event</span>
          <select
            onChange={(event) => {
              onEventChange(event.target.value);
            }}
            required
            value={eventId}
          >
            {activeEvents.length === 0 ? (
              <option value="">No active events available</option>
            ) : (
              activeEvents.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title} ({item.type})
                </option>
              ))
            )}
          </select>
        </label>
      ) : null}

      <label className="field">
        <span>RSVP status to include</span>
        <select
          onChange={(event) => {
            const parsed = inboundEmailAliasRsvpFilterSchema.safeParse(event.target.value);
            if (parsed.success) onRsvpChange(parsed.data);
          }}
          value={rsvpFilter}
        >
          {RSVP_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}

function AliasReachNotice({
  emailCount,
  loading,
}: {
  readonly emailCount: number | null;
  readonly loading: boolean;
}) {
  return (
    <div className="notice notice--info" role="status">
      {loading ? (
        <p>Checking current recipient count…</p>
      ) : emailCount !== null ? (
        <p>
          Currently matches{" "}
          <strong>
            {String(emailCount)} {emailCount === 1 ? "reachable email" : "reachable emails"}
          </strong>
          . Recipients are resolved live each time an email is sent to this address.
        </p>
      ) : (
        <p>Recipients are resolved live each time an administrator emails this address.</p>
      )}
    </div>
  );
}

function TargetGroupTypeField({
  kind,
  onSelectEvent,
  onSelectGroup,
}: {
  readonly kind: InboundEmailAliasKind;
  readonly onSelectEvent: () => void;
  readonly onSelectGroup: () => void;
}) {
  return (
    <div className="field">
      <span>Target group type</span>
      <div
        className="inbound-email-dialog-form__radio-group"
        role="radiogroup"
        aria-label="Target group type"
      >
        <button
          aria-checked={kind === "event_rsvp"}
          className={
            kind === "event_rsvp"
              ? "button button--primary button--sm"
              : "button button--secondary button--sm"
          }
          onClick={onSelectEvent}
          role="radio"
          type="button"
        >
          Event RSVP list
        </button>
        <button
          aria-checked={kind === "roster_group"}
          className={
            kind === "roster_group"
              ? "button button--primary button--sm"
              : "button button--secondary button--sm"
          }
          onClick={onSelectGroup}
          role="radio"
          type="button"
        >
          Roster group
        </button>
      </div>
    </div>
  );
}

function AliasFilterFieldsets({
  assignableParts,
  globalStatuses,
  onTogglePart,
  onToggleStatus,
  voiceParts,
}: {
  readonly assignableParts: readonly { readonly fullName?: string; readonly label: string }[];
  readonly globalStatuses: readonly InboundEmailAliasGlobalStatus[];
  readonly onTogglePart: (partLabel: string) => void;
  readonly onToggleStatus: (status: InboundEmailAliasGlobalStatus) => void;
  readonly voiceParts: readonly string[];
}) {
  return (
    <>
      <fieldset className="inbound-email-dialog-form__fieldset">
        <legend>Roster status</legend>
        <div className="inbound-email-dialog-form__checkbox-list">
          {ALL_STATUSES.map((status) => (
            <label className="checkbox-row" key={status.value}>
              <input
                checked={globalStatuses.includes(status.value)}
                onChange={() => {
                  onToggleStatus(status.value);
                }}
                type="checkbox"
              />
              <span>{status.label}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {assignableParts.length > 0 ? (
        <fieldset className="inbound-email-dialog-form__fieldset">
          <legend>Filter by part (leave all unchecked for everyone)</legend>
          <div className="inbound-email-dialog-form__checkbox-list">
            {assignableParts.map((part) => (
              <label className="checkbox-row" key={part.label}>
                <input
                  checked={voiceParts.includes(part.label)}
                  onChange={() => {
                    onTogglePart(part.label);
                  }}
                  type="checkbox"
                />
                <span>{part.fullName ?? part.label}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
    </>
  );
}

function isAliasDialogDirty(input: {
  readonly editingAlias: InboundEmailAlias | null;
  readonly effectiveLabel: string;
  readonly globalStatuses: readonly InboundEmailAliasGlobalStatus[];
  readonly rsvpFilter: InboundEmailAliasRsvpFilter;
  readonly voiceParts: readonly string[];
}): boolean {
  if (!input.editingAlias) return input.effectiveLabel.trim().length > 0;
  return (
    input.effectiveLabel.trim() !== input.editingAlias.label ||
    input.rsvpFilter !== input.editingAlias.rsvpFilter ||
    JSON.stringify(input.globalStatuses) !== JSON.stringify(input.editingAlias.globalStatuses) ||
    JSON.stringify(input.voiceParts) !== JSON.stringify(input.editingAlias.voiceParts)
  );
}

function submitLabel(busy: boolean, editing: boolean): string {
  if (busy) return "Saving…";
  return editing ? "Save changes" : "Create email-in address";
}

function buildPreviewAudience(input: {
  readonly eventId: string;
  readonly globalStatuses: readonly InboundEmailAliasGlobalStatus[];
  readonly kind: InboundEmailAliasKind;
  readonly rsvpFilter: InboundEmailAliasRsvpFilter;
  readonly voiceParts: readonly string[];
}) {
  return audienceFromInboundEmailAlias({
    eventId: input.kind === "event_rsvp" && input.eventId ? input.eventId : null,
    globalStatuses: input.globalStatuses.length > 0 ? input.globalStatuses : ["Active"],
    kind: input.kind,
    rsvpFilter: input.kind === "event_rsvp" ? input.rsvpFilter : "All",
    voiceParts: input.voiceParts,
  });
}

function isAliasDialogSubmittable(input: {
  readonly busy: boolean;
  readonly editing: boolean;
  readonly eventId: string;
  readonly globalStatuses: readonly InboundEmailAliasGlobalStatus[];
  readonly kind: InboundEmailAliasKind;
  readonly label: string;
}): boolean {
  if (input.busy || input.label.trim().length === 0 || input.globalStatuses.length === 0) {
    return false;
  }
  return input.editing || input.kind === "roster_group" || input.eventId.length > 0;
}

function InboundEmailAliasDialogBody({
  activeEvents,
  busy,
  defaultEventId,
  editingAlias,
  error,
  onClose,
  onCreate,
  onUpdate,
  open,
  rosterConfiguration,
}: {
  readonly activeEvents: readonly OrganizationEvent[];
  readonly busy: boolean;
  readonly defaultEventId: string | null;
  readonly editingAlias: InboundEmailAlias | null;
  readonly error: string | null;
  readonly onClose: () => void;
  readonly onCreate: (input: InboundEmailAliasCreateRequest) => Promise<void>;
  readonly onUpdate: (aliasId: string, input: InboundEmailAliasUpdateRequest) => Promise<void>;
  readonly open: boolean;
  readonly rosterConfiguration: OrganizationRosterConfiguration | null;
}) {
  const initial = initialDraftValues(editingAlias, defaultEventId, activeEvents);
  const assignableParts = useMemo(
    () =>
      rosterConfiguration
        ? getAssignableVoiceParts(rosterConfiguration.sections, rosterConfiguration.voiceParts)
        : [],
    [rosterConfiguration],
  );

  const [kind, setKind] = useState<InboundEmailAliasKind>(initial.kind);
  const [eventId, setEventId] = useState<string>(initial.eventId);
  const [rsvpFilter, setRsvpFilter] = useState<InboundEmailAliasRsvpFilter>(initial.rsvpFilter);
  const [globalStatuses, setGlobalStatuses] = useState<readonly InboundEmailAliasGlobalStatus[]>(
    initial.globalStatuses,
  );
  const [voiceParts, setVoiceParts] = useState<readonly string[]>(initial.voiceParts);
  const [customLabel, setCustomLabel] = useState<string | null>(editingAlias?.label ?? null);

  const selectedEvent = useMemo(
    () => activeEvents.find((item) => item.id === eventId),
    [activeEvents, eventId],
  );
  const effectiveLabel = customLabel ?? suggestLabel(kind, selectedEvent, rsvpFilter, voiceParts);

  const previewAudience = useMemo(
    () => buildPreviewAudience({ eventId, globalStatuses, kind, rsvpFilter, voiceParts }),
    [eventId, globalStatuses, kind, rsvpFilter, voiceParts],
  );

  const canPreview =
    open && globalStatuses.length > 0 && (kind === "roster_group" || eventId.length > 0);
  const reachQuery = useQuery({
    enabled: canPreview,
    queryFn: ({ signal }) =>
      previewOrganizationCommunicationReach(
        { audience: previewAudience, channel: "Email" },
        signal,
      ),
    queryKey: ["organization", "communications", "inbound-alias-preview", previewAudience] as const,
  });

  const dirty = useMemo(
    () =>
      isAliasDialogDirty({
        editingAlias,
        effectiveLabel,
        globalStatuses,
        rsvpFilter,
        voiceParts,
      }),
    [editingAlias, effectiveLabel, globalStatuses, rsvpFilter, voiceParts],
  );

  const canSubmit = isAliasDialogSubmittable({
    busy,
    editing: Boolean(editingAlias),
    eventId,
    globalStatuses,
    kind,
    label: effectiveLabel,
  });

  function toggleStatus(status: InboundEmailAliasGlobalStatus) {
    setGlobalStatuses((current) => {
      if (current.includes(status)) {
        return current.length > 1 ? current.filter((item) => item !== status) : current;
      }
      return [...current, status];
    });
  }

  function toggleVoicePart(partName: string) {
    setVoiceParts((current) =>
      current.includes(partName)
        ? current.filter((item) => item !== partName)
        : [...current, partName],
    );
  }

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedLabel = effectiveLabel.trim();
    if (!trimmedLabel || globalStatuses.length === 0) return;
    if (editingAlias) {
      await onUpdate(editingAlias.id, {
        globalStatuses: [...globalStatuses],
        label: trimmedLabel,
        ...(editingAlias.kind === "event_rsvp" ? { rsvpFilter } : {}),
        voiceParts: [...voiceParts],
      });
      return;
    }
    if (kind === "event_rsvp" && !eventId) return;
    await onCreate({
      enabled: true,
      eventId: kind === "event_rsvp" ? eventId : null,
      globalStatuses: [...globalStatuses],
      kind,
      label: trimmedLabel,
      rsvpFilter: kind === "event_rsvp" ? rsvpFilter : "All",
      voiceParts: [...voiceParts],
    });
  }

  return (
    <Dialog
      dirty={dirty}
      footer={
        <>
          <button
            className="button button--secondary"
            disabled={busy}
            onClick={onClose}
            type="button"
          >
            Cancel
          </button>
          <button
            className="button button--primary"
            disabled={!canSubmit}
            form="inbound-email-alias-form"
            type="submit"
          >
            {submitLabel(busy, Boolean(editingAlias))}
          </button>
        </>
      }
      onClose={onClose}
      open={open}
      title={editingAlias ? "Edit email-in address" : "Create email-in address"}
    >
      <form
        className="inbound-email-dialog-form"
        id="inbound-email-alias-form"
        onSubmit={(event) => void handleSubmit(event)}
      >
        {error ? (
          <p className="notice notice--error" role="alert">
            {error}
          </p>
        ) : null}

        {!editingAlias ? (
          <TargetGroupTypeField
            kind={kind}
            onSelectEvent={() => {
              setKind("event_rsvp");
              setRsvpFilter("Yes");
              if (!eventId && activeEvents[0]) setEventId(activeEvents[0].id);
            }}
            onSelectGroup={() => {
              setKind("roster_group");
              setRsvpFilter("All");
            }}
          />
        ) : null}

        {kind === "event_rsvp" ? (
          <EventRsvpFields
            activeEvents={activeEvents}
            editing={Boolean(editingAlias)}
            eventId={eventId}
            onEventChange={setEventId}
            onRsvpChange={setRsvpFilter}
            rsvpFilter={rsvpFilter}
          />
        ) : null}

        <label className="field">
          <span>Label</span>
          <input
            maxLength={120}
            onChange={(event) => {
              setCustomLabel(event.target.value);
            }}
            placeholder="e.g. Winter Concert — Attending"
            required
            value={effectiveLabel}
          />
        </label>

        <AliasFilterFieldsets
          assignableParts={assignableParts}
          globalStatuses={globalStatuses}
          onTogglePart={toggleVoicePart}
          onToggleStatus={toggleStatus}
          voiceParts={voiceParts}
        />

        <AliasReachNotice
          emailCount={reachQuery.data?.email ?? null}
          loading={reachQuery.isLoading}
        />
      </form>
    </Dialog>
  );
}

export function InboundEmailAliasDialog({
  busy,
  defaultEventId = null,
  editingAlias = null,
  error,
  events,
  onClose,
  onCreate,
  onUpdate,
  open,
  rosterConfiguration,
}: InboundEmailAliasDialogProps) {
  const activeEvents = useMemo(() => events.filter((event) => !event.isCanceled), [events]);
  const resetKey = `${open ? "open" : "closed"}-${editingAlias?.id ?? "new"}-${defaultEventId ?? ""}`;
  return (
    <InboundEmailAliasDialogBody
      activeEvents={activeEvents}
      busy={busy}
      defaultEventId={defaultEventId}
      editingAlias={editingAlias}
      error={error}
      key={resetKey}
      onClose={onClose}
      onCreate={onCreate}
      onUpdate={onUpdate}
      open={open}
      rosterConfiguration={rosterConfiguration}
    />
  );
}
