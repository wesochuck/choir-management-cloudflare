/**
 * Strict integer-cent money parsing and formatting for Bookkeeping.
 * All ledger storage and arithmetic uses safe integer cents to avoid float drift.
 */

const MAX_SAFE_DOLLAR_CENTS = 9_007_199_254_740_991; // Number.MAX_SAFE_INTEGER

const STRICT_AMOUNT_PATTERN = /^(\d+)(?:\.(\d{1,2}))?$/;
const STRICT_SIGNED_AMOUNT_PATTERN = /^([+-]?)(\d+)(?:\.(\d{1,2}))?$/;
const COMMA_GROUPED_DIGITS = /^\d{1,3}(?:,\d{3})*$/;

function parseUnsignedNormalized(raw: string): number | null {
  const withoutDollar = raw.startsWith("$") ? raw.slice(1).trim() : raw;
  const dotIndex = withoutDollar.indexOf(".");
  let integerPart = dotIndex === -1 ? withoutDollar : withoutDollar.slice(0, dotIndex);
  const fractionPart = dotIndex === -1 ? undefined : withoutDollar.slice(dotIndex + 1);

  if (integerPart.includes(",")) {
    if (!COMMA_GROUPED_DIGITS.test(integerPart)) return null;
    integerPart = integerPart.replaceAll(",", "");
  }

  const candidate = fractionPart !== undefined ? `${integerPart}.${fractionPart}` : integerPart;
  const match = STRICT_AMOUNT_PATTERN.exec(candidate);
  if (!match) return null;

  const dollars = match[1];
  const centsText = (match[2] ?? "").padEnd(2, "0");
  if (!dollars) return null;

  // Use BigInt to guard against overflow past MAX_SAFE_INTEGER before converting.
  const totalBig = BigInt(dollars) * 100n + BigInt(centsText);
  if (totalBig > BigInt(MAX_SAFE_DOLLAR_CENTS)) return null;
  return Number(totalBig);
}

/**
 * Parses a positive dollar string (e.g. "1234.56", "$1,234.56", "45") into
 * non-negative integer cents. Rejects negative values, more than 2 decimals,
 * NaN/Infinity, empty input, and values exceeding Number.MAX_SAFE_INTEGER.
 */
export function parsePositiveMoneyToCents(input: string): number | null {
  const trimmed = input.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.startsWith("-") || trimmed.startsWith("+") || trimmed.startsWith("(")) {
    return null;
  }
  return parseUnsignedNormalized(trimmed);
}

/**
 * Parses a signed dollar string including accounting parentheses `($45.00)`,
 * leading `-`/`+` (before or after `$`), and comma-grouped thousands.
 * Rejects more than 2 decimal places, malformed commas, and overflow.
 */
export function parseSignedMoneyToCents(input: string): number | null {
  let trimmed = input.trim();
  if (trimmed.length === 0) return null;

  let negative = false;
  if (trimmed.startsWith("(") && trimmed.endsWith(")")) {
    negative = true;
    trimmed = trimmed.slice(1, -1).trim();
    if (trimmed.startsWith("-") || trimmed.startsWith("+") || trimmed.startsWith("(")) {
      return null;
    }
  } else {
    // Support "-$12.34", "$-12.34", "+12.34", "-0.01"
    if (trimmed.startsWith("-")) {
      negative = true;
      trimmed = trimmed.slice(1).trim();
    } else if (trimmed.startsWith("+")) {
      trimmed = trimmed.slice(1).trim();
    } else if (trimmed.startsWith("$-")) {
      negative = true;
      trimmed = `$${trimmed.slice(2).trim()}`;
    } else if (trimmed.startsWith("$+")) {
      trimmed = `$${trimmed.slice(2).trim()}`;
    }
  }

  const unsigned = parseUnsignedNormalized(trimmed);
  if (unsigned === null) return null;
  if (unsigned === 0) return 0;
  return negative ? -unsigned : unsigned;
}

/**
 * Parses a plain numeric CSV amount string into integer cents (signed).
 * Alias for `parseSignedMoneyToCents` with explicit naming for CSV callers.
 */
export function parseCsvMoneyToCents(input: string): number | null {
  return parseSignedMoneyToCents(input);
}

/**
 * Formats integer cents as a USD currency string (e.g. "$1,234.56" or "-$45.00").
 */
export function formatCents(cents: number, options?: { readonly showSign?: boolean }): string {
  if (!Number.isSafeInteger(cents)) {
    throw new RangeError("Money amount must be a safe integer number of cents.");
  }
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100);
  const remainder = abs % 100;
  const formattedDollars = dollars.toLocaleString("en-US");
  const formattedCents = String(remainder).padStart(2, "0");
  const sign = cents < 0 ? "-" : options?.showSign && cents > 0 ? "+" : "";
  return `${sign}$${formattedDollars}.${formattedCents}`;
}

/**
 * Formats integer cents as a plain decimal input string (e.g. "1234.56" or "-45.00")
 * suitable for `<input type="text" inputMode="decimal">`.
 */
export function formatCentsForInput(cents: number): string {
  if (!Number.isSafeInteger(cents)) {
    throw new RangeError("Money amount must be a safe integer number of cents.");
  }
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100);
  const remainder = String(abs % 100).padStart(2, "0");
  return `${cents < 0 ? "-" : ""}${String(dollars)}.${remainder}`;
}

/**
 * Validates that a plain decimal string (no `$` or commas) has at most 2 decimal places
 * and returns signed integer cents.
 */
export function parseStrictDecimalToCents(input: string): number | null {
  const trimmed = input.trim();
  const match = STRICT_SIGNED_AMOUNT_PATTERN.exec(trimmed);
  if (!match) return null;
  const sign = match[1] === "-" ? -1 : 1;
  const dollars = match[2];
  const centsText = (match[3] ?? "").padEnd(2, "0");
  if (!dollars) return null;
  const totalBig = BigInt(dollars) * 100n + BigInt(centsText);
  if (totalBig > BigInt(MAX_SAFE_DOLLAR_CENTS)) return null;
  const num = Number(totalBig);
  return num === 0 ? 0 : sign * num;
}
