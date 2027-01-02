import type {
  BookkeepingAccount,
  BookkeepingCategory,
  BookkeepingEventOption,
  BookkeepingLedgerEntry,
} from "@choir/contracts";
import { formatCents, parsePositiveMoneyToCents, splitRemainingCents } from "@choir/domain";
import { Autocomplete, Dialog, DialogClose, type AutocompleteOption } from "@choir/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import {
  createManualBookkeepingEntry,
  updateBookkeepingEntry,
  voidBookkeepingEntry,
} from "../../api/bookkeeping";
import { AuthApiError } from "../../api/client";
import { queryKeys } from "../../api/queryKeys";
import { bookkeepingSourceLink } from "./sourceLinks";

const DERIVED_SOURCES = new Set(["ticket", "bundle", "donation", "dues", "dispute"]);

interface DraftSplitRow {
  amountText: string;
  categoryId: string;
  eventId: string;
  key: string;
  memo: string;
  seriesId: string;
}

interface SeriesOption {
  readonly id: string;
  readonly name: string;
}

function collectSeriesOptions(
  events: readonly BookkeepingEventOption[],
  preserved?: { readonly id: string; readonly name: string | null | undefined } | null,
): SeriesOption[] {
  const byId = new Map<string, string>();
  for (const ev of events) {
    if (ev.seriesId && ev.seriesName && !byId.has(ev.seriesId)) {
      byId.set(ev.seriesId, ev.seriesName);
    }
  }
  if (preserved?.id && !byId.has(preserved.id)) {
    byId.set(preserved.id, preserved.name ?? "Assigned concert series");
  }
  return [...byId.entries()]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function encodeEventOrSeriesValue(eventId: string, seriesId: string): string {
  if (seriesId) return `series:${seriesId}`;
  if (eventId) return `event:${eventId}`;
  return "";
}

interface EventOrSeriesChoice extends AutocompleteOption {
  readonly date?: string;
  readonly eventId: string;
  readonly kind: "event" | "none" | "series";
  readonly searchText: string;
  readonly seriesId: string;
  readonly title: string;
}

function buildEventOrSeriesChoices(
  events: readonly BookkeepingEventOption[],
  preservedSeries?: { readonly id: string; readonly name: string | null | undefined } | null,
): EventOrSeriesChoice[] {
  const seriesOptions = collectSeriesOptions(events, preservedSeries);
  const choices: EventOrSeriesChoice[] = [
    {
      eventId: "",
      id: "",
      kind: "none",
      label: "",
      searchText: "none general organization-wide",
      seriesId: "",
      title: "None (general / organization-wide)",
    },
  ];
  for (const series of seriesOptions) {
    choices.push({
      eventId: "",
      id: `series:${series.id}`,
      kind: "series",
      label: series.name,
      searchText: `${series.name} series`.toLowerCase(),
      seriesId: series.id,
      title: series.name,
    });
  }
  for (const ev of events) {
    const date = ev.startsAt.slice(0, 10);
    choices.push({
      date,
      eventId: ev.id,
      id: `event:${ev.id}`,
      kind: "event",
      label: `${ev.title} (${date})`,
      searchText: `${ev.title} ${date} ${ev.seriesName ?? ""} event`.toLowerCase(),
      seriesId: "",
      title: ev.title,
    });
  }
  return choices;
}

function filterEventOrSeriesChoices(
  choices: readonly EventOrSeriesChoice[],
  query: string,
): EventOrSeriesChoice[] {
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token.length > 0);
  if (tokens.length === 0) return [...choices];
  return choices.filter(
    (choice) =>
      choice.kind !== "none" && tokens.every((token) => choice.searchText.includes(token)),
  );
}

