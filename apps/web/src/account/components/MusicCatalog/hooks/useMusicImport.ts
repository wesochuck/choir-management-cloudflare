import {
  withCsvExportTimestamp,
  timestampedExportFilename,
  inspectMusicCsv,
  mapMusicCsvColumns,
  musicCsvColumnForHeader,
  type CsvColumnMapping,
  type MusicCsvInspection,
} from "@choir/domain";
import { useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { AuthApiError } from "../../../../api/client";
import { importOrganizationMusicCsv, listOrganizationMusic } from "../../../../api/music";
import type {
  OrganizationMusicImportMode,
  OrganizationMusicImportResponse,
  OrganizationMusicPiece,
} from "@choir/contracts";

type MusicImportSummary = Omit<OrganizationMusicImportResponse, "requestId">;

function remapInspectionWarnings(
  inspection: MusicCsvInspection,
  mappings: readonly CsvColumnMapping[],
): MusicCsvInspection {
  const kept = mappings.filter(({ targetHeader }) => targetHeader !== null);
  return {
    ...inspection,
    warnings: inspection.warnings.map((warning) => ({
      ...warning,
      sourceIndex: kept[warning.sourceIndex]?.sourceIndex ?? warning.sourceIndex,
    })),
  };
}

function formatImportCompletion(result: MusicImportSummary): string {
  const parts: string[] = [];
  if (result.created > 0) parts.push(`${String(result.created)} created`);
  if (result.updated > 0) parts.push(`${String(result.updated)} updated`);
  if (parts.length === 0) parts.push(`${String(result.imported)} imported`);
  if (result.unchanged > 0) parts.push(`${String(result.unchanged)} unchanged`);
  if (result.skipped > 0) parts.push(`${String(result.skipped)} skipped`);
  return `Music catalog import complete: ${parts.join(", ")}.`;
}

export function useMusicImport({
  timezone,
  busy,
  setBusy,
  setError,
  setMessage,
  setPieces,
}: {
  readonly timezone: string | undefined;
  readonly busy: boolean;
  readonly setBusy: (value: boolean) => void;
  readonly setError: (value: string | null) => void;
  readonly setMessage: (value: ReactNode) => void;
  readonly setPieces: Dispatch<SetStateAction<readonly OrganizationMusicPiece[]>>;
}) {
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [lastImportErrors, setLastImportErrors] = useState<
    readonly { readonly reason: string; readonly row: number }[]
  >([]);
  const [musicImportCsv, setMusicImportCsv] = useState("");
  const [musicImportHeaders, setMusicImportHeaders] = useState<readonly string[]>([]);
  const [musicImportMappings, setMusicImportMappings] = useState<readonly CsvColumnMapping[]>([]);
  const [musicImportInspection, setMusicImportInspection] = useState<MusicCsvInspection | null>(
    null,
  );
  const [musicImportConfirmed, setMusicImportConfirmed] = useState(false);
  const [musicImportInspecting, setMusicImportInspecting] = useState(false);
  const [musicImportMode, setMusicImportMode] =
    useState<OrganizationMusicImportMode>("fill_blanks");
  const [musicImportCreateNew, setMusicImportCreateNew] = useState(true);
  const [musicImportPreview, setMusicImportPreview] = useState<MusicImportSummary | null>(null);
  const [musicImportPreviewing, setMusicImportPreviewing] = useState(false);

  function resetDialogState(): void {
    setImportFile(null);
    setMusicImportCsv("");
    setMusicImportHeaders([]);
    setMusicImportMappings([]);
    setMusicImportInspection(null);
    setMusicImportConfirmed(false);
    setMusicImportInspecting(false);
    setMusicImportMode("fill_blanks");
    setMusicImportCreateNew(true);
    setMusicImportPreview(null);
    setMusicImportPreviewing(false);
  }

  function closeImportDialog(): void {
    if (busy || musicImportPreviewing) return;
    setImportDialogOpen(false);
    resetDialogState();
    setLastImportErrors([]);
  }

  function handleMusicImportFile(file: File | null): void {
    setImportFile(file);
    setMusicImportCsv("");
    setMusicImportHeaders([]);
    setMusicImportMappings([]);
    setMusicImportInspection(null);
    setMusicImportConfirmed(false);
    setMusicImportPreview(null);
    setError(null);
    setMusicImportInspecting(Boolean(file));
    if (!file) return;
    void file
      .text()
      .then((csv) => {
        const initialInspection = inspectMusicCsv(csv);
        const mappings = initialInspection.headers.map((header, sourceIndex) => ({
          sourceIndex,
          targetHeader: musicCsvColumnForHeader(header),
        }));
        setMusicImportCsv(csv);
        setMusicImportHeaders(initialInspection.headers);
        setMusicImportMappings(mappings);
        const inspection = remapInspectionWarnings(
          inspectMusicCsv(mapMusicCsvColumns(csv, mappings)),
          mappings,
        );
        setMusicImportInspection(inspection);
        if (inspection.fatalError) setError(inspection.fatalError);
      })
      .catch(() => {
        setError("The CSV could not be read.");
      })
      .finally(() => {
        setMusicImportInspecting(false);
      });
  }

  function handleMusicColumnMap(sourceIndex: number, targetHeader: string | null): void {
    const nextMappings = musicImportMappings.map((mapping) =>
      mapping.sourceIndex === sourceIndex ? { ...mapping, targetHeader } : mapping,
    );
    setMusicImportMappings(nextMappings);
    setMusicImportConfirmed(false);
    setMusicImportPreview(null);
    setMusicImportInspection(
      remapInspectionWarnings(
        inspectMusicCsv(mapMusicCsvColumns(musicImportCsv, nextMappings)),
        nextMappings,
      ),
    );
  }

  function handleMusicImportModeChange(mode: OrganizationMusicImportMode): void {
    setMusicImportMode(mode);
    setMusicImportPreview(null);
  }

  function handleMusicImportCreateNewChange(createNew: boolean): void {
    setMusicImportCreateNew(createNew);
    setMusicImportPreview(null);
  }

  async function previewMusicImport(): Promise<void> {
    if (!musicImportCsv) return;
    setMusicImportPreviewing(true);
    setError(null);
    try {
      const mappedCsv = mapMusicCsvColumns(musicImportCsv, musicImportMappings);
      const preview = await importOrganizationMusicCsv(mappedCsv, {
        createNew: musicImportCreateNew,
        dryRun: true,
        mode: musicImportMode,
      });
      setMusicImportPreview(preview);
    } catch (caught: unknown) {
      setError(
        caught instanceof AuthApiError ? caught.message : "The music CSV could not be previewed.",
      );
    } finally {
      setMusicImportPreviewing(false);
    }
  }

  async function importCsv(): Promise<void> {
    if (!importFile) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const csv = await importFile.text();
      const result = await importOrganizationMusicCsv(
        mapMusicCsvColumns(csv, musicImportMappings),
        { createNew: musicImportCreateNew, mode: musicImportMode },
      );
      setPieces(await listOrganizationMusic());
      setImportDialogOpen(false);
      resetDialogState();
      setMessage(formatImportCompletion(result));
      setLastImportErrors(result.errors);
    } catch (caught: unknown) {
      setError(
        caught instanceof AuthApiError ? caught.message : "The music CSV could not be imported.",
      );
    } finally {
      setBusy(false);
    }
  }

  function downloadImportErrors(): void {
    if (lastImportErrors.length === 0) return;
    if (!timezone) {
      setError("The Organization timezone is unavailable. Reload and try again.");
      return;
    }
    const header = "Row,Reason";
    const rows = lastImportErrors.map(
      ({ reason, row }) => `${String(row)},"${reason.replaceAll('"', '""')}"`,
    );
    const csv = [header, ...rows].join("\n");
    const createdAt = new Date();
    const blob = new Blob([withCsvExportTimestamp(csv, createdAt, timezone)], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = timestampedExportFilename("music_import_errors.csv", createdAt, timezone);
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return {
    closeImportDialog,
    downloadImportErrors,
    handleMusicColumnMap,
    handleMusicImportCreateNewChange,
    handleMusicImportFile,
    handleMusicImportModeChange,
    importCsv,
    importDialogOpen,
    importFile,
    lastImportErrors,
    musicImportConfirmed,
    musicImportCreateNew,
    musicImportCsv,
    musicImportHeaders,
    musicImportInspecting,
    musicImportInspection,
    musicImportMappings,
    musicImportMode,
    musicImportPreview,
    musicImportPreviewing,
    previewMusicImport,
    setImportDialogOpen,
    setMusicImportConfirmed,
  };
}
