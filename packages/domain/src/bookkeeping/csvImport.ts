import {
  BANK_CSV_MAX_BYTES,
  BANK_CSV_MAX_ROWS,
  BANK_CSV_PREVIEW_ROWS,
  type BookkeepingCsvColumnMapping,
  type BookkeepingCsvDateFormat,
  type BookkeepingCsvPreviewRow,
} from "@choir/contracts";
import { CsvRowsError, parseCsvRows } from "../csvRows";
import { isValidDateOnlyString } from "../complianceRecurrence";
import { parseCsvMoneyToCents } from "./money";

export class BankCsvImportError extends Error {
  readonly code: "csv_too_large" | "csv_too_many_rows" | "csv_parse_error" | "csv_invalid_rows";

  constructor(
    code: "csv_too_large" | "csv_too_many_rows" | "csv_parse_error" | "csv_invalid_rows",
    message: string,
  ) {
    super(message);
    this.name = "BankCsvImportError";
    this.code = code;
  }
}

export interface ParsedBankCsvLine {
  readonly amountCents: number;
  readonly description: string;
  readonly entryDate: string;
  readonly fingerprint: string;
  readonly normalizedDescription: string;
  readonly rowIndex: number;
}

export function stripUtf8Bom(input: string): string {
  return input.startsWith("\uFEFF") ? input.slice(1) : input;
}

export function normalizeBankDescription(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replaceAll(/[^a-z0-9\s]+/g, " ")
    .replaceAll(/\s+/g, " ")
    .trim();
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function expandTwoDigitYear(yearText: string): number | null {
  const num = Number(yearText);
  if (!Number.isInteger(num)) return null;
  if (yearText.length === 4) return num;
  if (yearText.length === 2) return num >= 70 ? 1900 + num : 2000 + num;
  return null;
}

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/;
const SLASH_DATE_PATTERN = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/;
const DASH_DATE_PATTERN = /^(\d{1,2})-(\d{1,2})-(\d{2}|\d{4})$/;

function parseIsoDate(raw: string): string | null {
  const match = ISO_DATE_PATTERN.exec(raw);
  const year = match?.[1];
  const month = match?.[2];
  const day = match?.[3];
  if (!year || !month || !day) return null;
  const candidate = `${year}-${month}-${day}`;
  return isValidDateOnlyString(candidate) ? candidate : null;
}

function resolveMonthDayOrder(
  first: number,
  second: number,
  format: Exclude<BookkeepingCsvDateFormat, "iso">,
): { readonly day: number; readonly month: number } | null {
  const isMdy = format === "mdy_slash" || format === "mdy_dash";
  const month = isMdy ? first : second;
  const day = isMdy ? second : first;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { day, month };
}

/**
 * Strictly parses a CSV date cell into `YYYY-MM-DD`, rejecting invalid
 * calendar dates like Feb 30 or month 13.
 */
export function parseBankCsvDate(raw: string, format: BookkeepingCsvDateFormat): string | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  if (format === "iso") return parseIsoDate(trimmed);

  const isSlash = format === "mdy_slash" || format === "dmy_slash";
  const match = (isSlash ? SLASH_DATE_PATTERN : DASH_DATE_PATTERN).exec(trimmed);
  if (!match) return null;

  const year = expandTwoDigitYear(match[3] ?? "");
  if (year === null) return null;
  const order = resolveMonthDayOrder(Number(match[1]), Number(match[2]), format);
  if (!order) return null;

  const candidate = `${String(year).padStart(4, "0")}-${pad2(order.month)}-${pad2(order.day)}`;
  return isValidDateOnlyString(candidate) ? candidate : null;
}

function detectDateFormatFromSamples(samples: readonly string[]): BookkeepingCsvDateFormat {
  for (const raw of samples) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (ISO_DATE_PATTERN.test(trimmed)) return "iso";
    const slash = SLASH_DATE_PATTERN.exec(trimmed);
    if (slash) {
      const first = Number(slash[1]);
      const second = Number(slash[2]);
      if (first > 12 && second <= 12) return "dmy_slash";
      if (first <= 12 && second > 12) return "mdy_slash";
      continue;
    }
    const dash = DASH_DATE_PATTERN.exec(trimmed);
    if (dash) {
      const first = Number(dash[1]);
      const second = Number(dash[2]);
      if (first > 12 && second <= 12) return "dmy_dash";
      if (first <= 12 && second > 12) return "mdy_dash";
      continue;
    }
  }
  return "mdy_slash";
}

function findHeaderIndex(headers: readonly string[], candidates: readonly string[]): number {
  const normalized = headers.map((h) => h.trim().toLowerCase());
  for (const candidate of candidates) {
    const exact = normalized.indexOf(candidate);
    if (exact !== -1) return exact;
  }
  for (const candidate of candidates) {
    const partial = normalized.findIndex((h) => h.includes(candidate));
    if (partial !== -1) return partial;
  }
  return -1;
}

/**
 * Heuristically suggests column mapping from common US bank CSV headers.
 */
