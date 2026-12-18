import { z } from "zod";
import { requestIdSchema } from "./primitives";

export const inboundEmailAliasKindSchema = z.enum(["event_rsvp", "roster_group", "contact_list"]);
export const inboundEmailAliasRsvpFilterSchema = z.enum(["All", "Yes", "No", "Pending"]);
export const inboundEmailAliasGlobalStatusSchema = z.enum(["Active", "Idle", "Inactive"]);

export const inboundEmailEventStatusSchema = z.enum([
  "queued",
  "rejected_no_recipients",
  "rejected_event_unavailable",
  "rejected_rate_limited",
  "rejected_size_or_attachment",
  "rejected_recipient_limit",
  "rejected_module_disabled",
  "rejected_alias_disabled",
]);

export const inboundEmailRoutingTagSchema = z
  .string()
  .trim()
  .min(3)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

export const inboundEmailAliasSchema = z.object({
  contactListId: z.uuid().nullable().default(null),
  contactListName: z.string().max(200).nullable().default(null),
  contactListUnavailable: z.boolean().default(false),
  createdAt: z.iso.datetime(),
  createdBy: z.string().min(1).max(128),
  emailAddress: z.email().max(320).nullable(),
  enabled: z.boolean(),
  eventId: z.uuid().nullable(),
  eventStartsAt: z.iso.datetime().nullable().default(null),
  eventTitle: z.string().max(500).nullable().default(null),
  eventType: z.enum(["Performance", "Rehearsal", "Other"]).nullable().default(null),
  eventUnavailable: z.boolean().default(false),
  globalStatuses: z.array(inboundEmailAliasGlobalStatusSchema).min(1).max(3),
  id: z.uuid(),
  kind: inboundEmailAliasKindSchema,
  label: z.string().trim().min(1).max(120),
  lastUsedAt: z.iso.datetime().nullable(),
  routingTag: inboundEmailRoutingTagSchema,
  rsvpFilter: inboundEmailAliasRsvpFilterSchema,
  updatedAt: z.iso.datetime(),
  voiceParts: z.array(z.string().trim().min(1).max(80)).max(100),
});

export const inboundEmailAliasCreateRequestSchema = z
  .object({
    contactListId: z.uuid().nullable().default(null),
    enabled: z.boolean().default(true),
    eventId: z.uuid().nullable().default(null),
    globalStatuses: z.array(inboundEmailAliasGlobalStatusSchema).min(1).max(3).default(["Active"]),
    kind: inboundEmailAliasKindSchema,
    label: z.string().trim().min(1).max(120),
    rsvpFilter: inboundEmailAliasRsvpFilterSchema.default("Yes"),
    voiceParts: z.array(z.string().trim().min(1).max(80)).max(100).default([]),
  })
  .superRefine((value, context) => {
    if (value.kind === "event_rsvp" && value.eventId === null) {
      context.addIssue({
        code: "custom",
        message: "Select an event for an event RSVP email-in address.",
        path: ["eventId"],
      });
    }
    if (value.kind === "roster_group" && value.eventId !== null) {
      context.addIssue({
        code: "custom",
        message: "A roster group email-in address cannot be linked to an event.",
        path: ["eventId"],
      });
    }
    if (value.kind === "roster_group" && value.rsvpFilter !== "All") {
      context.addIssue({
        code: "custom",
        message: "Roster group email-in addresses cannot filter by RSVP status.",
        path: ["rsvpFilter"],
      });
    }
    if (value.kind === "contact_list" && value.contactListId === null) {
      context.addIssue({
        code: "custom",
        message: "Select a contact list for a contact list email-in address.",
        path: ["contactListId"],
      });
    }
    if (value.kind === "contact_list" && value.eventId !== null) {
      context.addIssue({
        code: "custom",
        message: "A contact list email-in address cannot be linked to an event.",
        path: ["eventId"],
      });
    }
    if (value.kind === "contact_list" && value.rsvpFilter !== "All") {
      context.addIssue({
        code: "custom",
        message: "Contact list email-in addresses cannot filter by RSVP status.",
        path: ["rsvpFilter"],
      });
    }
    if (value.kind !== "contact_list" && value.contactListId !== null) {
      context.addIssue({
        code: "custom",
        message: "Only contact list email-in addresses can reference a contact list.",
        path: ["contactListId"],
      });
    }
  });

