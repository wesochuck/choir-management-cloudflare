import type { PublicWebsiteDocument, WebsiteImageCrop, WebsiteSection } from "@choir/contracts";
import { Dialog, DialogClose } from "@choir/ui";
import { ArrowDown, ArrowUp, Crop, Plus, Trash2, Upload } from "lucide-react";
import { useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import { useImagePaste } from "../../../shared/useImagePaste";
import {
  displayPerformanceDate,
  type PublicPerformanceItem,
} from "../../../public/publicWebsiteHelpers";
import { getEventVenueDetails } from "../../../public/venueDetails";
import { HeroLayoutPicker } from "./HeroLayoutPicker";
import { sectionDisplayName } from "./sectionCatalog";

interface SectionInspectorDialogProps {
  readonly open: boolean;
  readonly section: WebsiteSection | null;
  readonly performances: readonly PublicPerformanceItem[];
  readonly timezone: string;
  readonly documents: readonly PublicWebsiteDocument[];
  readonly onUploadImage: (file: File) => Promise<string | null>;
  readonly onChange: (next: WebsiteSection) => void;
  readonly onCropGalleryItem?:
    | ((sectionId: string, itemId: string, imageUrl: string, crop: WebsiteImageCrop) => void)
    | undefined;
  readonly onOpenDocumentsManager: () => void;
  readonly onClose: () => void;
}

function FeaturedPerformanceInspector({
  section,
  upcomingPerformances,
  timezone,
  onChange,
}: {
  readonly section: Extract<WebsiteSection, { type: "featured_performance" }>;
  readonly upcomingPerformances: readonly PublicPerformanceItem[];
  readonly timezone: string;
  readonly onChange: (next: WebsiteSection) => void;
}) {
  return (
    <div className="form-stack">
      <fieldset className="field">
        <legend>What should this section display?</legend>
        <label className="choice-field">
          <input
            checked={!section.hidden && section.mode === "next_upcoming"}
            name="featured-perf-mode"
            onChange={() => {
              onChange({ ...section, hidden: false, mode: "next_upcoming", performanceId: null });
            }}
            type="radio"
          />
          <span className="choice-field__content">
            Automatically feature the next upcoming performance
          </span>
        </label>
        <label className="choice-field">
          <input
            checked={!section.hidden && section.mode === "specific"}
            name="featured-perf-mode"
            onChange={() => {
              onChange({
                ...section,
                hidden: false,
                mode: "specific",
                performanceId: section.performanceId ?? upcomingPerformances[0]?.id ?? null,
              });
            }}
            type="radio"
          />
          <span className="choice-field__content">Choose a specific performance</span>
        </label>
        <label className="choice-field">
          <input
            checked={!section.hidden && section.mode === "all_upcoming"}
            name="featured-perf-mode"
            onChange={() => {
              onChange({ ...section, hidden: false, mode: "all_upcoming", performanceId: null });
            }}
            type="radio"
          />
          <span className="choice-field__content">Show all upcoming performances</span>
        </label>
        <label className="choice-field">
          <input
            checked={section.hidden}
            name="featured-perf-mode"
            onChange={() => {
              onChange({ ...section, hidden: true });
            }}
            type="radio"
          />
          <span className="choice-field__content">Hide this section</span>
        </label>
      </fieldset>

      {!section.hidden && section.mode === "specific" ? (
        <label className="field">
          <span>Choose a performance</span>
          {upcomingPerformances.length > 0 ? (
            <select
              onChange={(event) => {
                onChange({ ...section, performanceId: event.target.value || null });
              }}
              value={section.performanceId ?? ""}
            >
              <option value="">Select an upcoming performance…</option>
              {upcomingPerformances.map((perf) => {
                const venue = getEventVenueDetails(perf);
                const venueText = venue.displayName ? ` · ${venue.displayName}` : "";
                return (
                  <option key={perf.id} value={perf.id}>
                    {perf.title} — {displayPerformanceDate(perf.startsAt, timezone)}
                    {venueText}
                  </option>
                );
              })}
            </select>
          ) : (
            <p className="field-help">
              No upcoming published performances were found. Publish a performance in Events to
              feature it here.
            </p>
          )}
        </label>
      ) : null}
    </div>
  );
}

function PhotoGalleryInspector({
  section,
  uploading,
  onUpload,
  onChange,
  onCropItem,
}: {
  readonly section: Extract<WebsiteSection, { type: "photo_gallery" }>;
  readonly uploading: boolean;
  readonly onUpload: (files: readonly File[]) => Promise<void>;
  readonly onChange: (next: WebsiteSection) => void;
  readonly onCropItem?:
    ((itemId: string, imageUrl: string, crop: WebsiteImageCrop) => void) | undefined;
}) {
  const galleryFileRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const atLimit = section.items.length >= 12;
  const disabled = uploading || atLimit;
  const imagePaste = useImagePaste(disabled, galleryFileRef);

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragOver(false);
    if (disabled) return;
    const files = Array.from(event.dataTransfer.files).filter((file) =>
      file.type.startsWith("image/"),
    );
    if (files.length > 0) void onUpload(files);
  }

  function handleContainerPaste(event: ClipboardEvent<HTMLDivElement>) {
    if (disabled) return;
    const files = Array.from(event.clipboardData.files).filter((file) =>
      file.type.startsWith("image/"),
    );
    if (files.length === 0) return;
    event.preventDefault();
    void onUpload(files);
  }

  return (
    <div className="form-stack" onPaste={handleContainerPaste}>
      <div
        className={`website-gallery-dropzone${dragOver ? " is-drag-over" : ""}`}
        onDragLeave={() => {
          setDragOver(false);
        }}
        onDragOver={(event) => {
          event.preventDefault();
          if (!disabled) setDragOver(true);
        }}
        onDrop={handleDrop}
      >
        <div className="website-file-actions">
          <button
            className="button button--secondary button--small"
            disabled={disabled}
            onClick={() => {
              galleryFileRef.current?.click();
            }}
            type="button"
          >
            <Upload aria-hidden="true" size={15} />
            <span>{uploading ? "Uploading…" : "Add photos"}</span>
          </button>
          {imagePaste.button}
        </div>
        <p className="field-help">
          {atLimit
            ? "Gallery limit reached (12 photos). Remove a photo to add another."
            : `Drag and drop photos here, paste with Ctrl/⌘V, or choose multiple files (${String(section.items.length)}/12).`}
        </p>
        <input
          {...imagePaste.inputProps}
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          disabled={disabled}
          multiple
          onChange={(event) => {
            const files = event.target.files ? Array.from(event.target.files) : [];
            if (files.length > 0) void onUpload(files);
            event.target.value = "";
          }}
          ref={galleryFileRef}
          type="file"
        />
      </div>
      {section.items.map((item, index) => {
        const imageUrl = `/api/organization/files/${item.fileId}`;
        const crop = item.crop ?? { x: 50, y: 50 };
        function movePhoto(toIndex: number) {
          if (toIndex < 0 || toIndex >= section.items.length) return;
          const next = [...section.items];
          const [moved] = next.splice(index, 1);
          if (moved) next.splice(toIndex, 0, moved);
          onChange({ ...section, items: next });
        }
        return (
          <div className="website-inspector-row" key={item.id}>
            <img
              alt={item.alt}
              className="website-inspector-row__thumb"
              src={imageUrl}
              style={{ objectPosition: `${String(crop.x)}% ${String(crop.y)}%` }}
            />
            <div className="website-inspector-row__fields">
              <label className="field">
                <span>Alternative text</span>
                <input
                  maxLength={500}
                  onChange={(event) => {
                    onChange({
                      ...section,
                      items: section.items.map((current) =>
                        current.id === item.id ? { ...current, alt: event.target.value } : current,
                      ),
                    });
                  }}
                  value={item.alt}
                />
              </label>
              <label className="field">
                <span>Caption (optional)</span>
                <input
                  maxLength={300}
                  onChange={(event) => {
                    onChange({
                      ...section,
                      items: section.items.map((current) =>
                        current.id === item.id
                          ? { ...current, caption: event.target.value }
                          : current,
                      ),
                    });
                  }}
                  value={item.caption}
                />
              </label>
            </div>
            <div className="website-inspector-row__actions">
              <button
                aria-label="Move photo up"
                className="button button--secondary button--sm"
                disabled={index === 0}
                onClick={() => {
                  movePhoto(index - 1);
                }}
                title="Move earlier"
                type="button"
              >
                <ArrowUp aria-hidden="true" size={14} />
              </button>
              <button
                aria-label="Move photo down"
                className="button button--secondary button--sm"
                disabled={index === section.items.length - 1}
                onClick={() => {
                  movePhoto(index + 1);
                }}
                title="Move later"
                type="button"
              >
                <ArrowDown aria-hidden="true" size={14} />
              </button>
              {onCropItem ? (
                <button
                  aria-label="Crop and reposition photo"
                  className="button button--secondary button--sm"
                  onClick={() => {
                    onCropItem(item.id, imageUrl, crop);
                  }}
                  title="Crop & reposition"
                  type="button"
                >
                  <Crop aria-hidden="true" size={14} />
                </button>
              ) : null}
              <button
                aria-label="Remove photo"
                className="button button--secondary button--sm"
                onClick={() => {
                  onChange({
                    ...section,
                    items: section.items.filter((current) => current.id !== item.id),
                  });
                }}
                title="Remove photo"
                type="button"
              >
                <Trash2 aria-hidden="true" size={14} />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function SponsorsInspector({
  section,
  onUploadLogo,
  onChange,
}: {
  readonly section: Extract<WebsiteSection, { type: "sponsors" }>;
  readonly onUploadLogo: (sponsorId: string, file: File | null) => Promise<void>;
  readonly onChange: (next: WebsiteSection) => void;
}) {
  return (
    <div className="form-stack">
      {section.items.map((sponsor) => (
        <div className="website-inspector-card" key={sponsor.id}>
          <label className="field">
            <span>Sponsor name</span>
            <input
              maxLength={120}
              onChange={(event) => {
                onChange({
                  ...section,
                  items: section.items.map((item) =>
                    item.id === sponsor.id ? { ...item, name: event.target.value } : item,
                  ),
                });
              }}
              value={sponsor.name}
            />
          </label>
          <label className="field">
            <span>Website (optional, https://)</span>
            <input
              onChange={(event) => {
                onChange({
                  ...section,
                  items: section.items.map((item) =>
                    item.id === sponsor.id ? { ...item, url: event.target.value } : item,
                  ),
                });
              }}
              placeholder="https://sponsor.example.org"
              type="url"
              value={sponsor.url}
            />
          </label>
          <div className="website-inspector-card__actions">
            <label className="button button--secondary button--sm">
              <Upload aria-hidden="true" size={14} />
              <span>{sponsor.logoFileId ? "Replace logo" : "Upload logo"}</span>
              <input
                accept="image/jpeg,image/png,image/webp"
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0] ?? null;
                  void onUploadLogo(sponsor.id, file);
                  event.target.value = "";
                }}
                type="file"
              />
            </label>
            <button
              className="button button--secondary button--sm"
              onClick={() => {
                onChange({
                  ...section,
                  items: section.items.filter((item) => item.id !== sponsor.id),
                });
              }}
              type="button"
            >
              Remove
            </button>
          </div>
        </div>
      ))}
      <button
        className="button button--secondary button--sm"
        disabled={section.items.length >= 24}
        onClick={() => {
          onChange({
            ...section,
            items: [
              ...section.items,
              { id: crypto.randomUUID(), name: "Community Sponsor", logoFileId: null, url: "" },
            ],
          });
        }}
        type="button"
      >
        <Plus aria-hidden="true" size={15} />
        <span>Add sponsor</span>
      </button>
    </div>
  );
}

function DocumentsInspector({
  section,
  documents,
  onChange,
  onOpenDocumentsManager,
  onClose,
}: {
  readonly section: Extract<WebsiteSection, { type: "documents" }>;
  readonly documents: readonly PublicWebsiteDocument[];
  readonly onChange: (next: WebsiteSection) => void;
  readonly onOpenDocumentsManager: () => void;
  readonly onClose: () => void;
}) {
  return (
    <div className="form-stack">
      {documents.length === 0 ? (
        <p className="field-help">
          No documents uploaded yet. Upload PDFs or Word documents first, then select them here.
        </p>
      ) : (
        documents.map((doc) => {
          const included = section.items.some((item) => item.downloadPath === doc.downloadPath);
          return (
            <label className="checkbox-row" key={doc.id}>
              <input
                checked={included}
                onChange={(event) => {
                  if (event.target.checked) {
                    onChange({
                      ...section,
                      items: [
                        ...section.items,
                        {
                          id: crypto.randomUUID(),
                          title: doc.title,
                          downloadPath: doc.downloadPath,
                          description: "",
                        },
                      ],
                    });
                  } else {
                    onChange({
                      ...section,
                      items: section.items.filter((item) => item.downloadPath !== doc.downloadPath),
                    });
                  }
                }}
                type="checkbox"
              />
              {doc.title}
            </label>
          );
        })
      )}
      <div>
        <button
          className="button button--secondary button--sm"
          onClick={() => {
            onClose();
            onOpenDocumentsManager();
          }}
          type="button"
        >
          Manage uploaded documents
        </button>
      </div>
    </div>
  );
}

function HeroInspector({
  section,
  uploading,
  onUploadPhoto,
  onChange,
}: {
  readonly section: Extract<WebsiteSection, { type: "hero" }>;
  readonly uploading: boolean;
  readonly onUploadPhoto: (file: File | null) => Promise<void>;
  readonly onChange: (next: WebsiteSection) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="form-stack">
      <div className="field">
        <span>Cover photo</span>
        {section.imageFileId ? (
          <div className="image-field-preview">
            <img
              alt={section.imageAlt || "Cover photo preview"}
              className="image-field-preview__thumbnail"
              src={`/api/organization/files/${section.imageFileId}`}
            />
          </div>
        ) : null}
        <div className="website-file-actions">
          <button
            className="button button--secondary button--small"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
            type="button"
          >
            <Upload aria-hidden="true" size={14} />
            <span>
              {uploading
                ? "Uploading…"
                : section.imageFileId
                  ? "Replace cover photo"
                  : "Upload cover photo"}
            </span>
          </button>
          {section.imageFileId ? (
            <button
              className="button button--secondary button--small"
              disabled={uploading}
              onClick={() => {
                onChange({ ...section, imageFileId: null, imageAlt: "" });
              }}
              type="button"
            >
              <Trash2 aria-hidden="true" size={14} />
              <span>Remove photo</span>
            </button>
          ) : null}
        </div>
        <input
          accept="image/jpeg,image/png,image/webp"
          aria-label="Upload cover photo"
          hidden
          onChange={(event) => {
            void onUploadPhoto(event.target.files?.[0] ?? null);
            event.target.value = "";
          }}
          ref={inputRef}
          type="file"
        />
        <p className="field-help">JPEG, PNG, or WebP; maximum 5 MB.</p>
      </div>
      <div className="field">
        <span>Layout</span>
        <HeroLayoutPicker
          onChange={(layout) => {
            onChange({ ...section, layout });
          }}
          value={section.layout}
        />
      </div>
    </div>
  );
}

function SimpleSectionOptions({
  section,
  onChange,
}: {
  readonly section: WebsiteSection;
  readonly onChange: (next: WebsiteSection) => void;
}) {
  switch (section.type) {
    case "hero":
      return (
        <div className="field">
          <span>Layout</span>
          <HeroLayoutPicker
            onChange={(layout) => {
              onChange({ ...section, layout });
            }}
            value={section.layout}
          />
        </div>
      );
    case "image":
      return (
        <label className="field">
          <span>Photo shape</span>
          <select
            onChange={(event) => {
              onChange({
                ...section,
                aspect:
                  event.target.value === "standard" || event.target.value === "square"
                    ? event.target.value
                    : "wide",
              });
            }}
            value={section.aspect}
          >
            <option value="wide">Wide banner</option>
            <option value="standard">Standard (4:3)</option>
            <option value="square">Square</option>
          </select>
        </label>
      );
    case "image_text":
      return (
        <label className="field">
          <span>Photo placement</span>
          <select
            onChange={(event) => {
              onChange({
                ...section,
                layout: event.target.value === "image_right" ? "image_right" : "image_left",
              });
            }}
            value={section.layout}
          >
            <option value="image_left">Photo on the left</option>
            <option value="image_right">Photo on the right</option>
          </select>
        </label>
      );
    case "announcement":
      return (
        <label className="field">
          <span>Banner style</span>
          <select
            onChange={(event) => {
              onChange({
                ...section,
                tone: event.target.value === "neutral" ? "neutral" : "accent",
              });
            }}
            value={section.tone}
          >
            <option value="accent">Highlighted</option>
            <option value="neutral">Subtle</option>
          </select>
        </label>
      );
    case "upcoming_performances":
      return (
        <>
          <label className="field">
            <span>Performances to show</span>
            <select
              onChange={(event) => {
                onChange({
                  ...section,
                  scope:
                    event.target.value === "past" || event.target.value === "both"
                      ? event.target.value
                      : "upcoming",
                });
              }}
              value={section.scope}
            >
              <option value="upcoming">Upcoming performances</option>
              <option value="past">Past performances</option>
              <option value="both">Upcoming and past performances</option>
            </select>
          </label>
          <label className="field">
            <span>Maximum performances shown</span>
            <input
              max={12}
              min={1}
              onChange={(event) => {
                onChange({
                  ...section,
                  maxItems: Math.min(12, Math.max(1, Number(event.target.value) || 3)),
                });
              }}
              type="number"
              value={section.maxItems}
            />
          </label>
        </>
      );
    case "contact_info":
      return (
        <>
          <label className="field">
            <span>Email address</span>
            <input
              onChange={(event) => {
                onChange({ ...section, email: event.target.value });
              }}
              placeholder="info@yourchoir.org"
              type="email"
              value={section.email}
            />
          </label>
          <label className="field">
            <span>Phone number (optional)</span>
            <input
              maxLength={60}
              onChange={(event) => {
                onChange({ ...section, phone: event.target.value });
              }}
              placeholder="(555) 123-4567"
              type="tel"
              value={section.phone}
            />
          </label>
          <label className="field">
            <span>Address (optional)</span>
            <textarea
              maxLength={500}
              onChange={(event) => {
                onChange({ ...section, address: event.target.value });
              }}
              rows={2}
              value={section.address}
            />
          </label>
        </>
      );
    case "donation_appeal":
    case "audition_info":
      return (
        <>
          <label className="field">
            <span>Button text</span>
            <input
              maxLength={80}
              onChange={(event) => {
                onChange({ ...section, buttonLabel: event.target.value });
              }}
              value={section.buttonLabel}
            />
          </label>
          <label className="field">
            <span>Button style</span>
            <select
              onChange={(event) => {
                onChange({
                  ...section,
                  buttonStyle: event.target.value === "secondary" ? "secondary" : "primary",
                });
              }}
              value={section.buttonStyle}
            >
              <option value="primary">Primary (filled)</option>
              <option value="secondary">Secondary (outlined)</option>
            </select>
          </label>
        </>
      );
    case "divider":
      return (
        <label className="field">
          <span>Divider style</span>
          <select
            onChange={(event) => {
              onChange({
                ...section,
                style: event.target.value === "space" ? "space" : "line",
              });
            }}
            value={section.style}
          >
            <option value="line">Horizontal line</option>
            <option value="space">Open spacing only</option>
          </select>
        </label>
      );
    default:
      return null;
  }
}

export function SectionInspectorDialog({
  open,
  section,
  performances,
  timezone,
  documents,
  onUploadImage,
  onChange,
  onCropGalleryItem,
  onOpenDocumentsManager,
  onClose,
}: SectionInspectorDialogProps) {
  const [now] = useState(Date.now);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!section) return null;

  const upcomingPerformances = performances.filter((perf) => Date.parse(perf.startsAt) >= now);

  async function handleHeroPhotoUpload(file: File | null) {
    if (!file || section?.type !== "hero") return;
    setError(null);
    setUploading(true);
    try {
      const fileId = await onUploadImage(file);
      if (!fileId) return;
      onChange({ ...section, imageFileId: fileId });
    } catch {
      setError("The cover photo could not be uploaded. Try a JPEG, PNG, or WebP under 5 MB.");
    } finally {
      setUploading(false);
    }
  }

  async function handleGalleryUpload(files: readonly File[]) {
    if (files.length === 0 || section?.type !== "photo_gallery") return;
    const remaining = Math.max(0, 12 - section.items.length);
    const batch = files.slice(0, remaining);
    if (batch.length === 0) return;
    setUploading(true);
    setError(null);
    const added: Extract<WebsiteSection, { type: "photo_gallery" }>["items"][number][] = [];
    let failedCount = 0;
    try {
      for (const file of batch) {
        try {
          const fileId = await onUploadImage(file);
          if (!fileId) {
            failedCount += 1;
            continue;
          }
          const defaultAlt =
            file.name
              .replace(/\.[^.]+$/, "")
              .replace(/[-_]+/g, " ")
              .trim() || "Photo";
          added.push({ id: crypto.randomUUID(), fileId, alt: defaultAlt, caption: "" });
        } catch {
          failedCount += 1;
        }
      }
      if (added.length > 0) {
        onChange({ ...section, items: [...section.items, ...added] });
      }
      if (failedCount > 0) {
        setError(
          failedCount === 1
            ? "One photo could not be uploaded. Try a JPEG, PNG, or WebP under 5 MB."
            : `${String(failedCount)} photos could not be uploaded. Try JPEG, PNG, or WebP files under 5 MB.`,
        );
      }
    } finally {
      setUploading(false);
    }
  }

  async function handleSponsorLogoUpload(sponsorId: string, file: File | null) {
    if (!file || section?.type !== "sponsors") return;
    setUploading(true);
    setError(null);
    try {
      const fileId = await onUploadImage(file);
      if (!fileId) return;
      onChange({
        ...section,
        items: section.items.map((item) =>
          item.id === sponsorId ? { ...item, logoFileId: fileId } : item,
        ),
      });
    } catch {
      setError("The logo could not be uploaded. Try a JPEG, PNG, or WebP under 5 MB.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <Dialog
      dirty={false}
      footer={
        <DialogClose asChild>
          <button className="button button--primary" type="button">
            Done
          </button>
        </DialogClose>
      }
      onClose={onClose}
      open={open}
      title={`${sectionDisplayName(section.type)} options`}
    >
      <div className="form-stack">
        {error ? (
          <p className="notice notice--error" role="alert">
            {error}
          </p>
        ) : null}

        {section.type === "hero" ? (
          <HeroInspector
            onChange={onChange}
            onUploadPhoto={handleHeroPhotoUpload}
            section={section}
            uploading={uploading}
          />
        ) : section.type === "featured_performance" ? (
          <FeaturedPerformanceInspector
            onChange={onChange}
            section={section}
            timezone={timezone}
            upcomingPerformances={upcomingPerformances}
          />
        ) : section.type === "photo_gallery" ? (
          <PhotoGalleryInspector
            onChange={onChange}
            onCropItem={
              onCropGalleryItem
                ? (itemId, imageUrl, crop) => {
                    onCropGalleryItem(section.id, itemId, imageUrl, crop);
                  }
                : undefined
            }
            onUpload={handleGalleryUpload}
            section={section}
            uploading={uploading}
          />
        ) : section.type === "sponsors" ? (
          <SponsorsInspector
            onChange={onChange}
            onUploadLogo={handleSponsorLogoUpload}
            section={section}
          />
        ) : section.type === "documents" ? (
          <DocumentsInspector
            documents={documents}
            onChange={onChange}
            onClose={onClose}
            onOpenDocumentsManager={onOpenDocumentsManager}
            section={section}
          />
        ) : (
          <SimpleSectionOptions onChange={onChange} section={section} />
        )}
      </div>
    </Dialog>
  );
}
