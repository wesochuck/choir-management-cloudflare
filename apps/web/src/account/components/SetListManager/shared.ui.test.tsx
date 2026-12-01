import {
  organizationEventSchema,
  organizationMusicPieceSchema,
  organizationVenueSchema,
  type OrganizationEvent,
  type OrganizationMusicPiece,
  type OrganizationVenue,
} from "@choir/contracts";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SetListPreview } from "./shared";
import type { SetListItem } from "./types";
import { setListDocumentText } from "./utils";
import { SetListItemSummaryText } from "./view";

function piece(overrides: Partial<OrganizationMusicPiece> = {}): OrganizationMusicPiece {
  return organizationMusicPieceSchema.parse({
    composer: "Greg Gilpin",
    createdAt: "2026-01-15T12:00:00.000Z",
    durationSeconds: 195,
    notes: "",
    title: "A Holiday Road of Carols",
    updatedAt: "2026-01-15T12:00:00.000Z",
    ...overrides,
    id: overrides.id ?? "11111111-1111-4111-8111-111111111111",
  });
}

describe("SetListPreview credit formatting", () => {
  const event: OrganizationEvent = organizationEventSchema.parse({
    createdAt: "2026-08-01T12:00:00.000Z",
    id: "5f7d9d3e-0b5a-4a8e-9d0e-1a2b3c4d5e6f",
    location: "Community Hall",
    setList: [],
    startsAt: "2026-12-05T19:30:00.000Z",
    title: "Winter Concert",
    type: "Performance",
    updatedAt: "2026-08-01T12:00:00.000Z",
  });

  const pieceBoth = piece({
    arranger: "Peter J. Wilhousky",
    composer: "Mykola Leontovych",
    id: "11111111-1111-4111-8111-111111111111",
    title: "Carol of the Bells",
  });

  const pieceComposerOnly = piece({
    arranger: "",
    composer: "George Frideric Handel",
    id: "22222222-2222-4222-8222-222222222222",
    title: "Messiah",
  });

  const pieceArrangerOnly = piece({
    arranger: "Moses Hogan",
    composer: "",
    id: "33333333-3333-4333-8333-333333333333",
    title: "Elijah Rock",
  });

  const pieceNeither = piece({
    arranger: "",
    composer: "",
    id: "44444444-4444-4444-8444-444444444444",
    title: "Traditional Chants",
  });

  const catalog = [pieceBoth, pieceComposerOnly, pieceArrangerOnly, pieceNeither];

  it("shows only the arranger with 'arr. ' prefix when both arranger and composer exist", () => {
    const items: SetListItem[] = [
      { id: "item-1", pieceId: pieceBoth.id, title: pieceBoth.title, type: "song" },
    ];
    const { container } = render(<SetListPreview event={event} items={items} music={catalog} />);
    const composerSpan = container.querySelector(".set-list-preview__composer");
    expect(composerSpan).not.toBeNull();
    expect(composerSpan?.textContent).toBe("arr. Peter J. Wilhousky");
    expect(container.textContent).not.toContain("Mykola Leontovych");
  });

  it("shows only the arranger with 'arr. ' prefix when only arranger exists", () => {
    const items: SetListItem[] = [
      { id: "item-1", pieceId: pieceArrangerOnly.id, title: pieceArrangerOnly.title, type: "song" },
    ];
    const { container } = render(<SetListPreview event={event} items={items} music={catalog} />);
    const composerSpan = container.querySelector(".set-list-preview__composer");
    expect(composerSpan?.textContent).toBe("arr. Moses Hogan");
  });

  it("shows composer with no prefix when only composer exists", () => {
    const items: SetListItem[] = [
      { id: "item-1", pieceId: pieceComposerOnly.id, title: pieceComposerOnly.title, type: "song" },
    ];
    const { container } = render(<SetListPreview event={event} items={items} music={catalog} />);
    const composerSpan = container.querySelector(".set-list-preview__composer");
    expect(composerSpan?.textContent).toBe("George Frideric Handel");
  });

  it("omits the credit element when neither arranger nor composer exists", () => {
    const items: SetListItem[] = [
      { id: "item-1", pieceId: pieceNeither.id, title: pieceNeither.title, type: "song" },
    ];
    const { container } = render(<SetListPreview event={event} items={items} music={catalog} />);
    const composerSpan = container.querySelector(".set-list-preview__composer");
    expect(composerSpan).toBeNull();
  });

  it("omits credit element when credit fields contain only whitespace", () => {
    const customItemWhitespace: SetListItem = {
      composer: "   ",
      id: "item-1",
      title: "Whitespace Song",
      type: "song",
    };
    const { container } = render(
      <SetListPreview event={event} items={[customItemWhitespace]} music={[]} />,
    );
    const composerSpan = container.querySelector(".set-list-preview__composer");
    expect(composerSpan).toBeNull();
  });

  it("renders intermission items without credit", () => {
    const items: SetListItem[] = [{ id: "item-1", title: "Intermission", type: "intermission" }];
    const { container } = render(<SetListPreview event={event} items={items} music={catalog} />);
    expect(screen.getByText("Intermission")).toBeDefined();
    const composerSpan = container.querySelector(".set-list-preview__composer");
    expect(composerSpan).toBeNull();
  });

  it("omits Quick Cues from the printed program preview", () => {
    const items: SetListItem[] = [
      { id: "item-1", title: "First Song", type: "song" },
      {
        cueInstruction: "Proceed directly to the next piece",
        cueKind: "quick",
        id: "cue-1",
        notes: "Internal cue note",
        title: "No Announcements",
        type: "intermission",
      },
      { id: "item-2", title: "Second Song", type: "song" },
    ];

    render(<SetListPreview event={event} items={items} music={[]} showNotes />);

    expect(screen.getByText("1. First Song")).toBeDefined();
    expect(screen.getByText("2. Second Song")).toBeDefined();
    expect(screen.queryByText("No Announcements")).toBeNull();
    expect(screen.queryByText("Proceed directly to the next piece")).toBeNull();
    expect(screen.queryByText("Internal cue note")).toBeNull();
  });

  it("matches copied text credit precedence across all scenarios", () => {
    const items: SetListItem[] = [
      { id: "item-1", pieceId: pieceBoth.id, title: pieceBoth.title, type: "song" },
      { id: "item-2", pieceId: pieceComposerOnly.id, title: pieceComposerOnly.title, type: "song" },
      { id: "item-3", pieceId: pieceArrangerOnly.id, title: pieceArrangerOnly.title, type: "song" },
      { id: "item-4", pieceId: pieceNeither.id, title: pieceNeither.title, type: "song" },
      { id: "item-5", title: "Intermission", type: "intermission" },
    ];
    const { container } = render(<SetListPreview event={event} items={items} music={catalog} />);
    const previewCredits = Array.from(container.querySelectorAll(".set-list-preview__song")).map(
      (songEl) => songEl.querySelector(".set-list-preview__composer")?.textContent ?? null,
    );

    const text = setListDocumentText(event, items, catalog);
    expect(previewCredits).toEqual([
      "arr. Peter J. Wilhousky",
      "George Frideric Handel",
      "arr. Moses Hogan",
      null,
    ]);

    expect(text).toContain("1. Carol of the Bells ~ arr. Peter J. Wilhousky");
    expect(text).toContain("2. Messiah ~ George Frideric Handel");
    expect(text).toContain("3. Elijah Rock ~ arr. Moses Hogan");
    expect(text).toContain("4. Traditional Chants");
    expect(text).toContain("Intermission");
  });
});

