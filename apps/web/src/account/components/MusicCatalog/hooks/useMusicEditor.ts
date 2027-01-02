import type {
  OrganizationMusicPiece,
  OrganizationMusicPieceRequest,
  OrganizationRosterConfiguration,
} from "@choir/contracts";
import {
  useCallback,
  useEffect,
  useMemo,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import { useConfirmation } from "@choir/ui";
import { AuthApiError } from "../../../../api/client";
import {
  deletePrivateOrganizationFile,
  uploadPrivateOrganizationFile,
} from "../../../../api/files";
import {
  createOrganizationMusicPiece,
  deleteOrganizationMusicPiece,
  updateOrganizationMusicPiece,
} from "../../../../api/music";
import { extractAudioDuration, extractAudioDurationFromUrl } from "../../../audioDuration";
import {
  computeDurationAutoFillDecision,
  computeExpectedTrackDuration,
  formatDetectedDuration,
  initialDurationAutoFillState,
  type DurationAutoFillState,
} from "../../../durationAutoFill";
import { learningTrackFileName } from "../../../learningTrackFilename";
import {
  durationText,
  emptyPiece,
  normalizeDurationInput,
  parseDuration,
  requestFrom,
  uniqueLabels,
  type MusicEditorTab,
} from "../utils";

function draftSnapshot(
  piece: OrganizationMusicPieceRequest,
  duration: string,
  genres: string,
  copies: string,
) {
  const { catalogId, movementOrder, parentId, purchaseDate, sectionBuckets, ...details } = piece;
  return {
    details: JSON.stringify({ piece: details, duration, genres }),
    inventory: JSON.stringify({ catalogId, copies, parentId, purchaseDate, sectionBuckets }),
    movements: JSON.stringify(movementOrder ?? []),
  };
}

function movementOrderForSave(
  piece: OrganizationMusicPieceRequest,
  pieces: readonly OrganizationMusicPiece[],
  parentId: string | null,
): string[] | undefined {
  if (!piece.movementOrder) return undefined;
  const childIds = new Set(
    pieces.filter((candidate) => candidate.parentId === parentId).map(({ id }) => id),
  );
  return piece.movementOrder.filter((id) => childIds.has(id));
}

interface ParentEditorDraft {
  readonly id: string;
  readonly piece: OrganizationMusicPieceRequest;
  readonly duration: string;
  readonly genres: string;
  readonly copies: string;
  readonly baseline: ReturnType<typeof draftSnapshot>;
  readonly scrollTop: number;
  readonly movementId: string | null;
  readonly durationAutoFillState: DurationAutoFillState;
  readonly trackDurationCache: Record<string, number | null>;
  readonly durationAutoFillLabel: string | null;
  readonly durationDetectionNotice: string | null;
}
export function useMusicEditor({
  busy,
  onPieceCreated,
  pieces,
  roster,
  setBusy,
  setError,
  setMessage,
  setPieces,
}: {
  readonly busy: boolean;
  readonly onPieceCreated?: ((saved: OrganizationMusicPiece) => Promise<void> | void) | undefined;
  readonly pieces: readonly OrganizationMusicPiece[];
  readonly roster: OrganizationRosterConfiguration | null;
  readonly setBusy: (value: boolean) => void;
  readonly setError: (value: string | null) => void;
  readonly setMessage: (value: ReactNode) => void;
  readonly setPieces: Dispatch<SetStateAction<readonly OrganizationMusicPiece[]>>;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [piece, setPiece] = useState<OrganizationMusicPieceRequest>(emptyPiece);
  const [pendingTuttiFile, setPendingTuttiFile] = useState<File | null>(null);
  const [durationInput, setDurationInput] = useState("");
  const [durationAutoFillLabel, setDurationAutoFillLabel] = useState<string | null>(null);
  const [durationDetectionNotice, setDurationDetectionNotice] = useState<string | null>(null);
  const [trackDurationCache, setTrackDurationCache] = useState<Record<string, number | null>>({});
  const [genresInput, setGenresInput] = useState("");
  const [copiesInput, setCopiesInput] = useState("");
  const [editorTab, setEditorTab] = useState<MusicEditorTab>("details");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [unlinkChildren, setUnlinkChildren] = useState(false);
  const [baseline, setBaseline] = useState(() => draftSnapshot(emptyPiece, "", "", ""));
  const [parentDraft, setParentDraft] = useState<ParentEditorDraft | null>(null);
  const editorBodyRef = useRef<HTMLDivElement>(null);
  const restorePositionRef = useRef<{
    readonly scrollTop: number;
    readonly movementId: string | null;
  } | null>(null);
  const { confirm, confirmationDialog } = useConfirmation();
  const currentDraft = draftSnapshot(piece, durationInput, genresInput, copiesInput);
  const editorDirtySections: Readonly<Record<MusicEditorTab, boolean>> = {
    details: pendingTuttiFile !== null || currentDraft.details !== baseline.details,
    inventory: currentDraft.inventory !== baseline.inventory,
    movements: currentDraft.movements !== baseline.movements,
    tracks: false,
    scores: false,
    performances: false,
  };
  const editorDirty = Object.values(editorDirtySections).some(Boolean);
  useLayoutEffect(() => {
    if (!dialogOpen) return;
    const position = restorePositionRef.current;
    const target = position?.movementId
      ? (document.getElementById(`music-movement-${position.movementId}`) ?? editorBodyRef.current)
      : editorBodyRef.current;
    target?.focus({ preventScroll: true });
    if (editorBodyRef.current) editorBodyRef.current.scrollTop = position?.scrollTop ?? 0;
    restorePositionRef.current = null;
  }, [dialogOpen, editingId]);
  const durationAutoFillStateRef = useRef<DurationAutoFillState>(initialDurationAutoFillState);
  const durationInputRef = useRef("");
  const durationDetectionRequestRef = useRef(0);
  const resetDurationDetection = useCallback((): void => {
    durationAutoFillStateRef.current = initialDurationAutoFillState;
    durationInputRef.current = "";
    durationDetectionRequestRef.current += 1;
    setDurationAutoFillLabel(null);
    setDurationDetectionNotice(null);
    setTrackDurationCache({});
  }, []);
  const setDurationValue = useCallback((value: string, manuallyEdited: boolean): void => {
    durationInputRef.current = value;
    setDurationInput(value);
    if (manuallyEdited) {
      durationAutoFillStateRef.current = {
        ...durationAutoFillStateRef.current,
        manuallyEdited: true,
      };
      setDurationAutoFillLabel(null);
      setDurationDetectionNotice(null);
    }
  }, []);
  const recordDetectedTrackDuration = useCallback(
    (trackKey: string, durationSeconds: number | null): void => {
      setTrackDurationCache((current) => ({ ...current, [trackKey]: durationSeconds }));
      if (durationSeconds === null) return;
      setDurationDetectionNotice(null);
    },
    [],
  );
  const handleTrackDurationDetected = useCallback(
    (trackKey: string, durationSeconds: number | null): void => {
      recordDetectedTrackDuration(trackKey, durationSeconds);
      if (durationSeconds === null) return;
      const decision = computeDurationAutoFillDecision(
        durationAutoFillStateRef.current,
        durationInputRef.current,
        trackKey,
        durationSeconds,
      );
      if (!decision) return;
      durationAutoFillStateRef.current = decision.newState;
      durationInputRef.current = decision.newDuration;
      setDurationInput(decision.newDuration);
      setDurationAutoFillLabel(trackKey === "tutti" ? "Tutti" : trackKey);
    },
    [recordDetectedTrackDuration],
  );
  const handlePendingTuttiFileChange = useCallback(
    (file: File | null): void => {
      setPendingTuttiFile(file);
      const requestId = ++durationDetectionRequestRef.current;
      setDurationDetectionNotice(file ? "Reading track duration…" : null);
      if (!file) return;
      void extractAudioDuration(file).then((durationSeconds) => {
        if (requestId !== durationDetectionRequestRef.current) return;
        if (durationSeconds === null) {
          setDurationDetectionNotice(
            "The track duration could not be read automatically. Enter it manually.",
          );
          return;
        }
        handleTrackDurationDetected("tutti", durationSeconds);
      });
    },
    [handleTrackDurationDetected],
  );
  useEffect(() => {
    if (!dialogOpen || !editingId) return;
    const entries = Object.entries(piece.trackFileIds).filter(
      (entry): entry is [string, string] => entry[1].length > 0,
    );
    const requestId = ++durationDetectionRequestRef.current;
    if (entries.length === 0) return;
    let cancelled = false;
    void Promise.all(
      entries.map(async ([trackKey, fileId]) => {
        const durationSeconds = await extractAudioDurationFromUrl(
          `/api/organization/files/${encodeURIComponent(fileId)}`,
        );
        return [trackKey, durationSeconds] as const;
      }),
    ).then((durations) => {
      if (cancelled || requestId !== durationDetectionRequestRef.current) return;
      // Background metadata reads only record what the tracks contain. They never
      // write into the draft, so a late resolution cannot mark the editor dirty
      // while the administrator is playing a track on another section.
      for (const [trackKey, durationSeconds] of durations)
        recordDetectedTrackDuration(trackKey, durationSeconds);
    });
    return () => {
      cancelled = true;
    };
  }, [dialogOpen, editingId, piece.trackFileIds, recordDetectedTrackDuration]);
  const expectedTrackDuration = useMemo(
    () => computeExpectedTrackDuration(trackDurationCache),
    [trackDurationCache],
  );
  const durationMismatch = useMemo(() => {
    if (expectedTrackDuration === null) return null;
    const currentSeconds = parseDuration(durationInput);
    if (currentSeconds === expectedTrackDuration) return null;
    return {
      current: durationInput.trim(),
      suggested: formatDetectedDuration(expectedTrackDuration),
    };
  }, [durationInput, expectedTrackDuration]);
  const setEditorPiece = useCallback(
    (selected: OrganizationMusicPiece, nextTab: MusicEditorTab = "details"): void => {
      setEditingId(selected.id);
      setPiece(requestFrom(selected));
      setPendingTuttiFile(null);
      setEditorTab(nextTab);
      resetDurationDetection();
      setDurationValue(durationText(selected.durationSeconds), false);
      setGenresInput(selected.genres.join(", "));
      setCopiesInput(selected.copies === null ? "" : String(selected.copies));
      setBaseline(
        draftSnapshot(
          requestFrom(selected),
          durationText(selected.durationSeconds),
          selected.genres.join(", "),
          selected.copies === null ? "" : String(selected.copies),
        ),
      );
      setDeleteConfirm(false);
      setUnlinkChildren(false);
      setMessage(null);
      setError(null);
    },
    [resetDurationDetection, setDurationValue, setError, setMessage],
  );
  const syncSavedMediaFiles = useCallback(
    (saved: OrganizationMusicPiece): void => {
      const shouldUpdateDuration = durationInput === durationText(piece.durationSeconds);
      setPiece((current) => ({
        ...current,
        ...(shouldUpdateDuration ? { durationSeconds: saved.durationSeconds } : {}),
        scoreFileIds: saved.scoreFileIds,
        trackFileIds: saved.trackFileIds,
      }));
      if (shouldUpdateDuration) {
        setDurationValue(durationText(saved.durationSeconds), false);
      }
      setBaseline((current) => {
        const parsed: unknown = JSON.parse(current.details);
        if (typeof parsed !== "object" || parsed === null || !("piece" in parsed)) {
          return current;
        }
        const prevPiece = parsed.piece;
        if (typeof prevPiece !== "object" || prevPiece === null) return current;
        const nextDetails = {
          ...parsed,
          piece: {
            ...prevPiece,
            ...(shouldUpdateDuration ? { durationSeconds: saved.durationSeconds } : {}),
            scoreFileIds: saved.scoreFileIds,
            trackFileIds: saved.trackFileIds,
          },
          ...(shouldUpdateDuration ? { duration: durationText(saved.durationSeconds) } : {}),
        };
        return { ...current, details: JSON.stringify(nextDetails) };
      });
    },
    [durationInput, piece.durationSeconds, setDurationValue],
  );
  function captureParent(movementId: string | null): void {
    if (!editingId) return;
    setParentDraft({
      id: editingId,
      piece,
      duration: durationInput,
      genres: genresInput,
      copies: copiesInput,
      baseline,
      scrollTop: editorBodyRef.current?.scrollTop ?? 0,
      movementId,
      durationAutoFillState: durationAutoFillStateRef.current,
      trackDurationCache,
      durationAutoFillLabel,
      durationDetectionNotice,
    });
  }
  function restoreParent(): void {
    if (!parentDraft) return;
    restorePositionRef.current = {
      scrollTop: parentDraft.scrollTop,
      movementId: parentDraft.movementId,
    };
    setEditingId(parentDraft.id);
    setPiece(parentDraft.piece);
    resetDurationDetection();
    durationAutoFillStateRef.current = parentDraft.durationAutoFillState;
    setTrackDurationCache(parentDraft.trackDurationCache);
    setDurationAutoFillLabel(parentDraft.durationAutoFillLabel);
    setDurationDetectionNotice(parentDraft.durationDetectionNotice);
    setDurationValue(parentDraft.duration, false);
    setGenresInput(parentDraft.genres);
    setCopiesInput(parentDraft.copies);
    setBaseline(parentDraft.baseline);
    setPendingTuttiFile(null);
    setEditorTab("movements");
    setParentDraft(null);
    setDeleteConfirm(false);
    setError(null);
    setDialogOpen(true);
  }
  async function backToParent(): Promise<void> {
    if (busy || !parentDraft) return;
    if (
      editorDirty &&
      !(await confirm({
        title: "Discard movement changes?",
        description:
          "Your movement changes will be discarded. The parent work's draft and movement order will be kept.",
        confirmLabel: "Discard and return",
        destructive: true,
      }))
    )
      return;
    restoreParent();
  }
  function openMovement(selected: OrganizationMusicPiece): void {
    if (busy || selected.parentId !== editingId) return;
    captureParent(selected.id);
    setEditorPiece(selected);
  }
  function closeDialog(): void {
    if (busy) return;
    if (parentDraft) {
      restoreParent();
      return;
    }
    setDialogOpen(false);
    setEditingId(null);
    setPiece(emptyPiece);
    setPendingTuttiFile(null);
    resetDurationDetection();
    setGenresInput("");
    setCopiesInput("");
    setDeleteConfirm(false);
    setUnlinkChildren(false);
    setError(null);
    setEditorTab("details");
  }
  function beginNew(parentId: string | null = null): void {
    if (parentId && parentId === editingId) captureParent(null);
    else setParentDraft(null);
    setEditingId(null);
    setPiece({ ...emptyPiece, parentId });
    setBaseline(draftSnapshot({ ...emptyPiece, parentId }, "", "", ""));
    setPendingTuttiFile(null);
    resetDurationDetection();
    setGenresInput("");
    setCopiesInput("");
    setEditorTab("details");
    setDeleteConfirm(false);
    setMessage(null);
    setError(null);
    setDialogOpen(true);
  }
  function commitDurationInput(value: string): string {
    const normalized = normalizeDurationInput(value);
    if (normalized !== value) setDurationValue(normalized, true);
    return normalized;
  }
  function finishSave(saved: OrganizationMusicPiece): void {
    setPieces((current) =>
      editingId
        ? current.map((candidate) => (candidate.id === saved.id ? saved : candidate))
        : [...current, saved].sort((a, b) => a.title.localeCompare(b.title)),
    );
    if (parentDraft) {
      restoreParent();
      setMessage("Movement saved.");
      return;
    }
    setEditorPiece(saved);
    setMessage("Music piece saved.");
    setDialogOpen(false);
    setEditingId(null);
    setPiece(emptyPiece);
    setPendingTuttiFile(null);
    resetDurationDetection();
  }
  async function handleSaveFailure(
    caught: unknown,
    uploadedTuttiFileId: string | null,
  ): Promise<void> {
    let nextError =
      caught instanceof AuthApiError ? caught.message : "The music piece could not be saved.";
    if (uploadedTuttiFileId) {
      try {
        await deletePrivateOrganizationFile(uploadedTuttiFileId);
      } catch {
        nextError += " The temporary Tutti track could not be reclaimed automatically.";
      }
    }
    setError(nextError);
  }
  function readValidatedSaveInputs(): {
    readonly copies: number | null;
    readonly durationSeconds: number | null;
  } | null {
    const durationSeconds = parseDuration(commitDurationInput(durationInput));
    const copies = copiesInput.trim() ? Number(copiesInput) : null;
    if (durationSeconds === undefined) {
      setError("Duration must be a time such as 4:05 or a whole number of minutes such as 4.");
      return null;
    }
    if (copies !== null && (!Number.isInteger(copies) || copies < 0 || copies > 1_000_000)) {
      setError("Copies must be a whole number from 0 through 1,000,000.");
      return null;
    }
    return { copies, durationSeconds };
  }
  async function save(): Promise<void> {
    const currentRoster = roster;
    if (!currentRoster) {
      setError("Roster configuration is still loading.");
      return;
    }
    const validated = readValidatedSaveInputs();
    if (!validated) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    let uploadedTuttiFileId: string | null = null;
    let createdPiece: OrganizationMusicPiece | null = null;
    const isNewTopLevel = !editingId && !parentDraft;
    try {
      const request: OrganizationMusicPieceRequest = {
        ...piece,
        movementOrder: movementOrderForSave(piece, pieces, editingId),
        copies: validated.copies,
        durationSeconds: validated.durationSeconds,
        genres: uniqueLabels(genresInput),
      };
      if (!editingId && pendingTuttiFile) {
        const uploaded = await uploadPrivateOrganizationFile(
          pendingTuttiFile,
          learningTrackFileName(piece.title, "tutti", currentRoster),
        );
        uploadedTuttiFileId = uploaded.id;
        request.trackFileIds = { ...request.trackFileIds, tutti: uploaded.id };
      }
      const saved = editingId
        ? await updateOrganizationMusicPiece(editingId, request)
        : await createOrganizationMusicPiece(request);
      if (isNewTopLevel) createdPiece = saved;
      finishSave(saved);
    } catch (caught: unknown) {
      await handleSaveFailure(caught, uploadedTuttiFileId);
    } finally {
      setBusy(false);
    }
    if (createdPiece && onPieceCreated) {
      await onPieceCreated(createdPiece);
    }
  }
  async function remove(): Promise<void> {
    if (!editingId) return;
    setBusy(true);
    setError(null);
    try {
      await deleteOrganizationMusicPiece(editingId, unlinkChildren);
      setPieces((current) =>
        current
          .filter(({ id }) => id !== editingId)
          .map((candidate) =>
            candidate.parentId === editingId ? { ...candidate, parentId: null } : candidate,
          ),
      );
      if (parentDraft) {
        restoreParent();
        setMessage("Movement deleted.");
        return;
      }
      setDialogOpen(false);
      setEditingId(null);
      setPiece(emptyPiece);
      resetDurationDetection();
      setGenresInput("");
      setCopiesInput("");
      setDeleteConfirm(false);
      setUnlinkChildren(false);
      setMessage("Music piece deleted.");
    } catch (caught: unknown) {
      setError(
        caught instanceof AuthApiError
          ? caught.message
          : "The music piece could not be deleted. It may still be referenced.",
      );
      setDeleteConfirm(false);
    } finally {
      setBusy(false);
    }
  }
  return {
    backToParent,
    confirmationDialog,
    editorBodyRef,
    editorDirty,
    editorDirtySections,
    openMovement,
    parentEditorTitle: parentDraft?.piece.title ?? null,
    beginNew,
    closeDialog,
    copiesInput,
    deleteConfirm,
    dialogOpen,
    durationAutoFillLabel,
    durationDetectionNotice,
    durationInput,
    durationMismatch,
    editingId,
    editorTab,
    genresInput,
    handlePendingTuttiFileChange,
    handleTrackDurationDetected,
    pendingTuttiFile,
    piece,
    remove,
    save,
    setCopiesInput,
    setDeleteConfirm,
    setDialogOpen,
    setDurationValue,
    setEditingId,
    setEditorPiece,
    setEditorTab,
    setGenresInput,
    setPiece,
    setUnlinkChildren,
    syncSavedMediaFiles,
    unlinkChildren,
  };
}
