#!/usr/bin/env node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE_ROOTS = ["apps", "packages"];
const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs"]);
const IGNORED_DIRS = new Set(["node_modules", "dist", "coverage", ".wrangler", "e2e"]);

const FORBIDDEN_PATTERNS = [
  {
    name: "regex HTML tag stripping/matching",
    regex: /\/<\(\?:?\\?\/|\.<\[[^>]*\]\+>|\/<\[[^>]*\]\+\/|\/<\([^)]*\)[^>]*>/,
  },
  {
    name: "regex HTML tag replace (/<[^>]+>/ or /<\\/?...>/ or /<br...>/i)",
    regex: /\.replace\(\s*\/<(?:\\\/|\(\\\/\?\)|\[|\^|br\b|!--)/i,
  },
  {
    name: "regex HTML comment stripping",
    regex: /\/<!--[\s\S]*?-->\//,
  },
  {
    name: "RegExp HTML tag constructor",
    regex: /new\s+RegExp\(\s*[`"']<(?:\$\{|\\\/|\\?<)/,
  },
];

function isTestFile(filePath) {
  return /\.(?:test|spec)\.(?:ts|tsx|js|jsx|mjs)$/.test(filePath);
}

/**
 * Scan source text for regex-based HTML tag or comment parsing.
 * @param {string} source
 * @param {string} filePath
 * @returns {string[]}
 */
export function scanSourceForRegexHtmlParsing(source, filePath) {
  const errors = [];
  const lines = source.split("\n");
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const trimmed = line.trim();
    if (trimmed.startsWith("//") || trimmed.startsWith("*")) continue;
    for (const pattern of FORBIDDEN_PATTERNS) {
      if (pattern.regex.test(line)) {
        errors.push(`${filePath}:${String(index + 1)}: ${pattern.name}`);
      }
    }
  }
  return errors;
}

function collectSourceFiles(dir, out) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const entry of entries) {
    if (IGNORED_DIRS.has(entry)) continue;
    const fullPath = join(dir, entry);
    const stat = statSync(fullPath);
    if (stat.isDirectory()) {
      collectSourceFiles(fullPath, out);
      continue;
    }
    if (isTestFile(entry)) continue;
    const dot = entry.lastIndexOf(".");
    if (dot >= 0 && SOURCE_EXTENSIONS.has(entry.slice(dot))) {
      out.push(fullPath);
    }
  }
}

export function runNoRegexHtmlCheck(root = repositoryRoot) {
  const files = [];
  for (const sourceRoot of SOURCE_ROOTS) {
    collectSourceFiles(join(root, sourceRoot), files);
  }
  const errors = [];
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    const relPath = relative(root, file);
    errors.push(...scanSourceForRegexHtmlParsing(source, relPath));
  }
  return { errors, ok: errors.length === 0 };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = runNoRegexHtmlCheck();
  if (!result.ok) {
    console.error(
      "Regex HTML parsing check failed. Use `sanitize-html` (or `HTMLRewriter` in Workers) instead:",
    );
    for (const error of result.errors) {
      console.error(`- ${error}`);
    }
    process.exit(1);
  }
  console.log("Regex HTML parsing check passed: no regex HTML tag/comment parsers found.");
}
