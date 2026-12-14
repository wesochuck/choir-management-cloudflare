import { describe, expect, it } from "vitest";
import { createWebsiteDocument, websiteDocumentMarkdown } from "./websiteRichTextMarkdown";

const imageUuid = "77777777-7777-4777-8777-777777777777";

describe("websiteRichTextMarkdown", () => {
  it("preserves untouched Markdown headings, bold, italic, links, lists, and inline images verbatim", () => {
    const markdown = [
      "## About Our Choir",
      'We sing **classic** and *modern* choral works with [our calendar](/performances){target="_self"}.',
      "- Weekly rehearsals\n- Seasonal concerts",
      "1. Audition online\n2. Join rehearsal",
      `![Choir on stage](choir-image:${imageUuid} "Spring Concert")`,
    ].join("\n\n");

    const doc = createWebsiteDocument(markdown);
    expect(websiteDocumentMarkdown(doc)).toBe(markdown);
  });

  it("handles empty markdown cleanly without throwing", () => {
    const doc = createWebsiteDocument("");
    expect(websiteDocumentMarkdown(doc)).toBe("");
  });
});
