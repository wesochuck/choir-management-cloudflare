import {
  organizationProfileArchiveRequestSchema,
  organizationProfileImportModeSchema,
  organizationProfileRequestSchema,
  organizationProfileDeleteRequestSchema,
  type ProblemDetails,
} from "@choir/contracts";
import { z } from "zod";
import { parseRosterCsvWithColumns, RosterCsvError } from "@choir/domain";
import { createAuth } from "../auth/config";
import { readOrganizationRosterConfiguration } from "../calendar/organizationCalendar";
import {
  assertEmailProviderRecipientsAvailable,
  EmailRecipientSuppressedError,
} from "../communications/emailFeedback";
import { validateStartupConfig } from "../env";
import {
  archiveOrganizationProfile,
  createOrganizationProfile,
  deleteOrganizationProfile,
  importOrganizationProfiles,
  OrganizationProfileDeletionError,
  OrganizationProfileMutationError,
  updateOrganizationProfile,
} from "../organization/profiles";
import { authorizeOrganizationMember } from "../tenancy/authorizeOrganization";

import type { Hono } from "hono";

import type { WorkerHonoEnvironment } from "./helpers";

import { authorizeCalendarRoute, resolveCanonicalOrganizationId } from "./helpers";
import { readBoundedBody } from "./helpers/routeContracts";

const organizationProfileMutationRequestSchema = organizationProfileRequestSchema.extend({
  email: z.union([z.literal(""), z.email().max(320)]).optional(),
});

function rosterImportFailureResponse(
  error: unknown,
  requestId: string,
): { readonly body: Record<string, unknown>; readonly status: 400 | 409 | 503 } {
  if (error instanceof RosterCsvError) {
    const row =
      error.row === null || error.message.includes(`row ${String(error.row)}`)
        ? ""
        : ` (row ${String(error.row)})`;
    return {
      body: { code: "validation_failed", message: `${error.message}${row}`, requestId },
      status: 400,
    };
  }
  if (error instanceof OrganizationProfileMutationError) {
    return { body: { code: error.code, message: error.message, requestId }, status: 400 };
  }
  if (error instanceof EmailRecipientSuppressedError) {
    return { body: { code: error.code, message: error.message, requestId }, status: error.status };
  }
  return {
    body: {
      code: "service_unavailable",
      message: "The roster CSV could not be imported.",
      requestId,
    },
    status: 503,
  };
}

