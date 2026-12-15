import type { WebsiteHeroLayout, WebsiteSection, WebsiteSectionType } from "@choir/contracts";
import type { ReactNode } from "react";

export type SectionCatalogId = WebsiteSectionType | "past_performances";

export interface SectionCatalogEntry {
  readonly id?: SectionCatalogId;
  readonly type: WebsiteSectionType;
  readonly label: string;
  readonly description: string;
  readonly thumbnail: ReactNode;
}

export const sectionCatalog: readonly SectionCatalogEntry[] = [
  {
    type: "hero",
    label: "Main heading & cover photo",
    description: "A bold opening banner with a headline, subtitle, photo, and action buttons.",
    thumbnail: (
      <svg aria-hidden="true" viewBox="0 0 120 68">
        <rect fill="#dbeafe" height="68" rx="6" width="120" />
        <rect fill="#1e3a8a" height="36" rx="4" width="104" x="8" y="8" />
        <rect fill="#ffffff" height="6" rx="3" width="52" x="16" y="16" />
        <rect fill="#bfdbfe" height="4" rx="2" width="70" x="16" y="26" />
        <rect fill="#2563eb" height="8" rx="4" width="28" x="16" y="50" />
      </svg>
    ),
  },
  {
    type: "rich_text",
    label: "Rich text",
    description: "Paragraphs, headings, bullet lists, links, and inline photos.",
    thumbnail: (
      <svg aria-hidden="true" viewBox="0 0 120 68">
        <rect fill="#f8fafc" height="68" rx="6" width="120" />
        <rect fill="#334155" height="6" rx="3" width="46" x="12" y="12" />
        <rect fill="#94a3b8" height="4" rx="2" width="96" x="12" y="25" />
        <rect fill="#94a3b8" height="4" rx="2" width="90" x="12" y="34" />
        <rect fill="#94a3b8" height="4" rx="2" width="72" x="12" y="43" />
      </svg>
    ),
  },
  {
    type: "image",
    label: "Image",
    description: "A full-width photograph with an optional caption.",
    thumbnail: (
      <svg aria-hidden="true" viewBox="0 0 120 68">
        <rect fill="#e2e8f0" height="46" rx="5" width="104" x="8" y="8" />
        <circle cx="32" cy="24" fill="#94a3b8" r="6" />
        <path d="M14 48 L46 28 L68 42 L84 32 L106 48 Z" fill="#64748b" />
        <rect fill="#cbd5e1" height="4" rx="2" width="48" x="8" y="58" />
      </svg>
    ),
  },
  {
    type: "image_text",
    label: "Image & text",
    description: "A photo paired side by side with a heading, story, and optional button.",
    thumbnail: (
      <svg aria-hidden="true" viewBox="0 0 120 68">
        <rect fill="#e2e8f0" height="52" rx="5" width="48" x="8" y="8" />
        <path d="M12 54 L28 36 L40 46 L52 38 L52 54 Z" fill="#64748b" />
        <rect fill="#334155" height="6" rx="3" width="42" x="64" y="14" />
        <rect fill="#94a3b8" height="4" rx="2" width="46" x="64" y="26" />
        <rect fill="#94a3b8" height="4" rx="2" width="40" x="64" y="34" />
        <rect fill="#2563eb" height="8" rx="4" width="26" x="64" y="46" />
      </svg>
    ),
  },
  {
    type: "photo_gallery",
    label: "Photo gallery",
    description: "A clean responsive grid of concert and rehearsal photos.",
    thumbnail: (
      <svg aria-hidden="true" viewBox="0 0 120 68">
        <rect fill="#cbd5e1" height="22" rx="4" width="30" x="10" y="12" />
        <rect fill="#cbd5e1" height="22" rx="4" width="30" x="45" y="12" />
        <rect fill="#cbd5e1" height="22" rx="4" width="30" x="80" y="12" />
        <rect fill="#cbd5e1" height="22" rx="4" width="30" x="10" y="38" />
        <rect fill="#cbd5e1" height="22" rx="4" width="30" x="45" y="38" />
        <rect fill="#cbd5e1" height="22" rx="4" width="30" x="80" y="38" />
      </svg>
    ),
  },
  {
    type: "announcement",
    label: "Announcement",
    description: "A highlighted banner for timely notices, ticket alerts, or news.",
    thumbnail: (
      <svg aria-hidden="true" viewBox="0 0 120 68">
        <rect fill="#dbeafe" height="44" rx="6" width="104" x="8" y="12" />
        <rect fill="#1e40af" height="6" rx="3" width="44" x="16" y="22" />
        <rect fill="#60a5fa" height="4" rx="2" width="54" x="16" y="34" />
        <rect fill="#2563eb" height="12" rx="5" width="26" x="80" y="28" />
      </svg>
    ),
  },
  {
    type: "featured_performance",
    label: "Featured performance",
    description: "Spotlight your next concert or choose a specific published performance.",
    thumbnail: (
      <svg aria-hidden="true" viewBox="0 0 120 68">
        <rect fill="#f1f5f9" height="52" rx="6" width="104" x="8" y="8" />
        <rect fill="#2563eb" height="36" rx="4" width="34" x="14" y="16" />
        <rect fill="#334155" height="6" rx="3" width="44" x="56" y="18" />
        <rect fill="#94a3b8" height="4" rx="2" width="48" x="56" y="30" />
        <rect fill="#94a3b8" height="4" rx="2" width="32" x="56" y="40" />
      </svg>
    ),
  },
  {
    id: "upcoming_performances",
    type: "upcoming_performances",
    label: "Upcoming performances",
    description:
      "Automatically lists your published concerts with dates, venues, and ticket links.",
    thumbnail: (
      <svg aria-hidden="true" viewBox="0 0 120 68">
        <rect fill="#e2e8f0" height="44" rx="4" width="30" x="10" y="14" />
        <rect fill="#e2e8f0" height="44" rx="4" width="30" x="45" y="14" />
        <rect fill="#e2e8f0" height="44" rx="4" width="30" x="80" y="14" />
        <rect fill="#334155" height="4" rx="2" width="22" x="14" y="42" />
        <rect fill="#334155" height="4" rx="2" width="22" x="49" y="42" />
        <rect fill="#334155" height="4" rx="2" width="22" x="84" y="42" />
      </svg>
    ),
  },
  {
    id: "past_performances",
    type: "upcoming_performances",
    label: "Past performances",
    description: "Showcase recent concerts and community appearances from past seasons.",
    thumbnail: (
      <svg aria-hidden="true" viewBox="0 0 120 68">
        <rect fill="#e2e8f0" height="44" rx="4" width="30" x="10" y="14" />
        <rect fill="#e2e8f0" height="44" rx="4" width="30" x="45" y="14" />
        <rect fill="#e2e8f0" height="44" rx="4" width="30" x="80" y="14" />
        <rect fill="#64748b" height="4" rx="2" width="22" x="14" y="42" />
        <rect fill="#64748b" height="4" rx="2" width="22" x="49" y="42" />
        <rect fill="#64748b" height="4" rx="2" width="22" x="84" y="42" />
        <circle cx="25" cy="28" fill="#94a3b8" r="6" />
        <circle cx="60" cy="28" fill="#94a3b8" r="6" />
        <circle cx="95" cy="28" fill="#94a3b8" r="6" />
      </svg>
    ),
  },
  {
    type: "donation_appeal",
    label: "Donation appeal",
    description: "Invite supporters to give, linked directly to your donation page.",
    thumbnail: (
      <svg aria-hidden="true" viewBox="0 0 120 68">
        <rect fill="#eff6ff" height="48" rx="6" width="104" x="8" y="10" />
        <rect fill="#1e3a8a" height="6" rx="3" width="48" x="16" y="20" />
        <rect fill="#64748b" height="4" rx="2" width="52" x="16" y="32" />
        <rect fill="#2563eb" height="12" rx="5" width="28" x="78" y="28" />
      </svg>
    ),
  },
  {
    type: "audition_info",
    label: "Join or audition information",
    description: "Welcome prospective singers with a direct link to audition inquiries.",
    thumbnail: (
      <svg aria-hidden="true" viewBox="0 0 120 68">
        <rect fill="#f0fdf4" height="48" rx="6" width="104" x="8" y="10" />
        <rect fill="#14532d" height="6" rx="3" width="46" x="16" y="20" />
        <rect fill="#64748b" height="4" rx="2" width="52" x="16" y="32" />
        <rect fill="#16a34a" height="12" rx="5" width="28" x="78" y="28" />
      </svg>
    ),
  },
  {
    type: "sponsors",
    label: "Sponsors",
    description: "Showcase community sponsors with logos and optional website links.",
    thumbnail: (
      <svg aria-hidden="true" viewBox="0 0 120 68">
        <rect fill="#334155" height="5" rx="2" width="38" x="41" y="10" />
        <rect fill="#e2e8f0" height="24" rx="4" width="26" x="12" y="26" />
        <rect fill="#e2e8f0" height="24" rx="4" width="26" x="47" y="26" />
        <rect fill="#e2e8f0" height="24" rx="4" width="26" x="82" y="26" />
      </svg>
    ),
  },
  {
    type: "contact_info",
    label: "Contact information",
    description: "Display your choir's email, phone number, and mailing address.",
    thumbnail: (
      <svg aria-hidden="true" viewBox="0 0 120 68">
        <rect fill="#f8fafc" height="50" rx="6" width="104" x="8" y="9" />
        <rect fill="#334155" height="5" rx="2" width="36" x="16" y="16" />
        <rect fill="#cbd5e1" height="18" rx="4" width="28" x="16" y="28" />
        <rect fill="#cbd5e1" height="18" rx="4" width="28" x="48" y="28" />
        <rect fill="#cbd5e1" height="18" rx="4" width="28" x="80" y="28" />
      </svg>
    ),
  },
  {
    type: "documents",
    label: "Documents & downloads",
    description: "Share downloadable PDFs and forms from your uploaded files.",
    thumbnail: (
      <svg aria-hidden="true" viewBox="0 0 120 68">
        <rect fill="#f1f5f9" height="18" rx="4" width="104" x="8" y="12" />
        <rect fill="#334155" height="4" rx="2" width="48" x="16" y="19" />
        <rect fill="#2563eb" height="8" rx="3" width="20" x="84" y="17" />
        <rect fill="#f1f5f9" height="18" rx="4" width="104" x="8" y="36" />
        <rect fill="#334155" height="4" rx="2" width="56" x="16" y="43" />
        <rect fill="#2563eb" height="8" rx="3" width="20" x="84" y="41" />
      </svg>
    ),
  },
  {
    type: "divider",
    label: "Divider",
    description: "Add a clean horizontal line or breathing space between sections.",
    thumbnail: (
      <svg aria-hidden="true" viewBox="0 0 120 68">
        <rect fill="#cbd5e1" height="3" rx="1.5" width="96" x="12" y="32" />
      </svg>
    ),
  },
];

