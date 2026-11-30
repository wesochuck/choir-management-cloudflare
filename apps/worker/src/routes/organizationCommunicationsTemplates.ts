import { communicationTemplateRequestSchema, type ProblemDetails } from "@choir/contracts";
import type { Hono } from "hono";
import { z } from "zod";

import {
  deleteCommunicationTemplate,
  listCommunicationTemplates,
  resetCommunicationTemplateToSystemDefault,
  saveCommunicationTemplate,
  updateCommunicationTemplate,
} from "../organization/organizationCommunications";
import {
  authorizeCalendarRoute,
  communicationProblem,
  type WorkerHonoEnvironment,
} from "./helpers";

export function registerCommunicationTemplateRoutes(router: Hono<WorkerHonoEnvironment>): void {
  router.get("/api/organization/communications/templates", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok)
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    try {
      const url = new URL(context.req.url);
      const cursor = url.searchParams.get("cursor");
      const limit = url.searchParams.get("limit");
      const page = await listCommunicationTemplates(context.env, authorization.organizationId, {
        cursor,
        limit,
      });
      return context.json({
        nextCursor: page.nextCursor,
        requestId: context.get("requestId"),
        templates: page.templates,
      });
    } catch (error: unknown) {
      const result = communicationProblem(
        error,
        context.get("requestId"),
        "Communication templates are temporarily unavailable.",
      );
      return context.json(result.problem, result.status);
    }
  });

  router.post("/api/organization/communications/templates", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok)
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    const body = communicationTemplateRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!body.success)
      return context.json(
        {
          code: "validation_failed",
          message: "Valid communication template details are required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    try {
      const template = await saveCommunicationTemplate(
        context.env,
        {
          actorUserId: authorization.userId,
          organizationId: authorization.organizationId,
          requestId: context.get("requestId"),
        },
        body.data,
      );
      return context.json({ ...template, requestId: context.get("requestId") }, 201);
    } catch (error: unknown) {
      const result = communicationProblem(
        error,
        context.get("requestId"),
        "The communication template could not be saved.",
      );
      return context.json(result.problem, result.status);
    }
  });

  router.put("/api/organization/communications/templates/:templateId", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok)
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    const templateId = z.uuid().safeParse(context.req.param("templateId"));
    if (!templateId.success)
      return context.json(
        {
          code: "validation_failed",
          message: "A valid communication template is required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    const body = communicationTemplateRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!body.success)
      return context.json(
        {
          code: "validation_failed",
          message: "Valid communication template details are required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    try {
      const template = await updateCommunicationTemplate(
        context.env,
        {
          actorUserId: authorization.userId,
          organizationId: authorization.organizationId,
          requestId: context.get("requestId"),
        },
        templateId.data,
        body.data,
      );
      return context.json({ ...template, requestId: context.get("requestId") });
    } catch (error: unknown) {
      const result = communicationProblem(
        error,
        context.get("requestId"),
        "The communication template could not be updated.",
      );
      return context.json(result.problem, result.status);
    }
  });

  router.delete("/api/organization/communications/templates/:templateId", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok)
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    const templateId = z.uuid().safeParse(context.req.param("templateId"));
    if (!templateId.success)
      return context.json(
        {
          code: "validation_failed",
          message: "A valid communication template is required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    try {
      await deleteCommunicationTemplate(
        context.env,
        {
          actorUserId: authorization.userId,
          organizationId: authorization.organizationId,
          requestId: context.get("requestId"),
        },
        templateId.data,
      );
      return context.json({
        id: templateId.data,
        requestId: context.get("requestId"),
        status: "deleted" as const,
      });
    } catch (error: unknown) {
      const result = communicationProblem(
        error,
        context.get("requestId"),
        "The communication template could not be deleted.",
      );
      return context.json(result.problem, result.status);
    }
  });

  router.post(
    "/api/organization/communications/templates/:templateId/reset-system-default",
    async (context) => {
      const authorization = await authorizeCalendarRoute(context, true);
      if (!authorization.ok)
        return context.json(
          { ...authorization, requestId: context.get("requestId") },
          authorization.status,
        );
      const templateId = z.uuid().safeParse(context.req.param("templateId"));
      if (!templateId.success)
        return context.json(
          {
            code: "validation_failed",
            message: "A valid communication template is required.",
            requestId: context.get("requestId"),
          } satisfies ProblemDetails,
          400,
        );
      try {
        const template = await resetCommunicationTemplateToSystemDefault(
          context.env,
          {
            actorUserId: authorization.userId,
            organizationId: authorization.organizationId,
            requestId: context.get("requestId"),
          },
          templateId.data,
        );
        return context.json({ ...template, requestId: context.get("requestId") });
      } catch (error: unknown) {
        const result = communicationProblem(
          error,
          context.get("requestId"),
          "The communication template could not be reset.",
        );
        return context.json(result.problem, result.status);
      }
    },
  );
}