describe("SetListItemSummaryText (Admin Set List Builder)", () => {
  it("renders both composer and arranger when both exist without recording status", () => {
    const { container } = render(
      <SetListItemSummaryText
        arranger="Peter J. Wilhousky"
        composer="Mykola Leontovych"
        duration="1:52"
        isSong={true}
        itemNotes=""
      />,
    );
    expect(container.textContent).toBe("Mykola Leontovych · arr. Peter J. Wilhousky · 1:52");
    expect(container.textContent).not.toContain("Recording");
  });

  it("renders composer only without prefix when arranger is absent", () => {
    const { container } = render(
      <SetListItemSummaryText
        arranger=""
        composer="George Frideric Handel"
        duration="3:45"
        isSong={true}
        itemNotes=""
      />,
    );
    expect(container.textContent).toBe("George Frideric Handel · 3:45");
    expect(container.textContent).not.toContain("arr.");
  });

  it("renders arranger only with 'arr. ' prefix when composer is absent", () => {
    const { container } = render(
      <SetListItemSummaryText
        arranger="Moses Hogan"
        composer=""
        duration="2:10"
        isSong={true}
        itemNotes=""
      />,
    );
    expect(container.textContent).toBe("arr. Moses Hogan · 2:10");
  });

  it("renders only duration when neither composer nor arranger exists", () => {
    const { container } = render(
      <SetListItemSummaryText arranger="" composer="" duration="4:00" isSong={true} itemNotes="" />,
    );
    expect(container.textContent).toBe("4:00");
    expect(container.textContent).not.toContain("· 4:00");
  });

  it("does not render composer or arranger credits for intermission/non-song items", () => {
    const { container } = render(
      <SetListItemSummaryText
        arranger="Should Not Appear"
        composer="Should Not Appear"
        duration="15:00"
        isSong={false}
        itemNotes=""
      />,
    );
    expect(container.textContent).not.toContain("Should Not Appear");
    expect(container.textContent).toBe("15:00");
  });

  it("explicitly contrasts Admin Builder against Print & Copy for the same song", () => {
    const composer = "Mykola Leontovych";
    const arranger = "Peter J. Wilhousky";

    // 1. Admin Builder shows both:
    const { container: adminContainer } = render(
      <SetListItemSummaryText
        arranger={arranger}
        composer={composer}
        duration="1:52"
        isSong={true}
        itemNotes=""
      />,
    );
    expect(adminContainer.textContent).toBe("Mykola Leontovych · arr. Peter J. Wilhousky · 1:52");

    // 2. Print & Copy shows only arranger (arranger-first rule):
    const items: SetListItem[] = [
      {
        id: "item-1",
        pieceId: "11111111-1111-4111-8111-111111111111",
        title: "Carol of the Bells",
        type: "song",
      },
    ];
    const catalog = [
      piece({
        arranger,
        composer,
        id: "11111111-1111-4111-8111-111111111111",
        title: "Carol of the Bells",
      }),
    ];
    const event = organizationEventSchema.parse({
      createdAt: "2026-08-01T12:00:00.000Z",
      id: "5f7d9d3e-0b5a-4a8e-9d0e-1a2b3c4d5e6f",
      location: "Hall",
      setList: [],
      startsAt: "2026-12-05T19:30:00.000Z",
      title: "Concert",
      type: "Performance",
      updatedAt: "2026-08-01T12:00:00.000Z",
    });

    const { container: printContainer } = render(
      <SetListPreview event={event} items={items} music={catalog} />,
    );
    const printCredit = printContainer.querySelector(".set-list-preview__composer")?.textContent;
    expect(printCredit).toBe("arr. Peter J. Wilhousky");
    expect(printCredit).not.toContain("Mykola Leontovych");
  });
});

