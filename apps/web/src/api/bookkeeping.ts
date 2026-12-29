import {
  bookkeepingBackfillResponseSchema,
  bookkeepingBankImportDetailResponseSchema,
  bookkeepingBankImportsListResponseSchema,
  bookkeepingCategoriesResponseSchema,
  bookkeepingCategoryResponseSchema,
  bookkeepingCsvPreviewResponseSchema,
  bookkeepingEntryResponseSchema,
  bookkeepingForm990ResponseSchema,
  bookkeepingImportBatchConfirmResponseSchema,
  bookkeepingImportLineActionResponseSchema,
  bookkeepingIncomeExpenseResponseSchema,
  bookkeepingOpenReceiptsResponseSchema,
  bookkeepingReconciliationCompleteResponseSchema,
  bookkeepingReconciliationDiscardResponseSchema,
  bookkeepingReconciliationOverviewResponseSchema,
  bookkeepingReconciliationUndoResponseSchema,
  bookkeepingRegisterResponseSchema,
  bookkeepingSettingsResponseSchema,
  bookkeepingStatusResponseSchema,
  bookkeepingTransferResponseSchema,
  bookkeepingUndoDepositResponseSchema,
  type BookkeepingAccount,
  type BookkeepingBackfillStatus,
  type BookkeepingBankImportDetailResponse,
  type BookkeepingBankImportsListResponse,
  type BookkeepingCategory,
  type BookkeepingCategoryCreateRequest,
  type BookkeepingCategoryUpdateRequest,
  type BookkeepingCsvPreviewRequest,
  type BookkeepingCsvPreviewResponse,
  type BookkeepingEntryUpdateRequest,
  type BookkeepingForm990Summary,
  type BookkeepingImportBatchConfirmFilter,
  type BookkeepingImportBatchConfirmResponse,
  type BookkeepingImportCreateEntryRequest,
  type BookkeepingImportCreateRequest,
  type BookkeepingImportLineActionResponse,
  type BookkeepingImportReconstructDepositRequest,
  type BookkeepingImportStripePayoutRequest,
  type BookkeepingIncomeExpenseReport,
  type BookkeepingLedgerEntry,
  type BookkeepingManualEntryCreateRequest,
  type BookkeepingOpenReceiptsResponse,
  type BookkeepingReconciliationCompleteResponse,
  type BookkeepingReconciliationDiscardResponse,
  type BookkeepingReconciliationOverviewResponse,
  type BookkeepingReconciliationStartRequest,
  type BookkeepingReconciliationUndoResponse,
  type BookkeepingReconciliationUpdateRequest,
  type BookkeepingRecordDepositRequest,
  type BookkeepingRecordStripePayoutRequest,
  type BookkeepingRegisterResponse,
  type BookkeepingSettings,
  type BookkeepingSettingsUpdateRequest,
  type BookkeepingStatusSummary,
  type BookkeepingTransferResponse,
  type BookkeepingUndoDepositResponse,
} from "@choir/contracts";

import { request } from "./client";

export async function getBookkeepingSettings(): Promise<BookkeepingSettings> {
  const payload: unknown = await request("/api/organization/bookkeeping/settings", {
    method: "GET",
  });
  return bookkeepingSettingsResponseSchema.parse(payload).settings;
}

export async function updateBookkeepingSettings(
  input: BookkeepingSettingsUpdateRequest,
): Promise<BookkeepingSettings> {
  const payload: unknown = await request("/api/organization/bookkeeping/settings", {
    body: JSON.stringify(input),
    method: "PUT",
  });
  return bookkeepingSettingsResponseSchema.parse(payload).settings;
}

export async function listBookkeepingCategories(): Promise<readonly BookkeepingCategory[]> {
  const payload: unknown = await request("/api/organization/bookkeeping/categories", {
    method: "GET",
  });
  return bookkeepingCategoriesResponseSchema.parse(payload).categories;
}

export async function createBookkeepingCategory(
  input: BookkeepingCategoryCreateRequest,
): Promise<BookkeepingCategory> {
  const payload: unknown = await request("/api/organization/bookkeeping/categories", {
    body: JSON.stringify(input),
    method: "POST",
  });
  return bookkeepingCategoryResponseSchema.parse(payload).category;
}

export async function updateBookkeepingCategory(
  categoryId: string,
  input: BookkeepingCategoryUpdateRequest,
): Promise<BookkeepingCategory> {
  const payload: unknown = await request(
    `/api/organization/bookkeeping/categories/${encodeURIComponent(categoryId)}`,
    {
      body: JSON.stringify(input),
      method: "PUT",
    },
  );
  return bookkeepingCategoryResponseSchema.parse(payload).category;
}

