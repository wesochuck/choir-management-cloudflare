// Use the same strict pipeline as check:ci, adding Chromium after the verified
// build. Only staging deployment may reuse a completed qualification.
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { executeCi } from "./check-ci.mjs";
import { buildStepEnv, formatDuration, isVerboseMode } from "./check-step-runner.mjs";
import { collectReleaseManifest } from "./release-artifact.mjs";
import { applyReleaseBuildDefaults } from "./release-environment.mjs";
import { startRun } from "./release-history.mjs";
import {
  invalidateQualification,
  qualificationInputs,
  recordQualification,
} from "./release-qualification.mjs";

export async function checkRelease(options = {}) {
  const root = options.root ?? process.cwd();
  const argv = options.argv ?? process.argv;
  const baseEnv = applyReleaseBuildDefaults(options.env ?? process.env);
  const verbose = options.verbose ?? isVerboseMode({ argv, env: baseEnv });
  const startedAt = Date.now();
  const run = startRun("qualification", resolve(root, ".wrangler/releases"));
  await invalidateQualification(root);
  let inputs;
  try {
    inputs = await qualificationInputs(root);
  } catch (error) {
    console.log(
      `Cannot save reusable qualification evidence: ${error.message}. The full gate will still run. Commit changes first to qualify a clean commit.`,
    );
  }
  let manifest;
  let passed = false;
  try {
    const { exitCode } = await executeCi({
      root,
      verbose,
      runner: options.runner,
      audit: options.audit,
      env: buildStepEnv({ ...baseEnv, RELEASE_QUALIFICATION: "1" }, { command: "npm", verbose }),
      release: {
        commitSha: inputs?.commitSha,
        run,
        concurrent: !argv.includes("--serial"),
        beforeSuites: async () => {
          if (inputs) manifest = await collectReleaseManifest(root, inputs.commitSha);
        },
        browser: {
          job: "browser",
          label: "Run Playwright Chromium browser suite",
          command: "npm",
          args: ["run", "test:e2e"],
          env: { E2E_PREBUILT_WEB: "1", RELEASE_HISTORY_ID: run.id },
          logDir: ".cache/check-logs/check-release",
        },
      },
    });
    if (exitCode !== 0) return false;
    if (inputs) {
      await recordQualification({ root, inputs, manifest, startedAt });
      console.log("Saved reusable qualification evidence (valid for four hours from gate start).");
    }
    passed = true;
    console.log(`Full release checks passed in ${formatDuration(Date.now() - startedAt)}.`);
    return true;
  } catch (error) {
    console.error(error.message);
    return false;
  } finally {
    await run.finish(inputs?.commitSha ?? null, passed);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  if (!(await checkRelease())) process.exitCode = 1;
}
