import type {
  BookkeepingAccount,
  BookkeepingCategory,
  BookkeepingEventOption,
  BookkeepingLedgerEntry,
} from "@choir/contracts";
import {
  formatCents,
  formatCentsForInput,
  parsePositiveMoneyToCents,
  splitRemainingCents,
} from "@choir/domain";
import { Dialog, DialogClose } from "@choir/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import {
  createManualBookkeepingEntry,
  updateBookkeepingEntry,
  voidBookkeepingEntry,
} from "../../api/bookkeeping";
import { AuthApiError } from "../../api/client";
import { queryKeys } from "../../api/queryKeys";

const DERIVED_SOURCES = new Set(["ticket", "bundle", "donation", "dues", "dispute"]);

interface DraftSplitRow {
  amountText: string;
  categoryId: string;
  eventId: string;
  key: string;
  memo: string;
}

export interface EntryDrawerProps {
  readonly account: BookkeepingAccount;
  readonly categories: readonly BookkeepingCategory[];
  readonly defaultDate: string;
  readonly editingEntry?: BookkeepingLedgerEntry | null;
  readonly events?: readonly BookkeepingEventOption[];
  readonly mode: "create_expense" | "create_income" | "edit";
  readonly onClose: () => void;
  readonly open: boolean;
  readonly payeeSuggestions?: readonly string[];
}

function makeSplitKey(): string {
  return `split-${Math.random().toString(36).slice(2, 10)}`;
}

function parseOptionalPositiveCents(raw: string): number | null {
  if (!raw.trim()) return null;
  const parsed = parsePositiveMoneyToCents(raw);
  return parsed !== null && parsed > 0 ? parsed : null;
}

function parseSplitRows(splits: readonly DraftSplitRow[]) {
  return splits.map((row) => {
    const cents = parsePositiveMoneyToCents(row.amountText);
    if (cents === null || cents <= 0) {
      throw new Error("Enter a valid positive dollar amount on each split line.");
    }
    return {
      amountCents: cents,
      categoryId: row.categoryId,
      eventId: row.eventId || null,
      memo: row.memo.trim(),
    };
  });
}

function buildInitialSplits(
  editingEntry: BookkeepingLedgerEntry | null | undefined,
  availableCategories: readonly BookkeepingCategory[],
): DraftSplitRow[] {
  if (editingEntry?.splits && editingEntry.splits.length > 0) {
    return editingEntry.splits.map((s) => ({
      amountText: formatCentsForInput(Math.abs(s.amountCents)),
      categoryId: s.categoryId,
      eventId: s.eventId ?? "",
      key: s.id,
      memo: s.memo,
    }));
  }
  const firstId = availableCategories[0]?.id ?? "";
  const secondId = availableCategories[1]?.id ?? firstId;
  return [
    { amountText: "", categoryId: firstId, eventId: "", key: makeSplitKey(), memo: "" },
    { amountText: "", categoryId: secondId, eventId: "", key: makeSplitKey(), memo: "" },
  ];
}

function resolveEntryKind(
  mode: EntryDrawerProps["mode"],
  editingEntry: BookkeepingLedgerEntry | null | undefined,
): "income" | "expense" {
  if (mode === "edit" && editingEntry) {
    return editingEntry.entryKind === "income" ? "income" : "expense";
  }
  return mode === "create_income" ? "income" : "expense";
}

function resolveInitialDraft(
  editingEntry: BookkeepingLedgerEntry | null | undefined,
  defaultDate: string,
  availableCategories: readonly BookkeepingCategory[],
) {
  if (editingEntry) {
    return {
      initialAmount: formatCentsForInput(Math.abs(editingEntry.amountCents)),
      initialCategoryId: editingEntry.categoryId ?? "",
      initialDate: editingEntry.entryDate,
      initialEventId: editingEntry.eventId ?? "",
      initialMemo: editingEntry.memo,
      initialPayee: editingEntry.payee,
      initialReferenceNumber: editingEntry.referenceNumber ?? "",
      initialSplitMode: editingEntry.isSplit,
    };
  }
  return {
    initialAmount: "",
    initialCategoryId: availableCategories[0]?.id ?? "",
    initialDate: defaultDate,
    initialEventId: "",
    initialMemo: "",
    initialPayee: "",
    initialReferenceNumber: "",
    initialSplitMode: false,
  };
}

