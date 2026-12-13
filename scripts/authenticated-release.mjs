import { probe } from "./qualify-staging.mjs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  assertStagingFreshness,
  releasesDir,
  run,
  selectStagingReceipt,
  verifyArtifactMatchesReceipt,
  WORKER_CONFIG,
  writeReceiptAtomic,
} from "./release-shared.mjs";

const stagingWorkerUrl =
  "https://choir-management-cloudflare-staging.wes-osborn-account.workers.dev";
export const PHASES = [
  {
    args: ["scripts/qualify-staging-auth.mjs"],
    label: "Anonymous & Authenticated Boundary Sweeps",
    name: "auth-boundaries",
  },
  {
    args: ["scripts/qualify-staging-evidence.mjs"],
    label: "Route Probes & Safe Boundary Evidence",
    name: "route-probes",
  },
  {
    args: ["scripts/qualify-staging-roster.mjs"],
    label: "Roster CRUD, Import/Export & Isolation",
    name: "roster",
  },
  {
    args: ["scripts/qualify-staging-rsvp-attendance.mjs"],
    label: "RSVP, Attendance Lifecycle & CSV Checksums",
    name: "rsvp-attendance",
  },
  {
    args: ["scripts/qualify-staging-export.mjs"],
    label: "Organization Export Manifest & Checksum Validation",
    name: "export",
  },
  {
    args: ["scripts/qualify-staging-ticket-reminder.mjs"],
    label: "Ticket Reminders & Refund Boundary",
    name: "ticket-reminder",
  },
  {
    args: ["scripts/qualify-staging-queue-dead-letter.mjs"],
    label: "Queue Dead-Letter Creation & Dismissal",
    name: "queue-dead-letter",
  },
  {
    args: ["scripts/qualify-staging-scheduler.mjs"],
    label: "Scheduler, Event Reminders & Attendance Reports",
    name: "scheduler",
  },
  {
    args: ["scripts/qualify-staging-stripe-commerce.mjs"],
    label: "Stripe Sandbox & Commercial Flow Qualification",
    name: "stripe-commerce",
  },
  {
    args: ["scripts/qualify-staging-setup-maintenance.mjs"],
    label: "Setup Wizard & Maintenance Tasks Qualification",
    name: "setup-maintenance",
  },
];

export function defaultGetStagingStatus(
  wranglerRunner = (args, options) => run("npx", ["--no-install", "wrangler", ...args], options),
) {
  return JSON.parse(
    wranglerRunner(
      ["deployments", "status", "--json", "--config", WORKER_CONFIG, "--env", "staging"],
      { capture: true },
    ),
  );
}

export async function defaultGetStagingHealthVersion() {
  const { version } = await probe({
    expected: "health",
    label: "staging Worker",
    url: stagingWorkerUrl + "/api/health",
  });
  return version;
}

const proofPath = (options) => join(releasesDir(options), "authenticated-staging.json");

function identity(receipt) {
  return {
    schemaVersion: 1,
    environment: "staging",
    commitSha: receipt.commitSha,
    workerVersionId: receipt.workerVersionId,
    deploymentId: receipt.deploymentId,
    artifactManifestSha256: receipt.artifactManifestSha256,
    lockfileSha256: receipt.lockfileSha256,
    stagedAt: receipt.qualifiedAt,
  };
}

async function currentStaging(options) {
  const healthVersion = await (options.health ?? defaultGetStagingHealthVersion)();
  await (options.productHealth ?? probe)(
    {
      expected: "health",
      label: "staging product",
      url: "https://staging.musicsite.org/api/health",
    },
    { expectedVersion: healthVersion },
  );
  const { receipt } = await selectStagingReceipt({ ...options, sha: healthVersion });
  const stagingStatus = await (options.status ?? defaultGetStagingStatus)();
  assertStagingFreshness({ receipt, stagingStatus, healthVersion });
  await verifyArtifactMatchesReceipt(receipt.artifactDir, receipt);
  return receipt;
}

export async function beginAuthenticatedRun(productUrl, options = {}) {
  if (productUrl !== "https://staging.musicsite.org")
    throw new Error("Full qualification requires permanent staging.");
  const env = options.env ?? process.env;
  const slugs = (env.STAGING_ORG_SLUGS ?? "lcc,lmc")
    .split(",")
    .map((slug) => slug.trim().toLowerCase());
  if (!["lcc", "lmc"].every((slug) => slugs.includes(slug)))
    throw new Error("Full qualification requires both seeded Organization hosts.");
  // A failed or interrupted full rerun must not leave a previous pass usable.
  await writeReceiptAtomic(proofPath(options), { schemaVersion: 1, state: "pending" });
  return currentStaging(options);
}

function assertResults(results) {
  if (
    !Array.isArray(results) ||
    results.length !== PHASES.length ||
    !PHASES.every(
      ({ name }, index) => results[index]?.name === name && results[index]?.passed === true,
    )
  ) {
    throw new Error("All authenticated staging phases must pass in full.");
  }
}

export async function completeAuthenticatedRun(receipt, results, options = {}) {
  assertResults(results);
  const current = await currentStaging(options);
  if (JSON.stringify(identity(current)) !== JSON.stringify(identity(receipt)))
    throw new Error("Staging changed during qualification.");
  await writeReceiptAtomic(proofPath(options), {
    ...identity(receipt),
    completedAt: new Date().toISOString(),
    phases: results.map(({ name, passed, duration }) => ({
      name,
      passed,
      durationSeconds: Number(duration),
    })),
  });
}

export async function requireAuthenticatedRun(receipt, options = {}) {
  try {
    const record = JSON.parse(await readFile(proofPath(options), "utf8"));
    assertResults(record.phases);
    const completed = Date.parse(record.completedAt);
    if (
      !Object.entries(identity(receipt)).every(([key, value]) => record[key] === value) ||
      typeof record.completedAt !== "string" ||
      !Number.isFinite(completed) ||
      completed > Date.now() ||
      !(completed >= Date.parse(receipt.qualifiedAt))
    ) {
      throw new Error("Staging identity or time mismatch.");
    }
    return record;
  } catch {
    throw new Error(
      "Missing or invalid authenticated staging evidence for this deployment. Run npm run qualify:staging:all.",
    );
  }
}