describe("SetListPreview venue rendering", () => {
  const venueId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
  const venue: OrganizationVenue = organizationVenueSchema.parse({
    address: "123 Main St",
    createdAt: "2026-01-01T00:00:00.000Z",
    id: venueId,
    name: "Fairfield Christian Church",
    updatedAt: "2026-01-01T00:00:00.000Z",
  });

  const eventWithVenueId: OrganizationEvent = organizationEventSchema.parse({
    createdAt: "2026-08-01T12:00:00.000Z",
    id: "5f7d9d3e-0b5a-4a8e-9d0e-1a2b3c4d5e6f",
    location: "",
    setList: [],
    startsAt: "2026-12-13T15:00:00.000Z",
    title: "2026 Christmas Concert",
    type: "Performance",
    updatedAt: "2026-08-01T12:00:00.000Z",
    venueId,
  });

  const eventWithLocation: OrganizationEvent = organizationEventSchema.parse({
    createdAt: "2026-08-01T12:00:00.000Z",
    id: "6f7d9d3e-0b5a-4a8e-9d0e-1a2b3c4d5e6f",
    location: "Community Hall",
    setList: [],
    startsAt: "2026-12-13T15:00:00.000Z",
    title: "Winter Festival",
    type: "Performance",
    updatedAt: "2026-08-01T12:00:00.000Z",
    venueId: null,
  });

  const eventWithoutVenue: OrganizationEvent = organizationEventSchema.parse({
    createdAt: "2026-08-01T12:00:00.000Z",
    id: "7f7d9d3e-0b5a-4a8e-9d0e-1a2b3c4d5e6f",
    location: "",
    setList: [],
    startsAt: "2026-12-13T15:00:00.000Z",
    title: "Pop-Up Concert",
    type: "Performance",
    updatedAt: "2026-08-01T12:00:00.000Z",
    venueId: null,
  });

  it("renders venue name in header when event has venueId matching venues", () => {
    const { container } = render(
      <SetListPreview event={eventWithVenueId} items={[]} music={[]} venues={[venue]} />,
    );
    const headerP = container.querySelector(".set-list-preview__header p");
    expect(headerP?.textContent).toContain("Fairfield Christian Church");
  });

  it("renders location in header when event has location", () => {
    const { container } = render(
      <SetListPreview event={eventWithLocation} items={[]} music={[]} />,
    );
    const headerP = container.querySelector(".set-list-preview__header p");
    expect(headerP?.textContent).toContain("Community Hall");
  });

  it("renders only date and time when neither venue nor location is set", () => {
    const { container } = render(
      <SetListPreview event={eventWithoutVenue} items={[]} music={[]} />,
    );
    const headerP = container.querySelector(".set-list-preview__header p");
    expect(headerP?.textContent).not.toContain("|");
  });
});

