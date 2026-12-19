import { describe, expect, it } from "vitest";

import { safeExternalWebsiteInfo, sortNavigationByOrder } from "./publicWebsiteNavigation";

describe("sortNavigationByOrder", () => {
  const items = [
    { navKey: "performances", label: "Performances" },
    { navKey: "page:about", label: "About" },
    { navKey: "tickets", label: "Tickets" },
    { navKey: "ext:merch", label: "Merch" },
  ];

  it("preserves default order when navigationOrder is omitted or empty", () => {
    expect(sortNavigationByOrder(items, undefined).map((i) => i.navKey)).toEqual([
      "performances",
      "page:about",
      "tickets",
      "ext:merch",
    ]);
    expect(sortNavigationByOrder(items, []).map((i) => i.navKey)).toEqual([
      "performances",
      "page:about",
      "tickets",
      "ext:merch",
    ]);
  });

  it("orders known items by navigationOrder and appends unlisted items in original order", () => {
    expect(
      sortNavigationByOrder(items, ["tickets", "ext:merch", "performances"]).map((i) => i.navKey),
    ).toEqual(["tickets", "ext:merch", "performances", "page:about"]);
  });
});

describe("safeExternalWebsiteInfo", () => {
  it("accepts clean HTTPS URLs and strips leading www", () => {
    expect(safeExternalWebsiteInfo("https://www.lancasterchorus.org/home")).toEqual({
      href: "https://www.lancasterchorus.org/home",
      hostname: "lancasterchorus.org",
    });
  });

  it("rejects empty, non-HTTPS, credentialed, or invalid URLs", () => {
    expect(safeExternalWebsiteInfo(undefined)).toBeNull();
    expect(safeExternalWebsiteInfo("")).toBeNull();
    expect(safeExternalWebsiteInfo("http://example.org")).toBeNull();
    expect(safeExternalWebsiteInfo("https://user:pass@example.org")).toBeNull();
    expect(safeExternalWebsiteInfo("not-a-url")).toBeNull();
  });
});
