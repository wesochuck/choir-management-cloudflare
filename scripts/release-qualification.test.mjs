import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile, cp } from "node:fs/promises";
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { collectReleaseManifest, createReleaseManifest } from "./release-artifact.mjs";
import { applyReleaseBuildDefaults } from "./release-environment.mjs";
import { checkRelease as runRelease } from "./check-release.mjs";
import { deployStaging, runReleaseGate } from "./deploy-staging-local.mjs";
import {
  QUALIFICATION_MAX_AGE_MS,
  qualificationInputs,
  readQualification,
  recordQualification,
} from "./release-qualification.mjs";

const checkRelease = (options) =>
  runRelease({ ...options, audit: async () => ({ outcome: "passed" }) });
const roots = [];
const receiptPath = (root) => join(root, ".wrangler/releases/qualification.json");
const git = (root, ...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "release-qualification-"));
  roots.push(root);
  for (const path of ["apps/web/dist", "apps/worker/dist", "node_modules"]) {
    await mkdir(join(root, path), { recursive: true });
  }
  await writeFile(
    join(root, ".gitignore"),
    ".wrangler/\nnode_modules/\ndist/\n.env*\n.dev.vars*\n",
  );
  await writeFile(join(root, "package-lock.json"), '{"lockfileVersion":3}\n');
  await writeFile(join(root, "source.js"), "export const value = 1;\n");
  await writeFile(join(root, "node_modules/.package-lock.json"), '{"lockfileVersion":3}\n');
  await writeFile(join(root, "apps/web/dist/index.html"), "<main>qualified</main>");
  await writeFile(join(root, "apps/worker/dist/index.js"), "export default {};");
  git(root, "init", "--quiet");
  git(root, "add", ".");
  git(
    root,
    "-c",
    "user.name=Release Test",
    "-c",
    "user.email=release@example.invalid",
    "commit",
    "--quiet",
    "-m",
    "fixture",
  );
  return root;
}

