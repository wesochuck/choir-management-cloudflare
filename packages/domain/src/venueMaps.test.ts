import { describe, expect, it } from "vitest";
import { buildVenueMapsUrl } from "./venueMaps";

describe("buildVenueMapsUrl", () => {
  it("uses only the multiline address and escapes Markdown punctuation", () => {
    expect(buildVenueMapsUrl("A family's home", " 12 Main St (Rear)\nLancaster, OH ")).toBe(
      "https://www.google.com/maps/search/?api=1&query=12%20Main%20St%20%28Rear%29%20Lancaster%2C%20OH",
    );
  });

  it("falls back to a usable name when the address is a placeholder", () => {
    expect(buildVenueMapsUrl("Arts & Music Hall", " TBD ")).toBe(
      "https://www.google.com/maps/search/?api=1&query=Arts%20%26%20Music%20Hall",
    );
    expect(buildVenueMapsUrl("TBA", "To be determined")).toBeNull();
  });
});
