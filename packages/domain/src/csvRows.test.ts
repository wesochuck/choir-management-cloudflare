import { describe, expect, it } from "vitest";

import { parseContactImportCsv } from "./contactImport";
import { parseRosterCsv } from "./rosterCsv";
import { parseMusicCsv } from "./musicCsv";
import { withCsvExportTimestamp, CsvRowsError, escapeCsvField, parseCsvRows } from "./csvRows";

describe("shared CSV row tokenizer", () => {
  it("parses quoted commas and escaped quotes", () => {
    expect(parseCsvRows('a,"b, c","d ""e"" f"\n')).toEqual([["a", "b, c", 'd "e" f']]);
  });

  it("handles CRLF line endings and multiline quoted fields", () => {
    expect(parseCsvRows("a,b\r\nc,d\r\n")).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
    expect(parseCsvRows('a,"line one\nline two"\n')).toEqual([["a", "line one\nline two"]]);
  });

  it("skips trailing empty rows", () => {
    expect(parseCsvRows("a,b\nc,d\n\n   \n")).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
  });

  it("rejects unterminated quotes with a typed error", () => {
    try {
      parseCsvRows('a,"unterminated\n');
      expect.unreachable("expected unterminated-quote rejection");
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(CsvRowsError);
      expect(error instanceof CsvRowsError ? error.code : null).toBe("unterminated_quote");
      expect(error instanceof Error ? error.message : "").toMatch(/unterminated quoted field/);
    }
  });

  it("quotes export fields and neutralizes formula prefixes", () => {
    expect(escapeCsvField("plain")).toBe('"plain"');
    expect(escapeCsvField("=cmd|evil")).toBe(`"'=cmd|evil"`);
    expect(escapeCsvField("+123")).toBe(`"'+123"`);
    expect(escapeCsvField("@mention")).toBe(`"'@mention"`);
    expect(escapeCsvField('say "hi"')).toBe('"say ""hi"""');
    expect(escapeCsvField(null)).toBe('""');
    expect(escapeCsvField(24)).toBe('"24"');
  });
});

describe("CSV export metadata", () => {
  const instant = new Date("2026-10-03T20:43:07.819Z");
  const footer = '"Export created at 2026-10-03 04:43:07 PM EDT (America/New_York)"';
  it.each([
    "Name,Email",
    "Name,Email\nSinger,singer@example.test",
    'Title,Notes\n"Concert","Line one\nLine two"',
    "Name,Email\r\n",
    "Name,Email\n",
  ])("adds one final local line without changing data or end-of-file style", (csv) => {
    const ending = csv.endsWith("\r\n") ? "\r\n" : csv.endsWith("\n") ? "\n" : "";
    const stamped = withCsvExportTimestamp(csv, instant, "America/New_York");
    expect(stamped).toBe(csv + (ending ? "" : "\n") + footer + ending);
    expect(parseCsvRows(stamped)).toEqual(parseCsvRows(csv));
  });
  it("keeps similar records, including metadata text in non-final and multi-field rows", () => {
    expect(parseCsvRows("Title\n" + footer + "\n" + footer + ",notes")).toEqual([
      ["Title"],
      [footer.slice(1, -1)],
      [footer.slice(1, -1), "notes"],
    ]);
  });
  it("excludes the footer before applying roster, music and contact row limits", () => {
    const people = "Name,Email\nSinger,singer@example.test";
    const music = "Title,Notes\nConcert,First";
    expect(parseRosterCsv(withCsvExportTimestamp(people, instant, "America/New_York"), 1)).toEqual(
      parseRosterCsv(people, 1),
    );
    expect(
      parseContactImportCsv(withCsvExportTimestamp(people, instant, "America/New_York"), 1),
    ).toEqual(parseContactImportCsv(people, 1));
    expect(parseMusicCsv(withCsvExportTimestamp(music, instant, "America/New_York"), 1)).toEqual(
      parseMusicCsv(music, 1),
    );
  });
});

it("distinguishes both sides of the repeated fall hour and recognizes legacy UTC metadata", () => {
  const csv = "Name\nSinger";
  for (const [hour, zone] of [
    ["05", "EDT"],
    ["06", "EST"],
  ] as const) {
    const output = withCsvExportTimestamp(
      csv,
      new Date("2026-11-01T" + hour + ":30:00Z"),
      "America/New_York",
    );
    expect(output).toBe(
      csv + '\n"Export created at 2026-11-01 01:30:00 AM ' + zone + ' (America/New_York)"',
    );
    expect(parseCsvRows(output)).toEqual(parseCsvRows(csv));
  }
  expect(parseCsvRows(csv + '\n"Export created at 2026-11-01 05:30:00 UTC"')).toEqual(
    parseCsvRows(csv),
  );
});
it("uses the local calendar day and non-hour offsets", () => {
  const output = withCsvExportTimestamp(
    "Title",
    new Date("2026-01-01T20:00:00Z"),
    "Asia/Kathmandu",
  );
  expect(output).toContain("2026-01-02 01:45:00 AM GMT+5:45 (Asia/Kathmandu)");
  expect(parseCsvRows(output)).toEqual([["Title"]]);
});