export function sectionDisplayName(sectionOrType: WebsiteSection | WebsiteSectionType): string {
  if (typeof sectionOrType !== "string") {
    if (sectionOrType.type === "upcoming_performances") {
      if (sectionOrType.scope === "past") return "Past performances";
      if (sectionOrType.scope === "both") return "Performances";
    }
    return sectionCatalog.find((entry) => entry.type === sectionOrType.type)?.label ?? "Section";
  }
  return sectionCatalog.find((entry) => entry.type === sectionOrType)?.label ?? "Section";
}

function defaultContentSection(
  id: string,
  type: WebsiteSectionType,
  defaultHeroLayout: WebsiteHeroLayout,
): WebsiteSection | null {
  switch (type) {
    case "hero":
      return {
        id,
        type: "hero",
        hidden: false,
        layout: defaultHeroLayout,
        headline: "Welcome to our choir",
        subtitle: "Sharing choral music with our community.",
        imageFileId: null,
        imageAlt: "",
        imageCrop: { x: 50, y: 50 },
        buttons: [],
      };
    case "rich_text":
      return {
        id,
        type: "rich_text",
        hidden: false,
        heading: "",
        body: "Click here to write your text.",
      };
    case "image":
      return {
        id,
        type: "image",
        hidden: false,
        fileId: null,
        alt: "",
        caption: "",
        crop: { x: 50, y: 50 },
        aspect: "wide",
      };
    case "image_text":
      return {
        id,
        type: "image_text",
        hidden: false,
        layout: "image_left",
        heading: "Our Story",
        body: "Share what makes your ensemble special.",
        fileId: null,
        alt: "",
        crop: { x: 50, y: 50 },
        button: null,
      };
    case "photo_gallery":
      return { id, type: "photo_gallery", hidden: false, heading: "Photo Gallery", items: [] };
    case "announcement":
      return {
        id,
        type: "announcement",
        hidden: false,
        heading: "Announcement",
        body: "Share important news, rehearsal dates, or ticket announcements.",
        tone: "accent",
        button: null,
      };
    default:
      return null;
  }
}

