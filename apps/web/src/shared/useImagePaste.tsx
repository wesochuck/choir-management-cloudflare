import { useRef, useState, type ClipboardEvent, type RefObject } from "react";

function supportsImage(input: HTMLInputElement, type: string) {
  const normalized = type.trim().toLowerCase();
  if (!normalized.startsWith("image/")) return false;
  if (!input.accept.trim()) return true;
  const accepted = input.accept
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
  return accepted.includes("image/*") || accepted.includes(normalized);
}

async function readImage(input: HTMLInputElement) {
  for (const item of await navigator.clipboard.read()) {
    const type = item.types.find((candidate) => supportsImage(input, candidate));
    if (type) {
      const blob = await item.getType(type);
      const extension = type === "image/jpeg" ? "jpg" : type.slice(6);
      return new File([blob], `clipboard.${extension}`, { type });
    }
  }
  return null;
}

// Keep the native filename, form dirty tracking and the picker's validation in sync.
function selectImage(input: HTMLInputElement, file: File) {
  const transfer = new DataTransfer();
  transfer.items.add(file);
  input.files = transfer.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

export function useImagePaste(disabled = false, inputRef?: RefObject<HTMLInputElement | null>) {
  const internalRef = useRef<HTMLInputElement>(null);
  const ref = inputRef ?? internalRef;
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const unavailable = disabled || reading;
  const noImage = "Copy a supported image first, then paste again.";

  function onPaste(event: ClipboardEvent<HTMLElement>) {
    const input = ref.current;
    if (!input || input.matches(":disabled") || unavailable) return;
    const images = Array.from(event.clipboardData.files).filter((file) =>
      file.type.startsWith("image/"),
    );
    if (!images.length) return;
    event.preventDefault();
    const file = images.find((image) => supportsImage(input, image.type));
    setError(file ? "" : noImage);
    if (file) selectImage(input, file);
  }

  async function paste() {
    const input = ref.current;
    if (!input || input.matches(":disabled") || unavailable) return;
    const selection = input.files;
    setReading(true);
    setError("");
    try {
      const file = await readImage(input);
      if (input !== ref.current || input.matches(":disabled") || input.files !== selection) return;
      if (file) selectImage(input, file);
      else setError(noImage);
    } catch {
      setError(
        "Clipboard access unavailable. Focus Paste image and press Ctrl+V or ⌘V, or choose a file.",
      );
    } finally {
      setReading(false);
    }
  }

  return {
    inputProps: {
      ref,
      onPaste,
      onChangeCapture: () => {
        setError("");
      },
    },
    button: (
      <>
        <button
          className="button button--secondary button--small justify-self-start"
          type="button"
          disabled={disabled}
          aria-disabled={unavailable}
          onClick={() => void paste()}
          onPaste={onPaste}
        >
          {reading ? "Reading clipboard…" : "Paste image"}
        </button>
        {error ? (
          <span className="field-help" role="alert">
            {error}
          </span>
        ) : null}
      </>
    ),
  };
}
