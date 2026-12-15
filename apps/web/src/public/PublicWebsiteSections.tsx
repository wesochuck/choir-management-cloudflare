import type {
  PublicWebsitePage,
  PublicWebsiteSettingsRequest,
  WebsiteButton,
  WebsiteImageCrop,
  WebsiteSection,
} from "@choir/contracts";
import { normalizedPublicWebsitePages } from "@choir/contracts";
import { ticketSalesPath } from "@choir/domain";
import { useState, type ReactNode } from "react";

import { PublicCopy } from "./PublicCopy";
import { PublicGraphicImage } from "./PublicGraphicImage";
import { PublicWebsiteHero } from "./PublicWebsiteHero";
import {
  displayPerformanceDate,
  resolveWebsiteButtonHref,
  usePublicPerformanceSchedule,
  type PublicPerformanceItem,
} from "./publicWebsiteHelpers";
import { getEventVenueDetails, type EventVenueInput } from "./venueDetails";

function PerformanceVenue({ performance }: { readonly performance: EventVenueInput }) {
  const venue = getEventVenueDetails(performance);
  if (!venue.googleMapsUrl) return null;
  const label = venue.displayName || venue.venueAddress;
  return (
    <p className="public-performance-location">
      <a
        aria-label={`${label} on Google Maps (opens in a new tab)`}
        className="public-performance-map-link"
        href={venue.googleMapsUrl}
        rel="noopener noreferrer"
        target="_blank"
      >
        {label}
      </a>
    </p>
  );
}

export function PublicPerformanceCards({
  linkToTickets = false,
  performances,
  resolveMediaUrl,
  timezone,
  onNavigateInternal,
  disableNavigation = false,
}: {
  readonly linkToTickets?: boolean;
  readonly performances: readonly PublicPerformanceItem[];
  readonly resolveMediaUrl: (fileId: string) => string | null;
  readonly timezone: string;
  readonly onNavigateInternal?: ((href: string) => void) | undefined;
  readonly disableNavigation?: boolean;
}) {
  return (
    <div className="public-performance-grid public-performance-grid--schedule">
      {performances.map((performance) => {
        const ticketHref = ticketSalesPath(performance);
        const imageSrc = performance.graphicFileId
          ? resolveMediaUrl(performance.graphicFileId)
          : null;
        return (
          <article
            className={`public-performance-card${linkToTickets && performance.isTicketingEnabled ? " public-performance-card--linked" : ""}`}
            id={`performance-${performance.id}`}
            key={performance.id}
          >
            {imageSrc ? (
              <PublicGraphicImage
                alt={performance.title}
                src={imageSrc}
                wrapperClassName="public-performance-card__artwork"
              />
            ) : null}
            <div className="public-performance-card__body">
              <p>{displayPerformanceDate(performance.startsAt, timezone)}</p>
              <h3>
                {linkToTickets && performance.isTicketingEnabled ? (
                  <a
                    className="performance-card__link"
                    href={ticketHref}
                    onClick={
                      disableNavigation || onNavigateInternal
                        ? (event) => {
                            event.preventDefault();
                            if (!disableNavigation) onNavigateInternal?.(ticketHref);
                          }
                        : undefined
                    }
                  >
                    {performance.title}
                  </a>
                ) : (
                  performance.title
                )}
              </h3>
              <PerformanceVenue performance={performance} />
              <PublicCopy text={performance.publicDetails} />
              {linkToTickets && performance.isTicketingEnabled ? (
                <p aria-hidden="true" className="public-performance-card__destination">
                  View tickets →
                </p>
              ) : null}
            </div>
          </article>
        );
      })}
    </div>
  );
}

function cropImageStyle(crop?: WebsiteImageCrop) {
  const x = crop?.x ?? 50;
  const y = crop?.y ?? 50;
  const zoom = crop?.zoom ?? 1;
  const focal = `${String(x)}% ${String(y)}%`;
  return {
    objectPosition: focal,
    ...(zoom > 1 ? { transform: `scale(${String(zoom)})`, transformOrigin: focal } : {}),
  };
}

