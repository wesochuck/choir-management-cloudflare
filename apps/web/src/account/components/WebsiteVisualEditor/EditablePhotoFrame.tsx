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

  return (
    <div
      className={`website-editable-photo${selected ? " is-selected" : ""}${dragOver ? " is-drag-over" : ""}${!imageUrl ? " is-empty" : ""}${aspectClass ? ` ${aspectClass}` : ""}`}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setSelected(false);
        }
      }}
      onClick={(event) => {
        event.stopPropagation();
        if (!imageUrl) {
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
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          if (!imageUrl) fileInputRef.current?.click();
          else setSelected(true);
        } else if (event.key === "Escape") {
          setSelected(false);
        }
      }}
      onPaste={handlePaste}
      role="group"
      aria-label={label}
      tabIndex={disabled ? -1 : 0}
    >
      {imageUrl ? (
        defaultContent
      ) : (
        <>
          <div className="website-editable-photo__empty">
            <ImagePlus aria-hidden="true" size={24} />
            <strong>Add {label.toLowerCase()}</strong>
            <span>Click to choose, drop an image, or paste from clipboard</span>
          </div>
          {!disabled ? (
            <button
              className="website-editable-photo__trigger website-editable-photo__trigger--empty"
              onClick={(event) => {
                event.stopPropagation();
                fileInputRef.current?.click();
              }}
              type="button"
            >
              <ImagePlus aria-hidden="true" size={14} />
              <span>Add {label.toLowerCase()}</span>
            </button>
          ) : null}
        </>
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
        <div
          aria-label={`${label} actions`}
          className="website-editable-photo__toolbar"
          onClick={(event) => {
            event.stopPropagation();
          }}
          role="toolbar"
        >
          <button
            className="website-float-btn"
            onClick={() => fileInputRef.current?.click()}
            type="button"
          >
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
            onClick={() => {
              onRemove();
              setSelected(false);
            }}
            type="button"
          >
            <Trash2 aria-hidden="true" size={14} />
            <span>Remove</span>
          </button>
        </div>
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
