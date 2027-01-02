import { z } from "zod";
import { dateOnlyStringSchema } from "./nonprofitCompliance";
import { requestIdSchema } from "./primitives";

export const BOOKKEEPING_REVIEW_TASK_TEMPLATE_KEY = "bookkeeping_review" as const;

export const bookkeepingAccountSchema = z.enum(["bank", "stripe_balance", "undeposited_funds"]);
export type BookkeepingAccount = z.infer<typeof bookkeepingAccountSchema>;

export const bookkeepingEntryKindSchema = z.enum(["income", "expense", "transfer", "deposit"]);
export type BookkeepingEntryKind = z.infer<typeof bookkeepingEntryKindSchema>;

export const bookkeepingCategoryKindSchema = z.enum(["income", "expense"]);
export type BookkeepingCategoryKind = z.infer<typeof bookkeepingCategoryKindSchema>;

export const bookkeepingFunctionalClassSchema = z.enum([
  "program",
  "management_general",
  "fundraising",
]);
export type BookkeepingFunctionalClass = z.infer<typeof bookkeepingFunctionalClassSchema>;

export const bookkeepingForm990LineSchema = z.enum([
  "contributions",
  "program_service_revenue",
  "membership_dues",
  "fundraising_events",
  "investment_income",
  "other_revenue",
  "grants_paid",
  "salaries_compensation",
  "professional_fees",
  "occupancy",
  "printing_publications",
  "other_expenses",
]);
export type BookkeepingForm990Line = z.infer<typeof bookkeepingForm990LineSchema>;

export const bookkeepingReviewCadenceSchema = z.enum([
  "monthly",
  "quarterly",
  "semiannual",
  "annual",
  "none",
]);
export type BookkeepingReviewCadence = z.infer<typeof bookkeepingReviewCadenceSchema>;

export const bookkeepingReviewCadenceMonths: Readonly<
  Record<Exclude<BookkeepingReviewCadence, "none">, 1 | 3 | 6 | 12>
> = {
  monthly: 1,
  quarterly: 3,
  semiannual: 6,
  annual: 12,
};

export const bookkeepingSourceTypeSchema = z.enum([
  "manual",
  "bank_import",
  "ticket",
  "bundle",
  "donation",
  "dues",
  "dispute",
  "transfer",
  "deposit",
]);
export type BookkeepingSourceType = z.infer<typeof bookkeepingSourceTypeSchema>;

export const bookkeepingSourceRoleSchema = z.enum([
  "gross",
  "buyer_fee",
  "processor_fee",
  "refund",
  "dispute_open",
  "dispute_won",
  "transfer_out",
  "transfer_in",
  "deposit_out",
  "deposit_in",
]);
export type BookkeepingSourceRole = z.infer<typeof bookkeepingSourceRoleSchema>;

export const safeIntegerCentsSchema = z
  .number()
  .int()
  .min(-Number.MAX_SAFE_INTEGER)
  .max(Number.MAX_SAFE_INTEGER);

export const bookkeepingSettingsSchema = z.object({
  bankAccountName: z.string().trim().min(1).max(120),
  bankOpeningBalanceCents: safeIntegerCentsSchema,
  booksStartDate: dateOnlyStringSchema,
  fiscalYearStartMonth: z.number().int().min(1).max(12),
  form990NThresholdCents: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  hasCompletedReconciliation: z.boolean(),
  reviewCadence: bookkeepingReviewCadenceSchema,
  reviewReminderTaskId: z.uuid().nullable(),
  stripeOpeningBalanceCents: safeIntegerCentsSchema,
  undepositedOpeningBalanceCents: safeIntegerCentsSchema,
  updatedAt: z.iso.datetime(),
});
export type BookkeepingSettings = z.infer<typeof bookkeepingSettingsSchema>;

export const bookkeepingSettingsUpdateRequestSchema = z
  .object({
    bankAccountName: z.string().trim().min(1).max(120).optional(),
    bankOpeningBalanceCents: safeIntegerCentsSchema.optional(),
    booksStartDate: dateOnlyStringSchema.optional(),
    fiscalYearStartMonth: z.number().int().min(1).max(12).optional(),
    form990NThresholdCents: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
    reviewCadence: bookkeepingReviewCadenceSchema.optional(),
    stripeOpeningBalanceCents: safeIntegerCentsSchema.optional(),
    undepositedOpeningBalanceCents: safeIntegerCentsSchema.optional(),
  })
  .strict();
export type BookkeepingSettingsUpdateRequest = z.infer<
  typeof bookkeepingSettingsUpdateRequestSchema
>;

export const bookkeepingSettingsResponseSchema = z.object({
  requestId: requestIdSchema,
  settings: bookkeepingSettingsSchema,
});
export type BookkeepingSettingsResponse = z.infer<typeof bookkeepingSettingsResponseSchema>;

export const bookkeepingCategorySchema = z.object({
  archived: z.boolean(),
  builtIn: z.boolean(),
  createdAt: z.iso.datetime(),
  form990Line: bookkeepingForm990LineSchema.nullable(),
  functionalClass: bookkeepingFunctionalClassSchema.nullable(),
  id: z.uuid(),
  kind: bookkeepingCategoryKindSchema,
  name: z.string().trim().min(1).max(120),
  sortOrder: z.number().int().min(0).max(10_000),
  systemKey: z.string().trim().min(1).max(64).nullable(),
  updatedAt: z.iso.datetime(),
});
export type BookkeepingCategory = z.infer<typeof bookkeepingCategorySchema>;

export const bookkeepingCategoriesResponseSchema = z.object({
  categories: z.array(bookkeepingCategorySchema),
  requestId: requestIdSchema,
});
export type BookkeepingCategoriesResponse = z.infer<typeof bookkeepingCategoriesResponseSchema>;

const bookkeepingCategoryCreateBaseSchema = z.object({
  form990Line: bookkeepingForm990LineSchema.nullable().optional().default(null),
  functionalClass: bookkeepingFunctionalClassSchema.nullable().optional().default(null),
  kind: bookkeepingCategoryKindSchema,
  name: z.string().trim().min(1).max(120),
  sortOrder: z.number().int().min(0).max(10_000).optional(),
});

export const bookkeepingCategoryCreateRequestSchema = bookkeepingCategoryCreateBaseSchema
  .strict()
  .superRefine((value, ctx) => {
    if (value.kind === "expense" && value.functionalClass === null) {
      ctx.addIssue({
        code: "custom",
        message: "Expense categories require a functional class.",
        path: ["functionalClass"],
      });
    }
    if (value.kind === "income" && value.functionalClass !== null) {
      ctx.addIssue({
        code: "custom",
        message: "Income categories cannot have an expense functional class.",
        path: ["functionalClass"],
      });
    }
  });
export type BookkeepingCategoryCreateRequest = z.infer<
  typeof bookkeepingCategoryCreateRequestSchema
>;

export const bookkeepingCategoryUpdateRequestSchema = z
  .object({
    archived: z.boolean().optional(),
    form990Line: bookkeepingForm990LineSchema.nullable().optional(),
    functionalClass: bookkeepingFunctionalClassSchema.nullable().optional(),
    name: z.string().trim().min(1).max(120).optional(),
    sortOrder: z.number().int().min(0).max(10_000).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      value.archived === undefined &&
      value.form990Line === undefined &&
      value.functionalClass === undefined &&
      value.name === undefined &&
      value.sortOrder === undefined
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Provide at least one category field to update.",
      });
    }
  });
export type BookkeepingCategoryUpdateRequest = z.infer<
  typeof bookkeepingCategoryUpdateRequestSchema
>;

