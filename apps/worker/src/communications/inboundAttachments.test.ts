import { describe, expect, it } from "vitest";
import {
  MAX_INBOUND_ATTACHMENT_BYTES,
  MAX_INBOUND_ATTACHMENTS,
  inboundAttachmentR2Key,
  validateInboundAttachments,
} from "./inboundAttachments";

describe("inboundAttachments", () => {
  it("allows safe PDF and audio attachments and ignores inline CID signature images", () => {
    const result = validateInboundAttachments([
      {
        content: new Uint8Array([1, 2, 3, 4]),
        contentId: "sig-logo@mail",
        disposition: "inline",
        filename: "logo.png",
        mimeType: "image/png",
      },
      {
        content: new Uint8Array([37, 80, 68, 70]),
        disposition: "attachment",
        filename: "Winter Score.pdf",
        mimeType: "application/pdf",
      },
      {
        content: new Uint8Array([73, 68, 51]),
        disposition: "attachment",
        filename: "soprano-part.mp3",
        mimeType: "audio/mpeg",
      },
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.attachments).toHaveLength(2);
    expect(result.attachments.map((a) => a.filename)).toEqual([
      "Winter Score.pdf",
      "soprano-part.mp3",
    ]);
  });

  it("rejects blocked extensions, unsupported MIME types, oversized files, and excess count", () => {
    expect(
      validateInboundAttachments([
        {
          content: new Uint8Array([1, 2, 3]),
          disposition: "attachment",
          filename: "payload.html",
          mimeType: "text/html",
        },
      ]).ok,
    ).toBe(false);

    expect(
      validateInboundAttachments([
        {
          content: new Uint8Array([1, 2, 3]),
          disposition: "attachment",
          filename: "archive.zip",
          mimeType: "application/zip",
        },
      ]).ok,
    ).toBe(false);

    expect(
      validateInboundAttachments([
        {
          content: new Uint8Array(MAX_INBOUND_ATTACHMENT_BYTES + 1),
          disposition: "attachment",
          filename: "huge.pdf",
          mimeType: "application/pdf",
        },
      ]).ok,
    ).toBe(false);

    const tooMany = Array.from({ length: MAX_INBOUND_ATTACHMENTS + 1 }, (_, i) => ({
      content: new Uint8Array([1]),
      disposition: "attachment" as const,
      filename: `file-${String(i)}.pdf`,
      mimeType: "application/pdf",
    }));
    expect(validateInboundAttachments(tooMany).ok).toBe(false);
  });

  it("builds strictly Organization-scoped R2 keys", () => {
    expect(inboundAttachmentR2Key("org-123", "msg-456", "att-789")).toBe(
      "org/org-123/inbound-attachments/msg-456/att-789",
    );
  });
});
