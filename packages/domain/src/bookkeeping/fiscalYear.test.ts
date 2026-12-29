import { describe, expect, it } from "vitest";

import {
  defaultBooksStartDate,
  fiscalQuarterRangeForDate,
  fiscalQuartersForYear,
  fiscalYearRange,
  fiscalYearRangeForDate,
} from "./fiscalYear";

describe("bookkeeping fiscal year helpers", () => {
  it("handles calendar fiscal years (start month 1)", () => {
    expect(fiscalYearRangeForDate("2026-03-15", 1)).toEqual({
      endDate: "2026-12-31",
      fiscalYear: 2026,
      label: "FY2026",
      startDate: "2026-01-01",
    });
    expect(fiscalYearRange(2026, 1)).toEqual({
      endDate: "2026-12-31",
      fiscalYear: 2026,
      label: "FY2026",
      startDate: "2026-01-01",
    });
  });

  it("handles non-January fiscal years (July start)", () => {
    expect(fiscalYearRangeForDate("2026-06-30", 7)).toEqual({
      endDate: "2026-06-30",
      fiscalYear: 2026,
      label: "FY2026",
      startDate: "2025-07-01",
    });
    expect(fiscalYearRangeForDate("2026-07-01", 7)).toEqual({
      endDate: "2027-06-30",
      fiscalYear: 2027,
      label: "FY2027",
      startDate: "2026-07-01",
    });
    expect(fiscalYearRange(2027, 7)).toEqual({
      endDate: "2027-06-30",
      fiscalYear: 2027,
      label: "FY2027",
      startDate: "2026-07-01",
    });
  });

  it("computes fiscal quarters accurately including leap-year February", () => {
    expect(fiscalQuarterRangeForDate("2024-02-15", 1)).toEqual({
      endDate: "2024-03-31",
      fiscalYear: 2024,
      label: "Q1 FY2024",
      quarter: 1,
      startDate: "2024-01-01",
    });
    expect(fiscalQuarterRangeForDate("2026-08-10", 7)).toEqual({
      endDate: "2026-09-30",
      fiscalYear: 2027,
      label: "Q1 FY2027",
      quarter: 1,
      startDate: "2026-07-01",
    });
    expect(fiscalQuarterRangeForDate("2027-02-10", 7)).toEqual({
      endDate: "2027-03-31",
      fiscalYear: 2027,
      label: "Q3 FY2027",
      quarter: 3,
      startDate: "2027-01-01",
    });
    const quarters = fiscalQuartersForYear(2027, 7);
    expect(quarters).toHaveLength(4);
    expect(quarters[0]?.startDate).toBe("2026-07-01");
    expect(quarters[3]?.endDate).toBe("2027-06-30");
  });

  it("uses Organization timezone for defaultBooksStartDate across midnight boundaries", () => {
    // 2027-01-01T02:00:00Z is still 2026-12-31 21:00 EST in America/New_York
    expect(defaultBooksStartDate("2027-01-01T02:00:00.000Z", "America/New_York", 1)).toBe(
      "2026-01-01",
    );
    expect(defaultBooksStartDate("2027-01-01T02:00:00.000Z", "UTC", 1)).toBe("2027-01-01");
    // 2026-07-01T02:00:00Z is 2026-06-30 in America/New_York -> FY2026 starts 2025-07-01
    expect(defaultBooksStartDate("2026-07-01T02:00:00.000Z", "America/New_York", 7)).toBe(
      "2025-07-01",
    );
  });
});
