import { z } from "zod";

import type { readPrivateOrganizationFile } from "../../storage/privateFiles";
import {
  MAX_PRIVATE_FILE_BYTES,
  privateFileContentTypeSchema,
  privateFileNameSchema,
} from "../../storage/privateFiles";

export function decodePrivateFileName(value: string | undefined): string | null {
  if (!value) {
    return null;
  }
  try {
    const parsed = privateFileNameSchema.safeParse(decodeURIComponent(value));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function parsePrivateFileUploadHeaders(headers: Headers): {
  readonly contentType: string;
  readonly fileName: string;
  readonly sizeBytes: number;
} | null {
  const fileName = decodePrivateFileName(headers.get("x-file-name") ?? undefined);
  const contentType = privateFileContentTypeSchema.safeParse(
    headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase(),
  );
  const declaredSize = z.coerce
    .number()
    .int()
    .positive()
    .max(MAX_PRIVATE_FILE_BYTES)
    .safeParse(headers.get("content-length"));
  return fileName && contentType.success && declaredSize.success
    ? { contentType: contentType.data, fileName, sizeBytes: declaredSize.data }
    : null;
}

export type PrivateFileReadResult = NonNullable<
  Awaited<ReturnType<typeof readPrivateOrganizationFile>>
>;

export interface PrivateFileDownloadInput {
  readonly metadata: Pick<
    PrivateFileReadResult["metadata"],
    "contentType" | "fileName" | "sizeBytes"
  >;
  readonly object: Pick<PrivateFileReadResult["object"], "body" | "httpEtag" | "version">;
  readonly range: PrivateFileReadResult["range"];
}

export function privateFileDownloadResponse(file: PrivateFileDownloadInput): Response {
  const disposition = file.metadata.contentType.startsWith("audio/") ? "inline" : "attachment";
  const safeAsciiName =
    file.metadata.fileName.replace(/[^a-zA-Z0-9._ -]/g, "_").trim() || "download";
  const headers = new Headers({
    "accept-ranges": "bytes",
    "content-disposition": `${disposition}; filename="${safeAsciiName}"; filename*=UTF-8''${encodeURIComponent(file.metadata.fileName)}`,
    "content-length": String(file.range?.length ?? file.metadata.sizeBytes),
    "content-type": file.metadata.contentType,
    etag: file.object.httpEtag,
    "x-audio-content-version": file.object.version,
  });
  if (file.range) {
    const end = file.range.offset + file.range.length - 1;
    headers.set(
      "content-range",
      `bytes ${String(file.range.offset)}-${String(end)}/${String(file.metadata.sizeBytes)}`,
    );
  }
  return new Response(file.object.body, { headers, status: file.range ? 206 : 200 });
}

export const ALLOWED_ARTWORK_MIME_TYPES = new Set(["application/pdf", "image/png", "image/jpeg"]);
export const MAX_PUBLIC_LOGO_BYTES = 5 * 1024 * 1024;
export const ALLOWED_PUBLIC_LOGO_MIME_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
export type VerifiedPublicLogoMimeType = "image/jpeg" | "image/png" | "image/webp";

const PDF_HEADER = [0x25, 0x50, 0x44, 0x46] as const;
const PNG_HEADER = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const JPEG_HEADER = [0xff, 0xd8, 0xff] as const;
const RIFF_HEADER = [0x52, 0x49, 0x46, 0x46] as const;
const WEBP_BRAND = [0x57, 0x45, 0x42, 0x50] as const;

function matchesHeader(bytes: Uint8Array, header: readonly number[], offset = 0): boolean {
  if (bytes.length < offset + header.length) return false;
  for (let i = 0; i < header.length; i++) {
    if (bytes[offset + i] !== header[i]) return false;
  }
  return true;
}

export function sniffArtworkMimeType(
  bytes: Uint8Array,
): "application/pdf" | "image/png" | "image/jpeg" | null {
  if (matchesHeader(bytes, PDF_HEADER)) return "application/pdf";
  if (matchesHeader(bytes, PNG_HEADER)) return "image/png";
  if (matchesHeader(bytes, JPEG_HEADER)) return "image/jpeg";
  return null;
}

export function sniffPublicLogoMimeType(bytes: Uint8Array): VerifiedPublicLogoMimeType | null {
  if (matchesHeader(bytes, PNG_HEADER)) return "image/png";
  if (matchesHeader(bytes, JPEG_HEADER)) return "image/jpeg";
  if (matchesHeader(bytes, RIFF_HEADER, 0) && matchesHeader(bytes, WEBP_BRAND, 8)) {
    return "image/webp";
  }
  return null;
}

export function isVerifiedPublicLogoMimeType(
  value: string | null | undefined,
): value is VerifiedPublicLogoMimeType {
  return value === "image/png" || value === "image/jpeg" || value === "image/webp";
}
