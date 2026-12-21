import type { WebsiteButton, WebsiteSection } from "@choir/contracts";

import { PublicCopy } from "../PublicCopy";
import { PublicActionLink, renderSectionButton, type SharedSectionContext } from "./shared";

export function RichTextSectionView({
  section,
  ctx,
}: {
  readonly section: Extract<WebsiteSection, { type: "rich_text" }>;
  readonly ctx: SharedSectionContext;
}) {
  if (!ctx.editMode && !section.heading.trim() && !section.body.trim()) return null;
  return (
    <section
      className="public-section public-section--narrow"
      data-text-align={section.textAlign}
      id={`section-${section.id}`}
    >
      {ctx.editMode && ctx.edit ? (
        <>
          {ctx.edit.renderInlineText({
            sectionId: section.id,
            field: "heading",
            value: section.heading,
            tag: "h2",
            placeholder: "Optional section heading…",
            className: "public-section__inline-heading",
            textAlign: section.textAlign ?? "left",
            onChangeTextAlign: (textAlign) => {
              ctx.edit?.onUpdateSection(section.id, (current) =>
                current.type === "rich_text" ? { ...current, textAlign } : current,
              );
            },
            onChange: (next) => {
              ctx.edit?.onUpdateSection(section.id, (current) =>
                current.type === "rich_text" ? { ...current, heading: next } : current,
              );
            },
          })}
          {ctx.edit.renderRichText({
            sectionId: section.id,
            field: "body",
            value: section.body,
            placeholder: "Click here to write your page content…",
            textAlign: section.textAlign ?? "left",
            onChangeTextAlign: (textAlign) => {
              ctx.edit?.onUpdateSection(section.id, (current) =>
                current.type === "rich_text" ? { ...current, textAlign } : current,
              );
            },
            onChange: (next) => {
              ctx.edit?.onUpdateSection(section.id, (current) =>
                current.type === "rich_text" ? { ...current, body: next } : current,
              );
            },
          })}
        </>
      ) : (
        <>
          {section.heading.trim() ? <h2>{section.heading}</h2> : null}
          <PublicCopy imageUrl={ctx.resolveMediaUrl} text={section.body} />
        </>
      )}
    </section>
  );
}

export function AnnouncementSectionView({
  section,
  ctx,
}: {
  readonly section: Extract<WebsiteSection, { type: "announcement" }>;
  readonly ctx: SharedSectionContext;
}) {
  if (!ctx.editMode && !section.heading.trim() && !section.body.trim() && !section.button) {
    return null;
  }
  return (
    <section className="public-section">
      <div className={`public-announcement public-announcement--${section.tone}`}>
        <div className="public-announcement__body" data-text-align={section.textAlign}>
          {ctx.editMode && ctx.edit ? (
            <>
              {ctx.edit.renderInlineText({
                sectionId: section.id,
                field: "heading",
                value: section.heading,
                tag: "h3",
                placeholder: "Announcement heading…",
                textAlign: section.textAlign ?? "left",
                onChangeTextAlign: (textAlign) => {
                  ctx.edit?.onUpdateSection(section.id, (current) =>
                    current.type === "announcement" ? { ...current, textAlign } : current,
                  );
                },
                onChange: (next) => {
                  ctx.edit?.onUpdateSection(section.id, (current) =>
                    current.type === "announcement" ? { ...current, heading: next } : current,
                  );
                },
              })}
              {ctx.edit.renderRichText({
                sectionId: section.id,
                field: "body",
                value: section.body,
                placeholder: "Share an important update or event notice…",
                textAlign: section.textAlign ?? "left",
                onChangeTextAlign: (textAlign) => {
                  ctx.edit?.onUpdateSection(section.id, (current) =>
                    current.type === "announcement" ? { ...current, textAlign } : current,
                  );
                },
                onChange: (next) => {
                  ctx.edit?.onUpdateSection(section.id, (current) =>
                    current.type === "announcement" ? { ...current, body: next } : current,
                  );
                },
              })}
            </>
          ) : (
            <>
              {section.heading.trim() ? <h3>{section.heading}</h3> : null}
              <PublicCopy imageUrl={ctx.resolveMediaUrl} text={section.body} />
            </>
          )}
        </div>
        <div className="public-announcement__action">
          {section.button
            ? renderSectionButton(section.id, section.button, ctx)
            : ctx.editMode && ctx.edit
              ? ctx.edit.renderAddButton?.(section.id)
              : null}
        </div>
      </div>
    </section>
  );
}

