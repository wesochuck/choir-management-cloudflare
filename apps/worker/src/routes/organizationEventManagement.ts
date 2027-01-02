import {
  applyToSeriesFieldsSchema,
  createPerformanceSeriesRequestSchema,
  groupPerformanceSeriesRequestSchema,
  organizationEventRequestSchema,
  organizationEventRsvpBulkRequestSchema,
  organizationRsvpRequestSchema,
  updatePerformanceSeriesRequestSchema,
  type ProblemDetails,
} from "@choir/contracts";
import { organizationStoreStub } from "../organization/rpc/client";
import { z } from "zod";
import {
  bulkSetOrganizationEventRsvp,
  CalendarMutationError,
  PublicScheduleRefreshError,
  cancelOrganizationEvent,
  createOrganizationEvent,
  archiveOrganizationEvent,
  setOrganizationEventRsvp,
  updateOrganizationEvent,
} from "../calendar/organizationCalendar";

import type { Hono } from "hono";

import type { WorkerHonoEnvironment } from "./helpers";

import { setupFailureStatus, calendarMutationMessage, authorizeCalendarRoute } from "./helpers";

export function registerRoutes(router: Hono<WorkerHonoEnvironment>): void {
  router.post("/api/organization/events", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const body = organizationEventRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!body.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "Valid event details are required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const event = await createOrganizationEvent(
        context.env,
        {
          actorUserId: authorization.userId,
          organizationId: authorization.organizationId,
          requestId: context.get("requestId"),
        },
        body.data,
      );
      return context.json({ ...event, requestId: context.get("requestId") }, 201);
    } catch (error: unknown) {
      if (error instanceof CalendarMutationError && error.status === 409) {
        return context.json(
          {
            code: error.code,
            message: calendarMutationMessage(error.code),
            requestId: context.get("requestId"),
          } satisfies ProblemDetails,
          409,
        );
      }
      if (error instanceof CalendarMutationError && error.status === 404) {
        return context.json(
          {
            code: error.code,
            message: calendarMutationMessage(error.code),
            requestId: context.get("requestId"),
          } satisfies ProblemDetails,
          404,
        );
      }
      if (error instanceof CalendarMutationError && error.status === 400) {
        return context.json(
          {
            code: error.code,
            message: calendarMutationMessage(error.code),
            requestId: context.get("requestId"),
          } satisfies ProblemDetails,
          400,
        );
      }
      return context.json(
        {
          ...eventServiceFailure(error, "The Organization event could not be created."),
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        503,
      );
    }
  });

  router.put("/api/organization/events/:eventId", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const rawBody: unknown = await context.req.json<unknown>().catch(() => null);
    const eventId = z.uuid().safeParse(context.req.param("eventId"));
    const body = organizationEventRequestSchema.safeParse(rawBody);
    const applyToSeriesFields = parseApplyToSeriesFields(rawBody);
    if (!eventId.success || !body.success || applyToSeriesFields === "invalid") {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid event and event details are required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const event = await updateOrganizationEvent(
        context.env,
        {
          actorUserId: authorization.userId,
          organizationId: authorization.organizationId,
          requestId: context.get("requestId"),
        },
        eventId.data,
        body.data,
        applyToSeriesFields,
      );
      return context.json({ ...event, requestId: context.get("requestId") });
    } catch (error: unknown) {
      if (error instanceof CalendarMutationError && error.status === 409) {
        return context.json(
          {
            code: error.code,
            message: calendarMutationMessage(error.code),
            requestId: context.get("requestId"),
          } satisfies ProblemDetails,
          409,
        );
      }
      if (error instanceof CalendarMutationError && error.status === 404) {
        return context.json(
          {
            code: error.code,
            message: calendarMutationMessage(error.code),
            requestId: context.get("requestId"),
          } satisfies ProblemDetails,
          404,
        );
      }
      if (error instanceof CalendarMutationError && error.status === 400) {
        return context.json(
          {
            code: error.code,
            message: calendarMutationMessage(error.code),
            requestId: context.get("requestId"),
          } satisfies ProblemDetails,
          400,
        );
      }
      return context.json(
        {
          ...eventServiceFailure(error, "The Organization event could not be updated."),
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        503,
      );
    }
  });

  router.delete("/api/organization/events/:eventId", async (context) => {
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
      const result = await archiveOrganizationEvent(
        context.env,
        {
          actorUserId: authorization.userId,
          organizationId: authorization.organizationId,
          requestId: context.get("requestId"),
        },
        eventId.data,
      );
      return context.json({ ...result, requestId: context.get("requestId") });
    } catch (error: unknown) {
      const status =
        error instanceof CalendarMutationError && (error.status === 400 || error.status === 404)
          ? error.status
          : 503;
      return context.json(
        {
          ...eventServiceFailure(error, "The Organization event could not be archived."),
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        status,
      );
    }
  });

  router.post("/api/organization/events/:eventId/cancel", async (context) => {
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
      const result = await cancelOrganizationEvent(
        context.env,
        {
          actorUserId: authorization.userId,
          organizationId: authorization.organizationId,
          requestId: context.get("requestId"),
        },
        eventId.data,
      );
      return context.json({ ...result, requestId: context.get("requestId") });
    } catch (error: unknown) {
      if (error instanceof CalendarMutationError && error.status === 404) {
        return context.json(
          {
            code: error.code,
            message: calendarMutationMessage(error.code),
            requestId: context.get("requestId"),
          } satisfies ProblemDetails,
          404,
        );
      }
      return context.json(
        {
          ...eventServiceFailure(error, "The Organization event could not be canceled."),
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        503,
      );
    }
  });

  router.put("/api/organization/events/:eventId/rsvp", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const eventId = z.uuid().safeParse(context.req.param("eventId"));
    const body = organizationRsvpRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!eventId.success || !body.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid event, Profile, and RSVP are required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const rsvp = await setOrganizationEventRsvp(
        context.env,
        {
          actorUserId: authorization.userId,
          organizationId: authorization.organizationId,
          requestId: context.get("requestId"),
        },
        eventId.data,
        body.data,
      );
      return context.json({ ...rsvp, requestId: context.get("requestId") });
    } catch (error: unknown) {
      if (error instanceof CalendarMutationError) {
        return context.json(
          {
            code: error.code,
            message: calendarMutationMessage(error.code),
            requestId: context.get("requestId"),
          } satisfies ProblemDetails,
          setupFailureStatus(error.status),
        );
      }
      return context.json(
        {
          code: "service_unavailable",
          message: "The Organization RSVP could not be updated.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        503,
      );
    }
  });

  router.put("/api/organization/events/:eventId/rsvp/bulk", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const eventId = z.uuid().safeParse(context.req.param("eventId"));
    const body = organizationEventRsvpBulkRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!eventId.success || !body.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid event and at least one RSVP update are required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const rows = await bulkSetOrganizationEventRsvp(
        context.env,
        {
          actorUserId: authorization.userId,
          organizationId: authorization.organizationId,
          requestId: context.get("requestId"),
        },
        eventId.data,
        body.data.updates,
      );
      return context.json({ eventId: eventId.data, requestId: context.get("requestId"), rows });
    } catch (error: unknown) {
      if (error instanceof CalendarMutationError) {
        return context.json(
          {
            code: error.code,
            message: calendarMutationMessage(error.code),
            requestId: context.get("requestId"),
          } satisfies ProblemDetails,
          setupFailureStatus(error.status),
        );
      }
      return context.json(
        {
          code: "service_unavailable",
          message: "The bulk RSVP change could not be applied.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        503,
      );
    }
  });

  router.post("/api/organization/event-series", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const body = createPerformanceSeriesRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!body.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "Valid performance series details are required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    const stub = organizationStoreStub(context.env, authorization.organizationId);
    const result = await stub.createPerformanceSeries(
      {
        actorUserId: authorization.userId,
        organizationId: authorization.organizationId,
        requestId: context.get("requestId"),
      },
      body.data,
    );
    if (!result.ok) {
      return context.json(
        {
          code: result.code,
          message: calendarMutationMessage(result.code),
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        setupFailureStatus(result.status),
      );
    }
    return context.json({ ...result.series, requestId: context.get("requestId") }, 201);
  });

  router.post("/api/organization/event-series/group", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const body = groupPerformanceSeriesRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!body.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "Provide a series name and at least two distinct Performances.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    const stub = organizationStoreStub(context.env, authorization.organizationId);
    const result = await stub.groupPerformanceSeries(
      {
        actorUserId: authorization.userId,
        organizationId: authorization.organizationId,
        requestId: context.get("requestId"),
      },
      body.data,
    );
    if (!result.ok) {
      return context.json(
        {
          code: result.code,
          message: calendarMutationMessage(result.code),
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        setupFailureStatus(result.status),
      );
    }
    return context.json({ ...result.series, requestId: context.get("requestId") }, 201);
  });

  router.patch("/api/organization/event-series/:seriesId", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const seriesId = z.uuid().safeParse(context.req.param("seriesId"));
    const body = updatePerformanceSeriesRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!seriesId.success || !body.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid series ID and name are required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    const stub = organizationStoreStub(context.env, authorization.organizationId);
    const result = await stub.renamePerformanceSeries(
      {
        actorUserId: authorization.userId,
        organizationId: authorization.organizationId,
        requestId: context.get("requestId"),
      },
      { name: body.data.name, seriesId: seriesId.data },
    );
    if (!result.ok) {
      return context.json(
        {
          code: result.code,
          message: "Performance series not found.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        setupFailureStatus(result.status),
      );
    }
    return context.json({
      id: result.seriesId,
      name: result.name,
      requestId: context.get("requestId"),
    });
  });

  router.delete("/api/organization/event-series/:seriesId", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const seriesId = z.uuid().safeParse(context.req.param("seriesId"));
    if (!seriesId.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid series ID is required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    const stub = organizationStoreStub(context.env, authorization.organizationId);
    const result = await stub.ungroupPerformanceSeries(
      {
        actorUserId: authorization.userId,
        organizationId: authorization.organizationId,
        requestId: context.get("requestId"),
      },
      seriesId.data,
    );
    if (!result.ok) {
      return context.json(
        {
          code: result.code,
          message: "Performance series not found.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        setupFailureStatus(result.status),
      );
    }
    return context.json({
      detachedRehearsalCount: result.detachedRehearsalCount,
      id: result.seriesId,
      requestId: context.get("requestId"),
      status: "ungrouped",
    });
  });

  router.post("/api/organization/event-series/:seriesId/detach/:eventId", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const seriesId = z.uuid().safeParse(context.req.param("seriesId"));
    const eventId = z.uuid().safeParse(context.req.param("eventId"));
    if (!seriesId.success || !eventId.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid series ID and event ID are required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    const stub = organizationStoreStub(context.env, authorization.organizationId);
    const result = await stub.detachEventFromSeries(
      {
        actorUserId: authorization.userId,
        organizationId: authorization.organizationId,
        requestId: context.get("requestId"),
      },
      { eventId: eventId.data, seriesId: seriesId.data },
    );
    if (!result.ok) {
      return context.json(
        {
          code: result.code,
          message: "That performance does not belong to the specified series.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        setupFailureStatus(result.status),
      );
    }
    return context.json({
      dissolved: result.dissolved,
      eventId: result.eventId,
      requestId: context.get("requestId"),
      seriesId: result.seriesId,
    });
  });
}

function parseApplyToSeriesFields(rawBody: unknown) {
  if (typeof rawBody !== "object" || rawBody === null || !("applyToSeriesFields" in rawBody)) {
    return undefined;
  }
  const parsed = applyToSeriesFieldsSchema.safeParse(rawBody.applyToSeriesFields);
  return parsed.success ? parsed.data : "invalid";
}

function eventServiceFailure(error: unknown, fallback: string) {
  return error instanceof PublicScheduleRefreshError
    ? { code: "event_saved_website_refresh_failed", message: error.message }
    : { code: "service_unavailable", message: fallback };
}
