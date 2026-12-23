import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { DataTable, type DataTableColumn, Dialog, DialogClose, NumberInput } from "@choir/ui";
import type { LoudnessFailure, OrganizationMusicPiece } from "@choir/contracts";
import { queryKeys } from "../../api/queryKeys";
import {
  loudnessAnalysisEnabled,
  pauseLoudnessAnalysis,
  loudnessRequest,
  runLoudnessBatch,
  statusesSchema,
} from "./client";

import { AppLink } from "../components/AuthenticatedShell/navigation";
import { lazyWithRetry } from "../../offline/chunkRecovery";
const LoudnessRecordingRepair = lazyWithRetry(() =>
  import("./LoudnessRecordingRepair").then((module) => ({
    default: module.LoudnessRecordingRepair,
  })),
);

function invalidTargetLufs(value: number): boolean {
  return !Number.isFinite(value) || value < -30 || value > -10;
}

function formatLoudnessReason(
  reasonCode: LoudnessFailure["reasonCode"],
  status: LoudnessFailure["status"],
): string {
  if (status === "unsupported") return "Unsupported format (non-MP3)";
  switch (reasonCode) {
    case "invalid_audio":
      return "Corrupt audio data";
    case "unsupported_format":
      return "Unsupported format";
    case "processing_limit":
      return "Decode timed out (10 min)";
    case "analysis_unavailable":
      return "Decoder unavailable";
    default:
      return "Analysis failed";
  }
}

function formatLoudnessStatusLabel(status: string): string {
  return status === "ready" ? "analyzed" : status;
}

function formatLoudnessSummary(
  isError: boolean,
  statuses: readonly { readonly count: number; readonly status: string }[] | undefined,
): string {
  if (isError) return "Audio analysis status is unavailable.";
  if (!statuses) return "";
  return (
    statuses
      .map((row) => `${String(row.count)} ${formatLoudnessStatusLabel(row.status)}`)
      .join(" · ") || "No recordings analyzed yet."
  );
}

function useLoudnessStatusQuery() {
  const enabled = loudnessAnalysisEnabled();
  const statusQuery = useQuery({
    enabled,
    queryFn: async ({ signal }) =>
      statusesSchema.parse(await loudnessRequest("", undefined, signal)),
    queryKey: queryKeys.organization.loudnessStatuses,
    refetchInterval: 5_000,
    refetchIntervalInBackground: false,
  });
  return {
    failures: statusQuery.data?.failures ?? ([] as readonly LoudnessFailure[]),
    summary: formatLoudnessSummary(statusQuery.isError, statusQuery.data?.statuses),
  };
}

