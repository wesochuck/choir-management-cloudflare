import { TuttiSuggestions } from "./TuttiSuggestionActions";
import type { useTuttiSuggestions } from "./useTuttiSuggestions";
import type {
  MusicTrackImportGroupRepairSuggestion,
  OrganizationMusicPiece,
  OrganizationRosterConfiguration,
} from "@choir/contracts";
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import type { DestinationPiecePickerHandle } from "./DestinationPiecePicker";
import { BatchOverview } from "./ReviewBatchOverview";
import { ReviewGroupDetail } from "./ReviewGroupDetail";
import { ReviewQueue } from "./ReviewQueue";
import {
  buildDestinationOptions,
  buildPartOptions,
  buildQueueRows,
  filterReviewQueueRows,
  getActiveGroup,
  getActiveGroupState,
  getAdjacentGroupId,
  getGroupEvidence,
  getNextUnresolvedGroup,
  getSelectedPiece,
  markReviewGroupAndAdvance,
  selectNextGroup,
  summarizeReviewGroups,
  type ReviewFilter,
  type ReviewQueueRow,
  type ReviewState,
  type ReviewView,
} from "./reviewSelectors";
import {
  areAllReviewGroupsResolved,
  getReviewGroupState,
  getReviewNextAction,
} from "./reviewState";
import type { GroupReviewItem } from "./types";

function ReviewSummary({
  blockingConflicts,
  groupCount,
  totalFiles,
}: {
  readonly blockingConflicts: number;
  readonly groupCount: number;
  readonly totalFiles: number;
}) {
  return (
    <section aria-label="Import review summary" className="track-import-review-summary">
      <div>
        <strong>{String(totalFiles)}</strong>
        <span>{totalFiles === 1 ? "File" : "Files"}</span>
      </div>
      <div>
        <strong>{String(groupCount)}</strong>
        <span>{groupCount === 1 ? "Song group" : "Song groups"}</span>
      </div>
      {blockingConflicts > 0 ? (
        <div className="track-import-review-summary__conflicts">
          <strong>{String(blockingConflicts)}</strong>
          <span>Blocking conflicts</span>
        </div>
      ) : null}
    </section>
  );
}

function ReviewToolbar({
  matching,
  onAiMatch,
  onViewChange,
  view,
}: {
  readonly matching: boolean;
  readonly onAiMatch: () => void;
  readonly onViewChange: (view: ReviewView) => void;
  readonly view: ReviewView;
}) {
  return (
    <div className="track-import-review-toolbar">
      <div aria-label="Review display" className="track-import-review-view-toggle" role="group">
        <button
          aria-pressed={view === "guided"}
          className={view === "guided" ? "is-active" : ""}
          disabled={matching}
          type="button"
          onClick={() => {
            onViewChange("guided");
          }}
        >
          Guided review
        </button>
        <button
          aria-pressed={view === "overview"}
          className={view === "overview" ? "is-active" : ""}
          disabled={matching}
          type="button"
          onClick={() => {
            onViewChange("overview");
          }}
        >
          Batch overview
        </button>
      </div>
      <div className="track-import-review-ai-action">
        <button
          className="button button--secondary"
          disabled={matching}
          type="button"
          onClick={onAiMatch}
          aria-describedby="track-import-ai-scope"
        >
          {matching ? "Matching with AI…" : "AI Match batch"}
        </button>
        <small id="track-import-ai-scope">
          Optional suggestions for the whole batch. Your edits and reviewed groups stay protected.
        </small>
      </div>
    </div>
  );
}

function ReviewNotices({
  groups,
  matchError,
  matching,
}: {
  readonly groups: readonly GroupReviewItem[];
  readonly matchError: string | null;
  readonly matching: boolean;
}) {
  const aiChecked = groups.filter((group) => group.aiSuggestion).length;
  const includedGroups = groups.filter(
    (group) => !group.groupSkipped && group.files.some((file) => !file.excluded),
  );
  const destinations = includedGroups.filter((group) => group.selectedPieceId).length;
  return (
    <>
      {matchError ? <p role="alert">{matchError} Your current selections are preserved.</p> : null}
      {matching ? (
        <p role="status">Getting AI suggestions…</p>
      ) : aiChecked > 0 && !matchError ? (
        <p role="status" className="track-import-ai-batch-result">
          AI matching complete. {String(destinations)} of {String(includedGroups.length)} included
          song groups have a destination. Review each included destination and voice part before
          uploading.
        </p>
      ) : null}
    </>
  );
}

