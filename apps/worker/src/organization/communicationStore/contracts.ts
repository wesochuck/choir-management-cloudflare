import {
  COMMUNICATION_RECIPIENTS_MAX,
  communicationAudienceRequestSchema,
  communicationDraftRequestSchema,
  communicationReachSchema,
  communicationRecipientSubjectSchema,
  communicationSendRequestSchema,
  communicationTemplateRequestSchema,
  notificationKindSchema,
} from "@choir/contracts";
import type { SqlStorageValue } from "@cloudflare/workers-types";
import { z } from "zod";

export const MAX_COMMUNICATION_DELIVERIES = COMMUNICATION_RECIPIENTS_MAX * 2;
export const COMMUNICATION_DELIVERY_BATCH_SIZE = 50;

export const upcomingPerformancesContextInputSchema = z.object({
  includeUnpublished: z.boolean(),
  organizationId: z.string().min(1).max(128),
});
export type UpcomingPerformancesContextInput = z.infer<
  typeof upcomingPerformancesContextInputSchema
>;

/**
 * Narrow storage surface for audience resolution (mirrors ContactStoreStorage).
 * Real Durable Object storage satisfies this structurally; tests implement it
 * against real migrated SQLite without type assertions.
 */
export interface CommunicationAudienceStorage {
  readonly sql: {
    exec<T extends Record<string, SqlStorageValue> = Record<string, SqlStorageValue>>(
      query: string,
      ...bindings: readonly unknown[]
    ): { toArray(): T[] };
  };
}

const contextSchema = z.object({
  actorUserId: z.string().min(1).max(128),
  organizationId: z.string().min(1).max(128),
  requestId: z.uuid(),
});
export const audienceOperationSchema = contextSchema.pick({ organizationId: true }).extend({
  audience: communicationAudienceRequestSchema,
  includeEmailCopies: z.boolean().default(true),
});
function refineCarrierProfileId(
  value: {
    readonly profileId: string;
    readonly subject?: z.infer<typeof communicationRecipientSubjectSchema> | undefined;
  },
  ctx: z.RefinementCtx,
): void {
  if (value.subject?.kind === "user") return;
  if (!z.uuid().safeParse(value.profileId).success) {
    ctx.addIssue({
      code: "custom",
      message: "Invalid UUID",
      path: ["profileId"],
    });
  }
}

export const recipientSchema = z
  .object({
    email: z.string().max(320),
    name: z.string().min(1).max(200),
    phone: z.string().max(40),
    profileId: z.string().min(1).max(160),
    /**
     * Typed recipient subject (Phase 6 expand). Optional so pre-subject queued
     * payloads and historical fixtures still parse; absent subjects adapt to
     * `{ kind: "profile", profileId }` via the `profileId` carrier.
     */
    subject: communicationRecipientSubjectSchema.optional(),
    unsubscribeUrl: z.url().max(4_096).nullable(),
  })
  .superRefine(refineCarrierProfileId);
export const unsubscribeOperationSchema = z.object({
  organizationId: z.string().min(1).max(128),
  profileId: z.uuid(),
  requestId: z.uuid(),
});
export const unsubscribeContactOperationSchema = z.object({
  contactId: z.uuid(),
  organizationId: z.string().min(1).max(128),
  requestId: z.uuid(),
});
export const inboxNotificationSchema = z.object({
  body: z.string().max(1_000),
  destinationPath: z.string().max(500).nullable(),
  kind: notificationKindSchema,
  originalOccurredAt: z.iso.datetime(),
  sourceKey: z.string().min(1).max(256),
  title: z.string().min(1).max(200),
});
export type InboxNotification = z.infer<typeof inboxNotificationSchema>;

