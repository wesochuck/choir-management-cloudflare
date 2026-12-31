import {
  organizationAuditionMessageRequestSchema,
  organizationAuditionMessageResponseSchema,
  organizationProfileRequestSchema,
  organizationAuditionSchema,
  organizationAuditionUpdateRequestSchema,
  type ProblemDetails,
} from "@choir/contracts";
import { z } from "zod";
import {
  assertEmailProviderRecipientAvailable,
  EmailRecipientSuppressedError,
} from "../communications/emailFeedback";
import {
  createOrganizationProfile,
  OrganizationProfileMutationError,
} from "../organization/profiles";
import { invokeOrganizationRpc, organizationStoreStub } from "../organization/rpc/client";

import type { Hono } from "hono";

import type { WorkerHonoEnvironment } from "./helpers";

import { authorizeCalendarRoute } from "./helpers";

function auditionMessageErrorResponse(
  status: number,
  requestId: string,
): {
  readonly problem: ProblemDetails;
  readonly status: 400 | 404 | 503;
} {
  if (status === 404) {
    return {
      problem: {
        code: "audition_not_found",
        message: "The inquiry was not found.",
        requestId,
      },
      status: 404,
    };
  }
  if (status === 400) {
    return {
      problem: {
        code: "validation_failed",
        message: "The message could not be queued for this recipient.",
        requestId,
      },
      status: 400,
    };
  }
  return {
    problem: {
      code: "audition_message_failed",
      message: "The message could not be sent.",
      requestId,
    },
    status: 503,
  };
}

