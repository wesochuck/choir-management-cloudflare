import {
  bookkeepingBackfillResponseSchema,
  bookkeepingBankImportDetailResponseSchema,
  bookkeepingBankImportsListResponseSchema,
  bookkeepingCashFlowResponseSchema,
  bookkeepingCategoriesResponseSchema,
  bookkeepingCategoryResponseSchema,
  bookkeepingCsvPreviewResponseSchema,
  bookkeepingDepositDetailResponseSchema,
  bookkeepingEntryResponseSchema,
  bookkeepingEventFinancialResponseSchema,
  bookkeepingEventsResponseSchema,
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
  bookkeepingTransactionDetailResponseSchema,
  bookkeepingTransferResponseSchema,
  bookkeepingUndoDepositResponseSchema,
  type BookkeepingAccount,
  type BookkeepingBackfillStatus,
  type BookkeepingBankImportDetailResponse,
  type BookkeepingBankImportsListResponse,
  type BookkeepingBundleAllocationMode,
  type BookkeepingCashFlowReport,
  type BookkeepingCategory,
  type BookkeepingCategoryCreateRequest,
  type BookkeepingCategoryUpdateRequest,
  type BookkeepingCsvPreviewRequest,
  type BookkeepingCsvPreviewResponse,
  type BookkeepingDepositDetailResponse,
  type BookkeepingEntryUpdateRequest,
  type BookkeepingEventFinancialReport,
  type BookkeepingEventOption,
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
  type BookkeepingTransactionDetailReport,
  type BookkeepingTransferResponse,
  type BookkeepingUndoDepositResponse,
} from "@choir/contracts";

import { requestJson } from "./client";

export async function getBookkeepingSettings(): Promise<BookkeepingSettings> {
  const payload = await requestJson(
    "/api/organization/bookkeeping/settings",
    bookkeepingSettingsResponseSchema,
    { method: "GET" },
  );
  return payload.settings;
}

export async function updateBookkeepingSettings(
  input: BookkeepingSettingsUpdateRequest,
): Promise<BookkeepingSettings> {
  const payload = await requestJson(
    "/api/organization/bookkeeping/settings",
    bookkeepingSettingsResponseSchema,
    {
      body: JSON.stringify(input),
      method: "PUT",
    },
  );
  return payload.settings;
}

export async function listBookkeepingCategories(): Promise<readonly BookkeepingCategory[]> {
  const payload = await requestJson(
    "/api/organization/bookkeeping/categories",
    bookkeepingCategoriesResponseSchema,
    { method: "GET" },
  );
  return payload.categories;
}

export async function createBookkeepingCategory(
  input: BookkeepingCategoryCreateRequest,
): Promise<BookkeepingCategory> {
  const payload = await requestJson(
    "/api/organization/bookkeeping/categories",
    bookkeepingCategoryResponseSchema,
    {
      body: JSON.stringify(input),
      method: "POST",
    },
  );
  return payload.category;
}

export async function updateBookkeepingCategory(
  categoryId: string,
  input: BookkeepingCategoryUpdateRequest,
): Promise<BookkeepingCategory> {
  const payload = await requestJson(
    `/api/organization/bookkeeping/categories/${encodeURIComponent(categoryId)}`,
    bookkeepingCategoryResponseSchema,
    {
      body: JSON.stringify(input),
      method: "PUT",
    },
  );
  return payload.category;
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
  return requestJson(
    `/api/organization/bookkeeping/register?${query.toString()}`,
    bookkeepingRegisterResponseSchema,
    { method: "GET" },
  );
}

export async function createManualBookkeepingEntry(
  input: BookkeepingManualEntryCreateRequest,
): Promise<BookkeepingLedgerEntry> {
  const payload = await requestJson(
    "/api/organization/bookkeeping/entries",
    bookkeepingEntryResponseSchema,
    {
      body: JSON.stringify(input),
      method: "POST",
    },
  );
  return payload.entry;
}

export async function updateBookkeepingEntry(
  entryId: string,
  input: BookkeepingEntryUpdateRequest,
): Promise<BookkeepingLedgerEntry> {
  const payload = await requestJson(
    `/api/organization/bookkeeping/entries/${encodeURIComponent(entryId)}`,
    bookkeepingEntryResponseSchema,
    {
      body: JSON.stringify(input),
      method: "PUT",
    },
  );
  return payload.entry;
}

