import {
  FORM_990_LINE_LABELS,
  FUNCTIONAL_CLASS_LABELS,
  bookkeepingForm990LineSchema,
  bookkeepingFunctionalClassSchema,
  bookkeepingReviewCadenceSchema,
  type BookkeepingCategory,
  type BookkeepingCategoryKind,
  type BookkeepingForm990Line,
  type BookkeepingFunctionalClass,
  type BookkeepingReviewCadence,
  type BookkeepingSettings,
} from "@choir/contracts";
import { parsePositiveMoneyToCents, parseSignedMoneyToCents } from "@choir/domain";
import { Dialog, DialogClose } from "@choir/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import {
  createBookkeepingCategory,
  getBookkeepingSettings,
  listBookkeepingCategories,
  updateBookkeepingCategory,
  updateBookkeepingSettings,
} from "../../api/bookkeeping";
import { AuthApiError } from "../../api/client";
import { queryKeys } from "../../api/queryKeys";

const MONTH_OPTIONS = [
  { label: "January", value: 1 },
  { label: "February", value: 2 },
  { label: "March", value: 3 },
  { label: "April", value: 4 },
  { label: "May", value: 5 },
  { label: "June", value: 6 },
  { label: "July", value: 7 },
  { label: "August", value: 8 },
  { label: "September", value: 9 },
  { label: "October", value: 10 },
  { label: "November", value: 11 },
  { label: "December", value: 12 },
] as const;

function fiscalYearRangeLabel(startMonth: number): string {
  const startOption = MONTH_OPTIONS[(startMonth - 1 + 12) % 12] ?? MONTH_OPTIONS[0];
  const endMonth = ((startMonth - 2 + 12) % 12) + 1;
  const endOption = MONTH_OPTIONS[endMonth - 1] ?? MONTH_OPTIONS[11];
  const lastDay =
    endMonth === 2
      ? "28 (29 in leap years)"
      : String(new Date(Date.UTC(2025, endMonth, 0)).getUTCDate());
  return `Runs ${startOption.label} 1 – ${endOption.label} ${lastDay}.`;
}

const REVIEW_CADENCE_OPTIONS: readonly {
  readonly label: string;
  readonly value: BookkeepingReviewCadence;
}[] = [
  { label: "Monthly", value: "monthly" },
  { label: "Quarterly (default)", value: "quarterly" },
  { label: "Twice a year", value: "semiannual" },
  { label: "Yearly", value: "annual" },
  { label: "No reminder", value: "none" },
];

const INCOME_990_LINES: readonly BookkeepingForm990Line[] = [
  "contributions",
  "program_service_revenue",
  "membership_dues",
  "fundraising_events",
  "investment_income",
  "other_revenue",
];

const EXPENSE_990_LINES: readonly BookkeepingForm990Line[] = [
  "grants_paid",
  "salaries_compensation",
  "professional_fees",
  "occupancy",
  "printing_publications",
  "other_expenses",
];

interface SettingsDraft {
  readonly bankAccountName: string;
  readonly bankOpeningBalance: string;
  readonly booksStartDate: string;
  readonly fiscalYearStartMonth: number;
  readonly form990NThreshold: string;
  readonly reviewCadence: BookkeepingReviewCadence;
  readonly stripeOpeningBalance: string;
  readonly undepositedOpeningBalance: string;
}

const GROUPED_MONEY_FORMATTER = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 2,
  minimumFractionDigits: 2,
});

function formatCentsForGroupedInput(cents: number): string {
  return GROUPED_MONEY_FORMATTER.format(cents === 0 ? 0 : cents / 100);
}

function draftFromSettings(settings: BookkeepingSettings): SettingsDraft {
  return {
    bankAccountName: settings.bankAccountName,
    bankOpeningBalance: formatCentsForGroupedInput(settings.bankOpeningBalanceCents),
    booksStartDate: settings.booksStartDate,
    fiscalYearStartMonth: settings.fiscalYearStartMonth,
    form990NThreshold: formatCentsForGroupedInput(settings.form990NThresholdCents),
    reviewCadence: settings.reviewCadence,
    stripeOpeningBalance: formatCentsForGroupedInput(settings.stripeOpeningBalanceCents),
    undepositedOpeningBalance: formatCentsForGroupedInput(settings.undepositedOpeningBalanceCents),
  };
}

