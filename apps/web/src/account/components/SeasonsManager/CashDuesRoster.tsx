import type { CashDuesRow, OrganizationProfile } from "@choir/contracts";
import { useMemo, useState } from "react";
import { money } from "./types";
import { useOrganizationTerminology } from "../../organizationTerminologyContext";
function label(row: CashDuesRow | undefined) {
  if (!row) return "Not paid";
  if (row.status === "paid") return row.paymentMethod === "online" ? "Paid online" : "Paid · Cash";
  if (row.status === "pending" && row.paymentMethod === "online") return "Checkout pending";
  return row.status === "refunded" ? "Refunded" : "Review record";
}
export function CashDuesRoster({
  profiles,
  rows,
  amount,
  selected,
  onToggle,
  onProfile,
  onCorrect,
}: {
  profiles: readonly OrganizationProfile[];
  rows: readonly CashDuesRow[];
  amount: number;
  selected: readonly string[];
  onToggle: (p: OrganizationProfile) => void;
  onProfile: (id: string) => void;
  onCorrect: (row: CashDuesRow, name: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [all, setAll] = useState(false);
  const { partLabel, performerLabel } = useOrganizationTerminology();
  const records = useMemo(() => new Map(rows.map((row) => [row.profileId, row])), [rows]);
  const checked = new Set(selected);
  const groups = new Map<string, OrganizationProfile[]>();
  const term = search.trim().toLocaleLowerCase();
  for (const profile of profiles) {
    if (!all && records.has(profile.id) && !checked.has(profile.id)) continue;
    if (
      ![profile.displayName, profile.voicePart].some((value) =>
        value.toLocaleLowerCase().includes(term),
      )
    )
      continue;
    const part = profile.voicePart || "Unassigned";
    const group = groups.get(part) ?? [];
    group.push(profile);
    groups.set(part, group);
  }
  return (
    <div className="attendance-manager">
      <div className="attendance-manager__controls">
        <label className="field">
          Find a {performerLabel.toLowerCase()}
          <input
            type="search"
            placeholder={`Search name or ${partLabel.toLowerCase()}`}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
            }}
          />
        </label>
      </div>
      <div className="attendance-manager__toolbar">
        <div className="attendance-filters">
          {[false, true].map((value) => (
            <button
              key={String(value)}
              aria-pressed={all === value}
              className={
                all === value ? "attendance-filter attendance-filter--active" : "attendance-filter"
              }
              onClick={() => {
                setAll(value);
              }}
            >
              {value ? "All members" : "Unpaid"}
            </button>
          ))}
        </div>
      </div>
      {amount === 0 && <p>No cash dues are due for this season.</p>}
      <div className="attendance-list">
        {[...groups]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([group, members]) => (
            <div className="attendance-group" key={group}>
              <h3>{group}</h3>
              {members.map((p) => {
                const row = records.get(p.id);
                const isSelected = checked.has(p.id);
                return (
                  <div key={p.id} className="attendance-row">
                    <div className="attendance-row__surface cash-dues-row">
                      <label className="attendance-row__toggle">
                        <span className="cash-dues-selection">
                          <input
                            type="checkbox"
                            aria-label={p.displayName}
                            aria-describedby={`cash-dues-status-${p.id}`}
                            checked={isSelected}
                            disabled={!isSelected && (Boolean(row) || amount === 0)}
                            onChange={() => {
                              onToggle(p);
                            }}
                          />
                          <span className="attendance-row__indicator" aria-hidden="true">
                            {isSelected ? "✓" : ""}
                          </span>
                        </span>
                        <span className="attendance-row__identity">
                          <strong>{p.displayName}</strong>
                        </span>
                        <span
                          className="status-pill cash-dues-status"
                          id={`cash-dues-status-${p.id}`}
                        >
                          {label(row)}
                        </span>
                        <strong className="cash-dues-amount">
                          {money(row?.amountCents ?? amount)}
                        </strong>
                      </label>
                      {row?.correctable ? (
                        <button
                          className="text-button"
                          onClick={() => {
                            onCorrect(row, p.displayName);
                          }}
                        >
                          Correct entry
                        </button>
                      ) : row && row.status !== "paid" ? (
                        <button
                          className="text-button"
                          disabled={selected.length > 0}
                          onClick={() => {
                            onProfile(p.id);
                          }}
                        >
                          Open profile
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
      </div>
      {!groups.size && <p>No matching members.</p>}
    </div>
  );
}
