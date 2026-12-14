import { describe, expect, it, vi } from "vitest";

import {
  buildDevUiEnv,
  createOtpWatcher,
  DEFAULT_EMAIL,
  DEFAULT_PERSIST_DIR,
  DEFAULT_WEB_PORT,
  DEFAULT_WORKER_PORT,
  ensureLocalTenantSeeded,
  formatReadyBanner,
  parseDevUiArgs,
} from "./dev-ui.mjs";

describe("dev-ui", () => {
  describe("parseDevUiArgs", () => {
    it("returns defaults when no arguments are passed", () => {
      expect(parseDevUiArgs([])).toEqual({
        email: DEFAULT_EMAIL,
        fresh: false,
        help: false,
        persistDir: DEFAULT_PERSIST_DIR,
        webPort: DEFAULT_WEB_PORT,
        workerPort: DEFAULT_WORKER_PORT,
      });
    });

    it("parses custom flags", () => {
      expect(
        parseDevUiArgs([
          "--fresh",
          "--worker-port",
          "8799",
          "--web-port",
          "5179",
          "--email",
          "fullstack.preview@example.test",
          "--persist-dir",
          ".wrangler/custom-ui",
        ]),
      ).toEqual({
        email: "fullstack.preview@example.test",
        fresh: true,
        help: false,
        persistDir: ".wrangler/custom-ui",
        webPort: 5179,
        workerPort: 8799,
      });
    });

    it("rejects non-allowlisted emails, colliding ports, and unknown flags", () => {
      expect(() => parseDevUiArgs(["--email", "admin@example.com"])).toThrow(/fullstack\./);
      expect(() => parseDevUiArgs(["--worker-port", "5173", "--web-port", "5173"])).toThrow(
        /different ports/,
      );
      expect(() => parseDevUiArgs(["--bogus"])).toThrow(/Unknown option/);
    });
  });

  describe("buildDevUiEnv", () => {
    it("preserves .dev.vars secrets when present and sets release build defaults", () => {
      const result = buildDevUiEnv({}, { hasDevVars: true, workerPort: 8790 });
      expect(result.workerExtraArgs).toEqual([]);
      expect(result.env.VITE_API_PROXY_TARGET).toBe("http://127.0.0.1:8790");
      expect(result.env.VITE_PRACTICE_LOUDNESS_ENABLED).toBe("true");
      expect(result.env.WRANGLER_LOG_PATH).toBe(".wrangler/logs");
    });

    it("supplies fallback local secrets only when .dev.vars is absent", () => {
      const result = buildDevUiEnv({}, { hasDevVars: false, workerPort: 8787 });
      expect(result.workerExtraArgs).toEqual([
        "--var",
        expect.stringMatching(/^BETTER_AUTH_SECRET:/),
        "--var",
        expect.stringMatching(/^SIGNED_LINK_SECRET:/),
      ]);
    });
  });

  describe("ensureLocalTenantSeeded", () => {
    it("reuses existing local choir data without calling bootstrap when tenant already resolves", async () => {
      const requestFn = vi.fn().mockResolvedValue({ json: { code: "unauthorized" }, status: 401 });
      const result = await ensureLocalTenantSeeded({
        email: DEFAULT_EMAIL,
        pollIntervalMs: 1,
        port: 8787,
        requestFn,
      });
      expect(result).toEqual({ reused: true, seeded: false });
      expect(requestFn).toHaveBeenCalledTimes(1);
      expect(requestFn).toHaveBeenCalledWith({
        method: "GET",
        path: "/api/organization/auth-status",
        port: 8787,
      });
    });

    it("bootstraps the local choir when the hostname is not yet provisioned", async () => {
      const requestFn = vi
        .fn()
        .mockResolvedValueOnce({ json: { code: "not_found" }, status: 404 })
        .mockResolvedValueOnce({ json: { organizationId: "organization-fullstack" }, status: 200 });

      const result = await ensureLocalTenantSeeded({
        email: DEFAULT_EMAIL,
        pollIntervalMs: 1,
        port: 8787,
        requestFn,
      });
      expect(result).toEqual({ reused: false, seeded: true });
      expect(requestFn).toHaveBeenCalledTimes(2);
      expect(requestFn).toHaveBeenNthCalledWith(2, {
        body: { email: DEFAULT_EMAIL },
        method: "POST",
        path: "/api/local/fullstack-bootstrap",
        port: 8787,
      });
    });
  });

  describe("createOtpWatcher", () => {
    it("emits each newly captured 6-digit sign-in code once", async () => {
      const onCode = vi.fn();
      const requestFn = vi
        .fn()
        .mockResolvedValueOnce({ json: null, status: 404 })
        .mockResolvedValueOnce({ json: { email: DEFAULT_EMAIL, otp: "123456" }, status: 200 })
        .mockResolvedValueOnce({ json: { email: DEFAULT_EMAIL, otp: "123456" }, status: 200 })
        .mockResolvedValueOnce({ json: { email: DEFAULT_EMAIL, otp: "654321" }, status: 200 });

      const watcher = createOtpWatcher({
        email: DEFAULT_EMAIL,
        intervalMs: 60_000,
        onCode,
        port: 8787,
        requestFn,
      });
      try {
        await watcher.pollOnce();
        await watcher.pollOnce();
        await watcher.pollOnce();
        await watcher.pollOnce();
      } finally {
        watcher.stop();
      }

      expect(onCode).toHaveBeenCalledTimes(2);
      expect(onCode).toHaveBeenNthCalledWith(1, "123456");
      expect(onCode).toHaveBeenNthCalledWith(2, "654321");
    });
  });

  describe("formatReadyBanner", () => {
    it("mentions reuse status and URLs", () => {
      const banner = formatReadyBanner({
        email: DEFAULT_EMAIL,
        persistDir: DEFAULT_PERSIST_DIR,
        reused: true,
        webPort: 5173,
        workerPort: 8787,
      });
      expect(banner).toContain("http://fullstack.localhost:5173/admin");
      expect(banner).toContain("Reusing existing local data");
      expect(banner).toContain("--fresh");
    });
  });
});
