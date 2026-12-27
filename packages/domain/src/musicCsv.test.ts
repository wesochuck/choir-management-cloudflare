import { describe, expect, it } from "vitest";

import {
  inspectMusicCsv,
  mapMusicCsvColumns,
  MusicCsvError,
  musicCsvColumnForHeader,
  musicCsvHeader,
  parseMusicCsv,
  renderMusicCsv,
  selectMusicCsvColumns,
} from "./musicCsv";

describe("music CSV", () => {
  it("preserves the baseline header and renders current metadata safely", () => {
    expect(
      renderMusicCsv([
        {
          arranger: 'Doe, Jane "J"',
          catalogId: "CAT-1",
          composer: "Handel",
          copies: 24,
          durationSeconds: 3_725,
          genres: ["Classical", "Sacred"],
          notes: "Line one\nLine two",
          purchaseDate: "2026-05-01",
          sectionBuckets: ["S", "A"],
          title: "=Hallelujah",
        },
      ]),
    ).toBe(
      [
        musicCsvHeader,
        '"\'=Hallelujah","Handel","Doe, Jane ""J""","24","CAT-1","1:02:05","","S;A","Classical;Sacred","2026-05-01","Line one\nLine two","",""',
      ].join("\n"),
    );
  });

  it("renders Practice Tracks semicolon-delimited in Tutti, section, voice-part, and fallback order", () => {
    expect(
      renderMusicCsv(
        [
          {
            arranger: "",
            catalogId: "CAT-2",
            composer: "Bach",
            copies: 12,
            durationSeconds: 180,
            genres: [],
            notes: "",
            purchaseDate: null,
            sectionBuckets: [],
            title: "Jesu",
            trackFileIds: {
              alto: "file-legacy",
              A2: "file-a2",
              S: "file-s",
              tutti: "file-tutti",
              S1: "file-s1",
              A: "file-a",
              blank: "   ",
              solo: "file-solo",
            },
          },
          {
            arranger: "",
            catalogId: "",
            composer: "",
            copies: null,
            durationSeconds: null,
            genres: [],
            notes: "",
            purchaseDate: null,
            sectionBuckets: [],
            title: "No Tracks",
          },
        ],
        {
          sections: [{ code: "S" }, { code: "A" }],
          voiceParts: [
            { label: "S1", sectionCode: "S" },
            { label: "A2", sectionCode: "A" },
          ],
        },
      ),
    ).toBe(
      [
        musicCsvHeader,
        '"Jesu","Bach","","12","CAT-2","3:00","","All","","","","Tutti;S;A;S1;A2;alto;solo",""',
        '"No Tracks","","","","","","","All","","","","",""',
      ].join("\n"),
    );
  });

  it("ignores Practice Tracks when importing an exported CSV", () => {
    const pieceId = "11111111-2222-3333-4444-555555555555";
    const csv = [
      musicCsvHeader,
      `"Hallelujah","Handel","","10","CAT-1","4:05","","S;A","Sacred","2026-05-01","","Tutti;S;A","${pieceId}"`,
    ].join("\n");
    const inspection = inspectMusicCsv(csv);
    expect(inspection.warnings).toEqual([
      {
        header: "Practice Tracks",
        message: "This column is not part of the preferred music format and will be ignored.",
        sourceIndex: 11,
      },
    ]);
    expect(parseMusicCsv(csv)).toEqual([
      {
        arranger: "",
        catalogId: "CAT-1",
        composer: "Handel",
        copies: 10,
        durationSeconds: 245,
        genres: ["Sacred"],
        id: pieceId,
        notes: "",
        purchaseDate: "2026-05-01",
        sectionBuckets: ["S", "A"],
        title: "Hallelujah",
      },
    ]);
  });

  it("distinguishes ID from Catalog ID and rejects invalid UUIDs", () => {
    expect(musicCsvColumnForHeader("ID")).toBe("ID");
    expect(musicCsvColumnForHeader("Piece ID")).toBe("ID");
    expect(musicCsvColumnForHeader("Catalog ID")).toBe("Catalog ID");
    expect(musicCsvColumnForHeader("Catalog Number")).toBe("Catalog ID");
    expect(() => parseMusicCsv("Title,ID\nBad,not-a-uuid")).toThrow("ID must be a valid UUID.");
    const inspection = inspectMusicCsv("Title,ID\nBad,not-a-uuid");
    expect(inspection.warnings).toEqual([
      {
        header: "ID",
        message: "ID must be a valid UUID.",
        rows: [2],
        sourceIndex: 1,
      },
    ]);
  });

  it("parses quoted multiline fields and all supported legacy columns", () => {
    const pieces = parseMusicCsv(
      [
        musicCsvHeader,
        '"Hallelujah","Handel","Doe, Jane","24","CAT-1","4:05","SATB","S;A","Classical;Sacred","2026-05-01","First line',
        'second line"',
        '"All Choir","","","","","","","All","","",""',
      ].join("\r\n"),
    );
    expect(pieces).toEqual([
      {
        arranger: "Doe, Jane",
        catalogId: "CAT-1",
        composer: "Handel",
        copies: 24,
        durationSeconds: 245,
        genres: ["Classical", "Sacred"],
        notes: "First line\r\nsecond line",
        purchaseDate: "2026-05-01",
        sectionBuckets: ["S", "A"],
        title: "Hallelujah",
      },
      {
        arranger: "",
        catalogId: "",
        composer: "",
        copies: null,
        durationSeconds: null,
        genres: [],
        notes: "",
        purchaseDate: null,
        sectionBuckets: [],
        title: "All Choir",
      },
    ]);
  });

  it("maps the legacy Christmas catalog headers", () => {
    const csv = [
      "Title,Composer / Arranger,Publisher,Catalog Number,Approx Copies,Last Performed,Sorting Title",
      '"Candle, Shine Your Light",Crane,Shawnee Press,01134816,40,2023,"candle, shine your light"',
    ].join("\n");
    const inspection = inspectMusicCsv(csv);
    const mappings = inspection.headers.map((header, sourceIndex) => ({
      sourceIndex,
      targetHeader: musicCsvColumnForHeader(header),
    }));

    expect(mappings.map(({ targetHeader }) => targetHeader)).toEqual([
      "Title",
      "Composer",
      null,
      "Catalog ID",
      "Copies",
      null,
      null,
    ]);
    expect(parseMusicCsv(mapMusicCsvColumns(csv, mappings))).toEqual([
      expect.objectContaining({
        catalogId: "01134816",
        composer: "Crane",
        copies: 40,
        title: "Candle, Shine Your Light",
      }),
    ]);
    expect(musicCsvColumnForHeader("Catalog No")).toBe("Catalog ID");
  });

  it("rejects the whole file on invalid bounded values", () => {
    expect(() => parseMusicCsv("Title,Copies\nBad,1.5")).toThrow(MusicCsvError);
    expect(() => parseMusicCsv("Title,Copies\nBad,1e3")).toThrow(
      "Copies must use whole decimal digits",
    );
    expect(() => parseMusicCsv("Title,Duration\nBad,4:99")).toThrow(
      "Duration minutes and seconds must be below 60.",
    );
    expect(() => parseMusicCsv("Title,Duration\nBad,:05")).toThrow(
      "Duration must contain whole non-negative numbers.",
    );
    expect(() => parseMusicCsv("Title,Duration\nBad,0x1:05")).toThrow(
      "Duration must contain whole non-negative numbers.",
    );
    expect(() => parseMusicCsv("Title,Duration\nBad,1.0:05")).toThrow(
      "Duration must contain whole non-negative numbers.",
    );
    expect(() => parseMusicCsv("Composer\nHandel")).toThrow('CSV must contain a "Title" column.');
  });

  it("shares the common row tokenizer (escaped quotes, trailing empties, typed quote error)", () => {
    const escaped = parseMusicCsv('Title,Composer\n"He said ""hi""",Handel\n');
    expect(escaped[0]).toMatchObject({ composer: "Handel", title: 'He said "hi"' });

    const quotedComma = parseMusicCsv('Title\n"Piece, Part Two"\n');
    expect(quotedComma[0]?.title).toBe("Piece, Part Two");

    expect(parseMusicCsv("Title\nPiece\n\n   \n")).toHaveLength(1);

    try {
      parseMusicCsv('Title\n"unterminated\n');
      expect.unreachable("expected unterminated-quote rejection");
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(MusicCsvError);
      expect(error instanceof Error ? error.message : "").toMatch(/unterminated quoted field/);
    }
  });

  it("enforces the import row limit during inspection", () => {
    const csv = [
      "Title",
      ...Array.from({ length: 501 }, (_, index) => `Piece ${String(index + 1)}`),
    ].join("\n");
    expect(inspectMusicCsv(csv)).toMatchObject({
      fatalError: "The CSV may contain at most 500 music pieces.",
      rowCount: 501,
    });
  });

  it("previews ignored columns and invalid rows for a graceful import", () => {
    const inspection = inspectMusicCsv(
      ["Title,Duration,Legacy Notes", "Good,4:05,ok", "Needs review,4:99,ok"].join("\n"),
    );
    expect(inspection.warnings).toEqual([
      {
        header: "Legacy Notes",
        message: "This column is not part of the preferred music format and will be ignored.",
        sourceIndex: 2,
      },
      {
        header: "Duration",
        message: "Duration minutes and seconds must be below 60.",
        rows: [3],
        sourceIndex: 1,
      },
    ]);
  });

  it("can remove excluded columns before the server import", () => {
    expect(
      selectMusicCsvColumns("Title,Duration,Legacy\nGood,4:05,ignore", ["Duration", "Legacy"]),
    ).toBe('"Title"\n"Good"');
  });

  it("maps arbitrary source headers and ignores unneeded columns", () => {
    const mapped = mapMusicCsvColumns(
      ["Work title,Writer,Legacy field", "Hallelujah,Handel,ignore"].join("\n"),
      [
        { sourceIndex: 0, targetHeader: "Title" },
        { sourceIndex: 1, targetHeader: "Composer" },
        { sourceIndex: 2, targetHeader: null },
      ],
    );
    expect(parseMusicCsv(mapped)).toEqual([
      expect.objectContaining({ composer: "Handel", title: "Hallelujah" }),
    ]);
  });
});