function ReviewModePanel({
  guidedContent,
  onReviewGroup,
  pieceMap,
  roster,
  rows,
  view,
}: {
  readonly guidedContent: ReactNode;
  readonly onReviewGroup: (groupId: string) => void;
  readonly pieceMap: ReadonlyMap<string, OrganizationMusicPiece>;
  readonly roster: OrganizationRosterConfiguration | null;
  readonly rows: readonly ReviewQueueRow[];
  readonly view: ReviewView;
}) {
  if (view === "guided") return guidedContent;
  return (
    <BatchOverview onReviewGroup={onReviewGroup} pieceMap={pieceMap} roster={roster} rows={rows} />
  );
}

function ReviewFooter({
  tuttiActions,
  needsDestination,
  resolveLabel,
  onResolveCurrent,
  canResolveCurrent,
  activeGroup,
  activeState,
  allResolved,
  blockingConflicts,
  groupCount,
  matching,
  onBack,
  onGroupSkipToggled,
  onNext,
  onReviewNext,
  onSelectNext,
  reviewedGroups,
  resolvedGroups,
  skippedGroups,
  hasOtherUnresolvedGroup,
}: {
  readonly tuttiActions: ReturnType<typeof useTuttiSuggestions>;
  readonly needsDestination: boolean;
  readonly resolveLabel: string;
  readonly onResolveCurrent: () => void;
  readonly canResolveCurrent: boolean;
  readonly activeGroup: GroupReviewItem;
  readonly activeState: ReviewState;
  readonly allResolved: boolean;
  readonly blockingConflicts: number;
  readonly groupCount: number;
  readonly hasOtherUnresolvedGroup: boolean;
  readonly matching: boolean;
  readonly onBack: () => void;
  readonly onGroupSkipToggled: (groupId: string) => void;
  readonly onNext: () => void;
  readonly onReviewNext: () => void;
  readonly onSelectNext: () => void;
  readonly reviewedGroups: number;
  readonly resolvedGroups: number;
  readonly skippedGroups: number;
}) {
  return (
    <footer className="track-import-review-footer">
      <div aria-live="polite" className="track-import-review-footer__progress" role="status">
        <div>
          <strong>
            {String(resolvedGroups)} of {String(groupCount)} groups resolved
          </strong>
          <p>
            {String(reviewedGroups)} reviewed · {String(skippedGroups)} skipped
            {blockingConflicts > 0 ? ` · ${String(blockingConflicts)} blocking conflicts` : ""}
          </p>
          {needsDestination ? <p>Select a Music Library piece to enable review.</p> : null}
        </div>
      </div>
      <div className="track-import-review-footer__actions">
        <button
          className="button button--secondary"
          disabled={matching}
          type="button"
          onClick={onBack}
        >
          Back to files
        </button>
        <button
          className="button button--secondary"
          disabled={matching}
          type="button"
          onClick={() => {
            onGroupSkipToggled(activeGroup.groupId);
          }}
        >
          {activeState.groupStatus === "skipped" ? "Restore group" : "Skip group"}
        </button>
        <TuttiSuggestions actions={tuttiActions} matching={matching} />
        {allResolved ? (
          <button
            className="button button--primary"
            disabled={matching}
            type="button"
            onClick={onNext}
          >
            Continue to confirmation
          </button>
        ) : activeState.groupStatus === "needs_review" && activeState.isEligibleForReview ? (
          <button
            className="button button--primary"
            disabled={matching}
            type="button"
            onClick={onReviewNext}
          >
            Mark reviewed &amp; next
          </button>
        ) : needsDestination ? (
          <button className="button button--primary" disabled type="button">
            Mark reviewed &amp; next
          </button>
        ) : (
          <button
            className="button button--primary"
            disabled={matching || (!canResolveCurrent && !hasOtherUnresolvedGroup)}
            type="button"
            onClick={canResolveCurrent ? onResolveCurrent : onSelectNext}
          >
            {canResolveCurrent ? resolveLabel : "Review next unresolved"}
          </button>
        )}
      </div>
    </footer>
  );
}

