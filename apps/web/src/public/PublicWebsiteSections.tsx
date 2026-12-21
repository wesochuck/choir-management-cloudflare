import { normalizedPublicWebsitePages, type WebsiteSection } from "@choir/contracts";
import type { ReactNode } from "react";

import { usePublicPerformanceSchedule } from "./publicWebsiteHelpers";
import {
  AnnouncementSectionView,
  ContactInfoSectionView,
  CtaBannerSectionView,
  DocumentsSectionView,
  RichTextSectionView,
  SponsorsSectionView,
} from "./publicWebsiteSections/ContentSections";
import {
  HeroSectionView,
  ImageSectionView,
  ImageTextSectionView,
  PhotoGallerySectionView,
} from "./publicWebsiteSections/MediaSections";
import {
  FeaturedPerformanceSectionView,
  PublicPerformanceCards,
  UpcomingPerformancesSectionView,
} from "./publicWebsiteSections/PerformanceCards";
import type {
  PublicWebsiteSectionRendererProps,
  SectionEditCallbacks,
  SharedSectionContext,
} from "./publicWebsiteSections/shared";

export { PublicPerformanceCards };
export type { PublicWebsiteSectionRendererProps, SectionEditCallbacks };

function renderContentSection(section: WebsiteSection, ctx: SharedSectionContext): ReactNode {
  switch (section.type) {
    case "hero":
      return <HeroSectionView ctx={ctx} section={section} />;
    case "rich_text":
      return <RichTextSectionView ctx={ctx} section={section} />;
    case "image":
      return <ImageSectionView ctx={ctx} section={section} />;
    case "image_text":
      return <ImageTextSectionView ctx={ctx} section={section} />;
    case "photo_gallery":
      return <PhotoGallerySectionView ctx={ctx} section={section} />;
    case "announcement":
      return <AnnouncementSectionView ctx={ctx} section={section} />;
    default:
      return null;
  }
}

export function PublicWebsiteSectionView({
  section,
  settings,
  organizationName,
  performances,
  timezone,
  resolveMediaUrl,
  onNavigateInternal,
  editMode = false,
  edit,
}: PublicWebsiteSectionRendererProps) {
  const { upcoming, past } = usePublicPerformanceSchedule(performances);
  if (section.hidden && !editMode) return null;

  const ctx: SharedSectionContext = {
    settings,
    pages: normalizedPublicWebsitePages(settings),
    organizationName,
    performances,
    upcoming,
    past,
    timezone,
    resolveMediaUrl,
    onNavigateInternal,
    editMode,
    edit,
  };

  const basic = renderContentSection(section, ctx);
  if (basic !== null) return basic;

  switch (section.type) {
    case "featured_performance":
      return <FeaturedPerformanceSectionView ctx={ctx} section={section} />;
    case "upcoming_performances":
      return <UpcomingPerformancesSectionView ctx={ctx} section={section} />;
    case "donation_appeal":
    case "audition_info":
      return <CtaBannerSectionView ctx={ctx} section={section} />;
    case "sponsors":
      return <SponsorsSectionView ctx={ctx} section={section} />;
    case "contact_info":
      return <ContactInfoSectionView ctx={ctx} section={section} />;
    case "documents":
      return <DocumentsSectionView ctx={ctx} section={section} />;
    default:
      return (
        <div
          className={`public-section public-divider public-divider--${section.type === "divider" ? section.style : "line"}`}
          role="separator"
        >
          {section.type === "divider" && section.style === "line" ? <hr /> : null}
        </div>
      );
  }
}
