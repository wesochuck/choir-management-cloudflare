import { publicWebsitePagesSchema, validatePublicWebsiteSettingsSize } from "./publicWebsitePages";
import {
  publicWebsiteExternalNavLinkSchema,
  publicWebsiteSocialLinkSchema,
  publicWebsiteThemeSchema,
  websiteImageCropSchema,
  websiteSectionsSchema,
} from "./publicWebsiteSections";
import { z } from "zod";
export const organizationSetListItemSchema = z.object({
  composer: z.string().trim().max(300).optional(),
  cueInstruction: z.string().trim().max(1_000).optional(),
  cueKind: z.enum(["timed", "quick"]).optional(),
  duration: z.string().trim().max(20).optional(),
  id: z.string().trim().min(1).max(128).optional(),
  isFeaturedNumber: z.boolean().optional(),
  notes: z.string().trim().max(10_000).optional(),
  performerCredits: z
    .array(
      z.discriminatedUnion("kind", [
        z.object({
          displayName: z.string().trim().min(1).max(200),
          kind: z.literal("guest"),
        }),
        z.object({
          displayName: z.string().trim().min(1).max(200),
          kind: z.literal("profile"),
          profileId: z.uuid(),
        }),
      ]),
    )
    .max(100)
    .optional(),
  pieceId: z.uuid().optional(),
  soloSmallGroup: z.boolean().optional(),
  title: z.string().trim().min(1).max(300),
  type: z.enum(["intermission", "song"]).optional(),
});

export const otherEventAudienceSchema = z.object({
  profileIds: z.array(z.uuid()).max(500).default([]).optional(),
  type: z.enum(["everyone", "targeted"]).default("everyone"),
  voiceParts: z.array(z.string().trim().min(1).max(80)).max(100).default([]).optional(),
});

export type OtherEventAudience = z.infer<typeof otherEventAudienceSchema>;

export const organizationEventFieldsSchema = z.object({
  advancePriceCents: z.number().int().nonnegative().max(10_000_000).default(0),
  callTime: z.union([z.literal(""), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)]).default(""),
  dayOfPriceCents: z.number().int().nonnegative().max(10_000_000).default(0),
  details: z.string().max(100_000).default(""),
  doorsOpenTime: z
    .union([z.literal(""), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)])
    .default(""),
  durationMinutes: z.number().int().positive().max(1_440).nullable().default(null),
  exemptFromDonationsProcessing: z.boolean().default(false),
  exemptFromRsvpProcessing: z.boolean().default(false),
  isTicketingEnabled: z.boolean().default(false),
  linkedSeriesId: z.uuid().nullable().default(null).optional(),
  location: z.string().trim().max(2_000).default(""),
  otherEventAudience: otherEventAudienceSchema
    .default({
      profileIds: [],
      type: "everyone",
      voiceParts: [],
    })
    .optional(),
  otherEventRsvpMode: z.enum(["off", "optional", "response_requested"]).default("off").optional(),
  otherEventStaffingGoal: z
    .number()
    .int()
    .positive()
    .max(10_000)
    .nullable()
    .default(null)
    .optional(),
  parentPerformanceId: z.uuid().nullable().default(null),
  publicDetails: z.string().max(100_000).default(""),
  publicGraphicFileId: z.uuid().nullable().default(null),
  publishOnWebsite: z.boolean().default(false),
  rsvpFollowUpLeadHours: z.number().int().min(1).max(720).nullable().default(null),
  rsvpFollowUpMode: z.enum(["inherit", "enabled", "disabled"]).default("inherit"),
  seriesId: z.uuid().nullable().default(null).optional(),
  setList: z.array(organizationSetListItemSchema).max(200).default([]),
  setListApproved: z.boolean().default(false),
  setListDefaultTransitionSeconds: z.number().int().min(0).max(3_600).default(0),
  startsAt: z.iso.datetime(),
  ticketSalesOpenAt: z.iso.datetime().nullable().optional(),
  ticketCapacity: z.number().int().positive().max(100_000).nullable().default(null),
  title: z.string().trim().min(1).max(500),
  type: z.enum(["Performance", "Rehearsal", "Other"]),
  venueId: z.uuid().nullable().default(null),
  rsvpDeadlineDate: z.iso.date().nullable().default(null),
});

