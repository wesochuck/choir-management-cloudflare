import { describe, expect, it } from "vitest";
import {
  formatWebsiteContentImage,
  parseWebsiteContentImage,
  websiteContentImageIds,
  websiteImageSelection,
} from "./websiteContentImages";
const fileId = "77777777-7777-4777-8777-777777777777";
const image = { fileId, alt: 'Choir [rehearsal] \\ "singing"', caption: 'Our "first" concert' };
describe("website content images", () => {
  it("round trips escaped descriptions and captions without accepting other sources", () => {
    expect(parseWebsiteContentImage(formatWebsiteContentImage(image))).toEqual(image);
    for (const source of [
      "https://example.org/photo.png",
      "javascript:alert(1)",
      "data:image/png;base64,AAAA",
      "choir-image:other-org-key",
      "/api/organization/files/secret",
    ]) {
      expect(parseWebsiteContentImage(`![Choir](${source})`)).toBeNull();
    }
    expect(parseWebsiteContentImage(`![](choir-image:${fileId})`)).toBeNull();
    expect(parseWebsiteContentImage(`![${"x".repeat(501)}](choir-image:${fileId})`)).toBeNull();
    expect(
      parseWebsiteContentImage(formatWebsiteContentImage({ ...image, caption: "x".repeat(1001) })),
    ).toBeNull();
  });
  it("collects distinct standalone image blocks and honors removed legacy History", () => {
    const block = formatWebsiteContentImage(image);
    expect(
      websiteContentImageIds({
        aboutUsText: `Intro\r\n\r\n${block}`,
        historyText: block,
        pages: [{ body: block }],
      }),
    ).toEqual([fileId]);
    expect(websiteContentImageIds({ aboutUsText: "", historyText: block, pages: [] })).toEqual([]);
    expect(websiteContentImageIds({ aboutUsText: "", historyText: block })).toEqual([fileId]);
    expect(websiteContentImageIds({ aboutUsText: `Intro\n${block}`, historyText: "" })).toEqual([]);
  });
  it("selects existing image lines for editing while preserving ordinary selections", () => {
    const block = formatWebsiteContentImage(image);
    const value = `Before\n\n${block}\n\nAfter`;
    expect(websiteImageSelection(value, 12, 12)).toEqual({
      start: 8,
      end: 8 + block.length,
      image,
    });
    expect(websiteImageSelection(value, 0, 4)).toEqual({ start: 0, end: 4, image: null });
  });
  it("collects image IDs from structured home and page sections", () => {
    const heroId = "11111111-1111-4111-8111-111111111111";
    const galleryId = "22222222-2222-4222-8222-222222222222";
    const sponsorId = "33333333-3333-4333-8333-333333333333";
    const inlineBlock = formatWebsiteContentImage(image);
    const collected = websiteContentImageIds({
      aboutUsText: "",
      historyText: "",
      homeSections: [
        { type: "hero", imageFileId: heroId },
        { type: "rich_text", body: `Hello\n\n${inlineBlock}` },
      ],
      pages: [
        {
          body: "",
          sections: [
            { type: "photo_gallery", items: [{ fileId: galleryId }] },
            { type: "sponsors", items: [{ logoFileId: sponsorId }] },
          ],
        },
      ],
    });
    expect(new Set(collected)).toEqual(new Set([heroId, fileId, galleryId, sponsorId]));
  });
});
