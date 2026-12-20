import { Dialog, DialogClose } from "@choir/ui";
import { useEffect, useId, useRef, useState, type ReactNode, type SyntheticEvent } from "react";

import { UnusualTimeInput } from "../../../shared/UnusualTimeInput";

const MAX_POLL_OPTIONS = 100;
const MIN_POLL_OPTIONS = 2;
const TITLE_MAX_LENGTH = 500;
const DESCRIPTION_MAX_LENGTH = 10_000;
const DESCRIPTION_COUNTER_THRESHOLD = 8_000;

export interface PollFieldErrors {
  readonly expiresAt?: string | undefined;
  readonly form?: string | undefined;
  readonly invalidOptionIndices?: readonly number[] | undefined;
  readonly options?: string | undefined;
  readonly title?: string | undefined;
}

function getLocalTimezoneLabel(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Local time";
  } catch {
    return "Local time";
  }
}

function formatDateTimeLocal(date: Date): string {
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60_000).toISOString().slice(0, 16);
}

function computePresetDateTimeLocal(preset: {
  readonly days?: number;
  readonly endOfMonth?: boolean;
}): string {
  const date = new Date();
  if (preset.endOfMonth) {
    date.setMonth(date.getMonth() + 1, 0);
  } else if (typeof preset.days === "number") {
    date.setDate(date.getDate() + preset.days);
  }
  date.setHours(23, 59, 0, 0);
  return formatDateTimeLocal(date);
}

function formatPreviewExpiry(value: string): string {
  if (!value) return "No expiration set";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Invalid expiration";
  return `Closes ${date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}`;
}

