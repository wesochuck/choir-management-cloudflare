import type {
  PublicWebsiteDocument,
  WebsiteButton,
  WebsiteImageCrop,
  WebsiteSection,
} from "@choir/contracts";
import { ChevronLeft, ChevronRight, Crop, Plus, Trash2 } from "lucide-react";

import type { SectionEditCallbacks } from "../../../public/PublicWebsiteSections";
import { EditablePhotoFrame } from "./EditablePhotoFrame";
import { InlinePlainText, InlineRichTextEditor } from "./InlineRichTextEditor";

export function createSectionEditCallbacks(options: {
  readonly busy: boolean;
  readonly documents: readonly PublicWebsiteDocument[];
  readonly uploadSectionImage: (file: File) => Promise<string | null>;
  readonly updateSectionById: (
    sectionId: string,
    updater: (section: WebsiteSection) => WebsiteSection,
    opts?: { readonly coalesce?: boolean },
  ) => void;
  readonly onOpenAlt: (payload: { sectionId: string; alt: string }) => void;
  readonly onOpenCrop: (payload: {
    sectionId: string;
    itemId?: string;
    imageUrl: string;
    crop: WebsiteImageCrop;
  }) => void;
  readonly onOpenButton: (payload: { sectionId: string; button: WebsiteButton | null }) => void;
  readonly onInspectSection: (sectionId: string) => void;
}): SectionEditCallbacks {
  const {
    busy,
    documents,
    uploadSectionImage,
    updateSectionById,
    onOpenAlt,
    onOpenCrop,
    onOpenButton,
    onInspectSection,
  } = options;
  return {
    renderInlineText: ({
      sectionId,
      field,
      value,
      tag,
      placeholder,
      multiline,
      className,
      textAlign,
      onChangeTextAlign,
      onChange,
    }) => (
      <InlinePlainText
        ariaLabel={placeholder}
        className={className ?? ""}
        disabled={busy}
        key={`${sectionId}-${field}`}
        multiline={Boolean(multiline)}
        onChange={onChange}
        onChangeTextAlign={onChangeTextAlign}
        placeholder={placeholder}
        tag={tag}
        textAlign={textAlign}
        value={value}
      />
    ),
    renderRichText: ({
      sectionId,
      field,
      value,
      placeholder,
      compact,
      textAlign,
      onChangeTextAlign,
      onChange,
    }) => (
      <InlineRichTextEditor
        ariaLabel={placeholder}
        compact={Boolean(compact)}
        disabled={busy}
        hostedDocuments={documents}
        key={`${sectionId}-${field}`}
        onChange={onChange}
        onChangeTextAlign={onChangeTextAlign}
        placeholder={placeholder}
        textAlign={textAlign}
        value={value}
      />
    ),
    renderEditablePhoto: ({
      sectionId,
      fileId,
      imageUrl,
      alt,
      crop,
      label,
      aspectClass,
      defaultContent,
    }) => (
      <EditablePhotoFrame
        alt={alt}
        aspectClass={aspectClass}
        crop={crop}
        defaultContent={defaultContent}
        disabled={busy}
        imageUrl={imageUrl}
        key={`${sectionId}-${fileId ?? "empty"}`}
        label={label}
        onOpenAltText={() => {
          onOpenAlt({ sectionId, alt });
        }}
        onOpenCrop={() => {
          if (imageUrl) onOpenCrop({ sectionId, imageUrl, crop: crop ?? { x: 50, y: 50 } });
        }}
        onRemove={() => {
          updateSectionById(sectionId, (section) => {
            if (section.type === "hero") return { ...section, imageFileId: null, imageAlt: "" };
            if (section.type === "image" || section.type === "image_text") {
              return { ...section, fileId: null, alt: "" };
            }
            return section;
          });
        }}
        onUploadFile={(file) => {
          void uploadSectionImage(file).then((uploadedId) => {
            if (!uploadedId) return;
            const defaultAlt =
              file.name
                .replace(/\.[^.]+$/, "")
                .replace(/[-_]+/g, " ")
                .trim() || label;
            updateSectionById(sectionId, (section) => {
              if (section.type === "hero") {
                return {
                  ...section,
                  imageFileId: uploadedId,
                  imageAlt: section.imageAlt || defaultAlt,
                  imageCrop: { x: 50, y: 50 },
                };
              }
              if (section.type === "image" || section.type === "image_text") {
                return {
                  ...section,
                  fileId: uploadedId,
                  alt: section.alt || defaultAlt,
                  crop: { x: 50, y: 50 },
                };
              }
              return section;
            });
            onOpenCrop({
              sectionId,
              imageUrl: `/api/organization/files/${uploadedId}`,
              crop: { x: 50, y: 50 },
            });
          });
        }}
      />
    ),
    renderEditableButton: ({ sectionId, button }) => (
      <button
        className={`button ${button.style === "secondary" ? "button--secondary public-site-btn--secondary" : "button--primary public-site-btn--primary"} public-site-btn--editable`}
        onClick={(event) => {
          event.stopPropagation();
          onOpenButton({ sectionId, button });
        }}
        type="button"
      >
        {button.label}
      </button>
    ),
    renderAddButton: (sectionId) => (
      <button
        className="website-add-inline-btn"
        onClick={(event) => {
          event.stopPropagation();
          onOpenButton({ sectionId, button: null });
        }}
        type="button"
      >
        <Plus aria-hidden="true" size={14} />
        <span>Add button</span>
      </button>
    ),
    renderGalleryItemControls: ({
      sectionId,
      itemId,
      index,
      total,
      imageUrl,
      crop,
      onMove,
      onRemove,
    }) => (
      <div
        aria-label="Photo controls"
        className="public-gallery-card__controls"
        onClick={(event) => {
          event.stopPropagation();
        }}
        role="toolbar"
      >
        {total > 1 ? (
          <>
            <button
              aria-label="Move photo earlier"
              className="public-gallery-card__ctrl-btn"
              disabled={busy || index === 0}
              onClick={() => {
                onMove(index - 1);
              }}
              title="Move earlier"
              type="button"
            >
              <ChevronLeft aria-hidden="true" size={14} />
            </button>
            <button
              aria-label="Move photo later"
              className="public-gallery-card__ctrl-btn"
              disabled={busy || index === total - 1}
              onClick={() => {
                onMove(index + 1);
              }}
              title="Move later"
              type="button"
            >
              <ChevronRight aria-hidden="true" size={14} />
            </button>
          </>
        ) : null}
        {imageUrl ? (
          <button
            aria-label="Crop and reposition photo"
            className="public-gallery-card__ctrl-btn"
            disabled={busy}
            onClick={() => {
              onOpenCrop({
                sectionId,
                itemId,
                imageUrl,
                crop: crop ?? { x: 50, y: 50 },
              });
            }}
            title="Crop & reposition"
            type="button"
          >
            <Crop aria-hidden="true" size={14} />
          </button>
        ) : null}
        <button
          aria-label="Remove photo"
          className="public-gallery-card__ctrl-btn public-gallery-card__ctrl-btn--danger"
          disabled={busy}
          onClick={onRemove}
          title="Remove photo"
          type="button"
        >
          <Trash2 aria-hidden="true" size={14} />
        </button>
      </div>
    ),
    onEditSection: (section) => {
      onInspectSection(section.id);
    },
    onUpdateSection: (sectionId, updater) => {
      updateSectionById(sectionId, updater, { coalesce: true });
    },
  };
}