export const communicationAutomationSchema = z.object({
  eventId: z.uuid(),
  eventType: z.string().min(1).max(64),
  kind: z.enum([
    "event_reminder",
    "rsvp_follow_up",
    "ticket_closeout",
    "ticket_will_call",
    "donor_list_reminder",
  ]),
});
export const saveOperationSchema = contextSchema.extend({
  action: z.literal("save-draft"),
  message: communicationDraftRequestSchema,
  messageId: z.uuid(),
  reach: communicationReachSchema,
});
export const sendOperationSchema = contextSchema
  .extend({
    action: z.literal("send"),
    actorType: z
      .enum(["organization_member", "organization_system"])
      .default("organization_member"),
    actorUserName: z.string().trim().min(1).max(200).optional(),
    automation: communicationAutomationSchema.optional(),
    jobId: z.uuid(),
    dedupeKey: z.string().trim().min(1).max(256).optional(),
    inboxNotification: inboxNotificationSchema.optional(),
    message: communicationSendRequestSchema,
    messageId: z.uuid(),
    recipients: z.array(recipientSchema).max(COMMUNICATION_RECIPIENTS_MAX),
    ticketBuyerPurchasesOverLimit: z.number().int().nonnegative().default(0),
    undeliverableTicketBuyerPurchases: z.number().int().nonnegative().default(0),
    audienceOverLimit: z.boolean().default(false),
  })
  .superRefine((value, refinementContext) => {
    const recipientLimit = COMMUNICATION_RECIPIENTS_MAX;
    if (value.recipients.length > recipientLimit) {
      refinementContext.addIssue({
        code: "too_big",
        maximum: recipientLimit,
        origin: "array",
        path: ["recipients"],
        type: "array",
        inclusive: true,
        message: `A communication cannot contain more than ${String(recipientLimit)} recipients.`,
      });
    }
    if (
      value.message.audience.ticketBuyerMode === "ticket_service" &&
      value.ticketBuyerPurchasesOverLimit > 0
    ) {
      refinementContext.addIssue({
        code: "custom",
        message: `The complete ticket-holder audience exceeds the ${String(COMMUNICATION_RECIPIENTS_MAX)}-recipient message limit.`,
        path: ["ticketBuyerPurchasesOverLimit"],
      });
    }
    if (value.audienceOverLimit) {
      refinementContext.addIssue({
        code: "custom",
        message: "The audience exceeds the 10,000-recipient limit.",
        path: ["audienceOverLimit"],
      });
    }
    const deliveryCount = value.recipients.reduce(
      (count, recipient) =>
        count +
        (value.message.channel !== "SMS" && recipient.email ? 1 : 0) +
        (value.message.channel !== "Email" && recipient.phone ? 1 : 0),
      0,
    );
    if (deliveryCount > MAX_COMMUNICATION_DELIVERIES) {
      refinementContext.addIssue({
        code: "too_big",
        maximum: MAX_COMMUNICATION_DELIVERIES,
        origin: "number",
        path: ["recipients"],
        type: "number",
        inclusive: true,
        message: "A communication cannot contain more than 20,000 deliveries.",
      });
    }
  });
export const retryOperationSchema = contextSchema.extend({
  action: z.literal("retry"),
  jobId: z.uuid(),
  messageId: z.uuid(),
});
export const saveTemplateOperationSchema = contextSchema.extend({
  action: z.literal("save-template"),
  template: communicationTemplateRequestSchema,
  templateId: z.uuid(),
});
export const updateTemplateOperationSchema = contextSchema.extend({
  action: z.literal("update-template"),
  template: communicationTemplateRequestSchema,
  templateId: z.uuid(),
});
export const resetTemplateToSystemDefaultOperationSchema = contextSchema.extend({
  action: z.literal("reset-template-to-system-default"),
  templateId: z.uuid(),
});
export const deleteTemplateOperationSchema = contextSchema.extend({
  action: z.literal("delete-template"),
  templateId: z.uuid(),
});
export const deleteDraftOperationSchema = contextSchema.extend({
  action: z.literal("delete-draft"),
  messageId: z.uuid(),
});
export const cancelOperationSchema = contextSchema.extend({
  action: z.literal("cancel"),
  messageId: z.uuid(),
});
export const deliveryResultOperationSchema = z.object({
  action: z.literal("delivery-result"),
  jobId: z.uuid(),
  organizationId: z.string().min(1).max(128),
  results: z
    .array(
      z.object({
        deliveryId: z.uuid(),
        failureDetail: z.string().max(4_000),
        providerMessageId: z.string().max(500).nullable(),
        renderedSubject: z.string().max(1_000).nullable().optional(),
        status: z.enum(["failed", "sent", "suppressed"]),
      }),
    )
    .max(1_000),
});
export const operationSchema = z.discriminatedUnion("action", [
  saveOperationSchema,
  sendOperationSchema,
  retryOperationSchema,
  saveTemplateOperationSchema,
  updateTemplateOperationSchema,
  resetTemplateToSystemDefaultOperationSchema,
  deleteTemplateOperationSchema,
  deleteDraftOperationSchema,
  cancelOperationSchema,
  deliveryResultOperationSchema,
]);

export interface IdentityRow {
  readonly [column: string]: SqlStorageValue;
  readonly organizationId: string;
}
export interface CandidateRow {
  readonly [column: string]: SqlStorageValue;
  readonly displayName: string;
  readonly doNotEmail: number;
  readonly email: string;
  readonly emailSuppressed: number;
  readonly globalStatus: "Active" | "Idle" | "Inactive";
  readonly id: string;
  readonly phone: string;
  readonly rsvp: "No" | "Pending" | "Yes";
  readonly voicePart: string;
}
export interface ConfigurationRow {
  readonly [column: string]: SqlStorageValue;
  readonly rosterConfigurationJson: string;
}
export interface MessageRow {
  readonly [column: string]: SqlStorageValue;
  readonly audienceJson: string;
  readonly canceledAt: string | null;
  readonly channel: "Both" | "Email" | "SMS";
  readonly contentMarkdown: string;
  readonly createdAt: string;
  readonly draftRevision?: number;
  readonly eventPromotionJson?: string | null;
  readonly id: string;
  readonly inboundRelayJson?: string | null;
  readonly issuesReviewedAt?: string | null;
  readonly reachJson: string;
  readonly queuedByUserId?: string | null;
  readonly queuedByName?: string | null;
  readonly sentAt: string | null;
  readonly status: "Draft" | "Failed" | "Queued" | "Sent";
  readonly subject: string;
  readonly updatedAt: string;
}

