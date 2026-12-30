import { Fragment, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  ACCOUNT_LABELS,
  type BookkeepingAccount,
  type BookkeepingBundleAllocationMode,
  type BookkeepingCashFlowReport,
  type BookkeepingEventFinancialReport,
} from "@choir/contracts";
import { formatCents } from "@choir/domain";

import {
  getBookkeepingCashFlowReport,
  getBookkeepingEventFinancialReport,
  getBookkeepingTransactionDetailReport,
  listBookkeepingCategories,
  listBookkeepingEvents,
} from "../../api/bookkeeping";
import { queryKeys } from "../../api/queryKeys";
import { useBookkeepingFiscalYears } from "./bookkeepingFiscalYears";

const currentYear = new Date().getUTCFullYear();

const BUNDLE_ALLOCATION_LABELS: Readonly<Record<BookkeepingBundleAllocationMode, string>> = {
  even: "Split evenly across included concerts",
  exclude: "Exclude multi-concert bundles",
  proportional: "Split proportionally by advance ticket price",
};

function EventFinancialContent({ report }: { readonly report: BookkeepingEventFinancialReport }) {
  return (
    <div className="report-section">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3>
          {report.eventTitle} Financial Report{" "}
          <span className="font-normal text-[var(--color-text-muted)]">
            ({report.eventStartsAt.slice(0, 10)})
          </span>
        </h3>
        <p className="text-sm text-[var(--color-text-muted)]">
          Bundles: {BUNDLE_ALLOCATION_LABELS[report.bundleAllocation]}
        </p>
      </div>

      <div className="bookkeeping-stats" aria-label="Event financial summary">
        <article className="summary-card bookkeeping-kpi bookkeeping-kpi--balance">
          <span className="summary-card__label">Total income</span>
          <strong>{formatCents(report.totalIncomeCents)}</strong>
        </article>
        <article className="summary-card bookkeeping-kpi bookkeeping-kpi--expense">
          <span className="summary-card__label">Total expenses</span>
          <strong>{formatCents(report.totalExpenseCents)}</strong>
        </article>
        <article
          className={
            report.netCents < 0
              ? "summary-card bookkeeping-kpi bookkeeping-kpi--expense"
              : "summary-card bookkeeping-kpi bookkeeping-kpi--balance"
          }
        >
          <span className="summary-card__label">Income minus expenses</span>
          <strong>{formatCents(report.netCents, { showSign: true })}</strong>
        </article>
      </div>

      <div>
        <h4>Income</h4>
        <div className="data-table-container mt-2" style={{ minWidth: 0 }}>
          <table className="data-table" style={{ minWidth: 0 }}>
            <thead>
              <tr>
                <th>Category</th>
                <th className="text-right">Entries</th>
                <th className="text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {report.incomeRows.length === 0 ? (
                <tr>
                  <td colSpan={3}>No income tagged to this event yet.</td>
                </tr>
              ) : (
                report.incomeRows.map((row) => (
                  <Fragment key={row.categoryId ?? "uncat-income"}>
                    <tr>
                      <td className="font-medium">{row.categoryName}</td>
                      <td className="text-right tabular-nums">{row.entryCount}</td>
                      <td className="text-right tabular-nums">{formatCents(row.amountCents)}</td>
                    </tr>
                    {row.sublines?.map((sub) => (
                      <tr key={`${row.categoryId ?? "uncat"}-${sub.channel}`}>
                        <td className="pl-6 text-sm text-[var(--color-text-muted)]">{sub.label}</td>
                        <td className="text-right text-sm tabular-nums text-[var(--color-text-muted)]">
                          {sub.entryCount}
                        </td>
                        <td className="text-right text-sm tabular-nums text-[var(--color-text-muted)]">
                          {formatCents(sub.amountCents)}
                        </td>
                      </tr>
                    ))}
                  </Fragment>
                ))
              )}
              <tr className="font-semibold">
                <td colSpan={2}>Income total</td>
                <td className="text-right tabular-nums">{formatCents(report.totalIncomeCents)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <h4>Expenses</h4>
        <div className="data-table-container mt-2" style={{ minWidth: 0 }}>
          <table className="data-table" style={{ minWidth: 0 }}>
            <thead>
              <tr>
                <th>Date</th>
                <th>Ref #</th>
                <th>Payee</th>
                <th>Category</th>
                <th>Description</th>
                <th className="text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {report.expenseItems.length === 0 ? (
                <tr>
                  <td colSpan={6}>No expenses tagged to this event yet.</td>
                </tr>
              ) : (
                report.expenseItems.map((item) => (
                  <tr
                    key={`${item.entryId}-${item.categoryId ?? "uncat"}-${String(item.amountCents)}`}
                  >
                    <td className="tabular-nums whitespace-nowrap">{item.entryDate}</td>
                    <td className="tabular-nums whitespace-nowrap">
                      {item.referenceNumber || "—"}
                    </td>
                    <td>{item.payee || "—"}</td>
                    <td>{item.categoryName}</td>
                    <td className="text-sm text-[var(--color-text-muted)]">{item.memo || "—"}</td>
                    <td className="text-right tabular-nums">{formatCents(item.amountCents)}</td>
                  </tr>
                ))
              )}
              <tr className="font-semibold">
                <td colSpan={5}>Expenses total</td>
                <td className="text-right tabular-nums">{formatCents(report.totalExpenseCents)}</td>
              </tr>
              <tr className="font-semibold">
                <td colSpan={5}>Income minus expenses</td>
                <td className="text-right tabular-nums">
                  {formatCents(report.netCents, { showSign: true })}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function EventFinancialPanel() {
  const eventsQuery = useQuery({
    queryFn: listBookkeepingEvents,
    queryKey: queryKeys.organization.bookkeepingEvents,
  });
  const events = eventsQuery.data ?? [];
  const [selectedEventId, setSelectedEventId] = useState<string>("");
  const [bundleAllocation, setBundleAllocation] = useState<BookkeepingBundleAllocationMode>("even");

  const effectiveEventId = selectedEventId || (events[0]?.id ?? "");

  const reportQuery = useQuery({
    enabled: effectiveEventId.length > 0,
    placeholderData: keepPreviousData,
    queryFn: () =>
      getBookkeepingEventFinancialReport({
        bundleAllocation,
        eventId: effectiveEventId,
      }),
    queryKey: queryKeys.organization.bookkeepingEventFinancial(effectiveEventId, bundleAllocation),
  });

  return (
    <section className="panel bookkeeping-report-panel">
      <div className="flex flex-wrap items-end gap-3 no-print">
        <label className="field" style={{ minWidth: "16rem", width: "auto" }}>
          <span>Concert / Event</span>
          <select
            disabled={events.length === 0}
            onChange={(event) => {
              setSelectedEventId(event.target.value);
            }}
            value={effectiveEventId}
          >
            {events.length === 0 ? (
              <option value="">No performances or events found</option>
            ) : (
              events.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.title} ({ev.startsAt.slice(0, 10)})
                </option>
              ))
            )}
          </select>
        </label>

        <label className="field" style={{ width: "auto" }}>
          <span>Multi-concert bundles</span>
          <select
            onChange={(event) => {
              const val = event.target.value;
              if (val === "even" || val === "proportional" || val === "exclude") {
                setBundleAllocation(val);
              }
            }}
            value={bundleAllocation}
          >
            <option value="even">Split evenly across concerts</option>
            <option value="proportional">Split by advance ticket price</option>
            <option value="exclude">Exclude bundles</option>
          </select>
        </label>
      </div>

      {eventsQuery.isPending ? (
        <p className="text-sm">Loading events…</p>
      ) : events.length === 0 ? (
        <p className="text-sm text-[var(--color-text-muted)]">
          Create a performance or event on the schedule to run an Event Financial Report.
        </p>
      ) : reportQuery.isPending ? (
        <p className="text-sm">Loading Event Financial Report…</p>
      ) : reportQuery.isError ? (
        <p className="text-sm text-[var(--color-danger)]">
          Could not load the Event Financial Report.
        </p>
      ) : (
        <EventFinancialContent report={reportQuery.data} />
      )}
    </section>
  );
}

