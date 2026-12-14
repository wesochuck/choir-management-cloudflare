import { ticketDoorAccessCreateRequestSchema, type ProblemDetails } from "@choir/contracts";
import type { Hono } from "hono";
import { z } from "zod";

import {
  DoorAccessError,
  ensureOrganizationTicketDoorAccess,
  getOrganizationTicketDoorAccessStatus,
  revokeOrganizationTicketDoorAccess,
} from "../organization/organizationDoorAccess";
import { authorizeCalendarRoute, type WorkerHonoEnvironment } from "./helpers";

function doorAccessErrorResponse(
  error: unknown,
  requestId: string,
  fallbackCode: string,
  fallbackMessage: string,
): { readonly body: ProblemDetails; readonly status: 400 | 401 | 404 | 409 | 503 } {
  if (error instanceof DoorAccessError) {
    return {
      body: {
        code: error.code,
        message: error.message,
        requestId,
      },
      status: error.status,
    };
  }
  return {
    body: {
      code: fallbackCode,
      message: fallbackMessage,
      requestId,
    },
    status: 503,
  };
}

export function registerRoutes(router: Hono<WorkerHonoEnvironment>): void {
  router.get("/api/organization/tickets/events/:eventId/door-access", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const eventId = z.uuid().safeParse(context.req.param("eventId"));
    if (!eventId.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid ticketed performance is required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const status = await getOrganizationTicketDoorAccessStatus(
        context.env,
        authorization.organizationId,
        eventId.data,
      );
      return context.json({ ...status, requestId: context.get("requestId") });
    } catch (error: unknown) {
      const failure = doorAccessErrorResponse(
        error,
        context.get("requestId"),
        "door_access_unavailable",
        "Door access status is temporarily unavailable.",
      );
      return context.json(failure.body, failure.status);
    }
  });

  router.post("/api/organization/tickets/events/:eventId/door-access", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const eventId = z.uuid().safeParse(context.req.param("eventId"));
    if (!eventId.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid ticketed performance is required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    const body = ticketDoorAccessCreateRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => ({})),
    );
    if (!body.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "Valid door access options are required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const status = await ensureOrganizationTicketDoorAccess(
        context.env,
        {
          actorUserId: authorization.userId,
          organizationId: authorization.organizationId,
          requestId: context.get("requestId"),
        },
        eventId.data,
        body.data.rotate,
      );
      return context.json({ ...status, requestId: context.get("requestId") });
    } catch (error: unknown) {
      const failure = doorAccessErrorResponse(
        error,
        context.get("requestId"),
        "door_access_unavailable",
        "The door access QR could not be generated.",
      );
      return context.json(failure.body, failure.status);
    }
  });

  router.delete("/api/organization/tickets/events/:eventId/door-access", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const eventId = z.uuid().safeParse(context.req.param("eventId"));
    if (!eventId.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid ticketed performance is required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const status = await revokeOrganizationTicketDoorAccess(
        context.env,
        {
          actorUserId: authorization.userId,
          organizationId: authorization.organizationId,
          requestId: context.get("requestId"),
        },
        eventId.data,
      );
      return context.json({ ...status, requestId: context.get("requestId") });
    } catch (error: unknown) {
      const failure = doorAccessErrorResponse(
        error,
        context.get("requestId"),
        "door_access_unavailable",
        "The door access QR could not be revoked.",
      );
      return context.json(failure.body, failure.status);
    }
  });
}
