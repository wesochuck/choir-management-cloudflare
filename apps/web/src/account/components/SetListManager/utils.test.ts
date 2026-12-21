import {
  organizationEventSchema,
  organizationMusicPieceSchema,
  organizationVenueSchema,
  type OrganizationEvent,
  type OrganizationMusicPiece,
  type OrganizationVenue,
} from "@choir/contracts";
import { describe, expect, it } from "vitest";

import {
  displayEvent,
  effectiveSetListItemArranger,
  effectiveSetListItemComposer,
  effectiveSetListItemDuration,
  effectiveSetListItemDurationSeconds,
  effectiveSetListItemNotes,
  formatPracticePlayerExpiration,
  formatTimingCompactDuration,
  formatTimingHeroDuration,
  musicPiecesForSetListItem,
  resolveEventVenueName,
  resolveSetListPreferredPracticeTrack,
  setListBuilderCredit,
  setListDocumentText,
  setListItemEditError,
  setListItemForEdit,
  setListItemRecordingStatus,
  setListPreviewRows,
  setListPrintedCredit,
  setListItemLinkStatus,
  setListLibraryCoverage,
  setListRecordingCoverage,
} from "./utils";
import type { SetListItem } from "./types";

const pieceId = "3f7d9d3e-0b5a-4a8e-9d0e-1a2b3c4d5e6f";
const otherPieceId = "4f7d9d3e-0b5a-4a8e-9d0e-1a2b3c4d5e6f";

function piece(overrides: Partial<OrganizationMusicPiece> = {}): OrganizationMusicPiece {
  return organizationMusicPieceSchema.parse({
    composer: "Greg Gilpin",
    createdAt: "2026-01-15T12:00:00.000Z",
    durationSeconds: 195,
    notes: "Key change after the second verse. Acknowledge the accompanist.",
    title: "A Holiday Road of Carols",
    updatedAt: "2026-01-15T12:00:00.000Z",
    ...overrides,
    id: overrides.id ?? pieceId,
  });
}

const music = [piece()];

describe("effectiveSetListItemNotes", () => {
  it("prefers the item's own notes over the linked library piece notes", () => {
    const item: SetListItem = {
      id: "item-1",
      notes: "Announce the arranger before this one.",
      pieceId,
      title: "A Holiday Road of Carols",
      type: "song",
    };
    expect(effectiveSetListItemNotes(item, music)).toBe("Announce the arranger before this one.");
  });

  it("falls back to the linked library piece notes when item notes are blank", () => {
    const item: SetListItem = {
      id: "item-1",
      notes: "   ",
      pieceId,
      title: "A Holiday Road of Carols",
      type: "song",
    };
    expect(effectiveSetListItemNotes(item, music)).toBe(
      "Key change after the second verse. Acknowledge the accompanist.",
    );
  });

  it("uses item notes when no library piece is linked", () => {
    const item: SetListItem = {
      id: "item-1",
      notes: "Intermission lasts ten minutes.",
      title: "Intermission",
      type: "intermission",
    };
    expect(effectiveSetListItemNotes(item, music)).toBe("Intermission lasts ten minutes.");
  });

  it("returns an empty string when neither item nor library notes exist", () => {
    const item: SetListItem = {
      id: "item-1",
      pieceId: otherPieceId,
      title: "Unlinked",
      type: "song",
    };
    expect(effectiveSetListItemNotes(item, music)).toBe("");
  });
});

describe("setListDocumentText notes", () => {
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

  const items: SetListItem[] = [
    { id: "item-1", pieceId, title: "A Holiday Road of Carols", type: "song" },
    {
      id: "item-2",
      notes: "Serve refreshments in the lobby.",
      title: "Intermission",
      type: "intermission",
    },
  ];

  it("omits notes by default so the shared copy stays compact", () => {
    const text = setListDocumentText(event, items, music);
    expect(text).toContain("1. A Holiday Road of Carols ~ Greg Gilpin");
    expect(text).not.toContain("Notes:");
  });

  it("appends linked library notes and custom entry notes when enabled", () => {
    const text = setListDocumentText(event, items, music, true);
    expect(text).toContain(
      "   Notes: Key change after the second verse. Acknowledge the accompanist.",
    );
    expect(text).toContain("Intermission");
    expect(text).toContain("   Notes: Serve refreshments in the lobby.");
  });

  it("indents continuation lines of multi-line notes", () => {
    const multiLine: SetListItem[] = [
      {
        id: "item-1",
        notes: "First line.\nSecond line.",
        title: "Intermission",
        type: "intermission",
      },
    ];
    const text = setListDocumentText(event, multiLine, [], true);
    expect(text).toContain("   Notes: First line.\n   Second line.");
  });
});

