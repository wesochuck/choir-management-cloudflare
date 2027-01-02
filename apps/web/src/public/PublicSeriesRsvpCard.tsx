import type { PublicRsvpSeries, PublicSeriesNight } from "@choir/contracts";
import { useState } from "react";

import { AuthApiError } from "../api/client";
import { submitPublicSeriesRsvp } from "../api/public";
import { getEventVenueDetails } from "../shared/venueDetails";

interface PublicSeriesRsvpCardProps {
  readonly onUpdated: (nextSeries: PublicRsvpSeries) => void;
  readonly profileName: string;
  readonly series: PublicRsvpSeries;
  readonly token: string;
}

type StatusTone = "danger" | "neutral" | "success" | "warning";

const pillClasses: Readonly<Record<StatusTone, string>> = {
  danger: "pill--danger",
  neutral: "pill--neutral",
  success: "pill--success",
  warning: "pill--warning",
};

const dotColors: Readonly<Record<StatusTone, string>> = {
  danger: "var(--color-danger)",
  neutral: "var(--color-text-muted)",
  success: "var(--color-success)",
  warning: "var(--color-warning)",
};

function rsvpTone(choice: string, open = true): StatusTone {
  if (choice === "Yes") return "success";
  if (choice === "No") return "danger";
  return open ? "warning" : "neutral";
}

function rsvpLabel(choice: string, open = true): string {
  if (choice === "Yes") return "Attending";
  if (choice === "No") return "Declined";
  return open ? "Pending" : "No response";
}

function formatShortDate(iso: string, timezone: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    timeZone: timezone,
    weekday: "short",
  });
}

function formatTime(iso: string, timezone: string): string {
  return new Date(iso).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
    timeZone: timezone,
    timeZoneName: "short",
  });
}

function formatCallTime(callTime: string): string {
  const trimmed = callTime.trim();
  const match = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
  if (!match?.[1] || !match[2]) return trimmed;
  const hours = Number.parseInt(match[1], 10);
  const hour12 = hours % 12 || 12;
  const amPm = hours >= 12 ? "PM" : "AM";
  return `${String(hour12)}:${match[2]} ${amPm}`;
}

function StatusPill({ choice, open = true }: { readonly choice: string; readonly open?: boolean }) {
  const tone = rsvpTone(choice, open);
  return (
    <span className={`pill inline-flex items-center gap-1.5 ${pillClasses[tone]}`}>
      <span
        aria-hidden="true"
        className="inline-block h-2 w-2 shrink-0 rounded-full"
        style={{ backgroundColor: dotColors[tone] }}
      />
      <span>{rsvpLabel(choice, open)}</span>
    </span>
  );
}

function PublicSeriesNightRow({
  choice,
  isOrigin,
  night,
  onSelect,
  showVenueInline,
  submitting,
}: {
  readonly choice: "No" | "Pending" | "Yes";
  readonly isOrigin: boolean;
  readonly night: PublicSeriesNight;
  readonly onSelect: (eventId: string, value: "No" | "Yes") => void;
  readonly showVenueInline: boolean;
  readonly submitting: boolean;
}) {
  const isOpen = night.canSubmit && !night.event.isCanceled;
  return (
    <li className="flex flex-col gap-2.5 p-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-col gap-0.5 min-w-0">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="text-sm font-semibold text-text">
            {formatShortDate(night.event.startsAt, night.event.timezone)}
          </span>
          {night.event.callTime ? (
            <span className="text-xs font-semibold" style={{ color: "var(--color-warning)" }}>
              Arrive {formatCallTime(night.event.callTime)}
            </span>
          ) : null}
          <span className="text-xs text-text-muted">
            Starts {formatTime(night.event.startsAt, night.event.timezone)}
          </span>
          {isOrigin ? <span className="pill pill--neutral">Linked night</span> : null}
        </div>
        <span className="text-xs text-text-muted">
          {night.event.title}
          {showVenueInline && night.event.venueName ? ` · ${night.event.venueName}` : ""}
        </span>
      </div>

      {isOpen ? (
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <StatusPill choice={choice} />
          <div className="inline-flex items-center gap-1" role="group">
            <button
              aria-pressed={choice === "Yes"}
              className={`button button--control-height ${choice === "Yes" ? "button--primary" : "button--secondary"}`}
              disabled={submitting}
              onClick={() => {
                onSelect(night.event.id, "Yes");
              }}
              type="button"
            >
              Attend
            </button>
            <button
              aria-pressed={choice === "No"}
              className={`button button--control-height ${choice === "No" ? "button--danger" : "button--secondary"}`}
              disabled={submitting}
              onClick={() => {
                onSelect(night.event.id, "No");
              }}
              type="button"
            >
              Decline
            </button>
          </div>
        </div>
      ) : (
        <span className="text-xs text-text-muted">
          {night.event.isCanceled ? "Canceled" : "RSVP closed"}
        </span>
      )}
    </li>
  );
}