export function suggestBankCsvMapping(
  headers: readonly string[],
  dataRows: readonly (readonly string[])[],
): BookkeepingCsvColumnMapping {
  const dateIdx = Math.max(
    0,
    findHeaderIndex(headers, ["posting date", "transaction date", "posted date", "date"]),
  );
  const descIdx = Math.max(
    0,
    findHeaderIndex(headers, ["description", "memo", "payee", "merchant", "name", "details"]),
  );
  const debitIdx = findHeaderIndex(headers, ["debit", "withdrawal", "withdrawals", "outflow"]);
  const creditIdx = findHeaderIndex(headers, ["credit", "deposit", "deposits", "inflow"]);
  const amountIdx = findHeaderIndex(headers, ["amount", "transaction amount", "net"]);

  const dateSamples = dataRows.slice(0, 10).map((row) => row[dateIdx] ?? "");
  const dateFormat = detectDateFormatFromSamples(dateSamples);

  if (debitIdx !== -1 || creditIdx !== -1) {
    return {
      amountColumn: null,
      amountMode: "debit_credit",
      creditColumn: creditIdx !== -1 ? creditIdx : null,
      dateColumn: dateIdx,
      dateFormat,
      debitColumn: debitIdx !== -1 ? debitIdx : null,
      descriptionColumn: descIdx,
      hasHeaderRow: true,
    };
  }

  return {
    amountColumn: amountIdx !== -1 ? amountIdx : Math.min(2, Math.max(0, headers.length - 1)),
    amountMode: "signed",
    creditColumn: null,
    dateColumn: dateIdx,
    dateFormat,
    debitColumn: null,
    descriptionColumn: descIdx,
    hasHeaderRow: true,
  };
}

function parseColumnMoneyAbs(
  raw: string,
  label: "debit" | "credit",
): { readonly cents: number; readonly error: string | null } {
  if (!raw) return { cents: 0, error: null };
  const parsed = parseCsvMoneyToCents(raw);
  if (parsed === null) {
    return { cents: 0, error: `Invalid ${label} amount: "${raw}".` };
  }
  return { cents: Math.abs(parsed), error: null };
}

function parseRowAmountCents(
  row: readonly string[],
  mapping: BookkeepingCsvColumnMapping,
): { readonly amountCents: number | null; readonly error: string | null } {
  if (mapping.amountMode === "signed") {
    const raw = (mapping.amountColumn !== null ? (row[mapping.amountColumn] ?? "") : "").trim();
    if (!raw) return { amountCents: null, error: "Amount is empty." };
    const cents = parseCsvMoneyToCents(raw);
    if (cents === null) return { amountCents: null, error: `Invalid amount: "${raw}".` };
    return { amountCents: cents, error: null };
  }

  const debitRaw = (mapping.debitColumn !== null ? (row[mapping.debitColumn] ?? "") : "").trim();
  const creditRaw = (mapping.creditColumn !== null ? (row[mapping.creditColumn] ?? "") : "").trim();
  if (!debitRaw && !creditRaw) {
    return { amountCents: null, error: "Both debit and credit are empty." };
  }

  const debit = parseColumnMoneyAbs(debitRaw, "debit");
  if (debit.error !== null) return { amountCents: null, error: debit.error };
  const credit = parseColumnMoneyAbs(creditRaw, "credit");
  if (credit.error !== null) return { amountCents: null, error: credit.error };

  const net = credit.cents - debit.cents;
  if (!Number.isSafeInteger(net)) {
    return { amountCents: null, error: "Amount exceeds safe range." };
  }
  return { amountCents: net, error: null };
}

function loadCsvRowsBounded(csvText: string): string[][] {
  const cleaned = stripUtf8Bom(csvText);
  if (cleaned.length > BANK_CSV_MAX_BYTES) {
    throw new BankCsvImportError(
      "csv_too_large",
      `Bank CSV file exceeds the ${String(Math.floor(BANK_CSV_MAX_BYTES / (1024 * 1024)))} MB limit.`,
    );
  }
  let rows: string[][];
  try {
    rows = parseCsvRows(cleaned);
  } catch (error: unknown) {
    if (error instanceof CsvRowsError) {
      throw new BankCsvImportError("csv_parse_error", error.message);
    }
    throw error;
  }
  if (rows.length > BANK_CSV_MAX_ROWS + 1) {
    throw new BankCsvImportError(
      "csv_too_many_rows",
      `Bank CSV exceeds the ${String(BANK_CSV_MAX_ROWS)} row limit.`,
    );
  }
  return rows;
}

