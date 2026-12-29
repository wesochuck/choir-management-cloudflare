import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, expect, vi } from "vitest";
import { publishStaging } from "./release-publish.mjs";
import { deployStaging } from "./deploy-staging-local.mjs";
import { retentionPlan } from "./release-retention.mjs";
import { startRun, readHistory } from "./release-history.mjs";
import {
  runAnonymousProbes,
  buildAnonymousProbeRows,
  getApplicationRoutes,
  retryUnexpectedNotFound,
} from "./route-probe-plan.mjs";

const sha = "a".repeat(40);
function harness() {
  const command = vi.fn((program, args) => {
    if (program === "npx" && args.includes("deployments"))
      return JSON.stringify({ versions: [{ version_id: "staged", percentage: 100 }] });
    if (program === "git" && args[0] === "branch") return "main";
    if (program === "git" && args[0] === "rev-parse") return sha;
    return "";
  });
  const commands = () => command.mock.calls.map(([program, args]) => [program, ...args].join(" "));
  const options = {
    args: ["--staging", "--yes"],
    command,
    inputs: async () => ({ commitSha: sha }),
    evidence: vi.fn(async () => ({ receipt: { inputs: { commitSha: sha } } })),
    browser: vi.fn().mockResolvedValue(undefined),
  };
  return { commands, options };
}

describe("single-command staging publication", () => {
  it("preflights OAuth and Chromium, qualifies once, pushes the exact SHA, then uses guarded staging", async () => {
    const { commands, options } = harness();
    await publishStaging(options);
    expect(options.evidence).toHaveBeenCalledTimes(2);
    expect(options.browser).toHaveBeenCalledOnce();
    expect(
      commands().filter((cmd) => /whoami|check:release|git push|deploy:|promote/u.test(cmd)),
    ).toEqual([
      "npx --no-install wrangler whoami",
      "npm run check:release",
      "git push origin " + sha + ":refs/heads/main",
      "npm run deploy:staging -- --yes --expected-sha " + sha,
    ]);
    expect(options.command.mock.calls.at(-1)[2].env).toHaveProperty(
      "CLOUDFLARE_API_TOKEN",
      undefined,
    );
  });
  it.each([["--staging"], ["--yes"], ["--yes", "--production"], ["--yes", "--staging", "--force"]])(
    "refuses incomplete or unrecognized arguments %s",
    async (...args) => {
      const { commands, options } = harness();
      await expect(publishStaging({ ...options, args })).rejects.toThrow(/--staging --yes/u);
      expect(commands()).toEqual([]);
    },
  );
  it("stops before the push on failed preflight or missing evidence", async () => {
    for (const key of ["browser", "evidence"]) {
      const { commands, options } = harness();
      options[key].mockResolvedValueOnce({ receipt: null, reason: "stale" });
      if (key === "browser")
        options.browser = vi.fn(async () => {
          throw new Error("unavailable");
        });
      await expect(publishStaging(options)).rejects.toThrow(/stale|unavailable/u);
      expect(commands().some((cmd) => /git push|deploy:staging/u.test(cmd))).toBe(false);
    }
  });
  it("requires a known rollback version before qualification", async () => {
    const { commands, options } = harness();
    const command = (program, args, opts) =>
      args.includes("deployments") ? "{}" : options.command(program, args, opts);
    await expect(publishStaging({ ...options, command })).rejects.toThrow(/Wrangler/u);
    expect(commands().some((cmd) => cmd.includes("check:release"))).toBe(false);
  });
  it("stops after push if evidence no longer matches", async () => {
    const { commands, options } = harness();
    options.evidence
      .mockResolvedValueOnce({ receipt: { inputs: { commitSha: sha } } })
      .mockResolvedValueOnce({ receipt: null, reason: "changed" });
    await expect(publishStaging(options)).rejects.toThrow(/changed/u);
    expect(commands().some((cmd) => cmd.startsWith("git push"))).toBe(true);
    expect(commands().some((cmd) => cmd.includes("deploy:staging"))).toBe(false);
  });
  it("rejects a changed checkout in the deployment subprocess", async () => {
    const gate = vi.fn();
    await expect(
      deployStaging({
        argv: ["--yes", "--expected-sha", sha],
        verifyCheckout: () => "b".repeat(40),
        runReleaseGate: gate,
      }),
    ).rejects.toThrow(/published commit/u);
    expect(gate).not.toHaveBeenCalled();
  });
});

