import {
  isPublicContentPath,
  normalizedPublicWebsitePages,
  reservedPublicWebsiteSlugs,
  websitePageHasContent,
} from "@choir/contracts";
import { doorAccessPathSlug, practiceSharePathSlug } from "@choir/domain";
import { resolveOrganization } from "./tenancy/resolveOrganization";
import { readPublishedOrganization } from "./publication/publishOrganization";
import { handleWebAppManifestRequest } from "./publication/webAppManifest";
import {
  processEmailProviderDeadLetterBatch,
  processEmailProviderQueue,
  reconcileEmailProviderEvents,
} from "./communications/emailFeedback";
import { handleInboundEmail } from "./communications/inboundEmail";
import { reconcileEmailChangeNotifications } from "./auth/emailChange";
import { repairPendingProfileReconciliations } from "./control/profileReconciliationService";
import { processDeadLetterBatch, processDeliveryBatch } from "./jobs/consumer";
import { OrganizationStore } from "./organization/OrganizationStore";
import { router, setSecurityHeaders } from "./router";
import { reconcileCanonicalHostnameFirewall } from "./security/canonicalHostnameFirewall";
import { CustomDomainWorkflow } from "./workflows/CustomDomainWorkflow";
import { FleetSchemaWorkflow } from "./workflows/FleetSchemaWorkflow";
import { ProvisioningWorkflow } from "./workflows/ProvisioningWorkflow";
import type { Env } from "./env";
import { customDomainLoginRedirect } from "./tenancy/customDomainLogin";

export { CustomDomainWorkflow, FleetSchemaWorkflow, OrganizationStore, ProvisioningWorkflow };

function deniesAmbiguousContentPath(pathname: string): boolean {
  if (pathname.startsWith("/api/") || pathname.startsWith("/assets/")) return false;
  if (pathname.includes("%") || pathname.includes("\\")) return true;
  if (pathname === "/") return false;
  const first = pathname.split("/")[1] ?? "";
  if (reservedPublicWebsiteSlugs.has(first) || first.includes(".")) return false;
  return !isPublicContentPath(pathname);
}

const PUBLIC_HOST_ROOTS = new Set([
  "performances",
  "tickets",
  "donate",
  "checkout",
  "auditions",
  "join",
  "rsvp",
  "poll",
  "contacts",
  "unsubscribe",
  "player",
  "privacy",
  "terms",
  "documents",
]);

function deniesPublicHostShell(url: URL, baseDomain: string): boolean {
  if (url.hostname === baseDomain || url.hostname.endsWith(`.${baseDomain}`)) return false;
  const pathname = url.pathname;
  if (pathname.startsWith("/api/") || pathname.startsWith("/assets/")) return false;
  if (practiceSharePathSlug(pathname) || doorAccessPathSlug(pathname)) return false;
  const systemRoot = pathname.split("/")[1] ?? "";
  return (
    (reservedPublicWebsiteSlugs.has(systemRoot) && !PUBLIC_HOST_ROOTS.has(systemRoot)) ||
    pathname.includes("%")
  );
}

async function publicContentStatus(url: URL, env: Env): Promise<200 | 404 | undefined> {
  if (!isPublicContentPath(url.pathname)) return undefined;
  const organization = await resolveOrganization(url, env);
  if (!organization.ok) return 404;
  const published = await readPublishedOrganization(env, organization.value.organizationId);
  return published &&
    normalizedPublicWebsitePages(published.projection.payload.settings).some(
      (page) => `/${page.slug}` === url.pathname && websitePageHasContent(page),
    )
    ? 200
    : 404;
}

function allowsPublicGoogleAds(pathname: string, contentStatus: number | undefined): boolean {
  return (
    pathname === "/" ||
    pathname === "/performances" ||
    pathname === "/tickets" ||
    pathname.startsWith("/tickets/") ||
    contentStatus === 200
  );
}