export const bookkeepingCategoryResponseSchema = z.object({
  category: bookkeepingCategorySchema,
  requestId: requestIdSchema,
});
export type BookkeepingCategoryResponse = z.infer<typeof bookkeepingCategoryResponseSchema>;

export const STARTER_BOOKKEEPING_CATEGORIES: readonly {
  readonly form990Line: BookkeepingForm990Line | null;
  readonly functionalClass: BookkeepingFunctionalClass | null;
  readonly kind: BookkeepingCategoryKind;
  readonly name: string;
  readonly sortOrder: number;
  readonly systemKey: string | null;
}[] = [
  {
    form990Line: "contributions",
    functionalClass: null,
    kind: "income",
    name: "Concert donations",
    sortOrder: 10,
    systemKey: null,
  },
  {
    form990Line: "program_service_revenue",
    functionalClass: null,
    kind: "income",
    name: "Tickets",
    sortOrder: 20,
    systemKey: "tickets",
  },
  {
    form990Line: "contributions",
    functionalClass: null,
    kind: "income",
    name: "Sponsorships",
    sortOrder: 30,
    systemKey: null,
  },
  {
    form990Line: "contributions",
    functionalClass: null,
    kind: "income",
    name: "Memorial donations",
    sortOrder: 40,
    systemKey: null,
  },
  {
    form990Line: "contributions",
    functionalClass: null,
    kind: "income",
    name: "Grants",
    sortOrder: 50,
    systemKey: null,
  },
  {
    form990Line: null,
    functionalClass: null,
    kind: "income",
    name: "Dues",
    sortOrder: 60,
    systemKey: "dues",
  },
  {
    form990Line: "contributions",
    functionalClass: null,
    kind: "income",
    name: "Other donations",
    sortOrder: 70,
    systemKey: "donations",
  },
  {
    form990Line: "professional_fees",
    functionalClass: "program",
    kind: "expense",
    name: "Contract services",
    sortOrder: 10,
    systemKey: null,
  },
  {
    form990Line: "other_expenses",
    functionalClass: "program",
    kind: "expense",
    name: "Music",
    sortOrder: 20,
    systemKey: null,
  },
  {
    form990Line: "other_expenses",
    functionalClass: "program",
    kind: "expense",
    name: "Supplies",
    sortOrder: 30,
    systemKey: null,
  },
  {
    form990Line: "occupancy",
    functionalClass: "program",
    kind: "expense",
    name: "Facility Rent",
    sortOrder: 40,
    systemKey: null,
  },
  {
    form990Line: "grants_paid",
    functionalClass: "program",
    kind: "expense",
    name: "Scholarships",
    sortOrder: 50,
    systemKey: null,
  },
  {
    form990Line: "grants_paid",
    functionalClass: "program",
    kind: "expense",
    name: "Donations",
    sortOrder: 60,
    systemKey: null,
  },
  {
    form990Line: "other_expenses",
    functionalClass: "management_general",
    kind: "expense",
    name: "Financial expenses/fees",
    sortOrder: 70,
    systemKey: "processing_fees",
  },
  {
    form990Line: "other_expenses",
    functionalClass: "program",
    kind: "expense",
    name: "Equipment",
    sortOrder: 80,
    systemKey: null,
  },
];

export const FORM_990_LINE_LABELS: Readonly<Record<BookkeepingForm990Line, string>> = {
  contributions: "Contributions & grants",
  program_service_revenue: "Program service revenue",
  membership_dues: "Membership dues",
  fundraising_events: "Fundraising events",
  investment_income: "Investment income",
  other_revenue: "Other revenue",
  grants_paid: "Grants paid",
  salaries_compensation: "Salaries & compensation",
  professional_fees: "Professional fees",
  occupancy: "Occupancy & venue",
  printing_publications: "Printing & publications",
  other_expenses: "Other expenses",
};

export const FUNCTIONAL_CLASS_LABELS: Readonly<Record<BookkeepingFunctionalClass, string>> = {
  program: "Program",
  management_general: "Management & general",
  fundraising: "Fundraising",
};

export const bookkeepingEntryStatusSchema = z.enum(["active", "voided"]);
export type BookkeepingEntryStatus = z.infer<typeof bookkeepingEntryStatusSchema>;

export const positiveIntegerCentsSchema = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);

export const bookkeepingSplitInputSchema = z
  .object({
    amountCents: positiveIntegerCentsSchema,
    categoryId: z.uuid(),
    eventId: z.uuid().nullable().optional(),
    memo: z.string().trim().max(500).optional().default(""),
    seriesId: z.uuid().nullable().optional(),
  })
  .strict();
export type BookkeepingSplitInput = z.infer<typeof bookkeepingSplitInputSchema>;

export const bookkeepingSplitLineSchema = z.object({
  amountCents: safeIntegerCentsSchema,
  categoryId: z.uuid(),
  categoryName: z.string(),
  eventId: z.uuid().nullable().optional(),
  eventTitle: z.string().nullable().optional(),
  id: z.uuid(),
  memo: z.string(),
  seriesId: z.uuid().nullable().optional(),
  seriesName: z.string().nullable().optional(),
  sortOrder: z.number().int().min(0),
});
export type BookkeepingSplitLine = z.infer<typeof bookkeepingSplitLineSchema>;

export const bookkeepingLedgerEntrySchema = z.object({
  account: bookkeepingAccountSchema,
  amountCents: safeIntegerCentsSchema,
  categoryId: z.uuid().nullable(),
  categoryName: z.string().nullable(),
  createdAt: z.iso.datetime(),
  createdBy: z.string(),
  createdByName: z.string().nullable().optional(),
  depositCategories: z.array(z.string()).optional(),
  depositId: z.string().nullable(),
  depositReceiptCount: z.number().int().min(0).optional(),
  entryDate: dateOnlyStringSchema,
  entryKind: bookkeepingEntryKindSchema,
  eventId: z.uuid().nullable().optional(),
  eventTitle: z.string().nullable().optional(),
  id: z.uuid(),
  importLineId: z.string().nullable(),
  isSplit: z.boolean(),
  memo: z.string(),
  payee: z.string(),
  priorPeriodTransfer: z.boolean(),
  reconciliationId: z.string().nullable(),
  referenceNumber: z.string().optional(),
  seriesId: z.uuid().nullable().optional(),
  seriesName: z.string().nullable().optional(),
  sourceId: z.string().nullable(),
  sourceRole: bookkeepingSourceRoleSchema.nullable(),
  sourceType: bookkeepingSourceTypeSchema,
  splits: z.array(bookkeepingSplitLineSchema).optional(),
  status: bookkeepingEntryStatusSchema,
  transferGroupId: z.string().nullable(),
  updatedAt: z.iso.datetime(),
  updatedBy: z.string(),
  updatedByName: z.string().nullable().optional(),
  voidReason: z.string().optional(),
});
export type BookkeepingLedgerEntry = z.infer<typeof bookkeepingLedgerEntrySchema>;

const bookkeepingManualEntryCreateBaseSchema = z.object({
  account: bookkeepingAccountSchema.optional().default("bank"),
  amountCents: positiveIntegerCentsSchema,
  categoryId: z.uuid().nullable().optional().default(null),
  entryDate: dateOnlyStringSchema,
  entryKind: z.enum(["income", "expense"]),
  eventId: z.uuid().nullable().optional(),
  memo: z.string().trim().max(500).optional().default(""),
  payee: z.string().trim().max(200).optional().default(""),
  referenceNumber: z.string().trim().max(64).optional(),
  seriesId: z.uuid().nullable().optional(),
  splits: z.array(bookkeepingSplitInputSchema).min(2).max(50).optional(),
});

