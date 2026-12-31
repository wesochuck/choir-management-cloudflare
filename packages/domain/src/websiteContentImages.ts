/** Organization-private image references become versioned public URLs only during publication. */
export interface WebsiteContentImage {
  readonly fileId: string;
  readonly alt: string;
  readonly caption: string;
}
const imageBlock =
  /^!\[((?:\\.|[^\]\\])*)\]\(choir-image:([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})(?: "((?:\\.|[^"\\])*)")?\)$/i;
function unescape(value: string): string {
  return value.replace(/\\([\\[\]"])/g, "$1");
}
function escape(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]")
    .replace(/"/g, '\\"')
    .replace(/[\r\n]+/g, " ");
}
export function parseWebsiteContentImage(block: string): WebsiteContentImage | null {
  const match = imageBlock.exec(block.trim());
  if (!match) return null;
  const alt = unescape(match[1] ?? "");
  const caption = unescape(match[3] ?? "");
  if (!alt.trim() || alt.length > 500 || caption.length > 1_000) return null;
  return { fileId: (match[2] ?? "").toLowerCase(), alt, caption };
}
export function formatWebsiteContentImage(image: WebsiteContentImage): string {
  return `![${escape(image.alt.trim())}](choir-image:${image.fileId}${image.caption.trim() ? ` "${escape(image.caption.trim())}"` : ""})`;
}
export function websiteImageSelection(value: string, start: number, end: number) {
  const lineStart = value.lastIndexOf("\n", start - 1) + 1;
  const nextLine = value.indexOf("\n", end);
  const lineEnd = nextLine < 0 ? value.length : nextLine;
  const image = parseWebsiteContentImage(value.slice(lineStart, lineEnd));
  return image ? { start: lineStart, end: lineEnd, image } : { start, end, image: null };
}

interface SectionLike {
  readonly type: string;
  readonly imageFileId?: string | null | undefined;
  readonly fileId?: string | null | undefined;
  readonly body?: string | undefined;
  readonly intro?: string | undefined;
  readonly items?: readonly Record<string, unknown>[] | undefined;
}

function collectMarkdownImageIds(text: string | undefined, ids: Set<string>): void {
  if (!text) return;
  for (const block of text.replace(/\r\n?/g, "\n").split(/\n(?:[ \t]*\n)+/)) {
    const image = parseWebsiteContentImage(block);
    if (image) ids.add(image.fileId);
  }
}

function collectSectionImageIds(
  sections: readonly SectionLike[] | undefined,
  ids: Set<string>,
): void {
  if (!sections) return;
  for (const section of sections) {
    if (typeof section.imageFileId === "string" && section.imageFileId.length > 0) {
      ids.add(section.imageFileId);
    }
    if (typeof section.fileId === "string" && section.fileId.length > 0) {
      ids.add(section.fileId);
    }
    if (section.items) {
      for (const item of section.items) {
        const itemFileId = item.fileId;
        if (typeof itemFileId === "string" && itemFileId.length > 0) {
          ids.add(itemFileId);
        }
        const logoFileId = item.logoFileId;
        if (typeof logoFileId === "string" && logoFileId.length > 0) {
          ids.add(logoFileId);
        }
      }
    }
    collectMarkdownImageIds(section.body, ids);
    collectMarkdownImageIds(section.intro, ids);
  }
}

export function websiteContentImageIds(settings: {
  readonly aboutUsText: string;
  readonly historyText: string;
  readonly homeSections?: readonly SectionLike[] | undefined;
  readonly performancesTopSections?: readonly SectionLike[] | undefined;
  readonly performancesBottomSections?: readonly SectionLike[] | undefined;
  readonly pages?:
    | readonly { readonly body: string; readonly sections?: readonly SectionLike[] | undefined }[]
    | undefined;
}): string[] {
  const ids = new Set<string>();
  collectMarkdownImageIds(settings.aboutUsText, ids);
  collectSectionImageIds(settings.homeSections, ids);
  collectSectionImageIds(settings.performancesTopSections, ids);
  collectSectionImageIds(settings.performancesBottomSections, ids);
  if (settings.pages === undefined) {
    collectMarkdownImageIds(settings.historyText, ids);
  } else {
    for (const page of settings.pages) {
      collectMarkdownImageIds(page.body, ids);
      collectSectionImageIds(page.sections, ids);
    }
  }
  return [...ids];
}
