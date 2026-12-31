import { z } from "zod";

const httpsUrlSchema = z
  .string()
  .trim()
  .max(2_048)
  .refine((value) => {
    try {
      const parsed = new URL(value);
      return parsed.protocol === "https:" && Boolean(parsed.hostname);
    } catch {
      return false;
    }
  }, "Enter a valid https:// web address.");

const optionalHttpsUrlSchema = z.union([z.literal(""), httpsUrlSchema]).default("");

const documentDownloadPathSchema = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .refine(
    (value) =>
      (value.startsWith("/documents/") || value.startsWith("/api/public/documents/")) &&
      !value.includes("..") &&
      !/[\s<>"]/.test(value),
    "Choose a valid uploaded document.",
  );

export const websiteImageCropSchema = z.object({
  x: z.number().min(0).max(100),
  y: z.number().min(0).max(100),
  zoom: z.number().min(1).max(3).optional(),
});
export type WebsiteImageCrop = z.infer<typeof websiteImageCropSchema>;

export const websiteHeroLayoutSchema = z.enum([
  "text_over_photo",
  "photo_above_text",
  "photo_below_text",
  "photo_beside_text",
  "photo_only",
  "text_only",
]);
export type WebsiteHeroLayout = z.infer<typeof websiteHeroLayoutSchema>;

export const websiteButtonDestinationSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("page"),
    pageId: z.string().trim().min(1).max(128),
  }),
  z.object({
    kind: z.literal("performances"),
  }),
  z.object({
    kind: z.literal("performance"),
    performanceId: z.uuid(),
  }),
  z.object({
    kind: z.literal("tickets"),
  }),
  z.object({
    kind: z.literal("donations"),
  }),
  z.object({
    kind: z.literal("auditions"),
  }),
  z.object({
    kind: z.literal("email_signup"),
  }),
  z.object({
    kind: z.literal("document"),
    downloadPath: documentDownloadPathSchema,
    title: z.string().trim().max(200).optional(),
  }),
  z.object({
    kind: z.literal("external"),
    url: httpsUrlSchema,
    newTab: z.boolean().default(true),
  }),
  z.object({
    kind: z.literal("email"),
    email: z.email(),
  }),
]);
export type WebsiteButtonDestination = z.infer<typeof websiteButtonDestinationSchema>;

export const websiteButtonSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().trim().min(1).max(80),
  style: z.enum(["primary", "secondary"]).default("primary"),
  destination: websiteButtonDestinationSchema,
});
export type WebsiteButton = z.infer<typeof websiteButtonSchema>;

export const publicWebsiteThemeSchema = z.object({
  accentColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "Choose a valid hex color.")
    .optional(),
  surfaceTheme: z.enum(["auto", "light", "dark"]).optional(),
  defaultHeroLayout: websiteHeroLayoutSchema.optional(),
});
export type PublicWebsiteTheme = z.infer<typeof publicWebsiteThemeSchema>;

export const publicWebsiteExternalNavLinkSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().trim().min(1).max(60),
  url: httpsUrlSchema,
  newTab: z.boolean().default(true),
});
export type PublicWebsiteExternalNavLink = z.infer<typeof publicWebsiteExternalNavLinkSchema>;

export const publicWebsiteSocialLinkSchema = z.object({
  id: z.string().min(1).max(64),
  platform: z.enum(["facebook", "instagram", "youtube", "x", "tiktok", "linkedin", "website"]),
  label: z.string().trim().max(60).default(""),
  url: httpsUrlSchema,
});
export type PublicWebsiteSocialLink = z.infer<typeof publicWebsiteSocialLinkSchema>;

const textAlignSchema = z.enum(["left", "center", "right"]);

const sectionBase = {
  id: z.string().min(1).max(128),
  hidden: z.boolean().default(false),
};

export const websiteHeroSectionSchema = z.object({
  ...sectionBase,
  type: z.literal("hero"),
  layout: websiteHeroLayoutSchema.default("text_over_photo"),
  textAlign: textAlignSchema.optional(),
  headline: z.string().trim().max(300).default(""),
  subtitle: z.string().trim().max(1_000).default(""),
  imageFileId: z.uuid().nullable().default(null),
  imageAlt: z.string().trim().max(500).default(""),
  imageCrop: websiteImageCropSchema.default({ x: 50, y: 50 }),
  buttons: z.array(websiteButtonSchema).max(2).default([]),
});

export const websiteRichTextSectionSchema = z.object({
  ...sectionBase,
  type: z.literal("rich_text"),
  textAlign: textAlignSchema.optional(),
  heading: z.string().trim().max(200).default(""),
  body: z.string().max(100_000).default(""),
});

export const websiteImageSectionSchema = z.object({
  ...sectionBase,
  type: z.literal("image"),
  fileId: z.uuid().nullable().default(null),
  alt: z.string().trim().max(500).default(""),
  caption: z.string().trim().max(1_000).default(""),
  crop: websiteImageCropSchema.default({ x: 50, y: 50 }),
  aspect: z.enum(["wide", "standard", "square"]).default("wide"),
});

