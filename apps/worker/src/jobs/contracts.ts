import { organizationIdSchema } from "@choir/contracts";
import { z } from "zod";

const jobKindSchema = z.enum([
  "attendance_report",
  "audition_notification",
  "bookkeeping_backfill",
  "communication_delivery",
  "compliance_reminder",
  "contact_import",
  "checkout_reminder",
  "donor_list_reminder",
  "event_reminder",
  "inbound_attachment_cleanup",
  "music_track_import_cleanup",
  "rsvp_follow_up",
  "organization_export",
  "payment_notification",
  "payment_fee_reconciliation",
  "stale_checkout_cleanup",
  "ticket_closeout",
  "ticket_will_call",
  "ticket_gift",
  "ticket_notification",
]);

export const deliveryJobSchema = z.object({
  attempt: z.number().int().min(1).max(10),
  idempotencyKey: z.string().min(1).max(281),
  jobId: z.uuid(),
  kind: jobKindSchema,
  organizationId: organizationIdSchema,
  version: z.literal(1),
});

export type DeliveryJob = z.infer<typeof deliveryJobSchema>;