export function createDefaultSection(
  type: SectionCatalogId,
  defaultHeroLayout: WebsiteHeroLayout = "text_over_photo",
): WebsiteSection {
  const id = crypto.randomUUID();
  if (type === "past_performances") {
    return {
      id,
      type: "upcoming_performances",
      hidden: false,
      heading: "Past Performances",
      scope: "past",
      maxItems: 3,
    };
  }
  const content = defaultContentSection(id, type, defaultHeroLayout);
  if (content) return content;
  switch (type) {
    case "featured_performance":
      return {
        id,
        type: "featured_performance",
        hidden: false,
        heading: "Featured Performance",
        mode: "next_upcoming",
        performanceId: null,
      };
    case "upcoming_performances":
      return {
        id,
        type: "upcoming_performances",
        hidden: false,
        heading: "Upcoming Performances",
        scope: "upcoming",
        maxItems: 3,
      };
    case "donation_appeal":
      return {
        id,
        type: "donation_appeal",
        hidden: false,
        heading: "Support our music",
        body: "Your generosity helps fund concerts, music, and community outreach.",
        buttonLabel: "Make a donation",
        buttonStyle: "primary",
      };
    case "audition_info":
      return {
        id,
        type: "audition_info",
        hidden: false,
        heading: "Sing with us",
        body: "We welcome new singers each season. Reach out to learn about upcoming auditions.",
        buttonLabel: "Audition & membership inquiries",
        buttonStyle: "primary",
      };
    case "sponsors":
      return {
        id,
        type: "sponsors",
        hidden: false,
        heading: "Our Sponsors",
        intro: "Thank you to the community partners who make our season possible.",
        items: [],
      };
    case "contact_info":
      return {
        id,
        type: "contact_info",
        hidden: false,
        heading: "Contact Us",
        body: "Have a question about concerts, tickets, or joining? Get in touch.",
        email: "",
        phone: "",
        address: "",
      };
    case "documents":
      return {
        id,
        type: "documents",
        hidden: false,
        heading: "Documents & Downloads",
        intro: "",
        items: [],
      };
    default:
      return { id, type: "divider", hidden: false, style: "line" };
  }
}
