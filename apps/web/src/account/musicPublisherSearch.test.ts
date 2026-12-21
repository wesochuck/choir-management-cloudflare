import { describe, expect, it } from "vitest";

import { buildMusicPublisherSearchUrl } from "./musicPublisherSearch";

describe("music publisher search links", () => {
  it("resolves and encodes the catalog ID in an HTTPS template", () => {
    expect(
      buildMusicPublisherSearchUrl(
        "https://publisher.example/search?catalog={catalogId}",
        "ABC 12/3",
      ),
    ).toBe("https://publisher.example/search?catalog=ABC%2012%2F3");
  });

  it("rejects an incomplete or non-HTTPS template", () => {
    expect(buildMusicPublisherSearchUrl("https://publisher.example/search", "ABC 12")).toBeNull();
    expect(
      buildMusicPublisherSearchUrl("http://publisher.example/search?catalog={catalogId}", "ABC 12"),
    ).toBeNull();
  });

  it("does not create a link without a catalog ID or template", () => {
    expect(
      buildMusicPublisherSearchUrl("https://publisher.example/search?catalog={catalogId}", ""),
    ).toBeNull();
    expect(buildMusicPublisherSearchUrl("", "ABC 12")).toBeNull();
  });

  it("supports {title} alone and combined with {catalogId}", () => {
    expect(
      buildMusicPublisherSearchUrl(
        "https://publisher.example/search?q={title}",
        "",
        "Ave Verum Corpus",
      ),
    ).toBe("https://publisher.example/search?q=Ave%20Verum%20Corpus");
    expect(
      buildMusicPublisherSearchUrl(
        "https://publisher.example/search?catalog={catalogId}&title={title}",
        "ABC 12",
        "Silent Night",
      ),
    ).toBe("https://publisher.example/search?catalog=ABC%2012&title=Silent%20Night");
  });

  it("returns null when any placeholder value used in the template is empty", () => {
    expect(
      buildMusicPublisherSearchUrl("https://publisher.example/search?q={title}", "ABC 12"),
    ).toBeNull();
    expect(
      buildMusicPublisherSearchUrl(
        "https://publisher.example/search?catalog={catalogId}&title={title}",
        "ABC 12",
        "",
      ),
    ).toBeNull();
    expect(
      buildMusicPublisherSearchUrl(
        "https://publisher.example/search?catalog={catalogId}&title={title}",
        "",
        "Silent Night",
      ),
    ).toBeNull();
  });
});