export async function getBookkeepingRegister(params: {
  readonly account: BookkeepingAccount;
  readonly from?: string;
  readonly includeVoided?: boolean;
  readonly search?: string;
  readonly to?: string;
}): Promise<BookkeepingRegisterResponse> {
  const query = new URLSearchParams();
  query.set("account", params.account);
  if (params.from) query.set("from", params.from);
  if (params.to) query.set("to", params.to);
  if (params.search?.trim()) query.set("search", params.search.trim());
  if (params.includeVoided) query.set("includeVoided", "true");
  const payload: unknown = await request(
    `/api/organization/bookkeeping/register?${query.toString()}`,
    {
      method: "GET",
    },
  );
  return bookkeepingRegisterResponseSchema.parse(payload);
}

export async function createManualBookkeepingEntry(
  input: BookkeepingManualEntryCreateRequest,
): Promise<BookkeepingLedgerEntry> {
  const payload: unknown = await request("/api/organization/bookkeeping/entries", {
    body: JSON.stringify(input),
    method: "POST",
  });
  return bookkeepingEntryResponseSchema.parse(payload).entry;
}

export async function updateBookkeepingEntry(
  entryId: string,
  input: BookkeepingEntryUpdateRequest,
): Promise<BookkeepingLedgerEntry> {
  const payload: unknown = await request(
    `/api/organization/bookkeeping/entries/${encodeURIComponent(entryId)}`,
    {
      body: JSON.stringify(input),
      method: "PUT",
    },
  );
  return bookkeepingEntryResponseSchema.parse(payload).entry;
}

export async function voidBookkeepingEntry(entryId: string): Promise<BookkeepingLedgerEntry> {
  const payload: unknown = await request(
    `/api/organization/bookkeeping/entries/${encodeURIComponent(entryId)}/void`,
    {
      method: "POST",
    },
  );
  return bookkeepingEntryResponseSchema.parse(payload).entry;
}

export async function getBookkeepingBackfillStatus(): Promise<BookkeepingBackfillStatus> {
  const payload: unknown = await request("/api/organization/bookkeeping/backfill", {
    method: "GET",
  });
  return bookkeepingBackfillResponseSchema.parse(payload).backfill;
}

export async function getBookkeepingStatus(): Promise<BookkeepingStatusSummary> {
  const payload: unknown = await request("/api/organization/bookkeeping/status", {
    method: "GET",
  });
  return bookkeepingStatusResponseSchema.parse(payload).status;
}

export async function listOpenUndepositedReceipts(): Promise<BookkeepingOpenReceiptsResponse> {
  const payload: unknown = await request("/api/organization/bookkeeping/undeposited-receipts", {
    method: "GET",
  });
  return bookkeepingOpenReceiptsResponseSchema.parse(payload);
}

export async function recordBookkeepingDeposit(
  input: BookkeepingRecordDepositRequest,
): Promise<BookkeepingTransferResponse> {
  const payload: unknown = await request("/api/organization/bookkeeping/deposits", {
    body: JSON.stringify(input),
    method: "POST",
  });
  return bookkeepingTransferResponseSchema.parse(payload);
}

export async function undoBookkeepingDeposit(
  transferGroupId: string,
): Promise<BookkeepingUndoDepositResponse> {
  const payload: unknown = await request(
    `/api/organization/bookkeeping/deposits/${encodeURIComponent(transferGroupId)}/undo`,
    {
      method: "POST",
    },
  );
  return bookkeepingUndoDepositResponseSchema.parse(payload);
}

export async function recordBookkeepingStripePayout(
  input: BookkeepingRecordStripePayoutRequest,
): Promise<BookkeepingTransferResponse> {
  const payload: unknown = await request("/api/organization/bookkeeping/transfers/stripe-payout", {
    body: JSON.stringify(input),
    method: "POST",
  });
  return bookkeepingTransferResponseSchema.parse(payload);
}

export async function listBookkeepingImports(): Promise<BookkeepingBankImportsListResponse> {
  const payload: unknown = await request("/api/organization/bookkeeping/imports", {
    method: "GET",
  });
  return bookkeepingBankImportsListResponseSchema.parse(payload);
}

export async function getBookkeepingImportDetail(
  importId: string,
): Promise<BookkeepingBankImportDetailResponse> {
  const payload: unknown = await request(
    `/api/organization/bookkeeping/imports/${encodeURIComponent(importId)}`,
    {
      method: "GET",
    },
  );
  return bookkeepingBankImportDetailResponseSchema.parse(payload);
}

