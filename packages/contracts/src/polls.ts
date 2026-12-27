import { z } from "zod";
import { requestIdSchema } from "./primitives";
export const publicSeriesNightEventSchema = z.object({
  callTime: z.string(),
  details: z.string(),
  durationMinutes: z.number().int().positive().nullable(),
  id: z.uuid(),
  isCanceled: z.boolean().default(false),
  location: z.string(),
  rsvpDeadlineDate: z.string().nullable().default(null),
  startsAt: z.iso.datetime(),
  timezone: z
    .string()
    .min(1)
    .max(100)
    .refine((timezone) => {
      try {
        new Intl.DateTimeFormat("en-US", { timeZone: timezone });
        return true;
      } catch {
        return false;
      }
    }, "Invalid IANA timezone"),
  title: z.string(),
  venueAddress: z.string(),
  venueName: z.string(),
});

export const publicSeriesNightSchema = z.object({
  canEmergencyCancel: z.boolean().default(false),
  canSubmit: z.boolean(),
  event: publicSeriesNightEventSchema,
  rsvp: z.enum(["Yes", "No", "Pending"]),
  rsvpNote: z.string(),
});

export type PublicSeriesNight = z.infer<typeof publicSeriesNightSchema>;

export const publicRsvpSeriesSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1).max(200),
  nights: z.array(publicSeriesNightSchema).min(2).max(20),
  originEventId: z.uuid(),
});

export type PublicRsvpSeries = z.infer<typeof publicRsvpSeriesSchema>;

export const publicRsvpDetailsResponseSchema = z.object({
  canEmergencyCancel: z.boolean().default(false),
  canSubmit: z.boolean(),
  event: z.object({
    callTime: z.string(),
    details: z.string(),
    durationMinutes: z.number().int().positive().nullable(),
    id: z.uuid(),
    location: z.string(),
    startsAt: z.iso.datetime(),
    // Required: older servers fail parsing instead of displaying a misleading UTC fallback.
    timezone: z
      .string()
      .min(1)
      .max(100)
      .refine((timezone) => {
        try {
          new Intl.DateTimeFormat("en-US", { timeZone: timezone });
          return true;
        } catch {
          return false;
        }
      }, "Invalid IANA timezone"),
    title: z.string(),
    type: z.enum(["Performance", "Rehearsal", "Other"]),
    venueAddress: z.string(),
    venueName: z.string(),
  }),
  profileId: z.uuid(),
  profileName: z.string(),
  rsvp: z.enum(["Yes", "No", "Pending"]),
  rsvpNote: z.string(),
  series: publicRsvpSeriesSchema.nullable().optional(),
});

export type PublicRsvpDetailsResponse = z.infer<typeof publicRsvpDetailsResponseSchema>;

export const publicQuickRsvpRequestSchema = z.object({
  emergencyCancel: z.boolean().default(false),
  rsvp: z.enum(["Yes", "No", "Pending"]),
  rsvpNote: z.string().trim().max(2_000).default(""),
  token: z.string().min(1).max(4_096),
});

export type PublicQuickRsvpRequest = z.infer<typeof publicQuickRsvpRequestSchema>;

export const generateRsvpTokensRequestSchema = z.object({
  eventId: z.uuid(),
  profileIds: z.array(z.uuid()).min(1).max(500),
});

export type GenerateRsvpTokensRequest = z.infer<typeof generateRsvpTokensRequestSchema>;

export const generateRsvpTokensResponseSchema = z.object({
  tokens: z.record(z.uuid(), z.string().min(1).max(4_096)),
});

export type GenerateRsvpTokensResponse = z.infer<typeof generateRsvpTokensResponseSchema>;

export const organizationPollOptionSchema = z.object({
  id: z.uuid(),
  label: z.string().trim().min(1).max(500),
  sortOrder: z.number().int().nonnegative().default(0),
});

export type OrganizationPollOption = z.infer<typeof organizationPollOptionSchema>;

export const organizationPollRequestSchema = z
  .object({
    archivedAt: z.union([z.literal(""), z.iso.datetime()]).default(""),
    description: z.string().trim().max(10_000).default(""),
    expiresAt: z.iso.datetime(),
    multipleChoice: z.boolean().default(false),
    options: z.array(organizationPollOptionSchema).min(2).max(100),
    title: z.string().trim().min(1).max(500),
  })
  .superRefine((poll, context) => {
    const seenIds = new Set<string>();
    poll.options.forEach((option, index) => {
      if (seenIds.has(option.id)) {
        context.addIssue({
          code: "custom",
          message: "Poll option IDs must be unique.",
          path: ["options", index, "id"],
        });
        return;
      }
      seenIds.add(option.id);
    });
  });