export interface DeliveryRow {
  readonly [column: string]: SqlStorageValue;
  readonly attempts: number;
  readonly channel: "email" | "sms";
  readonly destination: string;
  readonly failureDetail: string;
  readonly id: string;
  readonly messageId: string;
  readonly profileId: string;
  readonly providerEventAt: string | null;
  readonly providerReason: string;
  readonly providerStatus:
    "accepted" | "bounced" | "complained" | "deferred" | "delivered" | "failed" | "rejected" | null;
  readonly recipientName: string;
  /** Nullable JSON-encoded CommunicationRecipientSubject; NULL = legacy profile. */
  readonly recipientSubjectJson?: string | null;
  readonly status: "failed" | "processing" | "queued" | "sent" | "suppressed";
  readonly unsubscribeUrl: string | null;
  readonly updatedAt: string;
}
export interface TemplateRow {
  readonly [column: string]: SqlStorageValue;
  readonly channel: "Both" | "Email" | "SMS";
  readonly contentMarkdown: string;
  readonly createdAt: string;
  readonly id: string;
  readonly isSystem: number;
  readonly subject: string;
  readonly title: string;
  readonly updatedAt: string;
}

export const messageColumns = `id, channel, status, subject, content_markdown AS contentMarkdown,
  audience_json AS audienceJson, reach_json AS reachJson, created_at AS createdAt,
  updated_at AS updatedAt, sent_at AS sentAt, canceled_at AS canceledAt,
  event_promotion_json AS eventPromotionJson, draft_revision AS draftRevision,
  queued_by_user_id AS queuedByUserId, queued_by_name AS queuedByName,
  issues_reviewed_at AS issuesReviewedAt, inbound_relay_json AS inboundRelayJson`;

export const deliveryJobResponseSchema = z.object({
  attachments: z
    .array(
      z.object({
        contentType: z.string().min(1).max(128),
        filename: z.string().min(1).max(255),
        id: z.uuid(),
        r2Key: z.string().min(1).max(512),
        sizeBytes: z.number().int().positive(),
      }),
    )
    .max(10)
    .optional(),
  automation: communicationAutomationSchema.nullable().default(null),
  contentMarkdown: z.string().max(100_000),
  inboundRelay: z
    .object({
      aliasId: z.uuid().nullable(),
      aliasLabel: z.string().max(120),
      attachmentCount: z.number().int().nonnegative().default(0),
      hasAttachments: z.boolean().default(false),
      replyToEmail: z.email().max(320),
      replyToName: z.string().max(200),
      sanitizedHtml: z.string().max(120_000).nullable().default(null),
      senderEmail: z.string().max(320),
      senderName: z.string().max(200),
      sourceMessageId: z.string().max(512).nullable().default(null),
    })
    .nullable()
    .optional(),
  ticketServiceNotice: z.boolean().default(false),
  context: z
    .object({
      eventId: z.uuid(),
      eventCallTime: z.string(),
      eventDate: z.string(),
      eventDetails: z.string(),
      eventLocation: z.string(),
      eventLocationText: z.string().default(""),
      eventTitle: z.string(),
      eventType: z.string(),
      eventTicketPath: z.string().max(320).default(""),
      setlist: z.string(),
    })
    .nullable(),
  deliveries: z
    .array(
      z
        .object({
          channel: z.enum(["email", "sms"]),
          destination: z.string().min(1).max(320),
          id: z.uuid(),
          profileId: z.string().min(1).max(160),
          recipientName: z.string().min(1).max(200),
          subject: communicationRecipientSubjectSchema.optional(),
          unsubscribeUrl: z.url().max(4_096).nullable(),
        })
        .superRefine(refineCarrierProfileId),
    )
    .max(COMMUNICATION_DELIVERY_BATCH_SIZE),
  messageId: z.uuid(),
  practicePlayerLinkLifetimeDays: z.number().int().min(1).max(3_650).default(180).optional(),
  subject: z.string().max(300),
  upcomingPerformancesContext: z
    .object({
      includeInternalNotes: z.boolean().default(false).optional(),
      performances: z.array(
        z.object({
          callTime: z.string().default("").optional(),
          details: z.string().default(""),
          doorsOpenTime: z.string().default("").optional(),
          hasPracticeTracks: z.boolean().default(false).optional(),
          id: z.uuid(),
          isTicketingEnabled: z.boolean(),
          location: z.string(),
          publicDetails: z.string().default("").optional(),
          publishOnWebsite: z.boolean(),
          rsvpDeadlineDate: z.string().nullable().default(null).optional(),
          setList: z
            .array(
              z.object({
                title: z.string(),
                type: z.string().optional(),
              }),
            )
            .default([])
            .optional(),
          setListApproved: z.boolean().default(false).optional(),
          startsAt: z.iso.datetime(),
          ticketSlug: z.string().nullable().optional(),
          title: z.string(),
          type: z.enum(["Performance", "Rehearsal", "Other"]),
          venueAddress: z.string().default(""),
          venueName: z.string().default(""),
        }),
      ),
      timezone: z.string().min(1).max(100),
    })
    .nullable()
    .optional(),
});
