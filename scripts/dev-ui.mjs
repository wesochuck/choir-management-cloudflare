#!/usr/bin/env node

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import { resolve } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

import { applyReleaseBuildDefaults } from "./release-environment.mjs";

export const DEFAULT_WORKER_PORT = 8787;
export const DEFAULT_WEB_PORT = 5173;
export const DEFAULT_EMAIL = "fullstack.admin@example.test";
export const DEFAULT_PERSIST_DIR = ".wrangler/local-ui-state";
export const TENANT_HOSTNAME = "fullstack.localhost";

const FULLSTACK_EMAIL_PATTERN = /^fullstack\.[a-z0-9-]{1,64}@example\.test$/;
const OTP_PATTERN = /^\d{6}$/;

const FALLBACK_DEV_SECRETS = {
  BETTER_AUTH_SECRET: "local-ui-dev-better-auth-secret-please-do-not-reuse",
  SIGNED_LINK_SECRET: "local-ui-dev-signed-link-secret-please-do-not-reuse",
};

const USAGE = `Usage: npm run dev:ui [-- [options]]

Starts the local Cloudflare Worker and Vite HMR dev server together against
persistent local D1/Durable Object state so you can preview and iterate on UI
changes in seconds before running the full release qualification suite.

Options:
  --fresh                Wipe persisted local state and seed a clean choir
  --worker-port <port>   Local Worker port (default: ${String(DEFAULT_WORKER_PORT)})
  --web-port <port>      Local Vite dev server port (default: ${String(DEFAULT_WEB_PORT)})
  --email <address>      Local admin email matching fullstack.<name>@example.test
                         (default: ${DEFAULT_EMAIL})
  --persist-dir <path>   Local Wrangler state directory
                         (default: ${DEFAULT_PERSIST_DIR})
  -h, --help             Show this help message
`;

function parsePort(flag, value) {
  if (!value || !/^\d+$/.test(value)) {
    throw new Error(`${flag} requires an integer port between 1 and 65535.`);
  }
  const parsed = Number.parseInt(value, 10);
  if (parsed < 1 || parsed > 65535) {
    throw new Error(`${flag} requires an integer port between 1 and 65535.`);
  }
  return parsed;
}

export function parseDevUiArgs(argv) {
  const options = {
    email: DEFAULT_EMAIL,
    fresh: false,
    help: false,
    persistDir: DEFAULT_PERSIST_DIR,
    webPort: DEFAULT_WEB_PORT,
    workerPort: DEFAULT_WORKER_PORT,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--fresh") {
      options.fresh = true;
    } else if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else if (arg === "--worker-port") {
      options.workerPort = parsePort("--worker-port", argv[index + 1]);
      index += 1;
    } else if (arg === "--web-port") {
      options.webPort = parsePort("--web-port", argv[index + 1]);
      index += 1;
    } else if (arg === "--email") {
      const value = argv[index + 1]?.trim().toLowerCase() ?? "";
      if (!FULLSTACK_EMAIL_PATTERN.test(value)) {
        throw new Error("--email must match fullstack.<name>@example.test (local dev allowlist).");
      }
      options.email = value;
      index += 1;
    } else if (arg === "--persist-dir") {
      const value = argv[index + 1]?.trim() ?? "";
      if (!value) {
        throw new Error("--persist-dir requires a non-empty path.");
      }
      options.persistDir = value;
      index += 1;
    } else {
      throw new Error(`Unknown option: ${arg}. Pass --help for usage.`);
    }
  }

  if (options.workerPort === options.webPort) {
    throw new Error("--worker-port and --web-port must be different ports.");
  }

  return options;
}

export function buildDevUiEnv(baseEnv, { hasDevVars, workerPort }) {
  const env = applyReleaseBuildDefaults({
    ...baseEnv,
    VITE_API_PROXY_TARGET: `http://127.0.0.1:${String(workerPort)}`,
    WRANGLER_LOG_PATH: baseEnv.WRANGLER_LOG_PATH?.trim() || ".wrangler/logs",
  });

  // Preserve apps/worker/.dev.vars secrets when present so existing browser
  // session cookies stay valid across restarts. Fall back to deterministic
  // local-only secrets only when .dev.vars has not been created yet.
  const workerExtraArgs = hasDevVars
    ? []
    : [
        "--var",
        `BETTER_AUTH_SECRET:${env.BETTER_AUTH_SECRET?.trim() || FALLBACK_DEV_SECRETS.BETTER_AUTH_SECRET}`,
        "--var",
        `SIGNED_LINK_SECRET:${env.SIGNED_LINK_SECRET?.trim() || FALLBACK_DEV_SECRETS.SIGNED_LINK_SECRET}`,
      ];

  return { env, workerExtraArgs };
}

