import { z } from "zod";
import { duesPaymentMethodSchema, duesStatusSchema } from "./seasons";

// Leave one SQL bind parameter for the season ID.
export const CASH_DUES_LOOKUP_LIMIT = 75;

export const cashDuesBatchRequestSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("lookup"),
    seasonId: z.uuid(),
    profileIds: z.array(z.uuid()).min(1).max(CASH_DUES_LOOKUP_LIMIT),
  }),
  z.object({
    action: z.literal("record"),
    seasonId: z.uuid(),
    profileId: z.uuid(),
    entryId: z.uuid(),
    batchId: z.uuid(),
    amountCents: z.number().int().positive(),
  }),
  z.object({
    action: z.literal("correct"),
    seasonId: z.uuid(),
    profileId: z.uuid(),
    entryId: z.uuid(),
    reason: z.string().trim().min(1).max(300),
  }),
]);
export type CashDuesBatchRequest = z.infer<typeof cashDuesBatchRequestSchema>;

const cashDuesRowSchema = z.object({
  id: z.uuid(),
  profileId: z.uuid(),
  amountCents: z.number().int().nonnegative(),
  status: duesStatusSchema,
  paymentMethod: duesPaymentMethodSchema,
  correctable: z.boolean(),
});
export const cashDuesBatchResultSchema = z.object({
  rows: z.array(cashDuesRowSchema).max(CASH_DUES_LOOKUP_LIMIT),
});
export type CashDuesRow = z.infer<typeof cashDuesRowSchema>;