export interface SectionEditCallbacks {
  readonly renderInlineText: (options: {
    readonly sectionId: string;
    readonly field: string;
    readonly value: string;
    readonly tag: "h1" | "h2" | "h3" | "p";
    readonly placeholder: string;
    readonly multiline?: boolean;
    readonly className?: string;
    readonly textAlign?: "left" | "center" | "right" | undefined;
    readonly onChangeTextAlign?: ((align: "left" | "center" | "right") => void) | undefined;
    readonly onChange: (next: string) => void;
  }) => ReactNode;
  readonly renderRichText: (options: {
    readonly sectionId: string;
    readonly field: string;
    readonly value: string;
    readonly placeholder: string;
    readonly compact?: boolean;
    readonly textAlign?: "left" | "center" | "right" | undefined;
    readonly onChangeTextAlign?: ((align: "left" | "center" | "right") => void) | undefined;
    readonly onChange: (next: string) => void;
  }) => ReactNode;
  readonly renderEditablePhoto: (options: {
    readonly sectionId: string;
    readonly fileId: string | null;
    readonly imageUrl: string | null;
    readonly alt: string;
    readonly crop?: WebsiteImageCrop | undefined;
    readonly label: string;
    readonly aspectClass?: string;
    readonly defaultContent: ReactNode;
  }) => ReactNode;
  readonly renderEditableButton: (options: {
    readonly sectionId: string;
    readonly button: WebsiteButton;
  }) => ReactNode;
  readonly renderAddButton?: ((sectionId: string) => ReactNode) | undefined;
  readonly renderGalleryItemControls?:
    | ((options: {
        readonly sectionId: string;
        readonly itemId: string;
        readonly index: number;
        readonly total: number;
        readonly imageUrl: string | null;
        readonly crop?: WebsiteImageCrop | undefined;
        readonly onMove: (toIndex: number) => void;
        readonly onRemove: () => void;
      }) => ReactNode)
    | undefined;
  readonly onEditSection?: ((section: WebsiteSection) => void) | undefined;
  readonly onUpdateSection: (
    sectionId: string,
    updater: (section: WebsiteSection) => WebsiteSection,
  ) => void;
}

export interface PublicWebsiteSectionRendererProps {
  readonly section: WebsiteSection;
  readonly settings: PublicWebsiteSettingsRequest;
  readonly organizationName: string;
  readonly performances: readonly PublicPerformanceItem[];
  readonly timezone: string;
  readonly resolveMediaUrl: (fileId: string) => string | null;
  readonly onNavigateInternal?: ((href: string, pageId?: string) => void) | undefined;
  readonly editMode?: boolean;
  readonly edit?: SectionEditCallbacks | undefined;
}

interface SharedSectionContext {
  readonly settings: PublicWebsiteSettingsRequest;
  readonly pages: readonly PublicWebsitePage[];
  readonly organizationName: string;
  readonly performances: readonly PublicPerformanceItem[];
  readonly upcoming: readonly PublicPerformanceItem[];
  readonly past: readonly PublicPerformanceItem[];
  readonly timezone: string;
  readonly resolveMediaUrl: (fileId: string) => string | null;
  readonly onNavigateInternal?: ((href: string, pageId?: string) => void) | undefined;
  readonly editMode: boolean;
  readonly edit?: SectionEditCallbacks | undefined;
}