function validatePerformanceExemptions(
  event: z.infer<typeof organizationEventFieldsSchema>,
  context: z.RefinementCtx,
): void {
  if (event.type !== "Performance" && event.exemptFromDonationsProcessing) {
    context.addIssue({
      code: "custom",
      message: "Only Performances can be marked exempt from donations processing.",
      path: ["exemptFromDonationsProcessing"],
    });
  }
  if (event.type !== "Performance" && event.exemptFromRsvpProcessing) {
    context.addIssue({
      code: "custom",
      message: "Only Performances can be marked exempt from RSVP processing.",
      path: ["exemptFromRsvpProcessing"],
    });
  }
  if (event.exemptFromRsvpProcessing && event.rsvpDeadlineDate !== null) {
    context.addIssue({
      code: "custom",
      message: "Performances exempt from RSVP processing do not use an RSVP deadline.",
      path: ["rsvpDeadlineDate"],
    });
  }
  if (event.exemptFromRsvpProcessing && event.rsvpFollowUpMode === "enabled") {
    context.addIssue({
      code: "custom",
      message:
        "Automated RSVP follow-up cannot be enabled when the Performance is exempt from RSVP processing.",
      path: ["rsvpFollowUpMode"],
    });
  }
}

function validateSeriesAndParentLinks(
  event: z.infer<typeof organizationEventFieldsSchema>,
  context: z.RefinementCtx,
): void {
  if (event.type !== "Rehearsal" && event.parentPerformanceId !== null) {
    context.addIssue({
      code: "custom",
      message: "A parent performance can only be selected for a rehearsal.",
      path: ["parentPerformanceId"],
    });
  }
  if (event.type !== "Rehearsal" && event.linkedSeriesId) {
    context.addIssue({
      code: "custom",
      message: "A linked performance series can only be selected for a rehearsal.",
      path: ["linkedSeriesId"],
    });
  }
  if (event.type === "Rehearsal" && event.parentPerformanceId !== null && event.linkedSeriesId) {
    context.addIssue({
      code: "custom",
      message: "A rehearsal cannot link to both a single performance and a performance series.",
      path: ["linkedSeriesId"],
    });
  }
  if (event.type !== "Performance" && event.seriesId) {
    context.addIssue({
      code: "custom",
      message: "Only performances can belong to a performance series.",
      path: ["seriesId"],
    });
  }
}

function validateRehearsalAndPerformanceFields(
  event: z.infer<typeof organizationEventFieldsSchema>,
  context: z.RefinementCtx,
): void {
  validatePerformanceExemptions(event, context);
  validateSeriesAndParentLinks(event, context);
  if (event.type === "Rehearsal" && event.rsvpFollowUpMode !== "inherit") {
    context.addIssue({
      code: "custom",
      message: "Rehearsals inherit RSVP follow-up settings from their parent Performance.",
      path: ["rsvpFollowUpMode"],
    });
  }
  if (event.rsvpFollowUpMode === "enabled" && event.rsvpFollowUpLeadHours === null) {
    context.addIssue({
      code: "custom",
      message: "An RSVP follow-up lead time is required when the event override is enabled.",
      path: ["rsvpFollowUpLeadHours"],
    });
  }
  if (event.rsvpFollowUpMode !== "enabled" && event.rsvpFollowUpLeadHours !== null) {
    context.addIssue({
      code: "custom",
      message: "A custom RSVP follow-up lead time requires an enabled event override.",
      path: ["rsvpFollowUpLeadHours"],
    });
  }
  if (
    event.type === "Performance" &&
    !event.exemptFromRsvpProcessing &&
    event.rsvpDeadlineDate === null
  ) {
    context.addIssue({
      code: "custom",
      message: "A member RSVP deadline is required for a Performance.",
      path: ["rsvpDeadlineDate"],
    });
  }
  if (event.type === "Rehearsal" && event.rsvpDeadlineDate !== null) {
    context.addIssue({
      code: "custom",
      message: "Rehearsals do not use an RSVP deadline.",
      path: ["rsvpDeadlineDate"],
    });
  }
}

function validateOtherEventRestrictions(
  event: z.infer<typeof organizationEventFieldsSchema>,
  context: z.RefinementCtx,
): void {
  if (event.parentPerformanceId !== null) {
    context.addIssue({
      code: "custom",
      message: "An Other Event cannot have a parent performance.",
      path: ["parentPerformanceId"],
    });
  }
  if (event.setList.length > 0 || event.setListApproved) {
    context.addIssue({
      code: "custom",
      message: "An Other Event cannot have a set list.",
      path: ["setList"],
    });
  }
  if (event.isTicketingEnabled) {
    context.addIssue({
      code: "custom",
      message: "An Other Event cannot have ticketing enabled.",
      path: ["isTicketingEnabled"],
    });
  }
  if (event.publishOnWebsite) {
    context.addIssue({
      code: "custom",
      message: "An Other Event cannot be published on the website.",
      path: ["publishOnWebsite"],
    });
  }
  if (event.rsvpDeadlineDate !== null) {
    context.addIssue({
      code: "custom",
      message: "Other Events do not use an RSVP deadline.",
      path: ["rsvpDeadlineDate"],
    });
  }
}

