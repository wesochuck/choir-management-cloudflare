import {
  commerceReportFirstSaleResponseSchema,
  commerceReportPageResponseSchema,
  type CommerceReportDonation,
  type CommerceReportTicketOrder,
} from "@choir/contracts";
import { requestJson } from "./client";

export async function listCommerceReportRows(
  range: { readonly from: string; readonly before: string },
  signal: AbortSignal,
) {
  const donations: CommerceReportDonation[] = [];
  const ticketOrders: CommerceReportTicketOrder[] = [];

  await Promise.all(
    (["donations", "tickets"] as const).map(async (source) => {
      const params = new URLSearchParams({ ...range, source });
      for (;;) {
        const page = await requestJson(
          `/api/organization/reports/commerce?${params}`,
          commerceReportPageResponseSchema,
          { signal },
        );
        if (page.source !== source) throw new Error("Unexpected transaction source in report.");
        if (page.source === "donations") donations.push(...page.rows);
        else ticketOrders.push(...page.rows);
        if (!page.nextCursor) return;
        params.set("cursorDate", page.nextCursor.createdAt);
        params.set("cursorId", page.nextCursor.id);
      }
    }),
  );

  return { donations, ticketOrders };
}

export async function readCommerceReportFirstSale(
  target: { readonly kind: "concert" | "bundle"; readonly id: string },
  signal: AbortSignal,
) {
  return requestJson(
    `/api/organization/reports/commerce/first-sale?${new URLSearchParams(target)}`,
    commerceReportFirstSaleResponseSchema,
    { signal },
  );
}