describe("resolveEventVenueName and setListDocumentText venue", () => {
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

  const eventWithLocationOnly: OrganizationEvent = organizationEventSchema.parse({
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

  const eventWithNoVenue: OrganizationEvent = organizationEventSchema.parse({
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

  it("resolves venue name from venues list when event has venueId", () => {
    expect(resolveEventVenueName(eventWithVenueId, [venue])).toBe("Fairfield Christian Church");
  });

  it("falls back to location when venueId is null or not found in venues", () => {
    expect(resolveEventVenueName(eventWithLocationOnly, [venue])).toBe("Community Hall");
    expect(resolveEventVenueName(eventWithLocationOnly, [])).toBe("Community Hall");
    expect(resolveEventVenueName(eventWithVenueId, [])).toBeUndefined();
  });

  it("returns undefined when neither venue nor location is available", () => {
    expect(resolveEventVenueName(eventWithNoVenue, [venue])).toBeUndefined();
  });

  it("formats Venue line with venue name in setListDocumentText when venue is resolved", () => {
    const text = setListDocumentText(eventWithVenueId, [], [], false, undefined, [venue]);
    expect(text).toContain("Set List: 2026 Christmas Concert");
    expect(text).toContain("Venue: Fairfield Christian Church");
  });

  it("formats Venue line with fallback location in setListDocumentText", () => {
    const text = setListDocumentText(eventWithLocationOnly, [], []);
    expect(text).toContain("Venue: Community Hall");
  });

  it("formats Venue line with dash in setListDocumentText when no venue exists", () => {
    const text = setListDocumentText(eventWithNoVenue, [], []);
    expect(text).toContain("Venue: —");
  });
});

describe("setListPrintedCredit", () => {
  it("prefers arranger over composer and adds 'arr. ' prefix when both exist", () => {
    expect(setListPrintedCredit("Jane Doe", "John Smith")).toBe("arr. Jane Doe");
  });

  it("shows arranger with 'arr. ' prefix when composer is absent", () => {
    expect(setListPrintedCredit("Jane Doe", undefined)).toBe("arr. Jane Doe");
    expect(setListPrintedCredit("Jane Doe", "")).toBe("arr. Jane Doe");
    expect(setListPrintedCredit("Jane Doe", null)).toBe("arr. Jane Doe");
  });

  it("shows composer with no prefix when arranger is absent", () => {
    expect(setListPrintedCredit(undefined, "John Smith")).toBe("John Smith");
    expect(setListPrintedCredit("", "John Smith")).toBe("John Smith");
    expect(setListPrintedCredit(null, "John Smith")).toBe("John Smith");
  });

  it("returns empty string when neither arranger nor composer exists", () => {
    expect(setListPrintedCredit(undefined, undefined)).toBe("");
    expect(setListPrintedCredit("", "")).toBe("");
    expect(setListPrintedCredit(null, null)).toBe("");
  });

  it("trims surrounding whitespace from arranger and composer", () => {
    expect(setListPrintedCredit("  Jane Doe  ", "  John Smith  ")).toBe("arr. Jane Doe");
    expect(setListPrintedCredit("   ", "  John Smith  ")).toBe("John Smith");
  });

  it("treats whitespace-only values as absent", () => {
    expect(setListPrintedCredit("   ", "   ")).toBe("");
  });
});

describe("setListBuilderCredit", () => {
  it("shows both composer and arranger with 'arr. ' prefix when both exist", () => {
    expect(setListBuilderCredit("Stephen Paulus", "Mark Hayes")).toBe(
      "Stephen Paulus · arr. Mark Hayes",
    );
  });

  it("shows composer with no prefix when arranger is absent", () => {
    expect(setListBuilderCredit("John Smith", undefined)).toBe("John Smith");
    expect(setListBuilderCredit("John Smith", "")).toBe("John Smith");
    expect(setListBuilderCredit("John Smith", null)).toBe("John Smith");
  });

  it("shows arranger with 'arr. ' prefix when composer is absent", () => {
    expect(setListBuilderCredit(undefined, "Jane Doe")).toBe("arr. Jane Doe");
    expect(setListBuilderCredit("", "Jane Doe")).toBe("arr. Jane Doe");
    expect(setListBuilderCredit(null, "Jane Doe")).toBe("arr. Jane Doe");
  });

  it("returns undefined when neither arranger nor composer exists", () => {
    expect(setListBuilderCredit(undefined, undefined)).toBeUndefined();
    expect(setListBuilderCredit("", "")).toBeUndefined();
    expect(setListBuilderCredit(null, null)).toBeUndefined();
  });

  it("trims surrounding whitespace from composer and arranger", () => {
    expect(setListBuilderCredit("  Stephen Paulus  ", "  Mark Hayes  ")).toBe(
      "Stephen Paulus · arr. Mark Hayes",
    );
    expect(setListBuilderCredit("   ", "  Mark Hayes  ")).toBe("arr. Mark Hayes");
    expect(setListBuilderCredit("  Stephen Paulus  ", "   ")).toBe("Stephen Paulus");
  });

  it("treats whitespace-only values as absent", () => {
    expect(setListBuilderCredit("   ", "   ")).toBeUndefined();
  });

  it("intentionally differs from Print & Copy (arranger precedence) behavior", () => {
    const composer = "Stephen Paulus";
    const arranger = "Mark Hayes";

    // Admin Builder shows both:
    expect(setListBuilderCredit(composer, arranger)).toBe("Stephen Paulus · arr. Mark Hayes");

    // Print & Copy shows only arranger:
    expect(setListPrintedCredit(arranger, composer)).toBe("arr. Mark Hayes");
  });
});

describe("setListDocumentText credit precedence", () => {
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
    const text = setListDocumentText(event, items, catalog);
    expect(text).toContain("1. Carol of the Bells ~ arr. Peter J. Wilhousky");
    expect(text).not.toContain("Mykola Leontovych");
  });

  it("shows only the arranger with 'arr. ' prefix when only arranger exists", () => {
    const items: SetListItem[] = [
      { id: "item-1", pieceId: pieceArrangerOnly.id, title: pieceArrangerOnly.title, type: "song" },
    ];
    const text = setListDocumentText(event, items, catalog);
    expect(text).toContain("1. Elijah Rock ~ arr. Moses Hogan");
  });

  it("shows composer with no prefix when only composer exists", () => {
    const items: SetListItem[] = [
      { id: "item-1", pieceId: pieceComposerOnly.id, title: pieceComposerOnly.title, type: "song" },
    ];
    const text = setListDocumentText(event, items, catalog);
    expect(text).toContain("1. Messiah ~ George Frideric Handel");
  });

  it("shows no separator or credit when neither arranger nor composer exists", () => {
    const items: SetListItem[] = [
      { id: "item-1", pieceId: pieceNeither.id, title: pieceNeither.title, type: "song" },
    ];
    const text = setListDocumentText(event, items, catalog);
    expect(text).toContain("1. Traditional Chants");
    expect(text).not.toContain("~");
    expect(text).not.toContain("arr.");
  });

  it("trims surrounding whitespace and ignores whitespace-only credits", () => {
    const customItemWhitespace: SetListItem = {
      composer: "   ",
      id: "item-1",
      title: "Whitespace Song",
      type: "song",
    };
    const text = setListDocumentText(event, [customItemWhitespace], []);
    expect(text).toContain("1. Whitespace Song");
    expect(text).not.toContain("~");
    expect(text).not.toContain("arr.");
  });

  it("leaves intermission items without credit formatting", () => {
    const items: SetListItem[] = [
      { id: "item-1", pieceId: pieceBoth.id, title: pieceBoth.title, type: "song" },
      { id: "item-2", title: "Intermission", type: "intermission" },
    ];
    const text = setListDocumentText(event, items, catalog);
    expect(text).toContain("1. Carol of the Bells ~ arr. Peter J. Wilhousky");
    expect(text).toContain("Intermission");
  });
});

describe("setListPreviewRows notes", () => {
  it("carries the effective notes so the preview can render them", () => {
    const rows = setListPreviewRows(
      [{ id: "item-1", pieceId, title: "A Holiday Road of Carols", type: "song" }],
      music,
    );
    expect(rows[0]?.notes).toBe("Key change after the second verse. Acknowledge the accompanist.");
  });
});

describe("effectiveSetListItemDuration and effectiveSetListItemDurationSeconds", () => {
  it("prefers the item's own duration over the library piece duration", () => {
    const item: SetListItem = {
      duration: "4:15",
      id: "item-1",
      pieceId,
      title: "A Holiday Road of Carols",
      type: "song",
    };
    expect(effectiveSetListItemDuration(item, music)).toBe("4:15");
    expect(effectiveSetListItemDurationSeconds(item, music)).toBe(255);
  });

  it("falls back to the linked library piece duration when item duration is absent or blank", () => {
    const item: SetListItem = {
      id: "item-1",
      pieceId,
      title: "A Holiday Road of Carols",
      type: "song",
    };
    expect(effectiveSetListItemDuration(item, music)).toBe("3:15");
    expect(effectiveSetListItemDurationSeconds(item, music)).toBe(195);
  });

  it("uses custom entry duration without a linked piece", () => {
    const item: SetListItem = {
      duration: "10 min",
      id: "item-2",
      title: "Intermission",
      type: "intermission",
    };
    expect(effectiveSetListItemDuration(item, music)).toBe("10:00");
    expect(effectiveSetListItemDurationSeconds(item, music)).toBe(600);
  });

  it("returns undefined and 0 when neither item nor library piece has a duration", () => {
    const item: SetListItem = {
      id: "item-3",
      pieceId: otherPieceId,
      title: "Unknown Piece",
      type: "song",
    };
    expect(effectiveSetListItemDuration(item, music)).toBeUndefined();
    expect(effectiveSetListItemDurationSeconds(item, music)).toBe(0);
  });
});

describe("effectiveSetListItemComposer", () => {
  it("prefers item's own composer", () => {
    const item: SetListItem = {
      composer: "Custom Composer",
      id: "item-1",
      pieceId,
      title: "A Holiday Road of Carols",
      type: "song",
    };
    expect(effectiveSetListItemComposer(item, music)).toBe("Custom Composer");
  });

  it("falls back to linked library piece composer", () => {
    const item: SetListItem = {
      id: "item-1",
      pieceId,
      title: "A Holiday Road of Carols",
      type: "song",
    };
    expect(effectiveSetListItemComposer(item, music)).toBe("Greg Gilpin");
  });

  it("returns undefined for intermission items", () => {
    const item: SetListItem = {
      composer: "Someone",
      id: "item-2",
      title: "Intermission",
      type: "intermission",
    };
    expect(effectiveSetListItemComposer(item, music)).toBeUndefined();
  });
});

describe("effectiveSetListItemArranger", () => {
  const musicWithArranger = [
    piece({
      arranger: "Mark Hayes",
      id: pieceId,
      title: "The Road Home",
    }),
  ];

  it("falls back to linked library piece arranger", () => {
    const item: SetListItem = {
      id: "item-1",
      pieceId,
      title: "The Road Home",
      type: "song",
    };
    expect(effectiveSetListItemArranger(item, musicWithArranger)).toBe("Mark Hayes");
  });

  it("returns undefined when linked piece has no arranger", () => {
    const item: SetListItem = {
      id: "item-1",
      pieceId,
      title: "The Road Home",
      type: "song",
    };
    expect(effectiveSetListItemArranger(item, [piece({ arranger: "" })])).toBeUndefined();
  });

  it("returns undefined for intermission items", () => {
    const item: SetListItem = {
      id: "item-2",
      pieceId,
      title: "Intermission",
      type: "intermission",
    };
    expect(effectiveSetListItemArranger(item, musicWithArranger)).toBeUndefined();
  });
});

describe("setListItemForEdit", () => {
  it("falls back to item duration if linked piece duration is null", () => {
    const musicWithoutDuration = [piece({ durationSeconds: null })];
    const item: SetListItem = {
      duration: "2:45",
      id: "item-1",
      pieceId,
      title: "A Holiday Road of Carols",
      type: "song",
    };
    const edited = setListItemForEdit(item, musicWithoutDuration);
    expect(edited.duration).toBe("2:45");
  });

  it("uses linked piece duration when present", () => {
    const item: SetListItem = {
      id: "item-1",
      pieceId,
      title: "A Holiday Road of Carols",
      type: "song",
    };
    const edited = setListItemForEdit(item, music);
    expect(edited.duration).toBe("3:15");
  });
});

describe("musicPiecesForSetListItem", () => {
  it("returns empty array when item has no pieceId", () => {
    const item: SetListItem = { id: "item-1", title: "Custom Song", type: "song" };
    expect(musicPiecesForSetListItem(item, music)).toEqual([]);
  });

  it("returns exact piece and child movements", () => {
    const parent = piece({ id: pieceId, title: "Messiah" });
    const child1 = piece({
      id: "5f7d9d3e-0b5a-4a8e-9d0e-1a2b3c4d5e6f",
      parentId: pieceId,
      title: "Comfort Ye",
    });
    const child2 = piece({
      id: "6f7d9d3e-0b5a-4a8e-9d0e-1a2b3c4d5e6f",
      parentId: pieceId,
      title: "Ev'ry Valley",
    });
    const item: SetListItem = { id: "item-1", pieceId, title: "Messiah", type: "song" };
    const pieces = musicPiecesForSetListItem(item, [parent, child1, child2]);
    expect(pieces.map((p) => p.id)).toEqual([pieceId, child1.id, child2.id]);
  });
});

const validFileId1 = "11111111-1111-4111-8111-111111111111";
const validFileId2 = "22222222-2222-4222-8222-222222222222";

describe("resolveSetListPreferredPracticeTrack", () => {
  it("exact linked piece with Tutti selects Tutti with fallback: false", () => {
    const pieceWithTutti = piece({
      id: pieceId,
      trackFileIds: {
        soprano: validFileId2,
        tutti: validFileId1,
      },
    });
    const item: SetListItem = { id: "item-1", pieceId, title: "Piece", type: "song" };
    const resolved = resolveSetListPreferredPracticeTrack(item, [pieceWithTutti]);
    expect(resolved).toEqual({
      fallback: false,
      fileId: validFileId1,
      sourcePieceId: pieceId,
      sourcePieceTitle: pieceWithTutti.title,
      trackKey: "tutti",
      trackLabel: "Tutti",
    });
  });

  it("exact linked piece without Tutti but Everyone selects Everyone with fallback: true", () => {
    const pieceWithEveryone = piece({
      id: pieceId,
      trackFileIds: {
        alto: validFileId2,
        everyone: validFileId1,
      },
    });
    const item: SetListItem = { id: "item-1", pieceId, title: "Piece", type: "song" };
    const resolved = resolveSetListPreferredPracticeTrack(item, [pieceWithEveryone]);
    expect(resolved).toEqual({
      fallback: true,
      fileId: validFileId1,
      sourcePieceId: pieceId,
      sourcePieceTitle: pieceWithEveryone.title,
      trackKey: "everyone",
      trackLabel: "Everyone",
    });
  });

  it("exact linked piece with only a voice-part track selects that track and labels it accurately", () => {
    const pieceWithTenor = piece({
      id: pieceId,
      trackFileIds: {
        tenor: validFileId1,
      },
    });
    const item: SetListItem = { id: "item-1", pieceId, title: "Piece", type: "song" };
    const resolved = resolveSetListPreferredPracticeTrack(item, [pieceWithTenor]);
    expect(resolved).toEqual({
      fallback: true,
      fileId: validFileId1,
      sourcePieceId: pieceId,
      sourcePieceTitle: pieceWithTenor.title,
      trackKey: "tenor",
      trackLabel: "Tenor",
    });
  });

  it("no tracks returns null (unavailable)", () => {
    const pieceNoTracks = piece({
      id: pieceId,
      trackFileIds: {},
    });
    const item: SetListItem = { id: "item-1", pieceId, title: "Piece", type: "song" };
    expect(resolveSetListPreferredPracticeTrack(item, [pieceNoTracks])).toBeNull();
  });

  it("parent item with one child recording resolves child recording", () => {
    const parentPiece = piece({
      id: pieceId,
      title: "Gloria",
      trackFileIds: {},
    });
    const childMovement = piece({
      id: "5f7d9d3e-0b5a-4a8e-9d0e-1a2b3c4d5e6f",
      parentId: pieceId,
      title: "Gloria in Excelsis Deo",
      trackFileIds: { tutti: validFileId1 },
    });
    const item: SetListItem = { id: "item-1", pieceId, title: "Gloria", type: "song" };
    const resolved = resolveSetListPreferredPracticeTrack(item, [parentPiece, childMovement]);
    expect(resolved).toEqual({
      fallback: true,
      fileId: validFileId1,
      sourcePieceId: childMovement.id,
      sourcePieceTitle: childMovement.title,
      trackKey: "tutti",
      trackLabel: "Tutti",
    });
  });

  it("parent item with multiple child recordings returns null (ambiguous state)", () => {
    const parentPiece = piece({
      id: pieceId,
      title: "Gloria",
      trackFileIds: {},
    });
    const child1 = piece({
      id: "5f7d9d3e-0b5a-4a8e-9d0e-1a2b3c4d5e6f",
      parentId: pieceId,
      title: "Movement 1",
      trackFileIds: { tutti: validFileId1 },
    });
    const child2 = piece({
      id: "6f7d9d3e-0b5a-4a8e-9d0e-1a2b3c4d5e6f",
      parentId: pieceId,
      title: "Movement 2",
      trackFileIds: { tutti: validFileId2 },
    });
    const item: SetListItem = { id: "item-1", pieceId, title: "Gloria", type: "song" };
    expect(resolveSetListPreferredPracticeTrack(item, [parentPiece, child1, child2])).toBeNull();
  });
});

describe("setListItemRecordingStatus", () => {
  it("returns status: custom for intermission items", () => {
    const item: SetListItem = { id: "item-1", title: "Intermission", type: "intermission" };
    expect(setListItemRecordingStatus(item, music)).toEqual({ status: "custom" });
  });

  it("returns status: missing for song without pieceId or tracks", () => {
    const itemNoPiece: SetListItem = { id: "item-1", title: "Uncataloged Song", type: "song" };
    expect(setListItemRecordingStatus(itemNoPiece, music)).toEqual({ status: "missing" });

    const pieceNoTracks = piece({ id: pieceId, trackFileIds: {} });
    const itemWithPiece: SetListItem = { id: "item-2", pieceId, title: "Song", type: "song" };
    expect(setListItemRecordingStatus(itemWithPiece, [pieceNoTracks])).toEqual({
      status: "missing",
    });
  });

  it("returns status: available with track details when recording exists", () => {
    const pieceWithTrack = piece({
      id: pieceId,
      trackFileIds: { tutti: validFileId1 },
    });
    const item: SetListItem = { id: "item-1", pieceId, title: "Song", type: "song" };
    const status = setListItemRecordingStatus(item, [pieceWithTrack]);
    expect(status).toEqual({
      status: "available",
      track: {
        fallback: false,
        fileId: validFileId1,
        sourcePieceId: pieceId,
        sourcePieceTitle: pieceWithTrack.title,
        trackKey: "tutti",
        trackLabel: "Tutti",
      },
    });
  });

  it("returns status: multiple when multiple child pieces have recordings", () => {
    const parentPiece = piece({ id: pieceId, trackFileIds: {} });
    const child1 = piece({
      id: "5f7d9d3e-0b5a-4a8e-9d0e-1a2b3c4d5e6f",
      parentId: pieceId,
      trackFileIds: { tutti: validFileId1 },
    });
    const child2 = piece({
      id: "6f7d9d3e-0b5a-4a8e-9d0e-1a2b3c4d5e6f",
      parentId: pieceId,
      trackFileIds: { tutti: validFileId2 },
    });
    const item: SetListItem = { id: "item-1", pieceId, title: "Gloria", type: "song" };
    expect(setListItemRecordingStatus(item, [parentPiece, child1, child2])).toEqual({
      childCount: 2,
      status: "multiple",
    });
  });
});

describe("setListRecordingCoverage", () => {
  it("counts song rows only, excludes Custom entries, and returns correct totals", () => {
    const song1Piece = piece({ id: pieceId, trackFileIds: { tutti: validFileId1 } });
    const song2Piece = piece({ id: otherPieceId, trackFileIds: {} });
    const musicList = [song1Piece, song2Piece];

    const items: SetListItem[] = [
      { id: "1", pieceId, title: "Song with Recording", type: "song" },
      { id: "2", title: "Intermission", type: "intermission" },
      { id: "3", pieceId: otherPieceId, title: "Song missing Recording", type: "song" },
      { id: "4", title: "Announcements", type: "intermission" },
      { id: "5", title: "Uncataloged Song", type: "song" },
    ];

    const coverage = setListRecordingCoverage(items, musicList);
    expect(coverage).toEqual({
      songCount: 3,
      songsMissingRecording: 2,
      songsWithRecording: 1,
    });
  });

  it("counts multi-child recordings as available in coverage", () => {
    const parentPiece = piece({ id: pieceId, trackFileIds: {} });
    const child1 = piece({
      id: "5f7d9d3e-0b5a-4a8e-9d0e-1a2b3c4d5e6f",
      parentId: pieceId,
      trackFileIds: { tutti: validFileId1 },
    });
    const child2 = piece({
      id: "6f7d9d3e-0b5a-4a8e-9d0e-1a2b3c4d5e6f",
      parentId: pieceId,
      trackFileIds: { tutti: validFileId2 },
    });
    const items: SetListItem[] = [{ id: "1", pieceId, title: "Gloria", type: "song" }];

    const coverage = setListRecordingCoverage(items, [parentPiece, child1, child2]);
    expect(coverage).toEqual({
      songCount: 1,
      songsMissingRecording: 0,
      songsWithRecording: 1,
    });
  });
});

describe("setListItemLinkStatus and setListLibraryCoverage", () => {
  it("classifies custom, linked, unlinked, and missing songs accurately", () => {
    const linkedPiece = piece({ id: pieceId, title: "Linked Song" });
    const musicList = [linkedPiece];
    const musicById = new Map(musicList.map((entry) => [entry.id, entry]));

    const items: SetListItem[] = [
      { id: "1", pieceId, title: "Linked Song", type: "song" },
      { id: "2", title: "Intermission", type: "intermission" },
      { id: "3", title: "Custom Song", type: "song" },
      { id: "4", pieceId: otherPieceId, title: "Deleted Song", type: "song" },
    ];

    expect(items.map((item) => setListItemLinkStatus(item, musicById))).toEqual([
      "linked",
      "custom",
      "unlinked",
      "missing",
    ]);

    expect(setListLibraryCoverage(items, musicList)).toEqual({
      missingLibraryCount: 1,
      unlinkedCount: 1,
      unlinkedOrMissingCount: 2,
    });
  });
});

describe("formatPracticePlayerExpiration", () => {
  const timestamp = new Date("2026-10-04T13:30:00.000Z").getTime();

  it("handles null and none status", () => {
    expect(formatPracticePlayerExpiration(null)).toBe(
      "A Practice Player link has not been created yet.",
    );
    expect(
      formatPracticePlayerExpiration({
        active: false,
        eventId: "event-1",
        expiresAt: null,
        issuedAt: null,
        status: "none",
      }),
    ).toBe("A Practice Player link has not been created yet.");
  });

  it("formats active status with locale-aware date and time", () => {
    const formatted = formatPracticePlayerExpiration(
      {
        active: true,
        eventId: "event-1",
        expiresAt: timestamp,
        issuedAt: timestamp - 86400000,
        status: "active",
      },
      "en-US",
    );
    expect(formatted).toMatch(/^Practice Player link expires Oct 4, 2026/);
    expect(formatted.endsWith(".")).toBe(true);
  });

  it("formats expired status with locale-aware date and time", () => {
    const formatted = formatPracticePlayerExpiration(
      {
        active: false,
        eventId: "event-1",
        expiresAt: timestamp,
        issuedAt: timestamp - 86400000,
        status: "expired",
      },
      "en-US",
    );
    expect(formatted).toMatch(/^Practice Player link expired Oct 4, 2026/);
    expect(formatted.endsWith(".")).toBe(true);
  });
});

describe("setListDocumentText multi-movement works", () => {
  const event: OrganizationEvent = organizationEventSchema.parse({
    createdAt: "2026-08-01T12:00:00.000Z",
    id: "5f7d9d3e-0b5a-4a8e-9d0e-1a2b3c4d5e6f",
    location: "Symphony Hall",
    setList: [],
    startsAt: "2026-11-15T15:00:00.000Z",
    title: "Earth and Sky and Sea",
    type: "Performance",
    updatedAt: "2026-08-01T12:00:00.000Z",
  });

  const sunriseMass = piece({
    composer: "Ola Gjeilo",
    id: "10000000-0000-4000-8000-000000000001",
    title: "Sunrise Mass",
  });

  const spheres = piece({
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

  const city = piece({
    composer: "Ola Gjeilo",
    id: "10000000-0000-4000-8000-000000000004",
    parentId: sunriseMass.id,
    title: "The City",
  });

  const sealLullaby = piece({
    composer: "Eric Whitacre",
    id: "20000000-0000-4000-8000-000000000001",
    title: "The Seal Lullaby",
  });

  const catalog = [sunriseMass, spheres, sunrise, city, sealLullaby];

  it("formats parent + movements into one program number with indented unnumbered movements", () => {
    const items: SetListItem[] = [
      { id: "1", pieceId: sealLullaby.id, title: "The Seal Lullaby", type: "song" },
      { id: "2", pieceId: sunriseMass.id, title: "Sunrise Mass", type: "song" },
      { id: "3", pieceId: spheres.id, title: "The Spheres", type: "song" },
      { id: "4", pieceId: sunrise.id, title: "Sunrise", type: "song" },
      { id: "5", pieceId: city.id, title: "The City", type: "song" },
    ];

    const text = setListDocumentText(event, items, catalog);
    expect(text).toContain("1. The Seal Lullaby ~ Eric Whitacre");
    expect(text).toContain("2. Sunrise Mass ~ Ola Gjeilo\n   The Spheres\n   Sunrise\n   The City");
    expect(text).not.toContain("3. The Spheres");
  });

  it("formats derived parent heading for contiguous movements without explicit parent item", () => {
    const items: SetListItem[] = [
      { id: "1", pieceId: spheres.id, title: "The Spheres", type: "song" },
      { id: "2", pieceId: sunrise.id, title: "Sunrise", type: "song" },
      { id: "3", pieceId: city.id, title: "The City", type: "song" },
      { id: "4", pieceId: sealLullaby.id, title: "The Seal Lullaby", type: "song" },
    ];

    const text = setListDocumentText(event, items, catalog);
    expect(text).toContain("1. Sunrise Mass ~ Ola Gjeilo\n   The Spheres\n   Sunrise\n   The City");
    expect(text).toContain("2. The Seal Lullaby ~ Eric Whitacre");
  });

  it("formats single movement standalone with from <Parent>", () => {
    const items: SetListItem[] = [
      { id: "1", pieceId: city.id, title: "The City", type: "song" },
      { id: "2", pieceId: sealLullaby.id, title: "The Seal Lullaby", type: "song" },
    ];

    const text = setListDocumentText(event, items, catalog);
    expect(text).toContain("1. The City ~ Ola Gjeilo\n   from Sunrise Mass");
    expect(text).toContain("2. The Seal Lullaby ~ Eric Whitacre");
  });

  it("does not regroup movements separated by an intermission", () => {
    const items: SetListItem[] = [
      { id: "1", pieceId: spheres.id, title: "The Spheres", type: "song" },
      { id: "2", title: "Intermission", type: "intermission" },
      { id: "3", pieceId: city.id, title: "The City", type: "song" },
    ];

    const text = setListDocumentText(event, items, catalog);
    expect(text).toContain("1. The Spheres ~ Ola Gjeilo\n   from Sunrise Mass");
    expect(text).toContain("Intermission");
    expect(text).toContain("2. The City ~ Ola Gjeilo\n   from Sunrise Mass");
  });

  it("displays movement differing credit in plain text", () => {
    const arrangedSpheres = piece({
      arranger: "Dan Forrest",
      composer: "Ola Gjeilo",
      id: "10000000-0000-4000-8000-000000000005",
      parentId: sunriseMass.id,
      title: "The Spheres (arr. Forrest)",
    });

    const items: SetListItem[] = [
      { id: "1", pieceId: sunriseMass.id, title: "Sunrise Mass", type: "song" },
      { id: "2", pieceId: arrangedSpheres.id, title: "The Spheres", type: "song" },
      { id: "3", pieceId: sunrise.id, title: "Sunrise", type: "song" },
    ];

    const text = setListDocumentText(event, items, [...catalog, arrangedSpheres]);
    expect(text).toContain(
      "1. Sunrise Mass ~ Ola Gjeilo\n   The Spheres ~ arr. Dan Forrest\n   Sunrise",
    );
  });
});

describe("displayEvent", () => {
  it("formats date-first with middle dot separator", () => {
    const event = organizationEventSchema.parse({
      createdAt: "2026-08-01T12:00:00.000Z",
      id: "5f7d9d3e-0b5a-4a8e-9d0e-1a2b3c4d5e61",
      location: "Main Sanctuary",
      setList: [],
      startsAt: "2026-12-13T19:00:00.000Z",
      title: "Downtown Christmas Stroll",
      type: "Performance",
      updatedAt: "2026-08-01T12:00:00.000Z",
    });

    const expectedDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(
      new Date("2026-12-13T19:00:00.000Z"),
    );
    expect(displayEvent(event)).toBe(`${expectedDate} · Downtown Christmas Stroll`);
  });

  it("formats single-digit days correctly date-first", () => {
    const event = organizationEventSchema.parse({
      createdAt: "2026-08-01T12:00:00.000Z",
      id: "5f7d9d3e-0b5a-4a8e-9d0e-1a2b3c4d5e62",
      location: "Town Hall",
      setList: [],
      startsAt: "2026-12-05T14:30:00.000Z",
      title: "Winter Concert",
      type: "Performance",
      updatedAt: "2026-08-01T12:00:00.000Z",
    });

    const expectedDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(
      new Date("2026-12-05T14:30:00.000Z"),
    );
    expect(displayEvent(event)).toBe(`${expectedDate} · Winter Concert`);
  });
});

describe("Quick cues in setListItemForEdit and setListItemEditError", () => {
  it("normalizes Quick cue: preserves cueKind and cueInstruction, strips duration", () => {
    const item: SetListItem = {
      cueInstruction: "  Welcome guests and introduce soloists  ",
      cueKind: "quick",
      duration: "5:00",
      id: "cue-1",
      notes: "Speaker: Jane Doe",
      title: "  Director Welcome  ",
      type: "intermission",
    };

    const normalized = setListItemForEdit(item, []);
    expect(normalized.title).toBe("Director Welcome");
    expect(normalized.cueKind).toBe("quick");
    expect(normalized.cueInstruction).toBe("Welcome guests and introduce soloists");
    expect(normalized.duration).toBeUndefined();
    expect(normalized.notes).toBe("Speaker: Jane Doe");
  });

  it("normalizes Timed cue: defaults cueKind to timed and keeps duration", () => {
    const item: SetListItem = {
      duration: "10:00",
      id: "cue-2",
      title: "Intermission",
      type: "intermission",
    };

    const normalized = setListItemForEdit(item, []);
    expect(normalized.cueKind).toBe("timed");
    expect(normalized.duration).toBe("10:00");
    expect(normalized.cueInstruction).toBeUndefined();
  });

  it("validates Quick cue without duration requirement", () => {
    const validQuick: SetListItem = {
      cueInstruction: "Stand up",
      cueKind: "quick",
      id: "cue-3",
      title: "Choir Enters",
      type: "intermission",
    };
    expect(setListItemEditError(validQuick, [])).toBeUndefined();

    const emptyTitleQuick: SetListItem = {
      cueKind: "quick",
      id: "cue-4",
      title: "   ",
      type: "intermission",
    };
    expect(setListItemEditError(emptyTitleQuick, [])).toBe("Enter a title for the set-list item.");
  });

  it("validates Timed cue requiring valid duration format if provided", () => {
    const invalidTimed: SetListItem = {
      cueKind: "timed",
      duration: "not-a-time",
      id: "cue-5",
      title: "Intermission",
      type: "intermission",
    };
    expect(setListItemEditError(invalidTimed, [])).toBe(
      "Duration must be minutes, minutes:seconds, hours:minutes:seconds, or named units.",
    );
  });
});

describe("Quick cue effective duration", () => {
  it("returns 0:00 and 0 seconds for Quick cues regardless of stale duration", () => {
    const quickCue: SetListItem = {
      cueKind: "quick",
      duration: "12:34",
      id: "cue-1",
      title: "Reading",
      type: "intermission",
    };

    expect(effectiveSetListItemDuration(quickCue, [])).toBe("0:00");
    expect(effectiveSetListItemDurationSeconds(quickCue, [])).toBe(0);
  });

  it("returns normalized duration and seconds for Timed cues", () => {
    const timedCue: SetListItem = {
      cueKind: "timed",
      duration: "15:00",
      id: "cue-2",
      title: "Intermission",
      type: "intermission",
    };

    expect(effectiveSetListItemDuration(timedCue, [])).toBe("15:00");
    expect(effectiveSetListItemDurationSeconds(timedCue, [])).toBe(900);
  });
});

describe("Quick cues in setListDocumentText and print preview", () => {
  const event = organizationEventSchema.parse({
    createdAt: "2026-08-01T12:00:00.000Z",
    id: "5f7d9d3e-0b5a-4a8e-9d0e-1a2b3c4d5e63",
    location: "Auditorium",
    setList: [],
    startsAt: "2026-12-13T19:00:00.000Z",
    title: "Gala Concert",
    type: "Performance",
    updatedAt: "2026-08-01T12:00:00.000Z",
  });

  it("omits Quick Cues from program output while retaining their zero-time timing effect", () => {
    const items: SetListItem[] = [
      { duration: "1:00", id: "1", title: "First Song", type: "song" },
      {
        cueInstruction: "Acknowledge the sponsors and introduce next piece",
        cueKind: "quick",
        id: "2",
        notes: "Private cue note",
        title: "No Announcements",
        type: "intermission",
      },
      { duration: "2:00", id: "3", title: "Second Song", type: "song" },
    ];

    const text = setListDocumentText(event, items, music, true, 30);
    expect(text).toContain("Estimated runtime: 3:00");
    expect(text).toContain("1. First Song");
    expect(text).toContain("2. Second Song");
    expect(text).not.toContain("No Announcements");
    expect(text).not.toContain("Acknowledge the sponsors");
    expect(text).not.toContain("Private cue note");

    const rows = setListPreviewRows(items, music);
    expect(rows[0]?.number).toBe(1);
    expect(rows[0]?.title).toBe("First Song");
    expect(rows[1]?.number).toBe(2);
    expect(rows[1]?.title).toBe("Second Song");
    expect(rows).toHaveLength(2);
  });

  it("uses Soloist for one featured performer and Soloists for multiple in setListDocumentText", () => {
    const parentPiece = organizationMusicPieceSchema.parse({
      composer: "Ola Gjeilo",
      createdAt: "2026-01-01T00:00:00.000Z",
      durationSeconds: 240,
      id: "66666666-6666-4666-8666-666666666661",
      notes: "",
      title: "Sunrise Mass",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    const movementPiece = organizationMusicPieceSchema.parse({
      composer: "Ola Gjeilo",
      createdAt: "2026-01-01T00:00:00.000Z",
      durationSeconds: 180,
      id: "66666666-6666-4666-8666-666666666662",
      notes: "",
      parentId: parentPiece.id,
      title: "The Spheres",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    const items: SetListItem[] = [
      {
        id: "1",
        isFeaturedNumber: true,
        performerCredits: [{ displayName: "Alice Smith", kind: "guest" }],
        title: "Solo Aria",
        type: "song",
      },
      {
        id: "2",
        isFeaturedNumber: true,
        performerCredits: [
          { displayName: "Alice Smith", kind: "guest" },
          { displayName: "Bob Jones", kind: "guest" },
        ],
        title: "Featured Duet",
        type: "song",
      },
      {
        id: "3",
        isFeaturedNumber: true,
        performerCredits: [{ displayName: "Morgan Lee", kind: "guest" }],
        pieceId: parentPiece.id,
        title: "Sunrise Mass",
        type: "song",
      },
      {
        id: "4",
        isFeaturedNumber: true,
        performerCredits: [
          { displayName: "Taylor Kim", kind: "guest" },
          { displayName: "Jordan Patel", kind: "guest" },
        ],
        pieceId: movementPiece.id,
        title: "The Spheres",
        type: "song",
      },
    ];

    const text = setListDocumentText(event, items, [parentPiece, movementPiece]);
    expect(text).toContain("1. Solo Aria\n   Soloist — Alice Smith");
    expect(text).toContain("2. Featured Duet\n   Soloists — Alice Smith, Bob Jones");
    expect(text).toContain(
      "3. Sunrise Mass ~ Ola Gjeilo\n   Soloist — Morgan Lee\n   The Spheres\n      Soloists — Taylor Kim, Jordan Patel",
    );
    expect(text).not.toContain("Group —");
  });
});

describe("timing card duration formatters", () => {
  it("formats hero durations with labeled units rounded to the nearest minute", () => {
    expect(formatTimingHeroDuration(0)).toBe("0 min");
    expect(formatTimingHeroDuration(45)).toBe("< 1 min");
    expect(formatTimingHeroDuration(240)).toBe("4 min");
    expect(formatTimingHeroDuration(810)).toBe("14 min");
    expect(formatTimingHeroDuration(3_570)).toBe("1 hr");
    expect(formatTimingHeroDuration(3_600)).toBe("1 hr");
    expect(formatTimingHeroDuration(3_723)).toBe("1 hr 2 min");
  });

  it("formats compact durations with clear units for pills and legend rows", () => {
    expect(formatTimingCompactDuration(0)).toBe("0m");
    expect(formatTimingCompactDuration(45)).toBe("45s");
    expect(formatTimingCompactDuration(240)).toBe("4m");
    expect(formatTimingCompactDuration(810)).toBe("13m 30s");
    expect(formatTimingCompactDuration(810, { roundToMinute: true })).toBe("14m");
    expect(formatTimingCompactDuration(45, { roundToMinute: true })).toBe("45s");
    expect(formatTimingCompactDuration(3_600)).toBe("1h");
    expect(formatTimingCompactDuration(3_723)).toBe("1h 2m");
    expect(formatTimingCompactDuration(3_570, { roundToMinute: true })).toBe("1h");
  });
});
