import sanitizeHtml from "sanitize-html";

import { escapeEmailHtml } from "./emailPresentation";

export const MAX_INBOUND_SUBJECT_LENGTH = 300;
export const MAX_INBOUND_BODY_LENGTH = 100_000;

const ALLOWED_TAGS = [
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
];

const NON_TEXT_TAGS = [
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
  "option",
];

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
  const entities: Readonly<Record<string, string>> = {
    "&#39;": "'",
    "&#x27;": "'",
    "&amp;": "&",
    "&gt;": ">",
    "&lt;": "<",
    "&nbsp;": " ",
    "&quot;": '"',
  };
  return value.replace(
    /&(?:nbsp|lt|gt|quot|#39|#x27|amp);/g,
    (entity) => entities[entity] ?? entity,
  );
}

function filterSpanAttribute(value: string | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  return /^[1-9][0-9]?$/.test(trimmed) ? trimmed : null;
}

const SANITIZE_OPTIONS: sanitizeHtml.IOptions = {
  allowedAttributes: {
    a: ["href", "rel", "style"],
    td: ["colspan", "rowspan"],
    th: ["colspan", "rowspan"],
  },
  allowedSchemes: ["http", "https", "mailto"],
  allowedSchemesAppliedToAttributes: ["href"],
  allowedTags: ALLOWED_TAGS,
  allowProtocolRelative: false,
  disallowedTagsMode: "discard",
  nonTextTags: NON_TEXT_TAGS,
  transformTags: {
    a: (_tagName, attribs) => {
      const href = attribs.href?.trim() ?? "";
      if (!href || !isSafeLinkHref(href)) {
        return { attribs: {}, tagName: "a" };
      }
      return {
        attribs: {
          href,
          rel: "noopener noreferrer",
          style: "color:#1b4d3e;font-weight:700;text-decoration:underline;",
        },
        tagName: "a",
      };
    },
    td: (tagName, attribs) => {
      const next: sanitizeHtml.Attributes = {};
      const colspan = filterSpanAttribute(attribs.colspan);
      if (colspan) next.colspan = colspan;
      const rowspan = filterSpanAttribute(attribs.rowspan);
      if (rowspan) next.rowspan = rowspan;
      return { attribs: next, tagName };
    },
    th: (tagName, attribs) => {
      const next: sanitizeHtml.Attributes = {};
      const colspan = filterSpanAttribute(attribs.colspan);
      if (colspan) next.colspan = colspan;
      const rowspan = filterSpanAttribute(attribs.rowspan);
      if (rowspan) next.rowspan = rowspan;
      return { attribs: next, tagName };
    },
  },
};

/**
 * Strictly sanitize inbound email HTML using `sanitize-html` (real HTML parser + allowlist).
 * Removes scripts, styles, forms, iframes, SVGs, event handlers, unsafe URLs, and cid: images.
 */
export function sanitizeInboundHtml(rawHtml: string): string {
  const bounded = rawHtml.slice(0, MAX_INBOUND_BODY_LENGTH * 2);
  const cleaned = sanitizeHtml(bounded, SANITIZE_OPTIONS).trim();
  if (cleaned.length <= MAX_INBOUND_BODY_LENGTH) return cleaned;
  return sanitizeHtml(cleaned.slice(0, MAX_INBOUND_BODY_LENGTH), SANITIZE_OPTIONS).trim();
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
      const trimmed = paragraph.trim();
      const parts: string[] = [];
      const urlRegex = /\b(https?:\/\/[^\s<>"']+)/g;
      let lastIndex = 0;
      let match: RegExpExecArray | null = urlRegex.exec(trimmed);
      while (match !== null) {
        const url = match[1] ?? match[0];
        if (match.index > lastIndex) {
          parts.push(escapeEmailHtml(trimmed.slice(lastIndex, match.index)));
        }
        const safeUrl = escapeEmailHtml(url);
        parts.push(
          `<a href="${safeUrl}" rel="noopener noreferrer" style="color:#1b4d3e;font-weight:700;text-decoration:underline;">${safeUrl}</a>`,
        );
        lastIndex = match.index + match[0].length;
        match = urlRegex.exec(trimmed);
      }
      if (lastIndex < trimmed.length) {
        parts.push(escapeEmailHtml(trimmed.slice(lastIndex)));
      }
      const escaped = parts.join("").replaceAll("\n", "<br>\n");
      return `<p style="color:#30343b;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:22px;margin:0 0 12px;">${escaped.replaceAll("\n", "<br />")}</p>`;
    })
    .join("\n");
}

function htmlToPlainText(sanitizedHtml: string): string {
  const stripped = sanitizeHtml(sanitizedHtml, {
    allowedAttributes: {},
    allowedTags: [],
    disallowedTagsMode: "discard",
    nonTextTags: NON_TEXT_TAGS,
  });
  return decodeBasicEntities(stripped)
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
