import { datePartInTimeZone } from "../calendarTime";
import { isValidDateOnlyString } from "../complianceRecurrence";

export interface FiscalYearRange {
  /** Inclusive end date `YYYY-MM-DD`. */
  readonly endDate: string;
  /** Labelled by the calendar year in which the fiscal year ends (e.g. FY2026 for Jul 2025 – Jun 2026). */
  readonly fiscalYear: number;
  readonly label: string;
  /** Inclusive start date `YYYY-MM-DD`. */
  readonly startDate: string;
}

export interface FiscalQuarterRange {
  readonly endDate: string;
  readonly fiscalYear: number;
  readonly label: string;
  readonly quarter: 1 | 2 | 3 | 4;
  readonly startDate: string;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function formatDateParts(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${pad2(month)}-${pad2(day)}`;
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function parseDateParts(date: string): {
  readonly day: number;
  readonly month: number;
  readonly year: number;
} {
  if (!isValidDateOnlyString(date)) {
    throw new RangeError(`Expected a valid YYYY-MM-DD date string, received "${date}".`);
  }
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const day = Number(date.slice(8, 10));
  return { day, month, year };
}

function assertStartMonth(startMonth: number): void {
  if (!Number.isInteger(startMonth) || startMonth < 1 || startMonth > 12) {
    throw new RangeError(`Fiscal year start month must be 1–12, received ${String(startMonth)}.`);
  }
}

/**
 * Adds a signed month offset to a `(year, month)` pair (1-indexed month).
 */
function shiftMonth(
  year: number,
  month: number,
  offset: number,
): { readonly month: number; readonly year: number } {
  const zeroBased = year * 12 + (month - 1) + offset;
  return {
    month: (zeroBased % 12) + 1,
    year: Math.floor(zeroBased / 12),
  };
}

/**
 * Returns the fiscal year range containing `date` (`YYYY-MM-DD`).
 * For a January start (`startMonth = 1`), FY2026 is `2026-01-01`..`2026-12-31`.
 * For a July start (`startMonth = 7`), `2026-07-01`..`2027-06-30` is FY2027
 * (convention: named for the calendar year in which the fiscal year ends).
 */
export function fiscalYearRangeForDate(date: string, startMonth: number): FiscalYearRange {
  assertStartMonth(startMonth);
  const parts = parseDateParts(date);
  const startYear = parts.month >= startMonth ? parts.year : parts.year - 1;
  const end = shiftMonth(startYear, startMonth, 11);
  const fiscalYear = startMonth === 1 ? startYear : end.year;
  return {
    endDate: formatDateParts(end.year, end.month, daysInMonth(end.year, end.month)),
    fiscalYear,
    label: `FY${String(fiscalYear)}`,
    startDate: formatDateParts(startYear, startMonth, 1),
  };
}

/**
 * Returns the fiscal year range for an explicit fiscal year label number.
 */
export function fiscalYearRange(fiscalYear: number, startMonth: number): FiscalYearRange {
  assertStartMonth(startMonth);
  if (!Number.isInteger(fiscalYear) || fiscalYear < 1900 || fiscalYear > 2200) {
    throw new RangeError(`Fiscal year out of range: ${String(fiscalYear)}.`);
  }
  const startYear = startMonth === 1 ? fiscalYear : fiscalYear - 1;
  const end = shiftMonth(startYear, startMonth, 11);
  return {
    endDate: formatDateParts(end.year, end.month, daysInMonth(end.year, end.month)),
    fiscalYear,
    label: `FY${String(fiscalYear)}`,
    startDate: formatDateParts(startYear, startMonth, 1),
  };
}

/**
 * Returns the fiscal quarter range (Q1–Q4) containing `date` (`YYYY-MM-DD`).
 */
function toQuarter(index: number): 1 | 2 | 3 | 4 {
  switch (index) {
    case 0:
      return 1;
    case 1:
      return 2;
    case 2:
      return 3;
    default:
      return 4;
  }
}

export function fiscalQuarterRangeForDate(date: string, startMonth: number): FiscalQuarterRange {
  assertStartMonth(startMonth);
  const parts = parseDateParts(date);
  const fy = fiscalYearRangeForDate(date, startMonth);
  const monthOffset = (parts.month - startMonth + 12) % 12;
  const quarterIndex = Math.floor(monthOffset / 3); // 0..3
  const quarter = toQuarter(quarterIndex);
  const fyStartYear = Number(fy.startDate.slice(0, 4));
  const qStart = shiftMonth(fyStartYear, startMonth, quarterIndex * 3);
  const qEnd = shiftMonth(fyStartYear, startMonth, quarterIndex * 3 + 2);
  return {
    endDate: formatDateParts(qEnd.year, qEnd.month, daysInMonth(qEnd.year, qEnd.month)),
    fiscalYear: fy.fiscalYear,
    label: `Q${String(quarter)} FY${String(fy.fiscalYear)}`,
    quarter,
    startDate: formatDateParts(qStart.year, qStart.month, 1),
  };
}

/**
 * Returns all four fiscal quarters for a given fiscal year.
 */
export function fiscalQuartersForYear(
  fiscalYear: number,
  startMonth: number,
): readonly FiscalQuarterRange[] {
  const fy = fiscalYearRange(fiscalYear, startMonth);
  const fyStartYear = Number(fy.startDate.slice(0, 4));
  return ([0, 1, 2, 3] as const).map((quarterIndex) => {
    const quarter = toQuarter(quarterIndex);
    const qStart = shiftMonth(fyStartYear, startMonth, quarterIndex * 3);
    const qEnd = shiftMonth(fyStartYear, startMonth, quarterIndex * 3 + 2);
    return {
      endDate: formatDateParts(qEnd.year, qEnd.month, daysInMonth(qEnd.year, qEnd.month)),
      fiscalYear,
      label: `Q${String(quarter)} FY${String(fiscalYear)}`,
      quarter,
      startDate: formatDateParts(qStart.year, qStart.month, 1),
    };
  });
}

/**
 * Returns the default Books Start Date: the first day of the current fiscal year
 * evaluated in the Organization's IANA timezone (never UTC-drifted).
 */
export function defaultBooksStartDate(
  nowIsoOrDate: string | Date,
  timezone: string,
  fiscalYearStartMonth: number,
): string {
  const date = typeof nowIsoOrDate === "string" ? new Date(nowIsoOrDate) : nowIsoOrDate;
  const dateOnly = datePartInTimeZone(date, timezone);
  return fiscalYearRangeForDate(dateOnly, fiscalYearStartMonth).startDate;
}