export const bookkeepingManualEntryCreateRequestSchema = bookkeepingManualEntryCreateBaseSchema
  .strict()
  .superRefine((value, ctx) => {
    if (value.entryKind === "expense" && value.payee.length === 0) {
      ctx.addIssue({
        code: "custom",
        message: "Enter a payee for this expense.",
        path: ["payee"],
      });
    }
    const hasSplits = value.splits !== undefined && value.splits.length > 0;
    if (hasSplits && value.account !== "bank") {
      ctx.addIssue({
        code: "custom",
        message: "Split entries are only supported in the Bank account.",
        path: ["splits"],
      });
    }
    if (hasSplits && value.categoryId !== null) {
      ctx.addIssue({
        code: "custom",
        message: "Do not specify a top-level category on a split entry.",
        path: ["categoryId"],
      });
    }
    if (!hasSplits && value.categoryId === null) {
      ctx.addIssue({
        code: "custom",
        message: "Choose a Finance Category or add at least two split lines.",
        path: ["categoryId"],
      });
    }
    if (hasSplits && value.splits) {
      let sum = 0;
      for (const line of value.splits) {
        sum += line.amountCents;
      }
      if (sum !== value.amountCents) {
        ctx.addIssue({
          code: "custom",
          message: "Split line amounts must add up exactly to the entry total.",
          path: ["splits"],
        });
      }
    }
  });
export type BookkeepingManualEntryCreateRequest = z.infer<
  typeof bookkeepingManualEntryCreateRequestSchema
>;

export const bookkeepingEntryUpdateRequestSchema = z
  .object({
    amountCents: positiveIntegerCentsSchema.optional(),
    categoryId: z.uuid().nullable().optional(),
    entryDate: dateOnlyStringSchema.optional(),
    eventId: z.uuid().nullable().optional(),
    memo: z.string().trim().max(500).optional(),
    payee: z.string().trim().max(200).optional(),
    referenceNumber: z.string().trim().max(64).optional(),
    seriesId: z.uuid().nullable().optional(),
    splits: z.array(bookkeepingSplitInputSchema).min(2).max(50).nullable().optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      value.amountCents === undefined &&
      value.categoryId === undefined &&
      value.entryDate === undefined &&
      value.eventId === undefined &&
      value.memo === undefined &&
      value.payee === undefined &&
      value.referenceNumber === undefined &&
      value.seriesId === undefined &&
      value.splits === undefined
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Provide at least one field to update.",
      });
    }
  });
export type BookkeepingEntryUpdateRequest = z.infer<typeof bookkeepingEntryUpdateRequestSchema>;

export const bookkeepingVoidEntryRequestSchema = z
  .object({
    reason: z.string().trim().max(500).optional().default(""),
  })
  .strict();
export type BookkeepingVoidEntryRequest = z.infer<typeof bookkeepingVoidEntryRequestSchema>;

export const bookkeepingEntryResponseSchema = z.object({
  entry: bookkeepingLedgerEntrySchema,
  requestId: requestIdSchema,
});
export type BookkeepingEntryResponse = z.infer<typeof bookkeepingEntryResponseSchema>;

export const bookkeepingRegisterQuerySchema = z.object({
  account: bookkeepingAccountSchema.optional().default("bank"),
  from: dateOnlyStringSchema.optional(),
  includeVoided: z
    .union([z.boolean(), z.enum(["true", "false"])])
    .optional()
    .transform((value) => value === true || value === "true"),
  search: z.string().trim().max(200).optional(),
  to: dateOnlyStringSchema.optional(),
});
export type BookkeepingRegisterQuery = z.infer<typeof bookkeepingRegisterQuerySchema>;

export const bookkeepingRegisterEntryRowSchema = z.object({
  entry: bookkeepingLedgerEntrySchema,
  id: z.string(),
  rowType: z.literal("entry"),
  runningBalanceCents: safeIntegerCentsSchema,
});

export const bookkeepingRegisterGroupRowSchema = z.object({
  account: bookkeepingAccountSchema,
  count: z.number().int().min(2),
  entries: z.array(bookkeepingLedgerEntrySchema),
  entryDate: dateOnlyStringSchema,
  id: z.string(),
  label: z.string(),
  rowType: z.literal("group"),
  runningBalanceCents: safeIntegerCentsSchema,
  sourceType: bookkeepingSourceTypeSchema,
  totalAmountCents: safeIntegerCentsSchema,
});

export const bookkeepingRegisterRowSchema = z.discriminatedUnion("rowType", [
  bookkeepingRegisterEntryRowSchema,
  bookkeepingRegisterGroupRowSchema,
]);
export type BookkeepingRegisterRow = z.infer<typeof bookkeepingRegisterRowSchema>;

export const bookkeepingRegisterResponseSchema = z.object({
  account: bookkeepingAccountSchema,
  endingBalanceCents: safeIntegerCentsSchema,
  openingBalanceCents: safeIntegerCentsSchema,
  reconciledThroughDate: dateOnlyStringSchema.nullable(),
  requestId: requestIdSchema,
  rows: z.array(bookkeepingRegisterRowSchema),
});
export type BookkeepingRegisterResponse = z.infer<typeof bookkeepingRegisterResponseSchema>;

export const bookkeepingBackfillStatusSchema = z.object({
  status: z.enum(["idle", "queued", "running", "completed", "failed"]),
  targetStartDate: dateOnlyStringSchema.nullable(),
  updatedAt: z.iso.datetime().nullable(),
});
export type BookkeepingBackfillStatus = z.infer<typeof bookkeepingBackfillStatusSchema>;

export const bookkeepingBackfillResponseSchema = z.object({
  backfill: bookkeepingBackfillStatusSchema,
  requestId: requestIdSchema,
});
export type BookkeepingBackfillResponse = z.infer<typeof bookkeepingBackfillResponseSchema>;

export const bookkeepingOpenReceiptSchema = z.object({
  ageDays: z.number().int().min(0),
  amountCents: positiveIntegerCentsSchema,
  entryDate: dateOnlyStringSchema,
  id: z.uuid(),
  isStaleOver60Days: z.boolean(),
  memo: z.string(),
  payee: z.string(),
  sourceId: z.string().nullable(),
  sourceRole: bookkeepingSourceRoleSchema.nullable(),
  sourceType: bookkeepingSourceTypeSchema,
});
export type BookkeepingOpenReceipt = z.infer<typeof bookkeepingOpenReceiptSchema>;

export const bookkeepingOpenReceiptsResponseSchema = z.object({
  openingBalanceCents: safeIntegerCentsSchema,
  receipts: z.array(bookkeepingOpenReceiptSchema),
  requestId: requestIdSchema,
  totalOpenCents: safeIntegerCentsSchema,
});
export type BookkeepingOpenReceiptsResponse = z.infer<typeof bookkeepingOpenReceiptsResponseSchema>;

export const bookkeepingStatusSummarySchema = z.object({
  bankBalanceCents: safeIntegerCentsSchema,
  expectedStripeBalanceCents: safeIntegerCentsSchema,
  openReceiptCount: z.number().int().min(0),
  reconciledThroughDate: dateOnlyStringSchema.nullable(),
  staleReceiptCount: z.number().int().min(0),
  staleReceiptTotalCents: safeIntegerCentsSchema,
  undepositedFundsBalanceCents: safeIntegerCentsSchema,
  unmatchedImportLineCount: z.number().int().min(0),
});
export type BookkeepingStatusSummary = z.infer<typeof bookkeepingStatusSummarySchema>;

