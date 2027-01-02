import {
  organizationAttendanceBulkRequestSchema,
  organizationEventRsvpHistoryResponseSchema,
  type ProblemDetails,
} from "@choir/contracts";
import { z } from "zod";
import {
  CalendarMutationError,
  getOrganizationEventAttendanceReport,
  listOrganizationEventAttendance,
  listOrganizationEventRsvpHistory,
  updateOrganizationEventAttendance,
} from "../calendar/organizationCalendar";

import type { Hono } from "hono";

import type { WorkerHonoEnvironment } from "./helpers";

import { authorizeCalendarRoute } from "./helpers";

export function registerRoutes(router: Hono<WorkerHonoEnvironment>): void {
  router.get("/api/organization/events/:eventId/attendance", async (context) => {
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
          message: "A valid event is required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const rows = await listOrganizationEventAttendance(
        context.env,
        authorization.organizationId,
        eventId.data,
      );
      if (rows === null) {
        return context.json(
          {
            code: "not_found",
            message: "The Organization event was not found.",
            requestId: context.get("requestId"),
          } satisfies ProblemDetails,
          404,
        );
      }
      return context.json({
        eventId: eventId.data,
        requestId: context.get("requestId"),
        rows,
      });
    } catch {
      return context.json(
        {
          code: "service_unavailable",
          message: "Organization attendance is temporarily unavailable.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        503,
      );
    }
  });

  router.get("/api/organization/events/:eventId/attendance-report", async (context) => {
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
          message: "A valid event is required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const report = await getOrganizationEventAttendanceReport(
        context.env,
        authorization.organizationId,
        eventId.data,
      );
      if (report === null) {
        return context.json(
          {
            code: "not_found",
            message: "The Organization event was not found.",
            requestId: context.get("requestId"),
          } satisfies ProblemDetails,
          404,
        );
      }
      return context.json({
        ...report,
        requestId: context.get("requestId"),
      });
    } catch {
      return context.json(
        {
          code: "service_unavailable",
          message: "Organization attendance report is temporarily unavailable.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        503,
      );
    }
  });

  router.get("/api/organization/events/:eventId/rsvp-history", async (context) => {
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
          message: "A valid event is required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const historyResponse = await listOrganizationEventRsvpHistory(
        context.env,
        authorization.organizationId,
        eventId.data,
      );
      if (historyResponse === null) {
        return context.json(
          {
            code: "not_found",
            message: "The Organization event was not found.",
            requestId: context.get("requestId"),
          } satisfies ProblemDetails,
          404,
        );
      }
      const history = organizationEventRsvpHistoryResponseSchema.parse(historyResponse);
      return context.json({ ...history, requestId: context.get("requestId") });
    } catch {
      return context.json(
        {
          code: "service_unavailable",
          message: "Event RSVP history is temporarily unavailable.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        503,
      );
    }
  });

  router.put("/api/organization/events/:eventId/attendance", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const eventId = z.uuid().safeParse(context.req.param("eventId"));
    const body = organizationAttendanceBulkRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!eventId.success || !body.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid event and attendance updates are required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      return context.json({
        eventId: eventId.data,
        requestId: context.get("requestId"),
        rows: await updateOrganizationEventAttendance(
          context.env,
          {
            actorUserId: authorization.userId,
            organizationId: authorization.organizationId,
            requestId: context.get("requestId"),
          },
          eventId.data,
          body.data.updates,
        ),
      });
    } catch (error: unknown) {
      if (
        error instanceof CalendarMutationError &&
        error.code === "attendance_profile_ineligible"
      ) {
        return context.json(
          {
            code: error.code,
            message: "A selected profile has been archived. Refresh attendance and try again.",
            requestId: context.get("requestId"),
          } satisfies ProblemDetails,
          409,
        );
      }
      if (error instanceof CalendarMutationError && error.code === "attendance_conflict") {
        return context.json(
          {
            code: error.code,
            message:
              "This attendance record was updated elsewhere. Refresh attendance and try again.",
            requestId: context.get("requestId"),
          } satisfies ProblemDetails,
          409,
        );
      }
      if (error instanceof CalendarMutationError) {
        const status =
          error.status === 400
            ? 400
            : error.status === 404
              ? 404
              : error.status === 409
                ? 409
                : 503;
        return context.json(
          {
            code: error.code,
            message:
              error.code === "event_not_found"
                ? "The Organization event was not found."
                : "Organization attendance could not be updated.",
            requestId: context.get("requestId"),
          } satisfies ProblemDetails,
          status,
        );
      }
      return context.json(
        {
          code: "service_unavailable",
          message: "Organization attendance could not be updated.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        503,
      );
    }
  });
}
