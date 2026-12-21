import { UnusualTimeInput } from "../../../shared/UnusualTimeInput";
import type { OrganizationEvent, OrganizationVenue } from "@choir/contracts";
import { Dialog } from "@choir/ui";
import { useMemo, useState } from "react";
import { createOrganizationVenue, listOrganizationVenues } from "../../../api/events";

import {
  computeBulkRehearsalPreview,
  DAYS_OF_WEEK,
  formatBulkRehearsalDate,
  formatBulkRehearsalDateInput,
  localDayOfWeek,
  MAX_BULK_REHEARSALS,
  type BulkRehearsalMode,
  type BulkRehearsalPreview,
} from "./utils";
import { ensureTbdVenue, findTbdVenue } from "./tbdVenue";

function BulkRehearsalSchedulePreview({
  dayOfWeek,
  performanceTitle,
  preview,
  rehearsalTitle,
  timezone,
}: {
  readonly dayOfWeek: string;
  readonly performanceTitle: string | undefined;
  readonly preview: BulkRehearsalPreview;
  readonly rehearsalTitle: string;
  readonly timezone: string | undefined;
}) {
  if (preview.status === "ready" && timezone) {
    const weekdayName = DAYS_OF_WEEK[Number.parseInt(dayOfWeek, 10)] ?? "matching day";
    const trimmedTitle = rehearsalTitle.trim();
    return (
      <div
        aria-live="polite"
        className="flex flex-col gap-1 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface-raised)]/40 px-3.5 py-2.5 text-sm"
        role="status"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <span>
            <span className="text-[var(--color-text-muted)]">First rehearsal: </span>
            <strong className="font-semibold text-[var(--color-text)]">
              {formatBulkRehearsalDate(preview.firstDate, timezone)}
            </strong>
          </span>
          {preview.count > 1 ? (
            <span>
              <span className="text-[var(--color-text-muted)]">Last: </span>
              <strong className="font-semibold text-[var(--color-text)]">
                {formatBulkRehearsalDate(preview.lastDate, timezone)}
              </strong>
            </span>
          ) : null}
        </div>
        <p className="m-0 text-[var(--color-text-muted)]">
          {String(preview.count)} weekly {preview.count === 1 ? "rehearsal" : "rehearsals"}
          {trimmedTitle ? ` named “${trimmedTitle}”` : ""} leading up to{" "}
          {performanceTitle ?? "the performance"}.
          {preview.shiftedFromStart
            ? ` Starts on the first ${weekdayName} on or after your selected start date.`
            : ""}
        </p>
      </div>
    );
  }
  if (preview.status !== "ready") {
    return (
      <p
        aria-live="polite"
        className={`m-0 text-sm ${
          preview.status === "invalid"
            ? "text-[var(--color-danger-text)]"
            : "text-[var(--color-text-muted)]"
        }`}
        role="status"
      >
        {preview.message}
      </p>
    );
  }
  return null;
}

