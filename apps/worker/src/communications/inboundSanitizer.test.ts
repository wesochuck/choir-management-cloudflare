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

  it("defeats nested forbidden tags, quoted angle brackets, unclosed comments, and entity-encoded schemes", () => {
    const nested = `<scr<script>ipt>alert(1)</scr</script>ipt><p>Safe text</p>`;
    const cleanNested = sanitizeInboundHtml(nested);
    expect(cleanNested).not.toContain("<script");
    expect(cleanNested).toContain("<p>Safe text</p>");

    const quotedAngle = `<a title="a>b<img src=x onerror=alert(1)>" href="https://seattlechorus.org">Click</a>`;
    const cleanQuoted = sanitizeInboundHtml(quotedAngle);
    expect(cleanQuoted).not.toContain("onerror");
    expect(cleanQuoted).not.toContain("<img");
    expect(cleanQuoted).toContain('href="https://seattlechorus.org"');

    const unclosedComment = `<p>Visible</p><!-- hidden <script>alert(1)</script>`;
    const cleanComment = sanitizeInboundHtml(unclosedComment);
    expect(cleanComment).toContain("<p>Visible</p>");
    expect(cleanComment).not.toContain("script");
    expect(cleanComment).not.toContain("alert(");

    const encodedSchemes = [
      `<a href="&#106;avascript:alert(1)">Decimal</a>`,
      `<a href="&#x6a;avascript:alert(1)">Hex</a>`,
      `<a href="data:text/html,<script>alert(1)</script>">Data</a>`,
      `<a href="//evil.example/phish">Protocol-relative</a>`,
    ].join("");
    const cleanSchemes = sanitizeInboundHtml(encodedSchemes);
    expect(cleanSchemes).not.toContain("href=");
    expect(cleanSchemes).not.toContain("javascript");
    expect(cleanSchemes).not.toContain("data:");
    expect(cleanSchemes).not.toContain("evil.example");
  });

  it("filters svg/math content and constrains table span attributes to valid integers", () => {
    const dirty = `
      <svg><script>alert(1)</script><text>hidden</text></svg>
      <math><mtext>hidden</mtext></math>
      <table><tr><td colspan="2" rowspan="0" style="position:fixed">Cell</td><th colspan="999">Head</th></tr></table>
    `;
    const clean = sanitizeInboundHtml(dirty);
    expect(clean).not.toContain("<svg");
    expect(clean).not.toContain("<math");
    expect(clean).not.toContain("alert(");
    expect(clean).not.toContain("position:fixed");
    expect(clean).toContain('<td colspan="2">Cell</td>');
    expect(clean).not.toContain("rowspan");
    expect(clean).toContain("<th>Head</th>");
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
