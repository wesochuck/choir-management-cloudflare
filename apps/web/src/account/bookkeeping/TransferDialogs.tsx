import { SOURCE_TYPE_LABELS, type BookkeepingOpenReceipt } from "@choir/contracts";
import { formatCents, parsePositiveMoneyToCents } from "@choir/domain";
import { Dialog, DialogClose } from "@choir/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import {
  listOpenUndepositedReceipts,
  recordBookkeepingDeposit,
  recordBookkeepingStripePayout,
} from "../../api/bookkeeping";
import { AuthApiError } from "../../api/client";
import { queryKeys } from "../../api/queryKeys";

function useInvalidateBookkeeping() {
  const queryClient = useQueryClient();
  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["organization", "bookkeeping", "register"] }),
      queryClient.invalidateQueries({ queryKey: ["organization", "bookkeeping", "deposits"] }),
      queryClient.invalidateQueries({ queryKey: ["organization", "bookkeeping", "reports"] }),
      queryClient.invalidateQueries({ queryKey: queryKeys.organization.bookkeepingStatus }),
      queryClient.invalidateQueries({ queryKey: queryKeys.organization.bookkeepingOpenReceipts }),
      queryClient.invalidateQueries({
        queryKey: queryKeys.organization.bookkeepingReconciliations,
      }),
    ]);
  };
}

export interface RecordDepositDialogProps {
  readonly defaultDate: string;
  readonly onClose: () => void;
  readonly open: boolean;
}

