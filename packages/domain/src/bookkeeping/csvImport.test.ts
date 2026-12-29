import { BANK_CSV_MAX_ROWS } from "@choir/contracts";
import { describe, expect, it } from "vitest";

import {
  BankCsvImportError,
  normalizeBankDescription,
  parseBankCsvDate,
  parseBankCsvForImport,
  previewBankCsv,
} from "./csvImport";

describe("bookkeeping bank CSV import", () => {
  it("parses Chase-style single signed CSV with BOM, CRLF, and quoted commas", () => {
    const csv = [
      "\uFEFFPosting Date,Description,Amount",
      '03/01/2026,"First Baptist Church, Hall Rent",-450.00',
      '03/02/2026,"STRIPE TRANSFER",-0.01',
      '03/03/2026,"MOBILE DEPOSIT","1,234.56"',
      '03/04/2026,"OFFICE SUPPLY REFUND",(45.00)',
    ].join("\r\n");

    const preview = previewBankCsv(csv);
    expect(preview.hasValidMapping).toBe(true);
    expect(preview.totalRows).toBe(4);
    expect(preview.previewRows[0]?.entryDate).toBe("2026-03-01");
    expect(preview.previewRows[0]?.amountCents).toBe(-45000);
    expect(preview.previewRows[1]?.amountCents).toBe(-1);
    expect(preview.previewRows[2]?.amountCents).toBe(123456);
    expect(preview.previewRows[3]?.amountCents).toBe(-4500);

    const parsed = parseBankCsvForImport(csv, preview.mapping);
    expect(parsed).toHaveLength(4);
    expect(parsed[0]?.description).toBe("First Baptist Church, Hall Rent");
  });

  it("parses debit/credit column CSV (Bank of America / Wells Fargo style)", () => {
    const csv = [
      "Date,Description,Debit,Credit",
      "2026-01-10,Sheet Music Store,85.50,",
      "2026-01-12,Check Deposit,,500.00",
      "2026-01-15,Stripe Payout,,1245.75",
    ].join("\n");

    const preview = previewBankCsv(csv);
    expect(preview.hasValidMapping).toBe(true);
    expect(preview.mapping.amountMode).toBe("debit_credit");
    expect(preview.mapping.dateFormat).toBe("iso");
    expect(preview.previewRows[0]?.amountCents).toBe(-8550);
    expect(preview.previewRows[1]?.amountCents).toBe(50000);
    expect(preview.previewRows[2]?.amountCents).toBe(124575);
  });

  it("parses Capital One style CSV with 2-digit year and parentheses negatives", () => {
    const csv = [
      "Transaction Date,Description,Transaction Amount",
      "02/05/26,ACME PRINTING,($120.25)",
      "02/06/26,INTEREST EARNED,$1.05",
    ].join("\n");

    const preview = previewBankCsv(csv);
    expect(preview.hasValidMapping).toBe(true);
    expect(preview.previewRows[0]?.entryDate).toBe("2026-02-05");
    expect(preview.previewRows[0]?.amountCents).toBe(-12025);
    expect(preview.previewRows[1]?.amountCents).toBe(105);
  });

  it("assigns distinct same-day ordinal fingerprints for identical charges and matches across overlapping files", () => {
    const fileA = [
      "Date,Description,Amount",
      "04/01/2026,COFFEE SHOP,-5.25",
      "04/01/2026,COFFEE SHOP,-5.25",
      "04/02/2026,UTILITIES,-90.00",
    ].join("\n");

    const fileB = [
      "Date,Description,Amount",
      "04/01/2026,COFFEE SHOP,-5.25",
      "04/01/2026,COFFEE SHOP,-5.25",
      "04/03/2026,POSTAGE,-12.00",
    ].join("\n");

    const mapping = previewBankCsv(fileA).mapping;
    const linesA = parseBankCsvForImport(fileA, mapping);
    const linesB = parseBankCsvForImport(fileB, mapping);

    expect(linesA[0]?.fingerprint).not.toBe(linesA[1]?.fingerprint);
    expect(linesA[0]?.fingerprint).toBe(linesB[0]?.fingerprint);
    expect(linesA[1]?.fingerprint).toBe(linesB[1]?.fingerprint);
    expect(linesA[2]?.fingerprint).not.toBe(linesB[2]?.fingerprint);
  });

  it("flags invalid amounts (3 decimals, NaN) and invalid calendar dates in preview", () => {
    const csv = [
      "Date,Description,Amount",
      "02/30/2026,Bad Date,-10.00",
      "03/01/2026,Three Decimals,-10.999",
      "03/02/2026,Not A Number,NaN",
      "03/03/2026,Zero Row,0.00",
    ].join("\n");

    const preview = previewBankCsv(csv);
    expect(preview.hasValidMapping).toBe(false);
    expect(preview.previewRows[0]?.valid).toBe(false);
    expect(preview.previewRows[1]?.valid).toBe(false);
    expect(preview.previewRows[2]?.valid).toBe(false);
    expect(preview.previewRows[3]?.valid).toBe(false);

    expect(() => parseBankCsvForImport(csv, preview.mapping)).toThrow(BankCsvImportError);
  });

  it("rejects CSV exceeding maximum row cap", () => {
    const header = "Date,Description,Amount";
    const rows = Array.from({ length: BANK_CSV_MAX_ROWS + 5 }, () => "01/01/2026,Fee,-1.00");
    const csv = [header, ...rows].join("\n");
    expect(() => previewBankCsv(csv)).toThrow(BankCsvImportError);
  });

  it("strictly validates dates and normalizes bank descriptions", () => {
    expect(parseBankCsvDate("2026-02-28", "iso")).toBe("2026-02-28");
    expect(parseBankCsvDate("2026-02-29", "iso")).toBeNull();
    expect(parseBankCsvDate("13/01/2026", "mdy_slash")).toBeNull();
    expect(parseBankCsvDate("13/01/2026", "dmy_slash")).toBe("2026-01-13");
    expect(normalizeBankDescription("  STRIPE   TRANSFER #1234! ")).toBe("stripe transfer 1234");
  });
});
