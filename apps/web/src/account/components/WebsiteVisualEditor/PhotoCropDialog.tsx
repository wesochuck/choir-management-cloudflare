import { coverImageOverflow, shiftCoverImagePosition } from "@choir/domain";
import type { WebsiteImageCrop } from "@choir/contracts";
import { Dialog, DialogClose } from "@choir/ui";
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

interface PhotoCropDialogProps {
  readonly open: boolean;
  readonly imageUrl: string;
  readonly crop: WebsiteImageCrop;
  readonly title?: string;
  readonly desktopAspectRatio?: string;
  readonly mobileAspectRatio?: string;
  readonly stageMaxWidth?: string | undefined;
  readonly naturalAspect?: boolean;
  readonly onApply: (next: WebsiteImageCrop) => void;
  readonly onClose: () => void;
}

function computeCropStageStyle(options: {
  readonly viewport: "desktop" | "mobile";
  readonly naturalAspect: boolean;
  readonly imageUrl: string;
  readonly size: { readonly width: number; readonly height: number; readonly src: string };
  readonly desktopAspectRatio: string;
  readonly mobileAspectRatio: string;
  readonly stageMaxWidth: string | undefined;
}): { aspectRatio: string; maxWidth?: string } {
  const {
    viewport,
    naturalAspect,
    imageUrl,
    size,
    desktopAspectRatio,
    mobileAspectRatio,
    stageMaxWidth,
  } = options;
  const hasNatural = naturalAspect && size.src === imageUrl && size.width > 0 && size.height > 0;
  const aspectRatio = hasNatural
    ? `${String(size.width)} / ${String(size.height)}`
    : viewport === "mobile"
      ? mobileAspectRatio
      : desktopAspectRatio;
  if (viewport !== "desktop") return { aspectRatio };
  const ratio = hasNatural ? size.width / size.height : null;
  const naturalMaxWidth =
    ratio !== null && ratio < 1.2 ? "20rem" : ratio !== null && ratio < 1.5 ? "24rem" : undefined;
  const maxWidth = naturalMaxWidth ?? stageMaxWidth;
  return maxWidth ? { aspectRatio, maxWidth } : { aspectRatio };
}

