import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const WORKER_SRC = join(process.cwd(), "apps", "worker", "src");
const ALLOWED_TRANSPORT = join(WORKER_SRC, "communications", "cloudflareTransport.ts");
const FORBIDDEN_PATTERN = /\bPLATFORM_EMAIL\.send\s*\(/;

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry);
    const stats = statSync(fullPath);
    if (stats.isDirectory()) {
      walk(fullPath, out);
      continue;
    }
    if (!entry.endsWith(".ts") && !entry.endsWith(".tsx")) continue;
    if (entry.endsWith(".test.ts") || entry.endsWith(".test.tsx")) continue;
    out.push(fullPath);
  }
  return out;
}

const violations = [];
for (const file of walk(WORKER_SRC)) {
  if (file === ALLOWED_TRANSPORT) continue;
  const content = readFileSync(file, "utf8");
  if (FORBIDDEN_PATTERN.test(content)) {
    violations.push(relative(process.cwd(), file));
  }
}

if (violations.length > 0) {
  console.error(
    "Email transport boundary violation: PLATFORM_EMAIL.send() is only allowed in apps/worker/src/communications/cloudflareTransport.ts (ADR 0089).",
  );
  for (const violation of violations) {
    console.error(`  - ${violation}`);
  }
  process.exit(1);
}

console.log("Email transport boundaries check passed.");
