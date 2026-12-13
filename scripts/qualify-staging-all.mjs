#!/usr/bin/env node

import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { getPlatformAdminSession } from "./staging-auth-helper.mjs";
import {
  PHASES,
  beginAuthenticatedRun,
  completeAuthenticatedRun,
} from "./authenticated-release.mjs";
import { loadStagingEnv } from "./qualification-harness.mjs";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// Load local staging env if present
loadStagingEnv();

const productUrl = (process.env.STAGING_PRODUCT_URL ?? "https://staging.musicsite.org").replace(
  /\/$/u,
  "",
);
const email = (process.env.STAGING_AUTH_EMAIL ?? "cwosborn@gmail.com").trim().toLowerCase();

function runPhase(scriptArgs, environment) {
  const result = spawnSync("node", scriptArgs, {
    cwd: repositoryRoot,
    env: environment,
    stdio: "inherit",
  });
  return result.status ?? 1;
}

async function main() {
  console.log("=======================================================");
  console.log(" 🚀 Staging Full-Product Automated Qualification Suite");
  console.log(` Target: ${productUrl}`);

  console.log("=======================================================\n");

  const args = process.argv.slice(2);
  const plan = args.includes("--plan-only");
  const filters = args.filter((arg) => arg !== "--plan-only");
  if (
    filters.length > 1 ||
    filters.some((arg) => arg.startsWith("-") && !arg.startsWith("--only="))
  )
    throw new Error("Expected --plan-only or --only=<phase>.");
  const onlyFilter = filters[0]
    ?.replace(/^--only=/u, "")
    .trim()
    .toLowerCase();
  if (onlyFilter === "") throw new Error("A phase filter cannot be empty.");
  const phasesToRun = onlyFilter
    ? PHASES.filter(
        (phase, idx) =>
          phase.name.toLowerCase().includes(onlyFilter) || String(idx + 1) === onlyFilter,
      )
    : PHASES;

  if (phasesToRun.length === 0) {
    console.error(
      `Unknown phase filter "${onlyFilter}". Available phases: ${PHASES.map((p) => p.name).join(", ")}`,
    );
    process.exit(1);
  }

  if (plan) {
    for (const phase of phasesToRun) console.log(phase.name);
    return;
  }
  const receipt = onlyFilter ? null : await beginAuthenticatedRun(productUrl);
  console.log("Step 0: Establishing Authenticated Staging Session...");
  const cookie = await getPlatformAdminSession({ email, productUrl });
  console.log("✅ Authenticated staging session active.\n");

  const environment = {
    ...process.env,
    STAGING_AUTH_EMAIL: email,
    STAGING_EXPORT_CREATE: process.env.STAGING_EXPORT_CREATE ?? "1",
    STAGING_PRODUCT_URL: productUrl,
    STAGING_RUN_MAINTENANCE: "1",
    STAGING_SESSION_COOKIE: cookie,
    STAGING_STATUS_AUTOMATION_ALLOW_FIXTURE: "1",
  };

  const results = [];
  let failures = 0;

  for (const [index, phase] of phasesToRun.entries()) {
    console.log(`\n-------------------------------------------------------`);
    console.log(
      `[Phase ${String(index + 1)}/${String(phasesToRun.length)}] Running ${phase.label}...`,
    );
    console.log(`-------------------------------------------------------`);

    const startTime = Date.now();
    const status = runPhase(phase.args, environment);
    const duration = ((Date.now() - startTime) / 1000).toFixed(1);

    if (status === 0) {
      console.log(`\n✅ PASS ${phase.name} (${duration}s)`);
      results.push({ duration, name: phase.name, passed: true });
    } else {
      console.log(`\n❌ FAIL ${phase.name} (${duration}s, exit code: ${String(status)})`);
      results.push({ duration, name: phase.name, passed: false });
      failures += 1;
      // Continue through remaining phases to capture full report
    }
  }

  console.log("\n=======================================================");
  console.log(" 📊 Staging Qualification Summary");
  console.log("=======================================================");
  for (const res of results) {
    console.log(`${res.passed ? "✅ PASS" : "❌ FAIL"} ${res.name} (${res.duration}s)`);
  }
  console.log("=======================================================");
  console.log(
    `Total: ${String(results.length)} phases | Passed: ${String(results.length - failures)} | Failed: ${String(failures)}`,
  );
  console.log("=======================================================\n");

  if (failures > 0) {
    process.exitCode = 1;
  } else if (receipt) {
    await completeAuthenticatedRun(receipt, results);
    console.log("Saved authenticated staging qualification for " + receipt.commitSha);
  } else {
    console.log("Filtered diagnostics do not qualify a release for production.");
  }
}

await main();
