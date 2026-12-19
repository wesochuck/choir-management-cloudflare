import type { OrganizationEvent } from "@choir/contracts";
import {
  addCalendarDays,
  datePartInTimeZone,
  isValidTimeZone,
  startOfLocalDate,
} from "@choir/domain";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { listCommerceReportRows, readCommerceReportFirstSale } from "../../../api/commerceReports";
import { queryKeys } from "../../../api/queryKeys";
import { listTicketBundles } from "../../../api/ticketing";
import { useOrganizationTimezone } from "../../useOrganizationTimezone";
import { CommerceReport } from "./CommerceReport";
import { eventLabel, reportEvents } from "./reportHelpers";
import { Status, type LoadState } from "./shared";

interface ReportDates {
  readonly from: string;
  readonly through: string;
}

function last90Days(timezone: string): ReportDates {
  const through = datePartInTimeZone(new Date(), timezone);
  return { from: addCalendarDays(through, -89), through };
}

function reportRange({ from, through }: ReportDates, timezone: string) {
  if (!from || !through || from > through) return null;
  const start = startOfLocalDate(from, timezone);
  const end = startOfLocalDate(addCalendarDays(through, 1), timezone);
  return start && end ? { from: start.toISOString(), before: end.toISOString() } : null;
}

function CommerceCloseout({
  events,
  onUseDate,
  timezone,
}: {
  readonly events: readonly OrganizationEvent[];
  readonly onUseDate: (date: string) => void;
  readonly timezone: string;
}) {
  const messageId = useId();
  const [selection, setSelection] = useState("");
  const [kind, id = ""] = selection.split(":");
  const target = { kind: kind === "bundle" ? ("bundle" as const) : ("concert" as const), id };
  const bundles = useQuery({
    queryFn: ({ signal }) => listTicketBundles(signal),
    queryKey: queryKeys.organization.ticketBundles,
  });
  const sale = useQuery({
    enabled: Boolean(id),
    queryFn: ({ signal }) => readCommerceReportFirstSale(target, signal),
    queryKey: queryKeys.organization.commerceReportFirstSale(target.kind, id),
  });
  const firstDate = sale.data?.firstSaleAt
    ? datePartInTimeZone(new Date(sale.data.firstSaleAt), timezone)
    : null;
  const saleMessage = sale.isError
    ? "The first sale date could not be loaded."
    : sale.isPending
      ? "Looking up the first completed sale…"
      : !firstDate
        ? "No completed ticket sales were found."
        : undefined;

  return (
    <div className="reports-commerce-closeout">
      <div className="reports-commerce-filters">
        <label className="field">
          <span>Concert or ticket bundle</span>
          <select
            aria-describedby={messageId}
            value={selection}
            onChange={(event) => {
              setSelection(event.target.value);
            }}
          >
            <option value="">Choose a concert or ticket bundle…</option>
            <optgroup label="Concerts">
              {reportEvents(events)
                .toReversed()
                .map((event) => (
                  <option key={event.id} value={`concert:${event.id}`}>
                    {eventLabel(event)}
                  </option>
                ))}
            </optgroup>
            <optgroup label="Ticket bundles">
              {bundles.data?.map((bundle) => (
                <option key={bundle.id} value={`bundle:${bundle.id}`}>
                  {bundle.title}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        <button
          className="button button--secondary button--control-height"
          disabled={!firstDate || sale.isError}
          onClick={() => {
            if (firstDate) onUseDate(firstDate);
          }}
          type="button"
        >
          Use first sale
        </button>
      </div>
      <p id={messageId} className="field-help">
        The date range can include dues and gifts unrelated to the selected concert or ticket
        bundle.
      </p>
      {bundles.isError ? <p className="field-help">Ticket bundles could not be loaded.</p> : null}
      {id && saleMessage ? (
        <p className="field-help" role="status">
          {saleMessage}
        </p>
      ) : null}
    </div>
  );
}

function resolveCommerceReportState(
  rangeValid: boolean,
  isError: boolean,
  isPending: boolean,
): LoadState {
  if (!rangeValid) return "loading";
  if (isError) return "error";
  return isPending ? "loading" : "ready";
}

function DatedCommerceReport({
  events,
  timezone,
}: {
  readonly events: readonly OrganizationEvent[];
  readonly timezone: string;
}) {
  const [dates, setDates] = useState(() => last90Days(timezone));
  const range = reportRange(dates, timezone);
  const report = useQuery({
    enabled: range !== null,
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => {
      if (!range) throw new Error("Invalid date range");
      return listCommerceReportRows(range, signal);
    },
    queryKey: queryKeys.organization.commerceReport(range?.from ?? "", range?.before ?? ""),
  });
  const state = resolveCommerceReportState(range !== null, report.isError, report.isPending);
  const rows = range ? report.data : undefined;
  return (
    <CommerceReport
      dateControls={
        <div className="reports-commerce-filters">
          <label className="field">
            <span>From</span>
            <input
              type="date"
              value={dates.from}
              onChange={(event) => {
                const from = event.target.value;
                setDates((current) => ({ ...current, from }));
              }}
            />
          </label>
          <label className="field">
            <span>Through</span>
            <input
              type="date"
              value={dates.through}
              onChange={(event) => {
                const through = event.target.value;
                setDates((current) => ({ ...current, through }));
              }}
            />
          </label>
          <button
            className="button button--secondary button--control-height"
            onClick={() => {
              setDates(last90Days(timezone));
            }}
            type="button"
          >
            Last 90 days
          </button>
          {!range ? (
            <p className="field-help" role="status">
              Enter a From date on or before the Through date.
            </p>
          ) : null}
        </div>
      }
      closeoutControls={
        <CommerceCloseout
          events={events}
          timezone={timezone}
          onUseDate={(from) => {
            setDates((current) => ({ ...current, from }));
          }}
        />
      }
      donations={rows?.donations ?? []}
      dues={rows?.dues ?? []}
      rangeInvalid={!range}
      state={state}
      ticketOrders={rows?.ticketOrders ?? []}
      timezone={timezone}
    />
  );
}

export function CommerceReportPanel({ events }: { readonly events: readonly OrganizationEvent[] }) {
  const { timezone, isError } = useOrganizationTimezone(true);
  if (timezone && isValidTimeZone(timezone))
    return <DatedCommerceReport events={events} timezone={timezone} />;
  return <Status state={isError || timezone ? "error" : "loading"} />;
}
