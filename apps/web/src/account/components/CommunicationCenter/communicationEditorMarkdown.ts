import {
  DOMParser,
  Fragment,
  Schema,
  type Node as EditorNode,
  type NodeType,
} from "prosemirror-model";
import { renderCommunicationEditorInline } from "../../communicationMarkdown";
import { safePublicLinkUrl } from "../../../shared/markdownLinks";

type Block = "doc" | "paragraph" | "heading" | "bullet_list" | "list_item" | "blockquote" | "text";
type Style = "link" | "strong" | "em" | "code";

const sourceAttributes = { source: { default: null }, signature: { default: null } };

export const messageEditorSchema = new Schema<Block, Style>({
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
      parseDOM: [1, 2, 3].map((level) => ({ tag: `h${String(level)}`, attrs: { level } })),
      toDOM: (node) => [`h${String(node.attrs.level)}`, 0],
    },
    bullet_list: {
      content: "list_item+",
      group: "block",
      parseDOM: [{ tag: "ul" }, { tag: "ol" }],
      toDOM: () => ["ul", 0],
    },
    list_item: {
      content: "paragraph+",
      defining: true,
      parseDOM: [{ tag: "li" }],
      toDOM: () => ["li", 0],
    },
    blockquote: {
      content: "paragraph+",
      group: "block",
      defining: true,
      parseDOM: [{ tag: "blockquote" }],
      toDOM: () => ["blockquote", 0],
    },
    text: { group: "inline" },
  },
  marks: {
    link: {
      attrs: { href: { validate: "string" } },
      inclusive: false,
      parseDOM: [
        {
          tag: "a[href]",
          getAttrs: (element) => {
            const href = safePublicLinkUrl(element.getAttribute("href") ?? "");
            return href && (/^https?:\/\//i.test(href) || href.startsWith("/")) ? { href } : false;
          },
        },
      ],
      toDOM: (mark) => {
        const href: unknown = mark.attrs.href;
        return ["a", { href: typeof href === "string" ? href : "" }, 0];
      },
    },
    strong: { parseDOM: [{ tag: "strong" }, { tag: "b" }], toDOM: () => ["strong", 0] },
    em: { parseDOM: [{ tag: "em" }, { tag: "i" }], toDOM: () => ["em", 0] },
    code: { parseDOM: [{ tag: "code" }], toDOM: () => ["code", 0] },
  },
});

const parser = DOMParser.fromSchema(messageEditorSchema);
const { nodes, marks } = messageEditorSchema;

function blockSignature(prefix: string, content: Fragment): string {
  return JSON.stringify([prefix, content.toJSON()]);
}

