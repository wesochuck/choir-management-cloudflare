import type { AccessState, RouteState } from "../components/AuthenticatedShell/types";
import type {
  GlossaryTerm,
  HelpArticle,
  HelpArticleMeta,
  HelpAudience,
  HelpRoutePattern,
  HelpSection,
  HelpViewerContext,
} from "./types";

export interface HelpSearchMatch {
  readonly article: HelpArticleMeta;
  readonly matchedSection?: {
    readonly heading: string;
    readonly id: string;
  };
  readonly score: number;
}

export function deriveHelpAudiences(
  access: AccessState,
  platformAvailable: boolean,
): ReadonlySet<HelpAudience> {
  const audiences = new Set<HelpAudience>(["account"]);
  if (platformAvailable) {
    audiences.add("platform");
  }
  if (access.status === "ready") {
    if (access.context.websiteOnly) {
      audiences.add("website-editor");
    } else if (access.context.boxOfficeOnly) {
      audiences.add("box-office");
    } else {
      audiences.add("member");
      if (access.context.websiteEditor) {
        audiences.add("website-editor");
      }
      if (access.context.boxOffice) {
        audiences.add("box-office");
      }
      if (access.context.role === "administrator") {
        audiences.add("admin");
      } else if (access.context.role === "owner") {
        audiences.add("admin");
        audiences.add("owner");
      }
    }
  } else if (access.status === "platform-scoped") {
    audiences.add("admin");
    if (access.platformContext.canEdit) {
      audiences.add("owner");
    }
  }
  return audiences;
}

export function isGlossaryTermVisibleToViewer(
  term: GlossaryTerm,
  viewer: HelpViewerContext,
): boolean {
  if (!term.audiences || term.audiences.length === 0) return true;
  return term.audiences.some((audience) => viewer.audiences.has(audience));
}

export function isArticleVisibleToViewer(
  article: HelpArticleMeta,
  viewer: HelpViewerContext,
): boolean {
  const audienceMatch = article.audiences.some((audience) => viewer.audiences.has(audience));
  if (!audienceMatch) return false;

  if (!article.requiredModule) return true;
  if (viewer.modules.length === 0) return true;

  const moduleEnabled =
    viewer.modules.find((module) => module.id === article.requiredModule)?.enabled ?? true;
  if (moduleEnabled) return true;

  // Organization Owners & Administrators can still read guides for disabled modules
  // (to learn what a module does and jump to /admin/settings/modules to enable it).
  return viewer.audiences.has("admin") || viewer.audiences.has("owner");
}

function scorePattern(pattern: HelpRoutePattern, route: RouteState): number {
  const normalizedPath = route.pathname.replace(/\/+$/, "") || "/";
  const patternPath = pattern.pathname.replace(/\/+$/, "") || "/";

  let pathScore: number;
  if (normalizedPath === patternPath) {
    pathScore = 100 + patternPath.length;
  } else if (pattern.prefix && normalizedPath.startsWith(`${patternPath}/`)) {
    pathScore = 50 + patternPath.length;
  } else {
    return 0;
  }

  if (pattern.queryKey) {
    const params = new URLSearchParams(route.search);
    const actual = params.get(pattern.queryKey);
    if (pattern.queryValue !== undefined) {
      if (actual !== pattern.queryValue) return 0;
      pathScore += 40;
    } else if (actual !== null) {
      pathScore += 20;
    } else {
      return 0;
    }
  }

  return pathScore;
}

