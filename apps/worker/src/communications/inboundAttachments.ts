export const MAX_INBOUND_RAW_EMAIL_BYTES = 22 * 1024 * 1024;
export const MAX_INBOUND_ATTACHMENTS = 10;
export const MAX_INBOUND_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_INBOUND_TOTAL_ATTACHMENT_BYTES = 15 * 1024 * 1024;

const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "text/plain",
  "text/csv",
  "text/calendar",
  "application/rtf",
  "text/rtf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "audio/mpeg",
  "audio/mp4",
  "audio/x-m4a",
  "audio/wav",
  "audio/x-wav",
  "audio/ogg",
  "audio/aac",
]);

const ALLOWED_EXTENSIONS = new Set([
  ".pdf",
  ".txt",
  ".csv",
  ".ics",
  ".rtf",
  ".doc",
  ".docx",
  ".xls",
  ".xlsx",
  ".ppt",
  ".pptx",
  ".jpg",
  ".jpeg",
  ".png",
  ".gif",
  ".webp",
  ".mp3",
  ".m4a",
  ".wav",
  ".ogg",
  ".aac",
]);

const BLOCKED_EXTENSIONS = new Set([
  ".exe",
  ".bat",
  ".cmd",
  ".com",
  ".sh",
  ".js",
  ".mjs",
  ".cjs",
  ".ts",
  ".html",
  ".htm",
  ".svg",
  ".xml",
  ".zip",
  ".rar",
  ".7z",
  ".tar",
  ".gz",
  ".iso",
  ".dmg",
  ".msi",
  ".scr",
  ".ps1",
  ".vbs",
  ".jar",
  ".apk",
]);

export interface ParsedMimeAttachmentLike {
  readonly content: ArrayBuffer | Uint8Array | string;
  readonly contentId?: string | undefined;
  readonly disposition?: string | null | undefined;
  readonly filename?: string | null | undefined;
  readonly mimeType: string;
}

export interface ValidatedInboundAttachment {
  readonly content: Uint8Array;
  readonly contentType: string;
  readonly filename: string;
  readonly id: string;
  readonly sizeBytes: number;
}

export type ValidateInboundAttachmentsResult =
  | { readonly attachments: readonly ValidatedInboundAttachment[]; readonly ok: true }
  | { readonly ok: false; readonly reason: string };

function stripControlChars(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 32 && code !== 127) out += value[i] ?? "";
  }
  return out;
}

function sanitizeAttachmentFilename(raw: string | null | undefined, index: number): string {
  const base = stripControlChars((raw ?? "").replace(/[/\\]/g, "_")).trim();
  if (!base) return `attachment-${String(index + 1)}`;
  if (base.length <= 255) return base;
  const extension = fileExtensionOf(base);
  if (extension && extension.length < 255) {
    return `${base.slice(0, 255 - extension.length)}${extension}`;
  }
  return base.slice(0, 255);
}

function fileExtensionOf(filename: string): string {
  const dot = filename.lastIndexOf(".");
  if (dot <= 0 || dot === filename.length - 1) return "";
  return filename.slice(dot).toLowerCase();
}

function toUint8Array(content: ArrayBuffer | Uint8Array | string): Uint8Array {
  if (content instanceof Uint8Array) return content;
  if (content instanceof ArrayBuffer) return new Uint8Array(content);
  return new TextEncoder().encode(content);
}

function validateSingleAttachment(
  item: ParsedMimeAttachmentLike,
  index: number,
):
  | { readonly attachment: ValidatedInboundAttachment | null; readonly ok: true }
  | { readonly ok: false; readonly reason: string } {
  const filename = sanitizeAttachmentFilename(item.filename, index);
  const mimeType = item.mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
  const extension = fileExtensionOf(filename);

  if (BLOCKED_EXTENSIONS.has(extension)) {
    return {
      ok: false,
      reason: `Attachment "${filename}" uses a blocked file type (${extension}).`,
    };
  }
  const mimeAllowed = ALLOWED_MIME_TYPES.has(mimeType);
  const extAllowed = extension.length > 0 && ALLOWED_EXTENSIONS.has(extension);
  if (!mimeAllowed && !(mimeType === "application/octet-stream" && extAllowed)) {
    return {
      ok: false,
      reason: `Attachment "${filename}" (${mimeType || "unknown type"}) is not a supported file type. Allowed types: PDF, Office documents, images, audio, text, CSV, and calendar files.`,
    };
  }

  const bytes = toUint8Array(item.content);
  if (bytes.byteLength === 0) return { attachment: null, ok: true };
  if (bytes.byteLength > MAX_INBOUND_ATTACHMENT_BYTES) {
    return {
      ok: false,
      reason: `Attachment "${filename}" exceeds the 10 MB per-file limit.`,
    };
  }

  return {
    attachment: {
      content: bytes,
      contentType: mimeAllowed ? mimeType : "application/octet-stream",
      filename,
      id: crypto.randomUUID(),
      sizeBytes: bytes.byteLength,
    },
    ok: true,
  };
}