export async function voidBookkeepingEntry(
  entryId: string,
  reason?: string,
): Promise<BookkeepingLedgerEntry> {
  const trimmedReason = reason?.trim() ?? "";
  const payload = await requestJson(
    `/api/organization/bookkeeping/entries/${encodeURIComponent(entryId)}/void`,
    bookkeepingEntryResponseSchema,
    trimmedReason
      ? {
          body: JSON.stringify({ reason: trimmedReason }),
          method: "POST",
        }
      : { method: "POST" },
  );
  return payload.entry;
}

export async function getBookkeepingBackfillStatus(): Promise<BookkeepingBackfillStatus> {
  const payload = await requestJson(
    "/api/organization/bookkeeping/backfill",
    bookkeepingBackfillResponseSchema,
    { method: "GET" },
  );
  return payload.backfill;
}

export async function getBookkeepingStatus(): Promise<BookkeepingStatusSummary> {
  const payload = await requestJson(
    "/api/organization/bookkeeping/status",
    bookkeepingStatusResponseSchema,
    { method: "GET" },
  );
  return payload.status;
}

export async function listOpenUndepositedReceipts(): Promise<BookkeepingOpenReceiptsResponse> {
  return requestJson(
    "/api/organization/bookkeeping/undeposited-receipts",
    bookkeepingOpenReceiptsResponseSchema,
    { method: "GET" },
  );
}

export async function recordBookkeepingDeposit(
  input: BookkeepingRecordDepositRequest,
): Promise<BookkeepingTransferResponse> {
  return requestJson("/api/organization/bookkeeping/deposits", bookkeepingTransferResponseSchema, {
    body: JSON.stringify(input),
    method: "POST",
  });
}

export async function getBookkeepingDepositDetail(
  transferGroupId: string,
): Promise<BookkeepingDepositDetailResponse> {
  return requestJson(
    `/api/organization/bookkeeping/deposits/${encodeURIComponent(transferGroupId)}`,
    bookkeepingDepositDetailResponseSchema,
    { method: "GET" },
  );
}

export async function undoBookkeepingDeposit(
  transferGroupId: string,
): Promise<BookkeepingUndoDepositResponse> {
  return requestJson(
    `/api/organization/bookkeeping/deposits/${encodeURIComponent(transferGroupId)}/undo`,
    bookkeepingUndoDepositResponseSchema,
    { method: "POST" },
  );
}

export async function recordBookkeepingStripePayout(
  input: BookkeepingRecordStripePayoutRequest,
): Promise<BookkeepingTransferResponse> {
  return requestJson(
    "/api/organization/bookkeeping/transfers/stripe-payout",
    bookkeepingTransferResponseSchema,
    {
      body: JSON.stringify(input),
      method: "POST",
    },
  );
}

export async function listBookkeepingImports(): Promise<BookkeepingBankImportsListResponse> {
  return requestJson(
    "/api/organization/bookkeeping/imports",
    bookkeepingBankImportsListResponseSchema,
    { method: "GET" },
  );
}

export async function getBookkeepingImportDetail(
  importId: string,
): Promise<BookkeepingBankImportDetailResponse> {
  return requestJson(
    `/api/organization/bookkeeping/imports/${encodeURIComponent(importId)}`,
    bookkeepingBankImportDetailResponseSchema,
    { method: "GET" },
  );
}

export async function previewBookkeepingBankCsv(
  input: BookkeepingCsvPreviewRequest,
): Promise<BookkeepingCsvPreviewResponse> {
  return requestJson(
    "/api/organization/bookkeeping/imports/preview",
    bookkeepingCsvPreviewResponseSchema,
    {
      body: JSON.stringify(input),
      method: "POST",
    },
  );
}

export async function createBookkeepingBankImport(
  input: BookkeepingImportCreateRequest,
): Promise<BookkeepingBankImportDetailResponse> {
  return requestJson(
    "/api/organization/bookkeeping/imports",
    bookkeepingBankImportDetailResponseSchema,
    {
      body: JSON.stringify(input),
      method: "POST",
    },
  );
}

export async function confirmBookkeepingImportSuggestion(
  importId: string,
  lineId: string,
): Promise<BookkeepingImportLineActionResponse> {
  return requestJson(
    `/api/organization/bookkeeping/imports/${encodeURIComponent(importId)}/lines/${encodeURIComponent(lineId)}/confirm`,
    bookkeepingImportLineActionResponseSchema,
    { method: "POST" },
  );
}

export async function batchConfirmBookkeepingImportSuggestions(
  importId: string,
  filter: BookkeepingImportBatchConfirmFilter,
): Promise<BookkeepingImportBatchConfirmResponse> {
  return requestJson(
    `/api/organization/bookkeeping/imports/${encodeURIComponent(importId)}/batch-confirm`,
    bookkeepingImportBatchConfirmResponseSchema,
    {
      body: JSON.stringify({ filter }),
      method: "POST",
    },
  );
}