function parseSingleRow(
  rawCells: readonly string[],
  rowIndex: number,
  mapping: BookkeepingCsvColumnMapping,
): BookkeepingCsvPreviewRow {
  const rawDate = rawCells[mapping.dateColumn] ?? "";
  const entryDate = parseBankCsvDate(rawDate, mapping.dateFormat);
  const rawDescription = (rawCells[mapping.descriptionColumn] ?? "").trim();
  const amountResult = parseRowAmountCents(rawCells, mapping);

  const errors: string[] = [];
  if (entryDate === null) errors.push(`Invalid date: "${rawDate}".`);
  if (amountResult.error !== null) errors.push(amountResult.error);
  if (amountResult.amountCents === 0) errors.push("Amount must be non-zero.");

  return {
    amountCents: amountResult.amountCents,
    description: rawDescription,
    entryDate,
    error: errors.length > 0 ? errors.join(" ") : null,
    rawCells: [...rawCells],
    rowIndex,
    valid: errors.length === 0,
  };
}

export function previewBankCsv(
  csvText: string,
  explicitMapping?: BookkeepingCsvColumnMapping,
): {
  readonly hasValidMapping: boolean;
  readonly headers: string[];
  readonly mapping: BookkeepingCsvColumnMapping;
  readonly previewRows: BookkeepingCsvPreviewRow[];
  readonly totalRows: number;
} {
  const allRows = loadCsvRowsBounded(csvText);
  if (allRows.length === 0) {
    const emptyMapping: BookkeepingCsvColumnMapping = explicitMapping ?? {
      amountColumn: 2,
      amountMode: "signed",
      creditColumn: null,
      dateColumn: 0,
      dateFormat: "mdy_slash",
      debitColumn: null,
      descriptionColumn: 1,
      hasHeaderRow: true,
    };
    return {
      hasValidMapping: false,
      headers: [],
      mapping: emptyMapping,
      previewRows: [],
      totalRows: 0,
    };
  }

  const assumeHeader = explicitMapping?.hasHeaderRow ?? true;
  const firstRow = allRows[0] ?? [];
  const headers = assumeHeader
    ? firstRow.map((cell, index) => cell || `Column ${String(index + 1)}`)
    : firstRow.map((_, index) => `Column ${String(index + 1)}`);
  const dataRows = assumeHeader ? allRows.slice(1) : allRows;

  const mapping = explicitMapping ?? suggestBankCsvMapping(headers, dataRows);
  const previewRows = dataRows
    .slice(0, BANK_CSV_PREVIEW_ROWS)
    .map((row, idx) => parseSingleRow(row, idx, mapping));
  const hasValidMapping = previewRows.length > 0 && previewRows.every((row) => row.valid);

  return {
    hasValidMapping,
    headers,
    mapping,
    previewRows,
    totalRows: dataRows.length,
  };
}

/**
 * Deterministic fingerprint combining date, signed integer cents, normalized
 * description, and same-day ordinal so genuinely identical charges on the same
 * day are both imported while overlapping CSV downloads deduplicate.
 */
export function buildBankLineFingerprint(
  entryDate: string,
  amountCents: number,
  normalizedDescription: string,
  sameDayOrdinal: number,
): string {
  return `${entryDate}|${String(amountCents)}|${normalizedDescription}|${String(sameDayOrdinal)}`;
}

/**
 * Parses an entire bank CSV into validated lines with same-day ordinal
 * fingerprints. Throws `BankCsvImportError` if any row is invalid or caps are
 * exceeded.
 */
export function parseBankCsvForImport(
  csvText: string,
  mapping: BookkeepingCsvColumnMapping,
): ParsedBankCsvLine[] {
  const allRows = loadCsvRowsBounded(csvText);
  const dataRows = mapping.hasHeaderRow ? allRows.slice(1) : allRows;
  if (dataRows.length === 0) {
    throw new BankCsvImportError("csv_invalid_rows", "The CSV file contains no data rows.");
  }
  if (dataRows.length > BANK_CSV_MAX_ROWS) {
    throw new BankCsvImportError(
      "csv_too_many_rows",
      `Bank CSV exceeds the ${String(BANK_CSV_MAX_ROWS)} row limit.`,
    );
  }

  const parsed: ParsedBankCsvLine[] = [];
  const ordinalCounts = new Map<string, number>();

  for (let i = 0; i < dataRows.length; i += 1) {
    const rawRow = dataRows[i] ?? [];
    const preview = parseSingleRow(rawRow, i, mapping);
    if (!preview.valid || preview.entryDate === null || preview.amountCents === null) {
      throw new BankCsvImportError(
        "csv_invalid_rows",
        `Row ${String(i + 1)}: ${preview.error ?? "Invalid row."}`,
      );
    }
    const normalizedDescription = normalizeBankDescription(preview.description);
    const ordinalKey = `${preview.entryDate}|${String(preview.amountCents)}|${normalizedDescription}`;
    const ordinal = ordinalCounts.get(ordinalKey) ?? 0;
    ordinalCounts.set(ordinalKey, ordinal + 1);

    parsed.push({
      amountCents: preview.amountCents,
      description: preview.description,
      entryDate: preview.entryDate,
      fingerprint: buildBankLineFingerprint(
        preview.entryDate,
        preview.amountCents,
        normalizedDescription,
        ordinal,
      ),
      normalizedDescription,
      rowIndex: i,
    });
  }

  return parsed;
}
