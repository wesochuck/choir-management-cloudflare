import { z } from "zod";
import { donationRecordSchema } from "./donations";
import { requestIdSchema } from "./primitives";
import { organizationTicketOrderSchema } from "./ticketing";

const reportSourceSchema = z.enum(["donations", "tickets", "dues"]);
const reportTimestampSchema = z.iso.datetime();
const reportCursorSchema = z.object({ createdAt: reportTimestampSchema, id: z.uuid() });

export const commerceReportPageRequestSchema = z
  .object({
    source: reportSourceSchema,
    from: reportTimestampSchema,
    before: reportTimestampSchema,
    cursorDate: reportTimestampSchema.optional(),
    cursorId: z.uuid().optional(),
  })
  .refine(({ from, before, cursorDate, cursorId }) => {
    const fromMs = Date.parse(from);
    const beforeMs = Date.parse(before);
    if (fromMs >= beforeMs) return false;
    if (cursorDate === undefined) return cursorId === undefined;
    const cursorMs = Date.parse(cursorDate);
    return Boolean(cursorId) && cursorMs >= fromMs && cursorMs < beforeMs;
  });

const reportDonationSchema = donationRecordSchema.pick({
  amountCents: true,
  anonymous: true,
  buyerEmail: true,
  buyerName: true,
  createdAt: true,
  feeCents: true,
  id: true,
  paymentMethod: true,
  processorFeeCents: true,
  status: true,
  ticketPurchaseId: true,
  tributeName: true,
});

const reportTicketOrderSchema = organizationTicketOrderSchema.pick({
  amountPaidCents: true,
  bundleTitle: true,
  buyerEmail: true,
  buyerName: true,
  checkoutMode: true,
  createdAt: true,
  donationAmountCents: true,
  donationFeeCents: true,
  eventTitle: true,
  feeCents: true,
  id: true,
  processorFeeCents: true,
  quantity: true,
  status: true,
});

const reportDuesSchema = z.object({
  id: z.uuid(),
  createdAt: reportTimestampSchema,
  buyerName: z.string(),
  buyerEmail: z.string(),
  seasonName: z.string(),
  amountCents: z.number().int().nonnegative(),
  feeCents: z.number().int().nonnegative(),
  processorFeeCents: z.number().int().nonnegative().nullable(),
  paymentMethod: z.enum(["cash", "stripe", "fake"]),
  status: z.enum(["paid", "refunded"]),
});

export type CommerceReportDues = z.infer<typeof reportDuesSchema>;

const pageFields = { nextCursor: reportCursorSchema.nullable(), requestId: requestIdSchema };

export const commerceReportPageResponseSchema = z.discriminatedUnion("source", [
  z.object({
    ...pageFields,
    source: z.literal("dues"),
    rows: z.array(reportDuesSchema).max(100),
  }),
  z.object({
    ...pageFields,
    source: z.literal("donations"),
    rows: z.array(reportDonationSchema).max(100),
  }),
  z.object({
    ...pageFields,
    source: z.literal("tickets"),
    rows: z.array(reportTicketOrderSchema).max(100),
  }),
]);

export const commerceReportFirstSaleRequestSchema = z.object({
  kind: z.enum(["concert", "bundle"]),
  id: z.uuid(),
});

export const commerceReportFirstSaleResponseSchema = z.object({
  firstSaleAt: reportTimestampSchema.nullable(),
  requestId: requestIdSchema,
});

export type CommerceReportDonation = z.infer<typeof reportDonationSchema>;
export type CommerceReportTicketOrder = z.infer<typeof reportTicketOrderSchema>;