function validateOtherEventRsvp(
  event: z.infer<typeof organizationEventFieldsSchema>,
  context: z.RefinementCtx,
): void {
  if (event.otherEventRsvpMode === "off" && event.otherEventStaffingGoal !== null) {
    context.addIssue({
      code: "custom",
      message: "A helper goal cannot be set when RSVP collection is off.",
      path: ["otherEventStaffingGoal"],
    });
  }
  if (
    event.otherEventRsvpMode === "response_requested" &&
    event.otherEventAudience?.type === "targeted" &&
    (event.otherEventAudience.voiceParts?.length ?? 0) === 0 &&
    (event.otherEventAudience.profileIds?.length ?? 0) === 0
  ) {
    context.addIssue({
      code: "custom",
      message: "Select at least one voice part or profile for a targeted audience.",
      path: ["otherEventAudience"],
    });
  }
}

function validateOtherEventFields(
  event: z.infer<typeof organizationEventFieldsSchema>,
  context: z.RefinementCtx,
): void {
  if (event.type === "Other") {
    validateOtherEventRestrictions(event, context);
    validateOtherEventRsvp(event, context);
  } else if (event.otherEventStaffingGoal !== null) {
    context.addIssue({
      code: "custom",
      message: "Staffing goals are only supported for Other Events.",
      path: ["otherEventStaffingGoal"],
    });
  }
}

export const applyToSeriesFieldsSchema = z
  .array(z.enum(["venue", "durationMinutes", "rsvpDeadline", "callTime", "details"]))
  .max(5)
  .optional();

export type ApplyToSeriesFields = z.infer<typeof applyToSeriesFieldsSchema>;

export const organizationEventFieldsWithSeriesUpdateSchema = organizationEventFieldsSchema.extend({
  applyToSeriesFields: applyToSeriesFieldsSchema,
});

export const organizationEventRequestSchema = organizationEventFieldsSchema.superRefine(
  (event, context) => {
    if (event.venueId === null) {
      context.addIssue({
        code: "custom",
        message: "A saved venue is required. Select a venue or create a shared TBD venue.",
        path: ["venueId"],
      });
    }
    if (
      event.ticketSalesOpenAt &&
      (event.type !== "Performance" ||
        !event.isTicketingEnabled ||
        Date.parse(event.ticketSalesOpenAt) >= Date.parse(event.startsAt))
    ) {
      context.addIssue({
        code: "custom",
        path: ["ticketSalesOpenAt"],
        message:
          "Scheduled ticket sales must open before the performance starts and require ticketing to be enabled.",
      });
    }
    validateRehearsalAndPerformanceFields(event, context);
    validateOtherEventFields(event, context);
  },
);

export const publicWebsiteFontSchema = z.enum([
  "system",
  "serif",
  "modern-serif",
  "friendly-sans",
  "formal-sans",
  "casual-handwritten",
  "formal-script",
]);

const footerHttpsUrlSchema = z
  .url()
  .max(2_048)
  .refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && !url.username && !url.password;
    } catch {
      return false;
    }
  }, "Use an HTTPS URL without credentials.");

const calloutDestination = z
  .string()
  .trim()
  .max(2_048)
  .refine((href) => {
    if (/[\p{Cc}\s\\]/u.test(href)) return false;
    if (href.startsWith("/")) return !href.startsWith("//");
    return /^https:\/\//i.test(href) && footerHttpsUrlSchema.safeParse(href).success;
  }, "Use a site path such as /donate or a full HTTPS address without credentials for the callout button.");

const footerEmbedSchema = z.object({
  kind: z.enum(["image", "iframe"]),
  title: z.string().trim().min(1).max(200),
  src: footerHttpsUrlSchema,
  href: z.union([z.literal(""), footerHttpsUrlSchema]).default(""),
  height: z.number().int().min(100).max(800).default(240),
});

const publicPageLabelSchema = z.object({
  navigationLabel: z.string().trim().min(1).max(60).optional(),
  heading: z.string().trim().min(1).max(120).optional(),
});