export const websiteImageTextSectionSchema = z.object({
  ...sectionBase,
  type: z.literal("image_text"),
  layout: z.enum(["image_left", "image_right"]).default("image_left"),
  textAlign: textAlignSchema.optional(),
  heading: z.string().trim().max(200).default(""),
  body: z.string().max(40_000).default(""),
  fileId: z.uuid().nullable().default(null),
  alt: z.string().trim().max(500).default(""),
  crop: websiteImageCropSchema.default({ x: 50, y: 50 }),
  button: websiteButtonSchema.nullable().default(null),
});

export const websitePhotoGalleryItemSchema = z.object({
  id: z.string().min(1).max(64),
  fileId: z.uuid(),
  alt: z.string().trim().min(1).max(500),
  caption: z.string().trim().max(300).default(""),
  crop: websiteImageCropSchema.optional(),
});

export const websitePhotoGallerySectionSchema = z.object({
  ...sectionBase,
  type: z.literal("photo_gallery"),
  heading: z.string().trim().max(200).default(""),
  items: z.array(websitePhotoGalleryItemSchema).max(12).default([]),
});

export const websiteAnnouncementSectionSchema = z.object({
  ...sectionBase,
  type: z.literal("announcement"),
  textAlign: textAlignSchema.optional(),
  heading: z.string().trim().max(200).default(""),
  body: z.string().max(10_000).default(""),
  tone: z.enum(["accent", "neutral"]).default("accent"),
  button: websiteButtonSchema.nullable().default(null),
});

export const websiteFeaturedPerformanceSectionSchema = z.object({
  ...sectionBase,
  type: z.literal("featured_performance"),
  heading: z.string().trim().max(200).default("Featured Performance"),
  mode: z.enum(["next_upcoming", "specific", "all_upcoming"]).default("next_upcoming"),
  performanceId: z.uuid().nullable().default(null),
});

export const websiteUpcomingPerformancesSectionSchema = z.object({
  ...sectionBase,
  type: z.literal("upcoming_performances"),
  heading: z.string().trim().max(200).default("Upcoming Performances"),
  scope: z.enum(["upcoming", "past", "both"]).default("upcoming"),
  maxItems: z.number().int().min(1).max(12).default(3),
});

export const websiteDonationAppealSectionSchema = z.object({
  ...sectionBase,
  type: z.literal("donation_appeal"),
  heading: z.string().trim().max(200).default("Support our music"),
  body: z.string().max(10_000).default(""),
  buttonLabel: z.string().trim().min(1).max(80).default("Make a donation"),
  buttonStyle: z.enum(["primary", "secondary"]).default("primary"),
});

export const websiteAuditionInfoSectionSchema = z.object({
  ...sectionBase,
  type: z.literal("audition_info"),
  heading: z.string().trim().max(200).default("Sing with us"),
  body: z.string().max(10_000).default(""),
  buttonLabel: z.string().trim().min(1).max(80).default("Audition & membership inquiries"),
  buttonStyle: z.enum(["primary", "secondary"]).default("primary"),
});

export const websiteSponsorItemSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(120),
  logoFileId: z.uuid().nullable().default(null),
  url: optionalHttpsUrlSchema,
});

export const websiteSponsorsSectionSchema = z.object({
  ...sectionBase,
  type: z.literal("sponsors"),
  heading: z.string().trim().max(200).default("Our Sponsors"),
  intro: z.string().max(4_000).default(""),
  items: z.array(websiteSponsorItemSchema).max(24).default([]),
});

export const websiteContactInfoSectionSchema = z.object({
  ...sectionBase,
  type: z.literal("contact_info"),
  heading: z.string().trim().max(200).default("Contact Us"),
  body: z.string().max(4_000).default(""),
  email: z.union([z.literal(""), z.email()]).default(""),
  phone: z.string().trim().max(60).default(""),
  address: z.string().trim().max(500).default(""),
});

export const websiteDocumentItemSchema = z.object({
  id: z.string().min(1).max(64),
  title: z.string().trim().min(1).max(200),
  downloadPath: documentDownloadPathSchema,
  description: z.string().trim().max(300).default(""),
});

export const websiteDocumentsSectionSchema = z.object({
  ...sectionBase,
  type: z.literal("documents"),
  heading: z.string().trim().max(200).default("Documents & Downloads"),
  intro: z.string().max(4_000).default(""),
  items: z.array(websiteDocumentItemSchema).max(20).default([]),
});

export const websiteDividerSectionSchema = z.object({
  ...sectionBase,
  type: z.literal("divider"),
  style: z.enum(["line", "space"]).default("line"),
});