export const bookkeepingStatusResponseSchema = z.object({
  requestId: requestIdSchema,
  status: bookkeepingStatusSummarySchema,
});
export type BookkeepingStatusResponse = z.infer<typeof bookkeepingStatusResponseSchema>;

const bookkeepingRecordDepositBaseSchema = z.object({
  amountCents: positiveIntegerCentsSchema.optional(),
  entryDate: dateOnlyStringSchema,
  memo: z.string().trim().max(500).optional().default(""),
  payee: z.string().trim().min(1).max(200).optional().default("Bank deposit"),
  priorPeriodDeposit: z.boolean().optional().default(false),
  receiptIds: z.array(z.uuid()).max(200).optional().default([]),
});

export const bookkeepingRecordDepositRequestSchema = bookkeepingRecordDepositBaseSchema
  .strict()
  .superRefine((value, ctx) => {
    if (value.priorPeriodDeposit) {
      if (value.amountCents === undefined) {
        ctx.addIssue({
          code: "custom",
          message: "Enter a positive dollar amount for a prior-period deposit.",
          path: ["amountCents"],
        });
      }
      if (value.receiptIds.length > 0) {
        ctx.addIssue({
          code: "custom",
          message: "Prior-period deposits cannot link individual receipts.",
          path: ["receiptIds"],
        });
      }
    } else if (value.receiptIds.length === 0) {
      ctx.addIssue({
        code: "custom",
        message: "Select at least one check or cash receipt to deposit.",
        path: ["receiptIds"],
      });
    }
  });
export type BookkeepingRecordDepositRequest = z.infer<typeof bookkeepingRecordDepositRequestSchema>;

export const bookkeepingRecordStripePayoutRequestSchema = z
  .object({
    amountCents: positiveIntegerCentsSchema,
    entryDate: dateOnlyStringSchema,
    memo: z.string().trim().max(500).optional().default(""),
    payee: z.string().trim().min(1).max(200).optional().default("Stripe payout"),
    priorPeriodTransfer: z.boolean().optional().default(false),
  })
  .strict();
export type BookkeepingRecordStripePayoutRequest = z.infer<
  typeof bookkeepingRecordStripePayoutRequestSchema
>;

export const bookkeepingTransferResponseSchema = z.object({
  bankEntry: bookkeepingLedgerEntrySchema,
  requestId: requestIdSchema,
  sourceEntry: bookkeepingLedgerEntrySchema,
  transferGroupId: z.uuid(),
});
export type BookkeepingTransferResponse = z.infer<typeof bookkeepingTransferResponseSchema>;

export const bookkeepingUndoDepositResponseSchema = z.object({
  requestId: requestIdSchema,
  restoredReceiptIds: z.array(z.uuid()),
  transferGroupId: z.uuid(),
  voidedEntryIds: z.array(z.uuid()),
});
export type BookkeepingUndoDepositResponse = z.infer<typeof bookkeepingUndoDepositResponseSchema>;

export const bookkeepingDepositDetailResponseSchema = z.object({
  bankEntry: bookkeepingLedgerEntrySchema.nullable(),
  receipts: z.array(bookkeepingLedgerEntrySchema),
  requestId: requestIdSchema,
  sourceEntry: bookkeepingLedgerEntrySchema.nullable(),
  transferGroupId: z.uuid(),
});
export type BookkeepingDepositDetailResponse = z.infer<
  typeof bookkeepingDepositDetailResponseSchema
>;

export const ACCOUNT_LABELS: Readonly<Record<BookkeepingAccount, string>> = {
  bank: "Bank",
  stripe_balance: "Stripe Balance",
  undeposited_funds: "Checks & cash to deposit",
};

export const SOURCE_TYPE_LABELS: Readonly<Record<BookkeepingSourceType, string>> = {
  bank_import: "Bank import",
  bundle: "Ticket bundle",
  deposit: "Deposit",
  donation: "Donation",
  dispute: "Dispute",
  dues: "Dues",
  manual: "Manual",
  ticket: "Ticket sale",
  transfer: "Transfer",
};

// ---------------------------------------------------------------------------
// Phase 4: Bank CSV Import, 3-Bucket Review, Draft Save & Deposit Reconstruction
// ---------------------------------------------------------------------------

export const BANK_CSV_MAX_BYTES = 2 * 1024 * 1024; // 2 MB
export const BANK_CSV_MAX_ROWS = 5_000;
export const BANK_CSV_PREVIEW_ROWS = 5;

export const bookkeepingCsvDateFormatSchema = z.enum([
  "iso",
  "mdy_slash",
  "mdy_dash",
  "dmy_slash",
  "dmy_dash",
]);
export type BookkeepingCsvDateFormat = z.infer<typeof bookkeepingCsvDateFormatSchema>;

export const bookkeepingCsvAmountModeSchema = z.enum(["signed", "debit_credit"]);
export type BookkeepingCsvAmountMode = z.infer<typeof bookkeepingCsvAmountModeSchema>;

const bookkeepingCsvColumnMappingBaseSchema = z.object({
  amountColumn: z.number().int().min(0).max(100).nullable().default(null),
  amountMode: bookkeepingCsvAmountModeSchema,
  creditColumn: z.number().int().min(0).max(100).nullable().default(null),
  dateColumn: z.number().int().min(0).max(100),
  dateFormat: bookkeepingCsvDateFormatSchema,
  debitColumn: z.number().int().min(0).max(100).nullable().default(null),
  descriptionColumn: z.number().int().min(0).max(100),
  hasHeaderRow: z.boolean().default(true),
});

export const bookkeepingCsvColumnMappingSchema = bookkeepingCsvColumnMappingBaseSchema
  .strict()
  .superRefine((value, ctx) => {
    if (value.amountMode === "signed") {
      if (value.amountColumn === null) {
        ctx.addIssue({
          code: "custom",
          message: "Select a signed amount column.",
          path: ["amountColumn"],
        });
      }
    } else {
      if (value.debitColumn === null && value.creditColumn === null) {
        ctx.addIssue({
          code: "custom",
          message: "Select at least a debit or credit column.",
          path: ["debitColumn"],
        });
      }
    }
  });
export type BookkeepingCsvColumnMapping = z.infer<typeof bookkeepingCsvColumnMappingSchema>;

export const bookkeepingCsvPreviewRowSchema = z.object({
  amountCents: safeIntegerCentsSchema.nullable(),
  description: z.string(),
  entryDate: dateOnlyStringSchema.nullable(),
  error: z.string().nullable(),
  rawCells: z.array(z.string()),
  rowIndex: z.number().int().min(0),
  valid: z.boolean(),
});
export type BookkeepingCsvPreviewRow = z.infer<typeof bookkeepingCsvPreviewRowSchema>;

export const bookkeepingCsvPreviewRequestSchema = z
  .object({
    csvText: z.string().min(1).max(BANK_CSV_MAX_BYTES),
    fileName: z.string().trim().min(1).max(200),
    mapping: bookkeepingCsvColumnMappingSchema.optional(),
  })
  .strict();
export type BookkeepingCsvPreviewRequest = z.infer<typeof bookkeepingCsvPreviewRequestSchema>;

export const bookkeepingCsvPreviewResponseSchema = z.object({
  hasValidMapping: z.boolean(),
  headers: z.array(z.string()),
  mapping: bookkeepingCsvColumnMappingSchema,
  previewRows: z.array(bookkeepingCsvPreviewRowSchema),
  requestId: requestIdSchema,
  savedMappingUsed: z.boolean(),
  totalRows: z.number().int().min(0),
});
export type BookkeepingCsvPreviewResponse = z.infer<typeof bookkeepingCsvPreviewResponseSchema>;

