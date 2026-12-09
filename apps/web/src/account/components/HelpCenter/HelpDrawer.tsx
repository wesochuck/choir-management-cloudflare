import "../../../styles/components/help-center.css";
import { Sheet } from "@choir/ui";
import { useMemo, useState } from "react";
import { helpArticleBySlug } from "../../help/content";
import {
  isArticleVisibleToViewer,
  matchContextualHelpArticles,
  searchHelpArticles,
} from "../../help/contextMatcher";
import { helpArticleIndex } from "../../help/indexMeta";
import { interpolateHelpText } from "../../help/terminology";
import type { HelpViewerContext } from "../../help/types";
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

export function HelpDrawer({
  onClose,
  onNavigate,
  open,
  restoreFocusRef,
  route,
  viewer,
}: HelpDrawerProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);

  const contextualMatches = useMemo(
    () => matchContextualHelpArticles(helpArticleIndex, route, viewer),
    [route, viewer],
  );

  const searchResults = useMemo(
    () => (searchQuery.trim() ? searchHelpArticles(helpArticleIndex, searchQuery, viewer) : []),
    [searchQuery, viewer],
  );

  const selectedArticle = selectedSlug ? helpArticleBySlug.get(selectedSlug) : undefined;
  const contextualSlug = contextualMatches[0]?.slug;
  const activeArticle =
    selectedArticle && isArticleVisibleToViewer(selectedArticle, viewer)
      ? selectedArticle
      : contextualSlug
        ? helpArticleBySlug.get(contextualSlug)
        : undefined;

  const navigateAndClose = (href: string) => {
    void onNavigate(href).then((allowed) => {
      if (allowed) onClose();
    });
  };

  const handleNavigate = (href: string) => {
    if (href.startsWith("/help/glossary")) {
      navigateAndClose(href);
      return;
    }

    if (href.startsWith("/help/")) {
      const slug = decodeURIComponent(href.slice("/help/".length).split("#")[0] ?? "");
      const article = helpArticleBySlug.get(slug);
      if (article && isArticleVisibleToViewer(article, viewer)) {
        setSelectedSlug(slug);
        setSearchQuery("");
        return;
      }
    }

    navigateAndClose(href);
  };

  return (
    <Sheet
      className="sheet--help"
      onClose={() => {
        setSelectedSlug(null);
        setSearchQuery("");
        onClose();
      }}
      open={open}
      {...(restoreFocusRef ? { restoreFocusRef } : {})}
      title="Help and documentation"
    >
      <div className="help-drawer">
        <div className="help-drawer__header">
          <h2 className="help-drawer__title">Help for this page</h2>
          <AppLink
            className="button button--secondary button--small help-drawer__center-link"
            href={activeArticle ? `/help/${encodeURIComponent(activeArticle.slug)}` : "/help"}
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
            <div className="help-search-results">
              {searchResults.length === 0 ? (
                <p className="empty-state">No help guides matched “{searchQuery.trim()}”.</p>
              ) : (
                <ul className="help-result-list">
                  {searchResults.map((item) => (
                    <li key={item.slug}>
                      <button
                        className="help-result-button"
                        onClick={() => {
                          setSelectedSlug(item.slug);
                          setSearchQuery("");
                        }}
                        type="button"
                      >
                        <strong>{interpolateHelpText(item.title, viewer)}</strong>
                        <span>{interpolateHelpText(item.summary, viewer)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <>
              {contextualMatches.length > 1 ? (
                <div className="help-drawer__tabs" role="tablist" aria-label="Matching guides">
                  {contextualMatches.map((match) => {
                    const active = match.slug === activeArticle?.slug;
                    return (
                      <button
                        aria-selected={active}
                        className={`help-tab-pill${active ? " help-tab-pill--active" : ""}`}
                        key={match.slug}
                        onClick={() => {
                          setSelectedSlug(match.slug);
                        }}
                        role="tab"
                        type="button"
                      >
                        {interpolateHelpText(match.title, viewer)}
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {activeArticle ? (
                <HelpArticleRenderer
                  article={activeArticle}
                  compact
                  onNavigate={handleNavigate}
                  viewer={viewer}
                />
              ) : (
                <p className="empty-state">
                  Browse all available guides in the{" "}
                  <AppLink className="help-inline-link" href="/help" onNavigate={handleNavigate}>
                    Help Center
                  </AppLink>
                  .
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </Sheet>
  );
}
