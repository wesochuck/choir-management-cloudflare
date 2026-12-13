import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";
import { checkRelease } from "./check-release.mjs";

const roots = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function gate(options) {
  const root = await mkdtemp(join(tmpdir(), "check-release-test-"));
  roots.push(root);
  const git = (...args) => execFileSync("git", args, { cwd: root });
  git("init", "--quiet");
  git(
    "-c",
    "user.name=test",
    "-c",
    "user.email=test@example.invalid",
    "commit",
    "--quiet",
    "--allow-empty",
    "-m",
    "fixture",
  );
  return checkRelease({ root, env: {}, audit: async () => ({ outcome: "passed" }), ...options });
}

describe("release qualification", () => {
  it("runs strict CI even with a dev argument and refuses a degraded audit", async () => {
    const runner = vi.fn();
    expect(
      await gate({
        runner,
        argv: ["--dev"],
        audit: async () => ({ outcome: "unverified_network" }),
      }),
    ).toBe(false);
    expect(runner.mock.calls.some(([, args]) => args.includes("test:e2e"))).toBe(false);
    expect(runner.mock.calls.some(([, args]) => args.includes("test:integration:prepared"))).toBe(
      true,
    );
  });
  it("does not start either suite after verification fails", async () => {
    const runner = vi.fn((_, args) => {
      if (args.includes("verify")) throw new Error("bad build");
    });
    expect(await gate({ runner })).toBe(false);
    expect(runner.mock.calls.at(-1)[1]).toContain("verify");
  });
  it("runs both suites on the verified build, drains failures and forbids focused tests", async () => {
    let releaseIntegration;
    let drained = false;
    const blocked = new Promise((resolve) => {
      releaseIntegration = resolve;
    });
    const runner = vi.fn(async (_, args, { env }) => {
      expect(env.RELEASE_QUALIFICATION).toBe("1");
      expect(env.CHECK_COMPACT).toBe("1");
      if (args.includes("test:integration:prepared")) {
        await blocked;
        await new Promise((resolve) => setImmediate(resolve));
        drained = true;
      }
      if (args.includes("test:e2e")) {
        expect(env.E2E_PREBUILT_WEB).toBe("1");
        releaseIntegration();
        throw new Error("browser failure");
      }
    });
    expect(await gate({ runner })).toBe(false);
    expect(drained).toBe(true);
    expect(runner.mock.calls.slice(-3).map(([, args]) => args[1])).toEqual([
      "verify",
      "test:integration:prepared",
      "test:e2e",
    ]);
  });
  it("supports serial troubleshooting with full verbose output", async () => {
    let done = false;
    const runner = vi.fn(async (_, args, { env }) => {
      expect(env.CHECK_VERBOSE).toBe("1");
      expect(env.CHECK_COMPACT).toBeUndefined();
      if (args.includes("test:integration:prepared")) {
        await Promise.resolve();
        done = true;
      }
      if (args.includes("test:e2e")) expect(done).toBe(true);
    });
    expect(await gate({ runner, argv: ["--verbose", "--serial"] })).toBe(true);
  });
});