export function validateInboundAttachments(
  rawAttachments: readonly ParsedMimeAttachmentLike[],
): ValidateInboundAttachmentsResult {
  const candidates = rawAttachments.filter(
    (item) => item.disposition !== "inline" && !(item.contentId && !item.filename),
  );
  if (candidates.length > MAX_INBOUND_ATTACHMENTS) {
    return {
      ok: false,
      reason: `Too many attachments (${String(candidates.length)}). Send at most ${String(MAX_INBOUND_ATTACHMENTS)} files per email.`,
    };
  }

  const validated: ValidatedInboundAttachment[] = [];
  let totalBytes = 0;

  for (let index = 0; index < candidates.length; index += 1) {
    const item = candidates[index];
    if (!item) continue;
    const checked = validateSingleAttachment(item, index);
    if (!checked.ok) return checked;
    if (!checked.attachment) continue;
    totalBytes += checked.attachment.sizeBytes;
    if (totalBytes > MAX_INBOUND_TOTAL_ATTACHMENT_BYTES) {
      return {
        ok: false,
        reason: "Total attachment size exceeds the 15 MB limit per email.",
      };
    }
    validated.push(checked.attachment);
  }

  return { attachments: validated, ok: true };
}

export function inboundAttachmentR2Prefix(organizationId: string): string {
  return `org/${organizationId}/inbound-attachments/`;
}

export function inboundAttachmentR2Key(
  organizationId: string,
  messageId: string,
  attachmentId: string,
): string {
  return `${inboundAttachmentR2Prefix(organizationId)}${messageId}/${attachmentId}`;
}

export interface StoredInboundAttachmentRecord {
  readonly contentType: string;
  readonly filename: string;
  readonly id: string;
  readonly r2Key: string;
  readonly sizeBytes: number;
}

export async function uploadInboundAttachments(
  bucket: R2Bucket,
  organizationId: string,
  messageId: string,
  attachments: readonly ValidatedInboundAttachment[],
): Promise<readonly StoredInboundAttachmentRecord[]> {
  const uploaded: StoredInboundAttachmentRecord[] = [];
  try {
    for (const attachment of attachments) {
      const r2Key = inboundAttachmentR2Key(organizationId, messageId, attachment.id);
      await bucket.put(r2Key, attachment.content, {
        customMetadata: {
          messageId,
          organizationId,
        },
        httpMetadata: {
          contentType: attachment.contentType,
        },
      });
      uploaded.push({
        contentType: attachment.contentType,
        filename: attachment.filename,
        id: attachment.id,
        r2Key,
        sizeBytes: attachment.sizeBytes,
      });
    }
    return uploaded;
  } catch (error: unknown) {
    await deleteInboundAttachments(
      bucket,
      organizationId,
      uploaded.map((item) => item.r2Key),
    ).catch(() => undefined);
    throw error;
  }
}

export async function readInboundAttachmentsForDelivery(
  bucket: R2Bucket,
  organizationId: string,
  records: readonly Pick<StoredInboundAttachmentRecord, "contentType" | "filename" | "r2Key">[],
): Promise<
  readonly {
    readonly content: Uint8Array<ArrayBuffer>;
    readonly disposition: "attachment";
    readonly filename: string;
    readonly type: string;
  }[]
> {
  const requiredPrefix = inboundAttachmentR2Prefix(organizationId);
  const results: {
    readonly content: Uint8Array<ArrayBuffer>;
    readonly disposition: "attachment";
    readonly filename: string;
    readonly type: string;
  }[] = [];

  for (const record of records) {
    if (!record.r2Key.startsWith(requiredPrefix)) {
      throw new Error("Inbound attachment R2 key violates Organization isolation boundary.");
    }
    const object = await bucket.get(record.r2Key);
    if (!object) continue;
    const buffer = await object.arrayBuffer();
    results.push({
      content: new Uint8Array(buffer),
      disposition: "attachment",
      filename: record.filename,
      type: record.contentType,
    });
  }
  return results;
}

export async function deleteInboundAttachments(
  bucket: R2Bucket,
  organizationId: string,
  r2Keys: readonly string[],
): Promise<void> {
  const requiredPrefix = inboundAttachmentR2Prefix(organizationId);
  for (const key of r2Keys) {
    if (!key.startsWith(requiredPrefix)) {
      throw new Error("Refused to delete R2 key outside Organization inbound-attachments scope.");
    }
    await bucket.delete(key);
  }
}