function SettingsForm({
  onSaved,
  settings,
}: {
  readonly onSaved: (next: BookkeepingSettings) => void;
  readonly settings: BookkeepingSettings;
}) {
  const [draft, setDraft] = useState<SettingsDraft>(() => draftFromSettings(settings));
  const [error, setError] = useState<string | null>(null);

  const saveMutation = useMutation({
    mutationFn: updateBookkeepingSettings,
    onError: (err: unknown) => {
      setError(err instanceof AuthApiError ? err.message : "Could not save bookkeeping settings.");
    },
    onSuccess: (updated) => {
      setDraft(draftFromSettings(updated));
      setError(null);
      onSaved(updated);
    },
  });

  const locked = settings.hasCompletedReconciliation;

  function handleSubmit(event: React.SyntheticEvent) {
    event.preventDefault();
    setError(null);

    const bankCents = parseSignedMoneyToCents(draft.bankOpeningBalance);
    const stripeCents = parseSignedMoneyToCents(draft.stripeOpeningBalance);
    const undepositedCents = parseSignedMoneyToCents(draft.undepositedOpeningBalance);
    if (bankCents === null || stripeCents === null || undepositedCents === null) {
      setError("Enter valid dollar amounts with up to two decimal places.");
      return;
    }

    const thresholdCents = parsePositiveMoneyToCents(draft.form990NThreshold);
    if (thresholdCents === null || thresholdCents <= 0) {
      setError("Enter a positive IRS Form 990-N threshold amount.");
      return;
    }

    const cadenceParsed = bookkeepingReviewCadenceSchema.safeParse(draft.reviewCadence);
    if (!cadenceParsed.success) {
      setError("Select a valid review cadence.");
      return;
    }

    saveMutation.mutate({
      bankAccountName: draft.bankAccountName.trim(),
      fiscalYearStartMonth: draft.fiscalYearStartMonth,
      form990NThresholdCents: thresholdCents,
      reviewCadence: cadenceParsed.data,
      ...(locked
        ? {}
        : {
            bankOpeningBalanceCents: bankCents,
            booksStartDate: draft.booksStartDate,
            stripeOpeningBalanceCents: stripeCents,
            undepositedOpeningBalanceCents: undepositedCents,
          }),
    });
  }

  return (
    <form className="form-stack" onSubmit={handleSubmit}>
      {error ? (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      ) : null}
      {locked ? (
        <p className="notice notice--info" role="status">
          Books Start Date and opening balances are locked because at least one Bank Reconciliation
          has been completed.
        </p>
      ) : null}

      <div className="form-grid">
        <div className="field">
          <label htmlFor="bookkeeping-bank-name">Bank account name</label>
          <input
            disabled={saveMutation.isPending}
            id="bookkeeping-bank-name"
            maxLength={120}
            onChange={(event) => {
              setDraft((current) => ({ ...current, bankAccountName: event.target.value }));
            }}
            required
            type="text"
            value={draft.bankAccountName}
          />
        </div>

        <div className="field">
          <label htmlFor="bookkeeping-fy-start">Fiscal year starts</label>
          <select
            aria-describedby="bookkeeping-fy-start-help"
            disabled={saveMutation.isPending}
            id="bookkeeping-fy-start"
            onChange={(event) => {
              setDraft((current) => ({
                ...current,
                fiscalYearStartMonth: Number(event.target.value),
              }));
            }}
            value={draft.fiscalYearStartMonth}
          >
            {MONTH_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <p className="field-help" id="bookkeeping-fy-start-help">
            {fiscalYearRangeLabel(draft.fiscalYearStartMonth)}
          </p>
        </div>

        <div className="field">
          <label htmlFor="bookkeeping-start-date">Books Start Date</label>
          <input
            disabled={locked || saveMutation.isPending}
            id="bookkeeping-start-date"
            onChange={(event) => {
              setDraft((current) => ({ ...current, booksStartDate: event.target.value }));
            }}
            required
            type="date"
            value={draft.booksStartDate}
          />
        </div>

        <div className="field">
          <label htmlFor="bookkeeping-review-cadence">Review cadence reminder</label>
          <select
            aria-describedby="bookkeeping-review-cadence-help"
            disabled={saveMutation.isPending}
            id="bookkeeping-review-cadence"
            onChange={(event) => {
              const parsed = bookkeepingReviewCadenceSchema.safeParse(event.target.value);
              if (parsed.success) {
                setDraft((current) => ({ ...current, reviewCadence: parsed.data }));
              }
            }}
            value={draft.reviewCadence}
          >
            {REVIEW_CADENCE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <p className="field-help" id="bookkeeping-review-cadence-help">
            Sends a reminder to Owners, Administrators, and Treasurer Access holders. It never marks
            work overdue or blocks entries.
          </p>
        </div>

        <div className="field">
          <label htmlFor="bookkeeping-bank-opening">Bank opening balance ($)</label>
          <input
            disabled={locked || saveMutation.isPending}
            id="bookkeeping-bank-opening"
            inputMode="decimal"
            onBlur={(event) => {
              const cents = parseSignedMoneyToCents(event.target.value);
              if (cents !== null) {
                setDraft((current) => ({
                  ...current,
                  bankOpeningBalance: formatCentsForGroupedInput(cents),
                }));
              }
            }}
            onChange={(event) => {
              setDraft((current) => ({ ...current, bankOpeningBalance: event.target.value }));
            }}
            type="text"
            value={draft.bankOpeningBalance}
          />
        </div>

        <div className="field">
          <label htmlFor="bookkeeping-stripe-opening">Stripe Balance opening balance ($)</label>
          <input
            aria-describedby="bookkeeping-in-transit-help"
            disabled={locked || saveMutation.isPending}
            id="bookkeeping-stripe-opening"
            inputMode="decimal"
            onBlur={(event) => {
              const cents = parseSignedMoneyToCents(event.target.value);
              if (cents !== null) {
                setDraft((current) => ({
                  ...current,
                  stripeOpeningBalance: formatCentsForGroupedInput(cents),
                }));
              }
            }}
            onChange={(event) => {
              setDraft((current) => ({ ...current, stripeOpeningBalance: event.target.value }));
            }}
            type="text"
            value={draft.stripeOpeningBalance}
          />
        </div>

        <div className="field">
          <label htmlFor="bookkeeping-undeposited-opening">
            Checks &amp; cash to deposit opening balance ($)
          </label>
          <input
            disabled={locked || saveMutation.isPending}
            id="bookkeeping-undeposited-opening"
            inputMode="decimal"
            onBlur={(event) => {
              const cents = parseSignedMoneyToCents(event.target.value);
              if (cents !== null) {
                setDraft((current) => ({
                  ...current,
                  undepositedOpeningBalance: formatCentsForGroupedInput(cents),
                }));
              }
            }}
            onChange={(event) => {
              setDraft((current) => ({
                ...current,
                undepositedOpeningBalance: event.target.value,
              }));
            }}
            type="text"
            value={draft.undepositedOpeningBalance}
          />
          <p className="field-help" id="bookkeeping-in-transit-help">
            Optional balances for money already in transit on the Books Start Date (defaults to
            $0.00).
          </p>
        </div>

        <div className="field">
          <label htmlFor="bookkeeping-990n-threshold">IRS Form 990-N threshold ($)</label>
          <input
            aria-describedby="bookkeeping-990n-threshold-help"
            disabled={saveMutation.isPending}
            id="bookkeeping-990n-threshold"
            inputMode="decimal"
            onBlur={(event) => {
              const cents = parsePositiveMoneyToCents(event.target.value);
              if (cents !== null && cents > 0) {
                setDraft((current) => ({
                  ...current,
                  form990NThreshold: formatCentsForGroupedInput(cents),
                }));
              }
            }}
            onChange={(event) => {
              setDraft((current) => ({
                ...current,
                form990NThreshold: event.target.value,
              }));
            }}
            required
            type="text"
            value={draft.form990NThreshold}
          />
          <p className="field-help" id="bookkeeping-990n-threshold-help">
            Gross receipts threshold used on the Form 990 Summary (defaults to $50,000.00). Update
            this if the IRS adjusts the limit.
          </p>
        </div>
      </div>

      <div>
        <button className="button button--primary" disabled={saveMutation.isPending} type="submit">
          {saveMutation.isPending ? "Saving…" : "Save settings"}
        </button>
      </div>
    </form>
  );
}

function saveCategoryRequest(input: {
  readonly category: BookkeepingCategory | null;
  readonly effectiveKind: BookkeepingCategoryKind;
  readonly form990Line: string;
  readonly functionalClass: string;
  readonly name: string;
}) {
  const parsedLine = input.form990Line
    ? bookkeepingForm990LineSchema.parse(input.form990Line)
    : null;
  const parsedClass =
    input.effectiveKind === "expense"
      ? bookkeepingFunctionalClassSchema.parse(input.functionalClass)
      : null;
  if (input.category) {
    return updateBookkeepingCategory(input.category.id, {
      form990Line: parsedLine,
      functionalClass: parsedClass,
      name: input.name.trim(),
    });
  }
  return createBookkeepingCategory({
    form990Line: parsedLine,
    functionalClass: parsedClass,
    kind: input.effectiveKind,
    name: input.name.trim(),
  });
}

function isCategoryDraftDirty(
  category: BookkeepingCategory | null,
  effectiveKind: BookkeepingCategoryKind,
  draft: { readonly form990Line: string; readonly functionalClass: string; readonly name: string },
): boolean {
  const baseName = category?.name ?? "";
  const baseLine = category?.form990Line ?? "";
  const baseClass = category?.functionalClass ?? "program";
  return (
    draft.name.trim() !== baseName ||
    draft.form990Line !== baseLine ||
    (effectiveKind === "expense" && draft.functionalClass !== baseClass)
  );
}

function categorySubmitLabel(pending: boolean, isEdit: boolean): string {
  if (pending) return "Saving…";
  return isEdit ? "Save category" : "Add category";
}

function CategoryDialog({
  category,
  kind,
  onClose,
  onSaved,
  open,
}: {
  readonly category: BookkeepingCategory | null;
  readonly kind: BookkeepingCategoryKind;
  readonly onClose: () => void;
  readonly onSaved: () => void;
  readonly open: boolean;
}) {
  const effectiveKind = category?.kind ?? kind;
  const [name, setName] = useState(category?.name ?? "");
  const [form990Line, setForm990Line] = useState<string>(category?.form990Line ?? "");
  const [functionalClass, setFunctionalClass] = useState<string>(
    category?.functionalClass ?? (effectiveKind === "expense" ? "program" : ""),
  );
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () =>
      saveCategoryRequest({ category, effectiveKind, form990Line, functionalClass, name }),
    onError: (err: unknown) => {
      setError(err instanceof AuthApiError ? err.message : "Could not save category.");
    },
    onSuccess: () => {
      onSaved();
      onClose();
    },
  });

  const lineOptions = effectiveKind === "income" ? INCOME_990_LINES : EXPENSE_990_LINES;
  const isDirty = isCategoryDraftDirty(category, effectiveKind, {
    form990Line,
    functionalClass,
    name,
  });
  const submitLabel = categorySubmitLabel(mutation.isPending, category !== null);
  const dialogTitle = category ? "Edit category" : `Add ${effectiveKind} category`;

  return (
    <Dialog
      dirty={isDirty}
      footer={
        <>
          <DialogClose asChild>
            <button
              className="button button--secondary"
              disabled={mutation.isPending}
              type="button"
            >
              Cancel
            </button>
          </DialogClose>
          <button
            className="button button--primary"
            disabled={mutation.isPending}
            form="bookkeeping-category-form"
            type="submit"
          >
            {submitLabel}
          </button>
        </>
      }
      onClose={() => {
        if (!mutation.isPending) onClose();
      }}
      open={open}
      title={dialogTitle}
    >
      <form
        className="form-stack"
        id="bookkeeping-category-form"
        onSubmit={(event) => {
          event.preventDefault();
          setError(null);
          if (!name.trim()) {
            setError("Enter a category name.");
            return;
          }
          mutation.mutate();
        }}
      >
        {error ? (
          <p className="notice notice--error" role="alert">
            {error}
          </p>
        ) : null}
        <p className="field-help">
          Fields marked{" "}
          <span aria-hidden="true" className="field__required">
            *
          </span>{" "}
          are required.
        </p>
        <div className="field">
          <label className="field__label--required" htmlFor="bookkeeping-category-name">
            Name
          </label>
          <input
            disabled={mutation.isPending}
            id="bookkeeping-category-name"
            maxLength={120}
            onChange={(event) => {
              setName(event.target.value);
            }}
            required
            type="text"
            value={name}
          />
        </div>
        <div className="field">
          <label htmlFor="bookkeeping-category-990">Form 990 line (optional)</label>
          <select
            disabled={mutation.isPending}
            id="bookkeeping-category-990"
            onChange={(event) => {
              setForm990Line(event.target.value);
            }}
            value={form990Line}
          >
            <option value="">Unmapped</option>
            {lineOptions.map((line) => (
              <option key={line} value={line}>
                {FORM_990_LINE_LABELS[line]}
              </option>
            ))}
          </select>
        </div>
        {effectiveKind === "expense" ? (
          <div className="field">
            <label className="field__label--required" htmlFor="bookkeeping-category-class">
              Functional expense class
            </label>
            <select
              disabled={mutation.isPending}
              id="bookkeeping-category-class"
              onChange={(event) => {
                setFunctionalClass(event.target.value);
              }}
              required
              value={functionalClass}
            >
              {(
                ["program", "management_general", "fundraising"] as BookkeepingFunctionalClass[]
              ).map((cls) => (
                <option key={cls} value={cls}>
                  {FUNCTIONAL_CLASS_LABELS[cls]}
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </form>
    </Dialog>
  );
}

export function SettingsTab() {
  const queryClient = useQueryClient();
  const [editingCategory, setEditingCategory] = useState<BookkeepingCategory | null>(null);
  const [addingKind, setAddingKind] = useState<BookkeepingCategoryKind | null>(null);
  const [settingsNotice, setSettingsNotice] = useState<string | null>(null);
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const [showArchivedIncome, setShowArchivedIncome] = useState(false);
  const [showArchivedExpense, setShowArchivedExpense] = useState(false);

  const settingsQuery = useQuery({
    queryFn: getBookkeepingSettings,
    queryKey: queryKeys.organization.bookkeepingSettings,
  });

  const categoriesQuery = useQuery({
    queryFn: listBookkeepingCategories,
    queryKey: queryKeys.organization.bookkeepingCategories,
  });

  const archiveMutation = useMutation({
    mutationFn: (category: BookkeepingCategory) =>
      updateBookkeepingCategory(category.id, { archived: !category.archived }),
    onError: (err: unknown) => {
      setCategoryError(
        err instanceof AuthApiError
          ? err.message
          : "Could not update the category status. Please try again.",
      );
    },
    onMutate: () => {
      setCategoryError(null);
    },
    onSuccess: () => {
      void Promise.all([
        queryClient.invalidateQueries({
          queryKey: queryKeys.organization.bookkeepingCategories,
        }),
        queryClient.invalidateQueries({ queryKey: queryKeys.organization.bookkeepingStatus }),
        queryClient.invalidateQueries({ queryKey: ["organization", "bookkeeping", "register"] }),
        queryClient.invalidateQueries({ queryKey: ["organization", "bookkeeping", "reports"] }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.organization.bookkeepingReconciliations,
        }),
      ]);
    },
  });

  if (settingsQuery.isPending || categoriesQuery.isPending) {
    return <p className="field-help">Loading bookkeeping settings…</p>;
  }
  if (settingsQuery.isError || categoriesQuery.isError) {
    return (
      <p className="notice notice--error" role="alert">
        Could not load bookkeeping settings. Refresh and try again.
      </p>
    );
  }

  const categories = categoriesQuery.data;
  const incomeCategories = categories.filter((c) => c.kind === "income");
  const expenseCategories = categories.filter((c) => c.kind === "expense");
  const visibleIncomeCategories = showArchivedIncome
    ? incomeCategories
    : incomeCategories.filter((c) => !c.archived);
  const visibleExpenseCategories = showArchivedExpense
    ? expenseCategories
    : expenseCategories.filter((c) => !c.archived);
  const hasUnmappedDues = incomeCategories.some(
    (c) => c.systemKey === "dues" && c.form990Line === null && !c.archived,
  );

  return (
    <div className="form-stack">
      <section className="panel">
        <div className="section-heading">
          <h2>Books &amp; review cadence</h2>
          <p className="field-help">
            Fiscal year, books start date, opening balances, and review reminder.
          </p>
        </div>
        {settingsNotice ? (
          <p className="notice notice--success" role="status">
            {settingsNotice}
          </p>
        ) : null}
        {categoryError ? (
          <p className="notice notice--error" role="alert">
            {categoryError}
          </p>
        ) : null}
        <SettingsForm
          key={settingsQuery.data.updatedAt}
          onSaved={(updated) => {
            queryClient.setQueryData(queryKeys.organization.bookkeepingSettings, updated);
            void Promise.all([
              queryClient.invalidateQueries({ queryKey: queryKeys.organization.bookkeepingStatus }),
              queryClient.invalidateQueries({
                queryKey: ["organization", "bookkeeping", "register"],
              }),
              queryClient.invalidateQueries({
                queryKey: ["organization", "bookkeeping", "reports"],
              }),
              queryClient.invalidateQueries({
                queryKey: queryKeys.organization.bookkeepingReconciliations,
              }),
            ]);
            setSettingsNotice("Bookkeeping settings saved.");
          }}
          settings={settingsQuery.data}
        />
      </section>

      <section aria-labelledby="income-categories-heading" className="panel">
        <div className="section-heading section-heading--actions">
          <div>
            <h2 id="income-categories-heading">Income categories</h2>
            <p className="field-help">
              Form 990 mappings apply retroactively to reports without altering past entries.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="checkbox-row" style={{ height: "var(--control-height)" }}>
              <input
                checked={showArchivedIncome}
                onChange={(event) => {
                  setShowArchivedIncome(event.target.checked);
                }}
                type="checkbox"
              />
              <span>Show archived</span>
            </label>
            <button
              className="button button--secondary button--control-height"
              onClick={() => {
                setAddingKind("income");
              }}
              type="button"
            >
              Add income category
            </button>
          </div>
        </div>

        {hasUnmappedDues ? (
          <p className="notice notice--warning" role="status">
            Choose a Form 990 line for <strong>Member dues</strong> (typically Membership dues or
            Program service revenue) so it appears under the right section in your Form 990 Summary.
          </p>
        ) : null}

        <div className="overflow-x-auto">
          <table className="data-table min-w-0">
            <thead>
              <tr>
                <th>Name</th>
                <th>Form 990 line</th>
                <th>Status</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {visibleIncomeCategories.map((cat) => (
                <tr key={cat.id}>
                  <td>{cat.name}</td>
                  <td>{cat.form990Line ? FORM_990_LINE_LABELS[cat.form990Line] : "Unmapped"}</td>
                  <td>{cat.archived ? "Archived" : "Active"}</td>
                  <td className="text-right">
                    <div className="flex justify-end gap-2">
                      <button
                        className="button button--secondary button--compact"
                        onClick={() => {
                          setEditingCategory(cat);
                        }}
                        type="button"
                      >
                        Edit
                      </button>
                      <button
                        className="button button--secondary button--compact"
                        disabled={archiveMutation.isPending}
                        onClick={() => {
                          archiveMutation.mutate(cat);
                        }}
                        type="button"
                      >
                        {cat.archived ? "Restore" : "Archive"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="expense-categories-heading" className="panel">
        <div className="section-heading section-heading--actions">
          <div>
            <h2 id="expense-categories-heading">Expense categories</h2>
            <p className="field-help">
              Each expense category carries a functional class for Form 990 preparation.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="checkbox-row" style={{ height: "var(--control-height)" }}>
              <input
                checked={showArchivedExpense}
                onChange={(event) => {
                  setShowArchivedExpense(event.target.checked);
                }}
                type="checkbox"
              />
              <span>Show archived</span>
            </label>
            <button
              className="button button--secondary button--control-height"
              onClick={() => {
                setAddingKind("expense");
              }}
              type="button"
            >
              Add expense category
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="data-table min-w-0">
            <thead>
              <tr>
                <th>Name</th>
                <th>Form 990 line</th>
                <th>Functional class</th>
                <th>Status</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {visibleExpenseCategories.map((cat) => (
                <tr key={cat.id}>
                  <td>{cat.name}</td>
                  <td>{cat.form990Line ? FORM_990_LINE_LABELS[cat.form990Line] : "Unmapped"}</td>
                  <td>
                    {cat.functionalClass ? FUNCTIONAL_CLASS_LABELS[cat.functionalClass] : "—"}
                  </td>
                  <td>{cat.archived ? "Archived" : "Active"}</td>
                  <td className="text-right">
                    <div className="flex justify-end gap-2">
                      <button
                        className="button button--secondary button--compact"
                        onClick={() => {
                          setEditingCategory(cat);
                        }}
                        type="button"
                      >
                        Edit
                      </button>
                      <button
                        className="button button--secondary button--compact"
                        disabled={archiveMutation.isPending}
                        onClick={() => {
                          archiveMutation.mutate(cat);
                        }}
                        type="button"
                      >
                        {cat.archived ? "Restore" : "Archive"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {editingCategory ? (
        <CategoryDialog
          category={editingCategory}
          key={editingCategory.id}
          kind={editingCategory.kind}
          onClose={() => {
            setEditingCategory(null);
          }}
          onSaved={() => {
            void queryClient.invalidateQueries({
              queryKey: queryKeys.organization.bookkeepingCategories,
            });
          }}
          open
        />
      ) : null}

      {addingKind ? (
        <CategoryDialog
          category={null}
          key={`add-${addingKind}`}
          kind={addingKind}
          onClose={() => {
            setAddingKind(null);
          }}
          onSaved={() => {
            void queryClient.invalidateQueries({
              queryKey: queryKeys.organization.bookkeepingCategories,
            });
          }}
          open
        />
      ) : null}
    </div>
  );
}