function applyAssetResponseHeaders(
  headers: Headers,
  pathname: string,
  contentStatus: number | undefined,
): void {
  const isPracticeShare = practiceSharePathSlug(pathname) !== null;
  const isDoorAccess = doorAccessPathSlug(pathname) !== null;
  const isPollPage = pathname === "/poll";
  if (
    !headers.has("cache-control") ||
    (headers.get("content-type") ?? "").toLowerCase().includes("text/html")
  ) {
    headers.set("cache-control", "no-cache");
  }
  setSecurityHeaders(
    headers,
    isPracticeShare || isDoorAccess || isPollPage || pathname.startsWith("/checkout/")
      ? "no-referrer"
      : "strict-origin-when-cross-origin",
    undefined,
    allowsPublicGoogleAds(pathname, contentStatus),
  );
  if (isPracticeShare || isDoorAccess || isPollPage) headers.set("x-robots-tag", "noindex");
}

const worker = {
  async fetch(request: Request, env: Env, executionContext: ExecutionContext): Promise<Response> {
    const requestUrl = new URL(request.url);
    const loginRedirect = await customDomainLoginRedirect(request, env, requestUrl);
    if (loginRedirect) {
      setSecurityHeaders(loginRedirect.headers, "no-referrer");
      loginRedirect.headers.set("cache-control", "no-store");
      return loginRedirect;
    }
    const pathname = requestUrl.pathname;
    if (pathname === "/manifest.webmanifest") {
      if (request.method === "GET" || request.method === "HEAD") {
        return handleWebAppManifestRequest(request, requestUrl, env);
      }
      const methodNotAllowed = new Response("Method not allowed", {
        headers: {
          allow: "GET, HEAD",
          "cache-control": "no-store",
        },
        status: 405,
      });
      setSecurityHeaders(methodNotAllowed.headers);
      return methodNotAllowed;
    }
    if (
      deniesAmbiguousContentPath(pathname) ||
      deniesPublicHostShell(requestUrl, env.PRODUCT_BASE_DOMAIN)
    ) {
      const denied = new Response("Page not found", { status: 404 });
      setSecurityHeaders(denied.headers);
      return denied;
    }
    const response = await router.fetch(request, env, executionContext);
    if (response.status !== 404 || pathname === "/api" || pathname.startsWith("/api/")) {
      return response;
    }

    const contentStatus = await publicContentStatus(requestUrl, env);
    const assetResponse = await env.ASSETS.fetch(request);
    const headers = new Headers(assetResponse.headers);
    applyAssetResponseHeaders(headers, pathname, contentStatus);
    return new Response(assetResponse.body, {
      headers,
      status: contentStatus ?? assetResponse.status,
    });
  },
  async email(message: ForwardableEmailMessage, env: Env): Promise<void> {
    await handleInboundEmail(message, env);
  },
  async queue(batch: MessageBatch, env: Env): Promise<void> {
    if (batch.queue === env.EMAIL_EVENTS_QUEUE_NAME) {
      await processEmailProviderQueue(batch, env);
      return;
    }
    if (batch.queue === env.EMAIL_EVENTS_DLQ_NAME) {
      await processEmailProviderDeadLetterBatch(batch, env);
      return;
    }
    if (batch.queue === env.JOBS_QUEUE_NAME) {
      await processDeliveryBatch(batch, env);
      return;
    }
    if (batch.queue === env.JOBS_DLQ_NAME) {
      await processDeadLetterBatch(batch, env);
      return;
    }
    console.error(
      JSON.stringify({
        event: "unknown_queue_batch",
        messagesCount: batch.messages.length,
        queue: batch.queue,
      }),
    );
    throw new Error(`Unhandled queue: ${batch.queue}`);
  },
  scheduled(event: ScheduledController, env: Env, executionContext: ExecutionContext): void {
    executionContext.waitUntil(
      Promise.resolve().then(() => {
        return Promise.all([
          reconcileEmailChangeNotifications(env),
          reconcileEmailProviderEvents(env),
          repairPendingProfileReconciliations(env),
          reconcileCanonicalHostnameFirewall(env),
        ]).then(() => {
          console.info(
            JSON.stringify({
              environment: env.APP_ENV,
              event: "scheduled_safety_tick",
              scheduledTime: event.scheduledTime,
            }),
          );
        });
      }),
    );
  },
} satisfies ExportedHandler<Env>;

export default worker;