function useReviewAction(
  activeState: ReturnType<typeof getActiveGroupState>,
  hasDestination: boolean,
  view: ReviewView,
  setView: (view: ReviewView) => void,
  partSelectRefs: RefObject<Map<string, HTMLSelectElement>>,
) {
  const pendingFocus = useRef<string | null>(null);
  const [focusRequest, setFocusRequest] = useState(0);
  useEffect(() => {
    if (view !== "guided") return;
    const target = pendingFocus.current;
    pendingFocus.current = null;
    if (!target) return;
    const select = partSelectRefs.current.get(target);
    if (select && typeof select.scrollIntoView === "function")
      select.scrollIntoView({ block: "center" });
    select?.focus();
  }, [focusRequest, partSelectRefs, view]);

  const nextAction = activeState ? getReviewNextAction(activeState, hasDestination) : "next";
  const resolveLabel = nextAction === "conflict" ? "Resolve conflicts" : "Choose voice part";
  function resolveCurrentGroup(): void {
    if (!activeState) return;
    const file = activeState.files.find(
      (file) => file.status === (nextAction === "conflict" ? "conflict" : "needs_review"),
    );
    if (!file) return;
    pendingFocus.current = file.clientFileId;
    setView("guided");
    setFocusRequest((value) => value + 1);
  }
  return {
    needsDestination: nextAction === "piece",
    canResolveCurrent: nextAction === "part" || nextAction === "conflict",
    resolveLabel,
    resolveCurrentGroup,
  };
}

