import {
  generateRsvpTokensRequestSchema,
  generatePollTokensRequestSchema,
  generatePlayerTokensRequestSchema,
  organizationAuditionSettingsSchema,
  type ProblemDetails,
} from "@choir/contracts";
import { z } from "zod";
import {
  assertEmailProviderRecipientsAvailable,
  EmailRecipientSuppressedError,
} from "../communications/emailFeedback";
import { generateRsvpTokens } from "../organization/organizationRsvpLinks";
import { generatePollTokens } from "../organization/organizationPollLinks";
import {
  generatePlayerTokens,
  generatePublicPlayerToken,
  getPublicPlayerLinkStatus,
  PracticePlayerUnavailableError,
} from "../organization/organizationPlayerLinks";

import type { Hono } from "hono";

import type { WorkerHonoEnvironment } from "./helpers";

import {
  auditionSettingsValidationMessage,
  auditionSettingsStoreMessage,
  authorizeCalendarRoute,
} from "./helpers";
import { invokeOrganizationRpc, organizationStoreStub } from "../organization/rpc/client";

function practicePlayerUrl(requestUrl: string, token: string): string {
  const url = new URL("/player", requestUrl);
  url.searchParams.set("mode", "set-list");
  url.searchParams.set("token", token);
  return url.toString();
}

