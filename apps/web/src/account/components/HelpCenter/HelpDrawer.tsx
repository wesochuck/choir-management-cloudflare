import "../../../styles/components/help-center.css";
import { Sheet } from "@choir/ui";
import { useMemo, useState } from "react";
import { helpArticleBySlug } from "../../help/content";
import {
  isArticleVisibleToViewer,
  matchContextualHelpArticles,
  searchHelpMatches,
  type HelpSearchMatch,
} from "../../help/contextMatcher";
import { helpArticleIndex } from "../../help/indexMeta";
import { interpolateHelpText } from "../../help/terminology";
import type { HelpArticle, HelpArticleMeta, HelpViewerContext } from "../../help/types";
import { AppLink } from "../AuthenticatedShell/navigation";
import type { RouteState } from "../AuthenticatedShell/types";
import { HelpArticleRenderer } from "./HelpArticleRenderer";

export interface HelpDrawerProps {
  readonly onClose: () => void;
  readonly onNavigate: (href: string) => Promise<boolean>;
  readonly open: boolean;
  readonly restoreFocusRef?: { readonly current: HTMLElement | null };
  readonly route: RouteState;
  readonly viewer: HelpViewerContext;
}

interface DrawerViewState {
  readonly highlightSectionId: string | null;
  readonly slug: string;
}

function DrawerSearchResults({
  onOpenArticle,
  searchQuery,
  searchResults,
  viewer,
}: {
  readonly onOpenArticle: (slug: string, sectionId: string | null) => void;
  readonly searchQuery: string;
  readonly searchResults: readonly HelpSearchMatch[];
  readonly viewer: HelpViewerContext;
}) {
  if (searchResults.length === 0) {
    return <p className="empty-state">No help guides matched “{searchQuery.trim()}”.</p>;
  }
  return (
    <ul className="help-result-list">
      {searchResults.map(({ article: item, matchedSection }) => (
        <li key={item.slug}>
          <button
            className="help-result-button"
            onClick={() => {
              onOpenArticle(item.slug, matchedSection?.id ?? null);
            }}
            type="button"
          >
            <strong>{interpolateHelpText(item.title, viewer)}</strong>
            <span>{interpolateHelpText(item.summary, viewer)}</span>
            {matchedSection ? (
              <span className="help-search-hit">
                Matching section: {interpolateHelpText(matchedSection.heading, viewer)}
              </span>
            ) : null}
          </button>
        </li>
      ))}
    </ul>
  );
}

function DrawerArticleBody({
  activeArticle,
  contextualMatches,
  highlightSectionId,
  onNavigate,
  onSelectMatch,
  showTabs,
  viewer,
}: {
  readonly activeArticle: HelpArticle | undefined;
  readonly contextualMatches: readonly HelpArticleMeta[];
  readonly highlightSectionId: string | null;
  readonly onNavigate: (href: string) => void;
  readonly onSelectMatch: (slug: string) => void;
  readonly showTabs: boolean;
  readonly viewer: HelpViewerContext;
}) {
  return (
    <>
      {showTabs && contextualMatches.length > 1 ? (
        <div className="help-drawer__tabs" role="tablist" aria-label="Matching guides">
          {contextualMatches.map((match) => {
            const active = match.slug === activeArticle?.slug;
            return (
              <button
                aria-selected={active}
                className={`help-tab-pill${active ? " help-tab-pill--active" : ""}`}
                key={match.slug}
                onClick={() => {
                  onSelectMatch(match.slug);
                }}
                role="tab"
                title={interpolateHelpText(match.title, viewer)}
                type="button"
              >
                {interpolateHelpText(match.shortLabel ?? match.title, viewer)}
              </button>
            );
          })}
        </div>
      ) : null}

      {activeArticle ? (
        <HelpArticleRenderer
          article={activeArticle}
          compact
          highlightSectionId={highlightSectionId}
          onNavigate={onNavigate}
          viewer={viewer}
        />
      ) : (
        <p className="empty-state">
          Browse all available guides in the{" "}
          <AppLink className="help-inline-link" href="/help" onNavigate={onNavigate}>
            Help Center
          </AppLink>
          .
        </p>
      )}
    </>
  );
}

function resolveActiveDrawerArticle(
  currentView: DrawerViewState | null,
  contextualSlug: string | undefined,
  viewer: HelpViewerContext,
): HelpArticle | undefined {
  const selectedArticle = currentView ? helpArticleBySlug.get(currentView.slug) : undefined;
  if (selectedArticle && isArticleVisibleToViewer(selectedArticle, viewer)) {
    return selectedArticle;
  }
  return contextualSlug ? helpArticleBySlug.get(contextualSlug) : undefined;
}

