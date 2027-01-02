import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { BookkeepingForm990Summary, BookkeepingIncomeExpenseReport } from "@choir/contracts";
import { formatCents } from "@choir/domain";

import {
  getBookkeepingForm990Summary,
  getBookkeepingIncomeExpenseReport,
  getBookkeepingLedgerCsvUrl,
  getBookkeepingReconciliationOverview,
} from "../../api/bookkeeping";
import { queryKeys } from "../../api/queryKeys";
import { CashFlowPanel, EventFinancialPanel, TransactionDetailPanel } from "./ExtendedReportPanels";
import { useBookkeepingFiscalYears } from "./bookkeepingFiscalYears";

type ReportView =
  | "income_expense"
  | "event_financial"
  | "transaction_detail"
  | "cash_flow"
  | "form_990"
  | "reconciliations";

const currentYear = new Date().getUTCFullYear();

function IncomeExpenseTable({
  comparisonLabel,
  emptyLabel,
  heading,
  rows,
  totalCents,
  totalComparisonCents,
  totalLabel,
}: {
  readonly comparisonLabel: string | null;
  readonly emptyLabel: string;
  readonly heading: string;
  readonly rows: BookkeepingIncomeExpenseReport["incomeRows"];
  readonly totalCents: number;
  readonly totalComparisonCents: number | null;
  readonly totalLabel: string;
}) {
  return (
    <div className="data-table-container" style={{ minWidth: 0 }}>
      <table className="data-table" style={{ minWidth: 0 }}>
        <thead>
          <tr>
            <th>{heading}</th>
            <th className="text-right">Amount</th>
            {comparisonLabel ? <th className="text-right">Prior period</th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={comparisonLabel ? 3 : 2}>{emptyLabel}</td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={row.categoryId ?? `uncat-${heading}`}>
                <td>{row.categoryName}</td>
                <td className="text-right">{formatCents(row.amountCents)}</td>
                {comparisonLabel ? (
                  <td className="text-right">{formatCents(row.comparisonAmountCents ?? 0)}</td>
                ) : null}
              </tr>
            ))
          )}
          <tr className="font-semibold">
            <td>{totalLabel}</td>
            <td className="text-right">{formatCents(totalCents)}</td>
            {comparisonLabel ? (
              <td className="text-right">{formatCents(totalComparisonCents ?? 0)}</td>
            ) : null}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function IncomeExpensePanel() {
  const fiscalYears = useBookkeepingFiscalYears();
  const [period, setPeriod] = useState<"fiscal_year" | "fiscal_quarter" | "custom">("fiscal_year");
  const [selectedFiscalYear, setSelectedFiscalYear] = useState<number | null>(null);
  const fiscalYear = selectedFiscalYear ?? fiscalYears.currentFiscalYear;
  const [quarter, setQuarter] = useState<number>(1);
  const [compare, setCompare] = useState<boolean>(false);
  const [customStart, setCustomStart] = useState<string>(`${String(currentYear)}-01-01`);
  const [customEnd, setCustomEnd] = useState<string>(`${String(currentYear)}-12-31`);

  const query = useQuery({
    queryFn: () =>
      getBookkeepingIncomeExpenseReport(
        period === "custom"
          ? { compare, endDate: customEnd, period, startDate: customStart }
          : period === "fiscal_quarter"
            ? { compare, fiscalYear, period, quarter }
            : { compare, fiscalYear, period },
      ),
    queryKey: queryKeys.organization.bookkeepingIncomeExpense(
      period,
      fiscalYear,
      quarter,
      compare,
      period === "custom" ? customStart : undefined,
      period === "custom" ? customEnd : undefined,
    ),
  });

  const report = query.data;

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

      {query.isPending ? (
        <p className="text-sm">Loading Income &amp; Expense statement…</p>
      ) : query.isError ? (
        <p className="text-sm text-[var(--color-danger)]">
          Could not load the Income &amp; Expense report.
        </p>
      ) : report ? (
        <div className="report-section">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3>
              {report.label}{" "}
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

          <div className="bookkeeping-stats" aria-label="Income and expense summary">
            <article className="summary-card bookkeeping-kpi bookkeeping-kpi--balance">
              <span className="summary-card__label">Total income</span>
              <strong>{formatCents(report.totalIncomeCents)}</strong>
              {report.comparisonTotalIncomeCents !== null ? (
                <small>Prior: {formatCents(report.comparisonTotalIncomeCents)}</small>
              ) : null}
            </article>
            <article className="summary-card bookkeeping-kpi bookkeeping-kpi--expense">
              <span className="summary-card__label">Total expenses</span>
              <strong>{formatCents(report.totalExpenseCents)}</strong>
              {report.comparisonTotalExpenseCents !== null ? (
                <small>Prior: {formatCents(report.comparisonTotalExpenseCents)}</small>
              ) : null}
            </article>
            <article
              className={
                report.netCents < 0
                  ? "summary-card bookkeeping-kpi bookkeeping-kpi--expense"
                  : "summary-card bookkeeping-kpi bookkeeping-kpi--balance"
              }
            >
              <span className="summary-card__label">Net income</span>
              <strong>{formatCents(report.netCents, { showSign: true })}</strong>
              {report.comparisonNetCents !== null ? (
                <small>Prior: {formatCents(report.comparisonNetCents, { showSign: true })}</small>
              ) : null}
            </article>
          </div>

          <IncomeExpenseTable
            comparisonLabel={report.comparisonLabel}
            emptyLabel="No income recorded in this period."
            heading="Income category"
            rows={report.incomeRows}
            totalCents={report.totalIncomeCents}
            totalComparisonCents={report.comparisonTotalIncomeCents}
            totalLabel="Total income"
          />

          <IncomeExpenseTable
            comparisonLabel={report.comparisonLabel}
            emptyLabel="No expenses recorded in this period."
            heading="Expense category"
            rows={report.expenseRows}
            totalCents={report.totalExpenseCents}
            totalComparisonCents={report.comparisonTotalExpenseCents}
            totalLabel="Total expenses"
          />
        </div>
      ) : null}
    </section>
  );
}

