import type {
  CommerceReportDonation,
  CommerceReportDues,
  CommerceReportTicketOrder,
  commerceReportFirstSaleRequestSchema,
  commerceReportPageRequestSchema,
} from "@choir/contracts";
import type { z } from "zod";
import { identity, ticketPurchaseCheckoutMode } from "./ticketingStore/readModel";

const pageSize = 100;

type ReportPageRequest = z.infer<typeof commerceReportPageRequestSchema>;
type FirstSaleRequest = z.infer<typeof commerceReportFirstSaleRequestSchema>;
type DonationRow = Omit<CommerceReportDonation, "anonymous" | "ticketPurchaseId"> & {
  anonymous: number;
  ticketPurchaseId: string | null;
};
type TicketRow = Omit<
  CommerceReportTicketOrder,
  "checkoutMode" | "donationAmountCents" | "donationFeeCents"
> & {
  providerSessionId: string;
  donationAmountCents: number;
  donationFeeCents: number;
};

function reportPage<Row extends { readonly createdAt: string; readonly id: string }>(
  rows: readonly Row[],
) {
  const page = rows.slice(0, pageSize);
  const last = rows.length > pageSize ? page.at(-1) : undefined;
  return { page, nextCursor: last ? { createdAt: last.createdAt, id: last.id } : null };
}

export function readCommerceReportPage(
  storage: DurableObjectStorage,
  input: ReportPageRequest & { readonly organizationId: string },
) {
  if (identity(storage)?.organizationId !== input.organizationId) return null;
  // An expired checkout can be paid later in cash. Use the actual payment date.
  const dateColumn = input.source === "dues" ? "record.paid_at" : "record.created_at";
  const cursor = input.cursorDate && input.cursorId ? [input.cursorDate, input.cursorId] : [];
  const cursorFilter = cursor.length ? `AND (${dateColumn}, record.id) < (?, ?)` : "";
  const settled = input.source === "dues" ? "record.status IN ('paid', 'refunded') AND " : "";
  const pageFilter = `WHERE ${settled} ${dateColumn} >= ? AND ${dateColumn} < ? ${cursorFilter}
    ORDER BY ${dateColumn} DESC, record.id DESC LIMIT ?`;
  const bindings = [input.from, input.before, ...cursor, pageSize + 1];

  if (input.source === "dues") {
    // A single payment attempt can cover multiple members. Only its primary dues
    // record carries the checkout's processor fee, even across report pages.
    const { page, nextCursor } = reportPage(
      storage.sql
        .exec<CommerceReportDues>(
          `SELECT record.id, record.paid_at AS createdAt, record.status,
          COALESCE(p.display_name, 'Member') AS buyerName,
          CASE WHEN record.payment_method = 'cash' THEN '' ELSE record.payer_email END AS buyerEmail,
          s.name AS seasonName, record.amount_cents AS amountCents, record.fee_cents AS feeCents,
          CASE WHEN record.payment_method = 'cash' THEN 'cash'
               WHEN substr(record.provider_session_id, 1, 13) = 'fake_session_' THEN 'fake'
               ELSE 'stripe' END AS paymentMethod,
          CASE WHEN pa.resource_id <> record.id THEN 0 ELSE pa.processor_fee_cents END AS processorFeeCents
         FROM dues record
         JOIN seasons s ON s.id = record.season_id
         LEFT JOIN profiles p ON p.id = record.profile_id
         LEFT JOIN payment_attempts pa ON pa.provider_session_id = record.provider_session_id
           AND pa.payment_type = 'dues' AND record.payment_method = 'online'
         ${pageFilter}`,
          ...bindings,
        )
        .toArray(),
    );
    return { source: input.source, rows: page, nextCursor };
  }

  if (input.source === "donations") {
    const { page, nextCursor } = reportPage(
      storage.sql
        .exec<DonationRow>(
          `SELECT record.id, record.created_at AS createdAt,
          record.anonymous, CASE WHEN record.anonymous = 1 THEN 'Anonymous' ELSE record.buyer_name END AS buyerName,
          CASE WHEN record.anonymous = 1 THEN '' ELSE record.buyer_email END AS buyerEmail,
          record.amount_cents AS amountCents, record.fee_cents AS feeCents,
          COALESCE(record.payment_method, 'stripe') AS paymentMethod,
          record.tribute_name AS tributeName, record.ticket_purchase_id AS ticketPurchaseId,
          CASE WHEN de.donation_id IS NOT NULL AND record.status = 'pending' THEN 'expired' ELSE record.status END AS status,
          (SELECT pa.processor_fee_cents FROM payment_attempts pa
           WHERE pa.payment_type = 'donation' AND pa.resource_id = record.id
           ORDER BY pa.created_at DESC LIMIT 1) AS processorFeeCents
         FROM donations record LEFT JOIN donation_expirations de ON de.donation_id = record.id
         ${pageFilter}`,
          ...bindings,
        )
        .toArray(),
    );
    return {
      source: input.source,
      nextCursor,
      rows: page.map((row) => ({ ...row, anonymous: row.anonymous === 1 })),
    };
  }

  const { page, nextCursor } = reportPage(
    storage.sql
      .exec<TicketRow>(
        `SELECT record.id, record.created_at AS createdAt, record.buyer_name AS buyerName,
         record.buyer_email AS buyerEmail, record.event_title AS eventTitle,
         record.bundle_title AS bundleTitle, record.quantity, record.status,
         record.amount_paid_cents AS amountPaidCents, record.fee_cents AS feeCents,
         record.donation_amount_cents AS donationAmountCents, record.donation_fee_cents AS donationFeeCents,
         record.provider_session_id AS providerSessionId,
         (SELECT pa.processor_fee_cents FROM payment_attempts pa
          WHERE pa.payment_type IN ('ticket', 'bundle') AND pa.resource_id = record.id
          ORDER BY pa.created_at DESC LIMIT 1) AS processorFeeCents
       FROM ticket_purchases record ${pageFilter}`,
        ...bindings,
      )
      .toArray(),
  );
  return {
    source: input.source,
    nextCursor,
    rows: page.map(({ providerSessionId, ...row }) => ({
      ...row,
      checkoutMode: ticketPurchaseCheckoutMode(providerSessionId),
    })),
  };
}

export function readCommerceReportFirstSale(
  storage: DurableObjectStorage,
  input: FirstSaleRequest & { readonly organizationId: string },
): { readonly firstSaleAt: string | null } | null {
  if (identity(storage)?.organizationId !== input.organizationId) return null;
  const target = input.kind === "concert" ? "event_id = ? AND bundle_id IS NULL" : "bundle_id = ?";
  // Separate indexed lookups for paid and refunded orders avoid sorting a concert's full history.
  const firstSaleAt = storage.sql
    .exec<{ firstSaleAt: string | null }>(
      `SELECT MIN(createdAt) AS firstSaleAt FROM (
       SELECT (SELECT created_at FROM ticket_purchases WHERE ${target} AND status = 'paid' ORDER BY created_at LIMIT 1) AS createdAt
       UNION ALL
       SELECT (SELECT created_at FROM ticket_purchases WHERE ${target} AND status = 'refunded' ORDER BY created_at LIMIT 1)
     )`,
      input.id,
      input.id,
    )
    .one().firstSaleAt;
  return { firstSaleAt };
}