export function CtaBannerSectionView({
  section,
  ctx,
}: {
  readonly section: Extract<WebsiteSection, { type: "donation_appeal" | "audition_info" }>;
  readonly ctx: SharedSectionContext;
}) {
  const isDonation = section.type === "donation_appeal";
  const ctaButton: WebsiteButton = {
    id: `${section.id}-cta`,
    label: section.buttonLabel,
    style: section.buttonStyle,
    destination: { kind: isDonation ? "donations" : "auditions" },
  };
  return (
    <section className="public-section">
      <div
        className={`public-cta-banner public-cta-banner--${isDonation ? "donation" : "audition"}`}
      >
        <div className="public-cta-banner__copy">
          {ctx.editMode && ctx.edit ? (
            <>
              {ctx.edit.renderInlineText({
                sectionId: section.id,
                field: "heading",
                value: section.heading,
                tag: "h2",
                placeholder: isDonation ? "Support our music" : "Sing with us",
                onChange: (next) => {
                  ctx.edit?.onUpdateSection(section.id, (current) =>
                    current.type === section.type ? { ...current, heading: next } : current,
                  );
                },
              })}
              {ctx.edit.renderRichText({
                sectionId: section.id,
                field: "body",
                value: section.body,
                placeholder: isDonation
                  ? "Explain how donations support your performances and community…"
                  : "Share rehearsal schedules, voice parts, and how to audition…",
                onChange: (next) => {
                  ctx.edit?.onUpdateSection(section.id, (current) =>
                    current.type === section.type ? { ...current, body: next } : current,
                  );
                },
              })}
            </>
          ) : (
            <>
              <h2>{section.heading}</h2>
              <PublicCopy imageUrl={ctx.resolveMediaUrl} text={section.body} />
            </>
          )}
        </div>
        <div className="public-cta-banner__action">
          <PublicActionLink
            button={ctaButton}
            editMode={ctx.editMode}
            onEditButton={
              ctx.editMode
                ? () => {
                    ctx.edit?.onEditSection?.(section);
                  }
                : undefined
            }
            onNavigateInternal={ctx.onNavigateInternal}
            pages={ctx.pages}
            performances={ctx.performances}
          />
        </div>
      </div>
    </section>
  );
}

export function SponsorsSectionView({
  section,
  ctx,
}: {
  readonly section: Extract<WebsiteSection, { type: "sponsors" }>;
  readonly ctx: SharedSectionContext;
}) {
  if (!ctx.editMode && section.items.length === 0 && !section.intro.trim()) return null;
  return (
    <section className="public-section public-sponsors-section">
      {ctx.editMode && ctx.edit ? (
        <>
          {ctx.edit.renderInlineText({
            sectionId: section.id,
            field: "heading",
            value: section.heading,
            tag: "h2",
            placeholder: "Our Sponsors",
            onChange: (next) => {
              ctx.edit?.onUpdateSection(section.id, (current) =>
                current.type === "sponsors" ? { ...current, heading: next } : current,
              );
            },
          })}
          {ctx.edit.renderRichText({
            sectionId: section.id,
            field: "intro",
            value: section.intro,
            placeholder: "Thank your community sponsors…",
            onChange: (next) => {
              ctx.edit?.onUpdateSection(section.id, (current) =>
                current.type === "sponsors" ? { ...current, intro: next } : current,
              );
            },
          })}
        </>
      ) : (
        <>
          {section.heading.trim() ? <h2>{section.heading}</h2> : null}
          <PublicCopy imageUrl={ctx.resolveMediaUrl} text={section.intro} />
        </>
      )}
      {section.items.length > 0 ? (
        <div className="public-sponsors-grid">
          {section.items.map((sponsor) => {
            const logoUrl = sponsor.logoFileId ? ctx.resolveMediaUrl(sponsor.logoFileId) : null;
            const inner = (
              <div className="public-sponsor-card">
                {logoUrl ? (
                  <img alt={sponsor.name} decoding="async" loading="lazy" src={logoUrl} />
                ) : (
                  <span className="public-sponsor-card__name">{sponsor.name}</span>
                )}
                {logoUrl ? (
                  <span className="public-sponsor-card__caption">{sponsor.name}</span>
                ) : null}
              </div>
            );
            return sponsor.url && !ctx.editMode ? (
              <a
                className="public-sponsor-link"
                href={sponsor.url}
                key={sponsor.id}
                rel="noopener noreferrer"
                target="_blank"
              >
                {inner}
              </a>
            ) : (
              <div key={sponsor.id}>{inner}</div>
            );
          })}
        </div>
      ) : ctx.editMode ? (
        <button
          className="public-editor-placeholder-box"
          onClick={() => {
            ctx.edit?.onEditSection?.(section);
          }}
          type="button"
        >
          Add sponsors and logos
        </button>
      ) : null}
    </section>
  );
}