function EventOrSeriesPicker({
  ariaLabel,
  eventId,
  events,
  onChange,
  placeholder = "Search concert series or event…",
  seriesId,
  seriesName,
}: {
  readonly ariaLabel?: string | undefined;
  readonly eventId: string;
  readonly events: readonly BookkeepingEventOption[];
  readonly onChange: (next: { readonly eventId: string; readonly seriesId: string }) => void;
  readonly placeholder?: string | undefined;
  readonly seriesId: string;
  readonly seriesName?: string | null | undefined;
}) {
  const [searchText, setSearchText] = useState<string | null>(null);
  const preservedSeries = useMemo(
    () => (seriesId ? { id: seriesId, name: seriesName } : null),
    [seriesId, seriesName],
  );
  const allChoices = useMemo(
    () => buildEventOrSeriesChoices(events, preservedSeries),
    [events, preservedSeries],
  );
  const choiceById = useMemo(
    () => new Map(allChoices.map((choice) => [choice.id, choice])),
    [allChoices],
  );
  const selectedKey = encodeEventOrSeriesValue(eventId, seriesId);
  const selectedLabel = selectedKey ? (choiceById.get(selectedKey)?.label ?? "") : "";
  const inputValue = searchText ?? selectedLabel;
  const filteredChoices = useMemo(
    () =>
      searchText === null || searchText === selectedLabel
        ? allChoices
        : filterEventOrSeriesChoices(allChoices, searchText),
    [allChoices, searchText, selectedLabel],
  );

  return (
    <Autocomplete
      {...(ariaLabel ? { ariaLabel } : {})}
      onBlur={() => {
        setSearchText(null);
      }}
      onSelect={(option) => {
        const choice = choiceById.get(option.id);
        setSearchText(null);
        if (!choice) return;
        onChange({ eventId: choice.eventId, seriesId: choice.seriesId });
      }}
      onValueChange={(next) => {
        setSearchText(next);
        if (next.trim() === "") {
          onChange({ eventId: "", seriesId: "" });
        }
      }}
      openOnFocus
      options={filteredChoices}
      placeholder={placeholder}
      renderOption={(option) => {
        const choice = choiceById.get(option.id);
        if (!choice) return option.label;
        if (choice.kind === "none") {
          return <span className="autocomplete__option-meta">{choice.title}</span>;
        }
        return (
          <>
            <span>{choice.title}</span>{" "}
            {choice.date ? (
              <>
                <span className="autocomplete__option-meta">({choice.date})</span>{" "}
              </>
            ) : null}
            <span className="autocomplete__badge">
              {choice.kind === "series" ? "Series" : "Event"}
            </span>
          </>
        );
      }}
      value={inputValue}
    />
  );
}

export interface EntryDrawerProps {
  readonly account: BookkeepingAccount;
  readonly backToDeposit?: {
    readonly label: string;
    readonly onBack: () => void;
  } | null;
  readonly categories: readonly BookkeepingCategory[];
  readonly defaultDate: string;
  readonly editingEntry?: BookkeepingLedgerEntry | null;
  readonly events?: readonly BookkeepingEventOption[];
  readonly eventsError?: boolean;
  readonly eventsLoading?: boolean;
  readonly mode: "create_expense" | "create_income" | "edit";
  readonly onClose: () => void;
  readonly onRetryEvents?: () => void;
  readonly onSaved?: () => void;
  readonly open: boolean;
  readonly payeeSuggestions?: readonly string[];
}

function makeSplitKey(): string {
  return `split-${Math.random().toString(36).slice(2, 10)}`;
}

function formatCentsForGroupedInput(cents: number): string {
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100).toLocaleString("en-US");
  const remainder = String(abs % 100).padStart(2, "0");
  return `${cents < 0 ? "-" : ""}${dollars}.${remainder}`;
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
      eventId: row.seriesId ? null : row.eventId || null,
      memo: row.memo.trim(),
      seriesId: row.seriesId || null,
    };
  });
}

function buildInitialSplits(
  editingEntry: BookkeepingLedgerEntry | null | undefined,
  availableCategories: readonly BookkeepingCategory[],
): DraftSplitRow[] {
  if (editingEntry?.splits && editingEntry.splits.length > 0) {
    return editingEntry.splits.map((s) => ({
      amountText: formatCentsForGroupedInput(Math.abs(s.amountCents)),
      categoryId: s.categoryId,
      eventId: s.eventId ?? "",
      key: s.id,
      memo: s.memo,
      seriesId: s.seriesId ?? "",
    }));
  }
  const firstId = availableCategories[0]?.id ?? "";
  const secondId = availableCategories[1]?.id ?? firstId;
  return [
    {
      amountText: "",
      categoryId: firstId,
      eventId: "",
      key: makeSplitKey(),
      memo: "",
      seriesId: "",
    },
    {
      amountText: "",
      categoryId: secondId,
      eventId: "",
      key: makeSplitKey(),
      memo: "",
      seriesId: "",
    },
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
      initialAmount: formatCentsForGroupedInput(Math.abs(editingEntry.amountCents)),
      initialCategoryId: editingEntry.categoryId ?? "",
      initialDate: editingEntry.entryDate,
      initialEventId: editingEntry.eventId ?? "",
      initialMemo: editingEntry.memo,
      initialPayee: editingEntry.payee,
      initialReferenceNumber: editingEntry.referenceNumber ?? "",
      initialSeriesId: editingEntry.seriesId ?? "",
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
    initialSeriesId: "",
    initialSplitMode: false,
  };
}