function SeriesSubmittedView({
  onEdit,
  profileName,
  series,
}: {
  readonly onEdit: () => void;
  readonly profileName: string;
  readonly series: PublicRsvpSeries;
}) {
  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-col gap-1.5">
        <h1 className="m-0 text-hero leading-tight" id="rsvp-title">
          Responses Saved
        </h1>
        <p className="m-0 text-sm text-text-muted">
          Thank you, {profileName}. Your responses for {series.name} have been recorded.
        </p>
      </header>
      <ul className="m-0 list-none divide-y divide-border rounded-control border border-border bg-surface p-0">
        {series.nights.map((night) => (
          <li
            className="flex items-center justify-between gap-3 px-4 py-3 text-sm"
            key={night.event.id}
          >
            <p className="m-0 font-medium text-text">
              {formatShortDate(night.event.startsAt, night.event.timezone)} · {night.event.title}
            </p>
            <StatusPill choice={night.rsvp} open={night.canSubmit && !night.event.isCanceled} />
          </li>
        ))}
      </ul>
      <button className="button button--secondary w-full" onClick={onEdit} type="button">
        Update responses
      </button>
    </div>
  );
}

function derivePublicSeriesMeta(
  series: PublicRsvpSeries,
  selections: Readonly<Record<string, "No" | "Pending" | "Yes">>,
) {
  const openNights = series.nights.filter((night) => night.canSubmit && !night.event.isCanceled);
  const allOpen = openNights.length === series.nights.length;
  const allAttending =
    openNights.length > 0 && openNights.every((night) => selections[night.event.id] === "Yes");
  const allDeclined =
    openNights.length > 0 && openNights.every((night) => selections[night.event.id] === "No");
  const anyDeclined = openNights.some((night) => selections[night.event.id] === "No");
  const attendLabel = allAttending
    ? `✓ Attending all ${String(openNights.length)}`
    : allOpen
      ? `Attend all ${String(series.nights.length)}`
      : `Attend remaining ${String(openNights.length)}`;
  const declineLabel = allDeclined
    ? "✓ Declined all"
    : allOpen
      ? `Decline all ${String(series.nights.length)}`
      : `Decline remaining ${String(openNights.length)}`;
  const firstNight = series.nights[0];
  const sharedVenueName =
    firstNight && series.nights.every((n) => n.event.venueName === firstNight.event.venueName)
      ? firstNight.event.venueName
      : null;
  const sharedVenueDetails =
    sharedVenueName && firstNight ? getEventVenueDetails(firstNight.event) : null;
  return {
    allAttending,
    allDeclined,
    anyDeclined,
    attendLabel,
    declineLabel,
    openNights,
    sharedVenueDetails,
    sharedVenueName,
  };
}