export const inboundEmailAliasUpdateRequestSchema = z.object({
  contactListId: z.uuid().nullable().optional(),
  enabled: z.boolean().optional(),
  globalStatuses: z.array(inboundEmailAliasGlobalStatusSchema).min(1).max(3).optional(),
  label: z.string().trim().min(1).max(120).optional(),
  rsvpFilter: inboundEmailAliasRsvpFilterSchema.optional(),
  voiceParts: z.array(z.string().trim().min(1).max(80)).max(100).optional(),
});

export const inboundEmailEventSchema = z.object({
  aliasId: z.uuid().nullable(),
  aliasLabel: z.string().max(120),
  attachmentCount: z.number().int().nonnegative(),
  id: z.uuid(),
  messageId: z.uuid().nullable(),
  receivedAt: z.iso.datetime(),
  recipientCount: z.number().int().nonnegative(),
  rejectionReason: z.string().max(500),
  routingTag: z.string().max(64),
  senderEmail: z.string().max(320),
  senderName: z.string().max(200),
  status: inboundEmailEventStatusSchema,
  subject: z.string().max(300),
});

export const inboundEmailAliasesResponseSchema = z.object({
  aliases: z.array(inboundEmailAliasSchema).max(200),
  configured: z.boolean(),
  inboundBaseAddress: z.email().max(320).nullable(),
  recentEvents: z.array(inboundEmailEventSchema).max(50),
  requestId: requestIdSchema,
});

export const inboundEmailAliasResponseSchema = z.object({
  alias: inboundEmailAliasSchema,
  requestId: requestIdSchema,
});

export const inboundEmailAliasDeleteResponseSchema = z.object({
  id: z.uuid(),
  requestId: requestIdSchema,
  status: z.literal("deleted"),
});

export const inboundEmailEventsResponseSchema = z.object({
  events: z.array(inboundEmailEventSchema).max(100),
  nextCursor: z.string().max(256).nullable(),
  requestId: requestIdSchema,
});

export const communicationInboundRelaySummarySchema = z.object({
  aliasId: z.uuid().nullable(),
  aliasLabel: z.string().max(120),
  attachmentCount: z.number().int().nonnegative().default(0),
  senderEmail: z.string().max(320),
  senderName: z.string().max(200),
});

export type CommunicationInboundRelaySummary = z.infer<
  typeof communicationInboundRelaySummarySchema
>;
export type InboundEmailAlias = z.infer<typeof inboundEmailAliasSchema>;
export type InboundEmailAliasCreateRequest = z.infer<typeof inboundEmailAliasCreateRequestSchema>;
export type InboundEmailAliasDeleteResponse = z.infer<typeof inboundEmailAliasDeleteResponseSchema>;
export type InboundEmailAliasGlobalStatus = z.infer<typeof inboundEmailAliasGlobalStatusSchema>;
export type InboundEmailAliasKind = z.infer<typeof inboundEmailAliasKindSchema>;
export type InboundEmailAliasResponse = z.infer<typeof inboundEmailAliasResponseSchema>;
export type InboundEmailAliasRsvpFilter = z.infer<typeof inboundEmailAliasRsvpFilterSchema>;
export type InboundEmailAliasUpdateRequest = z.infer<typeof inboundEmailAliasUpdateRequestSchema>;
export type InboundEmailAliasesResponse = z.infer<typeof inboundEmailAliasesResponseSchema>;
export type InboundEmailEvent = z.infer<typeof inboundEmailEventSchema>;
export type InboundEmailEventStatus = z.infer<typeof inboundEmailEventStatusSchema>;
export type InboundEmailEventsResponse = z.infer<typeof inboundEmailEventsResponseSchema>;
