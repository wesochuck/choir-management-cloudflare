import { formatWebsiteContentImage, parseWebsiteContentImage } from "@choir/domain";
import {
  DOMParser,
  Fragment,
  Schema,
  type Node as EditorNode,
  type NodeType,
} from "prosemirror-model";
import {
  formatMarkdownLink,
  markdownLinkLabel,
  markdownLinkSource,
  safePublicLinkUrl,
} from "../../../shared/markdownLinks";

type Block =
  | "doc"
  | "paragraph"
  | "heading"
  | "bullet_list"
  | "ordered_list"
  | "list_item"
  | "content_image"
  | "text";
type Style = "link" | "strong" | "em" | "underline";

const sourceAttributes = { source: { default: null }, signature: { default: null } };

export const websiteRichTextSchema = new Schema<Block, Style>({
  nodes: {
    doc: { content: "block+" },
    paragraph: {
      attrs: sourceAttributes,
      content: "inline*",
      group: "block",
      parseDOM: [{ tag: "p" }],
      toDOM: () => ["p", 0],
    },
    heading: {
      attrs: { ...sourceAttributes, level: { default: 2 } },
      content: "inline*",
      group: "block",
      defining: true,
      parseDOM: [
        { tag: "h1", attrs: { level: 1 } },
        { tag: "h2", attrs: { level: 1 } },
        { tag: "h3", attrs: { level: 2 } },
        { tag: "h4", attrs: { level: 3 } },
      ],
      toDOM: (node) => [`h${String(Number(node.attrs.level) + 1)}`, 0],
    },
    bullet_list: {
      content: "list_item+",
      group: "block",
      parseDOM: [{ tag: "ul" }],
      toDOM: () => ["ul", 0],
    },
    ordered_list: {
      content: "list_item+",
      group: "block",
      parseDOM: [{ tag: "ol" }],
      toDOM: () => ["ol", 0],
    },
    list_item: {
      content: "paragraph+",
      defining: true,
      parseDOM: [{ tag: "li" }],
      toDOM: () => ["li", 0],
    },
    content_image: {
      attrs: {
        fileId: { validate: "string" },
        alt: { default: "" },
        caption: { default: "" },
      },
      group: "block",
      atom: true,
      selectable: true,
      parseDOM: [],
      toDOM: (node) => {
        const fileId = String(node.attrs.fileId);
        const alt = String(node.attrs.alt);
        const caption = String(node.attrs.caption);
        return [
          "figure",
          {
            class: "public-content-image website-inline-image-node",
            "data-file-id": fileId,
          },
          ["img", { src: `/api/organization/files/${fileId}`, alt }],
          ...(caption ? [["figcaption", caption]] : []),
        ];
      },
    },
    text: { group: "inline" },
  },
  marks: {
    link: {
      attrs: {
        href: { validate: "string" },
        newTab: { default: true },
      },
      inclusive: false,
      parseDOM: [
        {
          tag: "a[href]",
          getAttrs: (element) => {
            const href = safePublicLinkUrl(element.getAttribute("href") ?? "");
            if (!href) return false;
            const target = element.getAttribute("target");
            return { href, newTab: target !== "_self" };
          },
        },
      ],
      toDOM: (mark) => {
        const href = typeof mark.attrs.href === "string" ? mark.attrs.href : "";
        const newTab = mark.attrs.newTab !== false;
        return [
          "a",
          {
            href,
            ...(newTab ? { target: "_blank", rel: "noopener noreferrer" } : { target: "_self" }),
          },
          0,
        ];
      },
    },
    strong: { parseDOM: [{ tag: "strong" }, { tag: "b" }], toDOM: () => ["strong", 0] },
    em: { parseDOM: [{ tag: "em" }, { tag: "i" }], toDOM: () => ["em", 0] },
    underline: { parseDOM: [{ tag: "u" }], toDOM: () => ["u", 0] },
  },
});

