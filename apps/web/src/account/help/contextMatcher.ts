import type { AccessState, RouteState } from "../components/AuthenticatedShell/types";
import type { HelpArticleMeta, HelpAudience, HelpRoutePattern, HelpViewerContext } from "./types";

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

export function searchHelpArticles(
  articles: readonly HelpArticleMeta[],
  query: string,
  viewer: HelpViewerContext,
): readonly HelpArticleMeta[] {
  const visible = articles.filter((article) => isArticleVisibleToViewer(article, viewer));
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return visible;

  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const scored: { readonly article: HelpArticleMeta; readonly score: number }[] = [];

  for (const article of visible) {
    const titleLower = article.title.toLowerCase();
    const summaryLower = article.summary.toLowerCase();
    const keywordsLower = article.keywords.join(" ").toLowerCase();
    const combined = `${titleLower} ${summaryLower} ${keywordsLower}`;

    if (!tokens.every((token) => combined.includes(token))) {
      continue;
    }

    let score = 0;
    if (titleLower.includes(trimmed)) score += 100;
    else if (tokens.every((token) => titleLower.includes(token))) score += 60;
    if (keywordsLower.includes(trimmed)) score += 40;
    if (summaryLower.includes(trimmed)) score += 20;
    score += 10;

    scored.push({ article, score });
  }

  scored.sort((a, b) => b.score - a.score || a.article.title.localeCompare(b.article.title));
  return scored.map((entry) => entry.article);
}
