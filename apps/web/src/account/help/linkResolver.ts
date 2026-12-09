import type { ModuleId } from "@choir/contracts";
import { organizationFeatures } from "../organizationFeatures/registry";
import type { OrganizationFeature } from "../organizationFeatures/types";
import { interpolateHelpText } from "./terminology";
import type { HelpAudience, HelpLinkTarget, HelpViewerContext, ResolvedHelpLink } from "./types";

const featureById = new Map<string, OrganizationFeature>(
  organizationFeatures.map((feature) => [feature.id, feature]),
);

function isModuleEnabled(
  moduleId: ModuleId | null | undefined,
  viewer: HelpViewerContext,
): boolean {
  if (!moduleId) return true;
  if (viewer.modules.length === 0) return true;
  return viewer.modules.find((module) => module.id === moduleId)?.enabled ?? true;
}

function audienceLabel(audiences: readonly HelpAudience[]): string {
  if (audiences.includes("owner") && !audiences.includes("admin")) return "Organization Owner";
  if (audiences.includes("platform") && audiences.length === 1) return "Platform Administrator";
  if (audiences.includes("website-editor") && !audiences.includes("member")) {
    return "Website Editor";
  }
  if (audiences.includes("box-office") && !audiences.includes("member")) {
    return "Box Office";
  }
  if (audiences.includes("admin") || audiences.includes("owner")) {
    return "Organization Administrator";
  }
  return "Organization Member";
}

function hasAnyAudience(
  required: readonly HelpAudience[] | undefined,
  viewer: HelpViewerContext,
): boolean {
  if (!required || required.length === 0) return true;
  return required.some((audience) => viewer.audiences.has(audience));
}

function buildFeatureHref(feature: OrganizationFeature, query?: string, hash?: string): string {
  const base = feature.href;
  const withQuery = query
    ? `${base}${base.includes("?") ? "&" : "?"}${query.replace(/^\?/, "")}`
    : base;
  return hash ? `${withQuery}#${hash.replace(/^#/, "")}` : withQuery;
}

function resolveFeatureLink(
  resolvedLabel: string,
  target: Extract<HelpLinkTarget, { readonly kind: "feature" }>,
  viewer: HelpViewerContext,
  canEnableModules: boolean,
): ResolvedHelpLink {
  const feature = featureById.get(target.featureId);
  if (!feature) {
    return {
      label: resolvedLabel,
      requiredRoleLabel: "Unavailable",
      status: "restricted",
    };
  }

  const requiredAudiences: readonly HelpAudience[] =
    feature.id === "public-website"
      ? ["admin", "owner", "website-editor"]
      : feature.id === "ticketing"
        ? ["admin", "owner", "box-office"]
        : feature.palette?.ownerOnly
          ? ["owner"]
          : ["admin", "owner"];

  if (viewer.isPlatformReadOnly && feature.href !== "/admin") {
    return {
      elevationHref: "/platform/access",
      label: resolvedLabel,
      status: "read-only-platform",
    };
  }

  if (!hasAnyAudience(requiredAudiences, viewer)) {
    return {
      label: resolvedLabel,
      requiredRoleLabel: audienceLabel(requiredAudiences),
      status: "restricted",
    };
  }

  if (feature.requiredModule && !isModuleEnabled(feature.requiredModule, viewer)) {
    return {
      canEnableModules,
      label: resolvedLabel,
      moduleId: feature.requiredModule,
      status: "module-disabled",
    };
  }

  return {
    href: buildFeatureHref(feature, target.query, target.hash),
    label: resolvedLabel,
    status: "available",
  };
}

function resolveRouteLink(
  resolvedLabel: string,
  target: Extract<HelpLinkTarget, { readonly kind: "route" }>,
  viewer: HelpViewerContext,
  canEnableModules: boolean,
): ResolvedHelpLink {
  if (viewer.isPlatformReadOnly && target.href.startsWith("/admin/")) {
    return {
      elevationHref: "/platform/access",
      label: resolvedLabel,
      status: "read-only-platform",
    };
  }

  if (!hasAnyAudience(target.audience, viewer)) {
    return {
      label: resolvedLabel,
      requiredRoleLabel: audienceLabel(target.audience ?? []),
      status: "restricted",
    };
  }

  if (target.requiredModule && !isModuleEnabled(target.requiredModule, viewer)) {
    return {
      canEnableModules,
      label: resolvedLabel,
      moduleId: target.requiredModule,
      status: "module-disabled",
    };
  }

  return {
    href: target.href,
    label: resolvedLabel,
    status: "available",
  };
}

export function resolveHelpLink(
  label: string,
  target: HelpLinkTarget,
  viewer: HelpViewerContext,
): ResolvedHelpLink {
  const resolvedLabel = interpolateHelpText(label, viewer);
  const canEnableModules = viewer.audiences.has("admin") || viewer.audiences.has("owner");

  if (target.kind === "article") {
    const anchor = target.anchor ? `#${target.anchor.replace(/^#/, "")}` : "";
    return {
      href: `/help/${encodeURIComponent(target.slug)}${anchor}`,
      label: resolvedLabel,
      status: "available",
    };
  }

  if (target.kind === "glossary") {
    return {
      href: `/help/glossary#${encodeURIComponent(target.termId)}`,
      label: resolvedLabel,
      status: "available",
    };
  }

  if (target.kind === "feature") {
    return resolveFeatureLink(resolvedLabel, target, viewer, canEnableModules);
  }

  return resolveRouteLink(resolvedLabel, target, viewer, canEnableModules);
}