export function matchContextualHelpArticles(
  articles: readonly HelpArticleMeta[],
  route: RouteState,
  viewer: HelpViewerContext,
): readonly HelpArticleMeta[] {
  const visible = articles.filter((article) => isArticleVisibleToViewer(article, viewer));
  const scored: { readonly article: HelpArticleMeta; readonly score: number }[] = [];

  for (const article of visible) {
    let bestScore = 0;
    for (const pattern of article.routePatterns) {
      const score = scorePattern(pattern, route);
      if (score > bestScore) bestScore = score;
    }
    if (bestScore > 0) {
      scored.push({ article, score: bestScore });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.article.title.localeCompare(b.article.title));

  if (scored.length > 0) {
    return scored.map((entry) => entry.article);
  }

  // Fallback to getting-started articles for the viewer's audiences
  return visible.filter((article) => article.category === "getting-started").slice(0, 3);
}

function sectionSearchText(section: HelpSection): string {
  const parts: string[] = [section.heading, ...(section.body ?? [])];
  if (section.bullets) parts.push(...section.bullets);
  if (section.prerequisites) parts.push(...section.prerequisites);
  if (section.expectedResult) parts.push(section.expectedResult);
  if (section.callout) {
    if (section.callout.title) parts.push(section.callout.title);
    parts.push(section.callout.body);
  }
  for (const step of section.steps ?? []) {
    parts.push(step.title, step.detail);
  }
  for (const item of section.troubleshooting ?? []) {
    parts.push(item.issue, item.fix);
  }
  if (section.table) {
    if (section.table.caption) parts.push(section.table.caption);
    parts.push(...section.table.headers);
    for (const row of section.table.rows) parts.push(...row);
  }
  return parts.join(" ").toLowerCase();
}

function isFullArticle(entry: HelpArticleMeta): entry is HelpArticle {
  return "sections" in entry && Array.isArray(entry.sections);
}

function findBestSectionMatch(
  sectionIndex: readonly {
    readonly heading: string;
    readonly headingLower: string;
    readonly id: string;
    readonly text: string;
  }[],
  trimmed: string,
  tokens: readonly string[],
): { readonly heading: string; readonly id: string; readonly score: number } | null {
  let best: { readonly heading: string; readonly id: string; readonly score: number } | null = null;
  for (const section of sectionIndex) {
    let score = 0;
    if (section.headingLower.includes(trimmed)) score += 35;
    else if (tokens.every((token) => section.headingLower.includes(token))) score += 22;
    if (section.text.includes(trimmed)) score += 18;
    else if (tokens.every((token) => section.text.includes(token))) score += 10;

    if (score > 0 && (!best || score > best.score)) {
      best = { heading: section.heading, id: section.id, score };
    }
  }
  return best;
}

function scoreArticleMatch(
  article: HelpArticleMeta,
  trimmed: string,
  tokens: readonly string[],
  fullArticleBySlug?: ReadonlyMap<string, HelpArticle>,
): HelpSearchMatch | null {
  const titleLower = article.title.toLowerCase();
  const summaryLower = article.summary.toLowerCase();
  const keywordsLower = article.keywords.join(" ").toLowerCase();
  const full = isFullArticle(article) ? article : fullArticleBySlug?.get(article.slug);

  const sectionIndex = full
    ? full.sections.map((section) => ({
        heading: section.heading,
        headingLower: section.heading.toLowerCase(),
        id: section.id,
        text: sectionSearchText(section),
      }))
    : [];

  const combined = [
    titleLower,
    summaryLower,
    keywordsLower,
    ...sectionIndex.map((section) => section.text),
  ].join(" ");

  if (!tokens.every((token) => combined.includes(token))) {
    return null;
  }

  let score = 10;
  if (titleLower.includes(trimmed)) score += 100;
  else if (tokens.every((token) => titleLower.includes(token))) score += 60;
  if (keywordsLower.includes(trimmed)) score += 40;
  else if (tokens.every((token) => keywordsLower.includes(token))) score += 25;
  if (summaryLower.includes(trimmed)) score += 20;

  const bestSection = findBestSectionMatch(sectionIndex, trimmed, tokens);
  if (bestSection) score += bestSection.score;

  return {
    article,
    score,
    ...(bestSection
      ? { matchedSection: { heading: bestSection.heading, id: bestSection.id } }
      : {}),
  };
}

export function searchHelpMatches(
  articles: readonly HelpArticleMeta[],
  query: string,
  viewer: HelpViewerContext,
  fullArticleBySlug?: ReadonlyMap<string, HelpArticle>,
): readonly HelpSearchMatch[] {
  const visible = articles.filter((article) => isArticleVisibleToViewer(article, viewer));
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) {
    return visible.map((article) => ({ article, score: 0 }));
  }

  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const scored: HelpSearchMatch[] = [];
  for (const article of visible) {
    const match = scoreArticleMatch(article, trimmed, tokens, fullArticleBySlug);
    if (match) scored.push(match);
  }

  scored.sort((a, b) => b.score - a.score || a.article.title.localeCompare(b.article.title));
  return scored;
}

export function searchHelpArticles(
  articles: readonly HelpArticleMeta[],
  query: string,
  viewer: HelpViewerContext,
  fullArticleBySlug?: ReadonlyMap<string, HelpArticle>,
): readonly HelpArticleMeta[] {
  return searchHelpMatches(articles, query, viewer, fullArticleBySlug).map(
    (entry) => entry.article,
  );
}