export function requestLocalWorker({ body, method = "GET", path, port, timeoutMs = 5_000 }) {
  return new Promise((resolveRequest, rejectRequest) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const headers = {
      host: `${TENANT_HOSTNAME}:${String(port)}`,
      ...(payload
        ? {
            "content-length": String(Buffer.byteLength(payload)),
            "content-type": "application/json",
          }
        : {}),
    };

    const req = http.request(
      {
        headers,
        host: "127.0.0.1",
        method,
        path,
        port,
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let json = null;
          if (text) {
            try {
              json = JSON.parse(text);
            } catch {
              json = null;
            }
          }
          resolveRequest({ json, status: res.statusCode ?? 0, text });
        });
      },
    );

    req.on("timeout", () => {
      req.destroy(new Error(`Local Worker request timed out: ${method} ${path}`));
    });
    req.on("error", rejectRequest);
    if (payload) req.write(payload);
    req.end();
  });
}

function sleep(ms) {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
}

export async function ensureLocalTenantSeeded({
  email = DEFAULT_EMAIL,
  pollIntervalMs = 250,
  port,
  requestFn = requestLocalWorker,
  timeoutMs = 25_000,
}) {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    try {
      const probe = await requestFn({
        method: "GET",
        path: "/api/organization/auth-status",
        port,
      });

      if (probe.status === 401 || probe.status === 200) {
        return { reused: true, seeded: false };
      }

      if (probe.status === 404) {
        const seeded = await requestFn({
          body: { email },
          method: "POST",
          path: "/api/local/fullstack-bootstrap",
          port,
        });
        if (seeded.status >= 200 && seeded.status < 300) {
          return { reused: false, seeded: true };
        }
        throw new Error(
          `Local choir bootstrap failed with HTTP ${String(seeded.status)}: ${seeded.text}`,
        );
      }
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("Local choir bootstrap failed")) {
        throw error;
      }
      // Worker is still finishing startup; retry until deadline.
    }
    await sleep(pollIntervalMs);
  }

  throw new Error(`Timed out waiting for the local Worker on port ${String(port)} to respond.`);
}

export function createOtpWatcher({
  email = DEFAULT_EMAIL,
  intervalMs = 1_000,
  onCode,
  port,
  requestFn = requestLocalWorker,
}) {
  let lastCode = null;
  let inFlight = false;
  let stopped = false;

  async function pollOnce() {
    if (stopped || inFlight) return;
    inFlight = true;
    try {
      const response = await requestFn({
        method: "GET",
        path: `/api/local/fullstack-otp?email=${encodeURIComponent(email)}`,
        port,
        timeoutMs: 2_000,
      });
      if (response.status !== 200) return;
      const otp = typeof response.json?.otp === "string" ? response.json.otp : "";
      if (OTP_PATTERN.test(otp) && otp !== lastCode) {
        lastCode = otp;
        onCode(otp);
      }
    } catch {
      // Quietly ignore transient errors while Worker restarts or shuts down.
    } finally {
      inFlight = false;
    }
  }

  const timer = setInterval(() => {
    void pollOnce();
  }, intervalMs);
  timer.unref();

  return {
    pollOnce,
    stop() {
      stopped = true;
      clearInterval(timer);
    },
  };
}

export function formatReadyBanner({ email, persistDir, reused, webPort, workerPort }) {
  const origin = `http://${TENANT_HOSTNAME}:${String(webPort)}`;
  const dataLine = reused
    ? `Reusing existing local data in ${persistDir} (pass --fresh to reset)`
    : `Seeded fresh local choir in ${persistDir} (data persists across restarts)`;

  return [
    "",
    "================================================================",
    " Choir Management — Local UI Playground Ready",
    "================================================================",
    ` Admin UI:     ${origin}/admin`,
    ` Sign-in page: ${origin}/login`,
    ` Public site:  ${origin}/`,
    ` Worker API:   http://${TENANT_HOSTNAME}:${String(workerPort)}`,
    ` Admin email:  ${email}`,
    " Sign-in code: Request a code on /login — it will appear here.",
    ` Data state:   ${dataLine}`,
    " Controls:     Edit files for instant HMR. Press Ctrl+C to stop.",
    "================================================================",
    "",
  ].join("\n");
}

function formatOtpBanner(email, otp) {
  return [
    "",
    "----------------------------------------------------------------",
    ` Local sign-in code for ${email}: ${otp}`,
    "----------------------------------------------------------------",
    "",
  ].join("\n");
}

function isPortListening(port, host = "127.0.0.1") {
  return new Promise((resolveCheck, rejectCheck) => {
    const socket = net.createConnection({ host, port });
    socket.once("connect", () => {
      socket.destroy();
      resolveCheck(true);
    });
    socket.once("error", (error) => {
      if (error.code === "ECONNREFUSED" || error.code === "EADDRNOTAVAIL") {
        resolveCheck(false);
      } else {
        rejectCheck(error);
      }
    });
  });
}

async function assertPortAvailable(port, label) {
  const [ipv4, ipv6] = await Promise.all([
    isPortListening(port, "127.0.0.1"),
    isPortListening(port, "::1"),
  ]);
  if (ipv4 || ipv6) {
    throw new Error(
      `Port ${String(port)} (${label}) is already in use. Stop the other server or pass a different port.`,
    );
  }
}

