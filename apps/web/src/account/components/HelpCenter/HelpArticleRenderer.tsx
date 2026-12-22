import { Fragment, useEffect, useState, type ReactNode } from "react";
import { glossaryTermById, glossaryTermByName, helpArticleBySlug } from "../../help/content";
import { isArticleVisibleToViewer, isGlossaryTermVisibleToViewer } from "../../help/contextMatcher";
import { interpolateHelpText } from "../../help/terminology";
import type {
  GlossaryTerm,
  HelpArticle,
  HelpSection,
  HelpTable,
  HelpViewerContext,
} from "../../help/types";
import { AppLink } from "../AuthenticatedShell/navigation";
import { HelpActionLink } from "./HelpActionLink";

function renderInlineRichText(
  rawText: string,
  viewer: HelpViewerContext,
  onSelectTerm: (term: GlossaryTerm) => void,
  activeTermId: string | null,
): ReactNode[] {
  const text = interpolateHelpText(rawText, viewer);
  const pattern = /\[\[([^\]]+)\]\]|\*\*([^*]+)\*\*|`([^`]+)`/g;
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIndex = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const [, glossaryLabel, boldText, codeText] = match;
    if (glossaryLabel !== undefined) {
      const term = glossaryTermByName.get(glossaryLabel.toLowerCase());
      if (term && isGlossaryTermVisibleToViewer(term, viewer)) {
        const expanded = activeTermId === term.id;
        nodes.push(
          <button
            aria-expanded={expanded}
            className={`help-glossary-ref${expanded ? " help-glossary-ref--active" : ""}`}
            key={`glossary-${String(keyIndex++)}`}
            onClick={() => {
              onSelectTerm(term);
            }}
            title={`Show definition: ${term.term}`}
            type="button"
          >
            {glossaryLabel}
          </button>,
        );
      } else {
        nodes.push(glossaryLabel);
      }
    } else if (boldText !== undefined) {
      nodes.push(<strong key={`bold-${String(keyIndex++)}`}>{boldText}</strong>);
    } else if (codeText !== undefined) {
      nodes.push(<code key={`code-${String(keyIndex++)}`}>{codeText}</code>);
    }
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function HelpSectionTable({
  activeTermId,
  onSelectTerm,
  sectionId,
  table,
  viewer,
}: {
  readonly activeTermId: string | null;
  readonly onSelectTerm: (term: GlossaryTerm) => void;
  readonly sectionId: string;
  readonly table: HelpTable;
  readonly viewer: HelpViewerContext;
}) {
  return (
    <div className="help-table-wrap">
      <table className="help-table">
        {table.caption ? <caption>{interpolateHelpText(table.caption, viewer)}</caption> : null}
        <thead>
          <tr>
            {table.headers.map((header) => (
              <th key={header} scope="col">
                {interpolateHelpText(header, viewer)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, rowIndex) => (
            <tr key={`${sectionId}-row-${String(rowIndex)}`}>
              {row.map((cell, cellIndex) => (
                <td key={`${sectionId}-cell-${String(rowIndex)}-${String(cellIndex)}`}>
                  {renderInlineRichText(cell, viewer, onSelectTerm, activeTermId)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function HelpSectionExtras({
  activeTerm,
  activeTermId,
  onCloseTerm,
  onNavigate,
  onSelectTerm,
  section,
  viewer,
}: {
  readonly activeTerm: GlossaryTerm | null;
  readonly activeTermId: string | null;
  readonly onCloseTerm: () => void;
  readonly onNavigate: (href: string) => void;
  readonly onSelectTerm: (term: GlossaryTerm) => void;
  readonly section: HelpSection;
  readonly viewer: HelpViewerContext;
}) {
  return (
    <>
      {section.expectedResult ? (
        <p className="help-expected">
          <strong>What to expect: </strong>
          <span>
            {renderInlineRichText(section.expectedResult, viewer, onSelectTerm, activeTermId)}
          </span>
        </p>
      ) : null}

      {section.callout ? (
        <div
          className={`notice notice--${section.callout.tone === "warning" ? "warning" : "info"} help-callout`}
          role="note"
        >
          {section.callout.title ? (
            <strong>{interpolateHelpText(section.callout.title, viewer)}: </strong>
          ) : null}
          <span>
            {renderInlineRichText(section.callout.body, viewer, onSelectTerm, activeTermId)}
          </span>
        </div>
      ) : null}

      {activeTerm ? (
        <div className="help-glossary-popover" role="region" aria-label={activeTerm.term}>
          <div className="help-glossary-popover__head">
            <strong>{activeTerm.term}</strong>
            <button
              aria-label={`Close ${activeTerm.term} definition`}
              className="help-glossary-popover__close"
              onClick={onCloseTerm}
              type="button"
            >
              ×
            </button>
          </div>
          <p>{interpolateHelpText(activeTerm.definition, viewer)}</p>
          <AppLink
            className="help-inline-link"
            href={`/help/glossary#${encodeURIComponent(activeTerm.id)}`}
            onNavigate={onNavigate}
          >
            View in Glossary →
          </AppLink>
        </div>
      ) : null}

      {section.troubleshooting && section.troubleshooting.length > 0 ? (
        <div className="help-troubleshooting">
          <h4>If something goes wrong</h4>
          <dl className="help-troubleshooting__list">
            {section.troubleshooting.map((item, index) => (
              <Fragment key={`${section.id}-ts-${String(index)}`}>
                <dt>{interpolateHelpText(item.issue, viewer)}</dt>
                <dd>{renderInlineRichText(item.fix, viewer, onSelectTerm, activeTermId)}</dd>
              </Fragment>
            ))}
          </dl>
        </div>
      ) : null}

      {section.actionLinks && section.actionLinks.length > 0 ? (
        <div className="help-action-row">
          {section.actionLinks.map((item) => (
            <HelpActionLink
              item={item}
              key={`${section.id}-${item.label}`}
              onNavigate={onNavigate}
              viewer={viewer}
            />
          ))}
        </div>
      ) : null}
    </>
  );
}