function resolveDrawerTitle(isEditing: boolean, entryKind: "income" | "expense"): string {
  if (isEditing) return "Edit entry";
  return entryKind === "income" ? "Add other income" : "Add expense";
}

function isTransferOrDepositEntry(entry: BookkeepingLedgerEntry | null): boolean {
  return entry?.entryKind === "transfer" || entry?.entryKind === "deposit";
}

function resolveDrawerContext(props: Omit<EntryDrawerProps, "open">) {
  const { account, categories, defaultDate, editingEntry, mode } = props;
  const activeEntry = mode === "edit" ? (editingEntry ?? null) : null;
  const isEditing = activeEntry !== null;
  const entryKind = resolveEntryKind(mode, activeEntry);
  const isDerived = activeEntry !== null && DERIVED_SOURCES.has(activeEntry.sourceType);
  const isTransferOrDeposit = isTransferOrDepositEntry(activeEntry);
  const isReconciled = activeEntry?.reconciliationId != null;
  const targetAccount = activeEntry?.account ?? account;
  const availableCategories = categories.filter(
    (c) => c.kind === entryKind && (!c.archived || c.id === activeEntry?.categoryId),
  );
  const lockCoreFields = isDerived || isReconciled || isTransferOrDeposit;

  return {
    ...resolveInitialDraft(activeEntry, defaultDate, availableCategories),
    availableCategories,
    canSplit: targetAccount === "bank" && !isDerived && !isTransferOrDeposit,
    entryKind,
    isDerived,
    isEditing,
    isReconciled,
    isTransferOrDeposit,
    lockCoreFields,
    title: resolveDrawerTitle(isEditing, entryKind),
  };
}

interface EntryFormSubmitParams {
  readonly account: BookkeepingAccount;
  readonly amountText: string;
  readonly categoryId: string;
  readonly editingEntry: BookkeepingLedgerEntry | null | undefined;
  readonly entryDate: string;
  readonly entryKind: "income" | "expense";
  readonly eventId: string;
  readonly isEditing: boolean;
  readonly isSplit: boolean;
  readonly isTransferOrDeposit: boolean;
  readonly lockCoreFields: boolean;
  readonly memo: string;
  readonly parsedParentCents: number | null;
  readonly payee: string;
  readonly referenceNumber: string;
  readonly seriesId: string;
  readonly splits: readonly DraftSplitRow[];
}

function submitExistingEntry(
  editingEntry: BookkeepingLedgerEntry,
  params: EntryFormSubmitParams,
  resolvedSeriesId: string | null,
  resolvedEventId: string | null,
): Promise<BookkeepingLedgerEntry> {
  const sharedMeta = {
    memo: params.memo.trim(),
    payee: params.payee.trim(),
    referenceNumber: params.referenceNumber.trim(),
  };
  if (isTransferOrDepositEntry(editingEntry)) {
    return updateBookkeepingEntry(editingEntry.id, sharedMeta);
  }
  const core =
    !params.lockCoreFields && params.parsedParentCents !== null
      ? { amountCents: params.parsedParentCents, entryDate: params.entryDate }
      : {};
  if (params.isSplit) {
    return updateBookkeepingEntry(editingEntry.id, {
      ...core,
      ...sharedMeta,
      splits: parseSplitRows(params.splits),
    });
  }
  return updateBookkeepingEntry(editingEntry.id, {
    ...core,
    ...sharedMeta,
    categoryId: params.categoryId || null,
    eventId: resolvedEventId,
    seriesId: resolvedSeriesId,
    ...(editingEntry.isSplit ? { splits: null } : {}),
  });
}