export async function previewBookkeepingBankCsv(
  input: BookkeepingCsvPreviewRequest,
): Promise<BookkeepingCsvPreviewResponse> {
  const payload: unknown = await request("/api/organization/bookkeeping/imports/preview", {
    body: JSON.stringify(input),
    method: "POST",
  });
  return bookkeepingCsvPreviewResponseSchema.parse(payload);
}

export async function createBookkeepingBankImport(
  input: BookkeepingImportCreateRequest,
): Promise<BookkeepingBankImportDetailResponse> {
  const payload: unknown = await request("/api/organization/bookkeeping/imports", {
    body: JSON.stringify(input),
    method: "POST",
  });
  return bookkeepingBankImportDetailResponseSchema.parse(payload);
}

export async function confirmBookkeepingImportSuggestion(
  importId: string,
  lineId: string,
): Promise<BookkeepingImportLineActionResponse> {
  const payload: unknown = await request(
    `/api/organization/bookkeeping/imports/${encodeURIComponent(importId)}/lines/${encodeURIComponent(lineId)}/confirm`,
    { method: "POST" },
  );
  return bookkeepingImportLineActionResponseSchema.parse(payload);
}

export async function batchConfirmBookkeepingImportSuggestions(
  importId: string,
  filter: BookkeepingImportBatchConfirmFilter,
): Promise<BookkeepingImportBatchConfirmResponse> {
  const payload: unknown = await request(
    `/api/organization/bookkeeping/imports/${encodeURIComponent(importId)}/batch-confirm`,
    {
      body: JSON.stringify({ filter }),
      method: "POST",
    },
  );
  return bookkeepingImportBatchConfirmResponseSchema.parse(payload);
}

export async function createBookkeepingEntryFromImportLine(
  importId: string,
  lineId: string,
  input: BookkeepingImportCreateEntryRequest,
): Promise<BookkeepingImportLineActionResponse> {
  const payload: unknown = await request(
    `/api/organization/bookkeeping/imports/${encodeURIComponent(importId)}/lines/${encodeURIComponent(lineId)}/create-entry`,
    {
      body: JSON.stringify(input),
      method: "POST",
    },
  );
  return bookkeepingImportLineActionResponseSchema.parse(payload);
}

export async function reconstructBookkeepingDepositFromImportLine(
  importId: string,
  lineId: string,
  input: BookkeepingImportReconstructDepositRequest,
): Promise<BookkeepingImportLineActionResponse> {
  const payload: unknown = await request(
    `/api/organization/bookkeeping/imports/${encodeURIComponent(importId)}/lines/${encodeURIComponent(lineId)}/reconstruct-deposit`,
    {
      body: JSON.stringify(input),
      method: "POST",
    },
  );
  return bookkeepingImportLineActionResponseSchema.parse(payload);
}

export async function recordBookkeepingStripePayoutFromImportLine(
  importId: string,
  lineId: string,
  input: BookkeepingImportStripePayoutRequest,
): Promise<BookkeepingImportLineActionResponse> {
  const payload: unknown = await request(
    `/api/organization/bookkeeping/imports/${encodeURIComponent(importId)}/lines/${encodeURIComponent(lineId)}/stripe-payout`,
    {
      body: JSON.stringify(input),
      method: "POST",
    },
  );
  return bookkeepingImportLineActionResponseSchema.parse(payload);
}

export async function skipBookkeepingImportLine(
  importId: string,
  lineId: string,
): Promise<BookkeepingImportLineActionResponse> {
  const payload: unknown = await request(
    `/api/organization/bookkeeping/imports/${encodeURIComponent(importId)}/lines/${encodeURIComponent(lineId)}/skip`,
    { method: "POST" },
  );
  return bookkeepingImportLineActionResponseSchema.parse(payload);
}

export async function completeBookkeepingImport(
  importId: string,
): Promise<BookkeepingBankImportDetailResponse> {
  const payload: unknown = await request(
    `/api/organization/bookkeeping/imports/${encodeURIComponent(importId)}/complete`,
    { method: "POST" },
  );
  return bookkeepingBankImportDetailResponseSchema.parse(payload);
}

export async function discardBookkeepingImport(
  importId: string,
): Promise<BookkeepingBankImportDetailResponse> {
  const payload: unknown = await request(
    `/api/organization/bookkeeping/imports/${encodeURIComponent(importId)}/discard`,
    { method: "POST" },
  );
  return bookkeepingBankImportDetailResponseSchema.parse(payload);
}