async function qualify(root, now = Date.now()) {
  const inputs = await qualificationInputs(root);
  const manifest = await collectReleaseManifest(root, inputs.commitSha);
  return recordQualification({ root, inputs, manifest, startedAt: now - 1000, now });
}

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("reusable local release qualification", () => {
  it("records clean inputs and rehashes the exact qualified artifacts", async () => {
    const root = await fixture();
    const receipt = await qualify(root);
    expect((await readQualification({ root })).receipt).toEqual(receipt);
    // The record contains hashes, never local configuration values.
    await writeFile(join(root, "apps/worker/.dev.vars"), "SECRET=do-not-record-this");
    await qualify(root);
    expect(await readFile(receiptPath(root), "utf8")).not.toContain("do-not-record-this");
  });

  it.each([
    ["modified Worker bundle", "apps/worker/dist/index.js"],
    ["unexpected web asset", "apps/web/dist/unexpected.js"],
    ["dependency reinstall", "node_modules/.package-lock.json"],
    ["local secrets/configuration", "apps/worker/.dev.vars"],
    ["tracked source edits", "source.js"],
    ["untracked source files", "new-file.js"],
    ["lockfile edits", "package-lock.json"],
  ])("rejects %s", async (_label, path) => {
    const root = await fixture();
    await qualify(root);
    await writeFile(join(root, path), "changed");
    expect((await readQualification({ root })).receipt).toBeNull();
  });

  it("rejects changed commits even when the tracked file bytes are unchanged", async () => {
    const root = await fixture();
    await qualify(root);
    git(
      root,
      "-c",
      "user.name=Release Test",
      "-c",
      "user.email=release@example.invalid",
      "commit",
      "--allow-empty",
      "--quiet",
      "-m",
      "new commit",
    );
    expect(await readQualification({ root })).toMatchObject({
      receipt: null,
      reason: "release inputs changed: commit",
    });
  });

  it("reuses standalone qualification under staging defaults without rerunning the gate", async () => {
    const root = await fixture();
    vi.stubEnv("VITE_PRACTICE_LOUDNESS_ENABLED", undefined);
    const runner = vi.fn();
    expect(await checkRelease({ root, runner })).toBe(true);
    for (const call of runner.mock.calls) {
      expect(call[2].env.VITE_PRACTICE_LOUDNESS_ENABLED).toBe("true");
    }
    // A later process starts without the exported default. It must still match.
    delete process.env.VITE_PRACTICE_LOUDNESS_ENABLED;
    expect((await readQualification({ root })).receipt).not.toBeNull();
    applyReleaseBuildDefaults();
    const deployRunner = vi.fn();
    expect(await runReleaseGate({ root, runner: deployRunner })).toMatchObject({
      gate: "check:release",
    });
    expect(deployRunner).not.toHaveBeenCalled();
  });

  it("preserves explicit release settings and rejects a later different value", async () => {
    const root = await fixture();
    vi.stubEnv("VITE_PRACTICE_LOUDNESS_ENABLED", "false");
    const runner = vi.fn();
    expect(await checkRelease({ root, runner })).toBe(true);
    for (const call of runner.mock.calls) {
      expect(call[2].env.VITE_PRACTICE_LOUDNESS_ENABLED).toBe("false");
    }
    applyReleaseBuildDefaults(process.env, { VITE_PRACTICE_LOUDNESS_ENABLED: "true" });
    expect((await readQualification({ root })).receipt).not.toBeNull();
    vi.stubEnv("VITE_PRACTICE_LOUDNESS_ENABLED", "true");
    expect(await readQualification({ root })).toMatchObject({
      receipt: null,
      reason: "release inputs changed: build/test environment",
    });
  });

  it("reuses a Codex qualification in a terminal without the browser tool variable", async () => {
    const root = await fixture();
    vi.stubEnv("NODE_REPL_TRUSTED_BROWSER_CLIENT_SHA256S", "codex-browser-fixture");
    const receipt = await qualify(root);

    vi.stubEnv("NODE_REPL_TRUSTED_BROWSER_CLIENT_SHA256S", undefined);
    const runner = vi.fn();
    expect(await runReleaseGate({ root, runner })).toEqual(receipt);
    expect(runner).not.toHaveBeenCalled();

    vi.stubEnv("NODE_OPTIONS", "--max-old-space-size=4096");
    expect(await readQualification({ root })).toMatchObject({
      receipt: null,
      reason: "release inputs changed: build/test environment",
    });
  });

  it("reports changed dependency and local configuration categories without values", async () => {
    const root = await fixture();
    await qualify(root);
    await writeFile(join(root, "node_modules/.package-lock.json"), "changed installation");
    await writeFile(join(root, "apps/worker/.dev.vars"), "SECRET=never-display-this");
    expect(await readQualification({ root })).toEqual({
      receipt: null,
      reason: "release inputs changed: dependency installation, local configuration",
    });
  });

  it("rejects expired, future-dated, corrupt, incomplete, or missing evidence", async () => {
    const root = await fixture();
    const now = Date.now();
    const receipt = await qualify(root, now);
    expect(await readQualification({ root, now: now + QUALIFICATION_MAX_AGE_MS })).toMatchObject({
      receipt: null,
      reason: "qualification expired (four-hour limit from gate start)",
    });
    expect((await readQualification({ root, now: now - 1 })).receipt).toBeNull();
    for (const content of [
      "invalid json",
      JSON.stringify({ ...receipt, manifest: null }),
      JSON.stringify({ ...receipt, schemaVersion: 99 }),
    ]) {
      await writeFile(receiptPath(root), content);
      expect((await readQualification({ root })).receipt).toBeNull();
    }
    await rm(receiptPath(root));
    expect(await readQualification({ root })).toMatchObject({
      receipt: null,
      reason: "qualification record is missing (qualify a clean committed checkout first)",
    });
  });

  it("rejects missing artifacts and a changed build/test environment", async () => {
    const root = await fixture();
    await qualify(root);
    vi.stubEnv("VITE_RELEASE_TEST", "different build input");
    expect((await readQualification({ root })).receipt).toBeNull();
    vi.unstubAllEnvs();
    await rm(join(root, "apps/worker/dist/index.js"));
    expect(await readQualification({ root })).toMatchObject({
      receipt: null,
      reason: expect.stringMatching(/(?:build files.*missing|artifact verification failed)/u),
    });
  });

  it("invalidates previous success before a failed rerun", async () => {
    const root = await fixture();
    await qualify(root);
    vi.spyOn(console, "log").mockImplementation(vi.fn());
    vi.spyOn(console, "error").mockImplementation(vi.fn());
    expect(
      await checkRelease({
        root,
        runner: () => {
          throw new Error("gate failed");
        },
      }),
    ).toBe(false);
    expect((await readQualification({ root })).receipt).toBeNull();
  });

  it("revokes reusable evidence when a forced browser installation fails", async () => {
    const root = await fixture();
    await qualify(root);
    await expect(
      runReleaseGate({
        root,
        force: true,
        runner: () => {
          throw new Error("browser install failed");
        },
      }),
    ).rejects.toThrow("browser install failed");
    expect((await readQualification({ root })).receipt).toBeNull();
  });

  it("only records success after both complete gate phases, with focused tests forbidden", async () => {
    const root = await fixture();
    vi.spyOn(console, "log").mockImplementation(vi.fn());
    const runner = vi.fn();
    expect(await checkRelease({ root, runner })).toBe(true);
    expect(runner.mock.calls.slice(-2).map((call) => call[1])).toEqual([
      ["run", "test:integration:prepared"],
      ["run", "test:e2e"],
    ]);
    for (const call of runner.mock.calls) expect(call[2].env.RELEASE_QUALIFICATION).toBe("1");
    expect((await readQualification({ root })).receipt?.gate).toBe("check:release");
  });

  it.each(["source.js", "apps/worker/dist/index.js"])(
    "refuses changes during the gate: %s",
    async (path) => {
      const root = await fixture();
      vi.spyOn(console, "log").mockImplementation(vi.fn());
      vi.spyOn(console, "error").mockImplementation(vi.fn());
      const runner = async (_command, args) => {
        if (args.includes("test:e2e")) await writeFile(join(root, path), "changed during testing");
      };
      expect(await checkRelease({ root, runner })).toBe(false);
      expect((await readQualification({ root })).receipt).toBeNull();
    },
  );

  it("permits dirty development qualification without publishing reusable evidence", async () => {
    const root = await fixture();
    await writeFile(join(root, "source.js"), "uncommitted work");
    const log = vi.spyOn(console, "log").mockImplementation(vi.fn());
    expect(await checkRelease({ root, runner: vi.fn() })).toBe(true);
    expect((await readQualification({ root })).receipt).toBeNull();
    expect(log).toHaveBeenCalledWith(expect.stringContaining("Commit changes first"));
  });

  it("rejects artifact drift during deployment before touching hosted resources", async () => {
    const root = await fixture();
    const receipt = await qualify(root);
    const wrangler = vi.fn();
    await expect(
      deployStaging({
        argv: ["--yes"],
        verifyCheckout: () => receipt.inputs.commitSha,
        runReleaseGate: async () => receipt,
        prepareArtifact: async (target, sha) => {
          await mkdir(join(target, "apps/worker/dist"), { recursive: true });
          await mkdir(join(target, "apps/web/dist"), { recursive: true });
          await writeFile(join(target, "package-lock.json"), '{"lockfileVersion":3}\n');
          await writeFile(join(target, "apps/worker/dist/index.js"), "changed after qualification");
          await writeFile(join(target, "apps/web/dist/index.html"), "<main>qualified</main>");
          await createReleaseManifest(target, sha);
        },
        wrangler,
      }),
    ).rejects.toThrow(/artifact verification failed/u);
    expect(wrangler).not.toHaveBeenCalled();
  });

  it.each(["none", "qualification", "triggers", "rollback verification"])(
    "cached qualification preserves hosted checks and recovery reporting (%s)",
    async (failedStep) => {
      const root = await fixture();
      const receipt = await qualify(root);
      const gateRunner = vi.fn(() => {
        throw new Error("cached gate must not rerun");
      });
      let activeVersion = "previous-version";
      const deployVersion = vi.fn((version) => {
        activeVersion = version;
      });
      const deployTriggers = vi.fn(() => {
        if (failedStep === "triggers") throw new Error("trigger update failed");
      });
      const qualifyDeployment = vi.fn(() => {
        if (failedStep !== "none") throw new Error("hosted qualification failed");
      });
      const fetcher = vi.fn(async (url) => ({
        status: 200,
        json: async () =>
          url.endsWith("/api/ready")
            ? { status: "ready" }
            : { status: "ok", environment: "staging", version: "previous-build" },
      }));
      const wrangler = vi.fn((args, options) => {
        if (args[0] === "email") return "│ zone │ mail.staging.musicsite.org │ yes │ tag │";
        if (args[0] === "queues")
          return JSON.stringify([
            {
              name: "staging-email-feedback",
              enabled: true,
              source: { type: "email.sending", domain: "mail.staging.musicsite.org" },
              destination: { type: "queues.queue" },
              events: [
                "message.delivered",
                "message.deferred",
                "message.bounced",
                "message.failed",
                "message.rejected",
                "message.complained",
              ],
            },
          ]);
        if (args[0] === "versions")
          writeFileSync(
            options.env.WRANGLER_OUTPUT_FILE_PATH,
            JSON.stringify({ version_id: "new-version" }),
          );
        return "";
      });
      const persistArtifact = vi.fn(async () => root);
      const recordProvenance = vi.fn(async () => ({
        record: { artifactManifestSha256: "a".repeat(64) },
      }));
      const deployment = deployStaging({
        argv: ["--yes"],
        verifyCheckout: () => receipt.inputs.commitSha,
        runReleaseGate: () => runReleaseGate({ root, runner: gateRunner }),
        prepareArtifact: async (target, sha) => {
          for (const path of ["apps/web/dist", "apps/worker/dist"]) {
            await cp(join(root, path), join(target, path), { recursive: true });
          }
          await cp(join(root, "package-lock.json"), join(target, "package-lock.json"));
          await createReleaseManifest(target, sha);
        },
        stagingStatus: () => ({
          versions: [
            {
              version_id: activeVersion,
              percentage: 100,
            },
          ],
        }),
        wrangler,
        deployVersion,
        deployTriggers,
        qualifyDeployment,
        fetcher,
        ...(failedStep === "rollback verification"
          ? {
              verifyRollback: () => {
                throw new Error("Worker readiness returned HTTP 503");
              },
            }
          : {}),
        persistArtifact,
        recordProvenance,
        releasesDir: root,
      });
      if (failedStep === "none") await deployment;
      else {
        const message =
          failedStep === "triggers"
            ? "trigger update failed"
            : failedStep === "rollback verification"
              ? "automatic rollback could not be verified: Worker readiness returned HTTP 503"
              : "hosted qualification failed";
        await expect(deployment).rejects.toThrow(message);
        const failureDir = join(root, "failed-staging");
        const reports = await readdir(failureDir);
        expect(reports).toHaveLength(1);
        const failure = JSON.parse(await readFile(join(failureDir, reports[0]), "utf8"));
        expect(failure).toMatchObject({
          commitSha: receipt.inputs.commitSha,
          migrations: "completed",
          previousWorkerVersionId: "previous-version",
          triggers: failedStep === "triggers" ? "started" : "completed",
          rollback:
            failedStep === "triggers"
              ? "not-attempted"
              : failedStep === "qualification"
                ? "verified"
                : "deployed-unverified",
          uploadedWorkerVersionId: failedStep === "triggers" ? null : "new-version",
        });
      }
      expect(gateRunner).not.toHaveBeenCalled();
      for (const command of ["whoami", "email", "queues", "d1"]) {
        expect(wrangler.mock.calls.some(([args]) => args[0] === command)).toBe(true);
      }
      expect(deployTriggers).toHaveBeenCalledWith("staging");
      const versionCalls = deployVersion.mock.calls.map(([version]) => version);
      if (failedStep === "triggers") {
        expect(qualifyDeployment).not.toHaveBeenCalled();
        expect(versionCalls).toEqual([]);
      } else {
        expect(qualifyDeployment).toHaveBeenCalledWith(receipt.inputs.commitSha);
        expect(versionCalls).toEqual(
          failedStep === "none" ? ["new-version"] : ["new-version", "previous-version"],
        );
      }
      expect(fetcher).toHaveBeenCalledTimes(failedStep === "qualification" ? 3 : 1);
      expect(persistArtifact).toHaveBeenCalledTimes(failedStep === "none" ? 1 : 0);
      expect(recordProvenance).toHaveBeenCalledTimes(failedStep === "none" ? 1 : 0);
    },
  );
});
