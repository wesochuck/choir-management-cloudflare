export function FocusedRecordNotice({
  clearLabel,
  found,
  missingMessage,
  onClear,
  showingMessage,
}: {
  readonly clearLabel: string;
  readonly found: boolean;
  readonly missingMessage: string;
  readonly onClear?: (() => void) | undefined;
  readonly showingMessage: string;
}) {
  return (
    <div className="notice notice--info" role="status">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>{found ? showingMessage : missingMessage}</span>
        {onClear ? (
          <button
            className="button button--secondary button--control-height"
            onClick={onClear}
            type="button"
          >
            {clearLabel}
          </button>
        ) : null}
      </div>
    </div>
  );
}