export function BulkRehearsalDialog({
  busy,
  count,
  dayOfWeek,
  error,
  mode,
  onClose,
  onSubmit,
  onVenueCreated,
  open,
  performanceId,
  performances,
  rehearsalTime,
  setCount,
  setDayOfWeek,
  setMode,
  setPerformanceId,
  setRehearsalTime,
  setStartDate,
  setTitle,
  setVenueId,
  startDate,
  timezone,
  title,
  venueId,
  venues,
}: {
  readonly busy: boolean;
  readonly count: string;
  readonly dayOfWeek: string;
  readonly error: string | null;
  readonly mode: BulkRehearsalMode;
  readonly onClose: () => void;
  readonly onSubmit: () => void;
  readonly onVenueCreated?: ((venue: OrganizationVenue) => void) | undefined;
  readonly open: boolean;
  readonly performanceId: string;
  readonly performances: readonly OrganizationEvent[];
  readonly rehearsalTime: string;
  readonly setCount: (value: string) => void;
  readonly setDayOfWeek: (value: string) => void;
  readonly setMode: (value: BulkRehearsalMode) => void;
  readonly setPerformanceId: (value: string) => void;
  readonly setRehearsalTime: (value: string) => void;
  readonly setStartDate: (value: string) => void;
  readonly setTitle: (value: string) => void;
  readonly setVenueId: (value: string) => void;
  readonly startDate: string;
  readonly timezone?: string | undefined;
  readonly title: string;
  readonly venueId: string;
  readonly venues: readonly OrganizationVenue[];
}) {
  const [tbdBusy, setTbdBusy] = useState(false);
  const [tbdError, setTbdError] = useState<string | null>(null);
  const existingTbd = findTbdVenue(venues);
  const selectedPerformance = useMemo(
    () => performances.find((candidate) => candidate.id === performanceId),
    [performanceId, performances],
  );
  const preview = useMemo(
    () =>
      computeBulkRehearsalPreview({
        count,
        dayOfWeek,
        mode,
        performance: selectedPerformance,
        rehearsalTime,
        startDate,
        timezone,
      }),
    [count, dayOfWeek, mode, rehearsalTime, selectedPerformance, startDate, timezone],
  );
  const performanceDateMax =
    selectedPerformance && timezone
      ? formatBulkRehearsalDateInput(selectedPerformance.startsAt, timezone)
      : "";

  function handleModeChange(nextMode: BulkRehearsalMode): void {
    if (nextMode === mode) return;
    if (preview.status === "ready" && timezone) {
      if (nextMode === "start-date") {
        setStartDate(formatBulkRehearsalDateInput(preview.firstDate, timezone));
      } else {
        setCount(String(preview.count));
      }
    }
    setMode(nextMode);
  }

  async function handleEnsureTbd(): Promise<void> {
    if (tbdBusy || busy) return;
    setTbdBusy(true);
    setTbdError(null);
    try {
      const venue = await ensureTbdVenue({
        createVenue: (name, address) => createOrganizationVenue(name, address),
        listVenues: () => listOrganizationVenues(),
        venues,
      });
      setVenueId(venue.id);
      if (onVenueCreated) onVenueCreated(venue);
    } catch {
      setTbdError(
        "The shared TBD venue could not be created. Check your connection and try again.",
      );
    } finally {
      setTbdBusy(false);
    }
  }

  return (
    <Dialog
      description="Quickly generate a series of weekly rehearsals leading up to a performance."
      onClose={onClose}
      open={open}
      title="Bulk add rehearsals"
    >
      <form
        className="form-stack bulk-rehearsal-form"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        {error ? (
          <p className="notice notice--error" id="bulk-rehearsal-error" role="alert">
            {error}
          </p>
        ) : null}
        <label className="field">
          Target performance
          <select
            aria-describedby={error ? "bulk-rehearsal-error" : undefined}
            aria-invalid={Boolean(error)}
            required
            value={performanceId}
            onChange={(event) => {
              const nextPerformanceId = event.target.value;
              const previousDefault = selectedPerformance
                ? `${selectedPerformance.title} rehearsal`
                : "";
              const nextPerformance = performances.find(
                (candidate) => candidate.id === nextPerformanceId,
              );
              setPerformanceId(nextPerformanceId);
              if (!title.trim() || title === previousDefault) {
                setTitle(nextPerformance ? `${nextPerformance.title} rehearsal` : "");
              }
            }}
          >
            <option value="">Select performance…</option>
            {performances.map((performance) => (
              <option key={performance.id} value={performance.id}>
                {performance.title} ·{" "}
                {new Date(performance.startsAt).toLocaleDateString(
                  undefined,
                  timezone ? { timeZone: timezone } : undefined,
                )}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Rehearsal title *
          <input
            placeholder="e.g., Ham & Eggs 2027 rehearsal"
            required
            type="text"
            value={title}
            onChange={(event) => {
              setTitle(event.target.value);
            }}
          />
        </label>
        <div className="field">
          <label htmlFor="bulk-rehearsal-venue">Rehearsal venue *</label>
          <select
            id="bulk-rehearsal-venue"
            required
            value={venueId}
            onChange={(event) => {
              setVenueId(event.target.value);
              setTbdError(null);
            }}
          >
            <option disabled value="">
              Select a venue…
            </option>
            {venues.map((venue) => (
              <option key={venue.id} value={venue.id}>
                {venue.name}
              </option>
            ))}
          </select>
          {!venueId ? (
            <div className="event-editor-tbd">
              <div className="event-editor-tbd__text">
                <strong>Location not yet confirmed?</strong>
                <p>Select an existing TBD venue, or create a shared TBD venue with no address.</p>
              </div>
              <button
                className="button button--secondary button--small"
                disabled={tbdBusy || busy}
                onClick={() => {
                  void handleEnsureTbd();
                }}
                type="button"
              >
                {tbdBusy ? "Working…" : "Create or select TBD"}
              </button>
            </div>
          ) : null}
          {existingTbd && !venueId ? (
            <p className="field-help">
              Prefer to pick manually? Choose “{existingTbd.name}” in the venue list.
            </p>
          ) : null}
          {tbdError ? (
            <p className="notice notice--error" role="alert">
              {tbdError}
            </p>
          ) : null}
        </div>
        <fieldset className="m-0 border-0 p-0">
          <legend className="mb-1.5 text-sm font-medium text-[var(--color-text)]">
            Schedule by
          </legend>
          <div className="flex flex-wrap gap-5">
            <label className="choice-field">
              <input
                checked={mode === "count"}
                name="bulk-rehearsal-mode"
                onChange={() => {
                  handleModeChange("count");
                }}
                type="radio"
                value="count"
              />
              <span>Number of rehearsals</span>
            </label>
            <label className="choice-field">
              <input
                checked={mode === "start-date"}
                name="bulk-rehearsal-mode"
                onChange={() => {
                  handleModeChange("start-date");
                }}
                type="radio"
                value="start-date"
              />
              <span>Start date</span>
            </label>
          </div>
        </fieldset>
        <div className="bulk-rehearsal-form__split">
          {mode === "count" ? (
            <label className="field">
              Count
              <input
                min={1}
                max={MAX_BULK_REHEARSALS}
                required
                type="number"
                value={count}
                onChange={(event) => {
                  setCount(event.target.value);
                }}
              />
            </label>
          ) : (
            <label className="field">
              First rehearsal date
              <input
                max={performanceDateMax || undefined}
                required
                type="date"
                value={startDate}
                onChange={(event) => {
                  const nextDate = event.target.value;
                  setStartDate(nextDate);
                  if (!dayOfWeek && nextDate) {
                    const inferredDay = localDayOfWeek(nextDate);
                    if (inferredDay !== null) setDayOfWeek(String(inferredDay));
                  }
                }}
              />
            </label>
          )}
          <label className="field">
            Time
            <UnusualTimeInput
              required
              type="time"
              value={rehearsalTime}
              onChange={(event) => {
                setRehearsalTime(event.target.value);
              }}
            />
          </label>
        </div>
        <label className="field">
          Day of week
          <select
            required
            value={dayOfWeek}
            onChange={(event) => {
              setDayOfWeek(event.target.value);
            }}
          >
            <option value="">Choose a day of the week…</option>
            {DAYS_OF_WEEK.map((day, index) => (
              <option key={day} value={String(index)}>
                {day}
              </option>
            ))}
          </select>
        </label>
        <BulkRehearsalSchedulePreview
          dayOfWeek={dayOfWeek}
          performanceTitle={selectedPerformance?.title}
          preview={preview}
          rehearsalTitle={title}
          timezone={timezone}
        />
        <div className="dialog__actions">
          <button
            className="button button--secondary"
            disabled={busy}
            onClick={onClose}
            type="button"
          >
            Cancel
          </button>
          <button aria-busy={busy} className="button button--primary" disabled={busy} type="submit">
            {busy ? "Generating…" : "Generate rehearsals"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
