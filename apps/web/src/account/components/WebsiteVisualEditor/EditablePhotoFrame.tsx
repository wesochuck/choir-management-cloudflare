import type { WebsiteImageCrop } from "@choir/contracts";
import { Crop, ImagePlus, Trash2, Type } from "lucide-react";
import { useRef, useState, type ClipboardEvent, type DragEvent, type ReactNode } from "react";

interface EditablePhotoFrameProps {
  readonly imageUrl: string | null;
  readonly alt: string;
  readonly crop?: WebsiteImageCrop | undefined;
  readonly label: string;
  readonly disabled?: boolean;
  readonly aspectClass?: string | undefined;
  readonly defaultContent: ReactNode;
  readonly onUploadFile: (file: File) => void;
  readonly onOpenCrop: () => void;
  readonly onOpenAltText: () => void;
  readonly onRemove: () => void;
}

function PhotoToolbar({
  label,
  onReplace,
  onOpenCrop,
  onOpenAltText,
  onRemove,
}: {
  readonly label: string;
  readonly onReplace: () => void;
  readonly onOpenCrop: () => void;
  readonly onOpenAltText: () => void;
  readonly onRemove: () => void;
}) {
  return (
    <div
      aria-label={`${label} actions`}
      className="website-editable-photo__toolbar"
      onClick={(event) => {
        event.stopPropagation();
      }}
      role="toolbar"
    >
      <button className="website-float-btn" onClick={onReplace} type="button">
        <ImagePlus aria-hidden="true" size={14} />
        <span>Replace photo</span>
      </button>
      <button className="website-float-btn" onClick={onOpenCrop} type="button">
        <Crop aria-hidden="true" size={14} />
        <span>Crop</span>
      </button>
      <button className="website-float-btn" onClick={onOpenAltText} type="button">
        <Type aria-hidden="true" size={14} />
        <span>Alt text</span>
      </button>
      <button
        aria-label="Remove photo"
        className="website-float-btn website-float-btn--danger"
        onClick={onRemove}
        type="button"
      >
        <Trash2 aria-hidden="true" size={14} />
        <span>Remove</span>
      </button>
    </div>
  );
}

function EmptyPhotoSlot({
  label,
  canInteract,
  onPickFile,
}: {
  readonly label: string;
  readonly canInteract: boolean;
  readonly onPickFile: () => void;
}) {
  const lower = label.toLowerCase();
  return (
    <>
      <div className="website-editable-photo__empty">
        <ImagePlus aria-hidden="true" size={24} />
        <strong>Add {lower}</strong>
        <span>Click to choose, drop an image, or paste from clipboard</span>
      </div>
      {canInteract ? (
        <button
          className="website-editable-photo__trigger website-editable-photo__trigger--empty"
          onClick={(event) => {
            event.stopPropagation();
            onPickFile();
          }}
          type="button"
        >
          <ImagePlus aria-hidden="true" size={14} />
          <span>Add {lower}</span>
        </button>
      ) : null}
    </>
  );
}

function photoFrameClassName(options: {
  readonly selected: boolean;
  readonly dragOver: boolean;
  readonly hasImage: boolean;
  readonly aspectClass?: string | undefined;
}): string {
  return [
    "website-editable-photo",
    options.selected ? "is-selected" : "",
    options.dragOver ? "is-drag-over" : "",
    !options.hasImage ? "is-empty" : "",
    options.aspectClass ?? "",
  ]
    .filter(Boolean)
    .join(" ");
}

export function EditablePhotoFrame({
  imageUrl,
  label,
  disabled = false,
  aspectClass,
  defaultContent,
  onUploadFile,
  onOpenCrop,
  onOpenAltText,
  onRemove,
}: EditablePhotoFrameProps) {
  const [selected, setSelected] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  function extractImageFile(files: FileList | null | undefined): File | null {
    if (!files || files.length === 0) return null;
    for (const file of Array.from(files)) {
      if (["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
        return file;
      }
    }
    return files[0] ?? null;
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragOver(false);
    if (disabled) return;
    const file = extractImageFile(event.dataTransfer.files);
    if (file) onUploadFile(file);
  }

  function handlePaste(event: ClipboardEvent<HTMLDivElement>) {
    if (disabled) return;
    const file = extractImageFile(event.clipboardData.files);
    if (file) {
      event.preventDefault();
      onUploadFile(file);
    }
  }

  const hasImage = Boolean(imageUrl);
  const canInteractEmpty = !hasImage && !disabled;

  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (hasImage) setSelected(true);
      else fileInputRef.current?.click();
    } else if (event.key === "Escape") {
      setSelected(false);
    }
  }

  return (
    <div
      className={photoFrameClassName({ selected, dragOver, hasImage, aspectClass })}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setSelected(false);
        }
      }}
      onClick={(event) => {
        event.stopPropagation();
        if (!hasImage) {
          fileInputRef.current?.click();
        } else {
          setSelected(true);
        }
      }}
      onDragLeave={() => {
        setDragOver(false);
      }}
      onDragOver={(event) => {
        event.preventDefault();
        if (!disabled) setDragOver(true);
      }}
      onDrop={handleDrop}
      onKeyDown={handleKeyDown}
      onPaste={handlePaste}
      role="group"
      aria-label={label}
      tabIndex={disabled || !hasImage ? -1 : 0}
    >
      {hasImage ? (
        defaultContent
      ) : (
        <EmptyPhotoSlot
          canInteract={canInteractEmpty}
          label={label}
          onPickFile={() => fileInputRef.current?.click()}
        />
      )}

      {!selected && imageUrl && !disabled ? (
        <button
          className="website-editable-photo__trigger"
          onClick={(event) => {
            event.stopPropagation();
            setSelected(true);
          }}
          type="button"
        >
          <ImagePlus aria-hidden="true" size={14} />
          <span>{label}</span>
        </button>
      ) : null}

      {selected && imageUrl && !disabled ? (
        <PhotoToolbar
          label={label}
          onOpenAltText={onOpenAltText}
          onOpenCrop={onOpenCrop}
          onRemove={() => {
            onRemove();
            setSelected(false);
          }}
          onReplace={() => fileInputRef.current?.click()}
        />
      ) : null}

      <input
        accept="image/jpeg,image/png,image/webp"
        aria-label={`Upload ${label.toLowerCase()}`}
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0] ?? null;
          if (file) onUploadFile(file);
          event.target.value = "";
        }}
        ref={fileInputRef}
        type="file"
      />
    </div>
  );
}