function PollOptionsFieldset({
  editingPollHasResponses,
  invalidOptionIndices,
  multipleChoice,
  onAddOption,
  onMoveOption,
  onMultipleChoiceChange,
  onOptionsChange,
  onRemoveOption,
  options,
  optionsError,
  optionsErrorId,
}: {
  readonly editingPollHasResponses: boolean;
  readonly invalidOptionIndices: ReadonlySet<number>;
  readonly multipleChoice: boolean;
  readonly onAddOption: () => void;
  readonly onMoveOption: (index: number, direction: -1 | 1) => void;
  readonly onMultipleChoiceChange?: ((val: boolean) => void) | undefined;
  readonly onOptionsChange: (val: string[]) => void;
  readonly onRemoveOption: (index: number) => void;
  readonly options: readonly string[];
  readonly optionsError?: string | undefined;
  readonly optionsErrorId: string;
}) {
  const optionInputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const pendingFocusIndexRef = useRef<number | null>(null);

  useEffect(() => {
    const focusIndex = pendingFocusIndexRef.current;
    if (focusIndex === null) return;
    pendingFocusIndexRef.current = null;
    optionInputRefs.current[focusIndex]?.focus();
  }, [options.length]);

  const canAddMore = !editingPollHasResponses && options.length < MAX_POLL_OPTIONS;
  const canRemove = !editingPollHasResponses && options.length > MIN_POLL_OPTIONS;

  return (
    <fieldset className="m-0 border-0 p-0 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <legend className="p-0 text-sm font-semibold">
          Options <span className="font-normal text-xs opacity-75">(2 to 100)</span>
        </legend>
        {onMultipleChoiceChange ? (
          <label className="checkbox-row text-xs">
            <input
              checked={multipleChoice}
              disabled={editingPollHasResponses}
              onChange={(event) => {
                onMultipleChoiceChange(event.target.checked);
              }}
              type="checkbox"
            />
            Allow multiple selections
          </label>
        ) : null}
      </div>

      <div className="space-y-2">
        {options.map((option, index) => {
          const isInvalid = invalidOptionIndices.has(index);
          const labelText = `Option ${String(index + 1)}`;
          return (
            <div className="flex items-center gap-2" key={index}>
              <span
                aria-hidden="true"
                className="w-5 shrink-0 text-center text-xs tabular-nums opacity-70"
                title={editingPollHasResponses ? "Locked because responses exist" : labelText}
              >
                {editingPollHasResponses ? "🔒" : String(index + 1)}
              </span>
              <input
                aria-describedby={isInvalid || optionsError ? optionsErrorId : undefined}
                aria-invalid={isInvalid || Boolean(optionsError)}
                aria-label={labelText}
                className="min-w-0 flex-1"
                disabled={editingPollHasResponses}
                maxLength={500}
                onChange={(event) => {
                  onOptionsChange(
                    options.map((value, optionIndex) =>
                      optionIndex === index ? event.target.value : value,
                    ),
                  );
                }}
                placeholder={labelText}
                ref={(node) => {
                  optionInputRefs.current[index] = node;
                }}
                required
                value={option}
              />
              {!editingPollHasResponses ? (
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    aria-label={`Move ${labelText} up`}
                    className="button button--secondary button--control-height !w-10 !min-w-0 !px-0 text-sm"
                    disabled={index === 0}
                    onClick={() => {
                      onMoveOption(index, -1);
                    }}
                    title="Move up"
                    type="button"
                  >
                    ↑
                  </button>
                  <button
                    aria-label={`Remove ${labelText}`}
                    className="button button--secondary button--control-height !w-10 !min-w-0 !px-0 text-sm"
                    disabled={!canRemove}
                    onClick={() => {
                      onRemoveOption(index);
                    }}
                    title={canRemove ? "Remove option" : "At least 2 options required"}
                    type="button"
                  >
                    ✕
                  </button>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      {optionsError ? (
        <p className="notice notice--error text-xs" id={optionsErrorId} role="alert">
          {optionsError}
        </p>
      ) : null}

      {!editingPollHasResponses ? (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            className="button button--secondary button--small whitespace-nowrap"
            disabled={!canAddMore}
            onClick={() => {
              pendingFocusIndexRef.current = options.length;
              onAddOption();
            }}
            type="button"
          >
            + Add option
          </button>
          <button
            className="button button--secondary button--small whitespace-nowrap"
            onClick={() => {
              onOptionsChange(["Yes", "No"]);
            }}
            type="button"
          >
            Use Yes / No
          </button>
          <button
            className="button button--secondary button--small whitespace-nowrap"
            onClick={() => {
              onOptionsChange(["Yes", "Maybe", "No"]);
            }}
            type="button"
          >
            Use Yes / Maybe / No
          </button>
        </div>
      ) : null}
    </fieldset>
  );
}

function PollMemberPreview({
  description,
  expiresAt,
  multipleChoice,
  options,
  title,
}: {
  readonly description: string;
  readonly expiresAt: string;
  readonly multipleChoice: boolean;
  readonly options: readonly string[];
  readonly title: string;
}) {
  const [selected, setSelected] = useState<ReadonlySet<number>>(() => new Set());

  const trimmedTitle = title.trim();
  const trimmedDesc = description.trim();

  function togglePreviewOption(index: number): void {
    setSelected((prev) => {
      if (multipleChoice) {
        const next = new Set(prev);
        if (next.has(index)) next.delete(index);
        else next.add(index);
        return next;
      }
      return new Set([index]);
    });
  }

  return (
    <aside
      aria-label="Member voting preview"
      className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-elevated,var(--color-surface))] p-4 space-y-4 lg:sticky lg:top-0"
    >
      <div className="flex items-center justify-between gap-3 border-b border-[var(--color-border)] pb-3">
        <h3 className="m-0 text-sm font-semibold">Member voting preview</h3>
        <span className="badge shrink-0 whitespace-nowrap text-xs">
          {multipleChoice ? "Multiple choice" : "Single choice"}
        </span>
      </div>

      <div className="space-y-1">
        <p className={`m-0 text-sm font-semibold leading-snug ${trimmedTitle ? "" : "opacity-50"}`}>
          {trimmedTitle || "Untitled poll question"}
        </p>
        {trimmedDesc ? (
          <p className="m-0 text-xs opacity-80 whitespace-pre-wrap">{trimmedDesc}</p>
        ) : null}
      </div>

      <div className="space-y-2">
        {options.map((option, index) => {
          const isSelected = selected.has(index);
          const displayLabel = option.trim() || `Option ${String(index + 1)}`;
          return (
            <button
              aria-pressed={isSelected}
              className={`flex w-full items-center gap-2.5 rounded-md border px-3 py-2 text-left text-sm transition ${
                isSelected
                  ? "border-[var(--color-primary)] font-medium"
                  : "border-[var(--color-border)]"
              }`}
              key={index}
              onClick={() => {
                togglePreviewOption(index);
              }}
              type="button"
            >
              <span
                aria-hidden="true"
                className={`inline-flex h-4 w-4 shrink-0 items-center justify-center border text-xs ${
                  multipleChoice ? "rounded" : "rounded-full"
                } ${
                  isSelected
                    ? "border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-primary-contrast,#fff)]"
                    : "border-[var(--color-border)]"
                }`}
              >
                {isSelected ? (multipleChoice ? "✓" : "•") : ""}
              </span>
              <span className={option.trim() ? "" : "italic opacity-60"}>{displayLabel}</span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] pt-3">
        <span className="text-xs opacity-75 whitespace-nowrap">
          {formatPreviewExpiry(expiresAt)}
        </span>
        <span className="button button--primary button--small pointer-events-none shrink-0 whitespace-nowrap opacity-85">
          Submit vote
        </span>
      </div>
    </aside>
  );
}

function PollEditDialogFooter({
  archiving,
  canArchive,
  confirmingArchive,
  formId,
  isEditing,
  onRequestArchive,
  onSaveAndShare,
  saveLabel,
  saving,
}: {
  readonly archiving: boolean;
  readonly canArchive: boolean;
  readonly confirmingArchive: boolean;
  readonly formId: string;
  readonly isEditing: boolean;
  readonly onRequestArchive: () => void;
  readonly onSaveAndShare?: (() => void) | undefined;
  readonly saveLabel: string;
  readonly saving: boolean;
}) {
  const busy = saving || archiving;
  const submitDisabled = busy || confirmingArchive;
  return (
    <>
      <DialogClose asChild>
        <button className="button button--secondary" disabled={busy} type="button">
          Cancel
        </button>
      </DialogClose>
      {canArchive ? (
        <button
          className="button button--secondary"
          disabled={busy}
          onClick={onRequestArchive}
          type="button"
        >
          Archive poll
        </button>
      ) : null}
      {!isEditing && onSaveAndShare ? (
        <>
          <button
            aria-busy={saving}
            className="button button--secondary"
            disabled={submitDisabled}
            form={formId}
            type="submit"
          >
            {saveLabel}
          </button>
          <button
            aria-busy={saving}
            className="button button--primary"
            disabled={submitDisabled}
            onClick={onSaveAndShare}
            type="button"
          >
            {saving ? "Creating…" : "Create & prepare email draft"}
          </button>
        </>
      ) : (
        <button
          aria-busy={saving}
          className="button button--primary"
          disabled={submitDisabled}
          form={formId}
          type="submit"
        >
          {saveLabel}
        </button>
      )}
    </>
  );
}

function PollArchiveConfirmBox({
  archiving,
  editingPollId,
  onArchive,
  onCancel,
  onClose,
  renderArchiveConfirmation,
}: {
  readonly archiving: boolean;
  readonly editingPollId: string;
  readonly onArchive: (pollId: string) => Promise<void>;
  readonly onCancel: () => void;
  readonly onClose: () => void;
  readonly renderArchiveConfirmation?:
    | ((callbacks: { readonly onCancel: () => void; readonly onConfirm: () => void }) => ReactNode)
    | undefined;
}) {
  const confirmRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    confirmRef.current?.querySelector<HTMLButtonElement>("button.button--danger")?.focus();
  }, []);

  const handleConfirm = () => {
    void onArchive(editingPollId).then(() => {
      onCancel();
      onClose();
    });
  };

  return (
    <div ref={confirmRef}>
      {renderArchiveConfirmation ? (
        renderArchiveConfirmation({
          onCancel,
          onConfirm: handleConfirm,
        })
      ) : (
        <div className="danger-confirmation" role="group" aria-label="Confirm archiving poll">
          <p>Archive this poll? Voting will close immediately while preserving all responses.</p>
          <div className="form-actions">
            <button
              className="button button--secondary button--small"
              disabled={archiving}
              onClick={onCancel}
              type="button"
            >
              Cancel
            </button>
            <button
              className="button button--danger button--small"
              disabled={archiving}
              onClick={handleConfirm}
              type="button"
            >
              {archiving ? "Archiving…" : "Confirm archive"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function PollBasicFields({
  descInputId,
  description,
  onDescriptionChange,
  onTitleChange,
  title,
  titleError,
  titleErrorId,
  titleInputId,
}: {
  readonly descInputId: string;
  readonly description: string;
  readonly onDescriptionChange: (val: string) => void;
  readonly onTitleChange: (val: string) => void;
  readonly title: string;
  readonly titleError?: string | undefined;
  readonly titleErrorId: string;
  readonly titleInputId: string;
}) {
  return (
    <>
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={titleInputId}>Title</label>
          <span className="text-xs font-normal tabular-nums opacity-70" aria-hidden="true">
            {String(title.length)} / {String(TITLE_MAX_LENGTH)}
          </span>
        </div>
        <input
          aria-describedby={titleError ? titleErrorId : undefined}
          aria-invalid={Boolean(titleError)}
          autoFocus
          id={titleInputId}
          maxLength={TITLE_MAX_LENGTH}
          onChange={(event) => {
            onTitleChange(event.target.value);
          }}
          placeholder="e.g., Should we add a Thursday dress rehearsal?"
          required
          value={title}
        />
        {titleError ? (
          <p className="notice notice--error text-xs" id={titleErrorId} role="alert">
            {titleError}
          </p>
        ) : null}
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={descInputId}>
            Description <span className="text-xs font-normal opacity-75">(optional)</span>
          </label>
          {description.length > DESCRIPTION_COUNTER_THRESHOLD ? (
            <span className="text-xs font-normal tabular-nums opacity-70" aria-hidden="true">
              {String(description.length)} / {String(DESCRIPTION_MAX_LENGTH)}
            </span>
          ) : null}
        </div>
        <textarea
          id={descInputId}
          maxLength={DESCRIPTION_MAX_LENGTH}
          onChange={(event) => {
            onDescriptionChange(event.target.value);
          }}
          placeholder="Optional context shown to members above the voting options."
          rows={3}
          value={description}
        />
      </div>
    </>
  );
}

function PollExpiryField({
  expiresAt,
  expiryError,
  expiryErrorId,
  expiryInputId,
  onExpiresAtChange,
  timezoneLabel,
}: {
  readonly expiresAt: string;
  readonly expiryError?: string | undefined;
  readonly expiryErrorId: string;
  readonly expiryInputId: string;
  readonly onExpiresAtChange: (val: string) => void;
  readonly timezoneLabel: string;
}) {
  return (
    <div className="space-y-2">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor={expiryInputId}>Expiration date and time</label>
          <span className="badge text-xs">{timezoneLabel}</span>
        </div>
        <UnusualTimeInput
          aria-describedby={expiryError ? expiryErrorId : undefined}
          aria-invalid={Boolean(expiryError)}
          id={expiryInputId}
          onChange={(event) => {
            onExpiresAtChange(event.target.value);
          }}
          required
          type="datetime-local"
          value={expiresAt}
        />
      </div>
      <div className="flex flex-wrap items-center gap-1.5" aria-label="Quick expiration presets">
        <span className="text-xs opacity-75 mr-0.5 whitespace-nowrap">Quick set:</span>
        <button
          className="button button--secondary button--small whitespace-nowrap"
          onClick={() => {
            onExpiresAtChange(computePresetDateTimeLocal({ days: 3 }));
          }}
          type="button"
        >
          +3 days
        </button>
        <button
          className="button button--secondary button--small whitespace-nowrap"
          onClick={() => {
            onExpiresAtChange(computePresetDateTimeLocal({ days: 7 }));
          }}
          type="button"
        >
          +1 week
        </button>
        <button
          className="button button--secondary button--small whitespace-nowrap"
          onClick={() => {
            onExpiresAtChange(computePresetDateTimeLocal({ days: 14 }));
          }}
          type="button"
        >
          +2 weeks
        </button>
        <button
          className="button button--secondary button--small whitespace-nowrap"
          onClick={() => {
            onExpiresAtChange(computePresetDateTimeLocal({ endOfMonth: true }));
          }}
          type="button"
        >
          End of month
        </button>
      </div>
      {expiryError ? (
        <p className="notice notice--error text-xs" id={expiryErrorId} role="alert">
          {expiryError}
        </p>
      ) : null}
      <span className="field-help block">
        Voting closes after this time. Polls are automatically archived 2 days after they expire.
      </span>
    </div>
  );
}

function defaultAddOption(
  options: readonly string[],
  onOptionsChange: (val: string[]) => void,
): void {
  if (options.length < MAX_POLL_OPTIONS) {
    onOptionsChange([...options, ""]);
  }
}

function defaultRemoveOption(
  options: readonly string[],
  index: number,
  onOptionsChange: (val: string[]) => void,
): void {
  if (options.length > MIN_POLL_OPTIONS) {
    onOptionsChange(options.filter((_, idx) => idx !== index));
  }
}

function defaultMoveOption(
  options: readonly string[],
  index: number,
  direction: -1 | 1,
  onOptionsChange: (val: string[]) => void,
): void {
  const target = index + direction;
  const currentItem = options[index];
  const targetItem = options[target];
  if (currentItem === undefined || targetItem === undefined) return;
  const next = [...options];
  next[index] = targetItem;
  next[target] = currentItem;
  onOptionsChange(next);
}

function derivePollDialogState({
  archivedAt,
  confirmingArchive,
  editingPollId,
  error,
  fieldErrors,
  hasOnArchive,
  saving,
}: {
  readonly archivedAt: string;
  readonly confirmingArchive: boolean;
  readonly editingPollId: string | null;
  readonly error?: string | null | undefined;
  readonly fieldErrors?: PollFieldErrors | undefined;
  readonly hasOnArchive: boolean;
  readonly saving: boolean;
}) {
  const isEditing = Boolean(editingPollId);
  const canArchive = Boolean(editingPollId && !archivedAt && hasOnArchive && !confirmingArchive);
  const saveLabel = saving ? "Saving…" : isEditing ? "Save changes" : "Create poll";
  const topLevelError = fieldErrors?.form ?? error ?? null;
  const description = isEditing
    ? "Update poll details or extend the deadline before closing."
    : "Ask members a question and choose whether they pick one option or several.";
  const title = isEditing ? "Edit poll" : "Create poll";
  const invalidOptionIndices = new Set(fieldErrors?.invalidOptionIndices ?? []);
  return {
    canArchive,
    description,
    invalidOptionIndices,
    isEditing,
    saveLabel,
    title,
    topLevelError,
  };
}

export function PollEditDialog({
  archivedAt = "",
  archiving = false,
  description,
  editingPollHasResponses,
  editingPollId,
  error,
  expiresAt,
  fieldErrors,
  multipleChoice = false,
  onAddOption,
  onArchive,
  onClose,
  onDescriptionChange,
  onExpiresAtChange,
  onMoveOption,
  onMultipleChoiceChange,
  onOptionsChange,
  onRemoveOption,
  onSave,
  onSaveAndShare,
  onTitleChange,
  open,
  options,
  renderArchiveConfirmation,
  saving,
  title,
}: {
  readonly archivedAt?: string | undefined;
  readonly archiving?: boolean | undefined;
  readonly description: string;
  readonly editingPollHasResponses: boolean;
  readonly editingPollId: string | null;
  readonly error?: string | null | undefined;
  readonly expiresAt: string;
  readonly fieldErrors?: PollFieldErrors | undefined;
  readonly multipleChoice?: boolean | undefined;
  readonly onAddOption?: (() => void) | undefined;
  readonly onArchive?: ((pollId: string) => Promise<void>) | undefined;
  readonly onClose: () => void;
  readonly onDescriptionChange: (val: string) => void;
  readonly onExpiresAtChange: (val: string) => void;
  readonly onMoveOption?: ((index: number, direction: -1 | 1) => void) | undefined;
  readonly onMultipleChoiceChange?: ((val: boolean) => void) | undefined;
  readonly onOptionsChange: (val: string[]) => void;
  readonly onRemoveOption?: ((index: number) => void) | undefined;
  readonly onSave: (event: SyntheticEvent<HTMLFormElement>) => void;
  readonly onSaveAndShare?: (() => void) | undefined;
  readonly onTitleChange: (val: string) => void;
  readonly open: boolean;
  readonly options: string[];
  readonly renderArchiveConfirmation?:
    | ((callbacks: { readonly onCancel: () => void; readonly onConfirm: () => void }) => ReactNode)
    | undefined;
  readonly saving: boolean;
  readonly title: string;
}) {
  const formId = useId();
  const [confirmingArchive, setConfirmingArchive] = useState(false);
  const timezoneLabel = getLocalTimezoneLabel();
  const derived = derivePollDialogState({
    archivedAt,
    confirmingArchive,
    editingPollId,
    error,
    fieldErrors,
    hasOnArchive: Boolean(onArchive),
    saving,
  });

  const handleAddOption =
    onAddOption ??
    (() => {
      defaultAddOption(options, onOptionsChange);
    });
  const handleRemoveOption =
    onRemoveOption ??
    ((index: number) => {
      defaultRemoveOption(options, index, onOptionsChange);
    });
  const handleMoveOption =
    onMoveOption ??
    ((index: number, direction: -1 | 1) => {
      defaultMoveOption(options, index, direction, onOptionsChange);
    });

  function handleClose(): void {
    setConfirmingArchive(false);
    onClose();
  }

  return (
    <Dialog
      className="dialog--poll-editor"
      description={derived.description}
      footer={
        <PollEditDialogFooter
          archiving={archiving}
          canArchive={derived.canArchive}
          confirmingArchive={confirmingArchive}
          formId={formId}
          isEditing={derived.isEditing}
          onRequestArchive={() => {
            setConfirmingArchive(true);
          }}
          onSaveAndShare={onSaveAndShare}
          saveLabel={derived.saveLabel}
          saving={saving}
        />
      }
      onClose={handleClose}
      open={open}
      title={derived.title}
    >
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
        <form className="stack-form lg:col-span-7" id={formId} noValidate onSubmit={onSave}>
          {derived.topLevelError ? (
            <p className="notice notice--error" id={`${formId}-form-error`} role="alert">
              {derived.topLevelError}
            </p>
          ) : null}
          {editingPollHasResponses ? (
            <p className="notice notice--info">
              This poll has received responses. Option structure is locked to protect response
              integrity. You can still update the title, description, and expiration date.
            </p>
          ) : null}

          <PollBasicFields
            descInputId={`${formId}-description`}
            description={description}
            onDescriptionChange={onDescriptionChange}
            onTitleChange={onTitleChange}
            title={title}
            titleError={fieldErrors?.title}
            titleErrorId={`${formId}-title-error`}
            titleInputId={`${formId}-title`}
          />

          <PollOptionsFieldset
            editingPollHasResponses={editingPollHasResponses}
            invalidOptionIndices={derived.invalidOptionIndices}
            multipleChoice={multipleChoice}
            onAddOption={handleAddOption}
            onMoveOption={handleMoveOption}
            onMultipleChoiceChange={onMultipleChoiceChange}
            onOptionsChange={onOptionsChange}
            onRemoveOption={handleRemoveOption}
            options={options}
            optionsError={fieldErrors?.options}
            optionsErrorId={`${formId}-options-error`}
          />

          <PollExpiryField
            expiresAt={expiresAt}
            expiryError={fieldErrors?.expiresAt}
            expiryErrorId={`${formId}-expiry-error`}
            expiryInputId={`${formId}-expiry`}
            onExpiresAtChange={onExpiresAtChange}
            timezoneLabel={timezoneLabel}
          />

          {confirmingArchive && editingPollId && onArchive ? (
            <PollArchiveConfirmBox
              archiving={archiving}
              editingPollId={editingPollId}
              onArchive={onArchive}
              onCancel={() => {
                setConfirmingArchive(false);
              }}
              onClose={onClose}
              renderArchiveConfirmation={renderArchiveConfirmation}
            />
          ) : null}
        </form>

        <div className="lg:col-span-5">
          <PollMemberPreview
            description={description}
            expiresAt={expiresAt}
            key={`${String(multipleChoice)}-${String(options.length)}`}
            multipleChoice={multipleChoice}
            options={options}
            title={title}
          />
        </div>
      </div>
    </Dialog>
  );
}
