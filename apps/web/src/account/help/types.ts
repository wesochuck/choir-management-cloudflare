import type { ModuleId, ModuleState } from "@choir/contracts";
import type { OrganizationFeatureId } from "../organizationFeatures/types";

export type HelpAudience =
  "account" | "admin" | "box-office" | "member" | "owner" | "platform" | "website-editor";

export type HelpCategory =
  | "account-security"
  | "communications"
  | "events-attendance"
  | "finance"
  | "getting-started"
  | "member-portal"
  | "music-practice"
  | "platform"
  | "roster-people"
  | "website-settings";

export interface HelpCategoryMeta {
  readonly description: string;
  readonly id: HelpCategory;
  readonly label: string;
}

export type HelpLinkTarget =
  | {
      readonly hash?: string;
      readonly kind: "feature";
      readonly featureId: OrganizationFeatureId;
      readonly query?: string;
    }
  | {
      readonly audience?: readonly HelpAudience[];
      readonly href: string;
      readonly kind: "route";
      readonly requiredModule?: ModuleId;
    }
  | {
      readonly anchor?: string;
      readonly kind: "article";
      readonly slug: string;
    }
  | {
      readonly kind: "glossary";
      readonly termId: string;
    };

export interface HelpActionItem {
  readonly description?: string;
  readonly label: string;
  readonly target: HelpLinkTarget;
}

export interface HelpCallout {
  readonly body: string;
  readonly title?: string;
  readonly tone: "info" | "tip" | "warning";
}

export interface HelpStep {
  readonly action?: HelpActionItem;
  readonly detail: string;
  readonly title: string;
}

export interface HelpTable {
  readonly caption?: string;
  readonly headers: readonly string[];
  readonly rows: readonly (readonly string[])[];
}

export interface HelpTroubleshootingItem {
  readonly fix: string;
  readonly issue: string;
}

export interface HelpSection {
  readonly actionLinks?: readonly HelpActionItem[];
  readonly body?: readonly string[];
  readonly bullets?: readonly string[];
  readonly callout?: HelpCallout;
  readonly expectedResult?: string;
  readonly heading: string;
  readonly id: string;
  readonly prerequisites?: readonly string[];
  readonly steps?: readonly HelpStep[];
  readonly table?: HelpTable;
  readonly troubleshooting?: readonly HelpTroubleshootingItem[];
}

export interface HelpRoutePattern {
  readonly pathname: string;
  readonly prefix?: boolean;
  readonly queryKey?: string;
  readonly queryValue?: string;
}

export interface HelpArticleMeta {
  readonly audiences: readonly HelpAudience[];
  readonly category: HelpCategory;
  readonly keywords: readonly string[];
  readonly quickLinks: readonly HelpActionItem[];
  readonly requiredModule?: ModuleId;
  readonly routePatterns: readonly HelpRoutePattern[];
  readonly shortLabel?: string;
  readonly slug: string;
  readonly summary: string;
  readonly title: string;
}

export interface HelpArticle extends HelpArticleMeta {
  readonly glossaryTermIds?: readonly string[];
  readonly relatedSlugs?: readonly string[];
  readonly sections: readonly HelpSection[];
}

export interface GlossaryTerm {
  readonly audiences?: readonly HelpAudience[];
  readonly category: HelpCategory;
  readonly definition: string;
  readonly id: string;
  readonly relatedArticleSlugs?: readonly string[];
  readonly relatedLinks?: readonly HelpActionItem[];
  readonly term: string;
}

export interface HelpViewerContext {
  readonly audiences: ReadonlySet<HelpAudience>;
  readonly isPlatformReadOnly: boolean;
  readonly modules: readonly ModuleState[];
  readonly organizationName?: string | null;
  readonly performerLabel: string;
  readonly rosterStructure?: "sections_only" | "sections_with_parts";
}

export type ResolvedHelpLink =
  | {
      readonly href: string;
      readonly label: string;
      readonly status: "available";
    }
  | {
      readonly canEnableModules: boolean;
      readonly label: string;
      readonly moduleId: ModuleId;
      readonly status: "module-disabled";
    }
  | {
      readonly label: string;
      readonly requiredRoleLabel: string;
      readonly status: "restricted";
    }
  | {
      readonly elevationHref: string;
      readonly label: string;
      readonly status: "read-only-platform";
    };