export const publicWebsiteSettingsRequestObjectSchema = z.object({
  pages: publicWebsitePagesSchema.optional(),
  homeSections: websiteSectionsSchema.optional(),
  performancesTopSections: websiteSectionsSchema.optional(),
  performancesBottomSections: websiteSectionsSchema.optional(),
  performancesSectionsOnlyWhenNoUpcoming: z.boolean().optional(),
  theme: publicWebsiteThemeSchema.optional(),
  externalNavigationLinks: z.array(publicWebsiteExternalNavLinkSchema).max(10).optional(),
  navigationOrder: z.array(z.string().trim().min(1).max(120)).max(60).optional(),
  externalWebsiteUrl: z.union([z.literal(""), footerHttpsUrlSchema]).optional(),
  socialLinks: z.array(publicWebsiteSocialLinkSchema).max(8).optional(),
  expectedDraftRevision: z.number().int().nonnegative().optional(),
  pageLabels: z
    .object({
      performances: publicPageLabelSchema.optional(),
      history: publicPageLabelSchema.optional(),
      tickets: publicPageLabelSchema.optional(),
      donations: publicPageLabelSchema.optional(),
      auditions: publicPageLabelSchema.optional(),
    })
    .optional(),
  googleAdsConversionLabel: z
    .string()
    .trim()
    .max(100)
    .regex(/^[A-Za-z0-9_-]*$/, "Enter the conversion label from Google Ads.")
    .optional(),
  googleAdsTagId: z
    .string()
    .trim()
    .max(32)
    .regex(/^(AW-[0-9]+)?$/, "Enter a Google Ads ID such as AW-123456789, or leave blank.")
    .optional(),
  footerText: z.string().max(10_000).optional(),
  footerEmbeds: z.array(footerEmbedSchema).max(6).optional(),
  aboutUsText: z.string().max(100_000).default(""),
  bodyFont: publicWebsiteFontSchema.default("system"),
  contactEmail: z.union([z.literal(""), z.email()]).default(""),
  enabledNavigation: z
    .array(z.enum(["auditions", "donations", "tickets"]))
    .max(3)
    .default([]),
  headerFont: publicWebsiteFontSchema.default("system"),
  homepage: z
    .object({
      layout: z.enum(["overlay", "photo-below"]),
      featuredId: z.uuid().nullable(),
      teaser: z
        .string()
        .trim()
        .max(240, "Use at most 240 characters for the callout message, including Markdown."),
      heading: z.string().trim().max(120).optional(),
      button: z
        .object({
          label: z
            .string()
            .trim()
            .min(1, "Add a callout button label or turn off the button.")
            .max(60),
          href: calloutDestination,
        })
        .nullable()
        .optional(),
    })
    .optional(),
  heroPosition: websiteImageCropSchema.optional(),
  heroFileId: z.uuid().nullable().default(null),
  heroHeadline: z.string().trim().max(300).default("Welcome to Our Choir"),
  heroSubtitle: z.string().trim().max(1_000).default("Voices united in harmony."),
  historyText: z.string().max(100_000).default(""),
  logoFileId: z.uuid().nullable().default(null),
  showBrandingHeaderFooter: z.boolean().default(false),
});

export const publicWebsiteSettingsRequestSchema =
  publicWebsiteSettingsRequestObjectSchema.superRefine(validatePublicWebsiteSettingsSize);

export const publicWebsiteSettingsObjectSchema = publicWebsiteSettingsRequestObjectSchema.extend({
  draftRevision: z.number().int().nonnegative().optional(),
  organizationName: z.string().min(1).max(120),
  publicationVersion: z.number().int().nonnegative(),
  publishedAt: z.iso.datetime().nullable(),
  updatedAt: z.iso.datetime(),
});

export const publicWebsiteSettingsSchema = publicWebsiteSettingsObjectSchema.superRefine(
  validatePublicWebsiteSettingsSize,
);

export const publicPerformanceSchema = z.object({
  ticketSlug: z
    .string()
    .min(1)
    .max(120)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .nullable()
    .optional(),
  advancePriceCents: z.number().int().nonnegative(),
  dayOfPriceCents: z.number().int().nonnegative(),
  doorsOpenTime: z.string().max(5),
  graphicFileId: z.uuid().nullable(),
  id: z.uuid(),
  isTicketingEnabled: z.boolean(),
  location: z.string().max(2_000),
  publicDetails: z.string().max(100_000),
  startsAt: z.iso.datetime(),
  ticketSalesOpenAt: z.iso.datetime().nullable().optional(),
  ticketCapacity: z.number().int().positive().nullable(),
  title: z.string().min(1).max(500),
  venueAddress: z.string().max(2_000).default(""),
  venueName: z.string().max(500),
});

export const organizationBrandingRequestSchema = z.object({
  logoFileId: z.uuid().nullable().default(null),
  physicalAddress: z.string().max(2_000).nullable().default(null),
});

export const organizationBrandingSchema = organizationBrandingRequestSchema.extend({
  organizationId: z.string().min(1).max(128),
  organizationName: z.string().min(1).max(120),
});

export type OrganizationBrandingRequest = z.infer<typeof organizationBrandingRequestSchema>;
export type OrganizationBranding = z.infer<typeof organizationBrandingSchema>;
