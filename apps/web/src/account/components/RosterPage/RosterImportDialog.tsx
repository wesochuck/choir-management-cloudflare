import { organizationProfileImportModeSchema } from "@choir/contracts";
import { rosterCsvColumnOptions } from "@choir/domain";

import { CsvImportDialog } from "../../CsvImportDialog";
import type { RosterPageModel } from "./hooks";

function RosterImportPreviewNotice({
  preview,
}: {
  readonly preview: NonNullable<RosterPageModel["rosterImportPreview"]>;
}) {
  return (
    <div className="notice notice--info" role="status">
      <strong>
        Preview: {String(preview.updated)} to update, {String(preview.created)} to create,{" "}
        {String(preview.unchanged)} unchanged
        {preview.skipped > 0 ? `, ${String(preview.skipped)} skipped` : ""}
        {preview.conflicts.length > 0 ? `, ${String(preview.conflicts.length)} conflict(s)` : ""}.
      </strong>
      {preview.changes.length > 0 ? (
        <ul>
          {preview.changes.slice(0, 10).map((change) => (
            <li key={change.profileId}>
              Row {String(change.row)} — <strong>{change.displayName}</strong>:{" "}
              {change.changedFields.join(", ")}
            </li>
          ))}
          {preview.changes.length > 10 ? (
            <li>…and {String(preview.changes.length - 10)} more profile(s).</li>
          ) : null}
        </ul>
      ) : null}
      {preview.conflicts.length > 0 ? (
        <ul>
          {preview.conflicts.slice(0, 5).map((item) => (
            <li key={`${String(item.row)}-${item.message}`}>
              Row {String(item.row)}: {item.message}
            </li>
          ))}
          {preview.conflicts.length > 5 ? (
            <li>…and {String(preview.conflicts.length - 5)} more conflict(s).</li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}

function RosterImportOptions({ model }: { readonly model: RosterPageModel }) {
  const {
    busy,
    handleRosterImportCreateNewChange,
    handleRosterImportModeChange,
    previewRosterImport,
    rosterImportCreateNew,
    rosterImportInspecting,
    rosterImportMode,
    rosterImportPreview,
    rosterImportPreviewing,
  } = model;
  return (
    <div className="form-stack">
      <label className="field">
        <span>When a row matches an existing ID</span>
        <select
          disabled={busy || rosterImportPreviewing}
          onChange={(event) => {
            const parsed = organizationProfileImportModeSchema.safeParse(event.target.value);
            if (parsed.success) handleRosterImportModeChange(parsed.data);
          }}
          value={rosterImportMode}
        >
          <option value="fill_blanks">Fill blanks only (safest)</option>
          <option value="overwrite_non_blank">Overwrite with non-blank CSV values</option>
          <option value="full_sync">Full sync (clear blank fields except Name)</option>
        </select>
      </label>
      <label className="checkbox-row">
        <input
          checked={rosterImportCreateNew}
          disabled={busy || rosterImportPreviewing}
          onChange={(event) => {
            handleRosterImportCreateNewChange(event.target.checked);
          }}
          type="checkbox"
        />
        Create new profiles for rows without an ID
      </label>
      <div>
        <button
          className="button button--secondary"
          disabled={busy || rosterImportInspecting || rosterImportPreviewing}
          onClick={() => {
            void previewRosterImport();
          }}
          type="button"
        >
          {rosterImportPreviewing ? "Previewing…" : "Preview changes"}
        </button>
      </div>
      {rosterImportPreview ? <RosterImportPreviewNotice preview={rosterImportPreview} /> : null}
    </div>
  );
}

export function RosterImportDialog({
  model,
  partLabel,
}: {
  readonly model: RosterPageModel;
  readonly partLabel: string;
}) {
  const {
    busy,
    closeImportDialog,
    error,
    handleRosterColumnMap,
    handleRosterImportFile,
    importDialogOpen,
    importFile,
    importRoster,
    rosterImportConfirmed,
    rosterImportHeaders,
    rosterImportInspecting,
    rosterImportInspection,
    rosterImportMappings,
    rosterImportPreviewing,
    rosterImportSamples,
    setRosterImportConfirmed,
  } = model;

  return (
    <CsvImportDialog
      busy={busy || rosterImportInspecting || rosterImportPreviewing}
      columnMappings={rosterImportMappings.map((mapping) => ({
        ...mapping,
        header: rosterImportHeaders[mapping.sourceIndex] ?? "",
        samples: rosterImportSamples.map((row) => row[mapping.sourceIndex] ?? ""),
      }))}
      columnWarnings={rosterImportInspection?.warnings ?? []}
      confirmed={rosterImportConfirmed}
      description="Upload a CSV to add or update profiles on this roster. Keep the ID column to update existing entries."
      error={error}
      extraContent={
        importFile && !rosterImportInspection?.fatalError ? (
          <RosterImportOptions model={model} />
        ) : null
      }
      file={importFile}
      helpText="New profiles are created without login access. Contact emails and phone numbers are saved; no invitations are sent. Existing account access and notification settings are preserved when updating by ID."
      invalid={Boolean(rosterImportInspection?.fatalError)}
      mappingOptions={rosterCsvColumnOptions.map((value) => ({
        label: value === "Voice Part" ? partLabel : value,
        required: value === "Name",
        value,
      }))}
      onClose={closeImportDialog}
      onConfirmationChange={setRosterImportConfirmed}
      onFileChange={handleRosterImportFile}
      onImport={() => {
        void importRoster();
      }}
      onMapColumn={handleRosterColumnMap}
      open={importDialogOpen}
      title="Import roster"
    />
  );
}