const parser = DOMParser.fromSchema(websiteRichTextSchema);
const { nodes, marks } = websiteRichTextSchema;

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function renderMarkdownLinkHtml(
  fullMatch: string,
  linkText: string,
  linkUrl: string,
  target: string | undefined,
  depth: number,
): string {
  const href = safePublicLinkUrl(linkUrl);
  if (!href) return escapeHtml(fullMatch);
  const targetAttr = target === "_self" ? ' target="_self"' : ' target="_blank"';
  return `<a href="${escapeHtml(href)}"${targetAttr}>${renderInlineMarkdownToHtml(markdownLinkLabel(linkText), depth + 1, false)}</a>`;
}

function renderInlineMarkdownToHtml(text: string, depth = 0, allowLinks = true): string {
  if (depth >= 8) return escapeHtml(text);
  const tokenRegex = new RegExp(
    `${allowLinks ? `${markdownLinkSource}|` : ""}\\*\\*([^*]+)\\*\\*|\\+\\+([^+]+)\\+\\+|\\*([^*]+)\\*`,
    "g",
  );
  let output = "";
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) output += escapeHtml(text.slice(lastIndex, match.index));
    const fullMatch = match[0];
    const [linkText, linkUrl, target, boldText, underlineText, italicText] = allowLinks
      ? match.slice(1)
      : [undefined, undefined, undefined, ...match.slice(1)];
    if (linkText !== undefined && linkUrl !== undefined) {
      output += renderMarkdownLinkHtml(fullMatch, linkText, linkUrl, target, depth);
    } else if (boldText !== undefined) {
      output += `<strong>${renderInlineMarkdownToHtml(boldText, depth + 1, allowLinks)}</strong>`;
    } else if (underlineText !== undefined) {
      output += `<u>${renderInlineMarkdownToHtml(underlineText, depth + 1, allowLinks)}</u>`;
    } else if (italicText !== undefined) {
      output += `<em>${renderInlineMarkdownToHtml(italicText, depth + 1, allowLinks)}</em>`;
    }
    lastIndex = match.index + fullMatch.length;
  }
  if (lastIndex < text.length) output += escapeHtml(text.slice(lastIndex));
  return output;
}

function blockSignature(prefix: string, content: Fragment): string {
  return JSON.stringify([prefix, content.toJSON()]);
}

