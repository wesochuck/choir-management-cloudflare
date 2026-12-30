#!/usr/bin/env node
// Enforces Cloudflare's hosted SQLite compound SELECT limit (SQLITE_MAX_COMPOUND_SELECT = 5).
// Local Node/Vitest SQLite allows up to 500 terms, so multi-branch UNION queries can pass
// tests locally while throwing "too many terms in compound SELECT" on Cloudflare D1 / DO SQLite.
import fs from "node:fs";
import { globSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const MAX_COMPOUND_SELECT_TERMS = 5;

const ROOTS = ["apps/worker/src"];
const EXCLUDE_RE = /\.test\.ts$/;
const COMPOUND_OP_RE = /\b(?:UNION(?:\s+ALL)?|INTERSECT|EXCEPT)\b/gi;
const SQL_INDICATOR_RE = /\bSELECT\b/i;

/**
 * Strips SQL line (`--`) and block (`/* *\/`) comments while preserving newlines.
 * @param {string} sql
 * @returns {string}
 */
function stripSqlComments(sql) {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, " "))
    .replace(/--[^\n]*/g, "");
}

/**
 * Computes the maximum number of compound SELECT terms at any single parenthesis level
 * within a SQL string literal (skipping SQL string literals enclosed in single quotes).
 * @param {string} rawSql
 * @returns {number}
 */
export function maxCompoundSelectTermsInSql(rawSql) {
  if (!SQL_INDICATOR_RE.test(rawSql)) return 0;
  const sql = stripSqlComments(rawSql);
  /** @type {number[]} */
  const operatorCounts = [0];
  let maxTerms = 1;
  let inSingleQuote = false;
  let i = 0;

  while (i < sql.length) {
    const ch = sql[i];
    if (inSingleQuote) {
      if (ch === "'") {
        if (sql[i + 1] === "'") {
          i += 2;
          continue;
        }
        inSingleQuote = false;
      }
      i += 1;
      continue;
    }

    if (ch === "'") {
      inSingleQuote = true;
      i += 1;
      continue;
    }

    if (ch === "(") {
      operatorCounts.push(0);
      i += 1;
      continue;
    }

    if (ch === ")") {
      if (operatorCounts.length > 1) {
        operatorCounts.pop();
      }
      i += 1;
      continue;
    }

    if (ch === ";") {
      operatorCounts[operatorCounts.length - 1] = 0;
      i += 1;
      continue;
    }

    COMPOUND_OP_RE.lastIndex = i;
    const match = COMPOUND_OP_RE.exec(sql);
    if (match && match.index === i) {
      const prevChar = i > 0 ? sql[i - 1] : "";
      if (!/[A-Za-z0-9_$]/.test(prevChar)) {
        const depth = operatorCounts.length - 1;
        operatorCounts[depth] = (operatorCounts[depth] ?? 0) + 1;
        const terms = operatorCounts[depth] + 1;
        if (terms > maxTerms) maxTerms = terms;
      }
      i += match[0].length;
      continue;
    }

    i += 1;
  }

  return maxTerms;
}

/**
 * Extracts template literals and quoted string literals from TypeScript source text,
 * returning `{ text, line }` entries. Template expressions `${...}` are replaced with spaces.
 * @param {string} source
 * @returns {Array<{ text: string; line: number }>}
 */
function extractStringLiterals(source) {
  /** @type {Array<{ text: string; line: number }>} */
  const literals = [];
  let i = 0;
  let line = 1;

  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];

    if (ch === "\n") {
      line += 1;
      i += 1;
      continue;
    }

    // Skip JS line comments
    if (ch === "/" && next === "/") {
      while (i < source.length && source[i] !== "\n") i += 1;
      continue;
    }

    // Skip JS block comments
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < source.length && !(source[i] === "*" && source[i + 1] === "/")) {
        if (source[i] === "\n") line += 1;
        i += 1;
      }
      i += 2;
      continue;
    }

    // Template literal
    if (ch === "`") {
      const startLine = line;
      i += 1;
      let text = "";
      while (i < source.length && source[i] !== "`") {
        if (source[i] === "\\") {
          text += source[i] + (source[i + 1] ?? "");
          if (source[i + 1] === "\n") line += 1;
          i += 2;
          continue;
        }
        if (source[i] === "$" && source[i + 1] === "{") {
          i += 2;
          let braceDepth = 1;
          while (i < source.length && braceDepth > 0) {
            if (source[i] === "{") braceDepth += 1;
            else if (source[i] === "}") braceDepth -= 1;
            else if (source[i] === "\n") line += 1;
            i += 1;
          }
          text += " ";
          continue;
        }
        if (source[i] === "\n") line += 1;
        text += source[i];
        i += 1;
      }
      i += 1;
      literals.push({ text, line: startLine });
      continue;
    }

    // Single- or double-quoted JS string literal
    if (ch === '"' || ch === "'") {
      const quote = ch;
      const startLine = line;
      i += 1;
      let text = "";
      while (i < source.length && source[i] !== quote) {
        if (source[i] === "\\") {
          text += source[i] + (source[i + 1] ?? "");
          if (source[i + 1] === "\n") line += 1;
          i += 2;
          continue;
        }
        if (source[i] === "\n") line += 1;
        text += source[i];
        i += 1;
      }
      i += 1;
      literals.push({ text, line: startLine });
      continue;
    }

    i += 1;
  }

  return literals;
}

/**
 * Scans a TypeScript source file for SQL literals exceeding MAX_COMPOUND_SELECT_TERMS.
 * @param {string} source
 * @param {string} filePath
 * @returns {string[]}
 */
export function findCompoundSelectViolations(source, filePath) {
  /** @type {string[]} */
  const violations = [];
  for (const literal of extractStringLiterals(source)) {
    const terms = maxCompoundSelectTermsInSql(literal.text);
    if (terms > MAX_COMPOUND_SELECT_TERMS) {
      violations.push(
        `${filePath}:${literal.line}: SQL compound SELECT has ${terms} terms (max ${MAX_COMPOUND_SELECT_TERMS})`,
      );
    }
  }
  return violations;
}

function main() {
  const files = ROOTS.flatMap((root) => globSync(`${root}/**/*.ts`)).filter(
    (file) => !EXCLUDE_RE.test(file),
  );
  /** @type {string[]} */
  const failures = [];
  for (const file of files) {
    const content = fs.readFileSync(file, "utf8");
    failures.push(...findCompoundSelectViolations(content, file));
  }

  if (failures.length > 0) {
    console.error(
      `check:sql-compound-select failed — ${failures.length} query/queries exceed Cloudflare SQLite's ${MAX_COMPOUND_SELECT_TERMS}-term compound SELECT limit:\n` +
        failures.join("\n"),
    );
    console.error(
      "\nSplit compound SELECT chains into separate single-SELECT queries merged in JS (Set/Map) or batched statements.",
    );
    process.exit(1);
  }

  console.log(
    `check:sql-compound-select passed — no Worker SQL literal exceeds ${MAX_COMPOUND_SELECT_TERMS} compound SELECT terms`,
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main();
}
