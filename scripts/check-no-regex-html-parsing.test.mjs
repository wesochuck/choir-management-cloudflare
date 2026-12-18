import { describe, expect, it } from "vitest";
import { scanSourceForRegexHtmlParsing } from "./check-no-regex-html-parsing.mjs";

describe("check-no-regex-html-parsing", () => {
  it("flags regex HTML comment stripping and tag matching/replacement", () => {
    expect(
      scanSourceForRegexHtmlParsing("working = working.replace(/<!--[\\s\\S]*?-->/g, '');", "a.ts"),
    ).toHaveLength(2);
    expect(scanSourceForRegexHtmlParsing("html.replace(/<[^>]+>/g, '');", "a.ts")).toHaveLength(1);
    expect(
      scanSourceForRegexHtmlParsing("const re = new RegExp(`<${tag}\\\\b[^>]*>`, 'gi');", "a.ts"),
    ).toHaveLength(1);
  });

  it("allows normal HTML escaping, comments, and sanitize-html usage", () => {
    expect(
      scanSourceForRegexHtmlParsing(
        "const escaped = value.replace(/</g, '&lt;');\n// ignore .replace(/<[^>]+>/g, '')",
        "a.ts",
      ),
    ).toEqual([]);
  });
});