export const bookkeepingBankImportStatusSchema = z.enum(["draft", "completed", "discarded"]);
export type BookkeepingBankImportStatus = z.infer<typeof bookkeepingBankImportStatusSchema>;

export const bookkeepingImportLineReviewStatusSchema = z.enum([
  "pending",
  "matched",
  "created",
  "skipped",
]);
export type BookkeepingImportLineReviewStatus = z.infer<
  typeof bookkeepingImportLineReviewStatusSchema
>;

export const bookkeepingImportSuggestionTypeSchema = z.enum([
  "bank_entry",
  "pending_deposit",
  "reconstructed_deposit",
  "stripe_payout",
  "remembered_category",
]);
export type BookkeepingImportSuggestionType = z.infer<typeof bookkeepingImportSuggestionTypeSchema>;

export const bookkeepingImportBucketSchema = z.enum(["matched", "deposits", "needs_category"]);
export type BookkeepingImportBucket = z.infer<typeof bookkeepingImportBucketSchema>;

export const bookkeepingImportSuggestionSchema = z.object({
  categoryId: z.uuid().nullable().optional(),
  categoryName: z.string().nullable().optional(),
  label: z.string(),
  matchedEntryDate: dateOnlyStringSchema.nullable().optional(),
  matchedEntryId: z.uuid().nullable().optional(),
  matchedEntryPayee: z.string().nullable().optional(),
  receiptIds: z.array(z.uuid()).optional(),
  type: bookkeepingImportSuggestionTypeSchema,
});
export type BookkeepingImportSuggestion = z.infer<typeof bookkeepingImportSuggestionSchema>;

export const bookkeepingBankImportLineSchema = z.object({
  amountCents: safeIntegerCentsSchema,
  bucket: bookkeepingImportBucketSchema,
  description: z.string(),
  entryDate: dateOnlyStringSchema,
  id: z.uuid(),
  importId: z.uuid(),
  matchedEntryId: z.string().nullable(),
  normalizedDescription: z.string(),
  reviewStatus: bookkeepingImportLineReviewStatusSchema,
  rowIndex: z.number().int().min(0),
  suggestion: bookkeepingImportSuggestionSchema.nullable(),
  updatedAt: z.iso.datetime(),
});
export type BookkeepingBankImportLine = z.infer<typeof bookkeepingBankImportLineSchema>;

export const bookkeepingBankImportSummarySchema = z.object({
  completedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  createdCount: z.number().int().min(0),
  fileName: z.string(),
  id: z.uuid(),
  matchedCount: z.number().int().min(0),
  pendingCount: z.number().int().min(0),
  rowCount: z.number().int().min(0),
  skippedCount: z.number().int().min(0),
  skippedDuplicateCount: z.number().int().min(0),
  status: bookkeepingBankImportStatusSchema,
  uploadedBy: z.string(),
});
export type BookkeepingBankImportSummary = z.infer<typeof bookkeepingBankImportSummarySchema>;

export const bookkeepingBankImportsListResponseSchema = z.object({
  activeDraft: bookkeepingBankImportSummarySchema.nullable(),
  imports: z.array(bookkeepingBankImportSummarySchema),
  requestId: requestIdSchema,
  savedMapping: bookkeepingCsvColumnMappingSchema.nullable(),
});
export type BookkeepingBankImportsListResponse = z.infer<
  typeof bookkeepingBankImportsListResponseSchema
>;

export const bookkeepingBankImportDetailResponseSchema = z.object({
  bankImport: bookkeepingBankImportSummarySchema,
  lines: z.array(bookkeepingBankImportLineSchema),
  requestId: requestIdSchema,
});
export type BookkeepingBankImportDetailResponse = z.infer<
  typeof bookkeepingBankImportDetailResponseSchema
>;

export const bookkeepingImportCreateRequestSchema = z
  .object({
    csvText: z.string().min(1).max(BANK_CSV_MAX_BYTES),
    fileName: z.string().trim().min(1).max(200),
    mapping: bookkeepingCsvColumnMappingSchema,
  })
  .strict();
export type BookkeepingImportCreateRequest = z.infer<typeof bookkeepingImportCreateRequestSchema>;

export const bookkeepingImportBatchConfirmFilterSchema = z.enum([
  "all",
  "bank_entry",
  "pending_deposit",
  "reconstructed_deposit",
  "stripe_payout",
]);
export type BookkeepingImportBatchConfirmFilter = z.infer<
  typeof bookkeepingImportBatchConfirmFilterSchema
>;

export const bookkeepingImportBatchConfirmRequestSchema = z
  .object({
    filter: bookkeepingImportBatchConfirmFilterSchema.default("all"),
  })
  .strict();
export type BookkeepingImportBatchConfirmRequest = z.infer<
  typeof bookkeepingImportBatchConfirmRequestSchema
>;

export const bookkeepingImportBatchConfirmResponseSchema = z.object({
  bankImport: bookkeepingBankImportSummarySchema,
  confirmedCount: z.number().int().min(0),
  lines: z.array(bookkeepingBankImportLineSchema),
  requestId: requestIdSchema,
});
export type BookkeepingImportBatchConfirmResponse = z.infer<
  typeof bookkeepingImportBatchConfirmResponseSchema
>;

export const bookkeepingImportCreateEntryRequestSchema = z
  .object({
    categoryId: z.uuid().nullable().optional().default(null),
    eventId: z.uuid().nullable().optional(),
    memo: z.string().trim().max(500).optional().default(""),
    payee: z.string().trim().max(200).optional(),
    referenceNumber: z.string().trim().max(64).optional(),
    seriesId: z.uuid().nullable().optional(),
    splits: z.array(bookkeepingSplitInputSchema).min(2).max(50).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const hasSplits = value.splits !== undefined && value.splits.length > 0;
    if (hasSplits && value.categoryId !== null) {
      ctx.addIssue({
        code: "custom",
        message: "Do not specify a top-level category on a split entry.",
        path: ["categoryId"],
      });
    }
    if (!hasSplits && value.categoryId === null) {
      ctx.addIssue({
        code: "custom",
        message: "Choose a Finance Category or add at least two split lines.",
        path: ["categoryId"],
      });
    }
  });
export type BookkeepingImportCreateEntryRequest = z.infer<
  typeof bookkeepingImportCreateEntryRequestSchema
>;

export const bookkeepingImportReconstructDepositRequestSchema = z
  .object({
    memo: z.string().trim().max(500).optional().default(""),
    payee: z.string().trim().min(1).max(200).optional(),
    priorPeriodDeposit: z.boolean().optional().default(false),
    receiptIds: z.array(z.uuid()).max(200).optional().default([]),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.priorPeriodDeposit && value.receiptIds.length > 0) {
      ctx.addIssue({
        code: "custom",
        message: "Prior-period deposits cannot link individual receipts.",
        path: ["receiptIds"],
      });
    }
    if (!value.priorPeriodDeposit && value.receiptIds.length === 0) {
      ctx.addIssue({
        code: "custom",
        message: "Select at least one check or cash receipt to link.",
        path: ["receiptIds"],
      });
    }
  });
export type BookkeepingImportReconstructDepositRequest = z.infer<
  typeof bookkeepingImportReconstructDepositRequestSchema
>;

export const bookkeepingImportStripePayoutRequestSchema = z
  .object({
    memo: z.string().trim().max(500).optional().default(""),
    payee: z.string().trim().min(1).max(200).optional(),
    priorPeriodTransfer: z.boolean().optional().default(false),
  })
  .strict();
export type BookkeepingImportStripePayoutRequest = z.infer<
  typeof bookkeepingImportStripePayoutRequestSchema
>;

