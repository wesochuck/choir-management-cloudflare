import {
  type CommerceReportDonation,
  type CommerceReportDues,
  type CommerceReportTicketOrder,
} from "@choir/contracts";
import { calculatePaymentFinancialSummary } from "@choir/domain";
import { useMemo, useState, type ReactNode } from "react";
import { DataTable } from "@choir/ui";
import { Status, type CommerceFilter, type LoadState } from "./shared";
import {
  commerceRowAmount,
  commerceRowDate,
  commerceRowDetails,
  commerceRowEmail,
  commerceRowFee,
  commerceRowGrossAmount,
  commerceRowLastName,
  commerceRowName,
  commerceRowNetProceeds,
  commerceRowProcessorFee,
  commerceRowQuantity,
  commerceRowRefundAmount,
  commerceRows,
  commerceRowType,
  downloadCsv,
  formatDate,
  money,
} from "./reportHelpers";
export function CommerceReport({
  closeoutControls,
  dateControls,
  donations,
  dues = [],
  rangeInvalid = false,
  state,
  ticketOrders,
  timezone,
}: {
  readonly closeoutControls?: ReactNode;
  readonly dateControls?: ReactNode;
  readonly dues?: readonly CommerceReportDues[];
  readonly donations: readonly CommerceReportDonation[];
  readonly rangeInvalid?: boolean;
  readonly state: LoadState;
  readonly ticketOrders: readonly CommerceReportTicketOrder[];
  readonly timezone: string;
}) {
  const [filter, setFilter] = useState<CommerceFilter>("all");
  const dateFormatter = useMemo(
    () =>
      timezone
        ? new Intl.DateTimeFormat(undefined, {
            dateStyle: "medium",
            timeStyle: "short",
            timeZone: timezone,
          })
        : null,
    [timezone],
  );
  const rows = useMemo(
    () => commerceRows(donations, ticketOrders, filter, dues),
    [donations, dues, filter, ticketOrders],
  );
  const { counts, financialSummary } = useMemo(() => {
    const counts = { donation: 0, ticket: 0, dues: 0, ticketsSold: 0 };
    const inputs = rows.map((row) => {
      counts[row.kind] += 1;
      if (row.kind === "ticket") {
        if (row.record.status === "paid") counts.ticketsSold += row.record.quantity;
        const linkedDonationCents = row.record.donationAmountCents ?? 0;
        const linkedDonationFeeCents = row.record.donationFeeCents ?? 0;
        return {
          amountPaidCents: Math.max(
            0,
            row.record.amountPaidCents - linkedDonationCents - linkedDonationFeeCents,
          ),
          checkoutMode: row.record.checkoutMode,
          feeCents: Math.max(0, row.record.feeCents - linkedDonationFeeCents),
          processorFeeCents: row.record.processorFeeCents,
          status: row.record.status,
        };
      }
      return {
        amountPaidCents: row.record.amountCents + row.record.feeCents,
        checkoutMode:
          row.record.paymentMethod === "stripe" ? ("stripe" as const) : ("fake" as const),
        customerFeeCents: row.record.feeCents,
        excludeProcessorFeeTracking:
          row.kind === "donation" && Boolean(row.record.ticketPurchaseId),
        feeCents: row.record.feeCents,
        processorFeeCents: row.record.processorFeeCents,
        status: row.record.status,
      };
    });
    return { counts, financialSummary: calculatePaymentFinancialSummary(inputs) };
  }, [rows]);
  const emptyMessage = {
    all: "No transactions match this date range.",
    donations: "No donations match this date range.",
    tickets: "No ticket sales match this date range.",
    dues: "No dues payments match this date range.",
  }[filter];
  return (
    <>
      <div className="reports-toolbar">
        <div aria-label="Commerce report source" className="reports-source-filter" role="group">
          <span className="field-label">Show</span>
          <div className="reports-source-filter__buttons">
            {(
              [
                ["all", "All"],
                ["donations", "Donations"],
                ["tickets", "Ticket sales"],
                ["dues", "Dues"],
              ] as const
            ).map(([value, label]) => (
              <button
                aria-pressed={filter === value}
                className={filter === value ? "is-active" : undefined}
                key={value}
                onClick={() => {
                  setFilter(value);
                }}
                type="button"
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        {dateControls}
        <button
          className="button button--secondary button--control-height"
          disabled={!rows.length || state !== "ready"}
          onClick={() => {
            downloadCsv(
              "financial-summary-report.csv",
              [
                [
                  "Type",
                  "Donor / buyer",
                  "Last Name",
                  "Email",
                  "Event / tribute",
                  "Quantity",
                  "Gross amount",
                  "Refund amount",
                  "Customer fee collected",
                  "Stripe processing fee",
                  "Net proceeds",
                  "Status",
                  "Date",
                ],
                ...rows.map((row) => {
                  const processorFee = commerceRowProcessorFee(row);
                  const netProceeds = commerceRowNetProceeds(row);
                  const refundAmount = commerceRowRefundAmount(row);
                  return [
                    commerceRowType(row),
                    commerceRowName(row),
                    commerceRowLastName(row),
                    commerceRowEmail(row),
                    commerceRowDetails(row),
                    commerceRowQuantity(row) ?? "",
                    money(commerceRowGrossAmount(row)),
                    refundAmount > 0 ? `-${money(refundAmount)}` : "$0.00",
                    money(commerceRowFee(row)),
                    processorFee !== null ? money(processorFee) : "Pending",
                    netProceeds !== null
                      ? netProceeds < 0
                        ? `-${money(Math.abs(netProceeds))}`
                        : money(netProceeds)
                      : "Pending",
                    row.record.status,
                    commerceRowDate(row),
                  ];
                }),
              ],
              timezone,
            );
          }}
          type="button"
        >
          Export CSV
        </button>
      </div>
      {closeoutControls}
      {rangeInvalid ? null : state !== "ready" ? (
        <Status state={state} />
      ) : rows.length === 0 ? (
        <Status state="ready" empty={emptyMessage} />
      ) : (
        <>
          <fieldset className="reports-summary-fieldset">
            <legend className="sr-only">Transaction summary</legend>
            <header className="panel-card-header panel-card-header--flush">
              <h3>Transaction summary</h3>
            </header>
            <div className="reports-kpi-grid reports-kpi-grid--commerce">
              <div className="reports-kpi">
                <strong>{rows.length}</strong>
                <span>Transactions</span>
              </div>
              <div className="reports-kpi">
                <strong>{counts.donation}</strong>
                <span>Donations</span>
              </div>
              <div className="reports-kpi">
                <strong>{counts.ticket}</strong>
                <span>Ticket orders</span>
              </div>
              <div className="reports-kpi">
                <strong>{counts.ticketsSold}</strong>
                <span>Tickets sold</span>
              </div>
              <div className="reports-kpi">
                <strong>{counts.dues}</strong>
                <span>Dues payments</span>
              </div>
              <div className="reports-kpi">
                <strong>{money(financialSummary.grossChargedCents)}</strong>
                <span>Gross charged</span>
              </div>
              <div className="reports-kpi">
                <strong>
                  {financialSummary.refundCents > 0
                    ? `-${money(financialSummary.refundCents)}`
                    : "$0.00"}
                </strong>
                <span>Refunds</span>
              </div>
              <div className="reports-kpi">
                <strong>{money(financialSummary.customerFeeCents)}</strong>
                <span>Customer fees</span>
              </div>
              <div className="reports-kpi">
                <strong>
                  {financialSummary.unreconciledProcessorFeeCount > 0
                    ? "Pending"
                    : financialSummary.processorFeeCents > 0
                      ? `-${money(financialSummary.processorFeeCents)}`
                      : "$0.00"}
                </strong>
                <span>Stripe fees</span>
              </div>
              <div className="reports-kpi">
                <strong>
                  {financialSummary.netProceedsCents !== null
                    ? financialSummary.netProceedsCents < 0
                      ? `-${money(Math.abs(financialSummary.netProceedsCents))}`
                      : money(financialSummary.netProceedsCents)
                    : "Pending"}
                </strong>
                <span>Net proceeds</span>
              </div>
            </div>
          </fieldset>
          <DataTable
            columns={[
              {
                header: "Type",
                id: "type",
                render: (row) => commerceRowType(row),
                sortValue: (row) => commerceRowType(row),
              },
              {
                header: "Name",
                id: "person",
                render: (row) => (
                  <>
                    <strong>{commerceRowName(row)}</strong>
                    <br />
                    <small>{commerceRowEmail(row)}</small>
                  </>
                ),
                sortValue: (row) => commerceRowName(row),
              },
              {
                header: "Details",
                id: "details",
                render: (row) => commerceRowDetails(row),
                sortValue: (row) => commerceRowDetails(row),
              },
              {
                header: "Quantity",
                id: "quantity",
                render: (row) => commerceRowQuantity(row) ?? "—",
                sortValue: (row) => commerceRowQuantity(row) ?? 0,
              },
              {
                header: "Amount",
                id: "amount",
                render: (row) => money(commerceRowAmount(row)),
                sortValue: (row) => commerceRowAmount(row),
              },
              {
                header: "Fee",
                id: "fee",
                render: (row) => (commerceRowFee(row) ? money(commerceRowFee(row)) : "Covered"),
                sortValue: (row) => commerceRowFee(row),
              },
              {
                header: "Status",
                id: "status",
                render: (row) => row.record.status,
                sortValue: (row) => row.record.status,
              },
              {
                header: "Date",
                id: "date",
                render: (row) =>
                  dateFormatter?.format(new Date(commerceRowDate(row))) ??
                  formatDate(commerceRowDate(row), true),
                sortValue: (row) => commerceRowDate(row),
              },
            ]}
            initialSort={{ columnId: "date", direction: "desc" }}
            keySelector={(row) => `${row.kind}-${row.record.id}`}
            rows={rows}
          />
        </>
      )}
    </>
  );
}