export function LoudnessAnalysisPanel({
  pieces = [],
  navigate,
  targetLufs = -18,
  onTargetChange,
  saving = false,
  onPieceSaved,
}: {
  readonly pieces?: readonly OrganizationMusicPiece[];
  readonly navigate?: (href: string) => void;
  readonly targetLufs?: number;
  readonly onTargetChange?: (value: number) => void;
  readonly saving?: boolean;
  readonly onPieceSaved?: (piece: OrganizationMusicPiece) => void;
}) {
  const [repair, setRepair] = useState<LoudnessFailure | null>(null);
  const piecesByFile = useMemo(() => {
    const map = new Map<string, OrganizationMusicPiece[]>();
    for (const piece of pieces)
      for (const id of new Set(Object.values(piece.trackFileIds))) {
        const matches = map.get(id) ?? [];
        matches.push(piece);
        map.set(id, matches);
      }
    return map;
  }, [pieces]);
  const queryClient = useQueryClient();
  const controller = useRef<AbortController | null>(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);
  const { failures, summary } = useLoudnessStatusQuery();
  useEffect(() => {
    return () => {
      controller.current?.abort();
    };
  }, []);
  const run = useCallback(
    async (mode: "resume" | "retry_failed" | "reanalyze_all", fileId?: string) => {
      if (controller.current) return;
      const next = new AbortController();
      controller.current = next;
      setRunning(true);
      setError("");
      try {
        await runLoudnessBatch({ mode, fileId }, next.signal, setProgress);
      } catch (caught: unknown) {
        if (!next.signal.aborted)
          setError(caught instanceof Error ? caught.message : "Audio analysis failed.");
      } finally {
        setRunning(false);
        controller.current = null;
        void queryClient.invalidateQueries({ queryKey: queryKeys.organization.loudnessStatuses });
      }
    },
    [queryClient],
  );

  const failureColumns: readonly DataTableColumn<LoudnessFailure>[] = useMemo(
    () => [
      {
        header: "Piece",
        id: "piece",
        mobileLabel: "Piece",
        sortValue: (row) => row.pieceTitle,
        render: (row) =>
          navigate && piecesByFile.has(row.fileId) ? (
            <div className="form-stack">
              {piecesByFile.get(row.fileId)?.map((piece) => (
                <AppLink
                  className="text-link underline"
                  key={piece.id}
                  href={`/admin/library?${new URLSearchParams({ pieceId: piece.id, returnTo: "/admin/library/settings" }).toString()}`}
                  onNavigate={navigate}
                >
                  {piece.title}
                </AppLink>
              ))}
            </div>
          ) : (
            <span>{row.pieceTitle}</span>
          ),
      },
      {
        header: "File",
        id: "file",
        mobileLabel: "File",
        sortValue: (row) => row.fileName,
        render: (row) => <span>{row.fileName}</span>,
      },
      {
        header: "Issue",
        id: "issue",
        mobileLabel: "Issue",
        sortValue: (row) => formatLoudnessReason(row.reasonCode, row.status),
        render: (row) => <span>{formatLoudnessReason(row.reasonCode, row.status)}</span>,
      },
      {
        align: "right",
        header: "Action",
        id: "action",
        mobileLabel: "Action",
        render: (row) => (
          <div className="table-actions">
            <a
              className="button button--secondary button--small"
              download={row.fileName}
              href={`/api/organization/files/${encodeURIComponent(row.fileId)}`}
            >
              Download
            </a>
            <button
              className="button button--secondary button--small"
              type="button"
              disabled={running || !piecesByFile.has(row.fileId)}
              onClick={() => {
                setRepair(row);
              }}
              aria-label={`Replace recording ${row.fileName}`}
            >
              Replace file
            </button>
            {row.status === "failed" ? (
              <button
                aria-label={`Retry analysis for ${row.pieceTitle} - ${row.fileName}`}
                className="text-button"
                disabled={running}
                onClick={() => void run("retry_failed", row.fileId)}
                type="button"
              >
                Retry
              </button>
            ) : (
              <span className="field-help">Original volume</span>
            )}
          </div>
        ),
      },
    ],
    [navigate, piecesByFile, run, running],
  );

  if (!loudnessAnalysisEnabled()) return null;

  return (
    <fieldset aria-labelledby="audio-loudness-heading" className="music-settings__row">
      <legend className="sr-only">Practice recording loudness</legend>
      <div className="music-settings__row-grid">
        <div className="music-settings__row-heading">
          <h2 className="music-settings__title" id="audio-loudness-heading">
            Practice recording loudness
          </h2>
          <p className="music-settings__subtitle">Audio normalization</p>
        </div>
        <div className="music-settings__row-body">
          <p>
            Analyze attached MP3s in this browser to bring practice volumes closer together.
            Originals and musical dynamics stay unchanged. Recordings with high peaks may remain
            quieter.
          </p>
          {onTargetChange ? (
            <div className="form-stack">
              <div className="music-settings__inline-field">
                <label className="music-settings__inline-field" htmlFor="practice-target-lufs">
                  <span>Target loudness (LUFS)</span>
                  <NumberInput
                    className="music-settings__number-input"
                    id="practice-target-lufs"
                    min="-30"
                    max="-10"
                    step="0.5"
                    value={targetLufs}
                    disabled={saving}
                    aria-invalid={invalidTargetLufs(targetLufs) || undefined}
                    aria-describedby="practice-target-help"
                    onChange={(event) => {
                      onTargetChange(Number(event.target.value));
                    }}
                  />
                </label>
                <button
                  className="text-button"
                  type="button"
                  disabled={saving || targetLufs === -18}
                  onClick={() => {
                    onTargetChange(-18);
                  }}
                >
                  Reset to −18 LUFS
                </button>
              </div>
              <p className="field-help music-settings__help" id="practice-target-help">
                Default: −18 LUFS. Range: −30 to −10. Less-negative values are louder. Applies when
                recordings are next loaded; existing measurements are reused. Peak protection may
                limit the result.
              </p>
            </div>
          ) : null}
          <p role="status">
            {summary} {progress}
          </p>
          {error ? <p role="alert">{error}</p> : null}
          <div className="button-row">
            <button
              className="button button--secondary"
              disabled={running}
              onClick={() => void run("resume")}
              type="button"
            >
              Start / Resume analysis
            </button>
            <button
              className="button button--secondary"
              onClick={() => {
                controller.current?.abort();
                pauseLoudnessAnalysis();
              }}
              type="button"
            >
              Pause
            </button>
            <button
              className="button button--secondary"
              disabled={running}
              onClick={() => void run("retry_failed")}
              type="button"
            >
              Retry failed
            </button>
            <button
              className="button button--secondary"
              disabled={running}
              onClick={() => {
                setConfirm(true);
              }}
              type="button"
            >
              Reanalyze all
            </button>
          </div>
          {failures.length > 0 ? (
            <div className="loudness-failures form-stack">
              <h3>Failed or unsupported recordings</h3>
              <p className="field-help">
                The following recordings could not be normalized. Singers will hear them at their
                original volume.
              </p>
              <DataTable<LoudnessFailure>
                columns={failureColumns}
                emptyMessage="No failed recordings."
                initialSort={{ columnId: "piece", direction: "asc" }}
                keySelector={(row) => row.fileId}
                rows={failures}
              />
            </div>
          ) : null}
        </div>
      </div>
      {repair ? (
        <Suspense fallback={<p role="status">Loading recording controls…</p>}>
          <LoudnessRecordingRepair
            failure={repair}
            pieces={piecesByFile.get(repair.fileId) ?? []}
            onClose={() => {
              setRepair(null);
            }}
            onSaved={(piece) => {
              onPieceSaved?.(piece);
              void queryClient.invalidateQueries({
                queryKey: queryKeys.organization.loudnessStatuses,
              });
            }}
          />
        </Suspense>
      ) : null}
      <Dialog
        open={confirm}
        onClose={() => {
          setConfirm(false);
        }}
        title="Reanalyze all recordings"
      >
        <p>
          Replace existing measurements by analyzing every attached MP3 again? Keep this page open
          while processing.
        </p>
        <div className="dialog__actions">
          <DialogClose asChild>
            <button className="button button--secondary" type="button">
              Cancel
            </button>
          </DialogClose>
          <button
            className="button button--danger"
            onClick={() => {
              setConfirm(false);
              void run("reanalyze_all");
            }}
            type="button"
          >
            Reanalyze all
          </button>
        </div>
      </Dialog>
    </fieldset>
  );
}
