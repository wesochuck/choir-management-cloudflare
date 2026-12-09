import "../../../styles/components/help-center.css";
import { useMemo, useState } from "react";
import { glossaryTerms, helpArticleBySlug } from "../../help/content";
import { isArticleVisibleToViewer, searchHelpArticles } from "../../help/contextMatcher";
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

export function HelpCenterPage({ onNavigate, pathname, viewer }: HelpCenterPageProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<HelpCategory | "all">("all");

  const visibleArticles = useMemo(
    () => helpArticleIndex.filter((article) => isArticleVisibleToViewer(article, viewer)),
    [viewer],
  );

  const filteredArticles = useMemo(() => {
    const matched = searchHelpArticles(visibleArticles, searchQuery, viewer);
    return selectedCategory === "all"
      ? matched
      : matched.filter((article) => article.category === selectedCategory);
  }, [searchQuery, selectedCategory, viewer, visibleArticles]);

  const availableCategories = useMemo(() => {
    const present = new Set(visibleArticles.map((article) => article.category));
    return helpCategories.filter((cat) => present.has(cat.id));
  }, [visibleArticles]);

  // /help/glossary
  if (pathname === "/help/glossary") {
    const queryLower = searchQuery.trim().toLowerCase();
    const visibleGlossary = glossaryTerms
      .filter((entry) => {
        if (entry.audiences && !entry.audiences.some((a) => viewer.audiences.has(a))) {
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

        {visibleGlossary.length === 0 ? (
          <p className="empty-state">No glossary terms matched “{searchQuery.trim()}”.</p>
        ) : (
          <div className="help-glossary-grid">
            {visibleGlossary.map((entry) => (
              <section className="surface-card help-glossary-card" id={entry.id} key={entry.id}>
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
            <HelpArticleRenderer article={article} onNavigate={onNavigate} viewer={viewer} />
          </div>

          {article.sections.length > 1 ? (
            <aside aria-label="On this page" className="help-article-layout__toc">
              <h3>On this page</h3>
              <ul>
                {article.sections.map((section) => (
                  <li key={section.id}>
                    <a href={`#${section.id}`}>{interpolateHelpText(section.heading, viewer)}</a>
                  </li>
                ))}
              </ul>
            </aside>
          ) : null}
        </div>
      </div>
    );
  }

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
          placeholder="Search guides, workflows, or keywords…"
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
            type="button"
          >
            {cat.label}
          </button>
        ))}
      </div>

      {filteredArticles.length === 0 ? (
        <p className="empty-state">No guides matched your filter. Try a different search term.</p>
      ) : (
        <div className="help-card-grid">
          {filteredArticles.map((article) => (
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
              {article.quickLinks.length > 0 ? (
                <div className="help-action-row">
                  {article.quickLinks.slice(0, 3).map((link) => (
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
