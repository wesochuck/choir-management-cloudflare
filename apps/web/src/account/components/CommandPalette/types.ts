import type { HelpArticleMeta, HelpViewerContext } from "../../help/types";
import type { OrganizationFeatureContext } from "../../organizationFeatures/types";
import type { SearchCategory } from "@choir/contracts";

export type CommandPaletteWorkspace = "account" | "member" | "organization" | "platform";

export interface CommandPaletteAction {
  readonly helpArticle?: HelpArticleMeta;
  readonly keywords?: readonly string[];
  readonly actionId?: string | undefined;
  readonly badge?: string | undefined;
  readonly category: SearchCategory;
  readonly href?: string | undefined;
  readonly icon?: string | undefined;
  readonly id: string;
  readonly onSelect?: (() => void) | undefined;
  readonly ownerOnly?: boolean | undefined;
  readonly requiredModule?: string | undefined;
  readonly subtitle?: string | undefined;
  readonly title: string;
  readonly workspaces?: readonly CommandPaletteWorkspace[] | undefined;
}

export interface RecentItem {
  readonly actionId?: string | undefined;
  readonly badge?: string | undefined;
  readonly category: SearchCategory;
  readonly href?: string | undefined;
  readonly id: string;
  readonly subtitle?: string | undefined;
  readonly timestamp: number;
  readonly title: string;
}

export type PrefixKeyword =
  "action" | "actions" | "event" | "events" | "music" | "poll" | "polls" | "roster" | "settings";

export interface CommandPaletteProps {
  readonly helpViewer?: HelpViewerContext | undefined;
  readonly organizationContext?: OrganizationFeatureContext | undefined;
  readonly isOwner: boolean;
  readonly modules: readonly string[];
  readonly onClose: () => void;
  readonly onNavigate: (path: string) => void;
  readonly onOpenHelp?: (() => void) | undefined;
  readonly onToggleTheme: () => void;
  readonly open: boolean;
  readonly selectedWorkspace?: CommandPaletteWorkspace | undefined;
}
