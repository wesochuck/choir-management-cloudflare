import {
  commerceReportFirstSaleRequestSchema,
  commerceReportFirstSaleResponseSchema,
  commerceReportPageRequestSchema,
  commerceReportPageResponseSchema,
} from "@choir/contracts";
import type { Context, Hono } from "hono";
import { organizationStoreStub } from "../organization/rpc/client";
import { authorizeCalendarRoute, type WorkerHonoEnvironment } from "./helpers";

function problem(
  context: Context<WorkerHonoEnvironment>,
  status: 400 | 404 | 503,
  message: string,
) {
  const code = {
    400: "validation_failed",
    404: "organization_not_found",
    503: "service_unavailable",
  }[status];
  return context.json({ code, message, requestId: context.get("requestId") }, status);
}

export function registerRoutes(router: Hono<WorkerHonoEnvironment>): void {
  router.get("/api/organization/reports/commerce", async (context) => {
    const auth = await authorizeCalendarRoute(context, true);
    const requestId = context.get("requestId");
    if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
    const parsed = commerceReportPageRequestSchema.safeParse(context.req.query());
    if (!parsed.success) return problem(context, 400, "Choose a valid transaction date range.");
    try {
      const page = await organizationStoreStub(
        context.env,
        auth.organizationId,
      ).readCommerceReportPage({
        ...parsed.data,
        organizationId: auth.organizationId,
      });
      if (!page) return problem(context, 404, "Organization not found.");
      return context.json(commerceReportPageResponseSchema.parse({ ...page, requestId }));
    } catch {
      return problem(
        context,
        503,
        "The Donations & Ticket Sales report is temporarily unavailable.",
      );
    }
  });

  router.get("/api/organization/reports/commerce/first-sale", async (context) => {
    const auth = await authorizeCalendarRoute(context, true);
    const requestId = context.get("requestId");
    if (!auth.ok) return context.json({ ...auth, requestId }, auth.status);
    const parsed = commerceReportFirstSaleRequestSchema.safeParse(context.req.query());
    if (!parsed.success) return problem(context, 400, "Choose a valid concert or ticket bundle.");
    try {
      const result = await organizationStoreStub(
        context.env,
        auth.organizationId,
      ).readCommerceReportFirstSale({
        ...parsed.data,
        organizationId: auth.organizationId,
      });
      if (!result) return problem(context, 404, "Organization not found.");
      return context.json(commerceReportFirstSaleResponseSchema.parse({ ...result, requestId }));
    } catch {
      return problem(context, 503, "The first sale date is temporarily unavailable.");
    }
  });
}