export function PhotoCropDialog({
  open,
  imageUrl,
  crop,
  title = "Crop and reposition photo",
  desktopAspectRatio = "1152 / 416",
  mobileAspectRatio = "16 / 10",
  stageMaxWidth,
  naturalAspect = false,
  onApply,
  onClose,
}: PhotoCropDialogProps) {
  const [viewport, setViewport] = useState<"desktop" | "mobile">("desktop");
  const [draft, setDraft] = useState<{ x: number; y: number; zoom: number }>({
    x: crop.x,
    y: crop.y,
    zoom: crop.zoom ?? 1,
  });
  const [size, setSize] = useState({ width: 0, height: 0, src: "" });
  const drag = useRef<{
    pointerId: number;
    start: { x: number; y: number };
    client: { x: number; y: number };
    overflow: { x: number; y: number };
  } | null>(null);

  const dirty = draft.x !== crop.x || draft.y !== crop.y || draft.zoom !== (crop.zoom ?? 1);

  function startDrag(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || size.src !== imageUrl) return;
    const box = event.currentTarget.getBoundingClientRect();
    const baseOverflow = coverImageOverflow(size.width, size.height, box.width, box.height);
    const zoomExtra = Math.max(0, draft.zoom - 1);
    drag.current = {
      pointerId: event.pointerId,
      start: { x: draft.x, y: draft.y },
      client: { x: event.clientX, y: event.clientY },
      overflow: {
        x: baseOverflow.x + box.width * zoomExtra,
        y: baseOverflow.y + box.height * zoomExtra,
      },
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveDrag(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    if (current?.pointerId !== event.pointerId) return;
    const nextPos = shiftCoverImagePosition(
      current.start,
      { x: event.clientX - current.client.x, y: event.clientY - current.client.y },
      current.overflow,
    );
    setDraft((prev) => ({ ...prev, x: nextPos.x, y: nextPos.y }));
  }

  function moveKey(event: KeyboardEvent<HTMLButtonElement>) {
    const delta: Readonly<Record<string, { x: number; y: number }>> = {
      ArrowLeft: { x: -1, y: 0 },
      ArrowRight: { x: 1, y: 0 },
      ArrowUp: { x: 0, y: -1 },
      ArrowDown: { x: 0, y: 1 },
    };
    const offset = delta[event.key];
    if (!offset) return;
    event.preventDefault();
    const step = event.shiftKey ? 10 : 2;
    setDraft((prev) => ({
      ...prev,
      x: Math.min(100, Math.max(0, prev.x + offset.x * step)),
      y: Math.min(100, Math.max(0, prev.y + offset.y * step)),
    }));
  }

  const focal = `${String(draft.x)}% ${String(draft.y)}%`;
  const stageStyle = computeCropStageStyle({
    viewport,
    naturalAspect,
    imageUrl,
    size,
    desktopAspectRatio,
    mobileAspectRatio,
    stageMaxWidth,
  });

  return (
    <Dialog
      dirty={dirty}
      footer={
        <>
          <DialogClose asChild>
            <button className="button button--secondary" type="button">
              Cancel
            </button>
          </DialogClose>
          <button
            className="button button--primary"
            onClick={() => {
              onApply({
                x: Math.round(draft.x * 10) / 10,
                y: Math.round(draft.y * 10) / 10,
                ...(draft.zoom > 1 ? { zoom: Math.round(draft.zoom * 100) / 100 } : {}),
              });
              onClose();
            }}
            type="button"
          >
            Apply crop
          </button>
        </>
      }
      onClose={onClose}
      open={open}
      title={title}
    >
      <div className="form-stack">
        <div className="segmented-control" role="group" aria-label="Crop preview size">
          {(["desktop", "mobile"] as const).map((device) => (
            <button
              aria-pressed={viewport === device}
              className={`button button--sm ${viewport === device ? "button--primary" : "button--secondary"}`}
              key={device}
              onClick={() => {
                setViewport(device);
              }}
              type="button"
            >
              {device === "desktop" ? "Desktop preview" : "Mobile preview"}
            </button>
          ))}
        </div>
        <button
          aria-describedby="photo-crop-instructions"
          aria-label="Drag to reposition photo"
          className={`website-crop-stage website-crop-stage--${viewport}`}
          onKeyDown={moveKey}
          onLostPointerCapture={() => {
            drag.current = null;
          }}
          onPointerCancel={() => {
            drag.current = null;
          }}
          onPointerDown={startDrag}
          onPointerMove={moveDrag}
          onPointerUp={(event) => {
            drag.current = null;
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
              event.currentTarget.releasePointerCapture(event.pointerId);
            }
          }}
          style={stageStyle}
          type="button"
        >
          <img
            alt=""
            draggable={false}
            onLoad={(event) => {
              setSize({
                width: event.currentTarget.naturalWidth,
                height: event.currentTarget.naturalHeight,
                src: imageUrl,
              });
            }}
            src={imageUrl}
            style={{
              objectPosition: focal,
              transform: `scale(${String(draft.zoom)})`,
              transformOrigin: focal,
            }}
          />
          <span className="website-crop-stage__hint">Drag or use arrow keys</span>
        </button>
        <p className="field-help" id="photo-crop-instructions">
          {naturalAspect && draft.zoom === 1
            ? "This layout shows your full photo uncropped at 100%. Increase Zoom to crop and reposition."
            : "The original photo is always preserved so you can adjust the framing later."}
        </p>
        <label className="field">
          <span>Zoom: {Math.round(draft.zoom * 100)}%</span>
          <input
            max={3}
            min={1}
            onChange={(event) => {
              setDraft((prev) => ({ ...prev, zoom: Number(event.target.value) }));
            }}
            step={0.05}
            type="range"
            value={draft.zoom}
          />
        </label>
        <div className="form-grid">
          <label className="field">
            <span>Horizontal position: {Math.round(draft.x)}%</span>
            <input
              max={100}
              min={0}
              onChange={(event) => {
                setDraft((prev) => ({ ...prev, x: Number(event.target.value) }));
              }}
              type="range"
              value={draft.x}
            />
          </label>
          <label className="field">
            <span>Vertical position: {Math.round(draft.y)}%</span>
            <input
              max={100}
              min={0}
              onChange={(event) => {
                setDraft((prev) => ({ ...prev, y: Number(event.target.value) }));
              }}
              type="range"
              value={draft.y}
            />
          </label>
        </div>
        <div>
          <button
            className="button button--secondary button--sm"
            onClick={() => {
              setDraft({ x: 50, y: 50, zoom: 1 });
            }}
            type="button"
          >
            Reset framing
          </button>
        </div>
      </div>
    </Dialog>
  );
}
