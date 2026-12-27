import {
  memberSeriesRsvpRequestSchema,
  singerRsvpRequestSchema,
  type ProblemDetails,
} from "@choir/contracts";
import { z } from "zod";
import {
  CalendarMutationError,
  listMemberSchedule,
  readOrganizationCalendarSettings,
  setOrganizationEventRsvp,
} from "../calendar/organizationCalendar";
import { organizationStoreStub } from "../organization/rpc/client";
import { queueRsvpDeclineNotice } from "../organization/rsvpDeclineNotifications";

import type { Hono } from "hono";

import type { WorkerHonoEnvironment } from "./helpers";

import {
  setupFailureStatus,
  authorizeCalendarRoute,
  resolveEffectiveMemberProfileId,
} from "./helpers";

export function registerRoutes(router: Hono<WorkerHonoEnvironment>): void {
  router.get("/api/singer/events", async (context) => {
    const authorization = await authorizeCalendarRoute(context, false);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const { profileId } = await resolveEffectiveMemberProfileId(context, authorization);
    if (!profileId) {
      return context.json(
        {
          code: "not_found",
          message: "A linked Organization Profile is required for a personal schedule.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        404,
      );
    }
    try {
      const [events, settings] = await Promise.all([
        listMemberSchedule(
          context.env,
          authorization.organizationId,
          profileId,
          new Date(),
          context.req.query("includePast") === "true",
          context.req.query("includePublishedSetList") === "true",
        ),
        readOrganizationCalendarSettings(context.env, authorization.organizationId),
      ]);
      return context.json({
        events,
        profileId,
        requestId: context.get("requestId"),
        timezone: settings.timezone,
      });
    } catch {
      return context.json(
        {
          code: "service_unavailable",
          message: "The personal Organization schedule is temporarily unavailable.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        503,
      );
    }
  });

  router.put("/api/singer/events/:eventId/rsvp", async (context) => {
    const authorization = await authorizeCalendarRoute(context, false);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const eventId = z.uuid().safeParse(context.req.param("eventId"));
    const body = singerRsvpRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!eventId.success || !body.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid event and RSVP are required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    const { profileId } = await resolveEffectiveMemberProfileId(context, authorization);
    if (!profileId) {
      return context.json(
        {
          code: "not_found",
          message: "A linked Organization Profile is required to RSVP.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        404,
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
        {
          emergencyCancel: body.data.emergencyCancel,
          profileId,
          rsvp: body.data.rsvp,
          rsvpNote: body.data.rsvpNote,
        },
        true,
      );
      if (rsvp.rsvp === "No") {
        context.executionCtx.waitUntil(
          queueRsvpDeclineNotice(context.env, {
            actorUserId: authorization.userId,
            emergencyCancel: rsvp.emergencyCancel === true,
            eventId: rsvp.eventId,
            organizationId: authorization.organizationId,
            organizationOrigin: new URL(context.req.url).origin,
            profileId: rsvp.profileId,
            requestId: context.get("requestId"),
            updatedAt: rsvp.updatedAt,
          }).catch(() => {
            console.error(
              JSON.stringify({
                event: "rsvp_decline_notice_queue_failed",
                eventId: rsvp.eventId,
                organizationId: authorization.organizationId,
                profileId: rsvp.profileId,
                requestId: context.get("requestId"),
              }),
            );
          }),
        );
      }
      return context.json({ ...rsvp, requestId: context.get("requestId") });
    } catch (error: unknown) {
      if (error instanceof CalendarMutationError) {
        return context.json(
          {
            code: error.code,
            message:
              error.code === "rsvp_closed"
                ? "The RSVP deadline has passed."
                : error.code === "rsvp_decline_note_required"
                  ? "A note is required when declining a rehearsal."
                  : error.code === "rsvp_emergency_note_required"
                    ? "A reason is required for an emergency cancellation."
                    : error.code === "rsvp_voice_part_required"
                      ? "Assign a voice part before submitting an RSVP."
                      : "The RSVP could not be updated.",
            requestId: context.get("requestId"),
          } satisfies ProblemDetails,
          setupFailureStatus(error.status),
        );
      }
      return context.json(
        {
          code: "service_unavailable",
          message: "The RSVP could not be updated.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        503,
      );
    }
  });

  router.post("/api/singer/events/series/:seriesId/rsvp", async (context) => {
    const authorization = await authorizeCalendarRoute(context, false);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const seriesId = z.uuid().safeParse(context.req.param("seriesId"));
    const body = memberSeriesRsvpRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!seriesId.success || !body.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid series ID and RSVP updates are required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    const { profileId } = await resolveEffectiveMemberProfileId(context, authorization);
    if (!profileId) {
      return context.json(
        {
          code: "not_found",
          message: "A linked Organization Profile is required to RSVP.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        404,
      );
    }
    const stub = organizationStoreStub(context.env, authorization.organizationId);
    const result = await stub.batchUpdateSeriesRsvp(
      {
        actorUserId: authorization.userId,
        organizationId: authorization.organizationId,
        requestId: context.get("requestId"),
      },
      {
        profileId,
        seriesId: seriesId.data,
        updates: body.data.updates,
      },
    );
    if (!result.ok) {
      return context.json(
        {
          code: result.code,
          message:
            result.code === "series_event_mismatch"
              ? "One or more selected events do not belong to this series."
              : "The performance series could not be found.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        setupFailureStatus(result.status),
      );
    }
    for (const item of result.results) {
      if (item.status === "updated" && item.rsvp === "No" && item.updatedAt) {
        context.executionCtx.waitUntil(
          queueRsvpDeclineNotice(context.env, {
            actorUserId: authorization.userId,
            emergencyCancel: item.emergencyCancel === true,
            eventId: item.eventId,
            organizationId: authorization.organizationId,
            organizationOrigin: new URL(context.req.url).origin,
            profileId,
            requestId: context.get("requestId"),
            updatedAt: item.updatedAt,
          }).catch(() => {
            console.error(
              JSON.stringify({
                event: "rsvp_decline_notice_queue_failed",
                eventId: item.eventId,
                organizationId: authorization.organizationId,
                profileId,
                requestId: context.get("requestId"),
              }),
            );
          }),
        );
      }
    }
    return context.json({
      requestId: context.get("requestId"),
      results: result.results,
      seriesId: result.seriesId,
    });
  });
}