export async function createBookkeepingEntryFromImportLine(
  importId: string,
  lineId: string,
  input: BookkeepingImportCreateEntryRequest,
): Promise<BookkeepingImportLineActionResponse> {
  return requestJson(
    `/api/organization/bookkeeping/imports/${encodeURIComponent(importId)}/lines/${encodeURIComponent(lineId)}/create-entry`,
    bookkeepingImportLineActionResponseSchema,
    {
      body: JSON.stringify(input),
      method: "POST",
    },
  );
}

export async function reconstructBookkeepingDepositFromImportLine(
  importId: string,
  lineId: string,
  input: BookkeepingImportReconstructDepositRequest,
): Promise<BookkeepingImportLineActionResponse> {
  return requestJson(
    `/api/organization/bookkeeping/imports/${encodeURIComponent(importId)}/lines/${encodeURIComponent(lineId)}/reconstruct-deposit`,
    bookkeepingImportLineActionResponseSchema,
    {
      body: JSON.stringify(input),
      method: "POST",
    },
  );
}

export async function recordBookkeepingStripePayoutFromImportLine(
  importId: string,
  lineId: string,
  input: BookkeepingImportStripePayoutRequest,
): Promise<BookkeepingImportLineActionResponse> {
  return requestJson(
    `/api/organization/bookkeeping/imports/${encodeURIComponent(importId)}/lines/${encodeURIComponent(lineId)}/stripe-payout`,
    bookkeepingImportLineActionResponseSchema,
    {
      body: JSON.stringify(input),
      method: "POST",
    },
  );
}

export async function skipBookkeepingImportLine(
  importId: string,
  lineId: string,
): Promise<BookkeepingImportLineActionResponse> {
  return requestJson(
    `/api/organization/bookkeeping/imports/${encodeURIComponent(importId)}/lines/${encodeURIComponent(lineId)}/skip`,
    bookkeepingImportLineActionResponseSchema,
    { method: "POST" },
  );
}

export async function completeBookkeepingImport(
  importId: string,
): Promise<BookkeepingBankImportDetailResponse> {
  return requestJson(
    `/api/organization/bookkeeping/imports/${encodeURIComponent(importId)}/complete`,
    bookkeepingBankImportDetailResponseSchema,
    { method: "POST" },
  );
}

export async function discardBookkeepingImport(
  importId: string,
): Promise<BookkeepingBankImportDetailResponse> {
  return requestJson(
    `/api/organization/bookkeeping/imports/${encodeURIComponent(importId)}/discard`,
    bookkeepingBankImportDetailResponseSchema,
    { method: "POST" },
  );
}

export async function getBookkeepingReconciliationOverview(): Promise<BookkeepingReconciliationOverviewResponse> {
  return requestJson(
    "/api/organization/bookkeeping/reconciliations",
    bookkeepingReconciliationOverviewResponseSchema,
    { method: "GET" },
  );
}

export async function startBookkeepingReconciliation(
  input: BookkeepingReconciliationStartRequest,
): Promise<BookkeepingReconciliationOverviewResponse> {
  return requestJson(
    "/api/organization/bookkeeping/reconciliations",
    bookkeepingReconciliationOverviewResponseSchema,
    {
      body: JSON.stringify(input),
      method: "POST",
    },
  );
}

export async function updateBookkeepingReconciliation(
  reconciliationId: string,
  input: BookkeepingReconciliationUpdateRequest,
): Promise<BookkeepingReconciliationOverviewResponse> {
  return requestJson(
    `/api/organization/bookkeeping/reconciliations/${encodeURIComponent(reconciliationId)}`,
    bookkeepingReconciliationOverviewResponseSchema,
    {
      body: JSON.stringify(input),
      method: "PUT",
    },
  );
}

export async function completeBookkeepingReconciliation(
  reconciliationId: string,
): Promise<BookkeepingReconciliationCompleteResponse> {
  return requestJson(
    `/api/organization/bookkeeping/reconciliations/${encodeURIComponent(reconciliationId)}/complete`,
    bookkeepingReconciliationCompleteResponseSchema,
    { method: "POST" },
  );
}

export async function discardBookkeepingReconciliation(
  reconciliationId: string,
): Promise<BookkeepingReconciliationDiscardResponse> {
  return requestJson(
    `/api/organization/bookkeeping/reconciliations/${encodeURIComponent(reconciliationId)}/discard`,
    bookkeepingReconciliationDiscardResponseSchema,
    { method: "POST" },
  );
}