export function PublicSeriesRsvpCard({
  onUpdated,
  profileName,
  series,
  token,
}: PublicSeriesRsvpCardProps) {
  const [selections, setSelections] = useState<Readonly<Record<string, "No" | "Pending" | "Yes">>>(
    () => {
      const initial: Record<string, "No" | "Pending" | "Yes"> = {};
      for (const night of series.nights) initial[night.event.id] = night.rsvp;
      return initial;
    },
  );
  const [declineNote, setDeclineNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const meta = derivePublicSeriesMeta(series, selections);
  const { allAttending, allDeclined, anyDeclined, attendLabel, declineLabel, openNights } = meta;
  const { sharedVenueDetails, sharedVenueName } = meta;
  const changedUpdates = openNights.flatMap((night) => {
    const choice = selections[night.event.id];
    if (choice !== "Yes" && choice !== "No") return [];
    const preservedNote =
      choice === "No"
        ? declineNote.trim()
          ? declineNote
          : night.rsvp === "No"
            ? (night.rsvpNote ?? "")
            : ""
        : "";
    return [{ eventId: night.event.id, rsvp: choice, rsvpNote: preservedNote }];
  });

  function setAllOpen(value: "No" | "Yes") {
    setSelections((prev) => {
      const next = { ...prev };
      for (const night of openNights) next[night.event.id] = value;
      return next;
    });
    setSubmitted(false);
    setError(null);
  }

  async function handleSubmit() {
    if (changedUpdates.length === 0) return;
    setSubmitting(true);
    setError(null);
    try {
      const response = await submitPublicSeriesRsvp(token, changedUpdates);
      const updatedByEvent = new Map(response.results.map((item) => [item.eventId, item]));
      const nextSeries: PublicRsvpSeries = {
        ...series,
        nights: series.nights.map((night) => {
          const result = updatedByEvent.get(night.event.id);
          return result?.status === "updated" && result.rsvp
            ? { ...night, rsvp: result.rsvp, rsvpNote: result.rsvpNote ?? "" }
            : night;
        }),
      };
      onUpdated(nextSeries);
      const skipped = response.results.filter((item) => item.status === "skipped");
      if (skipped.length > 0) {
        setError(
          `${String(skipped.length)} ${skipped.length === 1 ? "performance was" : "performances were"} skipped because the RSVP window closed or the event changed.`,
        );
        return;
      }
      setSubmitted(true);
    } catch (caught) {
      setError(
        caught instanceof AuthApiError
          ? caught.message
          : "Your responses could not be saved. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (submitted) {
    return (
      <SeriesSubmittedView
        onEdit={() => {
          setSubmitted(false);
        }}
        profileName={profileName}
        series={series}
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="m-0 text-hero leading-tight" id="rsvp-title">
            {series.name}
          </h1>
          <span className="pill pill--neutral">{String(series.nights.length)} performances</span>
        </div>
        <p className="m-0 text-sm text-text-muted">
          Responding for <strong>{profileName}</strong>
          {sharedVenueName ? ` · ${sharedVenueName}` : ""}
          {sharedVenueDetails?.googleMapsUrl ? (
            <>
              {" "}
              <a
                aria-label={`Get directions to ${sharedVenueName ?? "venue"} (opens in a new tab)`}
                className="font-medium text-primary hover:underline"
                href={sharedVenueDetails.googleMapsUrl}
                rel="noopener noreferrer"
                target="_blank"
              >
                Get directions ↗
              </a>
            </>
          ) : null}
        </p>
      </header>

      <p className="notice notice--info m-0 text-sm" role="status">
        No sign-in is required. This link includes all performances in this series so you can
        respond to every night in one step.
      </p>

      {openNights.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <button
            aria-pressed={allAttending}
            className="button button--primary button--control-height"
            disabled={submitting}
            onClick={() => {
              setAllOpen("Yes");
            }}
            style={
              allAttending
                ? { backgroundColor: "var(--color-success)", borderColor: "var(--color-success)" }
                : undefined
            }
            type="button"
          >
            {attendLabel}
          </button>
          <button
            aria-pressed={allDeclined}
            className={`button button--control-height ${allDeclined ? "button--danger" : "button--secondary"}`}
            disabled={submitting}
            onClick={() => {
              setAllOpen("No");
            }}
            type="button"
          >
            {declineLabel}
          </button>
        </div>
      ) : null}

      <ul className="m-0 list-none divide-y divide-border rounded-control border border-border bg-surface p-0">
        {series.nights.map((night) => (
          <PublicSeriesNightRow
            choice={selections[night.event.id] ?? night.rsvp}
            isOrigin={night.event.id === series.originEventId}
            key={night.event.id}
            night={night}
            onSelect={(eventId, value) => {
              setSelections((prev) => ({ ...prev, [eventId]: value }));
            }}
            showVenueInline={sharedVenueName === null}
            submitting={submitting}
          />
        ))}
      </ul>

      {anyDeclined ? (
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium text-text" htmlFor="series-decline-note">
            Optional note for declined night(s)
          </label>
          <textarea
            className="w-full"
            disabled={submitting}
            id="series-decline-note"
            maxLength={2000}
            onChange={(event) => {
              setDeclineNote(event.target.value);
            }}
            placeholder="Let your director know if there is a conflict."
            rows={2}
            value={declineNote}
          />
        </div>
      ) : null}

      {error ? (
        <p className="notice notice--error m-0" role="alert">
          {error}
        </p>
      ) : null}

      <button
        className="button button--primary w-full"
        disabled={submitting || changedUpdates.length === 0}
        onClick={() => {
          void handleSubmit();
        }}
        type="button"
      >
        {submitting ? "Saving responses…" : "Save responses"}
      </button>
    </div>
  );
}