export function createWebsiteDocument(markdown: string): EditorNode {
  const container = document.createElement("div");
  const blocks: EditorNode[] = [];
  const normalized = markdown.replace(/\r\n?/g, "\n").trim();

  function parseInlineContent(text: string): Fragment {
    if (!text) return Fragment.empty;
    if (/[\\*[+]/.test(text)) {
      container.innerHTML = `<p>${renderInlineMarkdownToHtml(text)}</p>`;
      return (
        parser.parse(container, { preserveWhitespace: "full" }).firstChild?.content ??
        Fragment.empty
      );
    }
    return Fragment.from(websiteRichTextSchema.text(text));
  }

  function makeTextNode(type: NodeType, raw: string, text: string, prefix = "", level = 2) {
    const content = parseInlineContent(text);
    return type.create({ source: raw, signature: blockSignature(prefix, content), level }, content);
  }

  if (!normalized) {
    return nodes.doc.create(null, [nodes.paragraph.create()]);
  }

  const rawBlocks = normalized.split(/\n(?:[ \t]*\n)+/);
  for (const rawBlock of rawBlocks) {
    const trimmed = rawBlock.trim();
    if (!trimmed) continue;

    const image = parseWebsiteContentImage(trimmed);
    if (image) {
      blocks.push(
        nodes.content_image.create({
          fileId: image.fileId,
          alt: image.alt,
          caption: image.caption,
        }),
      );
      continue;
    }

    const lines = trimmed.split("\n").map((line) => line.trim());
    if (lines.length > 0 && lines.every((line) => /^[-*] /.test(line))) {
      const items = lines.map((line) =>
        nodes.list_item.create(null, [makeTextNode(nodes.paragraph, line, line.slice(2), "- ")]),
      );
      blocks.push(nodes.bullet_list.create(null, items));
      continue;
    }

    if (lines.length > 0 && lines.every((line) => /^\d+\.\s+/.test(line))) {
      const items = lines.map((line) =>
        nodes.list_item.create(null, [
          makeTextNode(nodes.paragraph, line, line.replace(/^\d+\.\s+/, ""), "1. "),
        ]),
      );
      blocks.push(nodes.ordered_list.create(null, items));
      continue;
    }

    const heading = /^(#{1,3}) (.+)$/.exec(trimmed);
    if (heading?.[1] && heading[2]) {
      const level = heading[1].length;
      blocks.push(makeTextNode(nodes.heading, rawBlock, heading[2], `${heading[1]} `, level));
      continue;
    }

    blocks.push(makeTextNode(nodes.paragraph, rawBlock, trimmed));
  }

  return nodes.doc.create(null, blocks.length > 0 ? blocks : [nodes.paragraph.create()]);
}

function writeInline(block: EditorNode): string {
  let output = "";
  let currentHref = "";
  let currentNewTab = true;
  let linkLabel = "";

  const flushLink = () => {
    if (currentHref) {
      output += formatMarkdownLink(linkLabel, currentHref, currentNewTab);
    }
    linkLabel = "";
  };

  block.forEach((child) => {
    const linkMark = marks.link.isInSet(child.marks);
    const href = typeof linkMark?.attrs.href === "string" ? linkMark.attrs.href : "";
    const newTab = linkMark ? linkMark.attrs.newTab !== false : true;
    if (href !== currentHref || (href && newTab !== currentNewTab)) {
      flushLink();
      currentHref = href;
      currentNewTab = newTab;
    }
    const raw = child.text ?? "";
    let text = raw;
    if (raw.trim()) {
      if (marks.underline.isInSet(child.marks)) text = `++${text}++`;
      if (marks.em.isInSet(child.marks)) text = `*${text}*`;
      if (marks.strong.isInSet(child.marks)) text = `**${text}**`;
    }
    if (currentHref) linkLabel += text;
    else output += text;
  });
  flushLink();
  return output;
}

function writeTextBlock(block: EditorNode, prefix = ""): string {
  const { source, signature } = block.attrs;
  if (typeof source === "string" && signature === blockSignature(prefix, block.content)) {
    return source;
  }
  const text = writeInline(block);
  if (!text) return "";
  return `${prefix}${text}`;
}

export function websiteDocumentMarkdown(doc: EditorNode): string {
  const blocks: string[] = [];
  doc.forEach((block) => {
    if (block.type === nodes.content_image) {
      const fileId = String(block.attrs.fileId ?? "");
      const alt = String(block.attrs.alt ?? "").trim() || "Photo";
      const caption = String(block.attrs.caption ?? "");
      if (fileId) {
        blocks.push(formatWebsiteContentImage({ fileId, alt, caption }));
      }
      return;
    }
    if (block.type === nodes.bullet_list) {
      const lines: string[] = [];
      block.forEach((item) => {
        item.forEach((line) => {
          const text = writeTextBlock(line, "- ");
          if (text) lines.push(text);
        });
      });
      if (lines.length > 0) blocks.push(lines.join("\n"));
      return;
    }
    if (block.type === nodes.ordered_list) {
      const lines: string[] = [];
      let index = 1;
      block.forEach((item) => {
        item.forEach((line) => {
          const text = writeInline(line);
          if (text) {
            lines.push(`${String(index)}. ${text}`);
            index += 1;
          }
        });
      });
      if (lines.length > 0) blocks.push(lines.join("\n"));
      return;
    }
    if (block.type === nodes.heading) {
      const level = typeof block.attrs.level === "number" ? block.attrs.level : 2;
      const prefix = `${"#".repeat(Math.max(1, Math.min(3, level)))} `;
      const text = writeTextBlock(block, prefix);
      if (text) blocks.push(text);
      return;
    }
    const text = writeTextBlock(block);
    if (text) blocks.push(text);
  });
  return blocks.join("\n\n");
}