export const bookkeepingImportLineActionResponseSchema = z.object({
  bankImport: bookkeepingBankImportSummarySchema,
  entry: bookkeepingLedgerEntrySchema.nullable(),
  line: bookkeepingBankImportLineSchema,
  requestId: requestIdSchema,
});
export type BookkeepingImportLineActionResponse = z.infer<
  typeof bookkeepingImportLineActionResponseSchema
>;

// ---------------------------------------------------------------------------
// Phase 5: Bank Reconciliation, Partial Locking, Undo & Reminder Auto-Complete
// ---------------------------------------------------------------------------

export const bookkeepingReconciliationStatusSchema = z.enum(["in_progress", "completed", "undone"]);
export type BookkeepingReconciliationStatus = z.infer<typeof bookkeepingReconciliationStatusSchema>;

export const bookkeepingReconciliationCandidateSchema = z.object({
  amountCents: safeIntegerCentsSchema,
  categoryName: z.string().nullable(),
  entryDate: dateOnlyStringSchema,
  entryKind: bookkeepingEntryKindSchema,
  id: z.uuid(),
  importLineId: z.string().nullable(),
  isCleared: z.boolean(),
  isImported: z.boolean(),
  isSplit: z.boolean(),
  memo: z.string(),
  payee: z.string(),
  sourceType: bookkeepingSourceTypeSchema,
});
export type BookkeepingReconciliationCandidate = z.infer<
  typeof bookkeepingReconciliationCandidateSchema
>;

export const bookkeepingReconciliationSnapshotEntrySchema = z.object({
  amountCents: safeIntegerCentsSchema,
  categoryName: z.string().nullable(),
  entryDate: dateOnlyStringSchema,
  entryKind: bookkeepingEntryKindSchema,
  id: z.uuid(),
  isImported: z.boolean(),
  memo: z.string(),
  payee: z.string(),
  sourceType: bookkeepingSourceTypeSchema,
});
export type BookkeepingReconciliationSnapshotEntry = z.infer<
  typeof bookkeepingReconciliationSnapshotEntrySchema
>;

export const bookkeepingReconciliationSnapshotSchema = z.object({
  clearedCount: z.number().int().min(0),
  clearedNetCents: safeIntegerCentsSchema,
  completedAt: z.iso.datetime(),
  completedBy: z.string(),
  entries: z.array(bookkeepingReconciliationSnapshotEntrySchema),
  openingBalanceCents: safeIntegerCentsSchema,
  periodStartDate: dateOnlyStringSchema,
  statementEndDate: dateOnlyStringSchema,
  statementEndingBalanceCents: safeIntegerCentsSchema,
});
export type BookkeepingReconciliationSnapshot = z.infer<
  typeof bookkeepingReconciliationSnapshotSchema
>;

export const bookkeepingReconciliationSummarySchema = z.object({
  account: z.literal("bank"),
  clearedCount: z.number().int().min(0),
  clearedNetCents: safeIntegerCentsSchema,
  completedAt: z.iso.datetime().nullable(),
  completedBy: z.string().nullable(),
  createdAt: z.iso.datetime(),
  id: z.uuid(),
  openingBalanceCents: safeIntegerCentsSchema,
  snapshot: bookkeepingReconciliationSnapshotSchema.nullable(),
  statementEndDate: dateOnlyStringSchema,
  statementEndingBalanceCents: safeIntegerCentsSchema,
  status: bookkeepingReconciliationStatusSchema,
  undoneAt: z.iso.datetime().nullable(),
  undoneBy: z.string().nullable(),
});
export type BookkeepingReconciliationSummary = z.infer<
  typeof bookkeepingReconciliationSummarySchema
>;

export const bookkeepingActiveReconciliationSchema = z.object({
  calculatedEndingBalanceCents: safeIntegerCentsSchema,
  candidates: z.array(bookkeepingReconciliationCandidateSchema),
  clearedCount: z.number().int().min(0),
  clearedEntryIds: z.array(z.uuid()),
  clearedNetCents: safeIntegerCentsSchema,
  differenceCents: safeIntegerCentsSchema,
  discrepancyHints: z.array(z.string()),
  id: z.uuid(),
  isBalanced: z.boolean(),
  openingBalanceCents: safeIntegerCentsSchema,
  periodStartDate: dateOnlyStringSchema,
  statementEndDate: dateOnlyStringSchema,
  statementEndingBalanceCents: safeIntegerCentsSchema,
});
export type BookkeepingActiveReconciliation = z.infer<typeof bookkeepingActiveReconciliationSchema>;

export const bookkeepingReconciliationOverviewResponseSchema = z.object({
  active: bookkeepingActiveReconciliationSchema.nullable(),
  history: z.array(bookkeepingReconciliationSummarySchema),
  nextOpeningBalanceCents: safeIntegerCentsSchema,
  nextPeriodStartDate: dateOnlyStringSchema,
  reconciledThroughDate: dateOnlyStringSchema.nullable(),
  requestId: requestIdSchema,
});
export type BookkeepingReconciliationOverviewResponse = z.infer<
  typeof bookkeepingReconciliationOverviewResponseSchema
>;

export const bookkeepingReconciliationStartRequestSchema = z
  .object({
    statementEndDate: dateOnlyStringSchema,
    statementEndingBalanceCents: safeIntegerCentsSchema,
  })
  .strict();
export type BookkeepingReconciliationStartRequest = z.infer<
  typeof bookkeepingReconciliationStartRequestSchema
>;

export const bookkeepingReconciliationUpdateRequestSchema = z
  .object({
    clearedEntryIds: z.array(z.uuid()).max(5_000).optional(),
    statementEndDate: dateOnlyStringSchema.optional(),
    statementEndingBalanceCents: safeIntegerCentsSchema.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      value.clearedEntryIds === undefined &&
      value.statementEndDate === undefined &&
      value.statementEndingBalanceCents === undefined
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Provide at least one reconciliation field to update.",
      });
    }
  });
export type BookkeepingReconciliationUpdateRequest = z.infer<
  typeof bookkeepingReconciliationUpdateRequestSchema
>;

export const bookkeepingReconciliationCompleteResponseSchema = z.object({
  completedReminderTaskId: z.uuid().nullable(),
  reconciliation: bookkeepingReconciliationSummarySchema,
  requestId: requestIdSchema,
});
export type BookkeepingReconciliationCompleteResponse = z.infer<
  typeof bookkeepingReconciliationCompleteResponseSchema
>;

export const bookkeepingReconciliationUndoResponseSchema = z.object({
  reconciliation: bookkeepingReconciliationSummarySchema,
  requestId: requestIdSchema,
  unlockedEntryCount: z.number().int().min(0),
});
export type BookkeepingReconciliationUndoResponse = z.infer<
  typeof bookkeepingReconciliationUndoResponseSchema
>;

export const bookkeepingReconciliationDiscardResponseSchema = z.object({
  discardedId: z.uuid(),
  requestId: requestIdSchema,
});
export type BookkeepingReconciliationDiscardResponse = z.infer<
  typeof bookkeepingReconciliationDiscardResponseSchema
>;

// ---------------------------------------------------------------------------
// Phase 6: Reports, Form 990 Summary & Ledger CSV Export
// ---------------------------------------------------------------------------

export const FORM_990_N_THRESHOLD_CENTS = 5_000_000; // $50,000.00

export const bookkeepingReportCategoryRowSchema = z.object({
  amountCents: safeIntegerCentsSchema,
  categoryId: z.uuid().nullable(),
  categoryName: z.string(),
  comparisonAmountCents: safeIntegerCentsSchema.nullable(),
  entryCount: z.number().int().min(0),
});
export type BookkeepingReportCategoryRow = z.infer<typeof bookkeepingReportCategoryRowSchema>;

