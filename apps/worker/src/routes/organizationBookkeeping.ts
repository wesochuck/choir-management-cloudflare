import {
  bookkeepingBackfillResponseSchema,
  bookkeepingBankImportDetailResponseSchema,
  bookkeepingBankImportsListResponseSchema,
  bookkeepingCashFlowQuerySchema,
  bookkeepingCashFlowResponseSchema,
  bookkeepingCategoriesResponseSchema,
  bookkeepingCategoryCreateRequestSchema,
  bookkeepingCategoryResponseSchema,
  bookkeepingCategoryUpdateRequestSchema,
  bookkeepingCsvPreviewRequestSchema,
  bookkeepingCsvPreviewResponseSchema,
  bookkeepingDepositDetailResponseSchema,
  bookkeepingEntryResponseSchema,
  bookkeepingEntryUpdateRequestSchema,
  bookkeepingEventFinancialQuerySchema,
  bookkeepingEventFinancialResponseSchema,
  bookkeepingEventsResponseSchema,
  bookkeepingForm990QuerySchema,
  bookkeepingForm990ResponseSchema,
  bookkeepingImportBatchConfirmRequestSchema,
  bookkeepingImportBatchConfirmResponseSchema,
  bookkeepingImportCreateEntryRequestSchema,
  bookkeepingImportCreateRequestSchema,
  bookkeepingImportLineActionResponseSchema,
  bookkeepingImportReconstructDepositRequestSchema,
  bookkeepingImportStripePayoutRequestSchema,
  bookkeepingIncomeExpenseQuerySchema,
  bookkeepingIncomeExpenseResponseSchema,
  bookkeepingLedgerCsvQuerySchema,
  bookkeepingManualEntryCreateRequestSchema,
  bookkeepingOpenReceiptsResponseSchema,
  bookkeepingReconciliationCompleteResponseSchema,
  bookkeepingReconciliationDiscardResponseSchema,
  bookkeepingReconciliationOverviewResponseSchema,
  bookkeepingReconciliationStartRequestSchema,
  bookkeepingReconciliationUndoResponseSchema,
  bookkeepingReconciliationUpdateRequestSchema,
  bookkeepingRecordDepositRequestSchema,
  bookkeepingRecordStripePayoutRequestSchema,
  bookkeepingRegisterQuerySchema,
  bookkeepingRegisterResponseSchema,
  bookkeepingSettingsResponseSchema,
  bookkeepingSettingsUpdateRequestSchema,
  bookkeepingStatusResponseSchema,
  bookkeepingTransactionDetailQuerySchema,
  bookkeepingTransactionDetailResponseSchema,
  bookkeepingTransferResponseSchema,
  bookkeepingUndoDepositResponseSchema,
  bookkeepingVoidEntryRequestSchema,
  type ProblemDetails,
  type BookkeepingLedgerEntry,
  type BookkeepingRegisterResponse,
} from "@choir/contracts";
import { BankCsvImportError, previewBankCsv } from "@choir/domain";
import type { Context, Hono } from "hono";
import { z } from "zod";
import { BookkeepingStoreError } from "../organization/bookkeeping";
import { organizationStoreStub } from "../organization/rpc/client";
import { authorizeCalendarRoute, type WorkerHonoEnvironment } from "./helpers";

const BOOKKEEPING_ERROR_MAP: readonly (readonly [string, string, string, 400 | 404 | 409])[] = [
  [
    "opening_balances_locked",
    "opening_balances_locked",
    "Books Start Date and opening balances cannot be changed after a completed reconciliation.",
    409,
  ],
  [
    "category_not_found",
    "category_not_found",
    "The requested Finance Category was not found.",
    404,
  ],
  ["entry_not_found", "entry_not_found", "The Ledger Entry was not found.", 404],
  [
    "entry_reconciled_locked",
    "entry_reconciled_locked",
    "This field is locked because the entry is part of a completed reconciliation.",
    409,
  ],
  [
    "derived_entry_immutable",
    "derived_entry_immutable",
    "Derived Entries come from source payment records and cannot change date, amount, or void status here.",
    409,
  ],
  [
    "split_sum_mismatch",
    "split_sum_mismatch",
    "Split line amounts must add up exactly to the entry total.",
    400,
  ],
  [
    "category_kind_mismatch",
    "category_kind_mismatch",
    "The selected Finance Category does not match this entry type.",
    400,
  ],
  [
    "splits_bank_only",
    "splits_bank_only",
    "Split entries are only supported in the Bank account.",
    400,
  ],
  ["deposit_not_found", "deposit_not_found", "The Deposit was not found.", 404],
  [
    "receipt_not_found",
    "receipt_not_found",
    "One or more selected receipts could not be found.",
    404,
  ],
  [
    "receipt_already_deposited",
    "receipt_already_deposited",
    "One or more selected receipts are already included in another deposit.",
    409,
  ],
  [
    "receipt_invalid",
    "receipt_invalid",
    "Only active positive Checks & cash to deposit receipts can be deposited.",
    400,
  ],
  [
    "deposit_amount_mismatch",
    "deposit_amount_mismatch",
    "The deposit amount must equal the exact total of the selected receipts.",
    400,
  ],
  [
    "reconciliation_not_found",
    "reconciliation_not_found",
    "The reconciliation was not found.",
    404,
  ],
  [
    "reconciliation_in_progress",
    "reconciliation_in_progress",
    "Finish or discard the current in-progress reconciliation before starting another.",
    409,
  ],
  [
    "reconciliation_not_in_progress",
    "reconciliation_not_in_progress",
    "Only an in-progress reconciliation can be modified.",
    409,
  ],
  [
    "reconciliation_not_balanced",
    "reconciliation_not_balanced",
    "Reconciliation can only be completed when the difference is exactly $0.00.",
    400,
  ],
  [
    "reconciliation_not_latest",
    "reconciliation_not_latest",
    "Only the most recent completed reconciliation can be undone.",
    409,
  ],
];

function parseBookkeepingRpcStatus(raw: string | undefined): 400 | 404 | 409 {
  if (raw === "400") return 400;
  if (raw === "404") return 404;
  return 409;
}

