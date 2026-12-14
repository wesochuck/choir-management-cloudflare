import { escapeEmailHtml } from "./emailPresentation";

export const MAX_INBOUND_SUBJECT_LENGTH = 300;
export const MAX_INBOUND_BODY_LENGTH = 100_000;

const STRIP_WITH_CONTENT_TAGS = [
  "script",
  "style",
  "head",
  "title",
  "iframe",
  "object",
  "embed",
  "form",
  "input",
  "button",
  "select",
  "textarea",
  "svg",
  "math",
  "noscript",
  "template",
];

const ALLOWED_TAGS = new Set([
  "a",
  "b",
  "blockquote",
  "br",
  "code",
  "div",
  "em",
  "h1",
  "h2",
  "h3",
  "h4",
  "hr",
  "i",
  "li",
  "ol",
  "p",
  "pre",
  "s",
  "span",
  "strong",
  "table",
  "tbody",
  "td",
  "th",
  "thead",
  "tr",
  "u",
  "ul",
]);

const VOID_TAGS = new Set(["br", "hr"]);

function isSafeLinkHref(rawHref: string): boolean {
  const trimmed = rawHref.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === "http:" || parsed.protocol === "https:" || parsed.protocol === "mailto:"
    );
  } catch {
    return false;
  }
}

function decodeBasicEntities(value: string): string {
  return value
    .replaceAll("&nbsp;", " ")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&#x27;", "'");
}

function extractAttribute(attributes: string, name: string): string | null {
  const pattern = new RegExp(
    `\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>` + "`" + `]+))`,
    "i",
  );
  const match = pattern.exec(attributes);
  if (!match) return null;
  return decodeBasicEntities(match[1] ?? match[2] ?? match[3] ?? "").trim();
}

function sanitizeTagAttributes(tagName: string, rawAttributes: string): string {
  if (tagName === "a") {
    const href = extractAttribute(rawAttributes, "href");
    if (!href || !isSafeLinkHref(href)) return "";
    return ` href="${escapeEmailHtml(href)}" rel="noopener noreferrer" style="color:#1b4d3e;font-weight:700;text-decoration:underline;"`;
  }
  if (tagName === "td" || tagName === "th") {
    const parts: string[] = [];
    const colspan = extractAttribute(rawAttributes, "colspan");
    if (colspan && /^[1-9][0-9]?$/.test(colspan)) parts.push(` colspan="${colspan}"`);
    const rowspan = extractAttribute(rawAttributes, "rowspan");
    if (rowspan && /^[1-9][0-9]?$/.test(rowspan)) parts.push(` rowspan="${rowspan}"`);
    return parts.join("");
  }
  return "";
}

/**
 * Strictly sanitize inbound email HTML using a deterministic tag/attribute allowlist.
 * Removes scripts, styles, forms, iframes, SVGs, event handlers, unsafe URLs, and cid: images.
 */
export function sanitizeInboundHtml(rawHtml: string): string {
  let working = rawHtml.slice(0, MAX_INBOUND_BODY_LENGTH * 2);
  // Remove HTML comments first.
  working = working.replace(/<!--[\s\S]*?-->/g, "");
  // Remove dangerous elements together with their inner content.
  for (const tag of STRIP_WITH_CONTENT_TAGS) {
    const paired = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, "gi");
    const selfClosing = new RegExp(`<${tag}\\b[^>]*\\/?>`, "gi");
    working = working.replace(paired, "").replace(selfClosing, "");
  }

  // Filter every remaining tag against ALLOWED_TAGS.
  const sanitized = working.replace(
    /<(\/?)([a-z][a-z0-9-]*)([^>]*)>/gi,
    (_full, closingSlash: string, rawTagName: string, rawAttributes: string) => {
      const tagName = rawTagName.toLowerCase();
      if (!ALLOWED_TAGS.has(tagName)) return "";
      if (closingSlash === "/") {
        return VOID_TAGS.has(tagName) ? "" : `</${tagName}>`;
      }
      if (VOID_TAGS.has(tagName)) {
        return `<${tagName} />`;
      }
      const attrs = sanitizeTagAttributes(tagName, rawAttributes);
      return `<${tagName}${attrs}>`;
    },
  );

  return sanitized.trim().slice(0, MAX_INBOUND_BODY_LENGTH);
}

/**
 * Convert plain-text inbound email body to safe HTML paragraphs with auto-linked URLs.
 */
export function plainTextToSafeEmailHtml(rawText: string): string {
  const normalized = rawText.replace(/\r\n?/g, "\n").trim().slice(0, MAX_INBOUND_BODY_LENGTH);
  if (!normalized) return "";
  const paragraphs = normalized.split(/\n{2,}/);
  return paragraphs
    .map((paragraph) => {
      const escaped = escapeEmailHtml(paragraph.trim()).replace(
        /\b(https?:\/\/[^\s<>"']+)/g,
        (url) =>
          `<a href="${url}" rel="noopener noreferrer" style="color:#1b4d3e;font-weight:700;text-decoration:underline;">${url}</a>`,
      );
      return `<p style="color:#30343b;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:22px;margin:0 0 12px;">${escaped.replaceAll("\n", "<br />")}</p>`;
    })
    .join("\n");
}

function htmlToPlainText(sanitizedHtml: string): string {
  return decodeBasicEntities(
    sanitizedHtml
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(?:p|div|li|h[1-4]|blockquote|tr)>/gi, "\n\n")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_INBOUND_BODY_LENGTH);
}

export interface SanitizedInboundContent {
  readonly contentMarkdown: string;
  readonly sanitizedHtml: string;
  readonly subject: string;
}

export function sanitizeInboundEmailContent(input: {
  readonly html?: string | undefined;
  readonly subject?: string | undefined;
  readonly text?: string | undefined;
}): SanitizedInboundContent {
  const rawSubject = (input.subject ?? "").replace(/[\r\n\s]+/g, " ").trim();
  const subject =
    rawSubject.length > 0 ? rawSubject.slice(0, MAX_INBOUND_SUBJECT_LENGTH) : "(No subject)";

  const cleanedHtml = input.html ? sanitizeInboundHtml(input.html) : "";
  const cleanedText = (input.text ?? "")
    .replace(/\r\n?/g, "\n")
    .trim()
    .slice(0, MAX_INBOUND_BODY_LENGTH);

  const sanitizedHtml =
    cleanedHtml.length > 0 ? cleanedHtml : plainTextToSafeEmailHtml(cleanedText);
  const contentMarkdown = cleanedText.length > 0 ? cleanedText : htmlToPlainText(cleanedHtml);

  return {
    contentMarkdown,
    sanitizedHtml,
    subject,
  };
}
