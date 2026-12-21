import {
  contactSignupTokenSchema,
  publicContactSignupInfoResponseSchema,
  publicContactSignupSubmitRequestSchema,
  publicContactSignupSubmitResponseSchema,
  type ProblemDetails,
} from "@choir/contracts";
import type { Hono } from "hono";

import { validateStartupConfig } from "../env";
import { organizationStoreStub } from "../organization/rpc/client";
import { evaluateEdgeRateLimit } from "../security/edgeRateLimit";
import { verifyTurnstileToken } from "../security/turnstile";
import { resolveOrganization } from "../tenancy/resolveOrganization";
import type { WorkerHonoEnvironment } from "./helpers";

const UNIFORM_SIGNUP_CONFIRMATION_MESSAGE =
  "Thank you for signing up! You're on our list for upcoming updates.";

function signupUnavailableProblem(requestId: string): ProblemDetails {
  return {
    code: "signup_unavailable",
    message: "This signup link is unavailable or has been disabled.",
    requestId,
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function registerRoutes(router: Hono<WorkerHonoEnvironment>): void {
  router.get("/api/public/contacts/signup", async (context) => {
    validateStartupConfig(context.env);
    const requestId = context.get("requestId");
    const resolved = await resolveOrganization(new URL(context.req.url), context.env);
    if (!resolved.ok) {
      return context.json(signupUnavailableProblem(requestId), 404);
    }

    const rawToken = context.req.query("token");
    let token: string | null = null;
    if (rawToken !== undefined && rawToken.trim().length > 0) {
      const parsedToken = contactSignupTokenSchema.safeParse(rawToken);
      if (!parsedToken.success) {
        return context.json(signupUnavailableProblem(requestId), 404);
      }
      token = parsedToken.data;
    }

    const organizationId = resolved.value.organizationId;
    const limit = await evaluateEdgeRateLimit({
      clientIp: context.req.header("cf-connecting-ip"),
      env: context.env,
      limiterName: "PUBLIC_READ_RATE_LIMITER",
      operation: "public_contact_signup_info",
      organizationId,
      requestId,
    });
    if (limit) return limit;

    const stub = organizationStoreStub(context.env, organizationId);
    const info = await stub.getPublicContactSignupInfo({
      organizationId,
      token,
    });
    if (!info) {
      return context.json(signupUnavailableProblem(requestId), 404);
    }

    const orgRow = await context.env.CONTROL_DB.prepare(
      `SELECT name FROM organizations WHERE id = ? LIMIT 1`,
    )
      .bind(organizationId)
      .first<{ readonly name: string }>();

    const payload = publicContactSignupInfoResponseSchema.parse({
      ...info,
      organizationName: orgRow?.name ?? "Our Organization",
      requestId,
    });
    return context.json(payload);
  });

  router.post("/api/public/contacts/signup", async (context) => {
    validateStartupConfig(context.env);
    const requestId = context.get("requestId");
    const resolved = await resolveOrganization(new URL(context.req.url), context.env);
    if (!resolved.ok) {
      return context.json(signupUnavailableProblem(requestId), 404);
    }

    const organizationId = resolved.value.organizationId;
    const clientIp = context.req.header("cf-connecting-ip") ?? "";
    const limit = await evaluateEdgeRateLimit({
      clientIp,
      env: context.env,
      limiterName: "PUBLIC_MUTATION_RATE_LIMITER",
      operation: "public_contact_signup_submit",
      organizationId,
      requestId,
    });
    if (limit) return limit;

    const parsed = publicContactSignupSubmitRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!parsed.success) {
      return context.json(
        {
          code: "validation_failed",
          message: parsed.error.issues[0]?.message ?? "A valid email address is required.",
          requestId,
        } satisfies ProblemDetails,
        400,
      );
    }

    const hasTurnstileToken = Boolean(parsed.data.turnstileToken?.trim());
    if (context.env.TURNSTILE_SECRET_KEY?.trim() || hasTurnstileToken) {
      const turnstileVerified = await verifyTurnstileToken(
        context.env,
        parsed.data.turnstileToken,
        clientIp,
      );
      if (!turnstileVerified) {
        return context.json(
          {
            code: "turnstile_verification_failed",
            message: "Please complete the verification check and try again.",
            requestId,
          } satisfies ProblemDetails,
          403,
        );
      }
    }

    try {
      const stub = organizationStoreStub(context.env, organizationId);
      await stub.submitPublicContactSignup({
        email: parsed.data.email,
        firstName: parsed.data.firstName,
        lastName: parsed.data.lastName,
        organizationId,
        requestId,
        token: parsed.data.token,
      });
    } catch (error: unknown) {
      const message = errorMessage(error);
      if (message.includes("contact_list_not_found")) {
        return context.json(signupUnavailableProblem(requestId), 404);
      }
      if (message.includes("validation_failed")) {
        return context.json(
          {
            code: "validation_failed",
            message: "A valid email address is required.",
            requestId,
          } satisfies ProblemDetails,
          400,
        );
      }
      throw error;
    }

    const response = publicContactSignupSubmitResponseSchema.parse({
      message: UNIFORM_SIGNUP_CONFIRMATION_MESSAGE,
      ok: true,
      requestId,
    });
    return context.json(response);
  });
}
