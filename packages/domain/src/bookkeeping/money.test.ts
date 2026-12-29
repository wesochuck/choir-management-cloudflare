import { describe, expect, it } from "vitest";

import {
  formatCents,
  formatCentsForInput,
  parseCsvMoneyToCents,
  parsePositiveMoneyToCents,
  parseSignedMoneyToCents,
  parseStrictDecimalToCents,
} from "./money";

describe("bookkeeping money helpers", () => {
  it("parses positive dollar inputs into integer cents", () => {
    expect(parsePositiveMoneyToCents("0")).toBe(0);
    expect(parsePositiveMoneyToCents("0.00")).toBe(0);
    expect(parsePositiveMoneyToCents("45")).toBe(4500);
    expect(parsePositiveMoneyToCents("45.5")).toBe(4550);
    expect(parsePositiveMoneyToCents("$1,234.56")).toBe(123456);
    expect(parsePositiveMoneyToCents("1000000.99")).toBe(100000099);
  });

  it("rejects negative, >2 decimal, NaN, malformed comma, and overflow positive inputs", () => {
    expect(parsePositiveMoneyToCents("")).toBeNull();
    expect(parsePositiveMoneyToCents("-1.00")).toBeNull();
    expect(parsePositiveMoneyToCents("+1.00")).toBeNull();
    expect(parsePositiveMoneyToCents("($45.00)")).toBeNull();
    expect(parsePositiveMoneyToCents("10.999")).toBeNull();
    expect(parsePositiveMoneyToCents("NaN")).toBeNull();
    expect(parsePositiveMoneyToCents("Infinity")).toBeNull();
    expect(parsePositiveMoneyToCents("1,23.45")).toBeNull();
    expect(parsePositiveMoneyToCents("999999999999999.99")).toBeNull();
  });

  it("parses signed dollar inputs including accounting parentheses", () => {
    expect(parseSignedMoneyToCents("$1,234.56")).toBe(123456);
    expect(parseSignedMoneyToCents("($45.00)")).toBe(-4500);
    expect(parseSignedMoneyToCents("(1,000.5)")).toBe(-100050);
    expect(parseSignedMoneyToCents("-0.01")).toBe(-1);
    expect(parseSignedMoneyToCents("-$12.34")).toBe(-1234);
    expect(parseSignedMoneyToCents("$-12.34")).toBe(-1234);
    expect(parseSignedMoneyToCents("+12.34")).toBe(1234);
    expect(parseSignedMoneyToCents("-0.00")).toBe(0);
    expect(parseCsvMoneyToCents("($0.01)")).toBe(-1);
    expect(parseSignedMoneyToCents("(-10.00)")).toBeNull();
    expect(parseSignedMoneyToCents("10.999")).toBeNull();
  });

  it("formats integer cents cleanly", () => {
    expect(formatCents(0)).toBe("$0.00");
    expect(formatCents(123456)).toBe("$1,234.56");
    expect(formatCents(-4500)).toBe("-$45.00");
    expect(formatCents(4500, { showSign: true })).toBe("+$45.00");
    expect(formatCentsForInput(123456)).toBe("1234.56");
    expect(formatCentsForInput(-4500)).toBe("-45.00");
    expect(() => formatCents(1.5)).toThrow(RangeError);
  });

  it("parses strict decimal strings", () => {
    expect(parseStrictDecimalToCents("12.34")).toBe(1234);
    expect(parseStrictDecimalToCents("-0.05")).toBe(-5);
    expect(parseStrictDecimalToCents("$12.34")).toBeNull();
    expect(parseStrictDecimalToCents("12.345")).toBeNull();
  });
});
