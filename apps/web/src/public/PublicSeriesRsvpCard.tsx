import type { PublicRsvpSeries } from "@choir/contracts";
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
  const minutes = match[2];
  const hour12 = hours % 12 || 12;
  const amPm = hours >= 12 ? "PM" : "AM";
  return `${String(hour12)}:${minutes} ${amPm}`;
}

function StatusDot({ tone }: { readonly tone: "danger" | "success" | "warning" }) {
  const color =
    tone === "success"
      ? "var(--color-success)"
      : tone === "danger"
        ? "var(--color-danger)"
        : "var(--color-warning)";
  return (
    <span
      aria-hidden="true"
      className="inline-block h-2 w-2 shrink-0 rounded-full"
      style={{ backgroundColor: color }}
    />
  );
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
      for (const night of series.nights) {
        initial[night.event.id] = night.rsvp;
      }
      return initial;
    },
  );
  const [declineNote, setDeclineNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const openNights = series.nights.filter((night) => night.canSubmit && !night.event.isCanceled);
  const allOpen = openNights.length === series.nights.length;
  const allAttending =
    openNights.length > 0 && openNights.every((night) => selections[night.event.id] === "Yes");
  const allDeclined =
    openNights.length > 0 && openNights.every((night) => selections[night.event.id] === "No");
  const anyDeclined = openNights.some((night) => selections[night.event.id] === "No");
  const changedUpdates = openNights.flatMap((night) => {
    const choice = selections[night.event.id];
    if (choice !== "Yes" && choice !== "No") return [];
    return [
      { eventId: night.event.id, rsvp: choice, rsvpNote: choice === "No" ? declineNote : "" },
    ];
  });

  const firstNight = series.nights[0];
  const sharedVenueName =
    firstNight && series.nights.every((n) => n.event.venueName === firstNight.event.venueName)
      ? firstNight.event.venueName
      : null;
  const sharedVenueDetails =
    sharedVenueName && firstNight ? getEventVenueDetails(firstNight.event) : null;

  function setAllOpen(value: "No" | "Yes") {
    setSelections((prev) => {
      const next = { ...prev };
      for (const night of openNights) {
        next[night.event.id] = value;
      }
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
          if (result?.status === "updated" && result.rsvp) {
            return { ...night, rsvp: result.rsvp, rsvpNote: result.rsvpNote ?? "" };
          }
          return night;
        }),
      };
      onUpdated(nextSeries);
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
              <div>
                <p className="m-0 font-medium text-text">
                  {formatShortDate(night.event.startsAt, night.event.timezone)} ·{" "}
                  {night.event.title}
                </p>
              </div>
              <span
                className={
                  night.rsvp === "Yes"
                    ? "pill pill--success"
                    : night.rsvp === "No"
                      ? "pill pill--danger"
                      : "pill pill--warning"
                }
              >
                {night.rsvp === "Yes" ? "Attending" : night.rsvp === "No" ? "Declined" : "Pending"}
              </span>
            </li>
          ))}
        </ul>
        <button
          className="button button--secondary w-full"
          onClick={() => {
            setSubmitted(false);
          }}
          type="button"
        >
          Update responses
        </button>
      </div>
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
                ? {
                    backgroundColor: "var(--color-success)",
                    borderColor: "var(--color-success)",
                  }
                : undefined
            }
            type="button"
          >
            {allAttending
              ? `✓ Attending all ${String(openNights.length)}`
              : allOpen
                ? `Attend all ${String(series.nights.length)}`
                : `Attend remaining ${String(openNights.length)}`}
          </button>
          <button
            aria-pressed={allDeclined}
            className={`button button--control-height ${
              allDeclined ? "button--danger" : "button--secondary"
            }`}
            disabled={submitting}
            onClick={() => {
              setAllOpen("No");
            }}
            type="button"
          >
            {allDeclined
              ? "✓ Declined all"
              : allOpen
                ? `Decline all ${String(series.nights.length)}`
                : `Decline remaining ${String(openNights.length)}`}
          </button>
        </div>
      ) : null}

      <ul className="m-0 list-none divide-y divide-border rounded-control border border-border bg-surface p-0">
        {series.nights.map((night) => {
          const isOpen = night.canSubmit && !night.event.isCanceled;
          const choice = selections[night.event.id] ?? night.rsvp;
          const isOrigin = night.event.id === series.originEventId;
          const tone = choice === "Yes" ? "success" : choice === "No" ? "danger" : "warning";
          const label = choice === "Yes" ? "Attending" : choice === "No" ? "Declined" : "Pending";
          return (
            <li
              className="flex flex-col gap-2.5 p-3 sm:flex-row sm:items-center sm:justify-between"
              key={night.event.id}
            >
              <div className="flex flex-col gap-0.5 min-w-0">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <span className="text-sm font-semibold text-text">
                    {formatShortDate(night.event.startsAt, night.event.timezone)}
                  </span>
                  {night.event.callTime ? (
                    <span
                      className="text-xs font-semibold"
                      style={{ color: "var(--color-warning)" }}
                    >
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
                  {sharedVenueName === null && night.event.venueName
                    ? ` · ${night.event.venueName}`
                    : ""}
                </span>
              </div>

              {isOpen ? (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <span
                    className={`pill inline-flex items-center gap-1.5 ${
                      tone === "success"
                        ? "pill--success"
                        : tone === "danger"
                          ? "pill--danger"
                          : "pill--warning"
                    }`}
                  >
                    <StatusDot tone={tone} />
                    <span>{label}</span>
                  </span>
                  <div className="inline-flex items-center gap-1" role="group">
                    <button
                      aria-pressed={choice === "Yes"}
                      className={`button button--control-height ${
                        choice === "Yes" ? "button--primary" : "button--secondary"
                      }`}
                      disabled={submitting}
                      onClick={() => {
                        setSelections((prev) => ({ ...prev, [night.event.id]: "Yes" }));
                      }}
                      type="button"
                    >
                      Attend
                    </button>
                    <button
                      aria-pressed={choice === "No"}
                      className={`button button--control-height ${
                        choice === "No" ? "button--danger" : "button--secondary"
                      }`}
                      disabled={submitting}
                      onClick={() => {
                        setSelections((prev) => ({ ...prev, [night.event.id]: "No" }));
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
        })}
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