function HelpSectionBlock({
  activeTerm,
  isHighlighted,
  onCloseTerm,
  onNavigate,
  onSelectTerm,
  section,
  viewer,
}: {
  readonly activeTerm: GlossaryTerm | null;
  readonly isHighlighted: boolean;
  readonly onCloseTerm: () => void;
  readonly onNavigate: (href: string) => void;
  readonly onSelectTerm: (term: GlossaryTerm) => void;
  readonly section: HelpSection;
  readonly viewer: HelpViewerContext;
}) {
  const activeTermId = activeTerm?.id ?? null;
  const body = section.body ?? [];

  return (
    <section
      className={`help-section${isHighlighted ? " help-section--highlighted" : ""}`}
      id={section.id}
    >
      <h3>{interpolateHelpText(section.heading, viewer)}</h3>

      {section.prerequisites && section.prerequisites.length > 0 ? (
        <div className="help-prereqs">
          <strong>Before you start</strong>
          <ul className="help-list">
            {section.prerequisites.map((item, index) => (
              <li key={`${section.id}-pre-${String(index)}`}>
                {renderInlineRichText(item, viewer, onSelectTerm, activeTermId)}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {body.map((paragraph, index) => (
        <p key={`${section.id}-p-${String(index)}`}>
          {renderInlineRichText(paragraph, viewer, onSelectTerm, activeTermId)}
        </p>
      ))}

      {section.bullets && section.bullets.length > 0 ? (
        <ul className="help-list">
          {section.bullets.map((item, index) => (
            <li key={`${section.id}-b-${String(index)}`}>
              {renderInlineRichText(item, viewer, onSelectTerm, activeTermId)}
            </li>
          ))}
        </ul>
      ) : null}

      {section.table ? (
        <HelpSectionTable
          activeTermId={activeTermId}
          onSelectTerm={onSelectTerm}
          sectionId={section.id}
          table={section.table}
          viewer={viewer}
        />
      ) : null}

      {section.steps && section.steps.length > 0 ? (
        <ol className="help-steps">
          {section.steps.map((step, index) => (
            <li className="help-steps__item" key={`${section.id}-step-${String(index)}`}>
              <div className="help-steps__content">
                <strong>{interpolateHelpText(step.title, viewer)}</strong>
                <p>{renderInlineRichText(step.detail, viewer, onSelectTerm, activeTermId)}</p>
              </div>
              {step.action ? (
                <HelpActionLink item={step.action} onNavigate={onNavigate} viewer={viewer} />
              ) : null}
            </li>
          ))}
        </ol>
      ) : null}

      <HelpSectionExtras
        activeTerm={activeTerm}
        activeTermId={activeTermId}
        onCloseTerm={onCloseTerm}
        onNavigate={onNavigate}
        onSelectTerm={onSelectTerm}
        section={section}
        viewer={viewer}
      />
    </section>
  );
}

export interface HelpArticleRendererProps {
  readonly article: HelpArticle;
  readonly compact?: boolean;
  readonly highlightSectionId?: string | null;
  readonly onNavigate: (href: string) => void;
  readonly viewer: HelpViewerContext;
}

export function HelpArticleRenderer({
  article,
  compact = false,
  highlightSectionId = null,
  onNavigate,
  viewer,
}: HelpArticleRendererProps) {
  const [activeTermByKey, setActiveTermByKey] = useState<
    Readonly<Record<string, GlossaryTerm | null>>
  >({});

  useEffect(() => {
    if (!highlightSectionId) return;
    const el = document.getElementById(highlightSectionId);
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [article.slug, highlightSectionId]);

  const relatedArticles = (article.relatedSlugs ?? [])
    .map((slug) => helpArticleBySlug.get(slug))
    .filter(
      (entry): entry is HelpArticle =>
        entry !== undefined && isArticleVisibleToViewer(entry, viewer),
    );

  const glossaryEntries = (article.glossaryTermIds ?? [])
    .map((id) => glossaryTermById.get(id))
    .filter(
      (entry): entry is GlossaryTerm =>
        entry !== undefined && isGlossaryTermVisibleToViewer(entry, viewer),
    );

  const toggleTerm = (sectionId: string, term: GlossaryTerm) => {
    const key = `${article.slug}:${sectionId}`;
    setActiveTermByKey((current) => ({
      ...current,
      [key]: current[key]?.id === term.id ? null : term,
    }));
  };

  const closeTerm = (sectionId: string) => {
    const key = `${article.slug}:${sectionId}`;
    setActiveTermByKey((current) => ({ ...current, [key]: null }));
  };

  return (
    <article className={`help-article${compact ? " help-article--compact" : ""}`}>
      <header className="help-article__header">
        <h2>{interpolateHelpText(article.title, viewer)}</h2>
        <p className="help-article__summary">{interpolateHelpText(article.summary, viewer)}</p>
        {article.quickLinks.length > 0 ? (
          <div className="help-action-row" aria-label="Quick links">
            {article.quickLinks.map((item) => (
              <HelpActionLink
                item={item}
                key={`${item.label}-${JSON.stringify(item.target)}`}
                onNavigate={onNavigate}
                viewer={viewer}
              />
            ))}
          </div>
        ) : null}
      </header>

      {compact && article.sections.length > 2 ? (
        <nav aria-label="Jump to section" className="help-drawer__toc">
          <span className="help-drawer__toc-label">Jump to:</span>
          <div className="help-drawer__toc-links">
            {article.sections.map((section) => (
              <a
                className="help-tab-pill help-tab-pill--compact"
                href={`#${section.id}`}
                key={section.id}
                onClick={(event) => {
                  const target = document.getElementById(section.id);
                  if (target && typeof target.scrollIntoView === "function") {
                    event.preventDefault();
                    target.scrollIntoView({ behavior: "smooth", block: "start" });
                  }
                }}
              >
                {interpolateHelpText(section.heading, viewer)}
              </a>
            ))}
          </div>
        </nav>
      ) : null}

      <div className="help-article__sections">
        {article.sections.map((section) => (
          <HelpSectionBlock
            activeTerm={activeTermByKey[`${article.slug}:${section.id}`] ?? null}
            isHighlighted={highlightSectionId === section.id}
            key={section.id}
            onCloseTerm={() => {
              closeTerm(section.id);
            }}
            onNavigate={onNavigate}
            onSelectTerm={(term) => {
              toggleTerm(section.id, term);
            }}
            section={section}
            viewer={viewer}
          />
        ))}
      </div>

      {glossaryEntries.length > 0 ? (
        <section className="help-footer-block" aria-labelledby={`glossary-${article.slug}`}>
          <h3 id={`glossary-${article.slug}`}>Key terms</h3>
          <dl className="help-mini-glossary">
            {glossaryEntries.map((entry) => (
              <Fragment key={entry.id}>
                <dt>
                  <AppLink
                    className="help-inline-link"
                    href={`/help/glossary#${encodeURIComponent(entry.id)}`}
                    onNavigate={onNavigate}
                  >
                    {entry.term}
                  </AppLink>
                </dt>
                <dd>{interpolateHelpText(entry.definition, viewer)}</dd>
              </Fragment>
            ))}
          </dl>
        </section>
      ) : null}

      {relatedArticles.length > 0 ? (
        <section className="help-footer-block" aria-labelledby={`related-${article.slug}`}>
          <h3 id={`related-${article.slug}`}>Related guides</h3>
          <div className="help-action-row">
            {relatedArticles.map((related) => (
              <AppLink
                className="help-action-chip"
                href={`/help/${encodeURIComponent(related.slug)}`}
                key={related.slug}
                onNavigate={onNavigate}
              >
                <span>{interpolateHelpText(related.title, viewer)}</span>
                <span aria-hidden="true" className="help-action-chip__arrow">
                  →
                </span>
              </AppLink>
            ))}
          </div>
        </section>
      ) : null}
    </article>
  );
}
