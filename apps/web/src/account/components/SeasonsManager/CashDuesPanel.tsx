import {
  CASH_DUES_LOOKUP_LIMIT,
  type CashDuesRow,
  type OrganizationProfile,
  type Season,
} from "@choir/contracts";
import { DataTable, Dialog, useConfirmation } from "@choir/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { AuthApiError } from "../../../api/client";
import { queryKeys } from "../../../api/queryKeys";
import { cashDuesBatch } from "../../../api/seasons";
import { useSaveRegistration } from "../../../persistence";
import { useOrganizationTerminology } from "../../organizationTerminologyContext";
import { money } from "./types";
import { CashDuesRoster } from "./CashDuesRoster";

interface Entry {
  profile: OrganizationProfile;
  amount: number;
  entryId: string;
  status: "selected" | "saved" | "retry" | "skipped";
  message?: string;
}
interface Props {
  seasons: readonly Season[];
  profiles: readonly OrganizationProfile[];
  initialSeasonId: string;
  active: boolean;
  onOpenProfile: (id: string) => void;
}

async function recordEntry(
  entry: Entry,
  seasonId: string,
  batchId: string,
): Promise<Pick<Entry, "status" | "message">> {
  try {
    const rows = await cashDuesBatch({
      action: "record",
      seasonId,
      profileId: entry.profile.id,
      entryId: entry.entryId,
      batchId,
      amountCents: entry.amount,
    });
    if (rows.some((row) => row.id === entry.entryId)) return { status: "saved" };
  } catch (error: unknown) {
    if (error instanceof AuthApiError && (error.status === 404 || error.status === 409)) {
      return { status: "skipped", message: error.message };
    }
    if (error instanceof AuthApiError) return { status: "retry", message: error.message };
  }
  return { status: "retry", message: "Result unconfirmed. Retry this entry." };
}

function useCashDues({ seasons, profiles, initialSeasonId, active }: Props) {
  const client = useQueryClient();
  const [seasonId, setSeasonId] = useState(initialSeasonId);
  const [batchId, setBatchId] = useState(() => crypto.randomUUID());
  const [entries, setEntries] = useState<Entry[]>([]);
  const [step, setStep] = useState<"select" | "review" | "receipt">("select");
  const [correction, setCorrection] = useState<{ row: CashDuesRow; name: string } | null>(null);
  const [reason, setReason] = useState("");
  const savingRef = useRef(false);
  const [announcement, setAnnouncement] = useState("");

  const season = seasons.find((s) => s.id === seasonId);
  const ids = useMemo(() => profiles.map((p) => p.id), [profiles]);
  const queryKey = useMemo(() => queryKeys.organization.cashDues(seasonId, ids), [seasonId, ids]);
  const lookup = useQuery({
    queryKey,
    enabled: active && Boolean(seasonId),
    queryFn: async ({ signal }) => {
      const rows: CashDuesRow[] = [];
      for (let start = 0; start < ids.length; start += CASH_DUES_LOOKUP_LIMIT)
        rows.push(
          ...(await cashDuesBatch(
            {
              action: "lookup",
              seasonId,
              profileIds: ids.slice(start, start + CASH_DUES_LOOKUP_LIMIT),
            },
            signal,
          )),
        );
      return rows;
    },
  });
  useEffect(
    () => () => {
      void client.cancelQueries({ queryKey, exact: true });
    },
    [client, queryKey],
  );
  function refresh() {
    void client.invalidateQueries({ queryKey });
    void client.invalidateQueries({ queryKey: queryKeys.organization.dues });
    void client.invalidateQueries({ queryKey: queryKeys.organization.myDues });
  }
  const save = useMutation({
    mutationFn: async () => {
      const pending = entries.filter(
        (entry) => entry.status === "selected" || entry.status === "retry",
      );
      const outcomes = new Map<string, Pick<Entry, "status" | "message">>();
      for (let start = 0; start < pending.length; start += 4) {
        const results = await Promise.all(
          pending
            .slice(start, start + 4)
            .map(
              async (entry) =>
                [entry.entryId, await recordEntry(entry, seasonId, batchId)] as const,
            ),
        );
        for (const [entryId, result] of results) outcomes.set(entryId, result);
      }
      setEntries((current) =>
        current.map((entry) => ({ ...entry, ...outcomes.get(entry.entryId) })),
      );
    },
    onSettled: () => {
      savingRef.current = false;
      setStep("receipt");
      refresh();
    },
  });
  const correct = useMutation({
    mutationFn: async () => {
      if (!correction) return;
      await cashDuesBatch({
        action: "correct",
        seasonId,
        profileId: correction.row.profileId,
        entryId: correction.row.id,
        reason,
      });
    },
    onSuccess: () => {
      if (correction)
        setEntries((current) => current.filter((e) => e.entryId !== correction.row.id));
      setAnnouncement("Cash entry corrected.");
      setCorrection(null);
      setReason("");
      refresh();
    },
    onSettled: () => {
      savingRef.current = false;
    },
  });
  const busy = save.isPending || correct.isPending;
  const saved = entries.filter((e) => e.status === "saved");
  const countEntries = step === "receipt" ? saved : entries;
  const total = money(countEntries.reduce((sum, e) => sum + e.amount, 0));
  const count = countEntries.length;
  const summary = `${String(count)} ${count === 1 ? "payment" : "payments"} · ${total}`;
  const hasRetry = entries.some((e) => e.status === "retry");
  function record() {
    if (savingRef.current) return;
    savingRef.current = true;
    save.mutate();
  }
  function startCorrection(row: CashDuesRow, name: string) {
    correct.reset();
    setReason("");
    setCorrection({ row, name });
  }
  function resetBatch() {
    setBatchId(crypto.randomUUID());
    setEntries([]);
    setAnnouncement("");
    setStep("select");
  }
  return {
    resetBatch,
    busy,
    count,
    correction,
    correct,
    entries,
    hasRetry,
    savingRef,
    lookup,
    reason,
    record,
    season,
    seasonId,
    setCorrection,
    setEntries,
    setReason,
    setSeasonId,
    setStep,
    startCorrection,
    step,
    summary,
    total,
    announcement,
  };
}
type Model = ReturnType<typeof useCashDues>;