function Form990Details({ f990 }: { readonly f990: BookkeepingForm990Summary }) {
  const thresholdLabel = formatCents(f990.ninetyNineN.thresholdCents);
  return (
    <div className="report-section">
      <div
        className="rounded border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] p-4 text-sm"
        role="note"
      >
        <strong>Not tax advice:</strong> {f990.disclaimer}
      </div>

      <div className="rounded border border-[var(--color-border-subtle)] p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3>Form 990-N (e-Postcard) gross receipts check</h3>
          <span className="text-sm font-medium">
            {f990.ninetyNineN.eligible
              ? `Within ${thresholdLabel} threshold`
              : `Exceeds ${thresholdLabel} threshold`}
          </span>
        </div>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">
          {f990.label} ({f990.startDate} – {f990.endDate}) gross receipts:{" "}
          <strong>{formatCents(f990.annualGrossReceiptsCents)}</strong>.{" "}
          {f990.ninetyNineN.yearsIncluded}-year average:{" "}
          <strong>{formatCents(f990.ninetyNineN.threeYearAverageCents)}</strong> (IRS threshold:{" "}
          {thresholdLabel}).
        </p>
        {!f990.ninetyNineN.hasFullThreeYearHistory ? (
          <p className="mt-2 text-xs text-[var(--color-text-muted)]">
            Partial history: only {f990.ninetyNineN.yearsIncluded} fiscal year
            {f990.ninetyNineN.yearsIncluded === 1 ? "" : "s"} of books{" "}
            {f990.ninetyNineN.yearsIncluded === 1 ? "is" : "are"} available since your Books Start
            Date. Include earlier years manually if your Organization existed before that date.
          </p>
        ) : null}
      </div>

      <div>
        <h3>990-EZ / full Form 990 revenue by line</h3>
        <div className="data-table-container mt-2" style={{ minWidth: 0 }}>
          <table className="data-table" style={{ minWidth: 0 }}>
            <thead>
              <tr>
                <th>Form 990 line</th>
                <th className="text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {f990.revenueByLine.length === 0 ? (
                <tr>
                  <td colSpan={2}>No mapped revenue recorded in {f990.label}.</td>
                </tr>
              ) : (
                f990.revenueByLine.map((row) => (
                  <tr key={row.line}>
                    <td>{row.label}</td>
                    <td className="text-right">{formatCents(row.amountCents)}</td>
                  </tr>
                ))
              )}
              <tr className="font-semibold">
                <td>Total revenue (mapped + unmapped)</td>
                <td className="text-right">{formatCents(f990.totalRevenueCents)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <h3>Expenses by functional class</h3>
        <div className="data-table-container mt-2" style={{ minWidth: 0 }}>
          <table className="data-table" style={{ minWidth: 0 }}>
            <thead>
              <tr>
                <th>Functional class</th>
                <th className="text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {f990.expenseByFunctionalClass.map((row) => (
                <tr key={row.functionalClass}>
                  <td>{row.label}</td>
                  <td className="text-right">{formatCents(row.amountCents)}</td>
                </tr>
              ))}
              <tr className="font-semibold">
                <td>Total expenses</td>
                <td className="text-right">{formatCents(f990.totalExpensesCents)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {f990.unmappedCategories.length > 0 ? (
        <div>
          <h3>Unmapped categories</h3>
          <p className="field-help">
            These categories do not yet have a Form 990 line assigned. Map them under Settings to
            include them in the Form 990 lines above.
          </p>
          <div className="data-table-container mt-2" style={{ minWidth: 0 }}>
            <table className="data-table" style={{ minWidth: 0 }}>
              <thead>
                <tr>
                  <th>Category</th>
                  <th>Type</th>
                  <th className="text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {f990.unmappedCategories.map((row) => (
                  <tr key={`${row.kind}:${row.categoryId ?? "none"}`}>
                    <td>{row.categoryName}</td>
                    <td>{row.kind === "income" ? "Income" : "Expense"}</td>
                    <td className="text-right">{formatCents(row.amountCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Form990Panel({ onGoToSettings }: { readonly onGoToSettings?: (() => void) | undefined }) {
  const fiscalYears = useBookkeepingFiscalYears();
  const [selectedForm990Year, setSelectedForm990Year] = useState<number | null>(null);
  const form990Year = selectedForm990Year ?? fiscalYears.currentFiscalYear;
  const query = useQuery({
    queryFn: () => getBookkeepingForm990Summary({ fiscalYear: form990Year }),
    queryKey: queryKeys.organization.bookkeepingForm990(form990Year),
  });

  return (
    <section className="panel bookkeeping-report-panel">
      <div className="flex flex-wrap items-end justify-between gap-3 no-print">
        <div className="flex flex-wrap items-end gap-3">
          <label className="field" style={{ width: "auto" }}>
            <span>Fiscal year</span>
            <select
              onChange={(event) => {
                const parsed = Number.parseInt(event.target.value, 10);
                if (Number.isInteger(parsed)) setSelectedForm990Year(parsed);
              }}
              value={form990Year}
            >
              {fiscalYears.getFiscalYearOptions(form990Year).map((year) => (
                <option key={year} value={year}>
                  {year}
                </option>
              ))}
            </select>
          </label>
          <p className="field-help" style={{ lineHeight: "var(--control-height)" }}>
            Includes {fiscalYears.formatFiscalYearRange(form990Year)}
          </p>
        </div>
        {onGoToSettings ? (
          <button
            className="button button--secondary button--control-height"
            onClick={onGoToSettings}
            type="button"
          >
            Edit 990 category mappings
          </button>
        ) : null}
      </div>

      {query.isPending ? (
        <p className="text-sm">Loading Form 990 Summary…</p>
      ) : query.isError ? (
        <p className="text-sm text-[var(--color-danger)]">Could not load the Form 990 Summary.</p>
      ) : (
        <Form990Details f990={query.data} />
      )}
    </section>
  );
}

function ReconciliationSnapshotsPanel({
  onGoToReconcile,
}: {
  readonly onGoToReconcile?: (() => void) | undefined;
}) {
  const query = useQuery({
    queryFn: getBookkeepingReconciliationOverview,
    queryKey: queryKeys.organization.bookkeepingReconciliations,
  });

  const completed = (query.data?.history ?? []).filter((item) => item.status === "completed");

  return (
    <section className="panel bookkeeping-report-panel">
      <div className="section-heading section-heading--actions">
        <div>
          <h3>Completed reconciliation snapshots</h3>
          <p className="field-help">
            Snapshots saved each time a bank reconciliation balanced to $0.00.
          </p>
        </div>
        {onGoToReconcile ? (
          <button
            className="button button--secondary button--control-height no-print"
            onClick={onGoToReconcile}
            type="button"
          >
            Open Reconcile tab
          </button>
        ) : null}
      </div>

      {query.isPending ? (
        <p className="text-sm">Loading reconciliation snapshots…</p>
      ) : query.isError ? (
        <p className="notice notice--error" role="alert">
          Could not load reconciliation snapshots.
        </p>
      ) : completed.length === 0 ? (
        <p className="text-sm text-[var(--color-text-muted)]">No completed reconciliations yet.</p>
      ) : (
        <div className="data-table-container mt-4" style={{ minWidth: 0 }}>
          <table className="data-table" style={{ minWidth: 0 }}>
            <thead>
              <tr>
                <th>Statement end date</th>
                <th className="text-right">Opening balance</th>
                <th className="text-right">Cleared net</th>
                <th className="text-right">Ending balance</th>
                <th className="text-right">Cleared entries</th>
              </tr>
            </thead>
            <tbody>
              {completed.map((item) => (
                <tr key={item.id}>
                  <td>{item.statementEndDate}</td>
                  <td className="text-right">{formatCents(item.openingBalanceCents)}</td>
                  <td className="text-right">
                    {formatCents(item.clearedNetCents, { showSign: true })}
                  </td>
                  <td className="text-right">{formatCents(item.statementEndingBalanceCents)}</td>
                  <td className="text-right">{item.clearedCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function LedgerCsvExportPanel() {
  const [csvAccount, setCsvAccount] = useState<
    "" | "bank" | "stripe_balance" | "undeposited_funds"
  >("");
  const [csvIncludeVoided, setCsvIncludeVoided] = useState<boolean>(false);
  const csvUrl = getBookkeepingLedgerCsvUrl(
    csvAccount
      ? { account: csvAccount, includeVoided: csvIncludeVoided }
      : { includeVoided: csvIncludeVoided },
  );

  return (
    <section className="panel no-print">
      <div className="section-heading section-heading--actions">
        <div>
          <h3>Ledger CSV export</h3>
          <p className="field-help">
            Spreadsheet-ready CSV with one row per split line (sharing the parent entry ID).
          </p>
        </div>
        <a className="button button--primary button--control-height" download href={csvUrl}>
          Download Ledger CSV
        </a>
      </div>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="field" style={{ width: "auto" }}>
          <span>Account filter</span>
          <select
            onChange={(event) => {
              const val = event.target.value;
              if (
                val === "" ||
                val === "bank" ||
                val === "stripe_balance" ||
                val === "undeposited_funds"
              ) {
                setCsvAccount(val);
              }
            }}
            value={csvAccount}
          >
            <option value="">All accounts</option>
            <option value="bank">Bank</option>
            <option value="stripe_balance">Stripe Balance</option>
            <option value="undeposited_funds">Checks &amp; cash to deposit</option>
          </select>
        </label>
        <label className="checkbox-row" style={{ height: "var(--control-height)" }}>
          <input
            checked={csvIncludeVoided}
            onChange={(event) => {
              setCsvIncludeVoided(event.target.checked);
            }}
            type="checkbox"
          />
          <span>Include voided entries</span>
        </label>
      </div>
    </section>
  );
}

export function ReportsTab({
  onGoToReconcile,
  onGoToRegister,
  onGoToSettings,
}: {
  readonly onGoToReconcile?: () => void;
  readonly onGoToRegister?: () => void;
  readonly onGoToSettings?: () => void;
}) {
  const fiscalYears = useBookkeepingFiscalYears();
  const [view, setView] = useState<ReportView>("income_expense");

  if (fiscalYears.isPending) {
    return <p className="field-help">Loading bookkeeping reports…</p>;
  }

  return (
    <div className="form-stack bookkeeping-reports-print">
      <section className="panel no-print">
        <div className="section-heading section-heading--actions">
          <div>
            <h2>Reports &amp; exports</h2>
            <p className="field-help">
              Income &amp; expense, concert financials, transaction detail, cash flows, Form 990
              worksheet, reconciliation snapshots, and CSV export.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              className="button button--secondary button--control-height"
              onClick={() => {
                window.print();
              }}
              type="button"
            >
              Print view
            </button>
            {onGoToRegister ? (
              <button
                className="button button--secondary button--control-height"
                onClick={onGoToRegister}
                type="button"
              >
                Bank Register
              </button>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div aria-label="Report view" className="flex flex-wrap gap-2" role="group">
            <button
              aria-pressed={view === "income_expense"}
              className={
                view === "income_expense"
                  ? "button button--primary button--control-height"
                  : "button button--secondary button--control-height"
              }
              onClick={() => {
                setView("income_expense");
              }}
              type="button"
            >
              Income &amp; Expense
            </button>
            <button
              aria-pressed={view === "event_financial"}
              className={
                view === "event_financial"
                  ? "button button--primary button--control-height"
                  : "button button--secondary button--control-height"
              }
              onClick={() => {
                setView("event_financial");
              }}
              type="button"
            >
              Event Financial
            </button>
            <button
              aria-pressed={view === "transaction_detail"}
              className={
                view === "transaction_detail"
                  ? "button button--primary button--control-height"
                  : "button button--secondary button--control-height"
              }
              onClick={() => {
                setView("transaction_detail");
              }}
              type="button"
            >
              Transaction Detail
            </button>
            <button
              aria-pressed={view === "cash_flow"}
              className={
                view === "cash_flow"
                  ? "button button--primary button--control-height"
                  : "button button--secondary button--control-height"
              }
              onClick={() => {
                setView("cash_flow");
              }}
              type="button"
            >
              Cash Flow
            </button>
            <button
              aria-pressed={view === "form_990"}
              className={
                view === "form_990"
                  ? "button button--primary button--control-height"
                  : "button button--secondary button--control-height"
              }
              onClick={() => {
                setView("form_990");
              }}
              type="button"
            >
              Form 990 Summary
            </button>
            <button
              aria-pressed={view === "reconciliations"}
              className={
                view === "reconciliations"
                  ? "button button--primary button--control-height"
                  : "button button--secondary button--control-height"
              }
              onClick={() => {
                setView("reconciliations");
              }}
              type="button"
            >
              Reconciliation snapshots
            </button>
          </div>
        </div>
      </section>

      {view === "income_expense" ? (
        <IncomeExpensePanel />
      ) : view === "event_financial" ? (
        <EventFinancialPanel />
      ) : view === "transaction_detail" ? (
        <TransactionDetailPanel />
      ) : view === "cash_flow" ? (
        <CashFlowPanel />
      ) : view === "form_990" ? (
        <Form990Panel onGoToSettings={onGoToSettings} />
      ) : (
        <ReconciliationSnapshotsPanel onGoToReconcile={onGoToReconcile} />
      )}

      <LedgerCsvExportPanel />
    </div>
  );
}