describe("SetListPreview multi-movement works", () => {
  const event = organizationEventSchema.parse({
    createdAt: "2026-08-01T12:00:00.000Z",
    id: "5f7d9d3e-0b5a-4a8e-9d0e-1a2b3c4d5e6f",
    location: "Hall",
    setList: [],
    startsAt: "2026-11-15T15:00:00.000Z",
    title: "Choral Concert",
    type: "Performance",
    updatedAt: "2026-08-01T12:00:00.000Z",
  });

  const sunriseMass = piece({
    composer: "Ola Gjeilo",
    id: "10000000-0000-4000-8000-000000000001",
    title: "Sunrise Mass",
  });

  const spheres = piece({
    arranger: "Dan Forrest",
    composer: "Ola Gjeilo",
    id: "10000000-0000-4000-8000-000000000002",
    parentId: sunriseMass.id,
    title: "The Spheres",
  });

  const sunrise = piece({
    composer: "Ola Gjeilo",
    id: "10000000-0000-4000-8000-000000000003",
    parentId: sunriseMass.id,
    title: "Sunrise",
  });

  const sealLullaby = piece({
    composer: "Eric Whitacre",
    id: "20000000-0000-4000-8000-000000000001",
    title: "The Seal Lullaby",
  });

  const catalog = [sunriseMass, spheres, sunrise, sealLullaby];

  it("uses uninterrupted movement timing in both the preview and exported document", () => {
    const items: SetListItem[] = [
      { id: "1", pieceId: spheres.id, title: spheres.title, type: "song" },
      { id: "2", pieceId: sunrise.id, title: sunrise.title, type: "song" },
      { id: "3", pieceId: sealLullaby.id, title: sealLullaby.title, type: "song" },
    ];
    render(
      <SetListPreview event={event} items={items} music={catalog} defaultTransitionSeconds={30} />,
    );
    expect(screen.getByText("Estimated runtime: 10:15")).toBeVisible();
    expect(setListDocumentText(event, items, catalog, false, 30)).toContain(
      "Estimated runtime: 10:15",
    );
  });

  it("renders parent + movements as a grouped work with indented unnumbered movements", () => {
    const items: SetListItem[] = [
      { id: "1", pieceId: sunriseMass.id, title: "Sunrise Mass", type: "song" },
      { id: "2", pieceId: spheres.id, title: "The Spheres", type: "song" },
      { id: "3", pieceId: sunrise.id, title: "Sunrise", type: "song" },
      { id: "4", pieceId: sealLullaby.id, title: "The Seal Lullaby", type: "song" },
    ];

    const { container } = render(<SetListPreview event={event} items={items} music={catalog} />);
    const groupEl = container.querySelector(".set-list-preview__song--group");
    expect(groupEl).not.toBeNull();
    expect(groupEl?.textContent).toContain("1. Sunrise Mass");
    expect(groupEl?.textContent).toContain("Ola Gjeilo");

    const movements = groupEl?.querySelectorAll(".set-list-preview__movement");
    expect(movements).toHaveLength(2);
    expect(movements?.[0]?.textContent).toContain("The Spheres");
    expect(movements?.[0]?.textContent).toContain("arr. Dan Forrest");
    expect(movements?.[1]?.textContent).toContain("Sunrise");
    // movement 2 shares parent composer, so its credit is omitted
    expect(movements?.[1]?.querySelector(".set-list-preview__composer")).toBeNull();

    // The next song gets program number 2
    const allSongs = container.querySelectorAll(
      ".set-list-preview__items > .set-list-preview__song",
    );
    expect(allSongs).toHaveLength(2);
    expect(allSongs[1]?.textContent).toContain("2. The Seal Lullaby");
  });

  it("renders derived parent heading when contiguous movements appear without explicit parent item", () => {
    const items: SetListItem[] = [
      { id: "1", pieceId: spheres.id, title: "The Spheres", type: "song" },
      { id: "2", pieceId: sunrise.id, title: "Sunrise", type: "song" },
      { id: "3", pieceId: sealLullaby.id, title: "The Seal Lullaby", type: "song" },
    ];

    const { container } = render(<SetListPreview event={event} items={items} music={catalog} />);
    const groupEl = container.querySelector(".set-list-preview__song--group");
    expect(groupEl?.textContent).toContain("1. Sunrise Mass");
    expect(groupEl?.textContent).toContain("The Spheres");
    expect(groupEl?.textContent).toContain("Sunrise");

    const nextSong = container.querySelectorAll(
      ".set-list-preview__items > .set-list-preview__song",
    )[1];
    expect(nextSong?.textContent).toContain("2. The Seal Lullaby");
  });

  it("renders single movement as standalone with 'from <Parent Title>' context", () => {
    const items: SetListItem[] = [
      { id: "1", pieceId: sunrise.id, title: "Sunrise", type: "song" },
      { id: "2", pieceId: sealLullaby.id, title: "The Seal Lullaby", type: "song" },
    ];

    const { container } = render(<SetListPreview event={event} items={items} music={catalog} />);
    const firstSong = container.querySelectorAll(
      ".set-list-preview__items > .set-list-preview__song",
    )[0];
    expect(firstSong?.textContent).toContain("1. Sunrise");
    const fromParent = firstSong?.querySelector(".set-list-preview__from-parent");
    expect(fromParent?.textContent).toBe("from Sunrise Mass");

    const secondSong = container.querySelectorAll(
      ".set-list-preview__items > .set-list-preview__song",
    )[1];
    expect(secondSong?.textContent).toContain("2. The Seal Lullaby");
    expect(secondSong?.querySelector(".set-list-preview__from-parent")).toBeNull();
  });

  it("renders Soloist for one featured performer and Soloists for multiple across standalone and grouped items", () => {
    const items: SetListItem[] = [
      {
        id: "1",
        isFeaturedNumber: true,
        performerCredits: [{ displayName: "Alice Smith", kind: "guest" }],
        pieceId: sunriseMass.id,
        title: "Sunrise Mass",
        type: "song",
      },
      {
        id: "2",
        isFeaturedNumber: true,
        performerCredits: [
          { displayName: "Alice Smith", kind: "guest" },
          { displayName: "Bob Jones", kind: "guest" },
        ],
        pieceId: spheres.id,
        title: "The Spheres",
        type: "song",
      },
      {
        id: "3",
        isFeaturedNumber: true,
        performerCredits: [{ displayName: "Morgan Lee", kind: "guest" }],
        pieceId: sunrise.id,
        title: "Sunrise",
        type: "song",
      },
      {
        id: "4",
        isFeaturedNumber: true,
        performerCredits: [
          { displayName: "Taylor Kim", kind: "guest" },
          { displayName: "Jordan Patel", kind: "guest" },
        ],
        pieceId: sealLullaby.id,
        title: "The Seal Lullaby",
        type: "song",
      },
    ];

    const { container } = render(<SetListPreview event={event} items={items} music={catalog} />);
    const labels = [...container.querySelectorAll(".set-list-preview__group")].map(
      (element) => element.textContent,
    );
    expect(labels).toEqual([
      "Soloist — Alice Smith",
      "Soloists — Alice Smith, Bob Jones",
      "Soloist — Morgan Lee",
      "Soloists — Taylor Kim, Jordan Patel",
    ]);
    expect(container.textContent).not.toContain("Group —");
  });
});