export function TransactionDetailPanel() {
  const fiscalYears = useBookkeepingFiscalYears();
  const [period, setPeriod] = useState<"fiscal_year" | "fiscal_quarter" | "custom">("fiscal_year");
  const [selectedFiscalYear, setSelectedFiscalYear] = useState<number | null>(null);
  const fiscalYear = selectedFiscalYear ?? fiscalYears.currentFiscalYear;
  const [quarter, setQuarter] = useState<number>(1);
  const [customStart, setCustomStart] = useState<string>(`${String(currentYear)}-01-01`);
  const [customEnd, setCustomEnd] = useState<string>(`${String(currentYear)}-12-31`);
  const [accountFilter, setAccountFilter] = useState<"" | BookkeepingAccount>("");
  const [categoryFilter, setCategoryFilter] = useState<string>("");

  const categoriesQuery = useQuery({
    queryFn: listBookkeepingCategories,
    queryKey: queryKeys.organization.bookkeepingCategories,
  });

  const reportQuery = useQuery({
    placeholderData: keepPreviousData,
    queryFn: () =>
      getBookkeepingTransactionDetailReport({
        ...(accountFilter ? { account: accountFilter } : {}),
        ...(categoryFilter ? { categoryId: categoryFilter } : {}),
        ...(period === "custom"
          ? { endDate: customEnd, period, startDate: customStart }
          : period === "fiscal_quarter"
            ? { fiscalYear, period, quarter }
            : { fiscalYear, period }),
      }),
    queryKey: queryKeys.organization.bookkeepingTransactionDetail(
      period,
      fiscalYear,
      quarter,
      accountFilter,
      categoryFilter,
      period === "custom" ? customStart : undefined,
      period === "custom" ? customEnd : undefined,
    ),
  });

  const report = reportQuery.data;

  return (
    <section className="panel bookkeeping-report-panel">
      <div className="flex flex-wrap items-end gap-3 no-print">
        <label className="field" style={{ width: "auto" }}>
          <span>Period</span>
          <select
            onChange={(event) => {
              const val = event.target.value;
              if (val === "fiscal_year" || val === "fiscal_quarter" || val === "custom") {
                setPeriod(val);
              }
            }}
            value={period}
          >
            <option value="fiscal_year">Fiscal year</option>
            <option value="fiscal_quarter">Fiscal quarter</option>
            <option value="custom">Custom date range</option>
          </select>
        </label>

        {period !== "custom" ? (
          <label className="field" style={{ width: "auto" }}>
            <span>Fiscal year</span>
            <select
              onChange={(event) => {
                const parsed = Number.parseInt(event.target.value, 10);
                if (Number.isInteger(parsed)) setSelectedFiscalYear(parsed);
              }}
              value={fiscalYear}
            >
              {fiscalYears.getFiscalYearOptions(fiscalYear).map((year) => (
                <option key={year} value={year}>
                  {year}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        {period === "fiscal_quarter" ? (
          <label className="field" style={{ width: "auto" }}>
            <span>Quarter</span>
            <select
              onChange={(event) => {
                setQuarter(Number.parseInt(event.target.value, 10));
              }}
              value={quarter}
            >
              <option value={1}>Q1</option>
              <option value={2}>Q2</option>
              <option value={3}>Q3</option>
              <option value={4}>Q4</option>
            </select>
          </label>
        ) : null}

        {period === "custom" ? (
          <>
            <label className="field" style={{ width: "auto" }}>
              <span>Start date</span>
              <input
                onChange={(event) => {
                  setCustomStart(event.target.value);
                }}
                type="date"
                value={customStart}
              />
            </label>
            <label className="field" style={{ width: "auto" }}>
              <span>End date</span>
              <input
                onChange={(event) => {
                  setCustomEnd(event.target.value);
                }}
                type="date"
                value={customEnd}
              />
            </label>
          </>
        ) : null}

        <label className="field" style={{ width: "auto" }}>
          <span>Account</span>
          <select
            onChange={(event) => {
              const val = event.target.value;
              if (
                val === "" ||
                val === "bank" ||
                val === "stripe_balance" ||
                val === "undeposited_funds"
              ) {
                setAccountFilter(val);
              }
            }}
            value={accountFilter}
          >
            <option value="">All accounts</option>
            <option value="bank">Bank</option>
            <option value="stripe_balance">Stripe Balance</option>
            <option value="undeposited_funds">Checks &amp; cash to deposit</option>
          </select>
        </label>

        <label className="field" style={{ width: "auto" }}>
          <span>Category</span>
          <select
            onChange={(event) => {
              setCategoryFilter(event.target.value);
            }}
            value={categoryFilter}
          >
            <option value="">All categories</option>
            {(categoriesQuery.data ?? []).map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {reportQuery.isPending ? (
        <p className="text-sm">Loading Transaction Detail by Category…</p>
      ) : reportQuery.isError ? (
        <p className="text-sm text-[var(--color-danger)]">
          Could not load the Transaction Detail report.
        </p>
      ) : report ? (
        <div className="report-section">
          <h3>
            Transaction Detail by Category — {report.label}{" "}
            <span className="font-normal text-[var(--color-text-muted)]">
              ({report.startDate} – {report.endDate})
            </span>
          </h3>

          {report.groups.length === 0 ? (
            <p className="text-sm text-[var(--color-text-muted)]">
              No transactions match the selected filters in this period.
            </p>
          ) : (
            report.groups.map((group) => (
              <div key={`${group.kind}:${group.categoryId ?? "uncat"}`}>
                <div className="flex items-baseline justify-between gap-2">
                  <h4>
                    {group.categoryName}{" "}
                    <span className="text-xs font-normal text-[var(--color-text-muted)]">
                      ({group.kind === "income" ? "Income" : "Expense"})
                    </span>
                  </h4>
                </div>
                <div className="data-table-container mt-2" style={{ minWidth: 0 }}>
                  <table className="data-table" style={{ minWidth: 0 }}>
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Ref #</th>
                        <th>Payee</th>
                        <th>Description</th>
                        <th>Event</th>
                        <th>Account</th>
                        <th className="text-right">Amount</th>
                        <th className="text-right">Balance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {group.rows.map((row, idx) => (
                        <tr key={`${row.entryId}-${String(idx)}`}>
                          <td className="tabular-nums whitespace-nowrap">{row.entryDate}</td>
                          <td className="tabular-nums whitespace-nowrap">
                            {row.referenceNumber || "—"}
                          </td>
                          <td>{row.payee || "—"}</td>
                          <td className="text-sm text-[var(--color-text-muted)]">
                            {row.memo || "—"}
                          </td>
                          <td className="text-sm">{row.eventTitle ?? "—"}</td>
                          <td className="text-sm whitespace-nowrap">
                            {ACCOUNT_LABELS[row.account]}
                          </td>
                          <td className="text-right tabular-nums whitespace-nowrap">
                            {formatCents(row.amountCents)}
                          </td>
                          <td className="text-right tabular-nums whitespace-nowrap">
                            {formatCents(row.runningBalanceCents)}
                          </td>
                        </tr>
                      ))}
                      <tr className="font-semibold">
                        <td colSpan={6}>Total for {group.categoryName}</td>
                        <td className="text-right tabular-nums">{formatCents(group.totalCents)}</td>
                        <td />
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            ))
          )}
        </div>
      ) : null}
    </section>
  );
}

function CashFlowStatementRow({
  bold = false,
  comparisonValue,
  indent = false,
  label,
  showComparison,
  showSign = false,
  value,
}: {
  readonly bold?: boolean;
  readonly comparisonValue: number | null;
  readonly indent?: boolean;
  readonly label: string;
  readonly showComparison: boolean;
  readonly showSign?: boolean;
  readonly value: number;
}) {
  return (
    <tr className={bold ? "font-semibold" : undefined}>
      <td className={indent ? "pl-6" : undefined}>{label}</td>
      <td className="text-right tabular-nums">{formatCents(value, { showSign })}</td>
      {showComparison ? (
        <td className="text-right tabular-nums">
          {formatCents(comparisonValue ?? 0, { showSign })}
        </td>
      ) : null}
    </tr>
  );
}

function CashFlowContent({ report }: { readonly report: BookkeepingCashFlowReport }) {
  const showComparison = report.comparisonLabel !== null;
  const comparisonOperatingNet = showComparison
    ? (report.comparisonOperatingIncomeCents ?? 0) - (report.comparisonOperatingExpensesCents ?? 0)
    : null;

  return (
    <div className="report-section">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3>
          Statement of Cash Flows — {report.label}{" "}
          <span className="font-normal text-[var(--color-text-muted)]">
            ({report.startDate} – {report.endDate})
          </span>
        </h3>
        {report.comparisonLabel ? (
          <p className="text-sm text-[var(--color-text-muted)]">
            Compared to {report.comparisonLabel} ({report.comparisonStartDate} –{" "}
            {report.comparisonEndDate})
          </p>
        ) : null}
      </div>

      <div className="data-table-container" style={{ minWidth: 0 }}>
        <table className="data-table" style={{ minWidth: 0 }}>
          <thead>
            <tr>
              <th>Operating activities (Cash basis)</th>
              <th className="text-right">Total</th>
              {showComparison ? <th className="text-right">Prior period</th> : null}
            </tr>
          </thead>
          <tbody>
            <CashFlowStatementRow
              comparisonValue={report.comparisonOperatingIncomeCents}
              indent
              label="Cash received (income)"
              showComparison={showComparison}
              value={report.operatingIncomeCents}
            />
            <CashFlowStatementRow
              comparisonValue={
                report.comparisonOperatingExpensesCents !== null
                  ? -report.comparisonOperatingExpensesCents
                  : null
              }
              indent
              label="Cash paid (expenses)"
              showComparison={showComparison}
              value={-report.operatingExpensesCents}
            />
            <CashFlowStatementRow
              bold
              comparisonValue={comparisonOperatingNet}
              label="Net cash provided by operating activities"
              showComparison={showComparison}
              showSign
              value={report.operatingNetCashCents}
            />
            <CashFlowStatementRow
              bold
              comparisonValue={report.comparisonNetCashChangeCents}
              label="Net cash increase (decrease) for period"
              showComparison={showComparison}
              showSign
              value={report.netCashChangeCents}
            />
            <CashFlowStatementRow
              comparisonValue={report.comparisonBeginningCashCents}
              label="Cash at beginning of period"
              showComparison={showComparison}
              value={report.beginningCashCents}
            />
            <CashFlowStatementRow
              bold
              comparisonValue={report.comparisonEndingCashCents}
              label="Cash at end of period"
              showComparison={showComparison}
              value={report.endingCashCents}
            />
          </tbody>
        </table>
      </div>

      <div>
        <h4>Cash balances by Money Account</h4>
        <p className="field-help">
          Internal transfers and deposits move money between accounts and net to $0.00 across total
          cash.
        </p>
        <div className="data-table-container mt-2" style={{ minWidth: 0 }}>
          <table className="data-table" style={{ minWidth: 0 }}>
            <thead>
              <tr>
                <th>Money Account</th>
                <th className="text-right">Beginning balance</th>
                <th className="text-right">Net change</th>
                <th className="text-right">Ending balance</th>
              </tr>
            </thead>
            <tbody>
              {report.accounts.map((acc) => (
                <tr key={acc.account}>
                  <td>{acc.label}</td>
                  <td className="text-right tabular-nums">
                    {formatCents(acc.beginningBalanceCents)}
                  </td>
                  <td className="text-right tabular-nums">
                    {formatCents(acc.netChangeCents, { showSign: true })}
                  </td>
                  <td className="text-right tabular-nums">{formatCents(acc.endingBalanceCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function CashFlowPanel() {
  const fiscalYears = useBookkeepingFiscalYears();
  const [period, setPeriod] = useState<"fiscal_year" | "fiscal_quarter" | "custom">("fiscal_year");
  const [selectedFiscalYear, setSelectedFiscalYear] = useState<number | null>(null);
  const fiscalYear = selectedFiscalYear ?? fiscalYears.currentFiscalYear;
  const [quarter, setQuarter] = useState<number>(1);
  const [compare, setCompare] = useState<boolean>(false);
  const [customStart, setCustomStart] = useState<string>(`${String(currentYear)}-01-01`);
  const [customEnd, setCustomEnd] = useState<string>(`${String(currentYear)}-12-31`);

  const reportQuery = useQuery({
    placeholderData: keepPreviousData,
    queryFn: () =>
      getBookkeepingCashFlowReport(
        period === "custom"
          ? { compare, endDate: customEnd, period, startDate: customStart }
          : period === "fiscal_quarter"
            ? { compare, fiscalYear, period, quarter }
            : { compare, fiscalYear, period },
      ),
    queryKey: queryKeys.organization.bookkeepingCashFlow(
      period,
      fiscalYear,
      quarter,
      compare,
      period === "custom" ? customStart : undefined,
      period === "custom" ? customEnd : undefined,
    ),
  });

  return (
    <section className="panel bookkeeping-report-panel">
      <div className="flex flex-wrap items-end gap-3 no-print">
        <label className="field" style={{ width: "auto" }}>
          <span>Period</span>
          <select
            onChange={(event) => {
              const val = event.target.value;
              if (val === "fiscal_year" || val === "fiscal_quarter" || val === "custom") {
                setPeriod(val);
              }
            }}
            value={period}
          >
            <option value="fiscal_year">Fiscal year</option>
            <option value="fiscal_quarter">Fiscal quarter</option>
            <option value="custom">Custom date range</option>
          </select>
        </label>

        {period !== "custom" ? (
          <label className="field" style={{ width: "auto" }}>
            <span>Fiscal year</span>
            <select
              onChange={(event) => {
                const parsed = Number.parseInt(event.target.value, 10);
                if (Number.isInteger(parsed)) setSelectedFiscalYear(parsed);
              }}
              value={fiscalYear}
            >
              {fiscalYears.getFiscalYearOptions(fiscalYear).map((year) => (
                <option key={year} value={year}>
                  {year}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        {period === "fiscal_quarter" ? (
          <label className="field" style={{ width: "auto" }}>
            <span>Quarter</span>
            <select
              onChange={(event) => {
                setQuarter(Number.parseInt(event.target.value, 10));
              }}
              value={quarter}
            >
              <option value={1}>Q1</option>
              <option value={2}>Q2</option>
              <option value={3}>Q3</option>
              <option value={4}>Q4</option>
            </select>
          </label>
        ) : null}

        {period === "custom" ? (
          <>
            <label className="field" style={{ width: "auto" }}>
              <span>Start date</span>
              <input
                onChange={(event) => {
                  setCustomStart(event.target.value);
                }}
                type="date"
                value={customStart}
              />
            </label>
            <label className="field" style={{ width: "auto" }}>
              <span>End date</span>
              <input
                onChange={(event) => {
                  setCustomEnd(event.target.value);
                }}
                type="date"
                value={customEnd}
              />
            </label>
          </>
        ) : null}

        <label className="checkbox-row" style={{ height: "var(--control-height)" }}>
          <input
            checked={compare}
            onChange={(event) => {
              setCompare(event.target.checked);
            }}
            type="checkbox"
          />
          <span>Compare prior period</span>
        </label>
      </div>

      {reportQuery.isPending ? (
        <p className="text-sm">Loading Statement of Cash Flows…</p>
      ) : reportQuery.isError ? (
        <p className="text-sm text-[var(--color-danger)]">
          Could not load the Statement of Cash Flows.
        </p>
      ) : (
        <CashFlowContent report={reportQuery.data} />
      )}
    </section>
  );
}
