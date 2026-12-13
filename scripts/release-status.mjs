import { pathToFileURL } from "node:url";
import {
  defaultGetStagingHealthVersion,
  defaultGetStagingStatus,
  requireAuthenticatedRun,
} from "./authenticated-release.mjs";
import { formatDuration } from "./check-step-runner.mjs";
import { readHistory } from "./release-history.mjs";
import { readQualification, QUALIFICATION_MAX_AGE_MS } from "./release-qualification.mjs";
import { inventory } from "./release-retention.mjs";
import { assertStagingFreshness, run, verifyArtifactMatchesReceipt } from "./release-shared.mjs";
import { probe } from "./qualify-staging.mjs";

export async function printStatus({ offline = false } = {}) {
  const git = (...args) => run("git", args, { capture: true }).trim();
  const head = git("rev-parse", "HEAD");
  const branch = git("branch", "--show-current");
  const dirty = Boolean(git("status", "--porcelain"));
  console.log("Checkout", branch, head, dirty ? "dirty" : "clean");
  if (dirty || branch !== "main") console.log("Publishing and promotion require clean main.");
  try {
    console.log("Local origin/main reference", git("rev-parse", "origin/main"));
  } catch {
    console.log("No local origin/main reference.");
  }
  const { receipt, reason } = await readQualification();
  console.log(
    "Local qualification",
    receipt
      ? "verified until " + new Date(receipt.startedAt + QUALIFICATION_MAX_AGE_MS).toISOString()
      : reason,
  );
  const records = await inventory();
  const staging = records.filter((record) => record.environment === "staging");
  const production = records.find((record) => record.environment === "production");
  console.log("Last staging receipt", staging[0]?.commitSha ?? "none");
  console.log("Last production receipt", production?.commitSha ?? "none");
  let candidate = staging[0];
  if (!offline) {
    try {
      const live = await probe(
        { url: "https://musicsite.org/api/health", expected: "health", label: "production" },
        { expectedEnvironment: "production" },
      );
      console.log("Live production", live.version);
    } catch {
      console.log("Live production unverified.");
    }
    try {
      const healthVersion = await defaultGetStagingHealthVersion();
      console.log("Live staging", healthVersion);
      candidate = staging.find((record) => record.commitSha === healthVersion);
      if (candidate)
        assertStagingFreshness({
          receipt: candidate,
          healthVersion,
          stagingStatus: defaultGetStagingStatus(),
        });
    } catch {
      console.log("Live staging identity unverified. Check connectivity and Wrangler sign-in.");
      candidate = null;
    }
  } else console.log("Offline mode. Live versions have not been verified.");
  if (!candidate) {
    console.log("No confirmed staging candidate.");
    return;
  }
  try {
    await verifyArtifactMatchesReceipt(candidate.artifactDir, candidate);
    console.log("Staging artifact and lockfile verified.");
    await requireAuthenticatedRun(candidate);
    console.log(
      "Authenticated staging evidence verified. Separate production approval and live preflights still required.",
    );
  } catch (error) {
    console.log("Promotion blocked.", error.message);
  }
}

export async function printHistory() {
  const runs = await readHistory();
  const issues = new Map();
  if (!runs.length) console.log("No local timing history yet.");
  for (const run of runs.slice(0, 30)) {
    console.log(
      new Date(run.startedAt).toISOString(),
      run.kind,
      run.commitSha?.slice(0, 12) ?? "uncommitted",
      run.passed ? "PASS" : "FAIL",
      formatDuration(run.durationMs),
    );
    for (const step of run.steps.filter((step) => !step.passed || step.durationMs >= 10000))
      console.log("  ", step.label, formatDuration(step.durationMs), step.passed ? "" : "FAILED");
    if (run.browser) {
      console.log(
        "  Chromium",
        run.browser.total,
        "tests,",
        run.browser.workers,
        "workers,",
        run.browser.issues.reduce((sum, item) => sum + item.retries, 0),
        "retries",
      );
      for (const issue of run.browser.issues) {
        const item = issues.get(issue.id) ?? { ...issue, runs: 0, failures: 0 };
        item.runs++;
        if (issue.outcome === "unexpected") item.failures++;
        issues.set(issue.id, item);
      }
    }
  }
  for (const item of [...issues.values()].sort((a, b) => b.runs - a.runs)) {
    console.log(
      item.project,
      item.file + "#" + item.line,
      item.runs,
      "runs with retries or failures,",
      item.failures,
      "failed",
    );
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  if (process.argv.includes("--history")) await printHistory();
  else await printStatus({ offline: process.argv.includes("--offline") });
}
