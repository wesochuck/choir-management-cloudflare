import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";
import { qualificationInputs, readQualification } from "./release-qualification.mjs";
import { WORKER_CONFIG, activeVersionId, run, sanitizeExternalOutput } from "./release-shared.mjs";

async function checkBrowser() {
  const browser = await chromium.launch({ headless: true });
  await browser.close();
}

export async function publishStaging({
  args = process.argv.slice(2),
  command = run,
  inputs = qualificationInputs,
  evidence = readQualification,
  browser = checkBrowser,
} = {}) {
  if (args.length !== 2 || !args.includes("--staging") || !args.includes("--yes")) {
    throw new Error(
      "To qualify, push main and deploy staging, use npm run release:publish -- --staging --yes",
    );
  }
  const git = (...gitArgs) => command("git", gitArgs, { capture: true }).trim();
  const { commitSha } = await inputs();
  function checkBranch() {
    if (git("branch", "--show-current") !== "main" || git("rev-parse", "HEAD") !== commitSha)
      throw new Error("Publication requires the original clean main commit.");
    git("fetch", "origin", "main", "--quiet");
    git("merge-base", "--is-ancestor", "origin/main", commitSha);
  }
  checkBranch();
  command("node", ["scripts/check-lockfile.mjs"]);
  command("npm", ["ls", "--depth=0"], { capture: true });
  await browser();
  const env = { CLOUDFLARE_API_TOKEN: undefined };
  try {
    command("npx", ["--no-install", "wrangler", "whoami"], { capture: true, env, timeout: 30000 });
    const response = command(
      "npx",
      [
        "--no-install",
        "wrangler",
        "deployments",
        "status",
        "--json",
        "--config",
        WORKER_CONFIG,
        "--env",
        "staging",
      ],
      { capture: true, env, timeout: 30000 },
    );
    activeVersionId(JSON.parse(response), "staging");
  } catch {
    throw new Error(
      "Saved Wrangler OAuth could not read staging. Check your Wrangler sign-in and account access.",
    );
  }
  command("npm", ["run", "check:release"], { env });
  async function confirm() {
    checkBranch();
    const { receipt, reason } = await evidence();
    if (receipt?.inputs.commitSha !== commitSha)
      throw new Error("Cannot publish this commit: " + (reason ?? "qualification changed"));
  }
  await confirm();
  command("git", ["push", "origin", commitSha + ":refs/heads/main"]);
  await confirm();
  if (git("rev-parse", "origin/main") !== commitSha)
    throw new Error("origin/main moved after push. Staging unchanged.");
  command("npm", ["run", "deploy:staging", "--", "--yes", "--expected-sha", commitSha], { env });
  console.log("Published main and verified staging for " + commitSha + ". Production unchanged.");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  publishStaging().catch((error) => {
    console.error(sanitizeExternalOutput(error.message));
    process.exitCode = 1;
  });
}