function PublicActionLink({
  button,
  pages,
  performances,
  onNavigateInternal,
  editMode,
  onEditButton,
}: {
  readonly button: WebsiteButton;
  readonly pages: readonly PublicWebsitePage[];
  readonly performances: readonly PublicPerformanceItem[];
  readonly onNavigateInternal?: ((href: string, pageId?: string) => void) | undefined;
  readonly editMode?: boolean;
  readonly onEditButton?: (() => void) | undefined;
}) {
  const variantClass =
    button.style === "secondary"
      ? "button button--secondary public-site-btn--secondary"
      : "button button--primary public-site-btn--primary";
  if (editMode && onEditButton) {
    return (
      <button
        className={`${variantClass} public-site-btn--editable`}
        onClick={(event) => {
          event.stopPropagation();
          onEditButton();
        }}
        type="button"
      >
        {button.label}
      </button>
    );
  }
  const resolved = resolveWebsiteButtonHref(button.destination, pages, performances);
  if (!resolved) return <span className={variantClass}>{button.label}</span>;
  return (
    <a
      className={variantClass}
      href={resolved.href}
      rel={resolved.newTab ? "noopener noreferrer" : undefined}
      target={resolved.newTab ? "_blank" : undefined}
      onClick={
        !resolved.external && !resolved.newTab && onNavigateInternal
          ? (event) => {
              event.preventDefault();
              onNavigateInternal(resolved.href, resolved.internalPageId);
            }
          : undefined
      }
    >
      {button.label}
    </a>
  );
}

function renderSectionButton(sectionId: string, button: WebsiteButton, ctx: SharedSectionContext) {
  if (ctx.editMode && ctx.edit) {
    return ctx.edit.renderEditableButton({ sectionId, button });
  }
  return (
    <PublicActionLink
      button={button}
      onNavigateInternal={ctx.onNavigateInternal}
      pages={ctx.pages}
      performances={ctx.performances}
    />
  );
}

function HeroSectionView({
  section,
  ctx,
}: {
  readonly section: Extract<WebsiteSection, { type: "hero" }>;
  readonly ctx: SharedSectionContext;
}) {
  const { edit, editMode } = ctx;
  const heroImageUrl = section.imageFileId ? ctx.resolveMediaUrl(section.imageFileId) : null;
  const heroAlign =
    section.textAlign ?? (section.layout === "photo_beside_text" ? "left" : "center");
  return (
    <PublicWebsiteHero
      buttons={section.buttons}
      headline={section.headline}
      imageAlt={section.imageAlt}
      imageUrl={heroImageUrl}
      layout={section.layout}
      organizationName={ctx.organizationName}
      position={section.imageCrop}
      textAlign={section.textAlign}
      renderButtonLink={(btn) => renderSectionButton(section.id, btn, ctx)}
      renderButtons={
        editMode && edit
          ? (buttons) => (
              <div className="public-hero__actions">
                {buttons.map((btn) => (
                  <span key={btn.id}>{renderSectionButton(section.id, btn, ctx)}</span>
                ))}
                {buttons.length < 2 ? edit.renderAddButton?.(section.id) : null}
              </div>
            )
          : undefined
      }
      renderHeadline={
        editMode && edit
          ? (value) =>
              edit.renderInlineText({
                sectionId: section.id,
                field: "headline",
                value,
                tag: "h1",
                placeholder: "Add main heading…",
                textAlign: heroAlign,
                onChangeTextAlign: (textAlign) => {
                  edit.onUpdateSection(section.id, (current) =>
                    current.type === "hero" ? { ...current, textAlign } : current,
                  );
                },
                onChange: (next) => {
                  edit.onUpdateSection(section.id, (current) =>
                    current.type === "hero" ? { ...current, headline: next } : current,
                  );
                },
              })
          : undefined
      }
      renderPhoto={
        editMode && edit
          ? (defaultPhoto) =>
              edit.renderEditablePhoto({
                sectionId: section.id,
                fileId: section.imageFileId,
                imageUrl: heroImageUrl,
                alt: section.imageAlt,
                crop: section.imageCrop,
                label: "Cover photo",
                defaultContent: defaultPhoto,
              })
          : undefined
      }
      renderSubtitle={
        editMode && edit
          ? (value) =>
              edit.renderRichText({
                sectionId: section.id,
                field: "subtitle",
                value,
                placeholder: "Add subtitle…",
                compact: true,
                textAlign: heroAlign,
                onChangeTextAlign: (textAlign) => {
                  edit.onUpdateSection(section.id, (current) =>
                    current.type === "hero" ? { ...current, textAlign } : current,
                  );
                },
                onChange: (next) => {
                  edit.onUpdateSection(section.id, (current) =>
                    current.type === "hero" ? { ...current, subtitle: next } : current,
                  );
                },
              })
          : undefined
      }
      subtitle={section.subtitle}
    />
  );
}

