import type { OrganizationMusicPiece, OrganizationRosterConfiguration } from "@choir/contracts";
import { useMemo, type RefObject } from "react";
import { presentAiMatch } from "./aiMatchPresentation";
import {
  DestinationPiecePicker,
  type DestinationPieceOption,
  type DestinationPiecePickerHandle,
} from "./DestinationPiecePicker";
import { FilesSection } from "./ReviewFileRow";
import {
  getActiveFileStateMap,
  getGroupConflictAnalysis,
  statusClass,
  type ReviewState,
} from "./reviewSelectors";
import { getReviewStatusLabel, type ReviewGroupStatus } from "./reviewState";
import type { GroupFileAssignment, GroupReviewItem } from "./types";

function GroupDetailHeader({
  reviewLabel,
  groupStatus,
  group,
  groupCount,
  matching,
  ordinal,
  onNavigate,
}: {
  readonly reviewLabel: string;
  readonly group: GroupReviewItem;
  readonly groupStatus: ReviewGroupStatus;
  readonly groupCount: number;
  readonly matching: boolean;
  readonly ordinal: number;
  readonly onNavigate: (direction: -1 | 1) => void;
}) {
  return (
    <div className="track-import-review-detail__header">
      <div>
        <div className="track-import-review-detail__ordinal">
          <h2 id="track-import-review-group-heading">
            Recording group {String(ordinal)} of {String(groupCount)}
          </h2>
          <span className={statusClass(groupStatus)}>{reviewLabel}</span>
        </div>
        <p>
          {String(group.files.length)} {group.files.length === 1 ? "file" : "files"}
          {group.sequenceNumber ? ` · Track #${group.sequenceNumber}` : ""}
        </p>
      </div>
      <div className="track-import-review-detail__navigation">
        <button
          aria-label="Previous song group"
          className="button button--secondary"
          disabled={matching || groupCount < 2}
          type="button"
          onClick={() => {
            onNavigate(-1);
          }}
        >
          ← Previous
        </button>
        <button
          aria-label="Next song group"
          className="button button--secondary"
          disabled={matching || groupCount < 2}
          type="button"
          onClick={() => {
            onNavigate(1);
          }}
        >
          Next →
        </button>
      </div>
    </div>
  );
}

function DestinationSection({
  activeEvidence,
  group,
  matching,
  options,
  performanceIds,
  pickerRef,
  onSelect,
}: {
  readonly activeEvidence: readonly string[];
  readonly group: GroupReviewItem;
  readonly matching: boolean;
  readonly onSelect: (pieceId: string | null) => void;
  readonly options: readonly DestinationPieceOption[];
  readonly performanceIds: ReadonlySet<string>;
  readonly pickerRef: RefObject<DestinationPiecePickerHandle | null>;
}) {
  const aiPresentation = useMemo(() => presentAiMatch(group, options), [group, options]);

  const evidence =
    activeEvidence.length > 0
      ? activeEvidence.join(" · ")
      : group.selectedPieceId
        ? "This piece was selected manually."
        : "Choose a destination from the Music Library to continue.";
  return (
    <section aria-label="Destination piece" className="track-import-review-destination">
      <div className="track-import-review-destination__heading">
        <div>
          <h3>Music Library destination</h3>
        </div>
      </div>
      <DestinationPiecePicker
        disabled={matching || group.groupSkipped === true}
        id={`group-piece-${group.groupId}`}
        key={group.groupId}
        onSelect={onSelect}
        options={options}
        performancePieceIds={performanceIds}
        ref={pickerRef}
        selectedPieceId={group.selectedPieceId}
        suggestedAlternatives={aiPresentation.alternatives}
        aiMatchOutcome={aiPresentation.outcome}
      />
      {group.selectedPieceId ? (
        <details className="track-import-review-evidence" key={`evidence-${group.groupId}`}>
          <summary>Why this match?</summary>
          <p>{evidence}</p>
        </details>
      ) : null}
    </section>
  );
}

function ConflictSection({
  conflicts,
  duplicateConflict,
  filesById,
  groupId,
  matching,
  onOpenLibrary,
  onSkipFile,
  onFocusPart,
  occupiedConflict,
  selectedPieceTitle,
}: {
  readonly conflicts: ReviewState["files"];
  readonly duplicateConflict: boolean;
  readonly filesById: ReadonlyMap<string, GroupFileAssignment>;
  readonly groupId: string;
  readonly matching: boolean;
  readonly onFocusPart: (clientFileId: string) => void;
  readonly onOpenLibrary: () => void;
  readonly onSkipFile: (groupId: string, clientFileId: string) => void;
  readonly occupiedConflict: boolean;
  readonly selectedPieceTitle: string | undefined;
}) {
  if (conflicts.length === 0) return null;

  const conflictText = [
    ...(duplicateConflict
      ? ["This song group assigns the same incoming voice part more than once."]
      : []),
    ...(occupiedConflict
      ? [
          `${selectedPieceTitle ?? "The selected destination"} already contains one or more selected voice parts. Existing recordings remain protected.`,
        ]
      : []),
  ].join(" ");
  const firstConflict = conflicts[0];
  return (
    <section
      aria-labelledby="track-import-review-conflict-heading"
      className="track-import-review-conflict"
      role="alert"
    >
      <h3 id="track-import-review-conflict-heading">Resolve these conflicts before review</h3>
      <p>{conflictText}</p>
      <ul>
        {conflicts.map((conflict) => (
          <li key={conflict.clientFileId}>
            {filesById.get(conflict.clientFileId)?.fileName}: {conflict.conflictReason}
          </li>
        ))}
      </ul>
      <div className="track-import-review-conflict__actions">
        <button
          className="button button--secondary"
          disabled={matching}
          type="button"
          onClick={() => {
            if (firstConflict) onFocusPart(firstConflict.clientFileId);
          }}
        >
          Choose another section or voice part
        </button>
        <button
          className="button button--secondary"
          disabled={matching}
          type="button"
          onClick={onOpenLibrary}
        >
          Search library to change piece
        </button>
        <button
          className="button button--secondary"
          disabled={matching}
          type="button"
          onClick={() => {
            if (firstConflict) onSkipFile(groupId, firstConflict.clientFileId);
          }}
        >
          Skip this file
        </button>
      </div>
    </section>
  );
}

