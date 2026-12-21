import type { OrganizationEvent } from "@choir/contracts";
import { DropdownMenu } from "@choir/ui";
import { Headphones } from "lucide-react";
import { useState } from "react";

import { AppLink } from "../AuthenticatedShell/navigation";
import type { SetListManagerModel } from "./hooks";
import { displayEvent, formatPracticePlayerExpiration } from "./utils";

function MenuChevronIcon() {
  return (
    <svg
      aria-hidden="true"
      fill="none"
      height="14"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      viewBox="0 0 24 24"
      width="14"
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function EditEventIcon() {
  return (
    <svg
      aria-hidden="true"
      fill="none"
      height="14"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      viewBox="0 0 24 24"
      width="14"
    >
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
}

interface MenuItem {
  readonly disabled?: boolean;
  readonly id: string;
  readonly label: string;
  readonly onSelect: () => void;
}

function SetListHeaderStatus({
  busy,
  dirty,
  error,
  hasSelectedEvent,
  linkStatus,
  linkStatusError,
  message,
  practicePlayerUnavailableReason,
}: {
  readonly busy: boolean;
  readonly dirty: boolean;
  readonly error: string | null;
  readonly hasSelectedEvent: boolean;
  readonly linkStatus: SetListManagerModel["linkStatus"];
  readonly linkStatusError: string | null;
  readonly message: string | null;
  readonly practicePlayerUnavailableReason: string | undefined;
}) {
  const [expirationHintDismissed, setExpirationHintDismissed] = useState(false);

  return (
    <div className="set-list-header-status">
      <div aria-live="polite" className="set-list-save-status">
        {error ? (
          <p
            className="set-list-save-status__message set-list-save-status__message--error"
            role="alert"
          >
            {error}
          </p>
        ) : message ? (
          <p
            className="set-list-save-status__message set-list-save-status__message--success"
            role="status"
          >
            {message}
          </p>
        ) : hasSelectedEvent ? (
          <span className="field-help set-list-save-status__idle">
            {busy
              ? "Saving automatically…"
              : dirty
                ? "Changes save automatically."
                : "All changes saved."}
          </span>
        ) : null}
      </div>

      {hasSelectedEvent ? (
        <div className="set-list-header-status__right">
          {practicePlayerUnavailableReason || linkStatusError ? (
            <span className="field-help set-list-player-help">
              {practicePlayerUnavailableReason ?? linkStatusError}
            </span>
          ) : linkStatus?.expiresAt ? (
            <span
              className="set-list-player-expiration"
              tabIndex={0}
              aria-describedby="set-list-player-expiration-detail"
              data-dismissed={expirationHintDismissed}
              onFocus={() => {
                setExpirationHintDismissed(false);
              }}
              onMouseEnter={() => {
                setExpirationHintDismissed(false);
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape") setExpirationHintDismissed(true);
              }}
            >
              {formatPracticePlayerExpiration(linkStatus, undefined, "date")}
              <span
                className="set-list-player-expiration__detail"
                id="set-list-player-expiration-detail"
                role="tooltip"
              >
                {formatPracticePlayerExpiration(linkStatus)}
              </span>
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function SetListHeaderCard({
  approved,
  busy,
  canSharePracticePlayer,
  dirty,
  editEventHref,
  error,
  linkStatus,
  linkStatusError,
  message,
  moreMenuItems,
  navigate,
  onOpenPrintDialog,
  onSelectEvent,
  onToggleApproved,
  performances,
  performerLabelPlural,
  practicePlayerUnavailableReason,
  selectedEvent,
  selectedEventId,
  shareMenuItems,
  timezone,
}: {
  readonly approved: boolean;
  readonly busy: boolean;
  readonly canSharePracticePlayer: boolean;
  readonly dirty: boolean;
  readonly editEventHref: string | null;
  readonly error: string | null;
  readonly linkStatus: SetListManagerModel["linkStatus"];
  readonly linkStatusError: string | null;
  readonly message: string | null;
  readonly moreMenuItems: readonly MenuItem[];
  readonly navigate?: ((href: string) => void) | undefined;
  readonly onOpenPrintDialog: () => void;
  readonly onSelectEvent: (eventId: string) => void;
  readonly onToggleApproved: () => void;
  readonly performances: readonly OrganizationEvent[];
  readonly performerLabelPlural: string;
  readonly practicePlayerUnavailableReason: string | undefined;
  readonly selectedEvent: OrganizationEvent | null;
  readonly selectedEventId: string;
  readonly shareMenuItems: readonly MenuItem[];
  readonly timezone: string;
}) {
  return (
    <div className="set-list-header-card">
      <div className="set-list-header-row">
        <div className="set-list-header-identity">
          <label className="set-list-event-picker">
            <span className="sr-only">Select event</span>
            <select
              disabled={busy}
              value={selectedEventId}
              onChange={(event) => {
                onSelectEvent(event.target.value);
              }}
            >
              {!selectedEvent ? <option value="">Choose a Performance…</option> : null}
              {performances.map((performance) => (
                <option
                  key={performance.id}
                  title={displayEvent(performance, timezone)}
                  value={performance.id}
                >
                  {displayEvent(performance, timezone)}
                </option>
              ))}
            </select>
          </label>
          {selectedEvent && editEventHref ? (
            <AppLink
              className="button button--secondary button--control-height set-list-edit-event-link"
              href={editEventHref}
              onNavigate={
                navigate ??
                ((href) => {
                  window.location.assign(href);
                })
              }
            >
              <EditEventIcon />
              <span>Edit event</span>
            </AppLink>
          ) : null}
          {selectedEvent ? (
            <button
              aria-checked={approved}
              className={
                approved
                  ? "set-list-approval-pill set-list-approval-pill--approved"
                  : "set-list-approval-pill set-list-approval-pill--draft"
              }
              disabled={busy}
              onClick={onToggleApproved}
              role="switch"
              type="button"
            >
              <span aria-hidden="true" className="set-list-approval-switch">
                <span className="set-list-approval-switch__thumb" />
              </span>
              <span>
                {approved
                  ? `Approved for ${performerLabelPlural.toLowerCase()}`
                  : `Draft (hidden from ${performerLabelPlural.toLowerCase()})`}
              </span>
            </button>
          ) : null}
        </div>

        {selectedEvent ? (
          <div className="set-list-header-actions" aria-label="Set-list tools">
            <DropdownMenu
              accessibleLabel="Share practice player"
              items={[...shareMenuItems]}
              trigger={
                <button
                  className={`button ${
                    canSharePracticePlayer ? "button--primary" : "button--secondary"
                  } button--control-height set-list-menu-trigger`}
                  title={practicePlayerUnavailableReason}
                  type="button"
                >
                  <Headphones aria-hidden="true" size={14} strokeWidth={2} />
                  Share Player
                  <MenuChevronIcon />
                </button>
              }
            />
            <button
              className="button button--secondary button--control-height"
              onClick={onOpenPrintDialog}
              type="button"
            >
              Print &amp; Copy
            </button>
            <DropdownMenu
              accessibleLabel="More set-list actions"
              items={[...moreMenuItems]}
              trigger={
                <button
                  className="button button--secondary button--control-height set-list-menu-trigger"
                  type="button"
                >
                  More
                  <MenuChevronIcon />
                </button>
              }
            />
          </div>
        ) : null}
      </div>

      <SetListHeaderStatus
        busy={busy}
        dirty={dirty}
        error={error}
        hasSelectedEvent={Boolean(selectedEvent)}
        linkStatus={linkStatus}
        linkStatusError={linkStatusError}
        message={message}
        practicePlayerUnavailableReason={practicePlayerUnavailableReason}
      />
    </div>
  );
}