function resolveDrawerContext(props: Omit<EntryDrawerProps, "open">) {
  const { account, categories, defaultDate, editingEntry, mode } = props;
  const activeEntry = mode === "edit" ? (editingEntry ?? null) : null;
  const isEditing = activeEntry !== null;
  const entryKind = resolveEntryKind(mode, activeEntry);
  const isDerived = activeEntry !== null && DERIVED_SOURCES.has(activeEntry.sourceType);
  const isReconciled = activeEntry?.reconciliationId != null;
  const targetAccount = activeEntry?.account ?? account;
  const availableCategories = categories.filter(
    (c) => c.kind === entryKind && (!c.archived || c.id === activeEntry?.categoryId),
  );
  const title = isEditing
    ? "Edit entry"
    : entryKind === "income"
      ? "Add other income"
      : "Add expense";

  return {
    ...resolveInitialDraft(activeEntry, defaultDate, availableCategories),
    availableCategories,
    canSplit: targetAccount === "bank" && !isDerived,
    entryKind,
    isDerived,
    isEditing,
    isReconciled,
    lockCoreFields: isDerived || isReconciled,
    title,
  };
}

function submitEntryForm(params: {
  readonly account: BookkeepingAccount;
  readonly amountText: string;
  readonly categoryId: string;
  readonly editingEntry: BookkeepingLedgerEntry | null | undefined;
  readonly entryDate: string;
  readonly entryKind: "income" | "expense";
  readonly eventId: string;
  readonly isEditing: boolean;
  readonly isSplit: boolean;
  readonly lockCoreFields: boolean;
  readonly memo: string;
  readonly parsedParentCents: number | null;
  readonly payee: string;
  readonly referenceNumber: string;
  readonly splits: readonly DraftSplitRow[];
}): Promise<BookkeepingLedgerEntry> {
  const {
    account,
    amountText,
    categoryId,
    editingEntry,
    entryDate,
    entryKind,
    eventId,
    isEditing,
    isSplit,
    lockCoreFields,
    memo,
    parsedParentCents,
    payee,
    referenceNumber,
    splits,
  } = params;
  if (isEditing && editingEntry) {
    const core =
      !lockCoreFields && parsedParentCents !== null
        ? { amountCents: parsedParentCents, entryDate }
        : {};
    if (isSplit) {
      return updateBookkeepingEntry(editingEntry.id, {
        ...core,
        memo: memo.trim(),
        payee: payee.trim(),
        referenceNumber: referenceNumber.trim(),
        splits: parseSplitRows(splits),
      });
    }
    return updateBookkeepingEntry(editingEntry.id, {
      ...core,
      categoryId: categoryId || null,
      eventId: eventId || null,
      memo: memo.trim(),
      payee: payee.trim(),
      referenceNumber: referenceNumber.trim(),
      ...(editingEntry.isSplit ? { splits: null } : {}),
    });
  }
  const parent = parsePositiveMoneyToCents(amountText);
  if (parent === null || parent <= 0) throw new Error("Enter a valid positive dollar amount.");
  if (isSplit) {
    return createManualBookkeepingEntry({
      account,
      amountCents: parent,
      categoryId: null,
      entryDate,
      entryKind,
      eventId: null,
      memo: memo.trim(),
      payee: payee.trim(),
      referenceNumber: referenceNumber.trim(),
      splits: parseSplitRows(splits),
    });
  }
  if (!categoryId) throw new Error("Choose a Finance Category.");
  return createManualBookkeepingEntry({
    account,
    amountCents: parent,
    categoryId,
    entryDate,
    entryKind,
    eventId: eventId || null,
    memo: memo.trim(),
    payee: payee.trim(),
    referenceNumber: referenceNumber.trim(),
  });
}

