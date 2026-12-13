import type jsQR from "jsqr";
import { useEffect, useEffectEvent, useRef } from "react";
import { importWithRetry } from "../offline/chunkRecovery";

function readFrame(video: HTMLVideoElement, canvas: HTMLCanvasElement, decode: typeof jsQR) {
  if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
  // Match object-fit: cover. Only decode the visible center, with room around the guide.
  const scale = Math.max(
    video.clientWidth / video.videoWidth,
    video.clientHeight / video.videoHeight,
  );
  if (!scale) return;
  const side = Math.floor((0.85 * Math.min(video.clientWidth, video.clientHeight)) / scale);
  if (!side) return;
  if (canvas.width !== side) {
    canvas.width = side;
    canvas.height = side;
  }
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return;
  context.drawImage(
    video,
    (video.videoWidth - side) / 2,
    (video.videoHeight - side) / 2,
    side,
    side,
    0,
    0,
    side,
    side,
  );
  const frame = context.getImageData(0, 0, canvas.width, canvas.height);
  return decode(frame.data, frame.width, frame.height)?.data;
}

export function TicketCamera({
  paused,
  onRead,
  onError,
}: {
  readonly paused: boolean;
  readonly onRead: (value: string) => void;
  readonly onError: (message: string) => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const report = useEffectEvent(onError);
  const capture = useEffectEvent(
    (video: HTMLVideoElement, canvas: HTMLCanvasElement, decode: typeof jsQR) => {
      if (paused) return;
      const code = readFrame(video, canvas, decode);
      if (code) onRead(code);
    },
  );
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    const canvas = document.createElement("canvas");
    const controller = new AbortController();
    const closed = () => controller.signal.aborted;
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    function release() {
      controller.abort();
      clearInterval(timer);
      stream?.getTracks().forEach((track) => {
        track.stop();
      });
    }
    async function start(element: HTMLVideoElement) {
      const media = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: "environment" },
          height: { ideal: 720 },
          width: { ideal: 1280 },
        },
      });
      if (closed()) {
        media.getTracks().forEach((track) => {
          track.stop();
        });
        return;
      }
      stream = media;
      const metadata = new Promise<void>((resolve, reject) => {
        element.addEventListener(
          "loadedmetadata",
          () => {
            resolve();
          },
          { once: true, signal: controller.signal },
        );
        element.addEventListener(
          "error",
          () => {
            reject(new Error("Camera metadata unavailable"));
          },
          { once: true, signal: controller.signal },
        );
      });
      element.srcObject = media;
      const [{ default: decode }] = await Promise.all([
        importWithRetry(() => import("jsqr")),
        metadata,
      ]);
      if (closed()) return;
      await element.play();
      if (closed()) return;
      timer = setInterval(() => {
        capture(element, canvas, decode);
      }, 150);
    }
    void start(video).catch(() => {
      if (closed()) return;
      release();
      report("Camera unavailable. Allow camera access and try again, or use Manual entry.");
    });
    return () => {
      release();
      video.srcObject = null;
    };
  }, []);
  return (
    <div className="ticket-scanner__video" hidden={paused}>
      <video muted playsInline ref={ref} aria-label="Ticket camera" />
      <span aria-hidden="true" />
      <p>Center one QR code in the frame</p>
    </div>
  );
}
