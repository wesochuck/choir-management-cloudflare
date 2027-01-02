import { Hono } from "hono";
import { requestId } from "hono/request-id";
import type { ProblemDetails } from "@choir/contracts";
import type { WorkerHonoEnvironment } from "./routes/helpers";
import { createJsonBodyGuardMiddleware } from "./routes/helpers";
import { registerOrganizationGroupRoutes } from "./routes/groups/organizationRoutes";
import { registerPlatformGroupRoutes } from "./routes/groups/platformRoutes";
import { registerPublicGroupRoutes } from "./routes/groups/publicRoutes";
import { registerSetupGroupRoutes } from "./routes/groups/setupRoutes";
import { registerSingerGroupRoutes } from "./routes/groups/singerRoutes";

export const router = new Hono<WorkerHonoEnvironment>();

export function generateCspNonce(): string {
  return crypto.randomUUID().replace(/-/g, "");
}

export function buildContentSecurityPolicy(nonce?: string, googleAds = false): string {
  const scriptDirective = nonce
    ? `script-src 'self' 'wasm-unsafe-eval' 'nonce-${nonce}' https://static.cloudflareinsights.com https://challenges.cloudflare.com`
    : "script-src 'self' 'wasm-unsafe-eval' https://static.cloudflareinsights.com https://challenges.cloudflare.com";

  const adsScripts = googleAds
    ? " https://www.googletagmanager.com https://www.googleadservices.com https://www.google.com"
    : "";
  const adsConnections = googleAds
    ? " https://www.googletagmanager.com https://www.googleadservices.com https://www.google.com https://googleads.g.doubleclick.net https://pagead2.googlesyndication.com https://ad.doubleclick.net https://analytics.google.com https://*.analytics.google.com https://*.google-analytics.com https://stats.g.doubleclick.net"
    : "";
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    scriptDirective + adsScripts,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "connect-src 'self' https://cloudflareinsights.com https://challenges.cloudflare.com" +
      adsConnections,
    "frame-src 'self' https://challenges.cloudflare.com https:",
    "media-src 'self' blob:",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
  ].join("; ");
}

export function setSecurityHeaders(
  headers: Headers,
  referrerPolicy = "strict-origin-when-cross-origin",
  nonce = generateCspNonce(),
  googleAds = false,
): void {
  headers.set("referrer-policy", referrerPolicy);
  headers.set("x-content-type-options", "nosniff");
  headers.set("x-frame-options", "DENY");
  headers.set("content-security-policy", buildContentSecurityPolicy(nonce, googleAds));
}

router.use("*", requestId());
router.use("*", async (context, next) => {
  const method = context.req.method.toUpperCase();
  const cookie = context.req.header("cookie") ?? "";
  const hasSessionCookie =
    /(?:^|;\s*)(?:__Secure-)?choir-management(?:-staging)?\.session_token=/.test(cookie);
  const path = new URL(context.req.url).pathname;
  if (
    ["POST", "PUT", "PATCH", "DELETE"].includes(method) &&
    hasSessionCookie &&
    !path.startsWith("/api/auth/")
  ) {
    const origin = context.req.header("origin");
    if (origin !== new URL(context.req.url).origin) {
      return context.json(
        {
          code: "csrf_origin_mismatch",
          message: "This request must originate from the current application origin.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        403,
      );
    }
  }
  await next();
});

function resolveCorsOrigin(requestOrigin: string | undefined, requestUrl: URL): string | null {
  if (!requestOrigin) return null;
  try {
    const originUrl = new URL(requestOrigin);
    // Restrict credentialed CORS to the exact request origin so sibling tenant
    // subdomains cannot make credentialed cross-origin API calls to one another.
    if (originUrl.origin === requestUrl.origin) {
      return originUrl.origin;
    }
  } catch {
    // Reject malformed Origin headers
  }
  return null;
}

function appendVaryHeader(headers: Headers, value: string): void {
  const existing = headers.get("vary");
  if (!existing) {
    headers.set("vary", value);
    return;
  }
  const tokens = existing
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
  if (!tokens.includes(value.toLowerCase())) {
    headers.set("vary", `${existing}, ${value}`);
  }
}

function setCorsHeaders(headers: Headers, allowOrigin: string | null): void {
  appendVaryHeader(headers, "Origin");
  if (!allowOrigin) return;
  headers.set("access-control-allow-origin", allowOrigin);
  headers.set("access-control-allow-methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
  headers.set("access-control-allow-headers", "Content-Type, Authorization, X-Choir-Bootstrap");
  headers.set("access-control-allow-credentials", "true");
  headers.set("access-control-max-age", "86400");
}

router.use("*", async (context, next) => {
  if (context.req.method === "OPTIONS") {
    const requestUrl = new URL(context.req.url);
    const allowOrigin = resolveCorsOrigin(context.req.header("origin"), requestUrl);
    setCorsHeaders(context.res.headers, allowOrigin);
    return context.body(null, 204);
  }
  await next();
});

const NO_REFERRER_EXACT_PATHS = new Set([
  "/api/calendar/feed",
  "/api/public/poll-details",
  "/api/public/poll-vote",
  "/api/public/player/share",
  "/api/public/quick-rsvp",
  "/api/public/rsvp-details",
  "/api/public/series-rsvp",
  "/api/public/tickets/gift",
  "/api/public/tickets/order",
  "/api/public/tickets/wallet",
  "/api/public/unsubscribe",
]);

function requiresNoReferrerHeader(responsePath: string): boolean {
  return (
    NO_REFERRER_EXACT_PATHS.has(responsePath) ||
    responsePath.startsWith("/api/calendar/feed/") ||
    responsePath.startsWith("/api/public/door/") ||
    responsePath.startsWith("/api/public/checkout-reminders/") ||
    responsePath.startsWith("/checkout/")
  );
}

router.use("*", async (context, next) => {
  await next();
  const requestUrl = new URL(context.req.url);
  const responsePath = requestUrl.pathname;
  const publicProjectionResponse =
    responsePath === "/api/public/projection" &&
    (context.res.status === 200 || context.res.status === 304);
  const publicMediaResponse =
    responsePath.startsWith("/api/public/media/") &&
    (context.res.status === 200 || context.res.status === 304);
  const routeCacheControl = context.res.headers.get("cache-control");
  context.header(
    "cache-control",
    publicProjectionResponse
      ? "no-store"
      : publicMediaResponse
        ? "public, max-age=31536000, immutable"
        : (routeCacheControl ?? "no-store"),
  );
  const existingReferrerPolicy = context.res.headers.get("referrer-policy");
  setSecurityHeaders(
    context.res.headers,
    existingReferrerPolicy === "no-referrer" || requiresNoReferrerHeader(responsePath)
      ? "no-referrer"
      : "strict-origin-when-cross-origin",
  );
  const allowOrigin = resolveCorsOrigin(context.req.header("origin"), requestUrl);
  setCorsHeaders(context.res.headers, allowOrigin);
});

router.use("*", createJsonBodyGuardMiddleware());

registerPublicGroupRoutes(router);
registerSingerGroupRoutes(router);
registerOrganizationGroupRoutes(router);
registerPlatformGroupRoutes(router);
registerSetupGroupRoutes(router);

router.notFound((context) => {
  const problem: ProblemDetails = {
    code: "not_found",
    message: "The requested API route was not found.",
    requestId: context.get("requestId"),
  };
  return context.json(problem, 404);
});
