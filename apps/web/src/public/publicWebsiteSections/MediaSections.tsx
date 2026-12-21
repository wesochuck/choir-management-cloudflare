import type { WebsiteSection } from "@choir/contracts";
import { useState } from "react";

import { PublicCopy } from "../PublicCopy";
import { PublicWebsiteHero } from "../PublicWebsiteHero";
import { cropImageStyle, renderSectionButton, type SharedSectionContext } from "./shared";

export function HeroSectionView({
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

export function ImageSectionView({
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

export function ImageTextSectionView({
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

export function PhotoGallerySectionView({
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