export async function getBookkeepingReconciliationOverview(): Promise<BookkeepingReconciliationOverviewResponse> {
  const payload: unknown = await request("/api/organization/bookkeeping/reconciliations", {
    method: "GET",
  });
  return bookkeepingReconciliationOverviewResponseSchema.parse(payload);
}

export async function startBookkeepingReconciliation(
  input: BookkeepingReconciliationStartRequest,
): Promise<BookkeepingReconciliationOverviewResponse> {
  const payload: unknown = await request("/api/organization/bookkeeping/reconciliations", {
    body: JSON.stringify(input),
    method: "POST",
  });
  return bookkeepingReconciliationOverviewResponseSchema.parse(payload);
}

export async function updateBookkeepingReconciliation(
  reconciliationId: string,
  input: BookkeepingReconciliationUpdateRequest,
): Promise<BookkeepingReconciliationOverviewResponse> {
  const payload: unknown = await request(
    `/api/organization/bookkeeping/reconciliations/${encodeURIComponent(reconciliationId)}`,
    {
      body: JSON.stringify(input),
      method: "PUT",
    },
  );
  return bookkeepingReconciliationOverviewResponseSchema.parse(payload);
}

export async function completeBookkeepingReconciliation(
  reconciliationId: string,
): Promise<BookkeepingReconciliationCompleteResponse> {
  const payload: unknown = await request(
    `/api/organization/bookkeeping/reconciliations/${encodeURIComponent(reconciliationId)}/complete`,
    { method: "POST" },
  );
  return bookkeepingReconciliationCompleteResponseSchema.parse(payload);
}

export async function discardBookkeepingReconciliation(
  reconciliationId: string,
): Promise<BookkeepingReconciliationDiscardResponse> {
  const payload: unknown = await request(
    `/api/organization/bookkeeping/reconciliations/${encodeURIComponent(reconciliationId)}/discard`,
    { method: "POST" },
  );
  return bookkeepingReconciliationDiscardResponseSchema.parse(payload);
}

export async function undoLatestBookkeepingReconciliation(
  reconciliationId: string,
): Promise<BookkeepingReconciliationUndoResponse> {
  const payload: unknown = await request(
    `/api/organization/bookkeeping/reconciliations/${encodeURIComponent(reconciliationId)}/undo`,
    { method: "POST" },
  );
  return bookkeepingReconciliationUndoResponseSchema.parse(payload);
}

export async function getBookkeepingIncomeExpenseReport(params: {
  readonly compare?: boolean;
  readonly endDate?: string;
  readonly fiscalYear?: number;
  readonly period: "fiscal_year" | "fiscal_quarter" | "custom";
  readonly quarter?: number;
  readonly startDate?: string;
}): Promise<BookkeepingIncomeExpenseReport> {
  const query = new URLSearchParams();
  query.set("period", params.period);
  if (params.fiscalYear !== undefined) query.set("fiscalYear", String(params.fiscalYear));
  if (params.quarter !== undefined) query.set("quarter", String(params.quarter));
  if (params.compare) query.set("compare", "true");
  if (params.startDate) query.set("startDate", params.startDate);
  if (params.endDate) query.set("endDate", params.endDate);
  const payload: unknown = await request(
    `/api/organization/bookkeeping/reports/income-expense?${query.toString()}`,
    { method: "GET" },
  );
  return bookkeepingIncomeExpenseResponseSchema.parse(payload).report;
}

export async function getBookkeepingForm990Summary(params?: {
  readonly fiscalYear?: number;
}): Promise<BookkeepingForm990Summary> {
  const query = new URLSearchParams();
  if (params?.fiscalYear !== undefined) query.set("fiscalYear", String(params.fiscalYear));
  const suffix = query.toString() ? `?${query.toString()}` : "";
  const payload: unknown = await request(
    `/api/organization/bookkeeping/reports/form-990${suffix}`,
    {
      method: "GET",
    },
  );
  return bookkeepingForm990ResponseSchema.parse(payload).summary;
}

export function getBookkeepingLedgerCsvUrl(params?: {
  readonly account?: BookkeepingAccount;
  readonly from?: string;
  readonly includeVoided?: boolean;
  readonly to?: string;
}): string {
  const query = new URLSearchParams();
  if (params?.account) query.set("account", params.account);
  if (params?.from) query.set("from", params.from);
  if (params?.to) query.set("to", params.to);
  if (params?.includeVoided) query.set("includeVoided", "true");
  const suffix = query.toString() ? `?${query.toString()}` : "";
  return `/api/organization/bookkeeping/reports/ledger.csv${suffix}`;
}