export async function undoLatestBookkeepingReconciliation(
  reconciliationId: string,
): Promise<BookkeepingReconciliationUndoResponse> {
  return requestJson(
    `/api/organization/bookkeeping/reconciliations/${encodeURIComponent(reconciliationId)}/undo`,
    bookkeepingReconciliationUndoResponseSchema,
    { method: "POST" },
  );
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
  const payload = await requestJson(
    `/api/organization/bookkeeping/reports/income-expense?${query.toString()}`,
    bookkeepingIncomeExpenseResponseSchema,
    { method: "GET" },
  );
  return payload.report;
}

export async function getBookkeepingForm990Summary(params?: {
  readonly fiscalYear?: number;
}): Promise<BookkeepingForm990Summary> {
  const query = new URLSearchParams();
  if (params?.fiscalYear !== undefined) query.set("fiscalYear", String(params.fiscalYear));
  const suffix = query.toString() ? `?${query.toString()}` : "";
  const payload = await requestJson(
    `/api/organization/bookkeeping/reports/form-990${suffix}`,
    bookkeepingForm990ResponseSchema,
    { method: "GET" },
  );
  return payload.summary;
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

export async function listBookkeepingEvents(): Promise<BookkeepingEventOption[]> {
  const payload = await requestJson(
    "/api/organization/bookkeeping/events",
    bookkeepingEventsResponseSchema,
    { method: "GET" },
  );
  return payload.events;
}

export async function getBookkeepingEventFinancialReport(params: {
  readonly bundleAllocation: BookkeepingBundleAllocationMode;
  readonly eventId: string;
}): Promise<BookkeepingEventFinancialReport> {
  const query = new URLSearchParams();
  query.set("eventId", params.eventId);
  query.set("bundleAllocation", params.bundleAllocation);
  const payload = await requestJson(
    `/api/organization/bookkeeping/reports/event-financial?${query.toString()}`,
    bookkeepingEventFinancialResponseSchema,
    { method: "GET" },
  );
  return payload.report;
}

export async function getBookkeepingTransactionDetailReport(params: {
  readonly account?: BookkeepingAccount;
  readonly categoryId?: string;
  readonly categoryIds?: readonly string[];
  readonly endDate?: string;
  readonly fiscalYear?: number;
  readonly period: "fiscal_year" | "fiscal_quarter" | "custom";
  readonly quarter?: number;
  readonly startDate?: string;
}): Promise<BookkeepingTransactionDetailReport> {
  const query = new URLSearchParams();
  query.set("period", params.period);
  if (params.fiscalYear !== undefined) query.set("fiscalYear", String(params.fiscalYear));
  if (params.quarter !== undefined) query.set("quarter", String(params.quarter));
  if (params.startDate) query.set("startDate", params.startDate);
  if (params.endDate) query.set("endDate", params.endDate);
  if (params.account) query.set("account", params.account);
  if (params.categoryIds && params.categoryIds.length > 0) {
    for (const id of params.categoryIds) {
      query.append("categoryIds", id);
    }
    if (params.categoryIds.length === 1 && params.categoryIds[0]) {
      query.set("categoryId", params.categoryIds[0]);
    }
  } else if (params.categoryId) {
    query.set("categoryId", params.categoryId);
  }
  const payload = await requestJson(
    `/api/organization/bookkeeping/reports/transaction-detail?${query.toString()}`,
    bookkeepingTransactionDetailResponseSchema,
    { method: "GET" },
  );
  return payload.report;
}

export async function getBookkeepingCashFlowReport(params: {
  readonly compare?: boolean;
  readonly endDate?: string;
  readonly fiscalYear?: number;
  readonly period: "fiscal_year" | "fiscal_quarter" | "custom";
  readonly quarter?: number;
  readonly startDate?: string;
}): Promise<BookkeepingCashFlowReport> {
  const query = new URLSearchParams();
  query.set("period", params.period);
  if (params.fiscalYear !== undefined) query.set("fiscalYear", String(params.fiscalYear));
  if (params.quarter !== undefined) query.set("quarter", String(params.quarter));
  if (params.compare) query.set("compare", "true");
  if (params.startDate) query.set("startDate", params.startDate);
  if (params.endDate) query.set("endDate", params.endDate);
  const payload = await requestJson(
    `/api/organization/bookkeeping/reports/cash-flow?${query.toString()}`,
    bookkeepingCashFlowResponseSchema,
    { method: "GET" },
  );
  return payload.report;
}
