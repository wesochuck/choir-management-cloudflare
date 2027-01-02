import {
  BANK_CSV_MAX_BYTES,
  bookkeepingCsvDateFormatSchema,
  bookkeepingImportBatchConfirmFilterSchema,
  type BookkeepingBankImportDetailResponse,
  type BookkeepingBankImportLine,
  type BookkeepingBankImportSummary,
  type BookkeepingCategory,
  type BookkeepingCsvAmountMode,
  type BookkeepingCsvColumnMapping,
  type BookkeepingCsvDateFormat,
  type BookkeepingCsvPreviewResponse,
  type BookkeepingImportBatchConfirmFilter,
} from "@choir/contracts";
import { formatCents, parsePositiveMoneyToCents, splitRemainingCents } from "@choir/domain";
import { Dialog, DialogClose } from "@choir/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState, type ChangeEvent } from "react";

import {
  batchConfirmBookkeepingImportSuggestions,
  completeBookkeepingImport,
  confirmBookkeepingImportSuggestion,
  createBookkeepingBankImport,
  createBookkeepingEntryFromImportLine,
  discardBookkeepingImport,
  getBookkeepingImportDetail,
  listBookkeepingCategories,
  listBookkeepingImports,
  listOpenUndepositedReceipts,
  previewBookkeepingBankCsv,
  reconstructBookkeepingDepositFromImportLine,
  recordBookkeepingStripePayoutFromImportLine,
  skipBookkeepingImportLine,
} from "../../api/bookkeeping";
import { AuthApiError } from "../../api/client";
import { queryKeys } from "../../api/queryKeys";

const DATE_FORMAT_OPTIONS: readonly {
  readonly label: string;
  readonly value: BookkeepingCsvDateFormat;
}[] = [
  { label: "MM/DD/YYYY (US)", value: "mdy_slash" },
  { label: "YYYY-MM-DD (ISO)", value: "iso" },
  { label: "MM-DD-YYYY", value: "mdy_dash" },
  { label: "DD/MM/YYYY", value: "dmy_slash" },
  { label: "DD-MM-YYYY", value: "dmy_dash" },
];

const SUGGESTION_TYPE_LABELS: Readonly<Record<string, string>> = {
  bank_entry: "Bank entry matches",
  pending_deposit: "Pending deposits",
  reconstructed_deposit: "Reconstructed deposits",
  stripe_payout: "Likely Stripe payouts",
};

interface SplitDraftRow {
  amountText: string;
  categoryId: string;
  key: string;
  memo: string;
}

function makeSplitKey(): string {
  return `imp-split-${Math.random().toString(36).slice(2, 10)}`;
}