it("probes every real route in order with at most four reads and exclusive mutations", async () => {
  const rows = buildAnonymousProbeRows(await getApplicationRoutes(), ["lcc", "lmc"]);
  let active = 0;
  let max = 0;
  const reported = [];
  await runAnonymousProbes(
    rows,
    async (row) => {
      if (row.method !== "GET") expect(active).toBe(0);
      active++;
      max = Math.max(active, max);
      await new Promise((resolve) => setImmediate(resolve));
      active--;
      if (row.method !== "GET") expect(active).toBe(0);
      return { status: 503 };
    },
    (row, result, index) => {
      expect(index).toBe(reported.length);
      expect(result.status).toBe(503);
      reported.push(row);
    },
  );
  expect(reported).toEqual(rows);
  expect(max).toBe(4);
});

it("retries unexpected 404 responses during propagation but stops on persistent or non-404 outcomes", async () => {
  const row = {
    auth: "session",
    id: "GET /api/organization/bookkeeping/categories",
    method: "GET",
    route: "/api/organization/bookkeeping/categories",
  };
  const sleep = vi.fn(() => Promise.resolve());

  const transient = vi
    .fn()
    .mockResolvedValueOnce({ code: "not_found", status: 404 })
    .mockResolvedValueOnce({ code: "not_found", status: 404 })
    .mockResolvedValueOnce({ code: "unauthenticated", status: 401 });
  expect(
    await retryUnexpectedNotFound(row, transient, { maxAttempts: 4, retryDelayMs: 5, sleep }),
  ).toEqual({ code: "unauthenticated", status: 401 });
  expect(transient).toHaveBeenCalledTimes(3);
  expect(sleep).toHaveBeenCalledTimes(2);

  sleep.mockClear();
  const persistent = vi.fn().mockResolvedValue({ code: "not_found", status: 404 });
  expect(
    await retryUnexpectedNotFound(row, persistent, { maxAttempts: 3, retryDelayMs: 5, sleep }),
  ).toEqual({ code: "not_found", status: 404 });
  expect(persistent).toHaveBeenCalledTimes(3);
  expect(sleep).toHaveBeenCalledTimes(2);

  sleep.mockClear();
  const serverError = vi.fn().mockResolvedValue({ code: "internal_error", status: 500 });
  expect(
    await retryUnexpectedNotFound(row, serverError, { maxAttempts: 4, retryDelayMs: 5, sleep }),
  ).toEqual({ code: "internal_error", status: 500 });
  expect(serverError).toHaveBeenCalledTimes(1);
  expect(sleep).not.toHaveBeenCalled();
});

it("protects recent releases, production, rollback, authenticated and unknown artifacts", () => {
  const records = Array.from({ length: 16 }, (_, index) => ({
    environment: "staging",
    commitSha: String(index),
    qualifiedAt: "2026-01-01",
    workerVersionId: "v" + index,
    schemaVersion: 2,
    qualification: "pass",
  }));
  records[0].previousWorkerVersionId = "v11";
  records[12].qualifiedAt = "2026-12-01";
  const artifacts = [...records.map((record) => record.commitSha), "unclassified"];
  records.push({ ...records[14], environment: "production" });
  expect(retentionPlan(artifacts, records, "13", Date.parse("2026-12-12"))).toEqual(["10", "15"]);
});

it("keeps timing and failure information separate from provider output and credentials", async () => {
  const directory = await mkdtemp(join(tmpdir(), "history-test-"));
  try {
    const run = startRun("staging", directory);
    await expect(
      run.measure("API checks", async () => {
        throw new Error("sensitive payload");
      }),
    ).rejects.toThrow();
    await run.finish(sha, false);
    const [record] = await readHistory(directory);
    expect(record).toMatchObject({
      commitSha: sha,
      passed: false,
      steps: [{ label: "API checks", passed: false }],
    });
    expect(await readFile(join(directory, "history", run.id + ".json"), "utf8")).not.toContain(
      "sensitive",
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
