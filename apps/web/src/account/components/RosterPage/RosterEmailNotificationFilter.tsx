import { useEffect, useRef, useState } from "react";

import {
  ROSTER_EMAIL_NOTIFICATION_FILTERS,
  ROSTER_EMAIL_NOTIFICATION_GROUPS,
  getEmailNotificationFilterDef,
} from "./emailNotificationFilters";
import type { RosterEmailNotificationFilterId, RosterEmailNotificationFilterMode } from "./types";

export function RosterEmailNotificationFilter({
  counts,
  deliverableOnly,
  mode,
  onClear,
  onDeliverableOnlyChange,
  onModeChange,
  onToggle,
  selected,
  shownCount,
  totalCount,
}: {
  readonly counts: ReadonlyMap<RosterEmailNotificationFilterId, number>;
  readonly deliverableOnly: boolean;
  readonly mode: RosterEmailNotificationFilterMode;
  readonly onClear: () => void;
  readonly onDeliverableOnlyChange: (checked: boolean) => void;
  readonly onModeChange: (mode: RosterEmailNotificationFilterMode) => void;
  readonly onToggle: (id: RosterEmailNotificationFilterId) => void;
  readonly selected: readonly RosterEmailNotificationFilterId[];
  readonly shownCount: number;
  readonly totalCount: number;
}) {
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const summaryRef = useRef<HTMLElement>(null);
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    function closeWhenClickedAway(event: PointerEvent): void {
      const container = detailsRef.current;
      if (!container?.open || !(event.target instanceof Node) || container.contains(event.target)) {
        return;
      }
      container.open = false;
      setIsOpen(false);
    }

    function closeOnEscape(event: KeyboardEvent): void {
      if (event.key === "Escape" && detailsRef.current?.open) {
        detailsRef.current.open = false;
        setIsOpen(false);
        summaryRef.current?.focus();
      }
    }

    document.addEventListener("pointerdown", closeWhenClickedAway);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeWhenClickedAway);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, []);

  const hasActiveFilter = selected.length > 0 || deliverableOnly;
  const badgeText =
    selected.length === 0 && !deliverableOnly
      ? "All"
      : selected.length === 0 && deliverableOnly
        ? "Deliverable"
        : `${String(selected.length)} selected`;
  const panelSummary =
    selected.length === 0
      ? deliverableOnly
        ? "Deliverable only"
        : "All notifications"
      : `${String(selected.length)} selected (${mode.toUpperCase()})`;

  return (
    <details
      className={`roster-email-filter${hasActiveFilter ? " is-active" : ""}`}
      ref={detailsRef}
      onToggle={(event) => {
        setIsOpen(event.currentTarget.open);
      }}
    >
      <summary
        aria-expanded={isOpen}
        aria-label={`Email notifications filter: ${badgeText}`}
        className="roster-email-filter__summary"
        ref={summaryRef}
      >
        <span>Email notifications</span>
        <span className={`roster-email-filter__badge${hasActiveFilter ? " is-active" : ""}`}>
          {badgeText}
        </span>
      </summary>
      <div
        className="roster-email-filter__panel"
        onClick={(event) => {
          event.stopPropagation();
        }}
      >
        <div className="roster-email-filter__header">
          <strong>{panelSummary}</strong>
          <div
            aria-label="Notification match mode"
            className="roster-email-filter__mode"
            role="group"
          >
            <button
              aria-pressed={mode === "or"}
              className={mode === "or" ? "is-active" : undefined}
              type="button"
              onClick={() => {
                onModeChange("or");
              }}
            >
              OR
            </button>
            <button
              aria-pressed={mode === "and"}
              className={mode === "and" ? "is-active" : undefined}
              type="button"
              onClick={() => {
                onModeChange("and");
              }}
            >
              AND
            </button>
          </div>
        </div>

        <div className="roster-email-filter__groups">
          {ROSTER_EMAIL_NOTIFICATION_GROUPS.map((group) => (
            <div className="roster-email-filter__group" key={group.id}>
              <div className="roster-email-filter__group-label">{group.label}</div>
              <div className="roster-email-filter__options">
                {ROSTER_EMAIL_NOTIFICATION_FILTERS.filter((item) => item.group === group.id).map(
                  (filter) => {
                    const isSelected = selected.includes(filter.id);
                    const count = counts.get(filter.id) ?? 0;
                    return (
                      <button
                        aria-pressed={isSelected}
                        className={`roster-email-filter__pill roster-email-filter__pill--${filter.tone}${isSelected ? " is-selected" : ""}`}
                        key={filter.id}
                        type="button"
                        onClick={() => {
                          onToggle(filter.id);
                        }}
                      >
                        <span>{filter.label}</span>
                        <span className="roster-email-filter__pill-count">{count}</span>
                      </button>
                    );
                  },
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="roster-email-filter__deliverable">
          <label className="roster-email-filter__deliverable-label">
            <span className="roster-email-filter__deliverable-copy">
              <strong>Deliverable only</strong>
              <span>Exclude members who are Email blocked or Suppressed.</span>
            </span>
            <input
              checked={deliverableOnly}
              type="checkbox"
              onChange={(event) => {
                onDeliverableOnlyChange(event.target.checked);
              }}
            />
          </label>
        </div>

        <div className="roster-email-filter__footer">
          <span className="roster-email-filter__count-note">
            Showing {shownCount} of {totalCount} profiles
          </span>
          <div className="roster-email-filter__footer-actions">
            <button
              className="button button--secondary"
              disabled={!hasActiveFilter}
              type="button"
              onClick={onClear}
            >
              Clear
            </button>
            <button
              className="button button--primary"
              type="button"
              onClick={() => {
                if (detailsRef.current) {
                  detailsRef.current.open = false;
                  setIsOpen(false);
                  summaryRef.current?.focus();
                }
              }}
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </details>
  );
}

export function RosterEmailNotificationActiveChips({
  deliverableOnly,
  mode,
  onRemove,
  onRemoveDeliverableOnly,
  selected,
}: {
  readonly deliverableOnly: boolean;
  readonly mode: RosterEmailNotificationFilterMode;
  readonly onRemove: (id: RosterEmailNotificationFilterId) => void;
  readonly onRemoveDeliverableOnly: () => void;
  readonly selected: readonly RosterEmailNotificationFilterId[];
}) {
  if (selected.length === 0 && !deliverableOnly) return null;

  return (
    <div aria-label="Active email notification filters" className="roster-email-active-chips">
      <span className="roster-email-active-chips__label">Active email filter:</span>
      {selected.length > 1 ? (
        <span className="roster-email-active-chips__mode">Match: {mode.toUpperCase()}</span>
      ) : null}
      {selected.map((id) => {
        const def = getEmailNotificationFilterDef(id);
        if (!def) return null;
        return (
          <button
            aria-label={`Remove ${def.label} filter`}
            className="roster-email-active-chips__chip"
            key={id}
            type="button"
            onClick={() => {
              onRemove(id);
            }}
          >
            <span>{def.label}</span>
            <span aria-hidden="true">×</span>
          </button>
        );
      })}
      {deliverableOnly ? (
        <button
          aria-label="Remove Deliverable only filter"
          className="roster-email-active-chips__chip roster-email-active-chips__chip--deliverable"
          type="button"
          onClick={onRemoveDeliverableOnly}
        >
          <span>Deliverable only</span>
          <span aria-hidden="true">×</span>
        </button>
      ) : null}
    </div>
  );
}
