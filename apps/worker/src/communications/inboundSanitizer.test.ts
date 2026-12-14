import { describe, expect, it } from "vitest";
import { sanitizeInboundEmailContent, sanitizeInboundHtml } from "./inboundSanitizer";

describe("inboundSanitizer", () => {
  it("strips scripts, styles, iframes, forms, event handlers, and javascript URLs", () => {
    const dirty = `
      <div>
        <script>alert('xss')</script>
        <style>body { display: none; }</style>
        <p onclick="steal()">Rehearsal starts at <strong>7:00 PM</strong>.</p>
        <a href="javascript:alert(1)">Bad link</a>
        <a href="https://seattlechorus.org/music" onmouseover="x()">Good link</a>
        <iframe src="https://evil.test"></iframe>
        <img src="cid:signature-logo" alt="logo" />
        <!-- secret comment -->
      </div>
    `;
    const clean = sanitizeInboundHtml(dirty);
    expect(clean).not.toContain("script");
    expect(clean).not.toContain("alert(");
    expect(clean).not.toContain("display: none");
    expect(clean).not.toContain("onclick");
    expect(clean).not.toContain("javascript:");
    expect(clean).not.toContain("iframe");
    expect(clean).not.toContain("cid:");
    expect(clean).not.toContain("secret comment");
    expect(clean).toContain("<strong>7:00 PM</strong>");
    expect(clean).toContain('href="https://seattlechorus.org/music"');
  });

  it("converts plain-text-only emails into safe HTML with auto-linked URLs", () => {
    const result = sanitizeInboundEmailContent({
      subject: "  Call time update \r\n tonight  ",
      text: "Please arrive by 6:30 PM.\n\nMap: https://maps.example.org/hall",
    });
    expect(result.subject).toBe("Call time update tonight");
    expect(result.contentMarkdown).toContain("Please arrive by 6:30 PM.");
    expect(result.sanitizedHtml).toContain("<p ");
    expect(result.sanitizedHtml).toContain('href="https://maps.example.org/hall"');
  });

  it("provides a fallback subject and extracts plain text when only HTML is present", () => {
    const result = sanitizeInboundEmailContent({
      html: "<p>Bring your <em>black folder</em>.</p>",
      subject: "   ",
    });
    expect(result.subject).toBe("(No subject)");
    expect(result.contentMarkdown).toBe("Bring your black folder.");
    expect(result.sanitizedHtml).toContain("<em>black folder</em>");
  });
});
