import type { CommandPaletteAction, CommandPaletteWorkspace } from "./types";
import { helpArticleIndex } from "../../help/indexMeta";
import { getOrganizationPaletteEntries } from "../../organizationFeatures/selectors";

function workspacesForHelpAudiences(
  audiences: readonly string[],
): readonly CommandPaletteWorkspace[] {
  const result = new Set<CommandPaletteWorkspace>();
  if (audiences.includes("member")) result.add("member");
  if (
    audiences.includes("admin") ||
    audiences.includes("owner") ||
    audiences.includes("website-editor")
  ) {
    result.add("organization");
  }
  if (audiences.includes("platform")) result.add("platform");
  if (audiences.includes("account")) result.add("account");
  return [...result];
}

export const helpPaletteItems: readonly CommandPaletteAction[] = [
  {
    actionId: "act-open-help",
    badge: "Help",
    category: "actions",
    id: "act-open-help",
    subtitle: "Open contextual help drawer for the current page (Shift+?)",
    title: "Help for this page",
    workspaces: ["member", "organization", "platform", "account"],
  },
  {
    badge: "Help",
    category: "navigation",
    href: "/help",
    id: "nav-help-center",
    subtitle: "Browse interactive documentation, workflow guides, and shortcuts",
    title: "Help Center",
    workspaces: ["member", "organization", "platform", "account"],
  },
  {
    badge: "Help",
    category: "navigation",
    href: "/help/glossary",
    id: "nav-help-glossary",
    subtitle: "Definitions of product terms and domain concepts",
    title: "Interactive Glossary",
    workspaces: ["member", "organization", "platform", "account"],
  },
  ...helpArticleIndex.map((article): CommandPaletteAction => ({
    badge: "Help",
    category: "navigation",
    href: `/help/${encodeURIComponent(article.slug)}`,
    id: `help-${article.slug}`,
    helpArticle: article,
    keywords: article.keywords,
    requiredModule: article.requiredModule,
    subtitle: article.summary,
    title: `Help: ${article.title}`,
    workspaces: workspacesForHelpAudiences(article.audiences),
  })),
];
export const otherNavigationItems: readonly CommandPaletteAction[] = [
  {
    badge: "Action",
    category: "actions",
    href: "/admin/events?action=create",
    id: "act-create-event",
    subtitle: "Schedule a new rehearsal or performance event",
    title: "Create New Event",
  },
  {
    badge: "Action",
    category: "actions",
    href: "/admin/roster?action=add",
    id: "act-add-singer",
    subtitle: "Create a new roster profile or import via CSV",
    title: "Add Singer / Import Roster",
  },
  {
    badge: "Action",
    category: "actions",
    href: "/admin/communications?action=compose",
    id: "act-compose-message",
    subtitle: "Draft and broadcast an email/SMS communication",
    title: "Compose Communication",
  },
  {
    badge: "Action",
    category: "actions",
    href: "/admin/settings#export",
    id: "act-export-org",
    subtitle: "Generate portable ZIP export of all tenant records and files",
    title: "Export Organization Archive",
  },
  {
    badge: "Action",
    category: "actions",
    id: "act-toggle-theme",
    subtitle: "Switch between dark mode and light mode",
    title: "Toggle Theme (Light / Dark)",
    workspaces: ["member", "organization", "platform", "account"],
  },
  {
    badge: "Page",
    category: "navigation",
    href: "/dashboard",
    id: "nav-member-dashboard",
    subtitle: "Member dashboard, announcements, and quick status",
    title: "Dashboard",
    workspaces: ["member"],
  },
  {
    badge: "Page",
    category: "navigation",
    href: "/schedule",
    id: "nav-member-schedule",
    requiredModule: "events",
    subtitle: "Upcoming rehearsals, performances, call times, and RSVPs",
    title: "My Schedule",
    workspaces: ["member"],
  },
  {
    badge: "Page",
    category: "navigation",
    href: "/profile",
    id: "nav-member-profile",
    requiredModule: "roster",
    subtitle: "Personal contact info, voice part, emergency contacts, and attendance",
    title: "My Profile",
    workspaces: ["member"],
  },
  {
    badge: "Page",
    category: "navigation",
    href: "/directory",
    id: "nav-member-directory",
    requiredModule: "directory",
    subtitle: "Choir member roster, sections, and contact directory",
    title: "Member Directory",
    workspaces: ["member"],
  },
  {
    badge: "Page",
    category: "navigation",
    href: "/dues",
    id: "nav-member-dues",
    requiredModule: "dues",
    subtitle: "Season dues balance, payment status, and history",
    title: "Season Dues",
    workspaces: ["member"],
  },
  {
    badge: "Page",
    category: "navigation",
    href: "/practice",
    id: "nav-member-practice",
    requiredModule: "practice_player",
    subtitle: "Practice audio tracks, part-specific recordings, and set lists",
    title: "Practice Player",
    workspaces: ["member"],
  },
  {
    badge: "Page",
    category: "navigation",
    href: "/member/resources",
    id: "nav-member-resources",
    requiredModule: "resources",
    subtitle: "Shared choir handbooks, documents, and reference files",
    title: "Member Resources",
    workspaces: ["member"],
  },
];
export const staticNavigationItems: readonly CommandPaletteAction[] = [
  ...getOrganizationPaletteEntries({ modules: [], status: "ready", isOwner: true }),
  ...otherNavigationItems,
  ...helpPaletteItems,
];
