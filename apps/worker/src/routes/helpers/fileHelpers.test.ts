import { describe, expect, it } from "vitest";

import {
  ALLOWED_ARTWORK_MIME_TYPES,
  ALLOWED_PUBLIC_LOGO_MIME_TYPES,
  privateFileDownloadResponse,
  sniffArtworkMimeType,
  sniffPublicLogoMimeType,
} from "./fileHelpers";

describe("fileHelpers artwork sniffing", () => {
  it("allows only pdf, png, and jpeg in ALLOWED_ARTWORK_MIME_TYPES", () => {
    expect(ALLOWED_ARTWORK_MIME_TYPES.has("application/pdf")).toBe(true);
    expect(ALLOWED_ARTWORK_MIME_TYPES.has("image/png")).toBe(true);
    expect(ALLOWED_ARTWORK_MIME_TYPES.has("image/jpeg")).toBe(true);
    expect(ALLOWED_ARTWORK_MIME_TYPES.has("image/svg+xml")).toBe(false);
    expect(ALLOWED_ARTWORK_MIME_TYPES.has("text/html")).toBe(false);
    expect(ALLOWED_ARTWORK_MIME_TYPES.has("image/gif")).toBe(false);
  });

  it("identifies PDF magic bytes (%PDF-)", () => {
    const bytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
    expect(sniffArtworkMimeType(bytes)).toBe("application/pdf");
  });

  it("identifies PNG magic bytes (89 50 4E 47 0D 0A 1A 0A)", () => {
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    expect(sniffArtworkMimeType(bytes)).toBe("image/png");
  });

  it("identifies JPEG SOI magic bytes (FF D8 FF)", () => {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    expect(sniffArtworkMimeType(bytes)).toBe("image/jpeg");
  });

  it("rejects unknown or invalid byte sequences", () => {
    const htmlBytes = new TextEncoder().encode("<!DOCTYPE html><html>");
    expect(sniffArtworkMimeType(htmlBytes)).toBeNull();

    const svgBytes = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'>");
    expect(sniffArtworkMimeType(svgBytes)).toBeNull();

    const emptyBytes = new Uint8Array([]);
    expect(sniffArtworkMimeType(emptyBytes)).toBeNull();
  });

  it("allows only PNG, JPEG, and WebP for public logos and rejects HTML, SVG, and PDF (SEC-08)", () => {
    expect(ALLOWED_PUBLIC_LOGO_MIME_TYPES.has("image/png")).toBe(true);
    expect(ALLOWED_PUBLIC_LOGO_MIME_TYPES.has("image/jpeg")).toBe(true);
    expect(ALLOWED_PUBLIC_LOGO_MIME_TYPES.has("image/webp")).toBe(true);
    expect(ALLOWED_PUBLIC_LOGO_MIME_TYPES.has("image/svg+xml")).toBe(false);
    expect(ALLOWED_PUBLIC_LOGO_MIME_TYPES.has("text/html")).toBe(false);

    expect(
      sniffPublicLogoMimeType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    ).toBe("image/png");
    expect(sniffPublicLogoMimeType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(
      sniffPublicLogoMimeType(
        new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]),
      ),
    ).toBe("image/webp");
    expect(
      sniffPublicLogoMimeType(new TextEncoder().encode("<!doctype html><script>alert(1)</script>")),
    ).toBeNull();
    expect(
      sniffPublicLogoMimeType(
        new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>"),
      ),
    ).toBeNull();
    expect(sniffPublicLogoMimeType(new TextEncoder().encode("%PDF-1.4"))).toBeNull();
  });
});

describe("privateFileDownloadResponse", () => {
  it("sets both ASCII filename and RFC 5987 filename* on Content-Disposition", () => {
    const response = privateFileDownloadResponse({
      metadata: {
        contentType: "audio/mpeg",
        fileName: "amazing-grace-soprano-1.mp3",
        sizeBytes: 5,
      },
      object: {
        body: new ReadableStream<Uint8Array>(),
        httpEtag: '"etag-1"',
        version: "v1",
      },
      range: null,
    });
    expect(response.headers.get("content-disposition")).toBe(
      `inline; filename="amazing-grace-soprano-1.mp3"; filename*=UTF-8''amazing-grace-soprano-1.mp3`,
    );
  });
});