export function createMessageDocument(markdown: string): EditorNode {
  const container = document.createElement("div");
  const blocks: EditorNode[] = [];
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");

  function lineNode(type: NodeType, raw: string, text: string, prefix = "", level = 2) {
    let content = Fragment.empty;
    if (text) {
      if (/[\\*_`[]/.test(text)) {
        container.innerHTML = `<p>${renderCommunicationEditorInline(text)}</p>`;
        content =
          parser.parse(container, { preserveWhitespace: "full" }).firstChild?.content ?? content;
      } else {
        content = Fragment.from(messageEditorSchema.text(text));
      }
    }
    return type.create({ source: raw, signature: blockSignature(prefix, content), level }, content);
  }

  function isContinuation(line: string | undefined): boolean {
    return line !== undefined && /^ {2,}\S/.test(line) && !/^[-*] /.test(line.trim());
  }

  function readList(start: number) {
    const items: EditorNode[] = [];
    let index = start;
    while (/^[-*] /.test(lines[index]?.trim() ?? "")) {
      const first = lines[index] ?? "";
      const paragraphs = [lineNode(nodes.paragraph, first, first.trim().slice(2), "- ")];
      index++;
      while (
        isContinuation(lines[index]) ||
        (lines[index]?.trim() === "" && isContinuation(lines[index + 1]))
      ) {
        const raw = lines[index] ?? "";
        paragraphs.push(lineNode(nodes.paragraph, raw, raw.trim(), "  "));
        index++;
      }
      items.push(nodes.list_item.create(null, paragraphs));
    }
    return { block: nodes.bullet_list.create(null, items), next: index };
  }

  function readQuote(start: number) {
    const paragraphs: EditorNode[] = [];
    let index = start;
    while (lines[index]?.trimStart().startsWith(">")) {
      const raw = lines[index] ?? "";
      paragraphs.push(lineNode(nodes.paragraph, raw, raw.trim().replace(/^> ?/, ""), "> "));
      index++;
    }
    return { block: nodes.blockquote.create(null, paragraphs), next: index };
  }

  let index = 0;
  while (index < lines.length) {
    const raw = lines[index] ?? "";
    const trimmed = raw.trim();
    const grouped = /^[-*] /.test(trimmed)
      ? readList(index)
      : trimmed.startsWith(">")
        ? readQuote(index)
        : null;
    if (grouped) {
      blocks.push(grouped.block);
      index = grouped.next;
      continue;
    }
    const heading = /^(#{1,3}) (.+)$/.exec(trimmed);
    const marker = heading?.[1];
    if (marker && heading[2]) {
      blocks.push(lineNode(nodes.heading, raw, heading[2], `${marker} `, marker.length));
    } else {
      blocks.push(lineNode(nodes.paragraph, raw, raw));
    }
    index++;
  }
  return nodes.doc.create(null, blocks);
}

function escapeInline(text: string): string {
  return text.replace(/\{\{[\w:-]+\}\}|[\\`*_[\]]/g, (match) =>
    match.length === 1 ? `\\${match}` : match,
  );
}

function writeInline(block: EditorNode): string {
  let output = "";
  let destination = "";
  let label = "";
  const flushLink = () => {
    if (destination) {
      const url = destination.replaceAll("(", "%28").replaceAll(")", "%29");
      output += `[${label}](${url})`;
    }
    label = "";
  };

  block.forEach((child) => {
    const link: unknown = marks.link.isInSet(child.marks)?.attrs.href;
    const href = typeof link === "string" ? link : "";
    if (href !== destination) {
      flushLink();
      destination = href;
    }
    const raw = child.text ?? "";
    const content = escapeInline(raw);
    let text = content;
    if (raw.trim()) {
      if (marks.code.isInSet(child.marks)) {
        text = `\`${content}\``;
      } else {
        if (marks.em.isInSet(child.marks)) text = `_${text}_`;
        if (marks.strong.isInSet(child.marks)) text = `**${text}**`;
      }
    }
    if (destination) label += text;
    else output += text;
  });
  flushLink();
  return output;
}

function writeLine(block: EditorNode, prefix = ""): string {
  const { source, signature } = block.attrs;
  if (typeof source === "string" && signature === blockSignature(prefix, block.content)) {
    return source;
  }
  const text = writeInline(block);
  if (!text && prefix !== "> ") return "";
  return prefix + (prefix ? text : text.replace(/^(\s*)([#>]|-(?=\s))/, "$1\\$2"));
}

export function messageDocumentMarkdown(doc: EditorNode): string {
  const lines: string[] = [];
  doc.forEach((block) => {
    if (block.type === nodes.bullet_list) {
      block.forEach((item) => {
        item.forEach((line, _offset, index) =>
          lines.push(writeLine(line, index === 0 ? "- " : "  ")),
        );
      });
    } else if (block.type === nodes.blockquote) {
      block.forEach((line) => lines.push(writeLine(line, "> ")));
    } else {
      const level: unknown = block.attrs.level;
      const prefix =
        block.type === nodes.heading && typeof level === "number" ? `${"#".repeat(level)} ` : "";
      lines.push(writeLine(block, prefix));
    }
  });
  return lines.join("\n");
}