function SplitLinesEditor({
  availableCategories,
  events,
  onChange,
  remainingCents,
  splits,
}: {
  readonly availableCategories: readonly BookkeepingCategory[];
  readonly events: readonly BookkeepingEventOption[];
  readonly onChange: (next: DraftSplitRow[]) => void;
  readonly remainingCents: number | null;
  readonly splits: readonly DraftSplitRow[];
}) {
  return (
    <div className="form-stack rounded-md border border-[var(--color-border)] p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium">Split lines</span>
        <span
          aria-live="polite"
          className={
            remainingCents === 0
              ? "text-sm font-medium text-[var(--color-success)]"
              : "text-sm font-medium text-[var(--color-danger)]"
          }
        >
          Remaining: {remainingCents === null ? "—" : formatCents(remainingCents)}
        </span>
      </div>
      {splits.map((row, idx) => (
        <div
          className="form-stack rounded border border-[var(--color-border-subtle)] p-2"
          key={row.key}
        >
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_8rem_auto] sm:items-stretch">
            <label className="field">
              <span className="sr-only">Split line {String(idx + 1)} category</span>
              <select
                onChange={(event) => {
                  const next = [...splits];
                  next[idx] = { ...row, categoryId: event.target.value };
                  onChange(next);
                }}
                required
                value={row.categoryId}
              >
                <option value="">Select category…</option>
                {availableCategories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="sr-only">Split line {String(idx + 1)} amount</span>
              <input
                inputMode="decimal"
                onChange={(event) => {
                  const next = [...splits];
                  next[idx] = { ...row, amountText: event.target.value };
                  onChange(next);
                }}
                placeholder="0.00"
                required
                type="text"
                value={row.amountText}
              />
            </label>
            <button
              aria-label={`Remove split line ${String(idx + 1)}`}
              className="button button--secondary button--control-height"
              disabled={splits.length <= 2}
              onClick={() => {
                onChange(splits.filter((item) => item.key !== row.key));
              }}
              type="button"
            >
              Remove
            </button>
          </div>
          {events.length > 0 ? (
            <label className="field">
              <span className="sr-only">Split line {String(idx + 1)} event</span>
              <select
                onChange={(event) => {
                  const next = [...splits];
                  next[idx] = { ...row, eventId: event.target.value };
                  onChange(next);
                }}
                value={row.eventId}
              >
                <option value="">No event (general)</option>
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.title} ({ev.startsAt.slice(0, 10)})
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
      ))}
      <div>
        <button
          className="button button--secondary button--control-height"
          onClick={() => {
            onChange([
              ...splits,
              {
                amountText:
                  remainingCents !== null && remainingCents > 0
                    ? formatCentsForInput(remainingCents)
                    : "",
                categoryId: availableCategories[0]?.id ?? "",
                eventId: "",
                key: makeSplitKey(),
                memo: "",
              },
            ]);
          }}
          type="button"
        >
          Add split line
        </button>
      </div>
    </div>
  );
}

function EntryDrawerNotices(props: {
  readonly confirmVoid: boolean;
  readonly entryKind: "income" | "expense";
  readonly errorMessage: string | null;
  readonly isDerived: boolean;
  readonly isEditing: boolean;
  readonly isReconciled: boolean;
  readonly onCancelVoid: () => void;
  readonly onConfirmVoid: () => void;
  readonly voidPending: boolean;
}) {
  return (
    <>
      {props.entryKind === "income" && !props.isEditing ? (
        <div className="notice notice--info" role="status">
          <strong>Recording a donation?</strong> Record donor checks, cash, and gifts in{" "}
          <a className="underline" href="/admin/donations">
            Donations
          </a>{" "}
          so donor receipts and thank-you tracking stay up to date.
        </div>
      ) : null}
      {props.isDerived ? (
        <p className="field-help">
          This entry came from a payment record. Date, amount, and void status are locked—update or
          refund the source record if needed. You can still update the category, payee, or memo.
        </p>
      ) : null}
      {props.isReconciled ? (
        <p className="field-help">
          This entry is part of a completed reconciliation. Date, amount, and void status are
          locked. You can still update the category, split allocation (keeping the same total),
          payee, or memo.
        </p>
      ) : null}
      {props.errorMessage ? (
        <div className="notice notice--error" role="alert">
          {props.errorMessage}
        </div>
      ) : null}
      {props.confirmVoid ? (
        <div className="notice notice--error" role="alert">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>Void this entry? It will stop counting toward your running balance.</span>
            <div className="flex items-center gap-2">
              <button
                className="button button--secondary button--control-height"
                onClick={props.onCancelVoid}
                type="button"
              >
                Keep entry
              </button>
              <button
                className="button button--danger button--control-height"
                disabled={props.voidPending}
                onClick={props.onConfirmVoid}
                type="button"
              >
                {props.voidPending ? "Voiding..." : "Confirm void"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

function EntryDrawerFooter(props: {
  readonly canVoid: boolean;
  readonly isEditing: boolean;
  readonly onRequestVoid: () => void;
  readonly saveDisabled: boolean;
  readonly savePending: boolean;
}) {
  return (
    <>
      {props.canVoid ? (
        <button className="button button--danger" onClick={props.onRequestVoid} type="button">
          Void entry
        </button>
      ) : null}
      <DialogClose asChild>
        <button className="button button--secondary" type="button">
          Cancel
        </button>
      </DialogClose>
      <button
        className="button button--primary"
        disabled={props.saveDisabled}
        form="bookkeeping-entry-form"
        type="submit"
      >
        {props.savePending ? "Saving..." : props.isEditing ? "Save changes" : "Save entry"}
      </button>
    </>
  );
}

function EntryDrawerFields(props: {
  readonly amountText: string;
  readonly availableCategories: readonly BookkeepingCategory[];
  readonly canSplit: boolean;
  readonly categoryId: string;
  readonly entryDate: string;
  readonly entryKind: "income" | "expense";
  readonly eventId: string;
  readonly events: readonly BookkeepingEventOption[];
  readonly isSplit: boolean;
  readonly lockCoreFields: boolean;
  readonly memo: string;
  readonly onAmountChange: (value: string) => void;
  readonly onCategoryChange: (value: string) => void;
  readonly onDateChange: (value: string) => void;
  readonly onEventChange: (value: string) => void;
  readonly onMemoChange: (value: string) => void;
  readonly onPayeeChange: (value: string) => void;
  readonly onReferenceChange: (value: string) => void;
  readonly onSplitsChange: (next: DraftSplitRow[]) => void;
  readonly onToggleSplit: () => void;
  readonly payee: string;
  readonly payeeSuggestions: readonly string[];
  readonly referenceNumber: string;
  readonly remainingCents: number | null;
  readonly splits: readonly DraftSplitRow[];
}) {
  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="field">
          <span className="field__label">Date</span>
          <input
            disabled={props.lockCoreFields}
            onChange={(event) => {
              props.onDateChange(event.target.value);
            }}
            required
            type="date"
            value={props.entryDate}
          />
        </label>
        <label className="field">
          <span className="field__label">Amount ($)</span>
          <input
            disabled={props.lockCoreFields}
            inputMode="decimal"
            onChange={(event) => {
              props.onAmountChange(event.target.value);
            }}
            placeholder="0.00"
            required
            type="text"
            value={props.amountText}
          />
        </label>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="field">
          <span className="field__label">
            {props.entryKind === "income" ? "Received from" : "Payee"}
          </span>
          <input
            list={props.payeeSuggestions.length > 0 ? "bookkeeping-payee-suggestions" : undefined}
            maxLength={200}
            onChange={(event) => {
              props.onPayeeChange(event.target.value);
            }}
            placeholder={
              props.entryKind === "income" ? "e.g. Grant foundation" : "e.g. Sheet Music Plus"
            }
            type="text"
            value={props.payee}
          />
          {props.payeeSuggestions.length > 0 ? (
            <datalist id="bookkeeping-payee-suggestions">
              {props.payeeSuggestions.map((suggestion) => (
                <option key={suggestion} value={suggestion} />
              ))}
            </datalist>
          ) : null}
        </label>
        <label className="field">
          <span className="field__label">Check # / Reference (optional)</span>
          <input
            maxLength={64}
            onChange={(event) => {
              props.onReferenceChange(event.target.value);
            }}
            placeholder="e.g. 1283"
            type="text"
            value={props.referenceNumber}
          />
        </label>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-2">
        {!props.isSplit ? (
          <label className="field min-w-0 flex-1">
            <span className="field__label">Category</span>
            <select
              onChange={(event) => {
                props.onCategoryChange(event.target.value);
              }}
              required
              value={props.categoryId}
            >
              <option value="">Select a category…</option>
              {props.availableCategories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                  {cat.archived ? " (Archived)" : ""}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <div className="field__label">Split across categories</div>
        )}
        {props.canSplit ? (
          <button
            className="button button--secondary button--control-height"
            onClick={props.onToggleSplit}
            type="button"
          >
            {props.isSplit ? "Use single category" : "Split"}
          </button>
        ) : null}
      </div>
      {!props.isSplit && props.events.length > 0 ? (
        <label className="field">
          <span className="field__label">Concert / Event (optional)</span>
          <select
            onChange={(event) => {
              props.onEventChange(event.target.value);
            }}
            value={props.eventId}
          >
            <option value="">None (general / organization-wide)</option>
            {props.events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.title} ({ev.startsAt.slice(0, 10)})
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {props.isSplit ? (
        <SplitLinesEditor
          availableCategories={props.availableCategories}
          events={props.events}
          onChange={props.onSplitsChange}
          remainingCents={props.remainingCents}
          splits={props.splits}
        />
      ) : null}
      <label className="field">
        <span className="field__label">Memo (optional)</span>
        <textarea
          maxLength={500}
          onChange={(event) => {
            props.onMemoChange(event.target.value);
          }}
          rows={2}
          value={props.memo}
        />
      </label>
    </>
  );
}

function isEntryDraftDirty(
  current: {
    readonly amountText: string;
    readonly categoryId: string;
    readonly entryDate: string;
    readonly eventId: string;
    readonly isSplit: boolean;
    readonly memo: string;
    readonly payee: string;
    readonly referenceNumber: string;
  },
  initial: {
    readonly initialAmount: string;
    readonly initialCategoryId: string;
    readonly initialDate: string;
    readonly initialEventId: string;
    readonly initialMemo: string;
    readonly initialPayee: string;
    readonly initialReferenceNumber: string;
    readonly initialSplitMode: boolean;
  },
): boolean {
  return (
    current.entryDate !== initial.initialDate ||
    current.amountText !== initial.initialAmount ||
    current.payee !== initial.initialPayee ||
    current.referenceNumber !== initial.initialReferenceNumber ||
    current.eventId !== initial.initialEventId ||
    current.memo !== initial.initialMemo ||
    current.categoryId !== initial.initialCategoryId ||
    current.isSplit !== initial.initialSplitMode
  );
}

function EntryDrawerForm(props: Omit<EntryDrawerProps, "open">) {
  const { account, editingEntry, onClose } = props;
  const queryClient = useQueryClient();
  const ctx = resolveDrawerContext(props);

  const [entryDate, setEntryDate] = useState(ctx.initialDate);
  const [amountText, setAmountText] = useState(ctx.initialAmount);
  const [payee, setPayee] = useState(ctx.initialPayee);
  const [referenceNumber, setReferenceNumber] = useState(ctx.initialReferenceNumber);
  const [eventId, setEventId] = useState(ctx.initialEventId);
  const [memo, setMemo] = useState(ctx.initialMemo);
  const [categoryId, setCategoryId] = useState(ctx.initialCategoryId);
  const [isSplit, setIsSplit] = useState(ctx.initialSplitMode);
  const [splits, setSplits] = useState<DraftSplitRow[]>(() =>
    buildInitialSplits(editingEntry, ctx.availableCategories),
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmVoid, setConfirmVoid] = useState(false);

  const parsedParentCents = parseOptionalPositiveCents(amountText);
  const remainingCents = useMemo(() => {
    if (!isSplit || parsedParentCents === null) return null;
    return splitRemainingCents(
      parsedParentCents,
      splits.map((row) => ({ amountCents: parseOptionalPositiveCents(row.amountText) ?? 0 })),
    );
  }, [isSplit, parsedParentCents, splits]);

  const dirty = isEntryDraftDirty(
    { amountText, categoryId, entryDate, eventId, isSplit, memo, payee, referenceNumber },
    ctx,
  );

  const invalidateRegister = async () => {
    await queryClient.invalidateQueries({ queryKey: ["organization", "bookkeeping", "register"] });
    await queryClient.invalidateQueries({ queryKey: ["organization", "bookkeeping", "reports"] });
    await queryClient.invalidateQueries({ queryKey: queryKeys.organization.bookkeepingBackfill });
  };

  const handleError = (error: unknown, fallback: string) => {
    setErrorMessage(
      error instanceof AuthApiError || error instanceof Error ? error.message : fallback,
    );
  };

  const saveMutation = useMutation({
    mutationFn: () =>
      submitEntryForm({
        account,
        amountText,
        categoryId,
        editingEntry,
        entryDate,
        entryKind: ctx.entryKind,
        eventId,
        isEditing: ctx.isEditing,
        isSplit,
        lockCoreFields: ctx.lockCoreFields,
        memo,
        parsedParentCents,
        payee,
        referenceNumber,
        splits,
      }),
    onError: (error: unknown) => {
      handleError(error, "Unable to save ledger entry.");
    },
    onSuccess: async () => {
      await invalidateRegister();
      onClose();
    },
  });

  const voidMutation = useMutation({
    mutationFn: () => {
      if (!editingEntry) throw new Error("No entry selected.");
      return voidBookkeepingEntry(editingEntry.id);
    },
    onError: (error: unknown) => {
      handleError(error, "Unable to void ledger entry.");
    },
    onSuccess: async () => {
      await invalidateRegister();
      onClose();
    },
  });

  const splitInvalid =
    isSplit && (splits.length < 2 || remainingCents !== 0 || splits.some((s) => !s.categoryId));
  const canVoid =
    ctx.isEditing && !ctx.lockCoreFields && editingEntry?.status === "active" && !confirmVoid;

  return (
    <Dialog
      dirty={dirty}
      footer={
        <EntryDrawerFooter
          canVoid={canVoid}
          isEditing={ctx.isEditing}
          onRequestVoid={() => {
            setConfirmVoid(true);
          }}
          saveDisabled={saveMutation.isPending || splitInvalid || parsedParentCents === null}
          savePending={saveMutation.isPending}
        />
      }
      onClose={() => {
        if (!saveMutation.isPending && !voidMutation.isPending) onClose();
      }}
      open
      title={ctx.title}
    >
      <form
        className="form-stack"
        id="bookkeeping-entry-form"
        onSubmit={(event) => {
          event.preventDefault();
          setErrorMessage(null);
          saveMutation.mutate();
        }}
      >
        <EntryDrawerNotices
          confirmVoid={confirmVoid}
          entryKind={ctx.entryKind}
          errorMessage={errorMessage}
          isDerived={ctx.isDerived}
          isEditing={ctx.isEditing}
          isReconciled={ctx.isReconciled}
          onCancelVoid={() => {
            setConfirmVoid(false);
          }}
          onConfirmVoid={() => {
            voidMutation.mutate();
          }}
          voidPending={voidMutation.isPending}
        />
        <EntryDrawerFields
          amountText={amountText}
          availableCategories={ctx.availableCategories}
          canSplit={ctx.canSplit}
          categoryId={categoryId}
          entryDate={entryDate}
          entryKind={ctx.entryKind}
          eventId={eventId}
          events={props.events ?? []}
          isSplit={isSplit}
          lockCoreFields={ctx.lockCoreFields}
          memo={memo}
          onAmountChange={setAmountText}
          onCategoryChange={setCategoryId}
          onDateChange={setEntryDate}
          onEventChange={setEventId}
          onMemoChange={setMemo}
          onPayeeChange={setPayee}
          onReferenceChange={setReferenceNumber}
          onSplitsChange={setSplits}
          onToggleSplit={() => {
            setIsSplit((prev) => !prev);
          }}
          payee={payee}
          payeeSuggestions={props.payeeSuggestions ?? []}
          referenceNumber={referenceNumber}
          remainingCents={remainingCents}
          splits={splits}
        />
      </form>
    </Dialog>
  );
}

export function EntryDrawer(props: EntryDrawerProps) {
  if (!props.open) return null;
  return <EntryDrawerForm {...props} key={props.editingEntry?.id ?? props.mode} />;
}