function mapBookkeepingError(context: Context<WorkerHonoEnvironment>, error: unknown) {
  const requestId = context.get("requestId");
  if (error instanceof BookkeepingStoreError) {
    const cleanMessage = error.message.replace(/^\[bookkeeping:\d{3}:[^\]]+\]\s*/, "");
    return context.json(
      { code: error.code, message: cleanMessage, requestId } satisfies ProblemDetails,
      error.status,
    );
  }
  const message = error instanceof Error ? error.message : "";
  const rpcPrefixMatch = /^\[bookkeeping:(400|404|409):([a-z0-9_]+)\]\s*(.+)$/.exec(message);
  if (rpcPrefixMatch) {
    const status = parseBookkeepingRpcStatus(rpcPrefixMatch[1]);
    const code = rpcPrefixMatch[2] ?? "bookkeeping_error";
    const userMessage = rpcPrefixMatch[3] ?? "Bookkeeping request failed.";
    return context.json({ code, message: userMessage, requestId } satisfies ProblemDetails, status);
  }
  for (const [needle, code, userMessage, status] of BOOKKEEPING_ERROR_MAP) {
    if (message.includes(needle)) {
      return context.json(
        { code, message: userMessage, requestId } satisfies ProblemDetails,
        status,
      );
    }
  }
  return context.json(
    {
      code: "bookkeeping_unavailable",
      message: "Bookkeeping is temporarily unavailable.",
      requestId,
    } satisfies ProblemDetails,
    503,
  );
}

