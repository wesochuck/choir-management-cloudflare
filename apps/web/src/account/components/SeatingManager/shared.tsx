import {
  accessibleSeatingRequestLabel,
  SeatingAttendanceContext,
  describeSeatingAttendanceWarning,
} from "./attendanceContext";
import { AccessibleSeatingMarker } from "./AccessibleSeatingMarker";
import { AttendanceWarningBadge } from "./AttendanceWarningBadge";
import type {
  OrganizationProfile,
  OrganizationRosterConfiguration,
  SeatingConfiguration,
  SeatingFormation,
} from "@choir/contracts";
import { useDraggable } from "@dnd-kit/core";
import { Dialog, DialogClose, Tooltip } from "@choir/ui";
import { useContext, useRef, useState, type DragEvent } from "react";
import { updateOrganizationSeatingConfiguration } from "../../../api/organization";
import { useOrganizationTerminology } from "../../organizationTerminologyContext";
import { normalizeFormationOrder, formationOrderOptions, moveFormationOrderItem } from "./utils";
import type { ConfirmState } from "./types";

export function ConfirmDialog({
  state,
  onClose,
  busy = false,
}: {
  readonly onClose: () => void;
  readonly state: ConfirmState | null;
  readonly busy?: boolean;
}) {
  const confirmedRef = useRef(false);
  const targetSeatKey = state?.seatKey;

  if (!state) return null;
  return (
    <Dialog
      description="This action cannot be undone."
      onClose={() => {
        if (!busy) onClose();
      }}
      onCloseAutoFocus={(event) => {
        if (confirmedRef.current) {
          event.preventDefault();
          confirmedRef.current = false;
          const target =
            (targetSeatKey
              ? document.querySelector<HTMLElement>(`[data-seat-key="${targetSeatKey}"]`)
              : null) ?? document.querySelector<HTMLElement>(".seating-editor-canvas");
          target?.focus();
        }
      }}
      open
      title={state.title}
      variant="confirmation"
    >
      <div className="form-stack">
        <p>{state.message}</p>
        <div className="dialog__actions">
          <DialogClose asChild>
            <button className="button button--secondary" disabled={busy} type="button">
              Cancel
            </button>
          </DialogClose>
          <button
            className="button button--danger"
            disabled={busy}
            onClick={() => {
              confirmedRef.current = true;
              void state.onConfirm();
            }}
            type="button"
          >
            {state.confirmLabel}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

function formationOrderItemClassName(options: {
  readonly isDragging: boolean;
  readonly isDropAfter: boolean;
  readonly isDropBefore: boolean;
  readonly isUnknown: boolean;
}): string {
  const classes = ["formation-order-item"];
  if (options.isDragging) classes.push("formation-order-item--dragging");
  if (options.isDropBefore) classes.push("formation-order-item--drop-before");
  if (options.isDropAfter) classes.push("formation-order-item--drop-after");
  if (options.isUnknown) classes.push("formation-order-item--unknown");
  return classes.join(" ");
}

function FormationOrderEditor({
  formation,
  onChange,
  roster,
}: {
  readonly formation: SeatingFormation;
  readonly onChange: (sectionOrder: readonly string[]) => void;
  readonly roster: OrganizationRosterConfiguration;
}) {
  const { partLabel } = useOrganizationTerminology();
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const [dropTargetIndex, setDropTargetIndex] = useState<number | null>(null);
  const orderLabel = `${formation.isVoicePartLayout ? partLabel : "Section"} order`;
  const options = formationOrderOptions(formation, roster);
  const optionByValue = new Map(options.map((option) => [option.value, option]));
  const order = formation.sectionOrder;

  function move(from: number, to: number): void {
    onChange(moveFormationOrderItem(order, from, to));
  }

  function dropIndexForPointer(event: DragEvent<HTMLDivElement>, index: number): number {
    const bounds = event.currentTarget.getBoundingClientRect();
    const horizontal = formation.strategy !== "horizontal_row";
    const midpoint = horizontal ? bounds.left + bounds.width / 2 : bounds.top + bounds.height / 2;
    const after = horizontal ? event.clientX >= midpoint : event.clientY >= midpoint;
    return after ? index + 1 : index;
  }

  return (
    <div className="formation-order-editor">
      <div className="formation-order-editor__heading">
        <span>{orderLabel}</span>
        <small>
          Drag the handles to set the order. The highlighted line shows where it will land.
        </small>
      </div>
      <div
        aria-label={orderLabel}
        className={`formation-order-list${formation.strategy === "horizontal_row" ? " formation-order-list--rows" : ""}`}
        role="list"
      >
        {order.map((value, index) => {
          const option = optionByValue.get(value);
          return (
            <div
              aria-label={`${option?.label ?? `Unknown item ${value}`}, position ${String(index + 1)}`}
              className={formationOrderItemClassName({
                isDragging: draggingIndex === index,
                isDropBefore: dropTargetIndex === index,
                isDropAfter: dropTargetIndex === index + 1,
                isUnknown: !option,
              })}
              draggable
              key={`${value}-${String(index)}`}
              onDragEnd={() => {
                setDraggingIndex(null);
                setDropTargetIndex(null);
              }}
              onDragOver={(event) => {
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                setDropTargetIndex(dropIndexForPointer(event, index));
              }}
              onDragStart={(event) => {
                setDraggingIndex(index);
                setDropTargetIndex(index);
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("text/plain", String(index));
              }}
              onDrop={(event) => {
                event.preventDefault();
                const from = Number(event.dataTransfer.getData("text/plain"));
                const target = dropTargetIndex ?? dropIndexForPointer(event, index);
                const destination = target > from ? target - 1 : target;
                if (Number.isInteger(from)) move(from, destination);
                setDraggingIndex(null);
                setDropTargetIndex(null);
              }}
              onKeyDown={(event) => {
                const previous = event.key === "ArrowLeft" || event.key === "ArrowUp";
                const next = event.key === "ArrowRight" || event.key === "ArrowDown";
                if (!previous && !next) return;
                event.preventDefault();
                const target = previous ? index - 1 : index + 1;
                if (target >= 0 && target < order.length) move(index, target);
              }}
              role="listitem"
              tabIndex={0}
              title="Drag to reorder, or use the arrow keys"
            >
              <span aria-hidden="true" className="formation-order-item__handle">
                ⠿
              </span>
              <span className="formation-order-item__label">
                {option?.label ?? `Unknown item (${value})`}
              </span>
              <button
                aria-label={`Remove ${option?.label ?? value} from order`}
                className="formation-order-item__remove"
                disabled={order.length <= 1}
                onClick={(event) => {
                  event.stopPropagation();
                  onChange(order.filter((_, itemIndex) => itemIndex !== index));
                }}
                title={order.length <= 1 ? "A formation needs at least one item" : "Remove"}
                type="button"
              >
                ×
              </button>
            </div>
          );
        })}
      </div>
      {options.some(({ value }) => !order.includes(value)) ? (
        <label className="formation-order-editor__add">
          <span>Add {formation.isVoicePartLayout ? partLabel.toLowerCase() : "section"}</span>
          <select
            value=""
            onChange={(event) => {
              if (!event.target.value) return;
              onChange([...order, event.target.value]);
            }}
          >
            <option value="">Choose an item…</option>
            {options
              .filter(({ value }) => !order.includes(value))
              .map(({ label, value }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
          </select>
        </label>
      ) : null}
    </div>
  );
}

export function FormationEditor({
  initial,
  roster,
  onSaved,
}: {
  readonly initial: SeatingConfiguration;
  readonly onSaved: (next: SeatingConfiguration) => void;
  readonly roster: OrganizationRosterConfiguration;
}) {
  const { partLabelPlural } = useOrganizationTerminology();
  const [configuration, setConfiguration] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const staleFormations = configuration.formations.flatMap((formation) => {
    const allowed = new Set(formationOrderOptions(formation, roster).map(({ value }) => value));
    const unknownItems = formation.sectionOrder.filter((value) => !allowed.has(value));
    return unknownItems.length > 0 ? [{ formation, unknownItems }] : [];
  });

  function syncStaleFormations(): void {
    setError(null);
    setConfiguration((current) => ({
      ...current,
      formations: current.formations.map((formation) => {
        const allowed = new Set(formationOrderOptions(formation, roster).map(({ value }) => value));
        const hasUnknown = formation.sectionOrder.some((value) => !allowed.has(value));
        if (!hasUnknown) return formation;
        return {
          ...formation,
          sectionOrder: normalizeFormationOrder(formation, roster),
        };
      }),
    }));
    setMessage("Updated formations to match your current roster configuration. Save to apply.");
  }

  function updateFormation(index: number, formation: SeatingFormation): void {
    setConfiguration((current) => ({
      ...current,
      formations: current.formations.map((candidate, candidateIndex) =>
        candidateIndex === index ? formation : candidate,
      ),
    }));
  }

  async function save(): Promise<void> {
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      const saved = await updateOrganizationSeatingConfiguration(configuration);
      setConfiguration(saved);
      onSaved(saved);
      setMessage("Reusable formations saved.");
    } catch (caught: unknown) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Formations could not be saved. Remove or sync any unknown items first.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="seating-formations seating-formations--focused"
      aria-label="Reusable formations"
    >
      <header className="panel-card-header panel-card-header--flush">
        <div className="panel-card-header__actions">
          <button
            className="button button--secondary button--sm"
            disabled={busy}
            onClick={() => {
              const id = `formation-${crypto.randomUUID()}`;
              setConfiguration((current) => ({
                ...current,
                formations: [
                  ...current.formations,
                  {
                    id,
                    isVoicePartLayout: false,
                    name: "New formation",
                    sectionOrder: roster.sections
                      .filter(({ trackOnly }) => !trackOnly)
                      .map(({ code }) => code),
                    strategy: "vertical_column",
                  },
                ],
              }));
            }}
            type="button"
          >
            Add formation
          </button>
          <button
            className="button button--primary button--sm"
            disabled={busy}
            onClick={() => void save()}
            type="button"
          >
            {busy ? "Saving…" : "Save formations"}
          </button>
        </div>
      </header>
      {error ? (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      ) : null}
      {message ? (
        <p className="notice notice--success" role="status">
          {message}
        </p>
      ) : null}
      {staleFormations.length > 0 ? (
        <div className="notice notice--warning" role="status">
          <p>
            {staleFormations.length === 1
              ? `1 formation references sections or ${partLabelPlural.toLowerCase()} that no longer exist in your Roster Configuration.`
              : `${String(staleFormations.length)} formations reference sections or ${partLabelPlural.toLowerCase()} that no longer exist in your Roster Configuration.`}{" "}
            Syncing removes unknown items and adds any missing active ones while keeping valid items
            in order. Existing seat assignments on charts are not removed.
          </p>
          <button
            className="button button--secondary button--sm"
            disabled={busy}
            onClick={syncStaleFormations}
            type="button"
          >
            Sync with current sections/{partLabelPlural.toLowerCase()}
          </button>
        </div>
      ) : null}
      <div className="form-stack seating-formations__list">
        <fieldset className="seating-default-formation" disabled={busy}>
          <legend className="sr-only">Default formation</legend>
          <header className="panel-card-header panel-card-header--flush">
            <div>
              <h2>Default formation</h2>
              <p>Applied when a new chart is created without choosing a formation.</p>
            </div>
          </header>
          <label className="field">
            Formation
            <select
              value={configuration.defaultFormationId}
              onChange={(event) => {
                setConfiguration((current) => ({
                  ...current,
                  defaultFormationId: event.target.value,
                }));
              }}
            >
              {configuration.formations.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        </fieldset>
        {configuration.formations.map((formation, index) => (
          <fieldset className="seating-formation" disabled={busy} key={formation.id}>
            <legend className="sr-only">{`Formation ${String(index + 1)}`}</legend>
            <header className="panel-card-header panel-card-header--flush">
              <h2>{formation.name.trim() || `Formation ${String(index + 1)}`}</h2>
            </header>
            <div className="form-grid form-grid--compact">
              <label className="field">
                Name
                <input
                  maxLength={200}
                  required
                  value={formation.name}
                  onChange={(event) => {
                    updateFormation(index, { ...formation, name: event.target.value });
                  }}
                />
                <span className="field-help">
                  Shown in the chart toolbar and Default formation list.
                </span>
              </label>
              <label className="field">
                Strategy
                <select
                  value={formation.strategy}
                  onChange={(event) => {
                    updateFormation(index, {
                      ...formation,
                      strategy:
                        event.target.value === "horizontal_row"
                          ? "horizontal_row"
                          : "vertical_column",
                    });
                  }}
                >
                  <option value="vertical_column">Vertical columns</option>
                  <option value="horizontal_row">Horizontal rows</option>
                </select>
                <span className="field-help">
                  Columns read left to right; rows read front to back.
                </span>
              </label>
            </div>
            <label className="checkbox-row">
              <input
                checked={formation.isVoicePartLayout}
                type="checkbox"
                onChange={(event) => {
                  const nextFormation = {
                    ...formation,
                    isVoicePartLayout: event.target.checked,
                  };
                  updateFormation(index, {
                    ...nextFormation,
                    sectionOrder: normalizeFormationOrder(nextFormation, roster),
                  });
                }}
              />
              Arrange individual {partLabelPlural.toLowerCase()}
            </label>
            <FormationOrderEditor
              formation={formation}
              onChange={(sectionOrder) => {
                updateFormation(index, { ...formation, sectionOrder: [...sectionOrder] });
              }}
              roster={roster}
            />
          </fieldset>
        ))}
      </div>
    </section>
  );
}

export function UnassignedProfileChip({
  onRemove,
  profile,
}: {
  readonly onRemove: (profile: OrganizationProfile) => void;
  readonly profile: OrganizationProfile;
}) {
  const warning = useContext(SeatingAttendanceContext).get(profile.id);
  const seatingRequest = profile.accessibleSeatingRequested ? accessibleSeatingRequestLabel : "";
  const accessibleName = [
    profile.displayName,
    profile.voicePart,
    seatingRequest,
    describeSeatingAttendanceWarning(warning),
  ]
    .filter(Boolean)
    .join(", ");
  const {
    attributes: dragAttributes,
    isDragging: profileIsDragging,
    listeners: dragListeners,
    setNodeRef: setProfileNodeRef,
  } = useDraggable({ id: `profile:${profile.id}` });
  const attachProfileNode = (node: HTMLElement | null) => {
    setProfileNodeRef(node);
  };
  return (
    <Tooltip
      content={[profile.displayName, seatingRequest].filter(Boolean).join(" · ")}
      disabled={profileIsDragging}
    >
      <div
        className={`seating-profile-chip${profileIsDragging ? " seating-profile-chip--dragging" : ""}`}
        draggable
        ref={attachProfileNode}
        style={{ opacity: profileIsDragging ? 0.45 : undefined }}
        {...dragAttributes}
        {...dragListeners}
        aria-label={accessibleName}
        onDragStart={(event) => {
          event.dataTransfer.setData("text/plain", `profile:${profile.id}`);
          event.dataTransfer.effectAllowed = "move";
        }}
      >
        <span className="seating-person-name seating-profile-chip__identity">
          <span className="seating-profile-chip__name">{profile.displayName}</span>
          <AccessibleSeatingMarker decorative visible={Boolean(seatingRequest)} />
        </span>
        <span className="seating-profile-chip__voice">{profile.voicePart}</span>
        <AttendanceWarningBadge profileId={profile.id} />
        <button
          aria-label={`Mark ${profile.displayName} not attending`}
          onClick={() => {
            onRemove(profile);
          }}
          type="button"
        >
          ×
        </button>
      </div>
    </Tooltip>
  );
}
