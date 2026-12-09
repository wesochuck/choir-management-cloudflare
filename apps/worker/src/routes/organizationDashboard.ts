import { type ProblemDetails } from "@choir/contracts";
import { readOrganizationDashboardSummary } from "../calendar/organizationCalendar";
import { RequestTimer } from "../observability/serverTiming";

import type { Hono } from "hono";

import type { WorkerHonoEnvironment } from "./helpers";

import { authorizeCalendarRoute, authorizePlatformScopedRead } from "./helpers";

export function registerRoutes(router: Hono<WorkerHonoEnvironment>): void {
  router.get("/api/organization/dashboard-summary", async (context) => {
    const timer = new RequestTimer();
    const authorization = await timer.measure("auth", () => authorizeCalendarRoute(context, true));
    // Verified Platform Administrators without membership may read this
    // bounded summary for the hostname-resolved Organization (issue #147).
    const organizationId = authorization.ok
      ? authorization.organizationId
      : await timer.measure("platform_auth", () => authorizePlatformScopedRead(context));
    if (!organizationId && !authorization.ok) {
      context.header("server-timing", timer.headerValue());
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    if (!organizationId) throw new Error("Authorized Organization ID is missing.");
    try {
      const summary = await timer.measure("do", () =>
        readOrganizationDashboardSummary(context.env, organizationId),
      );
      context.header("server-timing", timer.headerValue());
      return context.json({
        ...summary,
        requestId: context.get("requestId"),
      });
    } catch {
      context.header("server-timing", timer.headerValue());
      return context.json(
        {
          code: "service_unavailable",
          message: "The Organization dashboard summary is temporarily unavailable.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        503,
      );
    }
  });
}