function GroupRepairSuggestions({
  matching,
  onAcceptProposal,
  onDismissProposal,
  proposals,
}: {
  readonly matching: boolean;
  readonly onAcceptProposal?:
    ((suggestion: MusicTrackImportGroupRepairSuggestion) => void) | undefined;
  readonly onDismissProposal?:
    ((suggestion: MusicTrackImportGroupRepairSuggestion) => void) | undefined;
  readonly proposals?: readonly MusicTrackImportGroupRepairSuggestion[] | undefined;
}) {
  if (!proposals || proposals.length === 0) return null;

  return (
    <section
      aria-label="Suggested song group changes"
      className="notice notice--info track-import-group-repairs"
    >
      <h4>Suggested group changes</h4>
      <p>
        Clef AI identified potential song grouping improvements. Review and accept to reorganize.
      </p>
      <ul>
        {proposals.map((proposal, index) => {
          const description =
            proposal.kind === "merge_groups"
              ? `Merge song groups ${proposal.groupIds.join(" and ")} into one group.`
              : proposal.kind === "split_group"
                ? `Split group ${proposal.sourceGroupId} into ${String(proposal.fileSubsets.length)} separate song groups.`
                : `Move files from ${proposal.sourceGroupId} to ${proposal.targetGroupId}.`;
          return (
            <li key={`proposal-${String(index)}-${proposal.kind}`}>
              <div>
                <strong>{description}</strong>
                <p>{proposal.evidence}</p>
              </div>
              <div className="track-import-actions__buttons">
                <button
                  className="button button--secondary"
                  disabled={matching}
                  type="button"
                  onClick={() => onAcceptProposal?.(proposal)}
                >
                  Accept
                </button>
                <button
                  className="button button--ghost"
                  disabled={matching}
                  type="button"
                  onClick={() => onDismissProposal?.(proposal)}
                >
                  Dismiss
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function StepReviewMatches({
  tuttiActions,
  groups,
  matching,
  matchError,
  onAcceptGroupRepair,
  onAiMatch,
  onBack,
  onDismissGroupRepair,
  onDismissPartSuggestion,
  onFileExclusionChanged,
  onGroupPieceChanged,
  onGroupSkipToggled,
  onMarkGroupReviewed,
  onNext,
  onPartChanged,
  onSplitFile,
  pendingGroupRepairs,
  performancePieceIds,
  pieces,
  roster,
  validPartKeys,
}: {
  readonly tuttiActions: ReturnType<typeof useTuttiSuggestions>;
  readonly groups: readonly GroupReviewItem[];
  readonly matching: boolean;
  readonly matchError: string | null;
  readonly onAcceptGroupRepair?:
    ((suggestion: MusicTrackImportGroupRepairSuggestion) => void) | undefined;
  readonly onAiMatch: () => void;
  readonly onBack: () => void;
  readonly onDismissGroupRepair?:
    ((suggestion: MusicTrackImportGroupRepairSuggestion) => void) | undefined;
  readonly onDismissPartSuggestion?: ((groupId: string, clientFileId: string) => void) | undefined;
  readonly onFileExclusionChanged: (
    groupId: string,
    clientFileId: string,
    excluded: boolean,
  ) => void;
  readonly onGroupPieceChanged: (groupId: string, pieceId: string | null) => void;
  readonly onGroupSkipToggled: (groupId: string) => void;
  readonly onMarkGroupReviewed: (groupId: string) => void;
  readonly onNext: () => void;
  readonly onPartChanged: (groupId: string, clientFileId: string, partKey: string | null) => void;
  readonly onSplitFile: (clientFileId: string) => string | null;
  readonly pendingGroupRepairs?: readonly MusicTrackImportGroupRepairSuggestion[] | undefined;
  readonly performancePieceIds: readonly string[];
  readonly pieces: readonly OrganizationMusicPiece[];
  readonly roster: OrganizationRosterConfiguration | null;
  readonly validPartKeys: ReadonlySet<string>;
}) {
  const [selectedGroupId, setSelectedGroupId] = useState<string>("");
  const [view, setView] = useState<ReviewView>("guided");
  const [filter, setFilter] = useState<ReviewFilter>("all");
  const [queueSearch, setQueueSearch] = useState("");
  const partSelectRefs = useRef(new Map<string, HTMLSelectElement>());
  const destinationPickerRef = useRef<DestinationPiecePickerHandle>(null);

  const pieceMap = useMemo(() => new Map(pieces.map((piece) => [piece.id, piece])), [pieces]);
  const performanceIds = useMemo(() => new Set(performancePieceIds), [performancePieceIds]);
  const groupStates = useMemo(
    () =>
      new Map(
        groups.map((group) => [group.groupId, getReviewGroupState(group, pieceMap, validPartKeys)]),
      ),
    [groups, pieceMap, validPartKeys],
  );
  const groupOrdinals = useMemo(
    () => new Map(groups.map((group, index) => [group.groupId, index + 1])),
    [groups],
  );
  const activeGroup = getActiveGroup(groups, selectedGroupId);
  const activeState = getActiveGroupState(activeGroup, groupStates);
  const allResolved = areAllReviewGroupsResolved(groups, pieceMap, validPartKeys);
  const { blockingConflicts, resolvedGroups, reviewedGroups, skippedGroups, totalFiles } = useMemo(
    () => summarizeReviewGroups(groups, groupStates),
    [groups, groupStates],
  );

  const partOptions = useMemo(() => buildPartOptions(roster), [roster]);

  const destinationOptions = useMemo(
    () => buildDestinationOptions(groups, selectedGroupId, performancePieceIds, pieces),
    [groups, performancePieceIds, pieces, selectedGroupId],
  );
  const queueRows = useMemo(
    () => buildQueueRows(groups, groupStates, pieceMap, validPartKeys, roster),
    [groupStates, groups, pieceMap, roster, validPartKeys],
  );
  const filteredQueueRows = useMemo(
    () => filterReviewQueueRows(queueRows, filter, queueSearch, pieceMap),
    [filter, pieceMap, queueRows, queueSearch],
  );
  const activeEvidence = getGroupEvidence(activeGroup, pieces, performancePieceIds);

  const nextUnresolvedGroup = getNextUnresolvedGroup(groups, activeGroup, groupStates);
  function selectNextUnresolved(): void {
    selectNextGroup(nextUnresolvedGroup, setSelectedGroupId);
  }

  function handleMarkReviewedAndNext(): void {
    markReviewGroupAndAdvance(activeGroup, activeState, onMarkGroupReviewed, selectNextUnresolved);
  }

  const selectedPiece = getSelectedPiece(activeGroup, pieceMap);
  const hasOtherUnresolvedGroup = nextUnresolvedGroup !== undefined;
  const { needsDestination, canResolveCurrent, resolveLabel, resolveCurrentGroup } =
    useReviewAction(activeState, Boolean(selectedPiece), view, setView, partSelectRefs);

  function navigateGroup(direction: -1 | 1): void {
    setSelectedGroupId(getAdjacentGroupId(groups, activeGroup, direction));
  }

  if (!activeGroup || !activeState) {
    return <div className="track-import-wizard-step">No song groups are available to review.</div>;
  }

  const guidedContent = (
    <div className="track-import-review-guided">
      <ReviewQueue
        activeGroupId={activeGroup.groupId}
        filter={filter}
        filteredRows={filteredQueueRows}
        groupCount={groups.length}
        matching={matching}
        onFilterChange={setFilter}
        onQueueSearchChange={setQueueSearch}
        onSelectGroup={(groupId) => {
          setSelectedGroupId(groupId);
        }}
        pieceMap={pieceMap}
        queueSearch={queueSearch}
      />
      <ReviewGroupDetail
        activeEvidence={activeEvidence}
        activeGroup={activeGroup}
        activeState={activeState}
        destinationOptions={destinationOptions}
        destinationPickerRef={destinationPickerRef}
        groupCount={groups.length}
        matching={matching}
        onDismissPartSuggestion={onDismissPartSuggestion}
        onFileExclusionChanged={onFileExclusionChanged}
        onGroupPieceChanged={onGroupPieceChanged}
        onNavigate={navigateGroup}
        onPartChanged={onPartChanged}
        onSplitFile={onSplitFile}
        ordinal={groupOrdinals.get(activeGroup.groupId) ?? 1}
        partOptions={partOptions}
        partSelectRefs={partSelectRefs}
        performanceIds={performanceIds}
        roster={roster}
        selectedPiece={selectedPiece}
        setSelectedGroupId={setSelectedGroupId}
      />
    </div>
  );

  return (
    <div className="track-import-wizard-step track-import-wizard-step--review">
      <ReviewSummary
        blockingConflicts={blockingConflicts}
        groupCount={groups.length}
        totalFiles={totalFiles}
      />
      <ReviewNotices groups={groups} matchError={matchError} matching={matching} />
      <ReviewToolbar matching={matching} onAiMatch={onAiMatch} onViewChange={setView} view={view} />
      <GroupRepairSuggestions
        matching={matching}
        onAcceptProposal={onAcceptGroupRepair}
        onDismissProposal={onDismissGroupRepair}
        proposals={pendingGroupRepairs}
      />
      <ReviewModePanel
        guidedContent={guidedContent}
        onReviewGroup={(groupId) => {
          setSelectedGroupId(groupId);
          setView("guided");
        }}
        pieceMap={pieceMap}
        roster={roster}
        rows={queueRows}
        view={view}
      />
      <ReviewFooter
        tuttiActions={tuttiActions}
        needsDestination={needsDestination}
        resolveLabel={resolveLabel}
        onResolveCurrent={resolveCurrentGroup}
        canResolveCurrent={canResolveCurrent}
        activeGroup={activeGroup}
        activeState={activeState}
        allResolved={allResolved}
        blockingConflicts={blockingConflicts}
        groupCount={groups.length}
        hasOtherUnresolvedGroup={hasOtherUnresolvedGroup}
        matching={matching}
        onBack={onBack}
        onGroupSkipToggled={onGroupSkipToggled}
        onNext={onNext}
        onReviewNext={handleMarkReviewedAndNext}
        onSelectNext={() => {
          selectNextUnresolved();
        }}
        reviewedGroups={reviewedGroups}
        resolvedGroups={resolvedGroups}
        skippedGroups={skippedGroups}
      />
    </div>
  );
}