function submitEntryForm(params: EntryFormSubmitParams): Promise<BookkeepingLedgerEntry> {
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
    memo,
    payee,
    referenceNumber,
    seriesId,
    splits,
  } = params;
  const resolvedSeriesId = seriesId || null;
  const resolvedEventId = resolvedSeriesId ? null : eventId || null;
  if (isEditing && editingEntry) {
    return submitExistingEntry(editingEntry, params, resolvedSeriesId, resolvedEventId);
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
      seriesId: null,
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
    eventId: resolvedEventId,
    memo: memo.trim(),
    payee: payee.trim(),
    referenceNumber: referenceNumber.trim(),
    seriesId: resolvedSeriesId,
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
        <span className="field__label--required text-sm font-medium">Split lines</span>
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
                onBlur={(event) => {
                  const cents = parseOptionalPositiveCents(event.target.value);
                  if (cents !== null) {
                    const next = [...splits];
                    next[idx] = { ...row, amountText: formatCentsForGroupedInput(cents) };
                    onChange(next);
                  }
                }}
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
          {events.length > 0 || row.seriesId ? (
            <div className="field">
              <EventOrSeriesPicker
                ariaLabel={`Split line ${String(idx + 1)} concert series or event`}
                eventId={row.eventId}
                events={events}
                onChange={(nextAssignment) => {
                  const next = [...splits];
                  next[idx] = {
                    ...row,
                    eventId: nextAssignment.eventId,
                    seriesId: nextAssignment.seriesId,
                  };
                  onChange(next);
                }}
                placeholder="Search series or event (optional)…"
                seriesId={row.seriesId}
              />
            </div>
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
                    ? formatCentsForGroupedInput(remainingCents)
                    : "",
                categoryId: availableCategories[0]?.id ?? "",
                eventId: "",
                key: makeSplitKey(),
                memo: "",
                seriesId: "",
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
  readonly onVoidReasonChange: (value: string) => void;
  readonly sourceLink: { readonly href: string; readonly label: string } | null;
  readonly voidPending: boolean;
  readonly voidReason: string;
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
          refund the source record{" "}
          {props.sourceLink ? (
            <>
              in{" "}
              <a className="underline" href={props.sourceLink.href}>
                {props.sourceLink.label}
              </a>{" "}
            </>
          ) : null}
          if needed. You can still update the category, payee, or memo.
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
          <div className="form-stack">
            <span>Void this entry? It will stop counting toward your running balance.</span>
            <label className="field">
              <span className="field__label">Reason for void (optional)</span>
              <textarea
                disabled={props.voidPending}
                maxLength={500}
                onChange={(event) => {
                  props.onVoidReasonChange(event.target.value);
                }}
                placeholder="e.g. Duplicate entry, check canceled"
                rows={2}
                value={props.voidReason}
              />
            </label>
            <div className="flex flex-wrap items-center justify-end gap-2">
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

function EntryEventOrSeriesField(props: {
  readonly eventId: string;
  readonly events: readonly BookkeepingEventOption[];
  readonly eventsError: boolean;
  readonly eventsLoading: boolean;
  readonly hasSeriesOptions: boolean;
  readonly onChange: (next: { readonly eventId: string; readonly seriesId: string }) => void;
  readonly onRetryEvents?: (() => void) | undefined;
  readonly seriesId: string;
  readonly seriesName?: string | null | undefined;
}) {
  if (props.events.length > 0 || props.hasSeriesOptions) {
    return (
      <label className="field">
        <span className="field__label">Concert series / Event (optional)</span>
        <EventOrSeriesPicker
          eventId={props.eventId}
          events={props.events}
          onChange={props.onChange}
          seriesId={props.seriesId}
          seriesName={props.seriesName}
        />
      </label>
    );
  }
  if (props.eventsError) {
    return (
      <div className="field">
        <span className="field__label">Concert series / Event (optional)</span>
        <div
          className="notice notice--error flex flex-wrap items-center justify-between gap-2"
          role="alert"
        >
          <span>Couldn&apos;t load concert series or events.</span>
          {props.onRetryEvents ? (
            <button
              className="button button--secondary button--control-height"
              onClick={props.onRetryEvents}
              type="button"
            >
              Retry
            </button>
          ) : null}
        </div>
      </div>
    );
  }
  if (props.eventsLoading) {
    return (
      <div className="field">
        <span className="field__label">Concert series / Event (optional)</span>
        <p className="field-help" role="status">
          Loading concert series and events…
        </p>
      </div>
    );
  }
  return null;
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
  readonly eventsError: boolean;
  readonly eventsLoading: boolean;
  readonly isSplit: boolean;
  readonly isTransferOrDeposit: boolean;
  readonly lockCoreFields: boolean;
  readonly memo: string;
  readonly onAmountChange: (value: string) => void;
  readonly onCategoryChange: (value: string) => void;
  readonly onDateChange: (value: string) => void;
  readonly onEventOrSeriesChange: (next: {
    readonly eventId: string;
    readonly seriesId: string;
  }) => void;
  readonly onMemoChange: (value: string) => void;
  readonly onPayeeChange: (value: string) => void;
  readonly onReferenceChange: (value: string) => void;
  readonly onRetryEvents?: (() => void) | undefined;
  readonly onSplitsChange: (next: DraftSplitRow[]) => void;
  readonly onToggleSplit: () => void;
  readonly payee: string;
  readonly payeeSuggestions: readonly string[];
  readonly referenceNumber: string;
  readonly remainingCents: number | null;
  readonly seriesId: string;
  readonly seriesName?: string | null;
  readonly splits: readonly DraftSplitRow[];
}) {
  const seriesOptions = collectSeriesOptions(
    props.events,
    props.seriesId ? { id: props.seriesId, name: props.seriesName } : null,
  );
  return (
    <>
      <p className="field-help">
        Fields marked{" "}
        <span aria-hidden="true" className="field__required">
          *
        </span>{" "}
        are required.
      </p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="field">
          <span className="field__label field__label--required">Date</span>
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
          <span className="field__label field__label--required">Amount ($)</span>
          <input
            disabled={props.lockCoreFields}
            inputMode="decimal"
            onBlur={(event) => {
              const cents = parseOptionalPositiveCents(event.target.value);
              if (cents !== null) {
                props.onAmountChange(formatCentsForGroupedInput(cents));
              }
            }}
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
          <span
            className={
              props.entryKind === "income" ? "field__label" : "field__label field__label--required"
            }
          >
            {props.entryKind === "income" ? "Received from (optional)" : "Payee"}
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
            required={props.entryKind === "expense"}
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
        {props.isTransferOrDeposit ? null : !props.isSplit ? (
          <label className="field min-w-0 flex-1">
            <span className="field__label field__label--required">Category</span>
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
      {!props.isSplit && !props.isTransferOrDeposit ? (
        <EntryEventOrSeriesField
          eventId={props.eventId}
          events={props.events}
          eventsError={props.eventsError}
          eventsLoading={props.eventsLoading}
          hasSeriesOptions={seriesOptions.length > 0}
          onChange={props.onEventOrSeriesChange}
          onRetryEvents={props.onRetryEvents}
          seriesId={props.seriesId}
          seriesName={props.seriesName}
        />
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
    readonly seriesId: string;
  },
  initial: {
    readonly initialAmount: string;
    readonly initialCategoryId: string;
    readonly initialDate: string;
    readonly initialEventId: string;
    readonly initialMemo: string;
    readonly initialPayee: string;
    readonly initialReferenceNumber: string;
    readonly initialSeriesId: string;
    readonly initialSplitMode: boolean;
  },
): boolean {
  return (
    current.entryDate !== initial.initialDate ||
    current.amountText !== initial.initialAmount ||
    current.payee !== initial.initialPayee ||
    current.referenceNumber !== initial.initialReferenceNumber ||
    current.eventId !== initial.initialEventId ||
    current.seriesId !== initial.initialSeriesId ||
    current.memo !== initial.initialMemo ||
    current.categoryId !== initial.initialCategoryId ||
    current.isSplit !== initial.initialSplitMode
  );
}

function formatAuditActor(name: string | null | undefined, actorId: string): string {
  const trimmedName = name?.trim();
  if (trimmedName) return trimmedName;
  const trimmedId = actorId.trim();
  if (!trimmedId || trimmedId === "system" || trimmedId.startsWith("system:")) {
    return "System";
  }
  return "Team member";
}

function formatAuditTimestamp(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(parsed);
}

function EntryAuditMetadata({
  entry,
  isEditing,
}: {
  readonly entry: BookkeepingLedgerEntry | null | undefined;
  readonly isEditing: boolean;
}) {
  if (!isEditing || !entry) return null;
  const showUpdated = entry.updatedAt !== entry.createdAt || entry.updatedBy !== entry.createdBy;
  const trimmedVoidReason = entry.voidReason?.trim() ?? "";
  return (
    <dl
      aria-label="Entry details"
      className="rounded border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] p-3 text-xs text-[var(--color-text-muted)]"
      style={{ display: "grid", gap: "var(--spacing-3xs)", margin: 0 }}
    >
      <div className="flex flex-wrap justify-between gap-2">
        <dt className="font-medium">Created</dt>
        <dd style={{ margin: 0 }}>
          {formatAuditActor(entry.createdByName, entry.createdBy)} ·{" "}
          {formatAuditTimestamp(entry.createdAt)}
        </dd>
      </div>
      {showUpdated ? (
        <div className="flex flex-wrap justify-between gap-2">
          <dt className="font-medium">Last updated</dt>
          <dd style={{ margin: 0 }}>
            {formatAuditActor(entry.updatedByName, entry.updatedBy)} ·{" "}
            {formatAuditTimestamp(entry.updatedAt)}
          </dd>
        </div>
      ) : null}
      {entry.status === "voided" && trimmedVoidReason ? (
        <div className="flex flex-wrap justify-between gap-2">
          <dt className="font-medium">Void reason</dt>
          <dd style={{ margin: 0 }}>{trimmedVoidReason}</dd>
        </div>
      ) : null}
    </dl>
  );
}

function isEntrySaveDisabled(input: {
  readonly entryKind: "income" | "expense";
  readonly isSplit: boolean;
  readonly parsedParentCents: number | null;
  readonly payee: string;
  readonly remainingCents: number | null;
  readonly savePending: boolean;
  readonly splits: readonly DraftSplitRow[];
}): boolean {
  const splitInvalid =
    input.isSplit &&
    (input.splits.length < 2 ||
      input.remainingCents !== 0 ||
      input.splits.some((s) => !s.categoryId));
  const payeeMissing = input.entryKind === "expense" && input.payee.trim().length === 0;
  return input.savePending || splitInvalid || input.parsedParentCents === null || payeeMissing;
}

function EntryDrawerBackBar({
  backToDeposit,
  showDepositedReceiptNote,
}: {
  readonly backToDeposit: EntryDrawerProps["backToDeposit"];
  readonly showDepositedReceiptNote: boolean;
}) {
  return (
    <>
      {backToDeposit ? (
        <div className="entry-drawer__back-bar">
          <button
            className="inline-link-button text-sm"
            onClick={backToDeposit.onBack}
            type="button"
          >
            ← Back to {backToDeposit.label}
          </button>
        </div>
      ) : null}
      {showDepositedReceiptNote ? (
        <p className="field-help">
          This receipt is included in a bank deposit. Undo the deposit before changing its amount.
        </p>
      ) : null}
    </>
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
  const [seriesId, setSeriesId] = useState(ctx.initialSeriesId);
  const [memo, setMemo] = useState(ctx.initialMemo);
  const [categoryId, setCategoryId] = useState(ctx.initialCategoryId);
  const [isSplit, setIsSplit] = useState(ctx.initialSplitMode);
  const [splits, setSplits] = useState<DraftSplitRow[]>(() =>
    buildInitialSplits(editingEntry, ctx.availableCategories),
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmVoid, setConfirmVoid] = useState(false);
  const [voidReason, setVoidReason] = useState("");

  const parsedParentCents = parseOptionalPositiveCents(amountText);
  const remainingCents = useMemo(() => {
    if (!isSplit || parsedParentCents === null) return null;
    return splitRemainingCents(
      parsedParentCents,
      splits.map((row) => ({ amountCents: parseOptionalPositiveCents(row.amountText) ?? 0 })),
    );
  }, [isSplit, parsedParentCents, splits]);

  const dirty = isEntryDraftDirty(
    {
      amountText,
      categoryId,
      entryDate,
      eventId,
      isSplit,
      memo,
      payee,
      referenceNumber,
      seriesId,
    },
    ctx,
  );

  const invalidateRegister = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["organization", "bookkeeping", "register"] }),
      queryClient.invalidateQueries({ queryKey: ["organization", "bookkeeping", "deposits"] }),
      queryClient.invalidateQueries({ queryKey: ["organization", "bookkeeping", "reports"] }),
      queryClient.invalidateQueries({ queryKey: queryKeys.organization.bookkeepingBackfill }),
      queryClient.invalidateQueries({ queryKey: queryKeys.organization.bookkeepingStatus }),
      queryClient.invalidateQueries({
        queryKey: queryKeys.organization.bookkeepingReconciliations,
      }),
      queryClient.invalidateQueries({ queryKey: queryKeys.organization.bookkeepingOpenReceipts }),
    ]);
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
        isTransferOrDeposit: ctx.isTransferOrDeposit,
        lockCoreFields: ctx.lockCoreFields,
        memo,
        parsedParentCents,
        payee,
        referenceNumber,
        seriesId,
        splits,
      }),
    onError: (error: unknown) => {
      handleError(error, "Unable to save ledger entry.");
    },
    onSuccess: async () => {
      await invalidateRegister();
      (props.onSaved ?? onClose)();
    },
  });

  const voidMutation = useMutation({
    mutationFn: () => {
      if (!editingEntry) throw new Error("No entry selected.");
      return voidBookkeepingEntry(editingEntry.id, voidReason);
    },
    onError: (error: unknown) => {
      handleError(error, "Unable to void ledger entry.");
    },
    onSuccess: async () => {
      await invalidateRegister();
      (props.onSaved ?? onClose)();
    },
  });

  const saveDisabled = isEntrySaveDisabled({
    entryKind: ctx.entryKind,
    isSplit,
    parsedParentCents,
    payee,
    remainingCents,
    savePending: saveMutation.isPending,
    splits,
  });
  const canVoid =
    ctx.isEditing && !ctx.lockCoreFields && editingEntry?.status === "active" && !confirmVoid;

  const showDepositedReceiptNote =
    ctx.isEditing &&
    editingEntry?.account === "undeposited_funds" &&
    editingEntry.depositId !== null;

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
          saveDisabled={saveDisabled}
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
        <EntryDrawerBackBar
          backToDeposit={props.backToDeposit}
          showDepositedReceiptNote={showDepositedReceiptNote}
        />
        <EntryDrawerNotices
          confirmVoid={confirmVoid}
          entryKind={ctx.entryKind}
          errorMessage={errorMessage}
          isDerived={ctx.isDerived}
          isEditing={ctx.isEditing}
          isReconciled={ctx.isReconciled}
          onCancelVoid={() => {
            setConfirmVoid(false);
            setVoidReason("");
          }}
          onConfirmVoid={() => {
            voidMutation.mutate();
          }}
          onVoidReasonChange={setVoidReason}
          sourceLink={editingEntry ? bookkeepingSourceLink(editingEntry) : null}
          voidPending={voidMutation.isPending}
          voidReason={voidReason}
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
          eventsError={props.eventsError ?? false}
          eventsLoading={props.eventsLoading ?? false}
          isSplit={isSplit}
          isTransferOrDeposit={ctx.isTransferOrDeposit}
          lockCoreFields={ctx.lockCoreFields}
          memo={memo}
          onAmountChange={setAmountText}
          onCategoryChange={setCategoryId}
          onDateChange={setEntryDate}
          onEventOrSeriesChange={(next) => {
            setEventId(next.eventId);
            setSeriesId(next.seriesId);
          }}
          onMemoChange={setMemo}
          onPayeeChange={setPayee}
          onReferenceChange={setReferenceNumber}
          onRetryEvents={props.onRetryEvents}
          onSplitsChange={setSplits}
          onToggleSplit={() => {
            setIsSplit((prev) => !prev);
          }}
          payee={payee}
          payeeSuggestions={props.payeeSuggestions ?? []}
          referenceNumber={referenceNumber}
          remainingCents={remainingCents}
          seriesId={seriesId}
          seriesName={editingEntry?.seriesName ?? null}
          splits={splits}
        />
        <EntryAuditMetadata entry={editingEntry} isEditing={ctx.isEditing} />
      </form>
    </Dialog>
  );
}

export function EntryDrawer(props: EntryDrawerProps) {
  if (!props.open) return null;
  return <EntryDrawerForm {...props} key={props.editingEntry?.id ?? props.mode} />;
}
