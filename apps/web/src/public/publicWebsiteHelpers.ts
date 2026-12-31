import type {
  PublicWebsitePage,
  PublicWebsiteSettingsRequest,
  PublishedOrganizationProjection,
  WebsiteButtonDestination,
} from "@choir/contracts";
import { prioritizeTicketedPerformances, ticketSalesPath } from "@choir/domain";
import { useState, type CSSProperties } from "react";
import { publicWebsiteFontStacks } from "./publicWebsiteFonts";

export type PublicPerformanceItem =
  PublishedOrganizationProjection["payload"]["performances"][number];

export interface PublicSiteStyle extends CSSProperties {
  "--public-body-font": string;
  "--public-heading-font": string;
  "--public-accent"?: string;
}

export function publicSiteStyle(settings: PublicWebsiteSettingsRequest): PublicSiteStyle {
  return {
    "--public-body-font": publicWebsiteFontStacks[settings.bodyFont],
    "--public-heading-font": publicWebsiteFontStacks[settings.headerFont],
    ...(settings.theme?.accentColor ? { "--public-accent": settings.theme.accentColor } : {}),
  };
}

export function publicSiteSurfaceAttributes(settings: PublicWebsiteSettingsRequest) {
  const surface =
    settings.theme?.surfaceTheme && settings.theme.surfaceTheme !== "auto"
      ? settings.theme.surfaceTheme
      : undefined;
  return {
    ...(surface ? { "data-public-surface": surface } : {}),
    ...(settings.theme?.accentColor ? { "data-has-accent": "true" } : {}),
  };
}

export interface ResolvedWebsiteButton {
  readonly href: string;
  readonly external: boolean;
  readonly newTab: boolean;
  readonly internalPageId?: string | undefined;
}

function resolveStaticDestination(
  kind: "performances" | "tickets" | "donations" | "auditions" | "email_signup",
): ResolvedWebsiteButton {
  switch (kind) {
    case "performances":
      return { href: "/performances", external: false, newTab: false };
    case "tickets":
      return { href: "/tickets", external: false, newTab: false };
    case "donations":
      return { href: "/donate", external: false, newTab: false };
    case "auditions":
      return { href: "/auditions", external: false, newTab: false };
    case "email_signup":
      return { href: "/contacts/signup", external: false, newTab: false };
  }
}

function resolvePerformanceDestination(
  performanceId: string,
  performances: readonly PublicPerformanceItem[],
): ResolvedWebsiteButton {
  const perf = performances.find((item) => item.id === performanceId);
  if (perf?.isTicketingEnabled) {
    return { href: ticketSalesPath(perf), external: false, newTab: false };
  }
  if (perf) {
    return { href: `/performances#performance-${perf.id}`, external: false, newTab: false };
  }
  return { href: "/performances", external: false, newTab: false };
}

export function resolveWebsiteButtonHref(
  destination: WebsiteButtonDestination,
  pages: readonly PublicWebsitePage[],
  performances: readonly PublicPerformanceItem[],
): ResolvedWebsiteButton | null {
  switch (destination.kind) {
    case "page": {
      if (destination.pageId === "home") {
        return { href: "/", external: false, newTab: false, internalPageId: "home" };
      }
      const match = pages.find((page) => page.id === destination.pageId);
      if (!match) return null;
      return {
        href: `/${match.slug}`,
        external: false,
        newTab: false,
        internalPageId: match.id,
      };
    }
    case "performances":
    case "tickets":
    case "donations":
    case "auditions":
    case "email_signup":
      return resolveStaticDestination(destination.kind);
    case "performance":
      return resolvePerformanceDestination(destination.performanceId, performances);
    case "document":
      return { href: destination.downloadPath, external: false, newTab: true };
    case "external":
      return { href: destination.url, external: true, newTab: destination.newTab };
    case "email":
      return { href: `mailto:${destination.email}`, external: true, newTab: false };
  }
}

export function displayPerformanceDate(value: string, timezone: string): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: timezone,
  }).format(new Date(value));
}

export function usePublicPerformanceSchedule(performances: readonly PublicPerformanceItem[]) {
  const [now] = useState(Date.now);
  const dated = performances.map((performance) => ({
    performance,
    startsAt: Date.parse(performance.startsAt),
  }));
  return {
    upcoming: prioritizeTicketedPerformances(
      dated.filter(({ startsAt }) => startsAt >= now).map(({ performance }) => performance),
    ),
    past: dated
      .filter(({ startsAt }) => startsAt < now)
      .sort((left, right) => right.startsAt - left.startsAt)
      .map(({ performance }) => performance),
  };
}