function waitForPort(port, timeoutMs = 60_000) {
  return new Promise((resolveWait, rejectWait) => {
    const startedAt = Date.now();
    let timer;
    const attempt = () => {
      const socket = net.createConnection({ host: "127.0.0.1", port });
      socket.once("connect", () => {
        socket.destroy();
        clearTimeout(timer);
        resolveWait();
      });
      socket.once("error", () => {
        socket.destroy();
        if (Date.now() - startedAt >= timeoutMs) {
          clearTimeout(timer);
          rejectWait(new Error(`Timed out waiting for port ${String(port)}.`));
          return;
        }
        timer = setTimeout(attempt, 250);
      });
    };
    attempt();
  });
}

async function runDevUi(argv = process.argv.slice(2)) {
  const options = parseDevUiArgs(argv);
  if (options.help) {
    process.stdout.write(USAGE);
    return;
  }

  const rootDir = resolve(fileURLToPath(new URL("..", import.meta.url)));
  const persistPath = resolve(rootDir, options.persistDir);
  const npm = process.platform === "win32" ? "npm.cmd" : "npm";
  const hasDevVars = existsSync(resolve(rootDir, "apps/worker/.dev.vars"));
  const { env, workerExtraArgs } = buildDevUiEnv(process.env, {
    hasDevVars,
    workerPort: options.workerPort,
  });

  await assertPortAvailable(options.workerPort, "local Worker");
  await assertPortAvailable(options.webPort, "Vite dev server");

  if (options.fresh) {
    console.log(`[dev:ui] Clearing persisted local state at ${options.persistDir}...`);
    await rm(persistPath, { force: true, maxRetries: 3, recursive: true });
  }
  await mkdir(persistPath, { recursive: true });

  const children = new Set();
  let isShuttingDown = false;
  let otpWatcher = null;

  function spawnNpm(args) {
    const child = spawn(npm, args, {
      cwd: rootDir,
      env,
      stdio: "inherit",
    });
    children.add(child);
    child.once("close", () => children.delete(child));
    return child;
  }

  async function stop(exitCode) {
    if (isShuttingDown) return;
    isShuttingDown = true;
    otpWatcher?.stop();
    await Promise.all(
      [...children].map(
        (child) =>
          new Promise((resolveClose) => {
            child.once("close", resolveClose);
            child.kill("SIGTERM");
          }),
      ),
    );
    process.exit(exitCode);
  }

  process.on("SIGINT", () => void stop(0));
  process.on("SIGTERM", () => void stop(0));

  async function runStep(args, failureMessage) {
    const child = spawnNpm(args);
    const exitCode = await new Promise((resolveExit, rejectExit) => {
      child.once("error", rejectExit);
      child.once("close", resolveExit);
    });
    if (exitCode !== 0 && !isShuttingDown) {
      throw new Error(failureMessage);
    }
  }

  console.log(`[dev:ui] Ensuring local D1 migrations in ${options.persistDir}...`);
  await runStep(
    [
      "run",
      "wrangler",
      "--",
      "d1",
      "migrations",
      "apply",
      "choir-management-control-local",
      "--local",
      "--persist-to",
      persistPath,
      "--config",
      "apps/worker/wrangler.jsonc",
    ],
    "Failed to apply local control-plane D1 migrations.",
  );
  if (isShuttingDown) return;

  console.log(
    `[dev:ui] Starting Worker (:${String(options.workerPort)}) and Vite HMR (:${String(options.webPort)})...`,
  );

  const workerChild = spawnNpm([
    "run",
    "dev",
    "--",
    "--port",
    String(options.workerPort),
    "--persist-to",
    persistPath,
    ...workerExtraArgs,
  ]);
  workerChild.once("close", (code, signal) => {
    if (isShuttingDown) return;
    console.error(
      `[dev:ui] Local Worker exited unexpectedly (code: ${String(code)}, signal: ${String(signal)}).`,
    );
    void stop(1);
  });

  const webChild = spawnNpm([
    "run",
    "dev",
    "-w",
    "@choir/web",
    "--",
    "--host",
    "127.0.0.1",
    "--port",
    String(options.webPort),
    "--strictPort",
  ]);
  webChild.once("close", (code, signal) => {
    if (isShuttingDown) return;
    console.error(
      `[dev:ui] Vite dev server exited unexpectedly (code: ${String(code)}, signal: ${String(signal)}).`,
    );
    void stop(1);
  });

  await Promise.all([waitForPort(options.workerPort), waitForPort(options.webPort)]);
  if (isShuttingDown) return;

  const { reused } = await ensureLocalTenantSeeded({
    email: options.email,
    port: options.workerPort,
  });
  if (isShuttingDown) return;

  otpWatcher = createOtpWatcher({
    email: options.email,
    onCode(otp) {
      process.stdout.write(formatOtpBanner(options.email, otp));
    },
    port: options.workerPort,
  });

  process.stdout.write(
    formatReadyBanner({
      email: options.email,
      persistDir: options.persistDir,
      reused,
      webPort: options.webPort,
      workerPort: options.workerPort,
    }),
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  runDevUi().catch((error) => {
    console.error(`[dev:ui] ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