export function ContactInfoSectionView({
  section,
  ctx,
}: {
  readonly section: Extract<WebsiteSection, { type: "contact_info" }>;
  readonly ctx: SharedSectionContext;
}) {
  const email = section.email.trim() || ctx.settings.contactEmail;
  return (
    <section className="public-section public-section--narrow public-contact-section">
      {ctx.editMode && ctx.edit ? (
        <>
          {ctx.edit.renderInlineText({
            sectionId: section.id,
            field: "heading",
            value: section.heading,
            tag: "h2",
            placeholder: "Contact Us",
            onChange: (next) => {
              ctx.edit?.onUpdateSection(section.id, (current) =>
                current.type === "contact_info" ? { ...current, heading: next } : current,
              );
            },
          })}
          {ctx.edit.renderRichText({
            sectionId: section.id,
            field: "body",
            value: section.body,
            placeholder: "Add how visitors can reach your organization…",
            onChange: (next) => {
              ctx.edit?.onUpdateSection(section.id, (current) =>
                current.type === "contact_info" ? { ...current, body: next } : current,
              );
            },
          })}
        </>
      ) : (
        <>
          {section.heading.trim() ? <h2>{section.heading}</h2> : null}
          <PublicCopy imageUrl={ctx.resolveMediaUrl} text={section.body} />
        </>
      )}
      <dl className="public-contact-list">
        {email ? (
          <div>
            <dt>Email</dt>
            <dd>
              <a
                href={`mailto:${email}`}
                onClick={
                  ctx.editMode
                    ? (event) => {
                        event.preventDefault();
                      }
                    : undefined
                }
              >
                {email}
              </a>
            </dd>
          </div>
        ) : null}
        {section.phone.trim() ? (
          <div>
            <dt>Phone</dt>
            <dd>{section.phone}</dd>
          </div>
        ) : null}
        {section.address.trim() ? (
          <div>
            <dt>Address</dt>
            <dd>{section.address}</dd>
          </div>
        ) : null}
      </dl>
    </section>
  );
}

export function DocumentsSectionView({
  section,
  ctx,
}: {
  readonly section: Extract<WebsiteSection, { type: "documents" }>;
  readonly ctx: SharedSectionContext;
}) {
  if (!ctx.editMode && section.items.length === 0 && !section.intro.trim()) return null;
  return (
    <section className="public-section public-section--narrow public-documents-section">
      {ctx.editMode && ctx.edit ? (
        <>
          {ctx.edit.renderInlineText({
            sectionId: section.id,
            field: "heading",
            value: section.heading,
            tag: "h2",
            placeholder: "Documents & Downloads",
            onChange: (next) => {
              ctx.edit?.onUpdateSection(section.id, (current) =>
                current.type === "documents" ? { ...current, heading: next } : current,
              );
            },
          })}
          {ctx.edit.renderRichText({
            sectionId: section.id,
            field: "intro",
            value: section.intro,
            placeholder: "Introduce forms, handbooks, or printable programs…",
            onChange: (next) => {
              ctx.edit?.onUpdateSection(section.id, (current) =>
                current.type === "documents" ? { ...current, intro: next } : current,
              );
            },
          })}
        </>
      ) : (
        <>
          {section.heading.trim() ? <h2>{section.heading}</h2> : null}
          <PublicCopy imageUrl={ctx.resolveMediaUrl} text={section.intro} />
        </>
      )}
      {section.items.length > 0 ? (
        <ul className="public-documents-list">
          {section.items.map((doc) => (
            <li className="public-documents-list__item" key={doc.id}>
              <div>
                <strong>{doc.title}</strong>
                {doc.description.trim() ? <p>{doc.description}</p> : null}
              </div>
              <a
                className="button button--secondary button--sm"
                href={doc.downloadPath}
                onClick={
                  ctx.editMode
                    ? (event) => {
                        event.preventDefault();
                      }
                    : undefined
                }
                rel="noopener noreferrer"
                target="_blank"
              >
                Download
              </a>
            </li>
          ))}
        </ul>
      ) : ctx.editMode ? (
        <button
          className="public-editor-placeholder-box"
          onClick={() => {
            ctx.edit?.onEditSection?.(section);
          }}
          type="button"
        >
          Choose uploaded documents to list here
        </button>
      ) : null}
    </section>
  );
}