export const bookkeepingIncomeExpenseReportSchema = z.object({
  comparisonEndDate: dateOnlyStringSchema.nullable(),
  comparisonLabel: z.string().nullable(),
  comparisonNetCents: safeIntegerCentsSchema.nullable(),
  comparisonStartDate: dateOnlyStringSchema.nullable(),
  comparisonTotalExpenseCents: safeIntegerCentsSchema.nullable(),
  comparisonTotalIncomeCents: safeIntegerCentsSchema.nullable(),
  endDate: dateOnlyStringSchema,
  expenseRows: z.array(bookkeepingReportCategoryRowSchema),
  incomeRows: z.array(bookkeepingReportCategoryRowSchema),
  label: z.string(),
  netCents: safeIntegerCentsSchema,
  startDate: dateOnlyStringSchema,
  totalExpenseCents: safeIntegerCentsSchema,
  totalIncomeCents: safeIntegerCentsSchema,
});
export type BookkeepingIncomeExpenseReport = z.infer<typeof bookkeepingIncomeExpenseReportSchema>;

export const bookkeepingIncomeExpenseQuerySchema = z.object({
  compare: z
    .union([z.boolean(), z.enum(["true", "false"])])
    .optional()
    .transform((value) => value === true || value === "true"),
  endDate: dateOnlyStringSchema.optional(),
  fiscalYear: z.coerce.number().int().min(1900).max(2200).optional(),
  period: z.enum(["fiscal_year", "fiscal_quarter", "custom"]).optional().default("fiscal_year"),
  quarter: z.coerce.number().int().min(1).max(4).optional(),
  startDate: dateOnlyStringSchema.optional(),
});
export type BookkeepingIncomeExpenseQuery = z.infer<typeof bookkeepingIncomeExpenseQuerySchema>;

export const bookkeepingIncomeExpenseResponseSchema = z.object({
  report: bookkeepingIncomeExpenseReportSchema,
  requestId: requestIdSchema,
});
export type BookkeepingIncomeExpenseResponse = z.infer<
  typeof bookkeepingIncomeExpenseResponseSchema
>;

export const bookkeepingForm990LineRowSchema = z.object({
  amountCents: safeIntegerCentsSchema,
  categories: z.array(
    z.object({
      amountCents: safeIntegerCentsSchema,
      categoryId: z.uuid(),
      categoryName: z.string(),
    }),
  ),
  label: z.string(),
  line: bookkeepingForm990LineSchema,
});
export type BookkeepingForm990LineRow = z.infer<typeof bookkeepingForm990LineRowSchema>;

export const bookkeepingForm990FunctionalRowSchema = z.object({
  amountCents: safeIntegerCentsSchema,
  functionalClass: bookkeepingFunctionalClassSchema,
  label: z.string(),
});
export type BookkeepingForm990FunctionalRow = z.infer<typeof bookkeepingForm990FunctionalRowSchema>;

export const bookkeepingForm990UnmappedRowSchema = z.object({
  amountCents: safeIntegerCentsSchema,
  categoryId: z.uuid().nullable(),
  categoryName: z.string(),
  kind: bookkeepingCategoryKindSchema,
});
export type BookkeepingForm990UnmappedRow = z.infer<typeof bookkeepingForm990UnmappedRowSchema>;

export const bookkeepingForm990AnnualReceiptsSchema = z.object({
  endDate: dateOnlyStringSchema,
  fiscalYear: z.number().int(),
  grossReceiptsCents: safeIntegerCentsSchema,
  label: z.string(),
  startDate: dateOnlyStringSchema,
});
export type BookkeepingForm990AnnualReceipts = z.infer<
  typeof bookkeepingForm990AnnualReceiptsSchema
>;

export const bookkeepingForm990SummarySchema = z.object({
  annualGrossReceiptsCents: safeIntegerCentsSchema,
  disclaimer: z.string(),
  endDate: dateOnlyStringSchema,
  expenseByFunctionalClass: z.array(bookkeepingForm990FunctionalRowSchema),
  expenseByLine: z.array(bookkeepingForm990LineRowSchema),
  fiscalYear: z.number().int(),
  label: z.string(),
  ninetyNineN: z.object({
    eligible: z.boolean(),
    hasFullThreeYearHistory: z.boolean(),
    historyYears: z.array(bookkeepingForm990AnnualReceiptsSchema),
    thresholdCents: z.number().int().positive(),
    threeYearAverageCents: safeIntegerCentsSchema,
    yearsIncluded: z.number().int().min(1).max(3),
  }),
  revenueByLine: z.array(bookkeepingForm990LineRowSchema),
  startDate: dateOnlyStringSchema,
  totalExpensesCents: safeIntegerCentsSchema,
  totalRevenueCents: safeIntegerCentsSchema,
  unmappedCategories: z.array(bookkeepingForm990UnmappedRowSchema),
});
export type BookkeepingForm990Summary = z.infer<typeof bookkeepingForm990SummarySchema>;

export const bookkeepingForm990QuerySchema = z.object({
  fiscalYear: z.coerce.number().int().min(1900).max(2200).optional(),
});
export type BookkeepingForm990Query = z.infer<typeof bookkeepingForm990QuerySchema>;

export const bookkeepingForm990ResponseSchema = z.object({
  requestId: requestIdSchema,
  summary: bookkeepingForm990SummarySchema,
});
export type BookkeepingForm990Response = z.infer<typeof bookkeepingForm990ResponseSchema>;

export const bookkeepingLedgerCsvQuerySchema = z.object({
  account: bookkeepingAccountSchema.optional(),
  from: dateOnlyStringSchema.optional(),
  includeVoided: z
    .union([z.boolean(), z.enum(["true", "false"])])
    .optional()
    .transform((value) => value === true || value === "true"),
  to: dateOnlyStringSchema.optional(),
});
export type BookkeepingLedgerCsvQuery = z.infer<typeof bookkeepingLedgerCsvQuerySchema>;

// ---------------------------------------------------------------------------
// Phase 7: Event Financial Report, Transaction Detail by Category & Cash Flow
// ---------------------------------------------------------------------------

export const bookkeepingEventOptionSchema = z.object({
  hasFinancialActivity: z.boolean().optional(),
  id: z.uuid(),
  seriesId: z.uuid().nullable().optional(),
  seriesName: z.string().nullable().optional(),
  startsAt: z.string(),
  title: z.string(),
});
export type BookkeepingEventOption = z.infer<typeof bookkeepingEventOptionSchema>;

export const bookkeepingEventsResponseSchema = z.object({
  events: z.array(bookkeepingEventOptionSchema),
  requestId: requestIdSchema,
});
export type BookkeepingEventsResponse = z.infer<typeof bookkeepingEventsResponseSchema>;

export const bookkeepingBundleAllocationModeSchema = z.enum(["even", "proportional", "exclude"]);
export type BookkeepingBundleAllocationMode = z.infer<typeof bookkeepingBundleAllocationModeSchema>;

export const bookkeepingEventFinancialQuerySchema = z.object({
  bundleAllocation: bookkeepingBundleAllocationModeSchema.optional().default("even"),
  eventId: z.uuid(),
});
export type BookkeepingEventFinancialQuery = z.infer<typeof bookkeepingEventFinancialQuerySchema>;

export const bookkeepingEventTicketSublineSchema = z.object({
  amountCents: safeIntegerCentsSchema,
  channel: z.enum(["presale", "day_of", "bundle", "manual"]),
  entryCount: z.number().int().min(0),
  label: z.string(),
});
export type BookkeepingEventTicketSubline = z.infer<typeof bookkeepingEventTicketSublineSchema>;

