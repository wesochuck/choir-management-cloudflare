import "../../../styles/components/help-center.css";
import { useMemo, useState, useSyncExternalStore } from "react";
import { glossaryTerms, helpArticleBySlug } from "../../help/content";
import {
  isArticleVisibleToViewer,
  isGlossaryTermVisibleToViewer,
  searchHelpMatches,
} from "../../help/contextMatcher";
import { helpArticleIndex, helpCategories } from "../../help/indexMeta";
import { interpolateHelpText } from "../../help/terminology";
import type { HelpCategory, HelpViewerContext } from "../../help/types";
import { AppLink } from "../AuthenticatedShell/navigation";
import { HelpActionLink } from "./HelpActionLink";
import { HelpArticleRenderer } from "./HelpArticleRenderer";

export interface HelpCenterPageProps {
  readonly onNavigate: (href: string) => void;
  readonly pathname: string;
  readonly viewer: HelpViewerContext;
}

const START_HERE_PRIORITY: readonly string[] = [
  "getting-started-admin",
  "getting-started-member",
  "box-office-check-in",
  "public-website-editor",
  "events-rsvp-attendance",
  "member-schedule-rsvps",
  "member-practice-player",
  "roster-and-status-automation",
  "account-and-sign-in",
];

function readHashId(): string | null {
  if (typeof window === "undefined") return null;
  const raw = window.location.hash.replace(/^#/, "");
  return raw ? decodeURIComponent(raw) : null;
}

function subscribeHash(callback: () => void): () => void {
  window.addEventListener("hashchange", callback);
  return () => {
    window.removeEventListener("hashchange", callback);
  };
}

export function HelpCenterPage({ onNavigate, pathname, viewer }: HelpCenterPageProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<HelpCategory | "all">("all");
  const hashId = useSyncExternalStore(subscribeHash, readHashId, () => null);

  const visibleArticles = useMemo(
    () => helpArticleIndex.filter((article) => isArticleVisibleToViewer(article, viewer)),
    [viewer],
  );

  const searchMatches = useMemo(() => {
    const matched = searchHelpMatches(visibleArticles, searchQuery, viewer, helpArticleBySlug);
    return selectedCategory === "all"
      ? matched
      : matched.filter((entry) => entry.article.category === selectedCategory);
  }, [searchQuery, selectedCategory, viewer, visibleArticles]);

  const availableCategories = useMemo(() => {
    const present = new Set(visibleArticles.map((article) => article.category));
    return helpCategories.filter((cat) => present.has(cat.id));
  }, [visibleArticles]);

  const activeCategoryMeta =
    selectedCategory === "all"
      ? null
      : (availableCategories.find((cat) => cat.id === selectedCategory) ?? null);

  const startHereArticles = useMemo(() => {
    const bySlug = new Map(visibleArticles.map((article) => [article.slug, article]));
    return START_HERE_PRIORITY.map((slug) => bySlug.get(slug))
      .filter((entry): entry is (typeof visibleArticles)[number] => entry !== undefined)
      .slice(0, 3);
  }, [visibleArticles]);

  // /help/glossary
  if (pathname === "/help/glossary") {
    const queryLower = searchQuery.trim().toLowerCase();
    const visibleGlossary = glossaryTerms
      .filter((entry) => {
        if (!isGlossaryTermVisibleToViewer(entry, viewer)) {
          return false;
        }
        if (!queryLower) return true;
        return (
          entry.term.toLowerCase().includes(queryLower) ||
          entry.definition.toLowerCase().includes(queryLower)
        );
      })
      .sort((a, b) => a.term.localeCompare(b.term));

    return (
      <div className="help-center">
        <div className="help-center__toolbar">
          <AppLink
            className="button button--secondary button--control-height"
            href="/help"
            onNavigate={onNavigate}
          >
            ← All guides
          </AppLink>
          <label className="sr-only" htmlFor="help-glossary-search">
            Filter glossary terms
          </label>
          <input
            className="help-center__search-input"
            id="help-glossary-search"
            onChange={(event) => {
              setSearchQuery(event.target.value);
            }}
            placeholder="Filter glossary terms…"
            type="search"
            value={searchQuery}
          />
        </div>

        <p className="help-center__intro">
          Plain-English definitions of common terms you will see around the portal.
        </p>

        {visibleGlossary.length === 0 ? (
          <p className="empty-state">No glossary terms matched “{searchQuery.trim()}”.</p>
        ) : (
          <div className="help-glossary-grid">
            {visibleGlossary.map((entry) => (
              <section
                className={`surface-card help-glossary-card${hashId === entry.id ? " help-section--highlighted" : ""}`}
                id={entry.id}
                key={entry.id}
              >
                <h2>{entry.term}</h2>
                <p>{interpolateHelpText(entry.definition, viewer)}</p>
                {entry.relatedLinks && entry.relatedLinks.length > 0 ? (
                  <div className="help-action-row">
                    {entry.relatedLinks.map((link) => (
                      <HelpActionLink
                        item={link}
                        key={`${entry.id}-${link.label}`}
                        onNavigate={onNavigate}
                        viewer={viewer}
                      />
                    ))}
                  </div>
                ) : null}
                {entry.relatedArticleSlugs && entry.relatedArticleSlugs.length > 0 ? (
                  <div className="help-glossary-card__guides">
                    {entry.relatedArticleSlugs.map((slug) => {
                      const guide = helpArticleBySlug.get(slug);
                      if (!guide || !isArticleVisibleToViewer(guide, viewer)) return null;
                      return (
                        <AppLink
                          className="help-inline-link"
                          href={`/help/${encodeURIComponent(slug)}`}
                          key={slug}
                          onNavigate={onNavigate}
                        >
                          Read: {interpolateHelpText(guide.title, viewer)}
                        </AppLink>
                      );
                    })}
                  </div>
                ) : null}
              </section>
            ))}
          </div>
        )}
      </div>
    );
  }

  // /help/:slug
  if (pathname.startsWith("/help/")) {
    const slug = decodeURIComponent(pathname.slice("/help/".length));
    const article = helpArticleBySlug.get(slug);

    if (!article || !isArticleVisibleToViewer(article, viewer)) {
      return (
        <section className="surface-card empty-page">
          <h2>Help guide not found</h2>
          <p>This guide does not exist or is not available for your current workspace role.</p>
          <AppLink className="button button--primary" href="/help" onNavigate={onNavigate}>
            Browse Help Center
          </AppLink>
        </section>
      );
    }

    return (
      <div className="help-center help-center--article">
        <div className="help-center__toolbar">
          <AppLink
            className="button button--secondary button--control-height"
            href="/help"
            onNavigate={onNavigate}
          >
            ← All guides
          </AppLink>
          <AppLink
            className="button button--secondary button--control-height"
            href="/help/glossary"
            onNavigate={onNavigate}
          >
            Glossary
          </AppLink>
        </div>

        <div className="help-article-layout">
          <div className="surface-card help-article-layout__main">
            <HelpArticleRenderer
              article={article}
              highlightSectionId={hashId}
              onNavigate={onNavigate}
              viewer={viewer}
            />
          </div>

          {article.sections.length > 1 ? (
            <aside aria-label="On this page" className="help-article-layout__toc">
              <details className="help-toc-details" open>
                <summary>On this page</summary>
                <ul>
                  {article.sections.map((section) => (
                    <li key={section.id}>
                      <a href={`#${section.id}`}>{interpolateHelpText(section.heading, viewer)}</a>
                    </li>
                  ))}
                </ul>
              </details>
            </aside>
          ) : null}
        </div>
      </div>
    );
  }

  const showStartHere =
    !searchQuery.trim() && selectedCategory === "all" && startHereArticles.length > 0;

  // /help landing
  return (
    <div className="help-center">
      <div className="help-center__toolbar">
        <label className="sr-only" htmlFor="help-center-search">
          Search documentation
        </label>
        <input
          className="help-center__search-input"
          id="help-center-search"
          onChange={(event) => {
            setSearchQuery(event.target.value);
          }}
          placeholder="Search guides, tasks, or words like “check”, “refund”, or “calendar”…"
          type="search"
          value={searchQuery}
        />
        <AppLink
          className="button button--secondary button--control-height"
          href="/help/glossary"
          onNavigate={onNavigate}
        >
          Interactive Glossary
        </AppLink>
      </div>

      {showStartHere ? (
        <section aria-labelledby="help-start-here-heading" className="help-start-here">
          <div className="help-start-here__header">
            <h2 id="help-start-here-heading">Start here</h2>
            <p>Quick paths based on your role.</p>
          </div>
          <div className="help-start-here__grid">
            {startHereArticles.map((article) => (
              <AppLink
                className="help-start-card"
                href={`/help/${encodeURIComponent(article.slug)}`}
                key={`start-${article.slug}`}
                onNavigate={onNavigate}
              >
                <strong>{interpolateHelpText(article.title, viewer)}</strong>
                <span>{interpolateHelpText(article.summary, viewer)}</span>
              </AppLink>
            ))}
          </div>
        </section>
      ) : null}

      <div className="help-category-pills" role="group" aria-label="Filter by category">
        <button
          aria-pressed={selectedCategory === "all"}
          className={`help-tab-pill${selectedCategory === "all" ? " help-tab-pill--active" : ""}`}
          onClick={() => {
            setSelectedCategory("all");
          }}
          type="button"
        >
          All ({visibleArticles.length})
        </button>
        {availableCategories.map((cat) => (
          <button
            aria-pressed={selectedCategory === cat.id}
            className={`help-tab-pill${selectedCategory === cat.id ? " help-tab-pill--active" : ""}`}
            key={cat.id}
            onClick={() => {
              setSelectedCategory(cat.id);
            }}
            title={cat.description}
            type="button"
          >
            {cat.label}
          </button>
        ))}
      </div>

      {activeCategoryMeta ? (
        <p className="help-category-description">{activeCategoryMeta.description}</p>
      ) : null}

      {searchMatches.length === 0 ? (
        <p className="empty-state">No guides matched your filter. Try a different search term.</p>
      ) : (
        <div className="help-card-grid">
          {searchMatches.map(({ article, matchedSection }) => (
            <section className="surface-card help-guide-card" key={article.slug}>
              <AppLink
                className="help-guide-card__title"
                href={`/help/${encodeURIComponent(article.slug)}`}
                onNavigate={onNavigate}
              >
                <h2>{interpolateHelpText(article.title, viewer)}</h2>
              </AppLink>
              <p className="help-guide-card__summary">
                {interpolateHelpText(article.summary, viewer)}
              </p>
              {matchedSection ? (
                <p className="help-search-hit">
                  Jump to section:{" "}
                  <AppLink
                    className="help-inline-link"
                    href={`/help/${encodeURIComponent(article.slug)}#${encodeURIComponent(matchedSection.id)}`}
                    onNavigate={onNavigate}
                  >
                    {interpolateHelpText(matchedSection.heading, viewer)}
                  </AppLink>
                </p>
              ) : null}
              {article.quickLinks.length > 0 ? (
                <div className="help-action-row">
                  {article.quickLinks.map((link) => (
                    <HelpActionLink
                      item={link}
                      key={`${article.slug}-${link.label}`}
                      onNavigate={onNavigate}
                      viewer={viewer}
                    />
                  ))}
                </div>
              ) : null}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