export function registerRoutes(router: Hono<WorkerHonoEnvironment>): void {
  router.get("/api/organization/bookkeeping/settings", async (context) => {
    const auth = await authorizeCalendarRoute(context, false, "treasurer");
    const requestId = context.get("requestId");
    if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
    try {
      const settings = await organizationStoreStub(
        context.env,
        auth.organizationId,
      ).readBookkeepingSettings(auth.organizationId);
      return context.json(bookkeepingSettingsResponseSchema.parse({ requestId, settings }));
    } catch (error: unknown) {
      return mapBookkeepingError(context, error);
    }
  });

  router.put("/api/organization/bookkeeping/settings", async (context) => {
    const auth = await authorizeCalendarRoute(context, false, "treasurer");
    const requestId = context.get("requestId");
    if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
    const parsed = bookkeepingSettingsUpdateRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!parsed.success) {
      return context.json(
        {
          code: "validation_failed",
          message: parsed.error.issues[0]?.message ?? "Invalid bookkeeping settings.",
          requestId,
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const settings = await organizationStoreStub(
        context.env,
        auth.organizationId,
      ).updateBookkeepingSettings({
        actor: {
          actorUserId: auth.userId,
          organizationId: auth.organizationId,
          requestId,
        },
        input: parsed.data,
      });
      return context.json(bookkeepingSettingsResponseSchema.parse({ requestId, settings }));
    } catch (error: unknown) {
      return mapBookkeepingError(context, error);
    }
  });

  router.get("/api/organization/bookkeeping/categories", async (context) => {
    const auth = await authorizeCalendarRoute(context, false, "treasurer");
    const requestId = context.get("requestId");
    if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
    try {
      const categories = await organizationStoreStub(
        context.env,
        auth.organizationId,
      ).listBookkeepingCategories(auth.organizationId);
      return context.json(bookkeepingCategoriesResponseSchema.parse({ categories, requestId }));
    } catch (error: unknown) {
      return mapBookkeepingError(context, error);
    }
  });

  router.post("/api/organization/bookkeeping/categories", async (context) => {
    const auth = await authorizeCalendarRoute(context, false, "treasurer");
    const requestId = context.get("requestId");
    if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
    const parsed = bookkeepingCategoryCreateRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!parsed.success) {
      return context.json(
        {
          code: "validation_failed",
          message: parsed.error.issues[0]?.message ?? "Invalid category details.",
          requestId,
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const category = await organizationStoreStub(
        context.env,
        auth.organizationId,
      ).createBookkeepingCategory({
        actor: {
          actorUserId: auth.userId,
          organizationId: auth.organizationId,
          requestId,
        },
        input: parsed.data,
      });
      return context.json(bookkeepingCategoryResponseSchema.parse({ category, requestId }), 201);
    } catch (error: unknown) {
      return mapBookkeepingError(context, error);
    }
  });

  router.put("/api/organization/bookkeeping/categories/:categoryId", async (context) => {
    const auth = await authorizeCalendarRoute(context, false, "treasurer");
    const requestId = context.get("requestId");
    if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
    const categoryId = z.uuid().safeParse(context.req.param("categoryId"));
    if (!categoryId.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid category ID is required.",
          requestId,
        } satisfies ProblemDetails,
        400,
      );
    }
    const parsed = bookkeepingCategoryUpdateRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!parsed.success) {
      return context.json(
        {
          code: "validation_failed",
          message: parsed.error.issues[0]?.message ?? "Invalid category update.",
          requestId,
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const category = await organizationStoreStub(
        context.env,
        auth.organizationId,
      ).updateBookkeepingCategory({
        actor: {
          actorUserId: auth.userId,
          organizationId: auth.organizationId,
          requestId,
        },
        categoryId: categoryId.data,
        input: parsed.data,
      });
      return context.json(bookkeepingCategoryResponseSchema.parse({ category, requestId }));
    } catch (error: unknown) {
      return mapBookkeepingError(context, error);
    }
  });

  async function resolveEntryActorNamesMap(
    db: D1Database,
    organizationId: string,
    entries: readonly BookkeepingLedgerEntry[],
  ): Promise<ReadonlyMap<string, string>> {
    const actorIds = new Set<string>();
    const collectActor = (raw: string): void => {
      const id = raw.trim();
      if (!id || id === "system" || id.startsWith("system:")) return;
      actorIds.add(id);
    };
    for (const entry of entries) {
      collectActor(entry.createdBy);
      collectActor(entry.updatedBy);
    }
    const nameByUserId = new Map<string, string>();
    if (actorIds.size === 0) return nameByUserId;

    const allIds = [...actorIds];
    const CHUNK_SIZE = 80;
    for (let i = 0; i < allIds.length; i += CHUNK_SIZE) {
      const chunk = allIds.slice(i, i + CHUNK_SIZE);
      const placeholders = chunk.map(() => "?").join(", ");
      const result = await db
        .prepare(
          `SELECT m.userId, u.name, u.email
         FROM member m
         INNER JOIN user u ON u.id = m.userId
         WHERE m.organizationId = ?
           AND m.userId IN (${placeholders})`,
        )
        .bind(organizationId, ...chunk)
        .all<{ email: string; name: string; userId: string }>();
      for (const row of result.results) {
        const display = row.name.trim() || row.email.trim();
        if (display) {
          nameByUserId.set(row.userId, display);
        }
      }
    }
    return nameByUserId;
  }

  async function resolveRegisterActorNames(
    db: D1Database,
    organizationId: string,
    register: BookkeepingRegisterResponse,
  ): Promise<BookkeepingRegisterResponse> {
    const entries: BookkeepingLedgerEntry[] = [];
    for (const row of register.rows) {
      if (row.rowType === "entry") {
        entries.push(row.entry);
      } else {
        entries.push(...row.entries);
      }
    }
    const nameByUserId = await resolveEntryActorNamesMap(db, organizationId, entries);
    if (nameByUserId.size === 0) return register;

    const attachNames = (entry: BookkeepingLedgerEntry) => ({
      ...entry,
      createdByName: nameByUserId.get(entry.createdBy) ?? null,
      updatedByName: nameByUserId.get(entry.updatedBy) ?? null,
    });

    return {
      ...register,
      rows: register.rows.map((row) =>
        row.rowType === "entry"
          ? { ...row, entry: attachNames(row.entry) }
          : { ...row, entries: row.entries.map(attachNames) },
      ),
    };
  }

  router.get("/api/organization/bookkeeping/register", async (context) => {
    const auth = await authorizeCalendarRoute(context, false, "treasurer");
    const requestId = context.get("requestId");
    if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
    const parsedQuery = bookkeepingRegisterQuerySchema.safeParse({
      account: context.req.query("account") ?? undefined,
      from: context.req.query("from") ?? undefined,
      includeVoided: context.req.query("includeVoided") ?? undefined,
      search: context.req.query("search") ?? undefined,
      to: context.req.query("to") ?? undefined,
    });
    if (!parsedQuery.success) {
      return context.json(
        {
          code: "validation_failed",
          message: parsedQuery.error.issues[0]?.message ?? "Invalid register filters.",
          requestId,
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const register = await organizationStoreStub(
        context.env,
        auth.organizationId,
      ).listBookkeepingRegister({
        organizationId: auth.organizationId,
        query: parsedQuery.data,
        requestId,
      });
      const enriched = await resolveRegisterActorNames(
        context.env.CONTROL_DB,
        auth.organizationId,
        register,
      );
      return context.json(bookkeepingRegisterResponseSchema.parse(enriched));
    } catch (error: unknown) {
      return mapBookkeepingError(context, error);
    }
  });

  router.get("/api/organization/bookkeeping/entries/:entryId", async (context) => {
    const auth = await authorizeCalendarRoute(context, false, "treasurer");
    const requestId = context.get("requestId");
    if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
    const entryId = z.uuid().safeParse(context.req.param("entryId"));
    if (!entryId.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid entry ID is required.",
          requestId,
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const entry = await organizationStoreStub(
        context.env,
        auth.organizationId,
      ).readBookkeepingEntry({ entryId: entryId.data, organizationId: auth.organizationId });
      return context.json(bookkeepingEntryResponseSchema.parse({ entry, requestId }));
    } catch (error: unknown) {
      return mapBookkeepingError(context, error);
    }
  });

  router.post("/api/organization/bookkeeping/entries", async (context) => {
    const auth = await authorizeCalendarRoute(context, false, "treasurer");
    const requestId = context.get("requestId");
    if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
    const parsed = bookkeepingManualEntryCreateRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!parsed.success) {
      return context.json(
        {
          code: "validation_failed",
          message: parsed.error.issues[0]?.message ?? "Invalid ledger entry details.",
          requestId,
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const entry = await organizationStoreStub(
        context.env,
        auth.organizationId,
      ).createManualBookkeepingEntry({
        actor: {
          actorUserId: auth.userId,
          organizationId: auth.organizationId,
          requestId,
        },
        input: parsed.data,
      });
      return context.json(bookkeepingEntryResponseSchema.parse({ entry, requestId }), 201);
    } catch (error: unknown) {
      return mapBookkeepingError(context, error);
    }
  });

  router.put("/api/organization/bookkeeping/entries/:entryId", async (context) => {
    const auth = await authorizeCalendarRoute(context, false, "treasurer");
    const requestId = context.get("requestId");
    if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
    const entryId = z.uuid().safeParse(context.req.param("entryId"));
    if (!entryId.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid entry ID is required.",
          requestId,
        } satisfies ProblemDetails,
        400,
      );
    }
    const parsed = bookkeepingEntryUpdateRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!parsed.success) {
      return context.json(
        {
          code: "validation_failed",
          message: parsed.error.issues[0]?.message ?? "Invalid ledger entry update.",
          requestId,
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const entry = await organizationStoreStub(
        context.env,
        auth.organizationId,
      ).updateBookkeepingEntry({
        actor: {
          actorUserId: auth.userId,
          organizationId: auth.organizationId,
          requestId,
        },
        entryId: entryId.data,
        input: parsed.data,
      });
      return context.json(bookkeepingEntryResponseSchema.parse({ entry, requestId }));
    } catch (error: unknown) {
      return mapBookkeepingError(context, error);
    }
  });

  router.post("/api/organization/bookkeeping/entries/:entryId/void", async (context) => {
    const auth = await authorizeCalendarRoute(context, false, "treasurer");
    const requestId = context.get("requestId");
    if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
    const entryId = z.uuid().safeParse(context.req.param("entryId"));
    if (!entryId.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid entry ID is required.",
          requestId,
        } satisfies ProblemDetails,
        400,
      );
    }
    let reason = "";
    const rawBody = await context.req.text();
    if (rawBody.trim().length > 0) {
      let jsonBody: unknown;
      try {
        jsonBody = JSON.parse(rawBody);
      } catch {
        return context.json(
          {
            code: "validation_failed",
            message: "Invalid JSON body.",
            requestId,
          } satisfies ProblemDetails,
          400,
        );
      }
      const parsedBody = bookkeepingVoidEntryRequestSchema.safeParse(jsonBody);
      if (!parsedBody.success) {
        return context.json(
          {
            code: "validation_failed",
            message: parsedBody.error.issues[0]?.message ?? "Invalid void request.",
            requestId,
          } satisfies ProblemDetails,
          400,
        );
      }
      reason = parsedBody.data.reason;
    }
    try {
      const entry = await organizationStoreStub(
        context.env,
        auth.organizationId,
      ).voidBookkeepingEntry({
        actor: {
          actorUserId: auth.userId,
          organizationId: auth.organizationId,
          requestId,
        },
        entryId: entryId.data,
        ...(reason ? { reason } : {}),
      });
      return context.json(bookkeepingEntryResponseSchema.parse({ entry, requestId }));
    } catch (error: unknown) {
      return mapBookkeepingError(context, error);
    }
  });

  router.get("/api/organization/bookkeeping/backfill", async (context) => {
    const auth = await authorizeCalendarRoute(context, false, "treasurer");
    const requestId = context.get("requestId");
    if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
    try {
      const backfill = await organizationStoreStub(
        context.env,
        auth.organizationId,
      ).readBookkeepingBackfillStatus(auth.organizationId);
      return context.json(bookkeepingBackfillResponseSchema.parse({ backfill, requestId }));
    } catch (error: unknown) {
      return mapBookkeepingError(context, error);
    }
  });

  router.get("/api/organization/bookkeeping/status", async (context) => {
    const auth = await authorizeCalendarRoute(context, false, "treasurer");
    const requestId = context.get("requestId");
    if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
    try {
      const status = await organizationStoreStub(
        context.env,
        auth.organizationId,
      ).readBookkeepingStatus(auth.organizationId);
      return context.json(bookkeepingStatusResponseSchema.parse({ requestId, status }));
    } catch (error: unknown) {
      return mapBookkeepingError(context, error);
    }
  });

  router.get("/api/organization/bookkeeping/undeposited-receipts", async (context) => {
    const auth = await authorizeCalendarRoute(context, false, "treasurer");
    const requestId = context.get("requestId");
    if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
    try {
      const result = await organizationStoreStub(
        context.env,
        auth.organizationId,
      ).listOpenUndepositedReceipts(auth.organizationId);
      return context.json(
        bookkeepingOpenReceiptsResponseSchema.parse({
          ...result,
          requestId,
        }),
      );
    } catch (error: unknown) {
      return mapBookkeepingError(context, error);
    }
  });

  router.post("/api/organization/bookkeeping/deposits", async (context) => {
    const auth = await authorizeCalendarRoute(context, false, "treasurer");
    const requestId = context.get("requestId");
    if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
    const parsed = bookkeepingRecordDepositRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!parsed.success) {
      return context.json(
        {
          code: "validation_failed",
          message: parsed.error.issues[0]?.message ?? "Invalid deposit details.",
          requestId,
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const result = await organizationStoreStub(
        context.env,
        auth.organizationId,
      ).recordBookkeepingDeposit({
        actor: {
          actorUserId: auth.userId,
          organizationId: auth.organizationId,
          requestId,
        },
        input: parsed.data,
      });
      return context.json(bookkeepingTransferResponseSchema.parse({ ...result, requestId }), 201);
    } catch (error: unknown) {
      return mapBookkeepingError(context, error);
    }
  });

  router.get("/api/organization/bookkeeping/deposits/:transferGroupId", async (context) => {
    const auth = await authorizeCalendarRoute(context, false, "treasurer");
    const requestId = context.get("requestId");
    if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
    const transferGroupId = z.uuid().safeParse(context.req.param("transferGroupId"));
    if (!transferGroupId.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid deposit ID is required.",
          requestId,
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const detail = await organizationStoreStub(
        context.env,
        auth.organizationId,
      ).readBookkeepingDepositDetail({
        organizationId: auth.organizationId,
        transferGroupId: transferGroupId.data,
      });
      const allEntries: BookkeepingLedgerEntry[] = [
        ...(detail.bankEntry ? [detail.bankEntry] : []),
        ...(detail.sourceEntry ? [detail.sourceEntry] : []),
        ...detail.receipts,
      ];
      const nameByUserId = await resolveEntryActorNamesMap(
        context.env.CONTROL_DB,
        auth.organizationId,
        allEntries,
      );
      const attachNames = (entry: BookkeepingLedgerEntry): BookkeepingLedgerEntry => ({
        ...entry,
        createdByName: nameByUserId.get(entry.createdBy) ?? null,
        updatedByName: nameByUserId.get(entry.updatedBy) ?? null,
      });
      return context.json(
        bookkeepingDepositDetailResponseSchema.parse({
          bankEntry: detail.bankEntry ? attachNames(detail.bankEntry) : null,
          receipts: detail.receipts.map(attachNames),
          requestId,
          sourceEntry: detail.sourceEntry ? attachNames(detail.sourceEntry) : null,
          transferGroupId: detail.transferGroupId,
        }),
      );
    } catch (error: unknown) {
      return mapBookkeepingError(context, error);
    }
  });

  router.post("/api/organization/bookkeeping/deposits/:transferGroupId/undo", async (context) => {
    const auth = await authorizeCalendarRoute(context, false, "treasurer");
    const requestId = context.get("requestId");
    if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
    const transferGroupId = z.uuid().safeParse(context.req.param("transferGroupId"));
    if (!transferGroupId.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid deposit ID is required.",
          requestId,
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const result = await organizationStoreStub(
        context.env,
        auth.organizationId,
      ).undoBookkeepingDeposit({
        actor: {
          actorUserId: auth.userId,
          organizationId: auth.organizationId,
          requestId,
        },
        transferGroupId: transferGroupId.data,
      });
      return context.json(bookkeepingUndoDepositResponseSchema.parse({ ...result, requestId }));
    } catch (error: unknown) {
      return mapBookkeepingError(context, error);
    }
  });

  router.post("/api/organization/bookkeeping/transfers/stripe-payout", async (context) => {
    const auth = await authorizeCalendarRoute(context, false, "treasurer");
    const requestId = context.get("requestId");
    if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
    const parsed = bookkeepingRecordStripePayoutRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!parsed.success) {
      return context.json(
        {
          code: "validation_failed",
          message: parsed.error.issues[0]?.message ?? "Invalid Stripe payout details.",
          requestId,
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const result = await organizationStoreStub(
        context.env,
        auth.organizationId,
      ).recordBookkeepingStripePayout({
        actor: {
          actorUserId: auth.userId,
          organizationId: auth.organizationId,
          requestId,
        },
        input: parsed.data,
      });
      return context.json(bookkeepingTransferResponseSchema.parse({ ...result, requestId }), 201);
    } catch (error: unknown) {
      return mapBookkeepingError(context, error);
    }
  });

  // -------------------------------------------------------------------------
  // Phase 4: Bank CSV Import & 3-Bucket Review
  // -------------------------------------------------------------------------

  router.get("/api/organization/bookkeeping/imports", async (context) => {
    const auth = await authorizeCalendarRoute(context, false, "treasurer");
    const requestId = context.get("requestId");
    if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
    try {
      const result = await organizationStoreStub(
        context.env,
        auth.organizationId,
      ).listBookkeepingBankImports(auth.organizationId);
      return context.json(bookkeepingBankImportsListResponseSchema.parse({ ...result, requestId }));
    } catch (error: unknown) {
      return mapBookkeepingError(context, error);
    }
  });

  router.post("/api/organization/bookkeeping/imports/preview", async (context) => {
    const auth = await authorizeCalendarRoute(context, false, "treasurer");
    const requestId = context.get("requestId");
    if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
    const parsed = bookkeepingCsvPreviewRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!parsed.success) {
      return context.json(
        {
          code: "validation_failed",
          message: parsed.error.issues[0]?.message ?? "Invalid CSV preview request.",
          requestId,
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const savedMapping =
        parsed.data.mapping === undefined
          ? await organizationStoreStub(
              context.env,
              auth.organizationId,
            ).readBookkeepingSavedCsvMapping(auth.organizationId)
          : null;
      const effectiveMapping = parsed.data.mapping ?? savedMapping ?? undefined;
      const preview = previewBankCsv(parsed.data.csvText, effectiveMapping);
      return context.json(
        bookkeepingCsvPreviewResponseSchema.parse({
          ...preview,
          requestId,
          savedMappingUsed: parsed.data.mapping === undefined && savedMapping !== null,
        }),
      );
    } catch (error: unknown) {
      if (error instanceof BankCsvImportError) {
        return context.json(
          { code: error.code, message: error.message, requestId } satisfies ProblemDetails,
          400,
        );
      }
      return mapBookkeepingError(context, error);
    }
  });

  router.post("/api/organization/bookkeeping/imports", async (context) => {
    const auth = await authorizeCalendarRoute(context, false, "treasurer");
    const requestId = context.get("requestId");
    if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
    const parsed = bookkeepingImportCreateRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!parsed.success) {
      return context.json(
        {
          code: "validation_failed",
          message: parsed.error.issues[0]?.message ?? "Invalid bank import request.",
          requestId,
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const result = await organizationStoreStub(
        context.env,
        auth.organizationId,
      ).createBookkeepingBankImportDraft({
        actor: {
          actorUserId: auth.userId,
          organizationId: auth.organizationId,
          requestId,
        },
        input: parsed.data,
      });
      return context.json(
        bookkeepingBankImportDetailResponseSchema.parse({ ...result, requestId }),
        201,
      );
    } catch (error: unknown) {
      return mapBookkeepingError(context, error);
    }
  });

  router.get("/api/organization/bookkeeping/imports/:importId", async (context) => {
    const auth = await authorizeCalendarRoute(context, false, "treasurer");
    const requestId = context.get("requestId");
    if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
    const importId = z.uuid().safeParse(context.req.param("importId"));
    if (!importId.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid import ID is required.",
          requestId,
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const result = await organizationStoreStub(
        context.env,
        auth.organizationId,
      ).readBookkeepingBankImportDetail({
        importId: importId.data,
        organizationId: auth.organizationId,
      });
      return context.json(
        bookkeepingBankImportDetailResponseSchema.parse({ ...result, requestId }),
      );
    } catch (error: unknown) {
      return mapBookkeepingError(context, error);
    }
  });

  router.post("/api/organization/bookkeeping/imports/:importId/batch-confirm", async (context) => {
    const auth = await authorizeCalendarRoute(context, false, "treasurer");
    const requestId = context.get("requestId");
    if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
    const importId = z.uuid().safeParse(context.req.param("importId"));
    if (!importId.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid import ID is required.",
          requestId,
        } satisfies ProblemDetails,
        400,
      );
    }
    const parsed = bookkeepingImportBatchConfirmRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => ({})),
    );
    if (!parsed.success) {
      return context.json(
        {
          code: "validation_failed",
          message: parsed.error.issues[0]?.message ?? "Invalid batch confirm request.",
          requestId,
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const result = await organizationStoreStub(
        context.env,
        auth.organizationId,
      ).batchConfirmBookkeepingBankImportSuggestions({
        actor: {
          actorUserId: auth.userId,
          organizationId: auth.organizationId,
          requestId,
        },
        filter: parsed.data.filter,
        importId: importId.data,
      });
      return context.json(
        bookkeepingImportBatchConfirmResponseSchema.parse({ ...result, requestId }),
      );
    } catch (error: unknown) {
      return mapBookkeepingError(context, error);
    }
  });

  router.post(
    "/api/organization/bookkeeping/imports/:importId/lines/:lineId/confirm",
    async (context) => {
      const auth = await authorizeCalendarRoute(context, false, "treasurer");
      const requestId = context.get("requestId");
      if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
      const importId = z.uuid().safeParse(context.req.param("importId"));
      const lineId = z.uuid().safeParse(context.req.param("lineId"));
      if (!importId.success || !lineId.success) {
        return context.json(
          {
            code: "validation_failed",
            message: "Valid import and line IDs are required.",
            requestId,
          } satisfies ProblemDetails,
          400,
        );
      }
      try {
        const result = await organizationStoreStub(
          context.env,
          auth.organizationId,
        ).confirmBookkeepingBankImportSuggestion({
          actor: {
            actorUserId: auth.userId,
            organizationId: auth.organizationId,
            requestId,
          },
          importId: importId.data,
          lineId: lineId.data,
        });
        return context.json(
          bookkeepingImportLineActionResponseSchema.parse({ ...result, requestId }),
        );
      } catch (error: unknown) {
        return mapBookkeepingError(context, error);
      }
    },
  );

  router.post(
    "/api/organization/bookkeeping/imports/:importId/lines/:lineId/create-entry",
    async (context) => {
      const auth = await authorizeCalendarRoute(context, false, "treasurer");
      const requestId = context.get("requestId");
      if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
      const importId = z.uuid().safeParse(context.req.param("importId"));
      const lineId = z.uuid().safeParse(context.req.param("lineId"));
      if (!importId.success || !lineId.success) {
        return context.json(
          {
            code: "validation_failed",
            message: "Valid import and line IDs are required.",
            requestId,
          } satisfies ProblemDetails,
          400,
        );
      }
      const parsed = bookkeepingImportCreateEntryRequestSchema.safeParse(
        await context.req.json<unknown>().catch(() => null),
      );
      if (!parsed.success) {
        return context.json(
          {
            code: "validation_failed",
            message: parsed.error.issues[0]?.message ?? "Invalid ledger entry details.",
            requestId,
          } satisfies ProblemDetails,
          400,
        );
      }
      try {
        const result = await organizationStoreStub(
          context.env,
          auth.organizationId,
        ).createBookkeepingEntryFromImportLine({
          actor: {
            actorUserId: auth.userId,
            organizationId: auth.organizationId,
            requestId,
          },
          importId: importId.data,
          input: parsed.data,
          lineId: lineId.data,
        });
        return context.json(
          bookkeepingImportLineActionResponseSchema.parse({ ...result, requestId }),
          201,
        );
      } catch (error: unknown) {
        return mapBookkeepingError(context, error);
      }
    },
  );

  router.post(
    "/api/organization/bookkeeping/imports/:importId/lines/:lineId/reconstruct-deposit",
    async (context) => {
      const auth = await authorizeCalendarRoute(context, false, "treasurer");
      const requestId = context.get("requestId");
      if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
      const importId = z.uuid().safeParse(context.req.param("importId"));
      const lineId = z.uuid().safeParse(context.req.param("lineId"));
      if (!importId.success || !lineId.success) {
        return context.json(
          {
            code: "validation_failed",
            message: "Valid import and line IDs are required.",
            requestId,
          } satisfies ProblemDetails,
          400,
        );
      }
      const parsed = bookkeepingImportReconstructDepositRequestSchema.safeParse(
        await context.req.json<unknown>().catch(() => null),
      );
      if (!parsed.success) {
        return context.json(
          {
            code: "validation_failed",
            message: parsed.error.issues[0]?.message ?? "Invalid deposit reconstruction request.",
            requestId,
          } satisfies ProblemDetails,
          400,
        );
      }
      try {
        const result = await organizationStoreStub(
          context.env,
          auth.organizationId,
        ).reconstructBookkeepingDepositFromImportLine({
          actor: {
            actorUserId: auth.userId,
            organizationId: auth.organizationId,
            requestId,
          },
          importId: importId.data,
          input: parsed.data,
          lineId: lineId.data,
        });
        return context.json(
          bookkeepingImportLineActionResponseSchema.parse({ ...result, requestId }),
          201,
        );
      } catch (error: unknown) {
        return mapBookkeepingError(context, error);
      }
    },
  );

  router.post(
    "/api/organization/bookkeeping/imports/:importId/lines/:lineId/stripe-payout",
    async (context) => {
      const auth = await authorizeCalendarRoute(context, false, "treasurer");
      const requestId = context.get("requestId");
      if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
      const importId = z.uuid().safeParse(context.req.param("importId"));
      const lineId = z.uuid().safeParse(context.req.param("lineId"));
      if (!importId.success || !lineId.success) {
        return context.json(
          {
            code: "validation_failed",
            message: "Valid import and line IDs are required.",
            requestId,
          } satisfies ProblemDetails,
          400,
        );
      }
      const parsed = bookkeepingImportStripePayoutRequestSchema.safeParse(
        await context.req.json<unknown>().catch(() => ({})),
      );
      if (!parsed.success) {
        return context.json(
          {
            code: "validation_failed",
            message: parsed.error.issues[0]?.message ?? "Invalid Stripe payout request.",
            requestId,
          } satisfies ProblemDetails,
          400,
        );
      }
      try {
        const result = await organizationStoreStub(
          context.env,
          auth.organizationId,
        ).recordBookkeepingStripePayoutFromImportLine({
          actor: {
            actorUserId: auth.userId,
            organizationId: auth.organizationId,
            requestId,
          },
          importId: importId.data,
          input: parsed.data,
          lineId: lineId.data,
        });
        return context.json(
          bookkeepingImportLineActionResponseSchema.parse({ ...result, requestId }),
          201,
        );
      } catch (error: unknown) {
        return mapBookkeepingError(context, error);
      }
    },
  );

  router.post(
    "/api/organization/bookkeeping/imports/:importId/lines/:lineId/skip",
    async (context) => {
      const auth = await authorizeCalendarRoute(context, false, "treasurer");
      const requestId = context.get("requestId");
      if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
      const importId = z.uuid().safeParse(context.req.param("importId"));
      const lineId = z.uuid().safeParse(context.req.param("lineId"));
      if (!importId.success || !lineId.success) {
        return context.json(
          {
            code: "validation_failed",
            message: "Valid import and line IDs are required.",
            requestId,
          } satisfies ProblemDetails,
          400,
        );
      }
      try {
        const result = await organizationStoreStub(
          context.env,
          auth.organizationId,
        ).skipBookkeepingBankImportLine({
          actor: {
            actorUserId: auth.userId,
            organizationId: auth.organizationId,
            requestId,
          },
          importId: importId.data,
          lineId: lineId.data,
        });
        return context.json(
          bookkeepingImportLineActionResponseSchema.parse({ ...result, requestId }),
        );
      } catch (error: unknown) {
        return mapBookkeepingError(context, error);
      }
    },
  );

  router.post("/api/organization/bookkeeping/imports/:importId/complete", async (context) => {
    const auth = await authorizeCalendarRoute(context, false, "treasurer");
    const requestId = context.get("requestId");
    if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
    const importId = z.uuid().safeParse(context.req.param("importId"));
    if (!importId.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid import ID is required.",
          requestId,
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const result = await organizationStoreStub(
        context.env,
        auth.organizationId,
      ).completeBookkeepingBankImport({
        actor: {
          actorUserId: auth.userId,
          organizationId: auth.organizationId,
          requestId,
        },
        importId: importId.data,
      });
      return context.json(
        bookkeepingBankImportDetailResponseSchema.parse({ ...result, requestId }),
      );
    } catch (error: unknown) {
      return mapBookkeepingError(context, error);
    }
  });

  router.post("/api/organization/bookkeeping/imports/:importId/discard", async (context) => {
    const auth = await authorizeCalendarRoute(context, false, "treasurer");
    const requestId = context.get("requestId");
    if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
    const importId = z.uuid().safeParse(context.req.param("importId"));
    if (!importId.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid import ID is required.",
          requestId,
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const result = await organizationStoreStub(
        context.env,
        auth.organizationId,
      ).discardBookkeepingBankImport({
        actor: {
          actorUserId: auth.userId,
          organizationId: auth.organizationId,
          requestId,
        },
        importId: importId.data,
      });
      return context.json(
        bookkeepingBankImportDetailResponseSchema.parse({ ...result, requestId }),
      );
    } catch (error: unknown) {
      return mapBookkeepingError(context, error);
    }
  });

  // -------------------------------------------------------------------------
  // Phase 5: Bank Reconciliation, Partial Locking & Undo
  // -------------------------------------------------------------------------

  router.get("/api/organization/bookkeeping/reconciliations", async (context) => {
    const auth = await authorizeCalendarRoute(context, false, "treasurer");
    const requestId = context.get("requestId");
    if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
    try {
      const overview = await organizationStoreStub(
        context.env,
        auth.organizationId,
      ).readBookkeepingReconciliationOverview({
        organizationId: auth.organizationId,
        requestId,
      });
      return context.json(bookkeepingReconciliationOverviewResponseSchema.parse(overview));
    } catch (error: unknown) {
      return mapBookkeepingError(context, error);
    }
  });

  router.post("/api/organization/bookkeeping/reconciliations", async (context) => {
    const auth = await authorizeCalendarRoute(context, false, "treasurer");
    const requestId = context.get("requestId");
    if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
    const parsed = bookkeepingReconciliationStartRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!parsed.success) {
      return context.json(
        {
          code: "validation_failed",
          message: parsed.error.issues[0]?.message ?? "Invalid reconciliation details.",
          requestId,
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const stub = organizationStoreStub(context.env, auth.organizationId);
      await stub.startBookkeepingReconciliation({
        actor: {
          actorUserId: auth.userId,
          organizationId: auth.organizationId,
          requestId,
        },
        input: parsed.data,
      });
      const overview = await stub.readBookkeepingReconciliationOverview({
        organizationId: auth.organizationId,
        requestId,
      });
      return context.json(bookkeepingReconciliationOverviewResponseSchema.parse(overview), 201);
    } catch (error: unknown) {
      return mapBookkeepingError(context, error);
    }
  });

  router.put("/api/organization/bookkeeping/reconciliations/:reconciliationId", async (context) => {
    const auth = await authorizeCalendarRoute(context, false, "treasurer");
    const requestId = context.get("requestId");
    if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
    const reconciliationId = z.uuid().safeParse(context.req.param("reconciliationId"));
    if (!reconciliationId.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid reconciliation ID is required.",
          requestId,
        } satisfies ProblemDetails,
        400,
      );
    }
    const parsed = bookkeepingReconciliationUpdateRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!parsed.success) {
      return context.json(
        {
          code: "validation_failed",
          message: parsed.error.issues[0]?.message ?? "Invalid reconciliation update.",
          requestId,
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const stub = organizationStoreStub(context.env, auth.organizationId);
      await stub.updateBookkeepingReconciliation({
        actor: {
          actorUserId: auth.userId,
          organizationId: auth.organizationId,
          requestId,
        },
        input: parsed.data,
        reconciliationId: reconciliationId.data,
      });
      const overview = await stub.readBookkeepingReconciliationOverview({
        organizationId: auth.organizationId,
        requestId,
      });
      return context.json(bookkeepingReconciliationOverviewResponseSchema.parse(overview));
    } catch (error: unknown) {
      return mapBookkeepingError(context, error);
    }
  });

  router.post(
    "/api/organization/bookkeeping/reconciliations/:reconciliationId/complete",
    async (context) => {
      const auth = await authorizeCalendarRoute(context, false, "treasurer");
      const requestId = context.get("requestId");
      if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
      const reconciliationId = z.uuid().safeParse(context.req.param("reconciliationId"));
      if (!reconciliationId.success) {
        return context.json(
          {
            code: "validation_failed",
            message: "A valid reconciliation ID is required.",
            requestId,
          } satisfies ProblemDetails,
          400,
        );
      }
      try {
        const result = await organizationStoreStub(
          context.env,
          auth.organizationId,
        ).completeBookkeepingReconciliation({
          actor: {
            actorUserId: auth.userId,
            organizationId: auth.organizationId,
            requestId,
          },
          reconciliationId: reconciliationId.data,
        });
        return context.json(
          bookkeepingReconciliationCompleteResponseSchema.parse({ ...result, requestId }),
        );
      } catch (error: unknown) {
        return mapBookkeepingError(context, error);
      }
    },
  );

  router.post(
    "/api/organization/bookkeeping/reconciliations/:reconciliationId/discard",
    async (context) => {
      const auth = await authorizeCalendarRoute(context, false, "treasurer");
      const requestId = context.get("requestId");
      if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
      const reconciliationId = z.uuid().safeParse(context.req.param("reconciliationId"));
      if (!reconciliationId.success) {
        return context.json(
          {
            code: "validation_failed",
            message: "A valid reconciliation ID is required.",
            requestId,
          } satisfies ProblemDetails,
          400,
        );
      }
      try {
        const result = await organizationStoreStub(
          context.env,
          auth.organizationId,
        ).discardBookkeepingReconciliation({
          actor: {
            actorUserId: auth.userId,
            organizationId: auth.organizationId,
            requestId,
          },
          reconciliationId: reconciliationId.data,
        });
        return context.json(
          bookkeepingReconciliationDiscardResponseSchema.parse({ ...result, requestId }),
        );
      } catch (error: unknown) {
        return mapBookkeepingError(context, error);
      }
    },
  );

  // Undo latest completed reconciliation: Owner/Administrator ONLY (no treasurer scope).
  router.post(
    "/api/organization/bookkeeping/reconciliations/:reconciliationId/undo",
    async (context) => {
      const auth = await authorizeCalendarRoute(context, true);
      const requestId = context.get("requestId");
      if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
      const reconciliationId = z.uuid().safeParse(context.req.param("reconciliationId"));
      if (!reconciliationId.success) {
        return context.json(
          {
            code: "validation_failed",
            message: "A valid reconciliation ID is required.",
            requestId,
          } satisfies ProblemDetails,
          400,
        );
      }
      try {
        const result = await organizationStoreStub(
          context.env,
          auth.organizationId,
        ).undoLatestBookkeepingReconciliation({
          actor: {
            actorUserId: auth.userId,
            organizationId: auth.organizationId,
            requestId,
          },
          reconciliationId: reconciliationId.data,
        });
        return context.json(
          bookkeepingReconciliationUndoResponseSchema.parse({ ...result, requestId }),
        );
      } catch (error: unknown) {
        return mapBookkeepingError(context, error);
      }
    },
  );

  // -------------------------------------------------------------------------
  // Phase 6: Reports, Form 990 Summary & Ledger CSV Export
  // -------------------------------------------------------------------------

  const queryParamOrUndefined = (value: string | undefined): string | undefined =>
    value && value.length > 0 ? value : undefined;

  router.get("/api/organization/bookkeeping/reports/income-expense", async (context) => {
    const auth = await authorizeCalendarRoute(context, false, "treasurer");
    const requestId = context.get("requestId");
    if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
    const parsed = bookkeepingIncomeExpenseQuerySchema.safeParse({
      compare: context.req.query("compare"),
      endDate: queryParamOrUndefined(context.req.query("endDate")),
      fiscalYear: queryParamOrUndefined(context.req.query("fiscalYear")),
      period: queryParamOrUndefined(context.req.query("period")),
      quarter: queryParamOrUndefined(context.req.query("quarter")),
      startDate: queryParamOrUndefined(context.req.query("startDate")),
    });
    if (!parsed.success) {
      return context.json(
        {
          code: "validation_failed",
          message: parsed.error.issues[0]?.message ?? "Invalid report parameters.",
          requestId,
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const report = await organizationStoreStub(
        context.env,
        auth.organizationId,
      ).readBookkeepingIncomeExpenseReport({
        organizationId: auth.organizationId,
        query: parsed.data,
      });
      return context.json(bookkeepingIncomeExpenseResponseSchema.parse({ report, requestId }));
    } catch (error: unknown) {
      return mapBookkeepingError(context, error);
    }
  });

  router.get("/api/organization/bookkeeping/reports/form-990", async (context) => {
    const auth = await authorizeCalendarRoute(context, false, "treasurer");
    const requestId = context.get("requestId");
    if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
    const parsed = bookkeepingForm990QuerySchema.safeParse({
      fiscalYear: queryParamOrUndefined(context.req.query("fiscalYear")),
    });
    if (!parsed.success) {
      return context.json(
        {
          code: "validation_failed",
          message: parsed.error.issues[0]?.message ?? "Invalid Form 990 report parameters.",
          requestId,
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const summary = await organizationStoreStub(
        context.env,
        auth.organizationId,
      ).readBookkeepingForm990Summary({
        organizationId: auth.organizationId,
        query: parsed.data,
      });
      return context.json(bookkeepingForm990ResponseSchema.parse({ requestId, summary }));
    } catch (error: unknown) {
      return mapBookkeepingError(context, error);
    }
  });

  router.get("/api/organization/bookkeeping/reports/ledger.csv", async (context) => {
    const auth = await authorizeCalendarRoute(context, false, "treasurer");
    const requestId = context.get("requestId");
    if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
    const parsed = bookkeepingLedgerCsvQuerySchema.safeParse({
      account: queryParamOrUndefined(context.req.query("account")),
      from: queryParamOrUndefined(context.req.query("from")),
      includeVoided: context.req.query("includeVoided"),
      to: queryParamOrUndefined(context.req.query("to")),
    });
    if (!parsed.success) {
      return context.json(
        {
          code: "validation_failed",
          message: parsed.error.issues[0]?.message ?? "Invalid CSV export parameters.",
          requestId,
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const exported = await organizationStoreStub(
        context.env,
        auth.organizationId,
      ).exportBookkeepingLedgerCsv({
        organizationId: auth.organizationId,
        query: parsed.data,
      });
      return context.body(exported.csv, 200, {
        "Cache-Control": "no-store",
        "Content-Disposition": `attachment; filename="${exported.filename}"`,
        "Content-Type": "text/csv; charset=utf-8",
        "X-Request-Id": requestId,
      });
    } catch (error: unknown) {
      return mapBookkeepingError(context, error);
    }
  });

  // -------------------------------------------------------------------------
  // Phase 7: Event Financial Report, Transaction Detail & Cash Flow
  // -------------------------------------------------------------------------

  router.get("/api/organization/bookkeeping/events", async (context) => {
    const auth = await authorizeCalendarRoute(context, false, "treasurer");
    const requestId = context.get("requestId");
    if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
    try {
      const events = await organizationStoreStub(
        context.env,
        auth.organizationId,
      ).listBookkeepingEvents(auth.organizationId);
      return context.json(bookkeepingEventsResponseSchema.parse({ events, requestId }));
    } catch (error: unknown) {
      return mapBookkeepingError(context, error);
    }
  });

  router.get("/api/organization/bookkeeping/reports/event-financial", async (context) => {
    const auth = await authorizeCalendarRoute(context, false, "treasurer");
    const requestId = context.get("requestId");
    if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
    const parsed = bookkeepingEventFinancialQuerySchema.safeParse({
      bundleAllocation: queryParamOrUndefined(context.req.query("bundleAllocation")),
      eventId: queryParamOrUndefined(context.req.query("eventId")),
    });
    if (!parsed.success) {
      return context.json(
        {
          code: "validation_failed",
          message: parsed.error.issues[0]?.message ?? "Invalid event report parameters.",
          requestId,
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const report = await organizationStoreStub(
        context.env,
        auth.organizationId,
      ).readBookkeepingEventFinancialReport({
        organizationId: auth.organizationId,
        query: parsed.data,
      });
      return context.json(bookkeepingEventFinancialResponseSchema.parse({ report, requestId }));
    } catch (error: unknown) {
      return mapBookkeepingError(context, error);
    }
  });

  router.get("/api/organization/bookkeeping/reports/transaction-detail", async (context) => {
    const auth = await authorizeCalendarRoute(context, false, "treasurer");
    const requestId = context.get("requestId");
    if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
    const rawCategoryIds = (context.req.queries("categoryIds") ?? [])
      .flatMap((value) => value.split(","))
      .map((value) => value.trim())
      .filter((value) => value.length > 0);
    const uniqueCategoryIds = rawCategoryIds.length > 0 ? [...new Set(rawCategoryIds)] : undefined;
    const parsed = bookkeepingTransactionDetailQuerySchema.safeParse({
      account: queryParamOrUndefined(context.req.query("account")),
      categoryId: queryParamOrUndefined(context.req.query("categoryId")),
      ...(uniqueCategoryIds ? { categoryIds: uniqueCategoryIds } : {}),
      endDate: queryParamOrUndefined(context.req.query("endDate")),
      fiscalYear: queryParamOrUndefined(context.req.query("fiscalYear")),
      period: queryParamOrUndefined(context.req.query("period")),
      quarter: queryParamOrUndefined(context.req.query("quarter")),
      startDate: queryParamOrUndefined(context.req.query("startDate")),
    });
    if (!parsed.success) {
      return context.json(
        {
          code: "validation_failed",
          message: parsed.error.issues[0]?.message ?? "Invalid transaction detail parameters.",
          requestId,
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const report = await organizationStoreStub(
        context.env,
        auth.organizationId,
      ).readBookkeepingTransactionDetailReport({
        organizationId: auth.organizationId,
        query: parsed.data,
      });
      return context.json(bookkeepingTransactionDetailResponseSchema.parse({ report, requestId }));
    } catch (error: unknown) {
      return mapBookkeepingError(context, error);
    }
  });

  router.get("/api/organization/bookkeeping/reports/cash-flow", async (context) => {
    const auth = await authorizeCalendarRoute(context, false, "treasurer");
    const requestId = context.get("requestId");
    if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
    const parsed = bookkeepingCashFlowQuerySchema.safeParse({
      compare: context.req.query("compare"),
      endDate: queryParamOrUndefined(context.req.query("endDate")),
      fiscalYear: queryParamOrUndefined(context.req.query("fiscalYear")),
      period: queryParamOrUndefined(context.req.query("period")),
      quarter: queryParamOrUndefined(context.req.query("quarter")),
      startDate: queryParamOrUndefined(context.req.query("startDate")),
    });
    if (!parsed.success) {
      return context.json(
        {
          code: "validation_failed",
          message: parsed.error.issues[0]?.message ?? "Invalid cash flow report parameters.",
          requestId,
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const report = await organizationStoreStub(
        context.env,
        auth.organizationId,
      ).readBookkeepingCashFlowReport({
        organizationId: auth.organizationId,
        query: parsed.data,
      });
      return context.json(bookkeepingCashFlowResponseSchema.parse({ report, requestId }));
    } catch (error: unknown) {
      return mapBookkeepingError(context, error);
    }
  });
}