function errorMessage(error: unknown): string {
  if (error instanceof AuthApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "Something went wrong. Please try again.";
}

export interface ImportTabProps {
  readonly onGoToRegister?: () => void;
}

export function ImportTab({ onGoToRegister }: ImportTabProps) {
  const [activeImportId, setActiveImportId] = useState<string | null>(null);
  const [completedSummary, setCompletedSummary] = useState<BookkeepingBankImportSummary | null>(
    null,
  );
  const [notice, setNotice] = useState<string | null>(null);

  if (completedSummary && activeImportId === null) {
    return (
      <CompleteSummaryStep
        onGoToRegister={onGoToRegister}
        onImportAnother={() => {
          setCompletedSummary(null);
          setNotice(null);
        }}
        summary={completedSummary}
      />
    );
  }

  if (activeImportId !== null) {
    return (
      <ReviewDraftStep
        importId={activeImportId}
        initialNotice={notice}
        onBack={() => {
          setActiveImportId(null);
        }}
        onCompleted={(summary) => {
          setCompletedSummary(summary);
          setActiveImportId(null);
        }}
        onDiscarded={() => {
          setActiveImportId(null);
          setNotice(
            "Draft import discarded. Any already-confirmed entries remain in the register.",
          );
        }}
      />
    );
  }

  return (
    <UploadMappingStep
      initialNotice={notice}
      onOpenDraft={(draftId, createdNotice) => {
        setCompletedSummary(null);
        setNotice(createdNotice ?? null);
        setActiveImportId(draftId);
      }}
      onAllDuplicates={(summary) => {
        setCompletedSummary(summary);
        setActiveImportId(null);
      }}
    />
  );
}

function CompleteSummaryStep({
  onGoToRegister,
  onImportAnother,
  summary,
}: {
  readonly onGoToRegister?: (() => void) | undefined;
  readonly onImportAnother: () => void;
  readonly summary: BookkeepingBankImportSummary;
}) {
  return (
    <section className="panel form-stack">
      <div className="section-heading">
        <h2>Import complete</h2>
        <p className="field-help">
          Finished reviewing <strong>{summary.fileName}</strong>.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <StatCard label="New lines" value={summary.rowCount} />
        <StatCard label="Duplicates skipped" value={summary.skippedDuplicateCount} />
        <StatCard label="Matched" value={summary.matchedCount} />
        <StatCard label="Created" value={summary.createdCount} />
        <StatCard label="Skipped" value={summary.skippedCount} />
      </div>

      <div className="flex flex-wrap gap-2">
        {onGoToRegister ? (
          <button className="button button--primary" onClick={onGoToRegister} type="button">
            View Register
          </button>
        ) : null}
        <button className="button button--secondary" onClick={onImportAnother} type="button">
          Import another statement
        </button>
      </div>
    </section>
  );
}

function UploadMappingStep({
  initialNotice,
  onAllDuplicates,
  onOpenDraft,
}: {
  readonly initialNotice: string | null;
  readonly onAllDuplicates: (summary: BookkeepingBankImportSummary) => void;
  readonly onOpenDraft: (draftId: string, notice?: string) => void;
}) {
  const queryClient = useQueryClient();
  const [csvText, setCsvText] = useState("");
  const [fileName, setFileName] = useState("");
  const [preview, setPreview] = useState<BookkeepingCsvPreviewResponse | null>(null);
  const [mapping, setMapping] = useState<BookkeepingCsvColumnMapping | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const importsQuery = useQuery({
    queryFn: listBookkeepingImports,
    queryKey: queryKeys.organization.bookkeepingImports,
  });

  const previewMutation = useMutation({
    mutationFn: previewBookkeepingBankCsv,
    onError: (err) => {
      setUploadError(errorMessage(err));
    },
    onSuccess: (data) => {
      setUploadError(null);
      setPreview(data);
      setMapping(data.mapping);
    },
  });

  const createImportMutation = useMutation({
    mutationFn: createBookkeepingBankImport,
    onError: (err) => {
      setUploadError(errorMessage(err));
    },
    onSuccess: (data) => {
      setUploadError(null);
      const summaryNotice =
        data.bankImport.skippedDuplicateCount > 0
          ? `Imported ${String(data.bankImport.rowCount)} new lines (${String(data.bankImport.skippedDuplicateCount)} duplicates skipped).`
          : `Imported ${String(data.bankImport.rowCount)} lines for review.`;
      void queryClient.invalidateQueries({ queryKey: queryKeys.organization.bookkeepingImports });
      if (data.bankImport.status === "completed") {
        onAllDuplicates(data.bankImport);
      } else {
        queryClient.setQueryData(
          queryKeys.organization.bookkeepingImportDetail(data.bankImport.id),
          data,
        );
        onOpenDraft(data.bankImport.id, summaryNotice);
      }
    },
  });

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > BANK_CSV_MAX_BYTES) {
      setUploadError(
        `This file is too large. Upload a CSV smaller than ${String(Math.floor(BANK_CSV_MAX_BYTES / (1024 * 1024)))} MB.`,
      );
      return;
    }
    setUploadError(null);
    setFileName(file.name);
    void file.text().then((text) => {
      setCsvText(text);
      previewMutation.mutate({ csvText: text, fileName: file.name });
    });
  }

  function updateMapping(patch: Partial<BookkeepingCsvColumnMapping>) {
    if (!mapping || !csvText || !fileName) return;
    const next: BookkeepingCsvColumnMapping = { ...mapping, ...patch };
    setMapping(next);
    previewMutation.mutate({ csvText, fileName, mapping: next });
  }

  const activeDraft = importsQuery.data?.activeDraft ?? null;
  const recentImports = importsQuery.data?.imports ?? [];

  return (
    <div className="form-stack">
      {activeDraft ? (
        <section className="panel flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3>Draft import ready to resume</h3>
            <p className="field-help">
              <strong>{activeDraft.fileName}</strong> — {String(activeDraft.pendingCount)} pending
              lines left to review.
            </p>
          </div>
          <button
            className="button button--primary button--control-height"
            onClick={() => {
              onOpenDraft(activeDraft.id);
            }}
            type="button"
          >
            Resume draft
          </button>
        </section>
      ) : null}

      <section className="panel form-stack">
        <div className="section-heading">
          <h2>Import bank statement CSV</h2>
          <p className="field-help">
            Optional shortcut for adding bank activity in bulk. Upload a CSV export from your bank
            to match existing deposits and payouts and categorize the rest into Transactions. Only
            transaction date, amount, and trimmed description are saved — the raw CSV file is never
            stored.
          </p>
        </div>

        <label className="field">
          <span>Bank CSV file</span>
          <input accept=".csv,text/csv" onChange={handleFileChange} type="file" />
        </label>

        {uploadError ? (
          <p className="text-sm text-[var(--color-danger)]" role="alert">
            {uploadError}
          </p>
        ) : null}

        {initialNotice ? (
          <p className="text-sm text-[var(--color-success,#15803d)]" role="status">
            {initialNotice}
          </p>
        ) : null}

        {preview && mapping ? (
          <CsvMappingPreview
            isSubmitting={createImportMutation.isPending}
            mapping={mapping}
            onStartReview={() => {
              createImportMutation.mutate({ csvText, fileName, mapping });
            }}
            onUpdateMapping={updateMapping}
            preview={preview}
          />
        ) : null}
      </section>

      {recentImports.length > 0 ? (
        <section className="panel form-stack">
          <h3>Recent imports</h3>
          <div className="space-y-2">
            {recentImports.map((item) => (
              <div
                className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)] pb-2 text-sm"
                key={item.id}
              >
                <div>
                  <strong>{item.fileName}</strong> — {String(item.rowCount)} lines
                  {item.skippedDuplicateCount > 0
                    ? ` (${String(item.skippedDuplicateCount)} duplicates skipped)`
                    : ""}
                </div>
                <div className="flex items-center gap-3">
                  <span className="capitalize text-[var(--color-text-muted)]">{item.status}</span>
                  {item.status === "draft" ? (
                    <button
                      className="button button--secondary button--control-height"
                      onClick={() => {
                        onOpenDraft(item.id);
                      }}
                      type="button"
                    >
                      Resume
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function CsvMappingPreview({
  isSubmitting,
  mapping,
  onStartReview,
  onUpdateMapping,
  preview,
}: {
  readonly isSubmitting: boolean;
  readonly mapping: BookkeepingCsvColumnMapping;
  readonly onStartReview: () => void;
  readonly onUpdateMapping: (patch: Partial<BookkeepingCsvColumnMapping>) => void;
  readonly preview: BookkeepingCsvPreviewResponse;
}) {
  return (
    <div className="form-stack">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3>Column mapping</h3>
        <p className="field-help">
          {String(preview.totalRows)} rows detected
          {preview.savedMappingUsed ? " · Using your saved column mapping" : ""}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="field">
          <span>Date column</span>
          <select
            onChange={(e) => {
              onUpdateMapping({ dateColumn: Number(e.target.value) });
            }}
            value={mapping.dateColumn}
          >
            {preview.headers.map((header, idx) => (
              <option key={`${header}-${String(idx)}`} value={idx}>
                {header}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span>Date format</span>
          <select
            onChange={(e) => {
              const parsed = bookkeepingCsvDateFormatSchema.safeParse(e.target.value);
              if (parsed.success) {
                onUpdateMapping({ dateFormat: parsed.data });
              }
            }}
            value={mapping.dateFormat}
          >
            {DATE_FORMAT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span>Description column</span>
          <select
            onChange={(e) => {
              onUpdateMapping({ descriptionColumn: Number(e.target.value) });
            }}
            value={mapping.descriptionColumn}
          >
            {preview.headers.map((header, idx) => (
              <option key={`${header}-${String(idx)}`} value={idx}>
                {header}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span>Amount format</span>
          <select
            onChange={(e) => {
              const mode: BookkeepingCsvAmountMode =
                e.target.value === "debit_credit" ? "debit_credit" : "signed";
              onUpdateMapping(
                mode === "signed"
                  ? {
                      amountColumn: mapping.amountColumn ?? 0,
                      amountMode: "signed",
                      creditColumn: null,
                      debitColumn: null,
                    }
                  : {
                      amountColumn: null,
                      amountMode: "debit_credit",
                      creditColumn: mapping.creditColumn ?? Math.min(2, preview.headers.length - 1),
                      debitColumn: mapping.debitColumn ?? Math.min(1, preview.headers.length - 1),
                    },
              );
            }}
            value={mapping.amountMode}
          >
            <option value="signed">Single signed amount column</option>
            <option value="debit_credit">Separate debit and credit columns</option>
          </select>
        </label>

        {mapping.amountMode === "signed" ? (
          <label className="field">
            <span>Amount column</span>
            <select
              onChange={(e) => {
                onUpdateMapping({ amountColumn: Number(e.target.value) });
              }}
              value={mapping.amountColumn ?? 0}
            >
              {preview.headers.map((header, idx) => (
                <option key={`${header}-${String(idx)}`} value={idx}>
                  {header}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <>
            <label className="field">
              <span>Debit (money out) column</span>
              <select
                onChange={(e) => {
                  onUpdateMapping({
                    debitColumn: e.target.value === "" ? null : Number(e.target.value),
                  });
                }}
                value={mapping.debitColumn ?? ""}
              >
                <option value="">None</option>
                {preview.headers.map((header, idx) => (
                  <option key={`${header}-${String(idx)}`} value={idx}>
                    {header}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Credit (money in) column</span>
              <select
                onChange={(e) => {
                  onUpdateMapping({
                    creditColumn: e.target.value === "" ? null : Number(e.target.value),
                  });
                }}
                value={mapping.creditColumn ?? ""}
              >
                <option value="">None</option>
                {preview.headers.map((header, idx) => (
                  <option key={`${header}-${String(idx)}`} value={idx}>
                    {header}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}

        <label className="checkbox-row self-end">
          <input
            checked={mapping.hasHeaderRow}
            onChange={(e) => {
              onUpdateMapping({ hasHeaderRow: e.target.checked });
            }}
            type="checkbox"
          />
          <span>First row contains headers</span>
        </label>
      </div>

      <div className="form-stack">
        <h3>Preview (first 5 rows)</h3>
        <div className="data-table-container min-w-0">
          <table className="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Description</th>
                <th>Amount</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {preview.previewRows.map((row) => (
                <tr key={row.rowIndex}>
                  <td className="font-mono">{row.entryDate ?? "—"}</td>
                  <td>{row.description || "—"}</td>
                  <td className="font-mono">
                    {row.amountCents !== null
                      ? formatCents(row.amountCents, { showSign: true })
                      : "—"}
                  </td>
                  <td>
                    {row.valid ? (
                      <span className="text-[var(--color-success,#15803d)]">Valid</span>
                    ) : (
                      <span className="text-[var(--color-danger)]">{row.error}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          className="button button--primary"
          disabled={!preview.hasValidMapping || isSubmitting}
          onClick={onStartReview}
          type="button"
        >
          {isSubmitting ? "Starting review…" : "Start review"}
        </button>
      </div>
    </div>
  );
}

function ReviewDraftStep({
  importId,
  initialNotice,
  onBack,
  onCompleted,
  onDiscarded,
}: {
  readonly importId: string;
  readonly initialNotice: string | null;
  readonly onBack: () => void;
  readonly onCompleted: (summary: BookkeepingBankImportSummary) => void;
  readonly onDiscarded: () => void;
}) {
  const queryClient = useQueryClient();
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [reviewNotice, setReviewNotice] = useState<string | null>(initialNotice);
  const [discardDialogOpen, setDiscardDialogOpen] = useState(false);
  const [depositLine, setDepositLine] = useState<BookkeepingBankImportLine | null>(null);

  const categoriesQuery = useQuery({
    queryFn: listBookkeepingCategories,
    queryKey: queryKeys.organization.bookkeepingCategories,
  });

  const detailQuery = useQuery({
    queryFn: () => getBookkeepingImportDetail(importId),
    queryKey: queryKeys.organization.bookkeepingImportDetail(importId),
  });

  const activeCategories = useMemo(
    () => (categoriesQuery.data ?? []).filter((c) => !c.archived),
    [categoriesQuery.data],
  );

  function invalidateAll() {
    void queryClient.invalidateQueries({ queryKey: queryKeys.organization.bookkeepingImports });
    void queryClient.invalidateQueries({ queryKey: queryKeys.organization.bookkeepingStatus });
    void queryClient.invalidateQueries({
      queryKey: queryKeys.organization.bookkeepingOpenReceipts,
    });
    void queryClient.invalidateQueries({ queryKey: ["organization", "bookkeeping", "register"] });
    void queryClient.invalidateQueries({ queryKey: ["organization", "bookkeeping", "reports"] });
    void queryClient.invalidateQueries({
      queryKey: queryKeys.organization.bookkeepingReconciliations,
    });
    void queryClient.invalidateQueries({
      queryKey: queryKeys.organization.bookkeepingImportDetail(importId),
    });
  }

  const confirmMutation = useMutation({
    mutationFn: (lineId: string) => confirmBookkeepingImportSuggestion(importId, lineId),
    onError: (err) => {
      setReviewError(errorMessage(err));
    },
    onSuccess: (data) => {
      setReviewError(null);
      queryClient.setQueryData<BookkeepingBankImportDetailResponse>(
        queryKeys.organization.bookkeepingImportDetail(data.bankImport.id),
        (prev) => (prev ? replaceLineInDetail(prev, data.bankImport, data.line) : prev),
      );
      invalidateAll();
    },
  });

  const batchConfirmMutation = useMutation({
    mutationFn: (filter: BookkeepingImportBatchConfirmFilter) =>
      batchConfirmBookkeepingImportSuggestions(importId, filter),
    onError: (err) => {
      setReviewError(errorMessage(err));
    },
    onSuccess: (data) => {
      setReviewError(null);
      setReviewNotice(`Confirmed ${String(data.confirmedCount)} suggested matches.`);
      queryClient.setQueryData(queryKeys.organization.bookkeepingImportDetail(data.bankImport.id), {
        bankImport: data.bankImport,
        lines: data.lines,
        requestId: data.requestId,
      });
      invalidateAll();
    },
  });

  const skipMutation = useMutation({
    mutationFn: (lineId: string) => skipBookkeepingImportLine(importId, lineId),
    onError: (err) => {
      setReviewError(errorMessage(err));
    },
    onSuccess: () => {
      setReviewError(null);
      invalidateAll();
    },
  });

  const stripePayoutMutation = useMutation({
    mutationFn: (lineId: string) =>
      recordBookkeepingStripePayoutFromImportLine(importId, lineId, {
        memo: "Created from bank statement import",
        priorPeriodTransfer: false,
      }),
    onError: (err) => {
      setReviewError(errorMessage(err));
    },
    onSuccess: () => {
      setReviewError(null);
      setReviewNotice("Recorded Stripe payout transfer.");
      invalidateAll();
    },
  });

  const completeMutation = useMutation({
    mutationFn: () => completeBookkeepingImport(importId),
    onError: (err) => {
      setReviewError(errorMessage(err));
    },
    onSuccess: (data) => {
      setReviewError(null);
      invalidateAll();
      onCompleted(data.bankImport);
    },
  });

  const discardMutation = useMutation({
    mutationFn: () => discardBookkeepingImport(importId),
    onError: (err) => {
      setReviewError(errorMessage(err));
    },
    onSuccess: () => {
      setDiscardDialogOpen(false);
      invalidateAll();
      onDiscarded();
    },
  });

  if (detailQuery.isPending || categoriesQuery.isPending) {
    return (
      <section className="panel">
        <p className="field-help">Loading bank import review…</p>
      </section>
    );
  }

  if (detailQuery.isError || categoriesQuery.isError) {
    return (
      <section className="panel form-stack">
        <p className="field-help" role="alert">
          {errorMessage(detailQuery.isError ? detailQuery.error : categoriesQuery.error)}
        </p>
        <button className="button button--secondary" onClick={onBack} type="button">
          Back to Upload
        </button>
      </section>
    );
  }
  const detail = detailQuery.data;

  return (
    <ReviewDraftContent
      activeCategories={activeCategories}
      batchConfirmMutation={batchConfirmMutation}
      completeMutation={completeMutation}
      confirmMutation={confirmMutation}
      depositLine={depositLine}
      detail={detail}
      discardDialogOpen={discardDialogOpen}
      discardMutation={discardMutation}
      importId={importId}
      invalidateAll={invalidateAll}
      onBack={onBack}
      reviewError={reviewError}
      reviewNotice={reviewNotice}
      setDepositLine={setDepositLine}
      setDiscardDialogOpen={setDiscardDialogOpen}
      setReviewError={setReviewError}
      setReviewNotice={setReviewNotice}
      skipMutation={skipMutation}
      stripePayoutMutation={stripePayoutMutation}
    />
  );
}

function ReviewDraftContent({
  activeCategories,
  batchConfirmMutation,
  completeMutation,
  confirmMutation,
  depositLine,
  detail,
  discardDialogOpen,
  discardMutation,
  importId,
  invalidateAll,
  onBack,
  reviewError,
  reviewNotice,
  setDepositLine,
  setDiscardDialogOpen,
  setReviewError,
  setReviewNotice,
  skipMutation,
  stripePayoutMutation,
}: {
  readonly activeCategories: readonly BookkeepingCategory[];
  readonly batchConfirmMutation: {
    readonly isPending: boolean;
    readonly mutate: (filter: BookkeepingImportBatchConfirmFilter) => void;
  };
  readonly completeMutation: { readonly isPending: boolean; readonly mutate: () => void };
  readonly confirmMutation: {
    readonly isPending: boolean;
    readonly mutate: (lineId: string) => void;
  };
  readonly depositLine: BookkeepingBankImportLine | null;
  readonly detail: BookkeepingBankImportDetailResponse;
  readonly discardDialogOpen: boolean;
  readonly discardMutation: { readonly isPending: boolean; readonly mutate: () => void };
  readonly importId: string;
  readonly invalidateAll: () => void;
  readonly onBack: () => void;
  readonly reviewError: string | null;
  readonly reviewNotice: string | null;
  readonly setDepositLine: (line: BookkeepingBankImportLine | null) => void;
  readonly setDiscardDialogOpen: (open: boolean) => void;
  readonly setReviewError: (msg: string | null) => void;
  readonly setReviewNotice: (msg: string | null) => void;
  readonly skipMutation: { readonly isPending: boolean; readonly mutate: (lineId: string) => void };
  readonly stripePayoutMutation: {
    readonly isPending: boolean;
    readonly mutate: (lineId: string) => void;
  };
}) {
  const pendingLines = detail.lines.filter((l) => l.reviewStatus === "pending");
  const reviewedLines = detail.lines.filter((l) => l.reviewStatus !== "pending");
  const matchedLines = pendingLines.filter((l) => l.bucket === "matched");
  const depositLines = pendingLines.filter((l) => l.bucket === "deposits");
  const needsCategoryLines = pendingLines.filter((l) => l.bucket === "needs_category");

  const suggestionTypeCounts = new Map<string, number>();
  for (const line of matchedLines) {
    const type = line.suggestion?.type;
    if (type) {
      suggestionTypeCounts.set(type, (suggestionTypeCounts.get(type) ?? 0) + 1);
    }
  }

  return (
    <div className="form-stack">
      <section className="panel form-stack">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="section-heading">
            <h2>Reviewing {detail.bankImport.fileName}</h2>
            <p className="field-help">
              {String(detail.bankImport.pendingCount)} pending ·{" "}
              {String(detail.bankImport.matchedCount)} matched ·{" "}
              {String(detail.bankImport.createdCount)} created ·{" "}
              {String(detail.bankImport.skippedCount)} skipped
              {detail.bankImport.skippedDuplicateCount > 0
                ? ` · ${String(detail.bankImport.skippedDuplicateCount)} duplicates ignored`
                : ""}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              className="button button--secondary button--control-height"
              onClick={onBack}
              type="button"
            >
              Save &amp; finish later
            </button>
            <button
              className="button button--secondary button--control-height"
              onClick={() => {
                setDiscardDialogOpen(true);
              }}
              type="button"
            >
              Discard draft
            </button>
            <button
              className="button button--primary button--control-height"
              disabled={completeMutation.isPending}
              onClick={() => {
                completeMutation.mutate();
              }}
              type="button"
            >
              Finish import
            </button>
          </div>
        </div>

        {reviewError ? (
          <p className="text-sm text-[var(--color-danger)]" role="alert">
            {reviewError}
          </p>
        ) : null}
        {reviewNotice ? (
          <p className="text-sm text-[var(--color-success,#15803d)]" role="status">
            {reviewNotice}
          </p>
        ) : null}
      </section>

      <section className="panel form-stack">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="section-heading">
            <h3>Matched for you ({String(matchedLines.length)})</h3>
            <p className="field-help">
              Suggested matches are never posted automatically. Review and confirm individually or
              in batches.
            </p>
          </div>
          {matchedLines.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              <button
                className="button button--primary button--control-height"
                disabled={batchConfirmMutation.isPending}
                onClick={() => {
                  batchConfirmMutation.mutate("all");
                }}
                type="button"
              >
                Confirm all ({String(matchedLines.length)})
              </button>
              {Array.from(suggestionTypeCounts.entries()).map(([type, count]) => {
                const parsedFilter = bookkeepingImportBatchConfirmFilterSchema.safeParse(type);
                if (!parsedFilter.success) return null;
                return (
                  <button
                    className="button button--secondary button--control-height"
                    disabled={batchConfirmMutation.isPending}
                    key={type}
                    onClick={() => {
                      batchConfirmMutation.mutate(parsedFilter.data);
                    }}
                    type="button"
                  >
                    Confirm {SUGGESTION_TYPE_LABELS[type] ?? type} ({String(count)})
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>

        {matchedLines.length === 0 ? (
          <p className="field-help">No pending suggested matches.</p>
        ) : (
          <div className="form-stack">
            {matchedLines.map((line) => (
              <div
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--color-border)] p-3"
                key={line.id}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="font-mono text-sm">{line.entryDate}</span>
                    <span className="font-medium">{line.description || "Bank line"}</span>
                    <span className="font-mono font-semibold">
                      {formatCents(line.amountCents, { showSign: true })}
                    </span>
                  </div>
                  {line.suggestion ? (
                    <p className="field-help mt-1">{line.suggestion.label}</p>
                  ) : null}
                </div>
                <div className="flex gap-2">
                  <button
                    className="button button--primary button--control-height"
                    disabled={confirmMutation.isPending}
                    onClick={() => {
                      confirmMutation.mutate(line.id);
                    }}
                    type="button"
                  >
                    Confirm
                  </button>
                  <button
                    className="button button--secondary button--control-height"
                    disabled={skipMutation.isPending}
                    onClick={() => {
                      skipMutation.mutate(line.id);
                    }}
                    type="button"
                  >
                    Skip
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="panel form-stack">
        <div className="section-heading">
          <h3>Bank deposits to link ({String(depositLines.length)})</h3>
          <p className="field-help">
            Match positive deposits to checks &amp; cash received, record a Stripe payout, or skip
            for later.
          </p>
        </div>

        {depositLines.length === 0 ? (
          <p className="field-help">No unmatched positive deposits.</p>
        ) : (
          <div className="form-stack">
            {depositLines.map((line) => (
              <div
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--color-border)] p-3"
                key={line.id}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="font-mono text-sm">{line.entryDate}</span>
                    <span className="font-medium">{line.description || "Deposit"}</span>
                    <span className="font-mono font-semibold">
                      {formatCents(line.amountCents, { showSign: true })}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    className="button button--primary button--control-height"
                    onClick={() => {
                      setDepositLine(line);
                    }}
                    type="button"
                  >
                    Link receipts
                  </button>
                  <button
                    className="button button--secondary button--control-height"
                    disabled={stripePayoutMutation.isPending}
                    onClick={() => {
                      stripePayoutMutation.mutate(line.id);
                    }}
                    type="button"
                  >
                    Stripe payout
                  </button>
                  <button
                    className="button button--secondary button--control-height"
                    disabled={skipMutation.isPending}
                    onClick={() => {
                      skipMutation.mutate(line.id);
                    }}
                    type="button"
                  >
                    Skip
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="panel form-stack">
        <div className="section-heading">
          <h3>Needs a category ({String(needsCategoryLines.length)})</h3>
          <p className="field-help">
            Pick a Finance Category or split a line across multiple categories before saving it to
            the Bank Register.
          </p>
        </div>

        {needsCategoryLines.length === 0 ? (
          <p className="field-help">All expenses and uncategorized lines have been reviewed.</p>
        ) : (
          <div className="form-stack">
            {needsCategoryLines.map((line) => (
              <NeedsCategoryLineRow
                categories={activeCategories}
                importId={importId}
                key={line.id}
                line={line}
                onError={(msg) => {
                  setReviewError(msg);
                }}
                onSaved={() => {
                  setReviewError(null);
                  invalidateAll();
                }}
                onSkip={() => {
                  skipMutation.mutate(line.id);
                }}
              />
            ))}
          </div>
        )}
      </section>

      {reviewedLines.length > 0 ? (
        <section className="panel">
          <details>
            <summary className="cursor-pointer font-medium">
              Reviewed lines ({String(reviewedLines.length)})
            </summary>
            <div className="mt-3 space-y-2">
              {reviewedLines.map((line) => (
                <div
                  className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)] pb-2 text-sm"
                  key={line.id}
                >
                  <div className="flex flex-wrap gap-2">
                    <span className="font-mono">{line.entryDate}</span>
                    <span>{line.description}</span>
                  </div>
                  <div className="flex gap-3">
                    <span className="font-mono">
                      {formatCents(line.amountCents, { showSign: true })}
                    </span>
                    <span className="capitalize text-[var(--color-text-muted)]">
                      {line.reviewStatus}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </details>
        </section>
      ) : null}

      <DepositLinkDialog
        depositLine={depositLine}
        importId={importId}
        onClose={() => {
          setDepositLine(null);
        }}
        onError={(msg) => {
          setReviewError(msg);
        }}
        onLinked={() => {
          setReviewError(null);
          setReviewNotice("Deposit linked to bank statement line.");
          setDepositLine(null);
          invalidateAll();
        }}
      />

      <Dialog
        footer={
          <>
            <DialogClose asChild>
              <button className="button button--secondary" type="button">
                Cancel
              </button>
            </DialogClose>
            <button
              className="button button--danger"
              disabled={discardMutation.isPending}
              onClick={() => {
                discardMutation.mutate();
              }}
              type="button"
            >
              Discard draft
            </button>
          </>
        }
        onClose={() => {
          setDiscardDialogOpen(false);
        }}
        open={discardDialogOpen}
        title="Discard bank import draft?"
      >
        <p className="field-help">
          Pending lines will be discarded. Any entries you already confirmed or created remain in
          the Bank Register.
        </p>
      </Dialog>
    </div>
  );
}

function DepositLinkDialog({
  depositLine,
  importId,
  onClose,
  onError,
  onLinked,
}: {
  readonly depositLine: BookkeepingBankImportLine | null;
  readonly importId: string;
  readonly onClose: () => void;
  readonly onError: (message: string) => void;
  readonly onLinked: () => void;
}) {
  const [selectedReceiptIds, setSelectedReceiptIds] = useState<readonly string[]>([]);
  const [priorPeriodDeposit, setPriorPeriodDeposit] = useState(false);

  const openReceiptsQuery = useQuery({
    enabled: depositLine !== null,
    queryFn: listOpenUndepositedReceipts,
    queryKey: queryKeys.organization.bookkeepingOpenReceipts,
  });

  const reconstructDepositMutation = useMutation({
    mutationFn: () => {
      if (!depositLine) throw new Error("No deposit line selected.");
      return reconstructBookkeepingDepositFromImportLine(importId, depositLine.id, {
        memo: "Linked from bank statement import",
        priorPeriodDeposit,
        receiptIds: priorPeriodDeposit ? [] : [...selectedReceiptIds],
      });
    },
    onError: (err) => {
      onError(errorMessage(err));
    },
    onSuccess: () => {
      setSelectedReceiptIds([]);
      setPriorPeriodDeposit(false);
      onLinked();
    },
  });

  const eligibleReceipts = depositLine
    ? (openReceiptsQuery.data?.receipts ?? []).filter((r) => r.entryDate <= depositLine.entryDate)
    : [];
  const selectedReceiptsTotal = eligibleReceipts
    .filter((r) => selectedReceiptIds.includes(r.id))
    .reduce((sum, r) => sum + r.amountCents, 0);
  const depositAmountMatches =
    depositLine !== null &&
    (priorPeriodDeposit ||
      (selectedReceiptIds.length > 0 && selectedReceiptsTotal === depositLine.amountCents));

  return (
    <Dialog
      dirty={selectedReceiptIds.length > 0 || priorPeriodDeposit}
      footer={
        <>
          <DialogClose asChild>
            <button className="button button--secondary" type="button">
              Cancel
            </button>
          </DialogClose>
          <button
            className="button button--primary"
            disabled={!depositAmountMatches || reconstructDepositMutation.isPending}
            onClick={() => {
              reconstructDepositMutation.mutate();
            }}
            type="button"
          >
            Save deposit link
          </button>
        </>
      }
      onClose={() => {
        setSelectedReceiptIds([]);
        setPriorPeriodDeposit(false);
        onClose();
      }}
      open={depositLine !== null}
      title="Link bank deposit"
    >
      {depositLine ? (
        <div className="form-stack">
          <p className="field-help">
            Bank line: <strong>{depositLine.entryDate}</strong> —{" "}
            <strong>{depositLine.description || "Deposit"}</strong> —{" "}
            <strong className="font-mono">{formatCents(depositLine.amountCents)}</strong>
          </p>

          <label className="checkbox-row">
            <input
              checked={priorPeriodDeposit}
              onChange={(e) => {
                setPriorPeriodDeposit(e.target.checked);
                if (e.target.checked) setSelectedReceiptIds([]);
              }}
              type="checkbox"
            />
            <span>Prior-period deposit (reduces opening Checks &amp; cash balance)</span>
          </label>

          {!priorPeriodDeposit ? (
            <div className="form-stack">
              <div className="flex items-center justify-between text-sm">
                <span>Selected total: {formatCents(selectedReceiptsTotal)}</span>
                <span>
                  Difference: {formatCents(depositLine.amountCents - selectedReceiptsTotal)}
                </span>
              </div>
              {openReceiptsQuery.isPending ? (
                <p className="field-help">Loading open receipts…</p>
              ) : eligibleReceipts.length === 0 ? (
                <p className="field-help">
                  No open Checks &amp; cash receipts dated on or before {depositLine.entryDate}.
                </p>
              ) : (
                <div className="space-y-2">
                  {eligibleReceipts.map((receipt) => {
                    const checked = selectedReceiptIds.includes(receipt.id);
                    return (
                      <label
                        className="checkbox-row rounded border border-[var(--color-border)] p-2"
                        key={receipt.id}
                      >
                        <input
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedReceiptIds([...selectedReceiptIds, receipt.id]);
                            } else {
                              setSelectedReceiptIds(
                                selectedReceiptIds.filter((id) => id !== receipt.id),
                              );
                            }
                          }}
                          type="checkbox"
                        />
                        <span className="flex flex-1 flex-wrap justify-between gap-2 text-sm">
                          <span>
                            {receipt.entryDate} — {receipt.payee || "Receipt"}
                          </span>
                          <span className="font-mono">{formatCents(receipt.amountCents)}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          ) : null}
        </div>
      ) : null}
    </Dialog>
  );
}

function replaceLineInDetail(
  prev: BookkeepingBankImportDetailResponse,
  bankImport: BookkeepingBankImportSummary,
  updatedLine: BookkeepingBankImportLine,
): BookkeepingBankImportDetailResponse {
  return {
    bankImport,
    lines: prev.lines.map((l) => (l.id === updatedLine.id ? updatedLine : l)),
    requestId: prev.requestId,
  };
}

function StatCard({ label, value }: { readonly label: string; readonly value: number }) {
  return (
    <div className="rounded-lg border border-[var(--color-border)] p-3">
      <div className="text-xs text-[var(--color-text-muted)]">{label}</div>
      <div className="font-mono text-xl font-semibold">{String(value)}</div>
    </div>
  );
}

function resolveDefaultCategoryId(
  line: BookkeepingBankImportLine,
  matchingCategories: readonly BookkeepingCategory[],
): string {
  if (line.suggestion?.type === "remembered_category" && line.suggestion.categoryId) {
    return line.suggestion.categoryId;
  }
  return matchingCategories[0]?.id ?? "";
}

function buildImportSplitPayload(splits: readonly SplitDraftRow[]) {
  return splits.map((row) => {
    const amountCents = parsePositiveMoneyToCents(row.amountText);
    if (amountCents === null || amountCents <= 0) {
      throw new Error("Enter a valid positive dollar amount on each split line.");
    }
    return { amountCents, categoryId: row.categoryId, memo: row.memo.trim() };
  });
}

function InlineSplitEditor({
  matchingCategories,
  remainingCents,
  setSplits,
  splits,
}: {
  readonly matchingCategories: readonly BookkeepingCategory[];
  readonly remainingCents: number;
  readonly setSplits: (updater: (prev: SplitDraftRow[]) => SplitDraftRow[]) => void;
  readonly splits: readonly SplitDraftRow[];
}) {
  return (
    <div className="form-stack border-t border-[var(--color-border)] pt-3">
      {splits.map((row, index) => (
        <div className="flex flex-wrap items-center gap-2" key={row.key}>
          <select
            aria-label={`Split ${String(index + 1)} category`}
            className="w-auto"
            onChange={(e) => {
              setSplits((prev) =>
                prev.map((item) =>
                  item.key === row.key ? { ...item, categoryId: e.target.value } : item,
                ),
              );
            }}
            value={row.categoryId}
          >
            {matchingCategories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>
          <input
            aria-label={`Split ${String(index + 1)} amount`}
            className="w-32 font-mono"
            inputMode="decimal"
            onChange={(e) => {
              setSplits((prev) =>
                prev.map((item) =>
                  item.key === row.key ? { ...item, amountText: e.target.value } : item,
                ),
              );
            }}
            placeholder="0.00"
            type="text"
            value={row.amountText}
          />
          {splits.length > 2 ? (
            <button
              className="button button--secondary button--control-height"
              onClick={() => {
                setSplits((prev) => prev.filter((item) => item.key !== row.key));
              }}
              type="button"
            >
              Remove
            </button>
          ) : null}
        </div>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <button
          className="button button--secondary button--control-height"
          onClick={() => {
            setSplits((prev) => [
              ...prev,
              {
                amountText: "",
                categoryId: matchingCategories[0]?.id ?? "",
                key: makeSplitKey(),
                memo: "",
              },
            ]);
          }}
          type="button"
        >
          Add split line
        </button>
        <span
          className={
            remainingCents === 0
              ? "font-mono text-[var(--color-success,#15803d)]"
              : "font-mono text-[var(--color-danger)]"
          }
        >
          Remaining: {formatCents(remainingCents)}
        </span>
      </div>
    </div>
  );
}

function NeedsCategoryLineRow({
  categories,
  importId,
  line,
  onError,
  onSaved,
  onSkip,
}: {
  readonly categories: readonly BookkeepingCategory[];
  readonly importId: string;
  readonly line: BookkeepingBankImportLine;
  readonly onError: (message: string) => void;
  readonly onSaved: () => void;
  readonly onSkip: () => void;
}) {
  const kind: "income" | "expense" = line.amountCents > 0 ? "income" : "expense";
  const matchingCategories = useMemo(
    () => categories.filter((c) => c.kind === kind),
    [categories, kind],
  );
  const absTotal = Math.abs(line.amountCents);
  const defaultCategoryId = resolveDefaultCategoryId(line, matchingCategories);

  const [categoryId, setCategoryId] = useState<string>(defaultCategoryId);
  const effectiveCategoryId = categoryId || defaultCategoryId;
  const [splitMode, setSplitMode] = useState(false);
  const [splits, setSplits] = useState<SplitDraftRow[]>(() => [
    { amountText: "", categoryId: defaultCategoryId, key: makeSplitKey(), memo: "" },
    {
      amountText: "",
      categoryId: matchingCategories[1]?.id ?? defaultCategoryId,
      key: makeSplitKey(),
      memo: "",
    },
  ]);

  const parsedSplitAmounts = splits.map((s) => parsePositiveMoneyToCents(s.amountText) ?? 0);
  const remainingCents = splitRemainingCents(
    absTotal,
    parsedSplitAmounts.map((amountCents) => ({ amountCents })),
  );

  const saveMutation = useMutation({
    mutationFn: () =>
      createBookkeepingEntryFromImportLine(
        importId,
        line.id,
        splitMode
          ? {
              categoryId: null,
              memo: "",
              payee: line.description,
              splits: buildImportSplitPayload(splits),
            }
          : { categoryId: effectiveCategoryId, memo: "", payee: line.description },
      ),
    onError: (err) => {
      onError(errorMessage(err));
    },
    onSuccess: () => {
      onSaved();
    },
  });

  const saveDisabled =
    saveMutation.isPending ||
    (!splitMode && !effectiveCategoryId) ||
    (splitMode && (remainingCents !== 0 || splits.some((s) => !s.categoryId)));
  const displayLabel = line.description || "Bank line";

  return (
    <div className="form-stack rounded-lg border border-[var(--color-border)] p-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="font-mono text-sm">{line.entryDate}</span>
            <span className="font-medium">{displayLabel}</span>
            <span className="font-mono font-semibold">
              {formatCents(line.amountCents, { showSign: true })}
            </span>
          </div>
          {line.suggestion?.type === "remembered_category" ? (
            <p className="field-help mt-1">{line.suggestion.label}</p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!splitMode ? (
            <select
              aria-label={`Category for ${displayLabel}`}
              className="w-auto"
              onChange={(e) => {
                setCategoryId(e.target.value);
              }}
              value={categoryId}
            >
              {matchingCategories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          ) : null}
          <button
            className="button button--secondary button--control-height"
            onClick={() => {
              setSplitMode((prev) => !prev);
            }}
            type="button"
          >
            {splitMode ? "Single category" : "Split"}
          </button>
          <button
            className="button button--primary button--control-height"
            disabled={saveDisabled}
            onClick={() => {
              saveMutation.mutate();
            }}
            type="button"
          >
            Save entry
          </button>
          <button
            className="button button--secondary button--control-height"
            onClick={onSkip}
            type="button"
          >
            Skip
          </button>
        </div>
      </div>

      {splitMode ? (
        <InlineSplitEditor
          matchingCategories={matchingCategories}
          remainingCents={remainingCents}
          setSplits={setSplits}
          splits={splits}
        />
      ) : null}
    </div>
  );
}
export default ImportTab;
