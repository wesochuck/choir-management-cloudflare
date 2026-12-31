import { describe, expect, it } from "vitest";
import { publicWebsiteSettingsRequestSchema } from "./organization";
import {
  normalizedHomeSections,
  normalizedPageSections,
  websiteButtonDestinationSchema,
  websitePageHasContent,
  websiteSectionsSchema,
} from "./publicWebsiteSections";

const sampleUuid = "11111111-1111-4111-8111-111111111111";

describe("public website structured sections", () => {
  it("synthesizes backward-compatible home sections when homeSections is omitted", () => {
    const sections = normalizedHomeSections({
      heroHeadline: "Lancaster Men's Chorus",
      heroSubtitle: "Singing together since 1984.",
      heroFileId: sampleUuid,
      heroPosition: { x: 40, y: 60 },
      aboutUsText: "Welcome to our choir.",
    });
    expect(sections.map((section) => section.type)).toEqual([
      "hero",
      "upcoming_performances",
      "rich_text",
      "upcoming_performances",
    ]);
    expect(sections[0]).toMatchObject({
      type: "hero",
      layout: "text_over_photo",
      headline: "Lancaster Men's Chorus",
      imageFileId: sampleUuid,
      imageCrop: { x: 40, y: 60 },
    });
    expect(sections[2]).toMatchObject({
      type: "rich_text",
      body: "Welcome to our choir.",
    });
  });

  it("preserves explicit empty homeSections without regenerating legacy sections", () => {
    expect(
      normalizedHomeSections({
        homeSections: [],
        heroHeadline: "Legacy",
        heroSubtitle: "Legacy",
        heroFileId: null,
        aboutUsText: "Legacy",
      }),
    ).toEqual([]);
  });

  it("synthesizes legacy custom page body and checks section content availability", () => {
    expect(normalizedPageSections({ body: "Our story" })).toEqual([
      { id: "legacy-page-body", type: "rich_text", hidden: false, heading: "", body: "Our story" },
    ]);
    expect(normalizedPageSections({ title: "Our History", body: "Our story" })).toEqual([
      {
        id: "legacy-page-header",
        type: "hero",
        hidden: false,
        layout: "text_only",
        headline: "Our History",
        subtitle: "",
        imageFileId: null,
        imageAlt: "",
        imageCrop: { x: 50, y: 50 },
        buttons: [],
      },
      { id: "legacy-page-body", type: "rich_text", hidden: false, heading: "", body: "Our story" },
    ]);
    expect(websitePageHasContent({ body: "" })).toBe(false);
    expect(websitePageHasContent({ body: "Hello" })).toBe(true);
    expect(
      websitePageHasContent({
        body: "",
        sections: [
          {
            id: "s-1",
            type: "photo_gallery",
            hidden: false,
            heading: "Photos",
            items: [{ id: "p-1", fileId: sampleUuid, alt: "Choir on stage", caption: "" }],
          },
        ],
      }),
    ).toBe(true);
    expect(
      websitePageHasContent({
        body: "",
        sections: [
          {
            id: "s-1",
            type: "photo_gallery",
            hidden: true,
            heading: "Hidden",
            items: [{ id: "p-1", fileId: sampleUuid, alt: "Choir on stage", caption: "" }],
          },
        ],
      }),
    ).toBe(false);
  });

  it("validates safe button destinations and rejects unsafe URLs or document paths", () => {
    expect(
      websiteButtonDestinationSchema.safeParse({
        kind: "external",
        url: "https://example.org/choir",
        newTab: true,
      }).success,
    ).toBe(true);
    expect(
      websiteButtonDestinationSchema.safeParse({
        kind: "external",
        url: "javascript:alert(1)",
        newTab: true,
      }).success,
    ).toBe(false);
    expect(
      websiteButtonDestinationSchema.safeParse({
        kind: "external",
        url: "http://example.org",
        newTab: true,
      }).success,
    ).toBe(false);
    expect(
      websiteButtonDestinationSchema.safeParse({
        kind: "document",
        downloadPath: "/api/public/documents/program.pdf",
      }).success,
    ).toBe(true);
    expect(
      websiteButtonDestinationSchema.safeParse({
        kind: "document",
        downloadPath: "/api/organization/files/secret",
      }).success,
    ).toBe(false);
  });

  it("rejects duplicate section IDs and validates full settings with theme and links", () => {
    const duplicate = websiteSectionsSchema.safeParse([
      { id: "dup", type: "divider", hidden: false, style: "line" },
      { id: "dup", type: "divider", hidden: false, style: "space" },
    ]);
    expect(duplicate.success).toBe(false);

    const valid = publicWebsiteSettingsRequestSchema.safeParse({
      theme: {
        accentColor: "#2563eb",
        surfaceTheme: "dark",
        defaultHeroLayout: "photo_above_text",
      },
      externalNavigationLinks: [
        { id: "ext-1", label: "Merch Store", url: "https://store.example.org", newTab: true },
      ],
      socialLinks: [
        { id: "soc-1", platform: "youtube", label: "YouTube", url: "https://youtube.com/@choir" },
      ],
      homeSections: [
        {
          id: "hero-1",
          type: "hero",
          hidden: false,
          layout: "photo_beside_text",
          headline: "Spring Concert",
          subtitle: "May 12 at Symphony Hall",
          imageFileId: sampleUuid,
          imageAlt: "Chorus performing",
          imageCrop: { x: 50, y: 40, zoom: 1.4 },
          buttons: [
            {
              id: "btn-1",
              label: "Buy tickets",
              style: "primary",
              destination: { kind: "tickets" },
            },
          ],
        },
        {
          id: "feat-1",
          type: "featured_performance",
          hidden: false,
          heading: "Next Concert",
          mode: "next_upcoming",
          performanceId: null,
        },
      ],
    });
    expect(valid.success).toBe(true);
  });

  it("supports email_signup button destinations and performances page sections", () => {
    expect(websiteButtonDestinationSchema.safeParse({ kind: "email_signup" }).success).toBe(true);
    const parsed = publicWebsiteSettingsRequestSchema.safeParse({
      performancesTopSections: [
        {
          id: "perf-top-1",
          type: "announcement",
          hidden: false,
          heading: "Stay in the loop",
          body: "Join our mailing list for next season.",
          tone: "accent",
          button: {
            id: "btn-signup",
            label: "Join our email list",
            style: "primary",
            destination: { kind: "email_signup" },
          },
        },
      ],
      performancesBottomSections: [
        {
          id: "perf-bottom-1",
          type: "rich_text",
          hidden: false,
          heading: "Venue info",
          body: "Doors open 30 minutes before curtain.",
        },
      ],
      performancesSectionsOnlyWhenNoUpcoming: true,
    });
    expect(parsed.success).toBe(true);
  });
});
