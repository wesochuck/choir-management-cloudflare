import type { OrganizationEvent } from "@choir/contracts";
import { formatSetListDuration } from "@choir/domain";
import { NumberInput } from "@choir/ui";

import type { PublicPlayerLinkStatus } from "../../../api/player";
import {
  formatPracticePlayerExpiration,
  printTimeOnly,
  type SetListLibraryCoverage,
  type setListRecordingCoverage,
} from "./utils";

function TimingMiniDonut({
  defaultTransitionDuration,
  estimatedRuntime,
  intermissionsDuration,
  scheduledSeconds,
  songsDuration,
}: {
  readonly defaultTransitionDuration: number;
  readonly estimatedRuntime: number;
  readonly intermissionsDuration: number;
  readonly scheduledSeconds: number;
  readonly songsDuration: number;
}) {
  const radius = 22;
  const circumference = 2 * Math.PI * radius;
  const denom = Math.max(scheduledSeconds, estimatedRuntime, 0);
  const overSeconds = scheduledSeconds > 0 ? Math.max(0, estimatedRuntime - scheduledSeconds) : 0;

  const segments = [
    {
      className: "set-list-donut__seg--songs",
      label: "Songs",
      value: songsDuration,
    },
    {
      className: "set-list-donut__seg--custom",
      label: "Custom",
      value: intermissionsDuration,
    },
    {
      className: "set-list-donut__seg--transitions",
      label: "Transitions",
      value: defaultTransitionDuration,
    },
    {
      className: "set-list-donut__seg--over",
      label: "Over",
      value: overSeconds,
    },
  ].filter((seg) => seg.value > 0);

  const summary =
    denom === 0
      ? "No runtime scheduled yet"
      : segments.map((s) => `${s.label} ${formatSetListDuration(s.value)}`).join(", ");

  let offset = 0;
  return (
    <svg
      aria-label={`Timing breakdown: ${summary}`}
      className="set-list-donut"
      height="56"
      role="img"
      viewBox="0 0 56 56"
      width="56"
    >
      <title>{summary}</title>
      <circle
        className="set-list-donut__track"
        cx="28"
        cy="28"
        fill="none"
        r={radius}
        strokeWidth="8"
      />
      {denom > 0
        ? segments.map((seg) => {
            const length = (seg.value / denom) * circumference;
            const dashOffset = -offset;
            offset += length;
            return (
              <circle
                className={`set-list-donut__seg ${seg.className}`}
                cx="28"
                cy="28"
                fill="none"
                key={seg.label}
                r={radius}
                strokeDasharray={`${String(length)} ${String(circumference)}`}
                strokeDashoffset={String(dashOffset)}
                strokeWidth="8"
              />
            );
          })
        : null}
    </svg>
  );
}

function RuntimeBudgetBar({
  defaultTransitionDuration,
  estimatedRuntime,
  intermissionsDuration,
  scheduledSeconds,
  songsDuration,
}: {
  readonly defaultTransitionDuration: number;
  readonly estimatedRuntime: number;
  readonly intermissionsDuration: number;
  readonly scheduledSeconds: number;
  readonly songsDuration: number;
}) {
  const denom = Math.max(scheduledSeconds, estimatedRuntime, 1);
  const overSeconds = Math.max(0, estimatedRuntime - scheduledSeconds);
  return (
    <div
      aria-label="Runtime breakdown against scheduled duration"
      className="set-list-budget-bar"
      role="img"
    >
      {songsDuration > 0 ? (
        <span
          className="set-list-budget-bar__seg set-list-budget-bar__seg--songs"
          style={{ width: `${String((songsDuration / denom) * 100)}%` }}
          title={`Songs ${formatSetListDuration(songsDuration)}`}
        />
      ) : null}
      {intermissionsDuration > 0 ? (
        <span
          className="set-list-budget-bar__seg set-list-budget-bar__seg--custom"
          style={{ width: `${String((intermissionsDuration / denom) * 100)}%` }}
          title={`Custom entries ${formatSetListDuration(intermissionsDuration)}`}
        />
      ) : null}
      {defaultTransitionDuration > 0 ? (
        <span
          className="set-list-budget-bar__seg set-list-budget-bar__seg--transitions"
          style={{ width: `${String((defaultTransitionDuration / denom) * 100)}%` }}
          title={`Between songs ${formatSetListDuration(defaultTransitionDuration)}`}
        />
      ) : null}
      {overSeconds > 0 ? (
        <span
          className="set-list-budget-bar__seg set-list-budget-bar__seg--over"
          style={{ width: `${String((overSeconds / denom) * 100)}%` }}
          title={`Over by ${formatSetListDuration(overSeconds)}`}
        />
      ) : null}
    </div>
  );
}

