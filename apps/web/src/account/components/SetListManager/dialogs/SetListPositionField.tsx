import type { OrganizationMusicPiece } from "@choir/contracts";
import { useId, useMemo } from "react";
import { groupSetListForPresentation, type SetListPresentationEntry } from "../presentation";
import type { SetListItem } from "../types";
import { moveItemToIndex, setListItemDestinationIndex } from "../utils";

function trackPositions(presentation: readonly SetListPresentationEntry[], showTotal = false) {
  const labels = new Map<number, string>();
  const count = presentation.filter((entry) => entry.kind !== "intermission").length;
  for (const entry of presentation) {
    if (entry.kind === "intermission") {
      labels.set(entry.flatIndex, entry.item.cueKind === "quick" ? "Quick cue" : "Custom entry");
      continue;
    }
    const track = `Track ${String(entry.programNumber)}${showTotal ? ` of ${String(count)}` : ""}`;
    if (entry.kind === "standalone") {
      labels.set(entry.flatIndex, track);
      continue;
    }
    if (entry.parentFlatIndex !== undefined) labels.set(entry.parentFlatIndex, track);
    entry.movements.forEach(({ flatIndex }, index) => {
      labels.set(flatIndex, `${track} · Movement ${String(index + 1)}`);
    });
  }
  return labels;
}

function describeNeighbors(before?: SetListItem, after?: SetListItem): string {
  if (before && after) return `Between ${before.title} and ${after.title}.`;
  if (after) return `First in the set list, before ${after.title}.`;
  if (before) return `Last in the set list, after ${before.title}.`;
  return "";
}

export function SetListPositionField({
  destination,
  itemId,
  items,
  music,
  onDestinationChange,
  presentation,
}: {
  readonly destination: string;
  readonly itemId: string | undefined;
  readonly items: readonly SetListItem[];
  readonly music: readonly OrganizationMusicPiece[];
  readonly onDestinationChange: (destination: string) => void;
  readonly presentation: readonly SetListPresentationEntry[];
}) {
  const fieldId = useId();
  const fromIndex = items.findIndex(({ id }) => id === itemId);
  const toIndex = setListItemDestinationIndex(items, fromIndex, destination);
  const current = useMemo(() => trackPositions(presentation), [presentation]);
  const preview = useMemo(() => {
    if (toIndex < 0 || toIndex === fromIndex)
      return { items, labels: trackPositions(presentation, true) };
    const ordered = moveItemToIndex(items, fromIndex, toIndex);
    const projected = groupSetListForPresentation(ordered, music, { includeQuickCues: true });
    return { items: ordered, labels: trackPositions(projected, true) };
  }, [fromIndex, items, music, presentation, toIndex]);

  if (items.length < 2 || fromIndex < 0) return null;

  const position = preview.labels.get(toIndex);
  const track = preview.items[toIndex]?.type === "intermission" ? undefined : position;
  const summary = [
    toIndex === fromIndex ? "Current position" : "New position",
    ...(track ? [track] : []),
    `Entry ${String(toIndex + 1)} of ${String(items.length)}`,
  ].join(" · ");

  return (
    <div className="field">
      <label htmlFor={fieldId}>Position in this set list</label>
      <select
        aria-describedby={`${fieldId}-preview`}
        id={fieldId}
        onChange={(event) => {
          onDestinationChange(event.target.value);
        }}
        value={destination}
      >
        <option value="">Keep current position</option>
        <option value="start">Beginning of set list</option>
        {items.map((item, index) =>
          item.id && index !== fromIndex ? (
            <option key={item.id} value={`after:${item.id}`}>
              After {current.get(index)} · {item.title}
            </option>
          ) : null,
        )}
      </select>
      <div aria-live="polite" aria-atomic="true" className="field-help" id={`${fieldId}-preview`}>
        {toIndex < 0 ? (
          "Choose a position in the current set list."
        ) : (
          <>
            <strong>{summary}</strong>
            <br />
            {describeNeighbors(preview.items[toIndex - 1], preview.items[toIndex + 1])}
          </>
        )}
      </div>
    </div>
  );
}
