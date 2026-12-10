import { EditorState } from "prosemirror-state";
import { describe, expect, it } from "vitest";
import {
  createMessageDocument,
  messageDocumentMarkdown,
  messageEditorSchema,
} from "./communicationEditorMarkdown";

describe("communication editor Markdown", () => {
  it("preserves existing drafts with emphasis, links, indented bullets, and quotes", () => {
    const markdown = [
      "# Welcome",
      "Hi {recipientName}, here is **the plan**.",
      "",
      "* Read [the program](https://example.org/program)",
      "  Bring your `folder`.",
      "",
      "> RSVP whenever you are ready.",
      "> {{RSVP_LINKS}}",
      "{{POLL_LINK:12345678-1234-1234-1234-123456789abc}}",
    ].join("\n");
    const doc = createMessageDocument(markdown);

    expect(doc.textContent).toContain("{{RSVP_LINKS}}");
    expect(doc.textContent).toContain("{{POLL_LINK:12345678-1234-1234-1234-123456789abc}}");
    expect(messageDocumentMarkdown(doc)).toBe(markdown);

    const state = EditorState.create({ doc });
    const updated = state.tr.insertText("!", 8).doc;
    expect(messageDocumentMarkdown(updated)).toBe(markdown.replace("# Welcome", "# Welcome!"));
  });

  it("keeps inserted placeholders active and keeps typed Markdown syntax literal", () => {
    const state = EditorState.create({ doc: createMessageDocument("") });
    const updated = state.tr.insertText("{{UPCOMING_PERFORMANCES}} *literal* [text]", 1).doc;
    const source = messageDocumentMarkdown(updated);
    expect(source).toBe(String.raw`{{UPCOMING_PERFORMANCES}} \*literal\* \[text\]`);
    expect(createMessageDocument(source).textContent).toBe(updated.textContent);
  });

  it("encodes parentheses in destinations carried by rich-text links", () => {
    const state = EditorState.create({ doc: createMessageDocument("Read more") });
    const mark = messageEditorSchema.marks.link.create({ href: "https://example.org/song_(work)" });
    const updated = state.tr.addMark(1, 10, mark).doc;
    expect(messageDocumentMarkdown(updated)).toBe(
      "[Read more](https://example.org/song_%28work%29)",
    );
  });
});
