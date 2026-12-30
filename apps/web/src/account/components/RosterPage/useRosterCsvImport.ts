import type {
  OrganizationProfileImportMode,
  OrganizationProfileImportResponse,
} from "@choir/contracts";
import {
  inspectRosterCsv,
  mapRosterCsvColumns,
  rosterCsvColumnForHeader,
  type CsvColumnMapping,
  type RosterCsvInspection,
} from "@choir/domain";
import { useState, type Dispatch, type SetStateAction } from "react";

import { AuthApiError } from "../../../api/client";
import { importOrganizationProfilesCsv, listOrganizationProfiles } from "../../../api/profiles";
import type { RosterState } from "./types";

type RosterImportSummary = Omit<OrganizationProfileImportResponse, "requestId">;

function formatRosterImportCompletion(result: RosterImportSummary): string {
  const parts: string[] = [];
  if (result.updated > 0) parts.push(`${String(result.updated)} updated`);
  if (result.created > 0) parts.push(`${String(result.created)} created`);
  if (parts.length === 0) parts.push(`${String(result.imported)} imported`);
  if (result.unchanged > 0) parts.push(`${String(result.unchanged)} unchanged`);
  if (result.skipped > 0 && result.skipped !== result.conflicts.length) {
    parts.push(`${String(result.skipped)} skipped`);
  }
  const conflictSuffix =
    result.conflicts.length > 0
      ? ` ${String(result.conflicts.length)} conflicting row(s) skipped.${result.conflicts
          .map((conflict) => ` Row ${String(conflict.row)}: ${conflict.message}`)
          .join("")}`
      : "";
  return `Roster import complete: ${parts.join(", ")}. ${String(result.emailsPersisted)} email(s) and ${String(result.phonesPersisted)} phone(s) saved.${conflictSuffix}`;
}

