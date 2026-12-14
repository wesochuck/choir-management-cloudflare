import {
  doorAccessExchangeRequestSchema,
  doorAccessScanRequestSchema,
  doorAccessTokenRequestSchema,
  type ProblemDetails,
} from "@choir/contracts";
import type { Hono } from "hono";

import { validateStartupConfig } from "../env";
import {
  readDoorAccessSnapshot,
  readDoorAccessWillCallCsv,
  redeemDoorAccessShare,
  validateDoorAccessTicketScan,
} from "../organization/organizationDoorAccess";
import { evaluateEdgeRateLimit } from "../security/edgeRateLimit";
import { resolveOrganization } from "../tenancy/resolveOrganization";
import type { WorkerHonoEnvironment } from "./helpers";

function invalidDoorLinkProblem(requestId: string): ProblemDetails {
  return {
    code: "invalid_link",
    message: "This door access link is invalid, expired, or has been revoked.",
    requestId,
  };
}

export function registerRoutes(router: Hono<WorkerHonoEnvironment>): void {
  router.post("/api/public/door/exchange", async (context) => {
    validateStartupConfig(context.env);
    const requestId = context.get("requestId");
    const resolved = await resolveOrganization(new URL(context.req.url), context.env);
    if (!resolved.ok) {
      return context.json(invalidDoorLinkProblem(requestId), 404);
    }
    const body = doorAccessExchangeRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!body.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid door access link is required.",
          requestId,
        } satisfies ProblemDetails,
        400,
      );
    }
    const organizationId = resolved.value.organizationId;
    const limit = await evaluateEdgeRateLimit({
      clientIp: context.req.header("cf-connecting-ip"),
      env: context.env,
      limiterName: "PUBLIC_READ_RATE_LIMITER",
      operation: "door_access_exchange",
      organizationId,
      requestId,
    });
    if (limit) return limit;

    const exchanged = await redeemDoorAccessShare(
      context.env,
      organizationId,
      body.data.slug,
      body.data.code,
    );
    if (!exchanged) {
      return context.json(invalidDoorLinkProblem(requestId), 404);
    }
    return context.json({ ...exchanged, requestId });
  });

  router.post("/api/public/door/orders", async (context) => {
    validateStartupConfig(context.env);
    const requestId = context.get("requestId");
    const resolved = await resolveOrganization(new URL(context.req.url), context.env);
    if (!resolved.ok) {
      return context.json(invalidDoorLinkProblem(requestId), 404);
    }
    const body = doorAccessTokenRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!body.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid door access session is required.",
          requestId,
        } satisfies ProblemDetails,
        400,
      );
    }
    const organizationId = resolved.value.organizationId;
    const limit = await evaluateEdgeRateLimit({
      clientIp: context.req.header("cf-connecting-ip"),
      env: context.env,
      limiterName: "PUBLIC_READ_RATE_LIMITER",
      operation: "door_access_read",
      organizationId,
      requestId,
    });
    if (limit) return limit;

    const snapshot = await readDoorAccessSnapshot(context.env, organizationId, body.data.token);
    if (!snapshot) {
      return context.json(invalidDoorLinkProblem(requestId), 404);
    }
    return context.json({ ...snapshot, requestId });
  });

  router.post("/api/public/door/scan", async (context) => {
    validateStartupConfig(context.env);
    const requestId = context.get("requestId");
    const resolved = await resolveOrganization(new URL(context.req.url), context.env);
    if (!resolved.ok) {
      return context.json(invalidDoorLinkProblem(requestId), 404);
    }
    const body = doorAccessScanRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!body.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "Provide a valid ticket number or QR code.",
          requestId,
        } satisfies ProblemDetails,
        400,
      );
    }
    const organizationId = resolved.value.organizationId;
    const limit = await evaluateEdgeRateLimit({
      clientIp: context.req.header("cf-connecting-ip"),
      env: context.env,
      limiterName: "PUBLIC_MUTATION_RATE_LIMITER",
      operation: "door_access_scan",
      organizationId,
      requestId,
    });
    if (limit) return limit;

    const outcome = await validateDoorAccessTicketScan(
      context.env,
      organizationId,
      requestId,
      body.data,
    );
    if (!outcome.ok) {
      return context.json(invalidDoorLinkProblem(requestId), 404);
    }
    return context.json({ ...outcome.result, requestId });
  });

  router.post("/api/public/door/will-call", async (context) => {
    validateStartupConfig(context.env);
    const requestId = context.get("requestId");
    const resolved = await resolveOrganization(new URL(context.req.url), context.env);
    if (!resolved.ok) {
      return context.json(invalidDoorLinkProblem(requestId), 404);
    }
    const body = doorAccessTokenRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!body.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid door access session is required.",
          requestId,
        } satisfies ProblemDetails,
        400,
      );
    }
    const organizationId = resolved.value.organizationId;
    const limit = await evaluateEdgeRateLimit({
      clientIp: context.req.header("cf-connecting-ip"),
      env: context.env,
      limiterName: "PUBLIC_READ_RATE_LIMITER",
      operation: "door_access_will_call",
      organizationId,
      requestId,
    });
    if (limit) return limit;

    const csv = await readDoorAccessWillCallCsv(context.env, organizationId, body.data.token);
    if (!csv) {
      return context.json(invalidDoorLinkProblem(requestId), 404);
    }
    context.header("content-disposition", `attachment; filename="${csv.filename}"`);
    context.header("content-type", "text/csv; charset=utf-8");
    return context.body(csv.content);
  });
}
