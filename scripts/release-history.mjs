import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { releasesDir, writeReceiptAtomic } from "./release-shared.mjs";

export function startRun(kind, directory = releasesDir()) {
  const id = randomUUID();
  const startedAt = Date.now();
  const steps = [];
  const history = join(directory, "history");
  return {
    id,
    async measure(label, action, succeeded = () => true) {
      const start = Date.now();
      let passed = false;
      try {
        const value = await action();
        passed = succeeded(value);
        return value;
      } finally {
        steps.push({ label, durationMs: Date.now() - start, passed });
      }
    },
    async finish(commitSha, passed) {
      // Diagnostics must never change the deploy/rollback outcome.
      try {
        await writeReceiptAtomic(join(history, id + ".json"), {
          kind,
          commitSha,
          startedAt,
          durationMs: Date.now() - startedAt,
          passed,
          steps,
        });
      } catch {
        console.warn("Could not save local release timing history.");
      }
    },
  };
}

export async function readHistory(directory = releasesDir()) {
  const history = join(directory, "history");
  const entries = await readdir(history).catch((error) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const runs = [];
  for (const file of entries) {
    if (!/^[a-f0-9-]{36}\.json$/u.test(file)) continue;
    const run = JSON.parse(await readFile(join(history, file), "utf8"));
    if (run.kind === "qualification") {
      const browserPath = join(history, file.replace(".json", ".browser.json"));
      run.browser = await readFile(browserPath, "utf8")
        .then(JSON.parse)
        .catch(() => null);
    }
    runs.push(run);
  }
  return runs.sort((a, b) => b.startedAt - a.startedAt);
}

// A failed diagnostic write must never cause a second deployment or rollback.
export async function trackDeployment(kind, options, execute) {
  const run = startRun(kind, options.releasesDir);
  let passed = false;
  try {
    const result = await execute(options, run);
    passed = true;
    return result;
  } finally {
    // Test doubles without their own release directory must not pollute local history.
    if (
      run.commitSha &&
      (options.releasesDir || !(options.verifyCheckout || options.getCheckoutState))
    ) {
      await run.finish(run.commitSha, passed);
    }
  }
}