export function registerRoutes(router: Hono<WorkerHonoEnvironment>): void {
  router.post("/api/organization/rsvp-tokens", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const body = generateRsvpTokensRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!body.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "Valid event and profile IDs are required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      return context.json({
        ...(await generateRsvpTokens(
          context.env,
          authorization.organizationId,
          body.data.eventId,
          body.data.profileIds,
        )),
        requestId: context.get("requestId"),
      });
    } catch {
      return context.json(
        {
          code: "service_unavailable",
          message: "RSVP tokens could not be generated.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        503,
      );
    }
  });

  router.post("/api/organization/poll-tokens", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const body = generatePollTokensRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!body.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "Valid poll and profile IDs are required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      return context.json({
        ...(await generatePollTokens(
          context.env,
          authorization.organizationId,
          body.data.pollId,
          body.data.profileIds,
        )),
        requestId: context.get("requestId"),
      });
    } catch {
      return context.json(
        {
          code: "service_unavailable",
          message: "Poll tokens could not be generated.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        503,
      );
    }
  });

  router.post("/api/organization/player-tokens", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const body = generatePlayerTokensRequestSchema
      .or(z.object({ eventId: z.uuid() }))
      .safeParse(await context.req.json<unknown>().catch(() => null));
    if (!body.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "Valid event and profile IDs are required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      if ("profileIds" in body.data) {
        return context.json({
          ...(await generatePlayerTokens(
            context.env,
            authorization.organizationId,
            body.data.eventId,
            body.data.profileIds,
          )),
          requestId: context.get("requestId"),
        });
      }
      const generated = await generatePublicPlayerToken(
        context.env,
        authorization.organizationId,
        body.data.eventId,
        { includeShareUrl: true },
      );
      return context.json({
        ...generated,
        url: practicePlayerUrl(context.req.url, generated.token),
        requestId: context.get("requestId"),
      });
    } catch (error: unknown) {
      if (error instanceof PracticePlayerUnavailableError) {
        return context.json(
          {
            code: error.code,
            message: error.message,
            requestId: context.get("requestId"),
          } satisfies ProblemDetails,
          error.status,
        );
      }
      return context.json(
        {
          code: "service_unavailable",
          message: "Player tokens could not be generated.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        503,
      );
    }
  });

  router.get("/api/organization/player-tokens/:eventId/status", async (context) => {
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
          message: "A valid event ID is required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const status = await getPublicPlayerLinkStatus(
        context.env,
        authorization.organizationId,
        eventId.data,
      );
      return context.json({
        ...status,
        requestId: context.get("requestId"),
      });
    } catch {
      return context.json(
        {
          code: "service_unavailable",
          message: "Player token status could not be retrieved.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        503,
      );
    }
  });

  router.post("/api/organization/player-tokens/:eventId/rotate", async (context) => {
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
          message: "A valid event ID is required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const generated = await generatePublicPlayerToken(
        context.env,
        authorization.organizationId,
        eventId.data,
        { includeShareUrl: true, rotate: true },
      );
      return context.json({
        ...generated,
        url: practicePlayerUrl(context.req.url, generated.token),
        requestId: context.get("requestId"),
      });
    } catch (error: unknown) {
      if (error instanceof PracticePlayerUnavailableError) {
        return context.json(
          {
            code: error.code,
            message: error.message,
            requestId: context.get("requestId"),
          } satisfies ProblemDetails,
          error.status,
        );
      }
      return context.json(
        {
          code: "service_unavailable",
          message: "The practice player link could not be rotated.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        503,
      );
    }
  });

  router.get("/api/organization/audition-settings", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    try {
      const url = new URL("https://organization.internal/internal/audition/settings");
      url.searchParams.set("organizationId", authorization.organizationId);
      const response = await invokeOrganizationRpc(
        organizationStoreStub(context.env, authorization.organizationId),
        url,
      );
      const settings = organizationAuditionSettingsSchema.safeParse(await response.json());
      if (!response.ok || !settings.success) throw new Error("invalid_settings");
      return context.json({ ...settings.data, requestId: context.get("requestId") });
    } catch {
      return context.json(
        {
          code: "service_unavailable",
          message: "Audition settings could not be retrieved.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        503,
      );
    }
  });

  router.put("/api/organization/audition-settings", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const body = organizationAuditionSettingsSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!body.success) {
      return context.json(
        {
          code: "validation_failed",
          message: auditionSettingsValidationMessage(body.error),
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      await assertEmailProviderRecipientsAvailable(
        context.env.CONTROL_DB,
        body.data.adminNotifyUsers,
      );
      const response = await invokeOrganizationRpc(
        organizationStoreStub(context.env, authorization.organizationId),
        "https://organization.internal/internal/audition/settings",
        {
          body: JSON.stringify({
            ...body.data,
            actorUserId: authorization.userId,
            organizationId: authorization.organizationId,
            requestId: context.get("requestId"),
          }),
          headers: { "content-type": "application/json" },
          method: "POST",
        },
      );
      if (!response.ok) {
        const payload: unknown = await response.json().catch(() => null);
        const code =
          typeof payload === "object" &&
          payload !== null &&
          "code" in payload &&
          typeof payload.code === "string"
            ? payload.code
            : "audition_settings_update_failed";
        const status = response.status === 400 || response.status === 409 ? response.status : 503;
        return context.json(
          {
            code,
            message: auditionSettingsStoreMessage(code, response.status),
            requestId: context.get("requestId"),
          } satisfies ProblemDetails,
          status,
        );
      }
      const settings = organizationAuditionSettingsSchema.safeParse(await response.json());
      if (!settings.success) throw new Error("invalid_settings");
      return context.json({ ...settings.data, requestId: context.get("requestId") });
    } catch (error: unknown) {
      if (error instanceof EmailRecipientSuppressedError) {
        return context.json(
          { code: error.code, message: error.message, requestId: context.get("requestId") },
          error.status,
        );
      }
      return context.json(
        {
          code: "service_unavailable",
          message:
            "The Organization could not confirm the saved audition settings. Refresh and try again.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        503,
      );
    }
  });

  router.post("/api/organization/audition-settings/dismiss-migration-review", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    const requestId = context.get("requestId");
    if (!authorization.ok) {
      return context.json({ ...authorization, requestId }, authorization.status);
    }

    const body = z
      .object({ reviewId: z.uuid() })
      .safeParse(await context.req.json<unknown>().catch(() => null));
    if (!body.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid audition migration warning is required.",
          requestId,
        } satisfies ProblemDetails,
        400,
      );
    }

    try {
      const { organizationId, userId } = authorization;
      const dismissed = await organizationStoreStub(
        context.env,
        organizationId,
      ).dismissAuditionMigrationReview({
        organizationId,
        actorUserId: userId,
        requestId,
        reviewId: body.data.reviewId,
      });
      return dismissed
        ? context.body(null, 204)
        : context.json(
            {
              code: "audition_migration_review_not_found",
              message:
                "This audition migration warning could not be found. Refresh the settings and try again.",
              requestId,
            } satisfies ProblemDetails,
            404,
          );
    } catch {
      return context.json(
        {
          code: "service_unavailable",
          message: "The audition migration warning could not be dismissed. Try again.",
          requestId,
        } satisfies ProblemDetails,
        503,
      );
    }
  });
}
