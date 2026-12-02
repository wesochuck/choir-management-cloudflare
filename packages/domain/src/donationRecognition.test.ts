import { describe, expect, it } from "vitest";
import {
  isProgramAcceptingAds,
  recognitionExportFilename,
  renderRecognitionCsv,
  resolveCombinedGivingLevel,
  resolveProgramRecognitionWindow,
} from "./donationRecognition";

const LEVELS = [
  { amountCents: 2_500, label: "Friend", eligibleForProgramRecognition: true },
  { amountCents: 5_000, label: "Supporter", eligibleForProgramRecognition: true },
  { amountCents: 10_000, label: "Patron", eligibleForProgramRecognition: true },
  { amountCents: 1_000, label: "No-List Merch", eligibleForProgramRecognition: false },
];

describe("resolveProgramRecognitionWindow", () => {
  it("returns no_program when publication is null", () => {
    expect(resolveProgramRecognitionWindow(null, Date.parse("2026-06-01T12:00:00Z"))).toEqual({
      status: "no_program",
      publication: null,
      acceptsImmediateRecognition: false,
    });
  });

  it("returns closed when publication has closedAt", () => {
    const pub = {
      id: "pub-1",
      name: "Winter Program",
      recognitionDate: "2026-12-15",
      artworkDate: "2026-12-10",
      timezone: "America/New_York",
      closedAt: "2026-11-20T00:00:00Z",
    };
    const result = resolveProgramRecognitionWindow(pub, Date.parse("2026-12-01T12:00:00Z"));
    expect(result.status).toBe("closed");
    expect(result.acceptsImmediateRecognition).toBe(false);
  });

  it("returns open_before_cutoff before recognitionDate and after_cutoff after it", () => {
    const pub = {
      id: "pub-1",
      name: "Winter Program",
      recognitionDate: "2026-12-10",
      artworkDate: "2026-12-05",
      timezone: "UTC",
      closedAt: null,
    };
    expect(resolveProgramRecognitionWindow(pub, Date.parse("2026-12-10T23:59:59Z")).status).toBe(
      "open_before_cutoff",
    );
    expect(resolveProgramRecognitionWindow(pub, Date.parse("2026-12-11T00:00:01Z")).status).toBe(
      "after_cutoff",
    );
  });
});

describe("isProgramAcceptingAds", () => {
  it("requires an open program with an unpassed (or unset) artwork deadline", () => {
    expect(isProgramAcceptingAds(null, Date.parse("2026-12-01T12:00:00Z"))).toBe(false);
    const open = {
      id: "pub-1",
      name: "Winter Program",
      recognitionDate: "2026-12-10",
      artworkDate: "2026-12-05",
      timezone: "UTC",
      closedAt: null,
    };
    expect(isProgramAcceptingAds(open, Date.parse("2026-12-05T12:00:00Z"))).toBe(true);
    expect(isProgramAcceptingAds(open, Date.parse("2026-12-06T00:00:01Z"))).toBe(false);
    expect(
      isProgramAcceptingAds(
        { ...open, closedAt: "2026-12-01T00:00:00Z" },
        Date.parse("2026-12-02T00:00:00Z"),
      ),
    ).toBe(false);
    expect(
      isProgramAcceptingAds({ ...open, artworkDate: null }, Date.parse("2026-12-20T00:00:00Z")),
    ).toBe(true);
  });
});

describe("resolveCombinedGivingLevel", () => {
  it("sums repeat gifts to the highest eligible giving level", () => {
    expect(resolveCombinedGivingLevel(2_500, LEVELS)).toBe("Friend");
    expect(resolveCombinedGivingLevel(5_000, LEVELS)).toBe("Supporter");
    expect(resolveCombinedGivingLevel(7_500, LEVELS)).toBe("Supporter");
    expect(resolveCombinedGivingLevel(12_000, LEVELS)).toBe("Patron");
  });

  it("ignores ineligible levels and falls back when below lowest eligible level", () => {
    expect(resolveCombinedGivingLevel(1_500, LEVELS, "Custom")).toBe("Custom");
    expect(resolveCombinedGivingLevel(1_500, LEVELS)).toBeNull();
  });
});

describe("renderRecognitionCsv & recognitionExportFilename", () => {
  it("renders formula-safe CSV rows with Display Name, Giving Level, Gift Count, Tribute, Status", () => {
    const csv = renderRecognitionCsv([
      {
        displayName: "=Jamie Rivera",
        givingLevelName: "Supporter",
        giftCount: 2,
        status: "in_review",
        publicationName: "Spring Program",
        gifts: [
          { tributeType: "honor", tributeName: "Alex" },
          { tributeType: "none", tributeName: "" },
        ],
      },
    ]);
    const lines = csv.trim().split("\r\n");
    expect(lines[0]).toBe('"Display Name","Giving Level","Gift Count","Tribute","Status"');
    expect(lines[1]).toBe(
      `"'=Jamie Rivera","Supporter","2","In honor of Alex","In review (Spring Program)"`,
    );
  });

  it("formats export filename safely", () => {
    expect(
      recognitionExportFilename("Spring Concert 2026!", new Date("2026-04-15T12:00:00Z")),
    ).toBe("program_recognition_spring-concert-2026_2026-04-15.csv");
  });
});