export function CashDuesPanel(props: Props) {
  const model = useCashDues(props);
  useSaveRegistration({
    id: "cash-dues",
    resourceKey: "cash-dues",
    busy: model.busy,
    dirty: model.entries.some(({ status }) => status === "selected") || model.hasRetry,
    discard: model.resetBatch,
    save: undefined,
  });
  const {
    busy,
    correct,
    correction,
    reason,
    season,
    step,
    setCorrection,
    setReason,
    announcement,
  } = model;
  const { performerLabel } = useOrganizationTerminology();
  return (
    <section className="cash-dues-panel" aria-labelledby="cash-dues-heading">
      <h2 id="cash-dues-heading">
        {
          {
            select: "Record cash dues",
            review: "Review cash payments",
            receipt: "Cash payment receipt",
          }[step]
        }
      </h2>
      <p className="seasons-manager-description">
        {step === "select"
          ? `Select each ${performerLabel.toLowerCase()} who paid in cash.`
          : (season?.name ?? "Season dues")}
      </p>
      {announcement && <p role="status">{announcement}</p>}
      {step === "select" ? (
        <CashSelection model={model} {...props} />
      ) : (
        <CashReview model={model} />
      )}
      <div className="sticky-form-actions cash-dues-actions">
        <CashDuesFooter model={model} />
      </div>
      {correction && (
        <Dialog
          open
          onClose={() => {
            if (busy) return;
            setCorrection(null);
            setReason("");
          }}
          dirty={!busy && Boolean(reason.trim())}
          title="Correct cash entry"
          description={correction.name}
          footer={<CashDuesFooter model={model} inCorrection />}
        >
          <p>
            Remove this {money(correction.row.amountCents)} cash entry and mark the dues unpaid. The
            audit history will keep the original payment and your reason.
          </p>
          <label className="field">
            Reason for correction
            <input
              maxLength={300}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
              }}
            />
          </label>
          {correct.isError && <p role="alert">{correct.error.message}</p>}
        </Dialog>
      )}
    </section>
  );
}
function CashDuesFooter({ model, inCorrection }: { model: Model; inCorrection?: boolean }) {
  const {
    busy,
    count,
    correct,
    hasRetry,
    savingRef,
    reason,
    record,
    season,
    setCorrection,
    setReason,
    setStep,
    step,
    summary,
  } = model;
  const { confirm, confirmationDialog } = useConfirmation();
  async function finishReceipt() {
    if (
      hasRetry &&
      !(await confirm({
        title: "Start a new batch?",
        description:
          "This receipt has unconfirmed entries. Check their payment status before recording them again.",
        confirmLabel: "Start new batch",
      }))
    )
      return;
    model.resetBatch();
  }
  if (model.correction && !inCorrection) return null;
  return (
    <>
      {inCorrection ? (
        <>
          <button
            className="button button--secondary"
            disabled={busy}
            onClick={() => {
              setCorrection(null);
              setReason("");
            }}
          >
            Cancel
          </button>
          <button
            className="button button--danger"
            disabled={busy || !reason.trim()}
            onClick={() => {
              if (!savingRef.current) {
                savingRef.current = true;
                correct.mutate();
              }
            }}
          >
            Correct entry
          </button>
        </>
      ) : step === "review" ? (
        <>
          <button
            className="button button--secondary"
            disabled={busy}
            onClick={() => {
              setStep("select");
            }}
          >
            Back to selection
          </button>
          <button className="button button--primary" disabled={busy || !count} onClick={record}>
            {busy ? "Recording…" : `Record ${summary}`}
          </button>
        </>
      ) : (
        <>
          {step === "receipt" && (
            <button
              className="button button--secondary"
              disabled={busy}
              onClick={() => void finishReceipt()}
            >
              Record another batch
            </button>
          )}
          {confirmationDialog}
          {step === "select" ? (
            <button
              className="button button--primary"
              disabled={!count || !season}
              onClick={() => {
                setStep("review");
              }}
            >
              Review {summary}
            </button>
          ) : hasRetry ? (
            <button className="button button--primary" disabled={busy} onClick={record}>
              Retry unresolved entries
            </button>
          ) : null}
        </>
      )}
    </>
  );
}
function CashSelection({ model, profiles, seasons, onOpenProfile }: Props & { model: Model }) {
  const { entries, lookup, season, seasonId, setEntries, setSeasonId, startCorrection } = model;
  return (
    <>
      <label className="field">
        Season
        <select
          value={seasonId}
          disabled={entries.length > 0}
          onChange={(e) => {
            setSeasonId(e.target.value);
          }}
        >
          <option value="">Choose a season</option>
          {seasons.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
              {s.isActive ? " (Active)" : ""}
            </option>
          ))}
        </select>
      </label>
      {entries.length > 0 && (
        <button
          className="text-button"
          onClick={() => {
            setEntries([]);
          }}
        >
          Clear selection
        </button>
      )}
      {season &&
        (lookup.isError ? (
          <p role="alert">
            Could not load payment status.{" "}
            <button className="text-button" onClick={() => void lookup.refetch()}>
              Retry
            </button>
          </p>
        ) : lookup.data ? (
          <CashDuesRoster
            key={seasonId}
            profiles={profiles}
            rows={lookup.data}
            amount={season.duesAmountCents}
            selected={entries.map((e) => e.profile.id)}
            onProfile={onOpenProfile}
            onCorrect={startCorrection}
            onToggle={(profile) => {
              const entryId = crypto.randomUUID();
              setEntries((current) =>
                current.some((e) => e.profile.id === profile.id)
                  ? current.filter((e) => e.profile.id !== profile.id)
                  : [
                      ...current,
                      { profile, amount: season.duesAmountCents, entryId, status: "selected" },
                    ],
              );
            }}
          />
        ) : (
          <p role="status">Loading payment status…</p>
        ))}
    </>
  );
}
function CashReview({ model }: { model: Model }) {
  const { busy, count, entries, setEntries, startCorrection, step, summary, total } = model;
  return (
    <>
      <p role="status">
        {step === "review" ? "Count the cash before recording." : `Recorded ${summary}`}
      </p>
      <DataTable
        rows={entries}
        keySelector={(e) => e.entryId}
        emptyMessage="No payments selected."
        columns={[
          {
            id: "profile",
            header: "Profile",
            render: (e) => e.profile.displayName,
            sortValue: (e) => e.profile.displayName,
          },
          {
            id: "amount",
            header: "Amount",
            render: (e) => money(e.amount),
            sortValue: (e) => e.amount,
          },
          {
            id: "action",
            header: step === "review" ? "Action" : "Result",
            render: (e) =>
              step === "review" ? (
                <button
                  className="text-button"
                  disabled={busy}
                  onClick={() => {
                    setEntries((current) => current.filter((other) => other.entryId !== e.entryId));
                  }}
                >
                  Remove
                </button>
              ) : e.status === "saved" ? (
                <>
                  Recorded · Cash{" "}
                  <button
                    disabled={busy}
                    className="text-button"
                    onClick={() => {
                      startCorrection(
                        {
                          id: e.entryId,
                          profileId: e.profile.id,
                          status: "paid",
                          paymentMethod: "cash",
                          amountCents: e.amount,
                          correctable: true,
                        },
                        e.profile.displayName,
                      );
                    }}
                  >
                    Correct entry
                  </button>
                </>
              ) : (
                e.message
              ),
          },
        ]}
      />
      <div className="table-heading">
        <strong>
          {count} {count === 1 ? "payment" : "payments"}
        </strong>
        <strong>Cash total · {total}</strong>
      </div>
    </>
  );
}