export function useRosterCsvImport({
  busy,
  performerLabel,
  roster,
  setBusy,
  setError,
  setRoster,
  setSuccess,
}: {
  readonly busy: boolean;
  readonly performerLabel: string;
  readonly roster: RosterState;
  readonly setBusy: Dispatch<SetStateAction<boolean>>;
  readonly setError: Dispatch<SetStateAction<string | null>>;
  readonly setRoster: Dispatch<SetStateAction<RosterState>>;
  readonly setSuccess: Dispatch<SetStateAction<string | null>>;
}) {
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [rosterImportCsv, setRosterImportCsv] = useState("");
  const [rosterImportHeaders, setRosterImportHeaders] = useState<readonly string[]>([]);
  const [rosterImportMappings, setRosterImportMappings] = useState<readonly CsvColumnMapping[]>([]);
  const [rosterImportInspection, setRosterImportInspection] = useState<RosterCsvInspection | null>(
    null,
  );
  const [rosterImportConfirmed, setRosterImportConfirmed] = useState(false);
  const [rosterImportInspecting, setRosterImportInspecting] = useState(false);
  const [rosterImportMode, setRosterImportMode] =
    useState<OrganizationProfileImportMode>("fill_blanks");
  const [rosterImportCreateNew, setRosterImportCreateNew] = useState(true);
  const [rosterImportPreview, setRosterImportPreview] = useState<RosterImportSummary | null>(null);
  const [rosterImportPreviewing, setRosterImportPreviewing] = useState(false);

  function resetDialogState() {
    setImportFile(null);
    setRosterImportCsv("");
    setRosterImportHeaders([]);
    setRosterImportMappings([]);
    setRosterImportInspection(null);
    setRosterImportConfirmed(false);
    setRosterImportInspecting(false);
    setRosterImportMode("fill_blanks");
    setRosterImportCreateNew(true);
    setRosterImportPreview(null);
    setRosterImportPreviewing(false);
  }

  function closeImportDialog() {
    if (busy || rosterImportPreviewing) return;
    setImportDialogOpen(false);
    resetDialogState();
  }

  function handleRosterImportFile(file: File | null): void {
    setImportFile(file);
    setRosterImportCsv("");
    setRosterImportHeaders([]);
    setRosterImportMappings([]);
    setRosterImportInspection(null);
    setRosterImportConfirmed(false);
    setRosterImportPreview(null);
    setRosterImportInspecting(Boolean(file));
    setError(null);
    if (!file) return;
    const configuredVoiceParts =
      roster.status === "ready" ? roster.configuration.voiceParts : undefined;
    void file
      .text()
      .then((csv) => {
        const initialInspection = inspectRosterCsv(csv, performerLabel, configuredVoiceParts);
        const mappings = initialInspection.headers.map((header, sourceIndex) => ({
          sourceIndex,
          targetHeader: rosterCsvColumnForHeader(header, performerLabel),
        }));
        setRosterImportCsv(csv);
        setRosterImportHeaders(initialInspection.headers);
        setRosterImportMappings(mappings);
        const inspection = inspectRosterCsv(
          mapRosterCsvColumns(csv, mappings),
          performerLabel,
          configuredVoiceParts,
        );
        setRosterImportInspection(inspection);
        if (inspection.fatalError) setError(inspection.fatalError);
      })
      .catch(() => {
        setError("The CSV could not be read.");
      })
      .finally(() => {
        setRosterImportInspecting(false);
      });
  }

  function handleRosterColumnMap(sourceIndex: number, targetHeader: string | null): void {
    const nextMappings = rosterImportMappings.map((mapping) =>
      mapping.sourceIndex === sourceIndex ? { ...mapping, targetHeader } : mapping,
    );
    setRosterImportMappings(nextMappings);
    setRosterImportConfirmed(false);
    setRosterImportPreview(null);
    const configuredVoiceParts =
      roster.status === "ready" ? roster.configuration.voiceParts : undefined;
    const nextInspection = inspectRosterCsv(
      mapRosterCsvColumns(rosterImportCsv, nextMappings),
      performerLabel,
      configuredVoiceParts,
    );
    setRosterImportInspection(nextInspection);
    setError(nextInspection.fatalError);
  }

  function handleRosterImportModeChange(mode: OrganizationProfileImportMode): void {
    setRosterImportMode(mode);
    setRosterImportPreview(null);
  }

  function handleRosterImportCreateNewChange(createNew: boolean): void {
    setRosterImportCreateNew(createNew);
    setRosterImportPreview(null);
  }

  async function previewRosterImport(): Promise<void> {
    if (!rosterImportCsv) return;
    setRosterImportPreviewing(true);
    setError(null);
    try {
      const mappedCsv = mapRosterCsvColumns(rosterImportCsv, rosterImportMappings);
      const preview = await importOrganizationProfilesCsv(mappedCsv, {
        createNew: rosterImportCreateNew,
        dryRun: true,
        mode: rosterImportMode,
      });
      setRosterImportPreview(preview);
    } catch (caught: unknown) {
      setError(
        caught instanceof AuthApiError ? caught.message : "The roster CSV could not be previewed.",
      );
    } finally {
      setRosterImportPreviewing(false);
    }
  }

  async function importRoster() {
    if (!importFile) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const result = await importOrganizationProfilesCsv(
        mapRosterCsvColumns(await importFile.text(), rosterImportMappings),
        { createNew: rosterImportCreateNew, mode: rosterImportMode },
      );
      const profiles = await listOrganizationProfiles();
      setRoster((current) => (current.status === "ready" ? { ...current, profiles } : current));
      setImportDialogOpen(false);
      resetDialogState();
      setSuccess(formatRosterImportCompletion(result));
    } catch (importError: unknown) {
      setError(
        importError instanceof AuthApiError
          ? importError.message
          : "The roster CSV could not be imported.",
      );
    } finally {
      setBusy(false);
    }
  }

  return {
    closeImportDialog,
    handleRosterColumnMap,
    handleRosterImportCreateNewChange,
    handleRosterImportFile,
    handleRosterImportModeChange,
    importDialogOpen,
    importFile,
    importRoster,
    previewRosterImport,
    rosterImportConfirmed,
    rosterImportCreateNew,
    rosterImportHeaders,
    rosterImportInspecting,
    rosterImportInspection,
    rosterImportMappings,
    rosterImportMode,
    rosterImportPreview,
    rosterImportPreviewing,
    rosterImportSamples: rosterImportCsv
      ? (inspectRosterCsv(rosterImportCsv, performerLabel).samples ?? [])
      : [],
    setImportDialogOpen,
    setRosterImportConfirmed,
  };
}