function DepositReceiptsPicker(props: {
  readonly isError: boolean;
  readonly isPending: boolean;
  readonly onClear: () => void;
  readonly onSelectAll: () => void;
  readonly onToggle: (id: string) => void;
  readonly receipts: readonly BookkeepingOpenReceipt[];
  readonly selectedIds: ReadonlySet<string>;
  readonly selectedTotalCents: number;
}) {
  return (
    <div className="form-stack rounded-md border border-[var(--color-border)] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium">
          Select receipts ({String(props.selectedIds.size)} selected ·{" "}
          <span className="tabular-nums">{formatCents(props.selectedTotalCents)}</span>)
        </span>
        {props.receipts.length > 0 ? (
          <div className="flex items-center gap-2">
            <button
              className="button button--secondary button--control-height"
              onClick={props.onSelectAll}
              type="button"
            >
              Select all
            </button>
            <button
              className="button button--secondary button--control-height"
              onClick={props.onClear}
              type="button"
            >
              Clear
            </button>
          </div>
        ) : null}
      </div>

      {props.isPending ? (
        <p className="field-help">Loading open receipts…</p>
      ) : props.isError ? (
        <div className="notice notice--error" role="alert">
          Unable to load open checks and cash receipts.
        </div>
      ) : props.receipts.length === 0 ? (
        <p className="field-help">
          No open checks or cash receipts waiting to be deposited. If this deposit is from before
          your Books Start Date, switch to Prior-period deposit above.
        </p>
      ) : (
        <div className="flex max-h-60 flex-col gap-2 overflow-y-auto">
          {props.receipts.map((receipt) => (
            <label
              className="checkbox-row flex items-center justify-between gap-3 rounded border border-[var(--color-border)] px-3 py-2"
              key={receipt.id}
            >
              <span className="flex min-w-0 items-center gap-2">
                <input
                  checked={props.selectedIds.has(receipt.id)}
                  onChange={() => {
                    props.onToggle(receipt.id);
                  }}
                  type="checkbox"
                />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">
                    {receipt.payee || receipt.memo || SOURCE_TYPE_LABELS[receipt.sourceType]}
                  </span>
                  <span className="block text-xs text-[var(--color-text-muted)]">
                    {receipt.entryDate} · {SOURCE_TYPE_LABELS[receipt.sourceType]}
                    {receipt.isStaleOver60Days ? ` · ${String(receipt.ageDays)} days old` : ""}
                  </span>
                </span>
              </span>
              <span className="tabular-nums text-sm font-medium whitespace-nowrap">
                {formatCents(receipt.amountCents)}
              </span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

function submitDepositMutation(params: {
  readonly entryDate: string;
  readonly memo: string;
  readonly mode: "receipts" | "prior_period";
  readonly parsedPriorCents: number | null;
  readonly payee: string;
  readonly selectedIds: ReadonlySet<string>;
}) {
  if (params.mode === "prior_period") {
    if (params.parsedPriorCents === null) {
      throw new Error("Enter a valid positive dollar amount for the prior-period deposit.");
    }
    return recordBookkeepingDeposit({
      amountCents: params.parsedPriorCents,
      entryDate: params.entryDate,
      memo: params.memo.trim(),
      payee: params.payee.trim() || "Bank deposit",
      priorPeriodDeposit: true,
      receiptIds: [],
    });
  }
  if (params.selectedIds.size === 0) {
    throw new Error("Select at least one check or cash receipt to deposit.");
  }
  return recordBookkeepingDeposit({
    entryDate: params.entryDate,
    memo: params.memo.trim(),
    payee: params.payee.trim() || "Bank deposit",
    priorPeriodDeposit: false,
    receiptIds: [...params.selectedIds],
  });
}

function RecordDepositForm({ defaultDate, onClose }: Omit<RecordDepositDialogProps, "open">) {
  const invalidate = useInvalidateBookkeeping();
  const [mode, setMode] = useState<"receipts" | "prior_period">("receipts");
  const [entryDate, setEntryDate] = useState(defaultDate);
  const [payee, setPayee] = useState("Bank deposit");
  const [memo, setMemo] = useState("");
  const [priorAmountText, setPriorAmountText] = useState("");
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const receiptsQuery = useQuery({
    queryFn: listOpenUndepositedReceipts,
    queryKey: queryKeys.organization.bookkeepingOpenReceipts,
  });

  const receipts: readonly BookkeepingOpenReceipt[] = useMemo(
    () => receiptsQuery.data?.receipts ?? [],
    [receiptsQuery.data],
  );

  const selectedTotalCents = useMemo(() => {
    let sum = 0;
    for (const receipt of receipts) {
      if (selectedIds.has(receipt.id)) sum += receipt.amountCents;
    }
    return sum;
  }, [receipts, selectedIds]);

  const parsedPriorCents = useMemo(() => {
    if (!priorAmountText.trim()) return null;
    const parsed = parsePositiveMoneyToCents(priorAmountText);
    return parsed !== null && parsed > 0 ? parsed : null;
  }, [priorAmountText]);

  const toggleReceipt = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const saveMutation = useMutation({
    mutationFn: () =>
      submitDepositMutation({
        entryDate,
        memo,
        mode,
        parsedPriorCents,
        payee,
        selectedIds,
      }),
    onError: (error: unknown) => {
      setErrorMessage(
        error instanceof AuthApiError || error instanceof Error
          ? error.message
          : "Unable to record deposit.",
      );
    },
    onSuccess: async () => {
      await invalidate();
      onClose();
    },
  });

  const dirty =
    entryDate !== defaultDate ||
    payee !== "Bank deposit" ||
    memo !== "" ||
    priorAmountText !== "" ||
    selectedIds.size > 0 ||
    mode !== "receipts";

  const submitDisabled =
    saveMutation.isPending ||
    (mode === "receipts" ? selectedIds.size === 0 : parsedPriorCents === null);

  return (
    <Dialog
      dirty={dirty}
      footer={
        <>
          <DialogClose asChild>
            <button className="button button--secondary" type="button">
              Cancel
            </button>
          </DialogClose>
          <button
            className="button button--primary"
            disabled={submitDisabled}
            form="bookkeeping-record-deposit-form"
            type="submit"
          >
            {saveMutation.isPending ? "Recording…" : "Record deposit"}
          </button>
        </>
      }
      onClose={() => {
        if (!saveMutation.isPending) onClose();
      }}
      open
      title="Record deposit"
    >
      <form
        className="form-stack"
        id="bookkeeping-record-deposit-form"
        onSubmit={(event) => {
          event.preventDefault();
          setErrorMessage(null);
          saveMutation.mutate();
        }}
      >
        <p className="field-help">
          A deposit moves checks and cash from Checks &amp; cash to deposit into Bank. Transfers
          never count as income again.
        </p>

        {errorMessage ? (
          <div className="notice notice--error" role="alert">
            {errorMessage}
          </div>
        ) : null}

        <div aria-label="Deposit type" className="ticketing-tabs" role="tablist">
          <button
            aria-selected={mode === "receipts"}
            className={mode === "receipts" ? "is-active" : undefined}
            onClick={() => {
              setMode("receipts");
            }}
            role="tab"
            type="button"
          >
            Checks &amp; cash on hand
          </button>
          <button
            aria-selected={mode === "prior_period"}
            className={mode === "prior_period" ? "is-active" : undefined}
            onClick={() => {
              setMode("prior_period");
            }}
            role="tab"
            type="button"
          >
            Prior-period deposit
          </button>
        </div>

        <p className="field-help">
          Fields marked{" "}
          <span aria-hidden="true" className="field__required">
            *
          </span>{" "}
          are required.
        </p>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="field">
            <span className="field__label field__label--required">Deposit date</span>
            <input
              onChange={(event) => {
                setEntryDate(event.target.value);
              }}
              required
              type="date"
              value={entryDate}
            />
          </label>
          <label className="field">
            <span className="field__label field__label--required">Description</span>
            <input
              maxLength={200}
              onChange={(event) => {
                setPayee(event.target.value);
              }}
              required
              type="text"
              value={payee}
            />
          </label>
        </div>

        {mode === "receipts" ? (
          <DepositReceiptsPicker
            isError={receiptsQuery.isError}
            isPending={receiptsQuery.isPending}
            onClear={() => {
              setSelectedIds(new Set());
            }}
            onSelectAll={() => {
              setSelectedIds(new Set(receipts.map((r) => r.id)));
            }}
            onToggle={toggleReceipt}
            receipts={receipts}
            selectedIds={selectedIds}
            selectedTotalCents={selectedTotalCents}
          />
        ) : (
          <div className="form-stack">
            <label className="field">
              <span className="field__label field__label--required">Deposit amount ($)</span>
              <input
                inputMode="decimal"
                onChange={(event) => {
                  setPriorAmountText(event.target.value);
                }}
                placeholder="0.00"
                required
                type="text"
                value={priorAmountText}
              />
            </label>
            <p className="field-help">
              Use this for checks or cash received before your Books Start Date that are included in
              your opening Checks &amp; cash to deposit balance
              {receiptsQuery.data
                ? ` (${formatCents(receiptsQuery.data.openingBalanceCents)} opening balance).`
                : "."}
            </p>
          </div>
        )}

        <label className="field">
          <span className="field__label">Memo (optional)</span>
          <textarea
            maxLength={500}
            onChange={(event) => {
              setMemo(event.target.value);
            }}
            rows={2}
            value={memo}
          />
        </label>
      </form>
    </Dialog>
  );
}

export function RecordDepositDialog(props: RecordDepositDialogProps) {
  if (!props.open) return null;
  return <RecordDepositForm defaultDate={props.defaultDate} onClose={props.onClose} />;
}

export interface RecordStripePayoutDialogProps {
  readonly defaultDate: string;
  readonly expectedStripeBalanceCents: number | null;
  readonly onClose: () => void;
  readonly open: boolean;
}

function RecordStripePayoutForm({
  defaultDate,
  expectedStripeBalanceCents,
  onClose,
}: Omit<RecordStripePayoutDialogProps, "open">) {
  const invalidate = useInvalidateBookkeeping();
  const [entryDate, setEntryDate] = useState(defaultDate);
  const [amountText, setAmountText] = useState("");
  const [payee, setPayee] = useState("Stripe payout");
  const [memo, setMemo] = useState("");
  const [priorPeriodTransfer, setPriorPeriodTransfer] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const parsedAmountCents = useMemo(() => {
    if (!amountText.trim()) return null;
    const parsed = parsePositiveMoneyToCents(amountText);
    return parsed !== null && parsed > 0 ? parsed : null;
  }, [amountText]);

  const saveMutation = useMutation({
    mutationFn: () => {
      if (parsedAmountCents === null) {
        throw new Error("Enter a valid positive dollar amount.");
      }
      return recordBookkeepingStripePayout({
        amountCents: parsedAmountCents,
        entryDate,
        memo: memo.trim(),
        payee: payee.trim() || "Stripe payout",
        priorPeriodTransfer,
      });
    },
    onError: (error: unknown) => {
      setErrorMessage(
        error instanceof AuthApiError || error instanceof Error
          ? error.message
          : "Unable to record Stripe payout.",
      );
    },
    onSuccess: async () => {
      await invalidate();
      onClose();
    },
  });

  const dirty =
    entryDate !== defaultDate ||
    amountText !== "" ||
    payee !== "Stripe payout" ||
    memo !== "" ||
    priorPeriodTransfer;

  return (
    <Dialog
      dirty={dirty}
      footer={
        <>
          <DialogClose asChild>
            <button className="button button--secondary" type="button">
              Cancel
            </button>
          </DialogClose>
          <button
            className="button button--primary"
            disabled={saveMutation.isPending || parsedAmountCents === null}
            form="bookkeeping-stripe-payout-form"
            type="submit"
          >
            {saveMutation.isPending ? "Recording…" : "Record payout"}
          </button>
        </>
      }
      onClose={() => {
        if (!saveMutation.isPending) onClose();
      }}
      open
      title="Stripe payout to bank"
    >
      <form
        className="form-stack"
        id="bookkeeping-stripe-payout-form"
        onSubmit={(event) => {
          event.preventDefault();
          setErrorMessage(null);
          saveMutation.mutate();
        }}
      >
        <p className="field-help">
          Records a transfer from Stripe Balance to Bank (not new income or expense).
          {expectedStripeBalanceCents !== null ? (
            <>
              {" "}
              Available to transfer:{" "}
              <strong className="tabular-nums">{formatCents(expectedStripeBalanceCents)}</strong>.
            </>
          ) : null}
        </p>

        {errorMessage ? (
          <div className="notice notice--error" role="alert">
            {errorMessage}
          </div>
        ) : null}

        <p className="field-help">
          Fields marked{" "}
          <span aria-hidden="true" className="field__required">
            *
          </span>{" "}
          are required.
        </p>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="field">
            <span className="field__label field__label--required">Payout date</span>
            <input
              onChange={(event) => {
                setEntryDate(event.target.value);
              }}
              required
              type="date"
              value={entryDate}
            />
          </label>
          <label className="field">
            <span className="field__label field__label--required">Amount ($)</span>
            <input
              inputMode="decimal"
              onChange={(event) => {
                setAmountText(event.target.value);
              }}
              placeholder="0.00"
              required
              type="text"
              value={amountText}
            />
          </label>
        </div>

        <label className="field">
          <span className="field__label field__label--required">Description</span>
          <input
            maxLength={200}
            onChange={(event) => {
              setPayee(event.target.value);
            }}
            required
            type="text"
            value={payee}
          />
        </label>

        <label className="checkbox-row">
          <input
            checked={priorPeriodTransfer}
            onChange={(event) => {
              setPriorPeriodTransfer(event.target.checked);
            }}
            type="checkbox"
          />
          <span>Prior-period payout (against opening Stripe Balance)</span>
        </label>

        <label className="field">
          <span className="field__label">Memo (optional)</span>
          <textarea
            maxLength={500}
            onChange={(event) => {
              setMemo(event.target.value);
            }}
            rows={2}
            value={memo}
          />
        </label>
      </form>
    </Dialog>
  );
}

export function RecordStripePayoutDialog(props: RecordStripePayoutDialogProps) {
  if (!props.open) return null;
  return (
    <RecordStripePayoutForm
      defaultDate={props.defaultDate}
      expectedStripeBalanceCents={props.expectedStripeBalanceCents}
      onClose={props.onClose}
    />
  );
}
