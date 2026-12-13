import { describe, expect, it } from "vitest";

import { renderEmailAction, renderEmailDocument, renderEmailHighlight } from "./emailPresentation";

function stripMsoComments(html: string): string {
  return html.replace(/<!--\[if mso\]>[\s\S]*?<!\[endif\]-->/g, "");
}

describe("email presentation shell", () => {
  it("uses block divs outside MSO conditionals so browsers do not push the body row to page 2 when printing", () => {
    const html = renderEmailDocument({
      bodyHtml:
        '<p style="margin:0 0 12px;">Concert reminder details.</p>' +
        renderEmailAction("View ticket / QR code", "https://example.test/tickets") +
        renderEmailHighlight('<p style="margin:0;">Doors open at 6:30 PM.</p>'),
      heading: "Reminder: 2026 Christmas Concert",
      organizationName: "Lancaster Men's Chorus",
      preheader: "Your event is coming up.",
    });

    const nonMsoHtml = stripMsoComments(html);
    expect(nonMsoHtml).toContain('<div class="email-outer"');
    expect(nonMsoHtml).toContain('<div class="email-shell"');
    expect(nonMsoHtml).not.toContain('<table class="email-shell"');
    expect(nonMsoHtml).not.toMatch(/<div class="email-shell"[^>]*overflow:\s*hidden/);

    // Outlook desktop still receives 600px conditional ghost tables.
    expect(html).toContain('<!--[if mso]><table role="presentation"');
    expect(html).toContain('width="600"');
    const msoOpens = (html.match(/<!--\[if mso\]>/g) ?? []).length;
    const msoCloses = (html.match(/<!\[endif\]-->/g) ?? []).length;
    expect(msoOpens).toBe(msoCloses);
    expect(msoOpens).toBeGreaterThanOrEqual(5);
  });

  it("keeps @media print in its own style tag separate from mobile @media only screen rules", () => {
    const html = renderEmailDocument({
      bodyHtml: "<p>Hello</p>",
      heading: "Reminder",
      preheader: "Hello",
    });

    const styleBlocks = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map(
      (match) => match[1] ?? "",
    );
    expect(styleBlocks).toHaveLength(2);
    expect(styleBlocks[0]).toContain("@media only screen and (max-width: 620px)");
    expect(styleBlocks[0]).not.toContain("@media print");
    expect(styleBlocks[1]).toContain("@media print");
    expect(styleBlocks[1]).not.toContain("@media only screen");
  });
});
