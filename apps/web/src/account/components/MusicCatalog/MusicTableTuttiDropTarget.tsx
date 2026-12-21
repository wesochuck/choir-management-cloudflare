import type { OrganizationMusicPiece, OrganizationRosterConfiguration } from "@choir/contracts";
import { useState, type ChangeEvent, type DragEvent } from "react";
import { uploadTuttiPracticeTrack } from "./uploadTuttiPracticeTrack";

export function MusicTableTuttiDropTarget({
  configuration,
  onError,
  onSaved,
  piece,
}: {
  readonly configuration?: OrganizationRosterConfiguration | null | undefined;
  readonly onError?: ((error: string) => void) | undefined;
  readonly onSaved?: ((piece: OrganizationMusicPiece, message: string) => void) | undefined;
  readonly piece: OrganizationMusicPiece;
}) {
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);

  async function handleFile(file: File): Promise<void> {
    setIsUploading(true);
    try {
      const result = await uploadTuttiPracticeTrack({ configuration, file, piece });
      onSaved?.(result.piece, result.message);
    } catch (caught: unknown) {
      const message =
        caught instanceof Error
          ? caught.message
          : "The Tutti practice track could not be uploaded.";
      onError?.(message);
    } finally {
      setIsUploading(false);
    }
  }

  function onDragEnter(event: DragEvent<HTMLLabelElement>): void {
    if (isUploading) return;
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(true);
  }

  function onDragOver(event: DragEvent<HTMLLabelElement>): void {
    if (isUploading) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "copy";
    setIsDragging(true);
  }

  function onDragLeave(event: DragEvent<HTMLLabelElement>): void {
    if (isUploading) return;
    event.preventDefault();
    event.stopPropagation();
    const relatedTarget = event.relatedTarget;
    if (relatedTarget instanceof Node && event.currentTarget.contains(relatedTarget)) {
      return;
    }
    setIsDragging(false);
  }

  function onDrop(event: DragEvent<HTMLLabelElement>): void {
    if (isUploading) return;
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    const droppedFile = event.dataTransfer.files.item(0);
    if (droppedFile) {
      void handleFile(droppedFile);
    }
  }

  function onFileInputChange(event: ChangeEvent<HTMLInputElement>): void {
    const selectedFile = event.target.files?.item(0);
    if (selectedFile) {
      void handleFile(selectedFile);
    }
    event.target.value = "";
  }

  return (
    <label
      className={`music-table-tutti-dropzone${isDragging ? " is-dragging" : ""}${
        isUploading ? " is-uploading" : ""
      }`}
      title={`Drop audio file or click to upload Tutti track for ${piece.title}`}
      onClick={(event) => {
        event.stopPropagation();
      }}
      onDragEnter={onDragEnter}
      onDragLeave={onDragLeave}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      <input
        accept="audio/*"
        aria-label={`Upload Tutti practice track for ${piece.title}`}
        className="sr-only"
        disabled={isUploading}
        type="file"
        onChange={onFileInputChange}
        onClick={(event) => {
          event.stopPropagation();
        }}
      />
      {isUploading ? (
        <span aria-live="polite" className="music-table-tutti-dropzone__loading">
          <span aria-hidden="true" className="music-table-tutti-dropzone__spinner" />
          <span className="sr-only">Uploading Tutti track…</span>
        </span>
      ) : (
        <span aria-hidden="true" className="music-table-tutti-dropzone__icon">
          <svg
            aria-hidden="true"
            fill="none"
            height="14"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.75"
            viewBox="0 0 16 16"
            width="14"
          >
            <path d="M8 10.5V2M4.5 5.5L8 2l3.5 3.5" />
            <path d="M2.5 10v2.5a1.5 1.5 0 001.5 1.5h8a1.5 1.5 0 001.5-1.5V10" />
          </svg>
        </span>
      )}
    </label>
  );
}