export function HelpDrawer({
  onClose,
  onNavigate,
  open,
  restoreFocusRef,
  route,
  viewer,
}: HelpDrawerProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [history, setHistory] = useState<readonly DrawerViewState[]>([]);
  const [currentView, setCurrentView] = useState<DrawerViewState | null>(null);

  const contextualMatches = useMemo(
    () => matchContextualHelpArticles(helpArticleIndex, route, viewer),
    [route, viewer],
  );

  const searchResults = useMemo(
    () =>
      searchQuery.trim()
        ? searchHelpMatches(helpArticleIndex, searchQuery, viewer, helpArticleBySlug)
        : [],
    [searchQuery, viewer],
  );

  const contextualSlug = contextualMatches[0]?.slug;
  const activeArticle = resolveActiveDrawerArticle(currentView, contextualSlug, viewer);
  const activeHighlightSectionId =
    currentView && activeArticle?.slug === currentView.slug ? currentView.highlightSectionId : null;
  const canGoBack = (history.length > 0 || currentView !== null) && !searchQuery.trim();

  const openArticleInDrawer = (slug: string, sectionId: string | null = null) => {
    const previousSlug = activeArticle?.slug;
    if (previousSlug && (previousSlug !== slug || currentView?.highlightSectionId !== sectionId)) {
      setHistory((prev) => [
        ...prev,
        { highlightSectionId: currentView?.highlightSectionId ?? null, slug: previousSlug },
      ]);
    }
    setCurrentView({ highlightSectionId: sectionId, slug });
    setSearchQuery("");
  };

  const handleBack = () => {
    const last = history[history.length - 1] ?? null;
    setHistory(history.slice(0, -1));
    setCurrentView(last && (last.slug !== contextualSlug || last.highlightSectionId) ? last : null);
  };

  const navigateAndClose = (href: string) => {
    void onNavigate(href).then((allowed) => {
      if (allowed) onClose();
    });
  };

  const handleNavigate = (href: string) => {
    if (href.startsWith("/help/") && !href.startsWith("/help/glossary")) {
      const [rawSlug, rawHash] = href.slice("/help/".length).split("#");
      const slug = decodeURIComponent(rawSlug ?? "");
      const article = helpArticleBySlug.get(slug);
      if (article && isArticleVisibleToViewer(article, viewer)) {
        openArticleInDrawer(slug, rawHash === "" ? null : (rawHash ?? null));
        return;
      }
    }
    navigateAndClose(href);
  };

  const fullCenterHref = activeArticle
    ? `/help/${encodeURIComponent(activeArticle.slug)}${activeHighlightSectionId ? `#${activeHighlightSectionId}` : ""}`
    : "/help";

  return (
    <Sheet
      className="sheet--help"
      onClose={() => {
        setCurrentView(null);
        setHistory([]);
        setSearchQuery("");
        onClose();
      }}
      open={open}
      {...(restoreFocusRef ? { restoreFocusRef } : {})}
      title="Help and documentation"
    >
      <div className="help-drawer">
        <div className="help-drawer__header">
          <div className="help-drawer__title-group">
            {canGoBack ? (
              <button
                aria-label="Back to previous help guide"
                className="button button--secondary button--small help-drawer__back"
                onClick={handleBack}
                type="button"
              >
                ← Back
              </button>
            ) : null}
            <h2 className="help-drawer__title">Help for this page</h2>
          </div>
          <AppLink
            className="button button--secondary button--small help-drawer__center-link"
            href={fullCenterHref}
            onNavigate={navigateAndClose}
          >
            Help Center
          </AppLink>
        </div>

        <div className="help-drawer__search">
          <label className="sr-only" htmlFor="help-drawer-search">
            Search help guides
          </label>
          <input
            id="help-drawer-search"
            onChange={(event) => {
              setSearchQuery(event.target.value);
            }}
            placeholder="Search guides, workflows, or terms…"
            type="search"
            value={searchQuery}
          />
        </div>

        <div className="help-drawer__body">
          {searchQuery.trim() ? (
            <DrawerSearchResults
              onOpenArticle={openArticleInDrawer}
              searchQuery={searchQuery}
              searchResults={searchResults}
              viewer={viewer}
            />
          ) : (
            <DrawerArticleBody
              activeArticle={activeArticle}
              contextualMatches={contextualMatches}
              highlightSectionId={activeHighlightSectionId}
              onNavigate={handleNavigate}
              onSelectMatch={(slug) => {
                setCurrentView({ highlightSectionId: null, slug });
              }}
              showTabs={!currentView}
              viewer={viewer}
            />
          )}
        </div>
      </div>
    </Sheet>
  );
}