export const bookkeepingEventIncomeRowSchema = z.object({
  amountCents: safeIntegerCentsSchema,
  categoryId: z.uuid().nullable(),
  categoryName: z.string(),
  entryCount: z.number().int().min(0),
  sublines: z.array(bookkeepingEventTicketSublineSchema).optional(),
});
export type BookkeepingEventIncomeRow = z.infer<typeof bookkeepingEventIncomeRowSchema>;

export const bookkeepingEventExpenseItemSchema = z.object({
  amountCents: safeIntegerCentsSchema,
  categoryId: z.uuid().nullable(),
  categoryName: z.string(),
  entryDate: dateOnlyStringSchema,
  entryId: z.string(),
  memo: z.string(),
  payee: z.string(),
  referenceNumber: z.string(),
  sourceType: bookkeepingSourceTypeSchema,
});
export type BookkeepingEventExpenseItem = z.infer<typeof bookkeepingEventExpenseItemSchema>;

export const bookkeepingEventFinancialReportSchema = z.object({
  bundleAllocation: bookkeepingBundleAllocationModeSchema,
  eventId: z.uuid(),
  eventStartsAt: z.string(),
  eventTitle: z.string(),
  expenseItems: z.array(bookkeepingEventExpenseItemSchema),
  incomeRows: z.array(bookkeepingEventIncomeRowSchema),
  netCents: safeIntegerCentsSchema,
  totalExpenseCents: safeIntegerCentsSchema,
  totalIncomeCents: safeIntegerCentsSchema,
});
export type BookkeepingEventFinancialReport = z.infer<typeof bookkeepingEventFinancialReportSchema>;

export const bookkeepingEventFinancialResponseSchema = z.object({
  report: bookkeepingEventFinancialReportSchema,
  requestId: requestIdSchema,
});
export type BookkeepingEventFinancialResponse = z.infer<
  typeof bookkeepingEventFinancialResponseSchema
>;

export const bookkeepingTransactionDetailQuerySchema = z.object({
  account: bookkeepingAccountSchema.optional(),
  categoryId: z.uuid().optional(),
  categoryIds: z.array(z.uuid()).optional(),
  endDate: dateOnlyStringSchema.optional(),
  fiscalYear: z.coerce.number().int().min(1900).max(2200).optional(),
  period: z.enum(["fiscal_year", "fiscal_quarter", "custom"]).optional().default("fiscal_year"),
  quarter: z.coerce.number().int().min(1).max(4).optional(),
  startDate: dateOnlyStringSchema.optional(),
});
export type BookkeepingTransactionDetailQuery = z.infer<
  typeof bookkeepingTransactionDetailQuerySchema
>;

export const bookkeepingTransactionDetailRowSchema = z.object({
  account: bookkeepingAccountSchema,
  amountCents: safeIntegerCentsSchema,
  entryDate: dateOnlyStringSchema,
  entryId: z.uuid(),
  entryKind: z.enum(["income", "expense"]),
  eventTitle: z.string().nullable(),
  memo: z.string(),
  payee: z.string(),
  referenceNumber: z.string(),
  runningBalanceCents: safeIntegerCentsSchema,
  sourceType: bookkeepingSourceTypeSchema,
});
export type BookkeepingTransactionDetailRow = z.infer<typeof bookkeepingTransactionDetailRowSchema>;

export const bookkeepingTransactionDetailCategoryGroupSchema = z.object({
  categoryId: z.uuid().nullable(),
  categoryName: z.string(),
  kind: bookkeepingCategoryKindSchema,
  rows: z.array(bookkeepingTransactionDetailRowSchema),
  totalCents: safeIntegerCentsSchema,
});
export type BookkeepingTransactionDetailCategoryGroup = z.infer<
  typeof bookkeepingTransactionDetailCategoryGroupSchema
>;

export const bookkeepingTransactionDetailReportSchema = z.object({
  account: bookkeepingAccountSchema.nullable(),
  availableCategoryIds: z.array(z.uuid()).optional(),
  categoryId: z.uuid().nullable(),
  categoryIds: z.array(z.uuid()).optional(),
  endDate: dateOnlyStringSchema,
  groups: z.array(bookkeepingTransactionDetailCategoryGroupSchema),
  label: z.string(),
  netCents: safeIntegerCentsSchema,
  startDate: dateOnlyStringSchema,
  totalExpenseCents: safeIntegerCentsSchema,
  totalIncomeCents: safeIntegerCentsSchema,
});
export type BookkeepingTransactionDetailReport = z.infer<
  typeof bookkeepingTransactionDetailReportSchema
>;

export const bookkeepingTransactionDetailResponseSchema = z.object({
  report: bookkeepingTransactionDetailReportSchema,
  requestId: requestIdSchema,
});
export type BookkeepingTransactionDetailResponse = z.infer<
  typeof bookkeepingTransactionDetailResponseSchema
>;

export const bookkeepingCashFlowQuerySchema = z.object({
  compare: z
    .union([z.boolean(), z.enum(["true", "false"])])
    .optional()
    .transform((value) => value === true || value === "true"),
  endDate: dateOnlyStringSchema.optional(),
  fiscalYear: z.coerce.number().int().min(1900).max(2200).optional(),
  period: z.enum(["fiscal_year", "fiscal_quarter", "custom"]).optional().default("fiscal_year"),
  quarter: z.coerce.number().int().min(1).max(4).optional(),
  startDate: dateOnlyStringSchema.optional(),
});
export type BookkeepingCashFlowQuery = z.infer<typeof bookkeepingCashFlowQuerySchema>;

export const bookkeepingCashFlowAccountRowSchema = z.object({
  account: bookkeepingAccountSchema,
  beginningBalanceCents: safeIntegerCentsSchema,
  endingBalanceCents: safeIntegerCentsSchema,
  label: z.string(),
  netChangeCents: safeIntegerCentsSchema,
});
export type BookkeepingCashFlowAccountRow = z.infer<typeof bookkeepingCashFlowAccountRowSchema>;

export const bookkeepingCashFlowReportSchema = z.object({
  accounts: z.array(bookkeepingCashFlowAccountRowSchema),
  beginningCashCents: safeIntegerCentsSchema,
  comparisonBeginningCashCents: safeIntegerCentsSchema.nullable(),
  comparisonEndDate: dateOnlyStringSchema.nullable(),
  comparisonEndingCashCents: safeIntegerCentsSchema.nullable(),
  comparisonLabel: z.string().nullable(),
  comparisonNetCashChangeCents: safeIntegerCentsSchema.nullable(),
  comparisonOperatingExpensesCents: safeIntegerCentsSchema.nullable(),
  comparisonOperatingIncomeCents: safeIntegerCentsSchema.nullable(),
  comparisonStartDate: dateOnlyStringSchema.nullable(),
  endDate: dateOnlyStringSchema,
  endingCashCents: safeIntegerCentsSchema,
  label: z.string(),
  netCashChangeCents: safeIntegerCentsSchema,
  operatingExpensesCents: safeIntegerCentsSchema,
  operatingIncomeCents: safeIntegerCentsSchema,
  operatingNetCashCents: safeIntegerCentsSchema,
  startDate: dateOnlyStringSchema,
});
export type BookkeepingCashFlowReport = z.infer<typeof bookkeepingCashFlowReportSchema>;

export const bookkeepingCashFlowResponseSchema = z.object({
  report: bookkeepingCashFlowReportSchema,
  requestId: requestIdSchema,
});
export type BookkeepingCashFlowResponse = z.infer<typeof bookkeepingCashFlowResponseSchema>;