export const websiteSectionSchema = z.discriminatedUnion("type", [
  websiteHeroSectionSchema,
  websiteRichTextSectionSchema,
  websiteImageSectionSchema,
  websiteImageTextSectionSchema,
  websitePhotoGallerySectionSchema,
  websiteAnnouncementSectionSchema,
  websiteFeaturedPerformanceSectionSchema,
  websiteUpcomingPerformancesSectionSchema,
  websiteDonationAppealSectionSchema,
  websiteAuditionInfoSectionSchema,
  websiteSponsorsSectionSchema,
  websiteContactInfoSectionSchema,
  websiteDocumentsSectionSchema,
  websiteDividerSectionSchema,
]);
export type WebsiteSection = z.infer<typeof websiteSectionSchema>;
export type WebsiteSectionType = WebsiteSection["type"];

export const websiteSectionsSchema = z
  .array(websiteSectionSchema)
  .max(40)
  .superRefine((sections, ctx) => {
    const ids = new Set<string>();
    sections.forEach((section, index) => {
      if (ids.has(section.id)) {
        ctx.addIssue({
          code: "custom",
          path: [index, "id"],
          message: "Section IDs must be unique.",
        });
      }
      ids.add(section.id);
    });
  });

const nonEmpty = (value: string): boolean => value.trim().length > 0;

function mediaOrCopyHasContent(section: WebsiteSection): boolean {
  switch (section.type) {
    case "hero":
      return (
        nonEmpty(section.headline) ||
        nonEmpty(section.subtitle) ||
        section.imageFileId !== null ||
        section.buttons.length > 0
      );
    case "rich_text":
      return nonEmpty(section.heading) || nonEmpty(section.body);
    case "image":
      return section.fileId !== null;
    case "image_text":
      return nonEmpty(section.heading) || nonEmpty(section.body) || section.fileId !== null;
    case "photo_gallery":
      return section.items.length > 0;
    case "announcement":
      return nonEmpty(section.heading) || nonEmpty(section.body) || section.button !== null;
    default:
      return true;
  }
}

export function sectionHasRenderableContent(section: WebsiteSection): boolean {
  if (section.hidden) return false;
  if (section.type === "sponsors") return nonEmpty(section.heading) || section.items.length > 0;
  if (section.type === "contact_info") {
    return (
      nonEmpty(section.heading) ||
      nonEmpty(section.body) ||
      nonEmpty(section.email) ||
      nonEmpty(section.phone) ||
      nonEmpty(section.address)
    );
  }
  if (section.type === "documents") return section.items.length > 0 || nonEmpty(section.intro);
  return mediaOrCopyHasContent(section);
}

export function normalizedHomeSections(settings: {
  readonly homeSections?: readonly WebsiteSection[] | undefined;
  readonly heroHeadline: string;
  readonly heroSubtitle: string;
  readonly heroFileId: string | null;
  readonly heroPosition?: WebsiteImageCrop | undefined;
  readonly aboutUsText: string;
}): WebsiteSection[] {
  if (settings.homeSections !== undefined) return [...settings.homeSections];
  const sections: WebsiteSection[] = [
    {
      id: "legacy-home-hero",
      type: "hero",
      hidden: false,
      layout: "text_over_photo",
      headline: settings.heroHeadline,
      subtitle: settings.heroSubtitle,
      imageFileId: settings.heroFileId,
      imageAlt: "",
      imageCrop: {
        x: settings.heroPosition?.x ?? 50,
        y: settings.heroPosition?.y ?? 50,
        ...(settings.heroPosition?.zoom !== undefined ? { zoom: settings.heroPosition.zoom } : {}),
      },
      buttons: [],
    },
    {
      id: "legacy-home-upcoming",
      type: "upcoming_performances",
      hidden: false,
      heading: "Upcoming Performances",
      scope: "upcoming",
      maxItems: 3,
    },
  ];
  if (settings.aboutUsText.trim()) {
    sections.push({
      id: "legacy-home-about",
      type: "rich_text",
      hidden: false,
      heading: "",
      body: settings.aboutUsText,
    });
  }
  sections.push({
    id: "legacy-home-past",
    type: "upcoming_performances",
    hidden: false,
    heading: "Past Performances",
    scope: "past",
    maxItems: 3,
  });
  return sections;
}

export function normalizedPageSections(page: {
  readonly title?: string | undefined;
  readonly body: string;
  readonly sections?: readonly WebsiteSection[] | undefined;
}): WebsiteSection[] {
  if (page.sections !== undefined) return [...page.sections];
  if (!page.body.trim()) return [];
  const sections: WebsiteSection[] = [];
  if (page.title?.trim()) {
    sections.push({
      id: "legacy-page-header",
      type: "hero",
      hidden: false,
      layout: "text_only",
      headline: page.title.trim(),
      subtitle: "",
      imageFileId: null,
      imageAlt: "",
      imageCrop: { x: 50, y: 50 },
      buttons: [],
    });
  }
  sections.push({
    id: "legacy-page-body",
    type: "rich_text",
    hidden: false,
    heading: "",
    body: page.body,
  });
  return sections;
}

export function websitePageHasContent(page: {
  readonly body: string;
  readonly sections?: readonly WebsiteSection[] | undefined;
}): boolean {
  if (page.sections !== undefined) {
    return page.sections.some((section) => sectionHasRenderableContent(section));
  }
  return page.body.trim().length > 0;
}