function RichTextSectionView({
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

function ImageSectionView({
  section,
  ctx,
}: {
  readonly section: Extract<WebsiteSection, { type: "image" }>;
  readonly ctx: SharedSectionContext;
}) {
  const imageUrl = section.fileId ? ctx.resolveMediaUrl(section.fileId) : null;
  if (!ctx.editMode && !imageUrl) return null;
  const aspectClass = `public-image-section__figure--${section.aspect}`;
  const figure = imageUrl ? (
    <figure className={`public-image-section__figure ${aspectClass}`}>
      <img
        alt={section.alt}
        decoding="async"
        loading="lazy"
        src={imageUrl}
        style={cropImageStyle(section.crop)}
      />
      {section.caption.trim() && !ctx.editMode ? <figcaption>{section.caption}</figcaption> : null}
    </figure>
  ) : null;
  return (
    <section className="public-section public-section--narrow public-image-section">
      {ctx.editMode && ctx.edit
        ? ctx.edit.renderEditablePhoto({
            sectionId: section.id,
            fileId: section.fileId,
            imageUrl,
            alt: section.alt,
            crop: section.crop,
            label: "Section photo",
            aspectClass,
            defaultContent: figure,
          })
        : figure}
      {ctx.editMode && ctx.edit
        ? ctx.edit.renderInlineText({
            sectionId: section.id,
            field: "caption",
            value: section.caption,
            tag: "p",
            placeholder: "Add optional photo caption…",
            className: "public-image-section__caption",
            onChange: (next) => {
              ctx.edit?.onUpdateSection(section.id, (current) =>
                current.type === "image" ? { ...current, caption: next } : current,
              );
            },
          })
        : null}
    </section>
  );
}

function ImageTextCopy({
  section,
  ctx,
}: {
  readonly section: Extract<WebsiteSection, { type: "image_text" }>;
  readonly ctx: SharedSectionContext;
}) {
  if (ctx.editMode && ctx.edit) {
    const setAlign = (textAlign: "left" | "center" | "right") => {
      ctx.edit?.onUpdateSection(section.id, (current) =>
        current.type === "image_text" ? { ...current, textAlign } : current,
      );
    };
    return (
      <div className="public-image-text__copy" data-text-align={section.textAlign}>
        {ctx.edit.renderInlineText({
          sectionId: section.id,
          field: "heading",
          value: section.heading,
          tag: "h2",
          placeholder: "Add heading…",
          textAlign: section.textAlign ?? "left",
          onChangeTextAlign: setAlign,
          onChange: (next) => {
            ctx.edit?.onUpdateSection(section.id, (current) =>
              current.type === "image_text" ? { ...current, heading: next } : current,
            );
          },
        })}
        {ctx.edit.renderRichText({
          sectionId: section.id,
          field: "body",
          value: section.body,
          placeholder: "Write text beside your photo…",
          textAlign: section.textAlign ?? "left",
          onChangeTextAlign: setAlign,
          onChange: (next) => {
            ctx.edit?.onUpdateSection(section.id, (current) =>
              current.type === "image_text" ? { ...current, body: next } : current,
            );
          },
        })}
        <div className="public-section__actions">
          {section.button
            ? renderSectionButton(section.id, section.button, ctx)
            : ctx.edit.renderAddButton?.(section.id)}
        </div>
      </div>
    );
  }
  return (
    <div className="public-image-text__copy" data-text-align={section.textAlign}>
      {section.heading.trim() ? <h2>{section.heading}</h2> : null}
      <PublicCopy imageUrl={ctx.resolveMediaUrl} text={section.body} />
      {section.button ? (
        <div className="public-section__actions">
          {renderSectionButton(section.id, section.button, ctx)}
        </div>
      ) : null}
    </div>
  );
}

function ImageTextSectionView({
  section,
  ctx,
}: {
  readonly section: Extract<WebsiteSection, { type: "image_text" }>;
  readonly ctx: SharedSectionContext;
}) {
  const imageUrl = section.fileId ? ctx.resolveMediaUrl(section.fileId) : null;
  if (!ctx.editMode && !imageUrl && !section.heading.trim() && !section.body.trim()) return null;
  const photoFigure = imageUrl ? (
    <figure className="public-image-text__media">
      <img
        alt={section.alt}
        decoding="async"
        loading="lazy"
        src={imageUrl}
        style={cropImageStyle(section.crop)}
      />
    </figure>
  ) : null;
  const mediaSlot =
    ctx.editMode && ctx.edit
      ? ctx.edit.renderEditablePhoto({
          sectionId: section.id,
          fileId: section.fileId,
          imageUrl,
          alt: section.alt,
          crop: section.crop,
          label: "Section photo",
          aspectClass: "public-image-text__media",
          defaultContent: photoFigure,
        })
      : photoFigure;
  const copySlot = <ImageTextCopy ctx={ctx} section={section} />;
  return (
    <section className={`public-section public-image-text public-image-text--${section.layout}`}>
      {section.layout === "image_right" ? (
        <>
          {copySlot}
          {mediaSlot}
        </>
      ) : (
        <>
          {mediaSlot}
          {copySlot}
        </>
      )}
    </section>
  );
}

function reorderGalleryItems<T>(items: readonly T[], fromIndex: number, toIndex: number): T[] {
  if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || toIndex >= items.length) {
    return [...items];
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  if (moved !== undefined) next.splice(toIndex, 0, moved);
  return next;
}

function PhotoGallerySectionView({
  section,
  ctx,
}: {
  readonly section: Extract<WebsiteSection, { type: "photo_gallery" }>;
  readonly ctx: SharedSectionContext;
}) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  if (!ctx.editMode && section.items.length === 0) return null;

  function moveItem(fromIndex: number, toIndex: number) {
    ctx.edit?.onUpdateSection(section.id, (current) =>
      current.type === "photo_gallery"
        ? { ...current, items: reorderGalleryItems(current.items, fromIndex, toIndex) }
        : current,
    );
  }

  function removeItem(itemId: string) {
    ctx.edit?.onUpdateSection(section.id, (current) =>
      current.type === "photo_gallery"
        ? { ...current, items: current.items.filter((item) => item.id !== itemId) }
        : current,
    );
  }

  return (
    <section className="public-section public-gallery-section">
      {ctx.editMode && ctx.edit ? (
        ctx.edit.renderInlineText({
          sectionId: section.id,
          field: "heading",
          value: section.heading,
          tag: "h2",
          placeholder: "Photo gallery heading…",
          onChange: (next) => {
            ctx.edit?.onUpdateSection(section.id, (current) =>
              current.type === "photo_gallery" ? { ...current, heading: next } : current,
            );
          },
        })
      ) : section.heading.trim() ? (
        <h2>{section.heading}</h2>
      ) : null}
      {section.items.length > 0 ? (
        <div className="public-gallery-grid">
          {section.items.map((item, index) => {
            const src = ctx.resolveMediaUrl(item.fileId);
            const isEditable = Boolean(ctx.editMode && ctx.edit);
            const isDropTarget = isEditable && dragOverIndex === index && dragIndex !== index;
            return (
              <figure
                className={`public-gallery-card${isEditable ? " public-gallery-card--editable" : ""}${isDropTarget ? " is-drag-target" : ""}`}
                draggable={isEditable && section.items.length > 1}
                key={item.id}
                onDragEnd={() => {
                  setDragIndex(null);
                  setDragOverIndex(null);
                }}
                onDragOver={
                  isEditable
                    ? (event) => {
                        if (dragIndex === null) return;
                        event.preventDefault();
                        setDragOverIndex(index);
                      }
                    : undefined
                }
                onDragStart={
                  isEditable
                    ? (event) => {
                        event.stopPropagation();
                        setDragIndex(index);
                      }
                    : undefined
                }
                onDrop={
                  isEditable
                    ? (event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        if (dragIndex !== null && dragIndex !== index) {
                          moveItem(dragIndex, index);
                        }
                        setDragIndex(null);
                        setDragOverIndex(null);
                      }
                    : undefined
                }
              >
                <div className="public-gallery-card__media">
                  {src ? (
                    <img
                      alt={item.alt}
                      decoding="async"
                      loading="lazy"
                      src={src}
                      style={cropImageStyle(item.crop)}
                    />
                  ) : null}
                  {isEditable && ctx.edit?.renderGalleryItemControls
                    ? ctx.edit.renderGalleryItemControls({
                        sectionId: section.id,
                        itemId: item.id,
                        index,
                        total: section.items.length,
                        imageUrl: src,
                        crop: item.crop,
                        onMove: (toIndex) => {
                          moveItem(index, toIndex);
                        },
                        onRemove: () => {
                          removeItem(item.id);
                        },
                      })
                    : null}
                </div>
                {item.caption.trim() ? <figcaption>{item.caption}</figcaption> : null}
              </figure>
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
          Add photos to this gallery
        </button>
      ) : null}
    </section>
  );
}

function AnnouncementSectionView({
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

function selectFeaturedPerformances(
  section: Extract<WebsiteSection, { type: "featured_performance" }>,
  upcoming: readonly PublicPerformanceItem[],
): readonly PublicPerformanceItem[] {
  if (section.mode === "all_upcoming") return upcoming;
  if (section.mode === "specific" && section.performanceId) {
    return upcoming.filter((item) => item.id === section.performanceId);
  }
  return upcoming.slice(0, 1);
}

function FeaturedPerformanceSectionView({
  section,
  ctx,
}: {
  readonly section: Extract<WebsiteSection, { type: "featured_performance" }>;
  readonly ctx: SharedSectionContext;
}) {
  const selectedList = selectFeaturedPerformances(section, ctx.upcoming);
  if (!ctx.editMode && selectedList.length === 0) return null;
  const specificMissing =
    section.mode === "specific" && section.performanceId !== null && selectedList.length === 0;
  const headingNode =
    ctx.editMode && ctx.edit ? (
      ctx.edit.renderInlineText({
        sectionId: section.id,
        field: "heading",
        value: section.heading,
        tag: "h2",
        placeholder: "Featured Performance",
        onChange: (next) => {
          ctx.edit?.onUpdateSection(section.id, (current) =>
            current.type === "featured_performance" ? { ...current, heading: next } : current,
          );
        },
      })
    ) : (
      <h2>{section.heading || "Featured Performance"}</h2>
    );
  return (
    <section className="public-section public-featured-performance">
      <div className="public-section-heading">
        {headingNode}
        <a
          href="/performances"
          onClick={
            ctx.editMode || ctx.onNavigateInternal
              ? (event) => {
                  event.preventDefault();
                  if (!ctx.editMode) ctx.onNavigateInternal?.("/performances");
                }
              : undefined
          }
        >
          View all performances <span aria-hidden="true">→</span>
        </a>
      </div>
      {selectedList.length > 0 ? (
        <PublicPerformanceCards
          disableNavigation={ctx.editMode}
          linkToTickets
          onNavigateInternal={ctx.onNavigateInternal}
          performances={selectedList}
          resolveMediaUrl={ctx.resolveMediaUrl}
          timezone={ctx.timezone}
        />
      ) : (
        <div className="public-editor-placeholder-box public-editor-placeholder-box--info">
          <p>
            {specificMissing
              ? "The chosen performance is no longer upcoming or published. Choose another performance or switch to automatic."
              : "No upcoming published performances yet. Publish a performance in Events and it will appear here automatically."}
          </p>
          <button
            className="button button--secondary button--sm"
            onClick={() => {
              ctx.edit?.onEditSection?.(section);
            }}
            type="button"
          >
            Choose a performance
          </button>
        </div>
      )}
    </section>
  );
}

function PastPerformancesBlock({
  section,
  visiblePast,
  ctx,
  linkHandler,
}: {
  readonly section: Extract<WebsiteSection, { type: "upcoming_performances" }>;
  readonly visiblePast: readonly PublicPerformanceItem[];
  readonly ctx: SharedSectionContext;
  readonly linkHandler: ((event: React.MouseEvent<HTMLAnchorElement>) => void) | undefined;
}) {
  if (visiblePast.length > 0) {
    return (
      <>
        <div className="public-section-heading">
          <h2>
            {section.scope === "past"
              ? section.heading || "Past Performances"
              : "Past Performances"}
          </h2>
          <a href="/performances" onClick={linkHandler}>
            See all
          </a>
        </div>
        <PublicPerformanceCards
          disableNavigation={ctx.editMode}
          onNavigateInternal={ctx.onNavigateInternal}
          performances={visiblePast}
          resolveMediaUrl={ctx.resolveMediaUrl}
          timezone={ctx.timezone}
        />
      </>
    );
  }
  if (ctx.editMode && section.scope === "past") {
    return (
      <div className="public-editor-placeholder-box public-editor-placeholder-box--info">
        <p>Past published performances appear here automatically (hidden when empty).</p>
      </div>
    );
  }
  return null;
}

function UpcomingPerformancesBlock({
  section,
  visibleUpcoming,
  ctx,
  linkHandler,
}: {
  readonly section: Extract<WebsiteSection, { type: "upcoming_performances" }>;
  readonly visibleUpcoming: readonly PublicPerformanceItem[];
  readonly ctx: SharedSectionContext;
  readonly linkHandler: ((event: React.MouseEvent<HTMLAnchorElement>) => void) | undefined;
}) {
  return (
    <>
      <div className="public-section-heading">
        {ctx.editMode && ctx.edit ? (
          ctx.edit.renderInlineText({
            sectionId: section.id,
            field: "heading",
            value: section.heading,
            tag: "h2",
            placeholder: "Upcoming Performances",
            onChange: (next) => {
              ctx.edit?.onUpdateSection(section.id, (current) =>
                current.type === "upcoming_performances" ? { ...current, heading: next } : current,
              );
            },
          })
        ) : (
          <h2>{section.heading || "Upcoming Performances"}</h2>
        )}
        <a href="/performances" onClick={linkHandler}>
          View all performances <span aria-hidden="true">→</span>
        </a>
      </div>
      {visibleUpcoming.length > 0 ? (
        <PublicPerformanceCards
          disableNavigation={ctx.editMode}
          linkToTickets
          onNavigateInternal={ctx.onNavigateInternal}
          performances={visibleUpcoming}
          resolveMediaUrl={ctx.resolveMediaUrl}
          timezone={ctx.timezone}
        />
      ) : (
        <div className="public-editor-placeholder-box public-editor-placeholder-box--info">
          <p>
            Upcoming performances published in Events appear here automatically (hidden for visitors
            when empty).
          </p>
        </div>
      )}
    </>
  );
}

function UpcomingPerformancesSectionView({
  section,
  ctx,
}: {
  readonly section: Extract<WebsiteSection, { type: "upcoming_performances" }>;
  readonly ctx: SharedSectionContext;
}) {
  const showUpcoming = section.scope !== "past";
  const showPast = section.scope !== "upcoming";
  const visibleUpcoming = showUpcoming ? ctx.upcoming.slice(0, section.maxItems) : [];
  const visiblePast = showPast ? ctx.past.slice(0, section.maxItems) : [];
  if (!ctx.editMode && visibleUpcoming.length === 0 && visiblePast.length === 0) return null;
  const linkHandler =
    ctx.editMode || ctx.onNavigateInternal
      ? (event: React.MouseEvent<HTMLAnchorElement>) => {
          event.preventDefault();
          if (!ctx.editMode) ctx.onNavigateInternal?.("/performances");
        }
      : undefined;
  const showUpcomingBlock =
    visibleUpcoming.length > 0 || (ctx.editMode && showUpcoming && visiblePast.length === 0);
  return (
    <section className="public-section">
      {showUpcomingBlock ? (
        <UpcomingPerformancesBlock
          ctx={ctx}
          linkHandler={linkHandler}
          section={section}
          visibleUpcoming={visibleUpcoming}
        />
      ) : null}
      <PastPerformancesBlock
        ctx={ctx}
        linkHandler={linkHandler}
        section={section}
        visiblePast={visiblePast}
      />
    </section>
  );
}

function CtaBannerSectionView({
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

function SponsorsSectionView({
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

function ContactInfoSectionView({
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

function DocumentsSectionView({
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

function renderContentSection(section: WebsiteSection, ctx: SharedSectionContext): ReactNode {
  switch (section.type) {
    case "hero":
      return <HeroSectionView ctx={ctx} section={section} />;
    case "rich_text":
      return <RichTextSectionView ctx={ctx} section={section} />;
    case "image":
      return <ImageSectionView ctx={ctx} section={section} />;
    case "image_text":
      return <ImageTextSectionView ctx={ctx} section={section} />;
    case "photo_gallery":
      return <PhotoGallerySectionView ctx={ctx} section={section} />;
    case "announcement":
      return <AnnouncementSectionView ctx={ctx} section={section} />;
    default:
      return null;
  }
}

export function PublicWebsiteSectionView({
  section,
  settings,
  organizationName,
  performances,
  timezone,
  resolveMediaUrl,
  onNavigateInternal,
  editMode = false,
  edit,
}: PublicWebsiteSectionRendererProps) {
  const { upcoming, past } = usePublicPerformanceSchedule(performances);
  if (section.hidden && !editMode) return null;

  const ctx: SharedSectionContext = {
    settings,
    pages: normalizedPublicWebsitePages(settings),
    organizationName,
    performances,
    upcoming,
    past,
    timezone,
    resolveMediaUrl,
    onNavigateInternal,
    editMode,
    edit,
  };

  const basic = renderContentSection(section, ctx);
  if (basic !== null) return basic;

  switch (section.type) {
    case "featured_performance":
      return <FeaturedPerformanceSectionView ctx={ctx} section={section} />;
    case "upcoming_performances":
      return <UpcomingPerformancesSectionView ctx={ctx} section={section} />;
    case "donation_appeal":
    case "audition_info":
      return <CtaBannerSectionView ctx={ctx} section={section} />;
    case "sponsors":
      return <SponsorsSectionView ctx={ctx} section={section} />;
    case "contact_info":
      return <ContactInfoSectionView ctx={ctx} section={section} />;
    case "documents":
      return <DocumentsSectionView ctx={ctx} section={section} />;
    default:
      return (
        <div
          className={`public-section public-divider public-divider--${section.type === "divider" ? section.style : "line"}`}
          role="separator"
        >
          {section.type === "divider" && section.style === "line" ? <hr /> : null}
        </div>
      );
  }
}
