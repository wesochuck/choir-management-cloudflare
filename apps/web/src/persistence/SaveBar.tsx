import { useState } from "react";
import { useOptionalSaveCoordinator } from "./SaveCoordinator";

function saveActionLabel(saving: boolean, error: string | null, label = "Save changes") {
  if (saving) return "Saving…";
  return error ? "Retry save" : label;
}

function SaveBarContent({
  discardAll,
  isSaving,
  saveAll,
  saveLabel,
}: {
  readonly discardAll: () => void;
  readonly isSaving: boolean;
  readonly saveAll: () => Promise<{
    readonly errors: readonly string[];
    readonly success: boolean;
  }>;
  readonly saveLabel?: string | undefined;
}) {
  const [saveError, setSaveError] = useState<string | null>(null);

  const handleSave = async () => {
    setSaveError(null);
    const result = await saveAll();
    if (!result.success && result.errors.length > 0) {
      setSaveError(result.errors.join(". "));
    }
  };

  const handleDiscard = () => {
    setSaveError(null);
    discardAll();
  };

  return (
    <div
      aria-label="Unsaved changes"
      aria-live="polite"
      className="floating-save-bar"
      role="region"
    >
      {saveError ? (
        <p className="notice notice--error" role="alert">
          {saveError}
        </p>
      ) : (
        <span>{isSaving ? "Saving changes…" : "You have unsaved changes"}</span>
      )}
      <div className="floating-save-bar__actions">
        <button
          className="button button--secondary button--small"
          disabled={isSaving}
          onClick={handleDiscard}
          type="button"
        >
          Discard
        </button>
        <button
          className="button button--primary button--small"
          disabled={isSaving}
          onClick={() => {
            void handleSave();
          }}
          type="button"
        >
          {saveActionLabel(isSaving, saveError, saveLabel)}
        </button>
      </div>
    </div>
  );
}

export function SaveBar() {
  const coordinator = useOptionalSaveCoordinator();

  if (!coordinator?.showSaveBar) return null;

  return (
    <SaveBarContent
      discardAll={coordinator.discardAll}
      isSaving={coordinator.isSaving}
      saveAll={coordinator.saveAll}
      saveLabel={coordinator.saveLabel}
    />
  );
}