export function ReviewGroupDetail({
  activeEvidence,
  activeGroup,
  activeState,
  destinationOptions,
  destinationPickerRef,
  groupCount,
  matching,
  onDismissPartSuggestion,
  onFileExclusionChanged,
  onGroupPieceChanged,
  onNavigate,
  onPartChanged,
  onSplitFile,
  ordinal,
  partOptions,
  partSelectRefs,
  performanceIds,
  roster,
  selectedPiece,
  setSelectedGroupId,
}: {
  readonly activeEvidence: readonly string[];
  readonly activeGroup: GroupReviewItem;
  readonly activeState: ReviewState;
  readonly destinationOptions: readonly DestinationPieceOption[];
  readonly destinationPickerRef: RefObject<DestinationPiecePickerHandle | null>;
  readonly groupCount: number;
  readonly matching: boolean;
  readonly onDismissPartSuggestion?: ((groupId: string, clientFileId: string) => void) | undefined;
  readonly onFileExclusionChanged: (
    groupId: string,
    clientFileId: string,
    excluded: boolean,
  ) => void;
  readonly onGroupPieceChanged: (groupId: string, pieceId: string | null) => void;
  readonly onNavigate: (direction: -1 | 1) => void;
  readonly onPartChanged: (groupId: string, clientFileId: string, partKey: string | null) => void;
  readonly onSplitFile: (clientFileId: string) => string | null;
  readonly ordinal: number;
  readonly partOptions: readonly { readonly key: string; readonly label: string }[];
  readonly partSelectRefs: RefObject<Map<string, HTMLSelectElement>>;
  readonly performanceIds: ReadonlySet<string>;
  readonly roster: OrganizationRosterConfiguration | null;
  readonly selectedPiece: OrganizationMusicPiece | undefined;
  readonly setSelectedGroupId: (groupId: string) => void;
}) {
  const activeFileStates = getActiveFileStateMap(activeState);
  const { conflicts, duplicateConflict, duplicatePartKeys, filesById, occupiedConflict } =
    getGroupConflictAnalysis(activeGroup, activeState);

  return (
    <section aria-label={activeGroup.inferredTitle} className="track-import-review-detail">
      <GroupDetailHeader
        group={activeGroup}
        groupCount={groupCount}
        groupStatus={activeState.groupStatus}
        reviewLabel={getReviewStatusLabel(activeState, Boolean(selectedPiece))}
        matching={matching}
        onNavigate={onNavigate}
        ordinal={ordinal}
      />
      <DestinationSection
        activeEvidence={activeEvidence}
        group={activeGroup}
        matching={matching}
        onSelect={(pieceId) => {
          onGroupPieceChanged(activeGroup.groupId, pieceId);
        }}
        options={destinationOptions}
        performanceIds={performanceIds}
        pickerRef={destinationPickerRef}
      />
      <ConflictSection
        conflicts={conflicts}
        duplicateConflict={duplicateConflict}
        filesById={filesById}
        groupId={activeGroup.groupId}
        matching={matching}
        onFocusPart={(clientFileId) => {
          partSelectRefs.current.get(clientFileId)?.focus();
        }}
        onOpenLibrary={() => {
          destinationPickerRef.current?.openSearch();
        }}
        onSkipFile={(groupId, clientFileId) => {
          onFileExclusionChanged(groupId, clientFileId, true);
        }}
        occupiedConflict={occupiedConflict}
        selectedPieceTitle={selectedPiece?.title}
      />
      <FilesSection
        activeFileStates={activeFileStates}
        duplicatePartKeys={duplicatePartKeys}
        group={activeGroup}
        groupState={activeState}
        matching={matching}
        onDismissPartSuggestion={onDismissPartSuggestion ?? (() => undefined)}
        onFileExclusionChanged={onFileExclusionChanged}
        onPartChanged={onPartChanged}
        onSplitFile={onSplitFile}
        partOptions={partOptions}
        piece={selectedPiece}
        roster={roster}
        selectRefs={partSelectRefs}
        setSelectedGroupId={setSelectedGroupId}
      />
    </section>
  );
}
