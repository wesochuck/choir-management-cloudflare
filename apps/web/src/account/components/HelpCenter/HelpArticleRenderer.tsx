import { Tooltip } from "@choir/ui";
import { Fragment, type ReactNode } from "react";
import { glossaryTermById, glossaryTermByName, helpArticleBySlug } from "../../help/content";
import { isArticleVisibleToViewer } from "../../help/contextMatcher";
import { interpolateHelpText } from "../../help/terminology";
import type { HelpArticle, HelpViewerContext } from "../../help/types";
import { AppLink } from "../AuthenticatedShell/navigation";
import { HelpActionLink } from "./HelpActionLink";

function renderInlineRichText(
  rawText: string,
  viewer: HelpViewerContext,
  onNavigate: (href: string) => void,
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
      if (term) {
        const preview = interpolateHelpText(term.definition, viewer);
        nodes.push(
          <Tooltip content={preview} key={`glossary-${String(keyIndex++)}`}>
            <AppLink
              className="help-glossary-ref"
              href={`/help/glossary#${encodeURIComponent(term.id)}`}
              onNavigate={onNavigate}
            >
              {glossaryLabel}
            </AppLink>
          </Tooltip>,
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

export interface HelpArticleRendererProps {
  readonly article: HelpArticle;
  readonly compact?: boolean;
  readonly onNavigate: (href: string) => void;
  readonly viewer: HelpViewerContext;
}

export function HelpArticleRenderer({
  article,
  compact = false,
  onNavigate,
  viewer,
}: HelpArticleRendererProps) {
  const relatedArticles = (article.relatedSlugs ?? [])
    .map((slug) => helpArticleBySlug.get(slug))
    .filter(
      (entry): entry is HelpArticle =>
        entry !== undefined && isArticleVisibleToViewer(entry, viewer),
    );

  const glossaryEntries = (article.glossaryTermIds ?? [])
    .map((id) => glossaryTermById.get(id))
    .filter((entry) => entry !== undefined);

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

      <div className="help-article__sections">
        {article.sections.map((section) => (
          <section className="help-section" id={section.id} key={section.id}>
            <h3>{interpolateHelpText(section.heading, viewer)}</h3>
            {section.body.map((paragraph, index) => (
              <p key={`${section.id}-p-${String(index)}`}>
                {renderInlineRichText(paragraph, viewer, onNavigate)}
              </p>
            ))}

            {section.steps && section.steps.length > 0 ? (
              <ol className="help-steps">
                {section.steps.map((step, index) => (
                  <li className="help-steps__item" key={`${section.id}-step-${String(index)}`}>
                    <div className="help-steps__content">
                      <strong>{interpolateHelpText(step.title, viewer)}</strong>
                      <p>{renderInlineRichText(step.detail, viewer, onNavigate)}</p>
                    </div>
                    {step.action ? (
                      <HelpActionLink item={step.action} onNavigate={onNavigate} viewer={viewer} />
                    ) : null}
                  </li>
                ))}
              </ol>
            ) : null}

            {section.callout ? (
              <div
                className={`notice notice--${section.callout.tone === "warning" ? "warning" : "info"} help-callout`}
                role="note"
              >
                {section.callout.title ? (
                  <strong>{interpolateHelpText(section.callout.title, viewer)}: </strong>
                ) : null}
                <span>{renderInlineRichText(section.callout.body, viewer, onNavigate)}</span>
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
          </section>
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