export type OrganizationPollRequest = z.infer<typeof organizationPollRequestSchema>;

export const organizationPollSchema = organizationPollRequestSchema.extend({
  createdAt: z.iso.datetime(),
  createdBy: z.string().min(1),
  id: z.uuid(),
  updatedAt: z.iso.datetime(),
});

export type OrganizationPoll = z.infer<typeof organizationPollSchema>;

export const organizationPollOptionTallySchema = z.object({
  count: z.number().int().nonnegative(),
  id: z.uuid(),
  label: z.string(),
});

export type OrganizationPollOptionTally = z.infer<typeof organizationPollOptionTallySchema>;

export const organizationPollSummarySchema = z.object({
  archivedAt: z.string(),
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  id: z.uuid(),
  optionTallies: z.array(organizationPollOptionTallySchema).default([]),
  responseCount: z.number().int().nonnegative(),
  title: z.string(),
});

export const organizationPollSummariesResponseSchema = z.object({
  polls: z.array(organizationPollSummarySchema).max(500),
  requestId: requestIdSchema,
});

export type OrganizationPollSummary = z.infer<typeof organizationPollSummarySchema>;
export type OrganizationPollSummariesResponse = z.infer<
  typeof organizationPollSummariesResponseSchema
>;

export const organizationPollArchiveResponseSchema = z.object({
  archivedAt: z.iso.datetime(),
  id: z.uuid(),
  requestId: requestIdSchema.optional(),
});

export type OrganizationPollArchiveResponse = z.infer<typeof organizationPollArchiveResponseSchema>;

export const organizationPollRespondentSchema = z.object({
  profileId: z.uuid(),
  profileName: z.string(),
  respondedAt: z.iso.datetime(),
  voicePart: z.string(),
});

export type OrganizationPollRespondent = z.infer<typeof organizationPollRespondentSchema>;

export const organizationPollResultOptionSchema = z.object({
  count: z.number().int().nonnegative(),
  id: z.uuid(),
  label: z.string(),
  percentage: z.number().min(0).max(100),
  respondents: z.array(organizationPollRespondentSchema),
  sortOrder: z.number().int().nonnegative(),
});

export type OrganizationPollResultOption = z.infer<typeof organizationPollResultOptionSchema>;

export const organizationPollResultsResponseSchema = z.object({
  archivedAt: z.string(),
  createdAt: z.iso.datetime(),
  description: z.string(),
  expiresAt: z.iso.datetime(),
  multipleChoice: z.boolean(),
  options: z.array(organizationPollResultOptionSchema),
  pollId: z.uuid(),
  requestId: requestIdSchema,
  title: z.string(),
  totalResponses: z.number().int().nonnegative(),
});

export type OrganizationPollResultsResponse = z.infer<typeof organizationPollResultsResponseSchema>;

export const organizationPollResponseSchema = z.object({
  optionIds: z.array(z.uuid()).min(1).max(100),
  profileId: z.uuid(),
  profileName: z.string(),
});

export type OrganizationPollResponse = z.infer<typeof organizationPollResponseSchema>;

export const publicPollDetailsResponseSchema = z.object({
  canSubmit: z.boolean(),
  description: z.string(),
  expiresAt: z.iso.datetime(),
  multipleChoice: z.boolean(),
  options: z.array(organizationPollOptionSchema),
  pollId: z.uuid(),
  profileId: z.string(),
  profileName: z.string(),
  responseOptionIds: z.array(z.uuid()),
  title: z.string(),
});

export type PublicPollDetailsResponse = z.infer<typeof publicPollDetailsResponseSchema>;

export const publicPollSubmitRequestSchema = z.object({
  optionIds: z.array(z.uuid()).min(1).max(100),
  token: z.string().min(1).max(4_096),
});

export type PublicPollSubmitRequest = z.infer<typeof publicPollSubmitRequestSchema>;

export const generatePollTokensRequestSchema = z.object({
  pollId: z.uuid(),
  profileIds: z.array(z.uuid()).min(1).max(500),
});

export type GeneratePollTokensRequest = z.infer<typeof generatePollTokensRequestSchema>;

export const generatePollTokensResponseSchema = z.object({
  tokens: z.record(z.uuid(), z.string().min(1).max(4_096)),
});

export type GeneratePollTokensResponse = z.infer<typeof generatePollTokensResponseSchema>;