// eslint-disable-next-line complexity -- renders timing budget, inline transition pacing, and clickable readiness states.
export function SetListSummaryPanel({
  approved,
  busy = false,
  coverage,
  defaultTransitionCount,
  defaultTransitionDuration,
  defaultTransitionSeconds,
  estimatedRuntime,
  filterMissingActive = false,
  filterUnlinkedActive = false,
  intermissionsDuration,
  itemsCount,
  libraryCoverage,
  linkStatus,
  missingDurationCustomCount,
  onToggleApproved,
  onToggleFilterMissing,
  onToggleFilterUnlinked,
  onTransitionSecondsChange,
  performerLabelPlural = "Singers",
  quickCueCount,
  selectedEvent,
  songsDuration,
  timezone,
}: {
  readonly approved?: boolean | undefined;
  readonly busy?: boolean | undefined;
  readonly coverage: ReturnType<typeof setListRecordingCoverage>;
  readonly defaultTransitionCount: number;
  readonly defaultTransitionDuration: number;
  readonly defaultTransitionSeconds: number;
  readonly estimatedRuntime: number;
  readonly filterMissingActive?: boolean | undefined;
  readonly filterUnlinkedActive?: boolean | undefined;
  readonly intermissionsDuration: number;
  readonly itemsCount: number;
  readonly libraryCoverage?: SetListLibraryCoverage | undefined;
  readonly linkStatus?: PublicPlayerLinkStatus | null | undefined;
  readonly missingDurationCustomCount: number;
  readonly onToggleApproved?: (() => void) | undefined;
  readonly onToggleFilterMissing?: (() => void) | undefined;
  readonly onToggleFilterUnlinked?: (() => void) | undefined;
  readonly onTransitionSecondsChange?: ((seconds: number) => void) | undefined;
  readonly performerLabelPlural?: string | undefined;
  readonly quickCueCount: number;
  readonly selectedEvent: OrganizationEvent;
  readonly songsDuration: number;
  readonly timezone?: string | undefined;
}) {
  const scheduledSeconds = selectedEvent.durationMinutes ? selectedEvent.durationMinutes * 60 : 0;
  const remainingSeconds = scheduledSeconds > 0 ? scheduledSeconds - estimatedRuntime : 0;
  const isOver = scheduledSeconds > 0 && remainingSeconds < 0;
  const isTight = scheduledSeconds > 0 && !isOver && remainingSeconds < 300;
  const budgetPillClass = isOver
    ? "set-list-budget-pill set-list-budget-pill--over"
    : isTight
      ? "set-list-budget-pill set-list-budget-pill--warn"
      : "set-list-budget-pill set-list-budget-pill--ok";
  const unlinkedCount = libraryCoverage?.unlinkedOrMissingCount ?? 0;

  return (
    <aside className="set-list-rail" aria-label="Set list timing and readiness">
      <section className="set-list-rail__card" aria-label="Set list timing">
        <div className="set-list-rail__top">
          <div className="set-list-rail__top-text">
            <div className="set-list-rail__head">
              <h3>Timing</h3>
              {scheduledSeconds > 0 ? (
                <span className={budgetPillClass}>
                  {isOver
                    ? `Over by ${formatSetListDuration(Math.abs(remainingSeconds))}`
                    : `${formatSetListDuration(remainingSeconds)} left`}
                </span>
              ) : null}
            </div>

            <div className="set-list-rail__hero">
              <div className="set-list-rail__runtime-line">
                <strong className="set-list-rail__runtime">
                  {formatSetListDuration(estimatedRuntime)}
                </strong>
                {scheduledSeconds > 0 ? (
                  <span className="set-list-rail__scheduled">
                    / {formatSetListDuration(scheduledSeconds)}
                  </span>
                ) : null}
              </div>
              {selectedEvent.startsAt && estimatedRuntime > 0 ? (
                <p className="set-list-rail__range">
                  {printTimeOnly(selectedEvent.startsAt, timezone)} →{" "}
                  {printTimeOnly(
                    new Date(
                      new Date(selectedEvent.startsAt).getTime() + estimatedRuntime * 1000,
                    ).toISOString(),
                    timezone,
                  )}{" "}
                  est. end
                </p>
              ) : null}
            </div>
          </div>

          <TimingMiniDonut
            defaultTransitionDuration={defaultTransitionDuration}
            estimatedRuntime={estimatedRuntime}
            intermissionsDuration={intermissionsDuration}
            scheduledSeconds={scheduledSeconds}
            songsDuration={songsDuration}
          />
        </div>

        {scheduledSeconds > 0 ? (
          <RuntimeBudgetBar
            defaultTransitionDuration={defaultTransitionDuration}
            estimatedRuntime={estimatedRuntime}
            intermissionsDuration={intermissionsDuration}
            scheduledSeconds={scheduledSeconds}
            songsDuration={songsDuration}
          />
        ) : null}

        <dl className="set-list-rail__legend">
          <div>
            <dt>
              <span
                aria-hidden="true"
                className="set-list-rail__swatch set-list-rail__swatch--songs"
              />
              Songs
            </dt>
            <dd>{formatSetListDuration(songsDuration)}</dd>
          </div>
          <div>
            <dt>
              <span
                aria-hidden="true"
                className="set-list-rail__swatch set-list-rail__swatch--custom"
              />
              Custom
            </dt>
            <dd>{formatSetListDuration(intermissionsDuration)}</dd>
          </div>
          {defaultTransitionDuration > 0 || defaultTransitionSeconds > 0 ? (
            <div>
              <dt>
                <span
                  aria-hidden="true"
                  className="set-list-rail__swatch set-list-rail__swatch--transitions"
                />
                Transitions
              </dt>
              <dd>{formatSetListDuration(defaultTransitionDuration)}</dd>
            </div>
          ) : null}
          {scheduledSeconds > 0 ? (
            <div className={isOver ? "set-list-summary__overage" : undefined}>
              <dt>
                <span
                  aria-hidden="true"
                  className={`set-list-rail__swatch ${isOver ? "set-list-rail__swatch--over" : "set-list-rail__swatch--buffer"}`}
                />
                {isOver ? "Over" : "Buffer"}
              </dt>
              <dd>{formatSetListDuration(Math.abs(remainingSeconds))}</dd>
            </div>
          ) : null}
        </dl>

        {onTransitionSecondsChange ? (
          <div className="set-list-rail__pacing">
            <div className="set-list-rail__pacing-row">
              <label className="set-list-field-label" htmlFor="set-list-transition-seconds">
                Between songs
              </label>
              <div className="set-list-inline-control">
                <NumberInput
                  aria-describedby="set-list-transition-help"
                  disabled={busy}
                  id="set-list-transition-seconds"
                  max={3600}
                  min={0}
                  value={defaultTransitionSeconds}
                  onChange={(event) => {
                    const parsed = Number.parseInt(event.target.value, 10);
                    onTransitionSecondsChange(Number.isNaN(parsed) ? 0 : parsed);
                  }}
                />
                <span className="set-list-unit">sec</span>
              </div>
            </div>
            <p className="field-help set-list-rail__pacing-help" id="set-list-transition-help">
              {defaultTransitionCount} transition{defaultTransitionCount === 1 ? "" : "s"} ×{" "}
              {defaultTransitionSeconds} sec · skips works &amp; custom.
            </p>
          </div>
        ) : null}
      </section>

      <section className="set-list-rail__card" aria-label="Set list summary">
        <div className="set-list-rail__head">
          <h3>Readiness</h3>
          <span className="set-list-rail__count">
            {itemsCount} item{itemsCount === 1 ? "" : "s"}
            {quickCueCount > 0
              ? ` · ${String(quickCueCount)} cue${quickCueCount === 1 ? "" : "s"}`
              : ""}
          </span>
        </div>
        <ul className="set-list-readiness">
          {approved !== undefined ? (
            <li>
              <button
                className="set-list-readiness__item set-list-readiness__item--interactive"
                disabled={busy || !onToggleApproved}
                onClick={onToggleApproved}
                type="button"
              >
                <span
                  aria-hidden="true"
                  className={
                    approved
                      ? "set-list-readiness__icon set-list-readiness__icon--ok"
                      : "set-list-readiness__icon set-list-readiness__icon--warn"
                  }
                >
                  {approved ? "✓" : "!"}
                </span>
                <span className="set-list-readiness__text">
                  {approved
                    ? `Approved for ${performerLabelPlural.toLowerCase()}`
                    : `Draft — hidden from ${performerLabelPlural.toLowerCase()}`}
                </span>
                <span className="set-list-readiness__cta">Toggle</span>
              </button>
            </li>
          ) : null}
          <li>
            {coverage.songsMissingRecording > 0 && onToggleFilterMissing ? (
              <button
                aria-pressed={filterMissingActive}
                className="set-list-readiness__item set-list-readiness__item--interactive"
                onClick={onToggleFilterMissing}
                type="button"
              >
                <span
                  aria-hidden="true"
                  className="set-list-readiness__icon set-list-readiness__icon--warn"
                >
                  !
                </span>
                <span className="set-list-readiness__text">
                  {coverage.songsWithRecording}/{coverage.songCount} recorded ·{" "}
                  {coverage.songsMissingRecording} missing
                </span>
                <span className="set-list-readiness__cta set-list-readiness__cta--warn">
                  {filterMissingActive ? "Show all" : "Filter"}
                </span>
              </button>
            ) : (
              <div className="set-list-readiness__item">
                <span
                  aria-hidden="true"
                  className={
                    coverage.songsMissingRecording > 0
                      ? "set-list-readiness__icon set-list-readiness__icon--warn"
                      : "set-list-readiness__icon set-list-readiness__icon--ok"
                  }
                >
                  {coverage.songsMissingRecording > 0 ? "!" : "✓"}
                </span>
                <span className="set-list-readiness__text">
                  {coverage.songsWithRecording}/{coverage.songCount} recorded
                  {coverage.songsMissingRecording > 0
                    ? ` · ${String(coverage.songsMissingRecording)} missing`
                    : ""}
                </span>
              </div>
            )}
          </li>
          <li>
            {unlinkedCount > 0 && onToggleFilterUnlinked ? (
              <button
                aria-pressed={filterUnlinkedActive}
                className="set-list-readiness__item set-list-readiness__item--interactive"
                onClick={onToggleFilterUnlinked}
                type="button"
              >
                <span
                  aria-hidden="true"
                  className="set-list-readiness__icon set-list-readiness__icon--warn"
                >
                  !
                </span>
                <span className="set-list-readiness__text">
                  {[
                    libraryCoverage && libraryCoverage.unlinkedCount > 0
                      ? `${String(libraryCoverage.unlinkedCount)} not in library`
                      : null,
                    libraryCoverage && libraryCoverage.missingLibraryCount > 0
                      ? `${String(libraryCoverage.missingLibraryCount)} missing from library`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                <span className="set-list-readiness__cta set-list-readiness__cta--warn">
                  {filterUnlinkedActive ? "Show all" : "Filter"}
                </span>
              </button>
            ) : (
              <div className="set-list-readiness__item">
                <span
                  aria-hidden="true"
                  className="set-list-readiness__icon set-list-readiness__icon--ok"
                >
                  ✓
                </span>
                <span className="set-list-readiness__text">All songs linked to library</span>
              </div>
            )}
          </li>
          {linkStatus?.expiresAt ? (
            <li className="set-list-readiness__item">
              <span
                aria-hidden="true"
                className={
                  linkStatus.status === "expired"
                    ? "set-list-readiness__icon set-list-readiness__icon--warn"
                    : "set-list-readiness__icon set-list-readiness__icon--ok"
                }
              >
                {linkStatus.status === "expired" ? "!" : "✓"}
              </span>
              <span className="set-list-readiness__text">
                {linkStatus.status === "expired" ? "Player link expired" : "Player link active"}
              </span>
              <span className="set-list-readiness__meta">
                {formatPracticePlayerExpiration(linkStatus, undefined, "date").replace(
                  /^Link expires\s+/i,
                  "",
                )}
              </span>
            </li>
          ) : null}
        </ul>
      </section>

      {missingDurationCustomCount > 0 ? (
        <p className="notice notice--warning set-list-duration-warning" role="status">
          <strong>
            {missingDurationCustomCount === 1
              ? "1 Custom entry has no duration and is not included in the estimated runtime."
              : `${String(missingDurationCustomCount)} Custom entries have no duration and are not included in the estimated runtime.`}
          </strong>
        </p>
      ) : null}
    </aside>
  );
}