export function registerRoutes(router: Hono<WorkerHonoEnvironment>): void {
  router.put("/api/organization/auditions/:auditionId", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const auditionId = z.uuid().safeParse(context.req.param("auditionId"));
    if (!auditionId.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid audition ID is required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    const body = organizationAuditionUpdateRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!body.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "Valid audition update fields are required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      if (body.data.email) {
        await assertEmailProviderRecipientAvailable(context.env.CONTROL_DB, body.data.email);
      }
      const stub = organizationStoreStub(context.env, authorization.organizationId);
      const url = new URL("https://organization.internal/internal/audition/update");
      url.searchParams.set("auditionId", auditionId.data);
      const response = await invokeOrganizationRpc(stub, url, {
        body: JSON.stringify({
          ...body.data,
          actorUserId: authorization.userId,
          organizationId: authorization.organizationId,
          requestId: context.get("requestId"),
        }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });
      if (!response.ok) {
        return context.json(
          {
            code:
              response.status === 404
                ? "audition_not_found"
                : response.status === 400
                  ? "validation_failed"
                  : "audition_update_failed",
            message:
              response.status === 404
                ? "The audition was not found."
                : response.status === 400
                  ? "The audition update is not valid."
                  : "Audition could not be updated.",
            requestId: context.get("requestId"),
          } satisfies ProblemDetails,
          response.status === 404 || response.status === 400 ? response.status : 503,
        );
      }
      const updated = organizationAuditionSchema.safeParse(await response.json());
      if (!updated.success) throw new Error("invalid_audition");
      return context.json({ requestId: context.get("requestId"), ...updated.data });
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
          message: "Audition could not be updated.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        503,
      );
    }
  });

  router.delete("/api/organization/auditions/:auditionId", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const auditionId = z.uuid().safeParse(context.req.param("auditionId"));
    if (!auditionId.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid audition ID is required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const response = await invokeOrganizationRpc(
        organizationStoreStub(context.env, authorization.organizationId),
        "https://organization.internal/internal/audition/delete",
        {
          body: JSON.stringify({
            actorUserId: authorization.userId,
            auditionId: auditionId.data,
            organizationId: authorization.organizationId,
            requestId: context.get("requestId"),
          }),
          headers: { "content-type": "application/json" },
          method: "POST",
        },
      );
      const result: unknown = await response.json();
      if (!response.ok) {
        return context.json(
          {
            code: response.status === 404 ? "audition_not_found" : "audition_delete_failed",
            message:
              response.status === 404
                ? "The audition was not found."
                : "The audition could not be deleted.",
            requestId: context.get("requestId"),
          } satisfies ProblemDetails,
          response.status === 404 ? 404 : 503,
        );
      }
      const resultRecord =
        typeof result === "object" && result !== null && !Array.isArray(result) ? result : {};
      return context.json({ ...resultRecord, requestId: context.get("requestId") });
    } catch {
      return context.json(
        {
          code: "service_unavailable",
          message: "The audition could not be deleted.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        503,
      );
    }
  });

  router.post("/api/organization/auditions/:auditionId/message", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const auditionId = z.uuid().safeParse(context.req.param("auditionId"));
    if (!auditionId.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid audition ID is required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    const body = organizationAuditionMessageRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!body.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A message subject and body are required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const stub = organizationStoreStub(context.env, authorization.organizationId);
      const detailUrl = new URL("https://organization.internal/internal/audition/admin-details");
      detailUrl.searchParams.set("auditionId", auditionId.data);
      detailUrl.searchParams.set("organizationId", authorization.organizationId);
      const detailResponse = await invokeOrganizationRpc(stub, detailUrl);
      const audition = organizationAuditionSchema.safeParse(
        await detailResponse.json().catch(() => null),
      );
      if (!detailResponse.ok || !audition.success) {
        return context.json(
          {
            code: "audition_not_found",
            message: "The inquiry was not found.",
            requestId: context.get("requestId"),
          } satisfies ProblemDetails,
          404,
        );
      }
      await assertEmailProviderRecipientAvailable(context.env.CONTROL_DB, audition.data.email);
      const messageUrl = new URL("https://organization.internal/internal/audition/message");
      messageUrl.searchParams.set("auditionId", auditionId.data);
      const response = await invokeOrganizationRpc(stub, messageUrl, {
        body: JSON.stringify({
          ...body.data,
          actorUserId: authorization.userId,
          organizationId: authorization.organizationId,
          requestId: context.get("requestId"),
        }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });
      if (!response.ok) {
        const failure = auditionMessageErrorResponse(response.status, context.get("requestId"));
        return context.json(failure.problem, failure.status);
      }
      const rawResult: unknown = await response.json().catch(() => null);
      const parsed = organizationAuditionMessageResponseSchema.safeParse(
        typeof rawResult === "object" && rawResult !== null && !Array.isArray(rawResult)
          ? { ...rawResult, requestId: context.get("requestId") }
          : null,
      );
      if (!parsed.success) throw new Error("invalid_audition_message_response");
      return context.json(parsed.data, 201);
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
          message: "The message could not be sent.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        503,
      );
    }
  });

  const auditionConvertRequestSchema = z.object({
    voicePart: z.string().trim().max(100).optional(),
  });

  router.post("/api/organization/auditions/:auditionId/convert", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const auditionId = z.uuid().safeParse(context.req.param("auditionId"));
    if (!auditionId.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid audition ID is required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    const rawBody: unknown = await context.req.json().catch(() => ({}));
    const convertPayload = auditionConvertRequestSchema.safeParse(rawBody ?? {});
    if (!convertPayload.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid voice part selection is required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const stub = organizationStoreStub(context.env, authorization.organizationId);
      const detailUrl = new URL("https://organization.internal/internal/audition/admin-details");
      detailUrl.searchParams.set("auditionId", auditionId.data);
      detailUrl.searchParams.set("organizationId", authorization.organizationId);
      const detailResponse = await invokeOrganizationRpc(stub, detailUrl);
      const audition = organizationAuditionSchema.safeParse(await detailResponse.json());
      if (!detailResponse.ok || !audition.success) {
        return context.json(
          {
            code: "audition_not_found",
            message: "The audition was not found.",
            requestId: context.get("requestId"),
          } satisfies ProblemDetails,
          404,
        );
      }
      if (audition.data.status === "completed") {
        return context.json(
          {
            code: "audition_already_converted",
            message: "This audition has already been converted to an Organization Profile.",
            requestId: context.get("requestId"),
          } satisfies ProblemDetails,
          409,
        );
      }
      const voicePart = convertPayload.data.voicePart ?? audition.data.voicePart ?? "";
      const profile = await createOrganizationProfile(context.env, {
        actorUserId: authorization.userId,
        email: audition.data.email,
        organizationId: authorization.organizationId,
        profile: organizationProfileRequestSchema.parse({
          displayName: audition.data.name,
          phone: audition.data.phone ?? "",
          voicePart,
        }),
        requestId: context.get("requestId"),
      });
      const updateResponse = await invokeOrganizationRpc(
        stub,
        `https://organization.internal/internal/audition/update?auditionId=${encodeURIComponent(auditionId.data)}`,
        {
          body: JSON.stringify({
            actorUserId: authorization.userId,
            organizationId: authorization.organizationId,
            requestId: context.get("requestId"),
            status: "completed",
          }),
          headers: { "content-type": "application/json" },
          method: "POST",
        },
      );
      if (!updateResponse.ok) throw new Error("audition_update_failed");
      return context.json(
        { auditionId: auditionId.data, profile, requestId: context.get("requestId") },
        201,
      );
    } catch (error: unknown) {
      if (error instanceof EmailRecipientSuppressedError) {
        return context.json(
          {
            code: error.code,
            message: error.message,
            requestId: context.get("requestId"),
          } satisfies ProblemDetails,
          error.status,
        );
      }
      if (error instanceof OrganizationProfileMutationError) {
        return context.json(
          {
            code: error.code,
            message: error.message,
            requestId: context.get("requestId"),
          } satisfies ProblemDetails,
          409,
        );
      }
      return context.json(
        {
          code: "service_unavailable",
          message: "The audition could not be converted to an Organization Profile.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        503,
      );
    }
  });
}
