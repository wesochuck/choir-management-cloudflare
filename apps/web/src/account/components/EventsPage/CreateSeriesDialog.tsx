import type { OrganizationVenue } from "@choir/contracts";
import { zonedLocalDateTimeToUtc } from "@choir/domain";
import { Dialog, DialogClose } from "@choir/ui";
import { useState } from "react";

import { AuthApiError } from "../../../api/client";
import { createPerformanceSeries } from "../../../api/events";

interface SeriesNightDraft {
  readonly callTime: string;
  readonly localDateTime: string;
  readonly title: string;
}

interface CreateSeriesDialogProps {
  readonly onClose: () => void;
  readonly onCreated: (seriesName: string) => void;
  readonly open: boolean;
  readonly timezone: string;
  readonly venues: readonly OrganizationVenue[];
}

function addOneDayLocal(localDateTime: string): string {
  const datePart = localDateTime.slice(0, 10);
  const timePart = localDateTime.slice(11, 16) || "19:30";
  const parsed = new Date(`${datePart}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return localDateTime;
  parsed.setUTCDate(parsed.getUTCDate() + 1);
  return `${parsed.toISOString().slice(0, 10)}T${timePart}`;
}

function formatNightSuffix(localDateTime: string, index: number): string {
  const datePart = localDateTime.slice(0, 10);
  const parsed = new Date(`${datePart}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return `Night ${String(index + 1)}`;
  return parsed.toLocaleDateString(undefined, { timeZone: "UTC", weekday: "short" });
}

export function CreateSeriesDialog({
  onClose,
  onCreated,
  open,
  timezone,
  venues,
}: CreateSeriesDialogProps) {
  const [seriesName, setSeriesName] = useState("");
  const [venueId, setVenueId] = useState(venues[0]?.id ?? "");
  const [rsvpDeadlineDate, setRsvpDeadlineDate] = useState("");
  const [durationMinutes, setDurationMinutes] = useState("90");
  const [defaultCallTime, setDefaultCallTime] = useState("18:30");
  const [details, setDetails] = useState("");
  const [nights, setNights] = useState<readonly SeriesNightDraft[]>([
    { callTime: "18:30", localDateTime: "", title: "" },
    { callTime: "18:30", localDateTime: "", title: "" },
  ]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dirty =
    seriesName.trim() !== "" ||
    rsvpDeadlineDate !== "" ||
    details.trim() !== "" ||
    nights.some((night) => night.localDateTime !== "" || night.title !== "");

  function addNight() {
    const last = nights[nights.length - 1];
    const nextLocal = last?.localDateTime ? addOneDayLocal(last.localDateTime) : "";
    setNights((current) => [
      ...current,
      { callTime: defaultCallTime, localDateTime: nextLocal, title: "" },
    ]);
  }

  async function handleSubmit() {
    if (!seriesName.trim()) {
      setError("Enter a series name.");
      return;
    }
    if (!venueId) {
      setError("Select a venue for the series.");
      return;
    }
    if (!rsvpDeadlineDate) {
      setError("Select an RSVP deadline date.");
      return;
    }
    const convertedNights: {
      callTime: string;
      startsAt: string;
      title: string;
    }[] = [];
    for (let index = 0; index < nights.length; index++) {
      const night = nights[index];
      if (!night?.localDateTime) {
        setError(`Enter a date and start time for night ${String(index + 1)}.`);
        return;
      }
      const startsAt = zonedLocalDateTimeToUtc(night.localDateTime, timezone);
      if (!startsAt) {
        setError(`Invalid date/time for night ${String(index + 1)}.`);
        return;
      }
      convertedNights.push({
        callTime: night.callTime || defaultCallTime,
        startsAt,
        title:
          night.title.trim() ||
          `${seriesName.trim()} (${formatNightSuffix(night.localDateTime, index)})`,
      });
    }
    setBusy(true);
    setError(null);
    try {
      const parsedDuration = Number.parseInt(durationMinutes, 10);
      await createPerformanceSeries({
        details,
        durationMinutes:
          Number.isFinite(parsedDuration) && parsedDuration > 0 ? parsedDuration : null,
        exemptFromDonationsProcessing: false,
        exemptFromRsvpProcessing: false,
        location: "",
        performances: convertedNights,
        rsvpDeadlineDate,
        rsvpFollowUpLeadHours: null,
        rsvpFollowUpMode: "inherit",
        seriesName: seriesName.trim(),
        venueId,
      });
      onCreated(seriesName.trim());
    } catch (caught) {
      setError(
        caught instanceof AuthApiError
          ? caught.message
          : "The performance series could not be created.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      dirty={dirty}
      footer={
        <>
          <DialogClose asChild>
            <button className="button button--secondary" disabled={busy} type="button">
              Cancel
            </button>
          </DialogClose>
          <button
            className="button button--primary"
            disabled={busy || nights.length < 2}
            onClick={() => {
              void handleSubmit();
            }}
            type="button"
          >
            {busy ? "Creating…" : `Create ${String(nights.length)} performances`}
          </button>
        </>
      }
      onClose={onClose}
      open={open}
      title="New performance series"
    >
      <div className="flex flex-col gap-4">
        <p className="notice notice--info m-0 text-xs" role="status">
          Use a performance series for a <strong>multi-night run of the same concert</strong> (for
          example, Thu–Sat). For an entire season of different concerts, keep them as separate
          performances or use <strong>Seasons</strong>.
        </p>
        <div className="field">
          <label htmlFor="series-name">Series name *</label>
          <input
            id="series-name"
            onChange={(event) => {
              setSeriesName(event.target.value);
            }}
            placeholder="e.g. Ham & Eggs 2027"
            type="text"
            value={seriesName}
          />
        </div>

        <div className="form-grid">
          <div className="field">
            <label htmlFor="series-venue">Venue *</label>
            <select
              id="series-venue"
              onChange={(event) => {
                setVenueId(event.target.value);
              }}
              value={venueId}
            >
              <option value="">Select a venue…</option>
              {venues.map((venue) => (
                <option key={venue.id} value={venue.id}>
                  {venue.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="series-rsvp-deadline">RSVP deadline *</label>
            <input
              id="series-rsvp-deadline"
              onChange={(event) => {
                setRsvpDeadlineDate(event.target.value);
              }}
              type="date"
              value={rsvpDeadlineDate}
            />
          </div>
          <div className="field">
            <label htmlFor="series-call-time">Default call time</label>
            <input
              id="series-call-time"
              onChange={(event) => {
                setDefaultCallTime(event.target.value);
              }}
              type="time"
              value={defaultCallTime}
            />
          </div>
          <div className="field">
            <label htmlFor="series-duration">Duration (minutes)</label>
            <input
              id="series-duration"
              min={1}
              onChange={(event) => {
                setDurationMinutes(event.target.value);
              }}
              type="number"
              value={durationMinutes}
            />
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <strong className="text-sm">Performance dates</strong>
            <button
              className="button button--secondary button--control-height"
              disabled={busy || nights.length >= 20}
              onClick={addNight}
              type="button"
            >
              + Add another date
            </button>
          </div>
          {nights.map((night, index) => (
            <div className="flex flex-wrap items-end gap-2" key={index}>
              <div className="field flex-1 min-w-44">
                <label htmlFor={`series-night-start-${String(index)}`}>
                  Night {String(index + 1)} start *
                </label>
                <input
                  id={`series-night-start-${String(index)}`}
                  onChange={(event) => {
                    const value = event.target.value;
                    setNights((current) =>
                      current.map((entry, idx) =>
                        idx === index ? { ...entry, localDateTime: value } : entry,
                      ),
                    );
                  }}
                  type="datetime-local"
                  value={night.localDateTime}
                />
              </div>
              <div className="field w-32">
                <label htmlFor={`series-night-call-${String(index)}`}>Call time</label>
                <input
                  id={`series-night-call-${String(index)}`}
                  onChange={(event) => {
                    const value = event.target.value;
                    setNights((current) =>
                      current.map((entry, idx) =>
                        idx === index ? { ...entry, callTime: value } : entry,
                      ),
                    );
                  }}
                  type="time"
                  value={night.callTime}
                />
              </div>
              <div className="field flex-1 min-w-40">
                <label htmlFor={`series-night-title-${String(index)}`}>Title (optional)</label>
                <input
                  id={`series-night-title-${String(index)}`}
                  onChange={(event) => {
                    const value = event.target.value;
                    setNights((current) =>
                      current.map((entry, idx) =>
                        idx === index ? { ...entry, title: value } : entry,
                      ),
                    );
                  }}
                  placeholder={
                    seriesName.trim()
                      ? `${seriesName.trim()} (${formatNightSuffix(night.localDateTime, index)})`
                      : "Auto-generated from series name"
                  }
                  type="text"
                  value={night.title}
                />
              </div>
              {nights.length > 2 ? (
                <button
                  className="button button--secondary button--control-height"
                  disabled={busy}
                  onClick={() => {
                    setNights((current) => current.filter((_, idx) => idx !== index));
                  }}
                  type="button"
                >
                  Remove
                </button>
              ) : null}
            </div>
          ))}
        </div>

        <div className="field">
          <label htmlFor="series-details">Shared internal details</label>
          <textarea
            id="series-details"
            maxLength={100000}
            onChange={(event) => {
              setDetails(event.target.value);
            }}
            rows={2}
            value={details}
          />
        </div>

        {error ? (
          <p className="notice notice--error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}