export function registerRoutes(router: Hono<WorkerHonoEnvironment>): void {
  router.post("/api/organization/profiles/import", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const parsedMode = organizationProfileImportModeSchema.safeParse(
      context.req.query("mode") ?? "fill_blanks",
    );
    if (!parsedMode.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "Import mode must be fill_blanks, overwrite_non_blank, or full_sync.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    const mode = parsedMode.data;
    const createNew = context.req.query("createNew") !== "false";
    const dryRun = context.req.query("dryRun") === "true";
    const declaredLength = Number(context.req.header("content-length") ?? "0");
    if (Number.isFinite(declaredLength) && declaredLength > 2_000_000) {
      return context.json(
        {
          code: "validation_failed",
          message: "Roster CSV files may not exceed 2 MB.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        413,
      );
    }
    try {
      if (!context.req.raw.body) {
        return context.json(
          {
            code: "validation_failed",
            message: "A roster CSV upload body is required.",
            requestId: context.get("requestId"),
          } satisfies ProblemDetails,
          400,
        );
      }
      const bodyBuffer = await readBoundedBody(
        context.req.raw.body,
        2_000_000,
        "profile_import_body_too_large",
      );
      if (!bodyBuffer) {
        return context.json(
          {
            code: "validation_failed",
            message: "Roster CSV files may not exceed 2 MB.",
            requestId: context.get("requestId"),
          } satisfies ProblemDetails,
          413,
        );
      }
      let csv: string;
      try {
        csv = new TextDecoder("utf-8", { fatal: true }).decode(bodyBuffer);
      } catch {
        return context.json(
          {
            code: "validation_failed",
            message: "Roster CSV files must be valid UTF-8.",
            requestId: context.get("requestId"),
          } satisfies ProblemDetails,
          400,
        );
      }
      const rosterConfiguration = await readOrganizationRosterConfiguration(
        context.env,
        authorization.organizationId,
      );
      const { presentColumns, profiles: parsed } = parseRosterCsvWithColumns(
        csv,
        500,
        rosterConfiguration.performerLabel,
        rosterConfiguration.voiceParts,
      );
      if (parsed.length === 0) throw new RosterCsvError("The CSV contains no Profiles.");
      await assertEmailProviderRecipientsAvailable(
        context.env.CONTROL_DB,
        parsed.map(({ email }) => email).filter(Boolean),
      );
      const imported = await importOrganizationProfiles(context.env, {
        actorUserId: authorization.userId,
        createNew,
        dryRun,
        mode,
        organizationId: authorization.organizationId,
        presentColumns,
        profiles: parsed.map((profile, index) => {
          const { id: existingProfileId, ...fields } = profile;
          return {
            ...(existingProfileId ? { existingProfileId } : {}),
            profile: organizationProfileRequestSchema.parse(fields),
            row: index + 2,
          };
        }),
        requestId: context.get("requestId"),
      });
      return context.json({ ...imported, requestId: context.get("requestId") }, dryRun ? 200 : 201);
    } catch (error: unknown) {
      const failure = rosterImportFailureResponse(error, context.get("requestId"));
      return context.json(failure.body, failure.status);
    }
  });

  router.post("/api/organization/profiles", async (context) => {
    validateStartupConfig(context.env);
    const requestUrl = new URL(context.req.url);
    const organizationId = await resolveCanonicalOrganizationId(requestUrl, context.env);
    if (!organizationId) {
      return context.json(
        {
          code: "not_found",
          message: "Organization Profiles require a registered canonical hostname.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        404,
      );
    }
    const parsedBody = organizationProfileMutationRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!parsedBody.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A Profile display name is required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    const { email, ...profileDetails } = parsedBody.data;
    const auth = createAuth({
      env: context.env,
      requestUrl,
      waitUntil: (promise) => {
        context.executionCtx.waitUntil(promise);
      },
    });
    const session = await auth.api.getSession({ headers: context.req.raw.headers });
    const authorization = await authorizeOrganizationMember(
      context.env.CONTROL_DB,
      organizationId,
      session?.session.id,
      session?.user.id,
    );
    if (!authorization.ok) {
      return context.json(
        {
          code: authorization.error.code,
          message: authorization.error.message,
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        authorization.error.code === "unauthorized" ? 401 : 403,
      );
    }
    if (authorization.value.role === "member") {
      return context.json(
        {
          code: "forbidden",
          message: "Only Organization Owners and Administrators may create Profiles.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        403,
      );
    }
    try {
      const createdProfile = await createOrganizationProfile(context.env, {
        actorUserId: authorization.value.userId,
        organizationId,
        profile: profileDetails,
        requestId: context.get("requestId"),
        ...(email !== undefined ? { email } : {}),
      });
      return context.json({ ...createdProfile, requestId: context.get("requestId") }, 201);
    } catch (error: unknown) {
      if (error instanceof OrganizationProfileMutationError) {
        return context.json(
          { code: error.code, message: error.message, requestId: context.get("requestId") },
          400,
        );
      }
      if (error instanceof EmailRecipientSuppressedError) {
        return context.json(
          { code: error.code, message: error.message, requestId: context.get("requestId") },
          error.status,
        );
      }
      return context.json(
        {
          code: "service_unavailable",
          message: "The Organization Profile could not be created.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        503,
      );
    }
  });

  router.put("/api/organization/profiles/:profileId", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const profileId = z.uuid().safeParse(context.req.param("profileId"));
    const profile = organizationProfileMutationRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!profileId.success || !profile.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid Profile and Profile details are required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    const { email, ...profileDetails } = profile.data;
    try {
      const updated = await updateOrganizationProfile(context.env, {
        actorUserId: authorization.userId,
        organizationId: authorization.organizationId,
        profile: profileDetails,
        profileId: profileId.data,
        requestId: context.get("requestId"),
        ...(email !== undefined ? { email } : {}),
      });
      return context.json({ ...updated, requestId: context.get("requestId") });
    } catch (error: unknown) {
      if (error instanceof OrganizationProfileMutationError) {
        return context.json(
          { code: error.code, message: error.message, requestId: context.get("requestId") },
          400,
        );
      }
      if (error instanceof EmailRecipientSuppressedError) {
        return context.json(
          { code: error.code, message: error.message, requestId: context.get("requestId") },
          error.status,
        );
      }
      return context.json(
        {
          code: "service_unavailable",
          message: "The Organization Profile could not be updated.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        503,
      );
    }
  });

  router.post("/api/organization/profiles/:profileId/archive", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const profileId = z.uuid().safeParse(context.req.param("profileId"));
    if (!profileId.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid Profile ID is required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    const rawBody = await context.req.json<unknown>().catch(() => null);
    const archive = organizationProfileArchiveRequestSchema.safeParse(rawBody ?? {});
    if (!archive.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "Choose whether to keep Contacts or delete unused roster-email Contacts.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const archived = await archiveOrganizationProfile(context.env, {
        actorUserId: authorization.userId,
        contacts: archive.data.contacts,
        organizationId: authorization.organizationId,
        profileId: profileId.data,
        requestId: context.get("requestId"),
      });
      if (!archived) {
        return context.json(
          {
            code: "not_found",
            message: "The requested Profile could not be found.",
            requestId: context.get("requestId"),
          } satisfies ProblemDetails,
          404,
        );
      }
      return context.json({ ...archived, requestId: context.get("requestId") });
    } catch (error: unknown) {
      if (error instanceof OrganizationProfileDeletionError) {
        return context.json(
          { code: error.code, message: error.message, requestId: context.get("requestId") },
          409,
        );
      }
      return context.json(
        {
          code: "service_unavailable",
          message: "The Organization Profile could not be archived.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        503,
      );
    }
  });

  router.delete("/api/organization/profiles/:profileId", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const profileId = z.uuid().safeParse(context.req.param("profileId"));
    if (!profileId.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid Profile ID is required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    const deletion = organizationProfileDeleteRequestSchema.safeParse(context.req.query());
    if (!deletion.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "Choose whether to keep Contacts or delete unused roster-email Contacts.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    const callerMember = await context.env.CONTROL_DB.prepare(
      "SELECT id, profileId FROM member WHERE organizationId = ? AND userId = ? LIMIT 1",
    )
      .bind(authorization.organizationId, authorization.userId)
      .first<{ id: string; profileId: string | null }>();
    if (callerMember?.profileId === profileId.data) {
      return context.json(
        {
          code: "cannot_delete_own_profile",
          message:
            "You cannot delete your own Profile. Switch or reassign your account before deleting.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        409,
      );
    }
    const linkedMember = await context.env.CONTROL_DB.prepare(
      "SELECT id FROM member WHERE organizationId = ? AND profileId = ? LIMIT 1",
    )
      .bind(authorization.organizationId, profileId.data)
      .first<{ id: string }>();
    if (linkedMember) {
      return context.json(
        {
          code: "profile_has_active_membership",
          message:
            "Profiles attached to an Organization Membership cannot be deleted. Archive the profile instead.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        409,
      );
    }
    const linkedEnrollment = await context.env.CONTROL_DB.prepare(
      "SELECT id FROM organization_roster_invite_enrollments WHERE organization_id = ? AND (profile_id = ? OR canonical_profile_id = ?) LIMIT 1",
    )
      .bind(authorization.organizationId, profileId.data, profileId.data)
      .first<{ id: string }>();
    if (linkedEnrollment) {
      return context.json(
        {
          code: "profile_has_enrollment_history",
          message:
            "Profiles with invite enrollments cannot be deleted. Archive the profile instead.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        409,
      );
    }
    try {
      const deleted = await deleteOrganizationProfile(context.env, {
        contacts: deletion.data.contacts,
        actorUserId: authorization.userId,
        organizationId: authorization.organizationId,
        profileId: profileId.data,
        requestId: context.get("requestId"),
      });
      if (!deleted) {
        return context.json(
          {
            code: "not_found",
            message: "The requested Profile could not be found.",
            requestId: context.get("requestId"),
          } satisfies ProblemDetails,
          404,
        );
      }
      return context.json({
        deleted: true,
        profileId: profileId.data,
        requestId: context.get("requestId"),
      });
    } catch (error: unknown) {
      if (error instanceof OrganizationProfileDeletionError) {
        return context.json(
          { code: error.code, message: error.message, requestId: context.get("requestId") },
          409,
        );
      }
      return context.json(
        {
          code: "service_unavailable",
          message: "The Organization Profile could not be deleted.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        503,
      );
    }
  });
}
