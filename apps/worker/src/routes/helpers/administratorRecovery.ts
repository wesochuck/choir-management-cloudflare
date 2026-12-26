import { organizationProfileRequestSchema, type ProblemDetails } from "@choir/contracts";
import { type Context } from "hono";
import { z } from "zod";

import { createAuth } from "../../auth/config";
import { authorizePlatformAdministratorSession } from "../../auth/platformAdministrator";
import { getPlatformOrganizationContext } from "../../auth/platformElevation";
import {
  assertEmailProviderRecipientAvailable,
  EmailRecipientSuppressedError,
} from "../../communications/emailFeedback";
import { validateStartupConfig } from "../../env";
import { getSetupStatus } from "../../organization/organizationSetup";
import { createOrganizationProfile, deleteOrganizationProfile } from "../../organization/profiles";
import { readJsonObject } from "./routeContracts";
import type { WorkerHonoEnvironment } from "./routeContracts";
import { resolveCanonicalOrganizationId } from "./tenancyHelpers";

const administratorRecoveryRequestSchema = z.object({
  displayName: z.string().trim().min(1).max(200).optional(),
  email: z.email(),
  name: z.string().trim().min(1).max(200).optional(),
});

interface AdministratorRecoveryRequest {
  readonly email: string;
  readonly displayName: string;
}

interface AdministratorRecoveryAuthorization {
  readonly userId: string;
}

interface AdministratorRecoveryIdentity {
  readonly createdMembership: boolean;
  readonly createdUser: boolean;
  readonly email: string;
  readonly existingProfileId: string | null;
  readonly membershipId: string;
  readonly previousRole: "admin" | "box_office" | "member" | "owner" | "website_editor" | null;
  readonly userId: string;
}

async function readAdministratorRecoveryRequest(
  context: Context<WorkerHonoEnvironment>,
): Promise<AdministratorRecoveryRequest | Response> {
  const body = await readJsonObject(context);
  const parsed = administratorRecoveryRequestSchema.safeParse(body);
  if (!parsed.success) {
    return context.json(
      {
        code: "validation_failed",
        message: "A valid administrator email and display name are required.",
        requestId: context.get("requestId"),
      } satisfies ProblemDetails,
      400,
    );
  }
  const email = parsed.data.email.toLowerCase();
  return {
    displayName:
      parsed.data.displayName?.trim() ??
      parsed.data.name?.trim() ??
      email.split("@", 1)[0] ??
      "Administrator",
    email,
  };
}

async function authorizeAdministratorRecovery(
  context: Context<WorkerHonoEnvironment>,
  requestUrl: URL,
  organizationId: string,
): Promise<AdministratorRecoveryAuthorization | Response> {
  const auth = createAuth({
    env: context.env,
    requestUrl,
    waitUntil: (promise) => {
      context.executionCtx.waitUntil(promise);
    },
  });
  const session = await auth.api.getSession({ headers: context.req.raw.headers });
  const platform = await authorizePlatformAdministratorSession(
    context.env.CONTROL_DB,
    session?.session.id ?? null,
    session?.user.id ?? null,
  );
  if (!platform.ok) {
    return context.json(
      {
        code: platform.error.code,
        message: platform.error.message,
        requestId: context.get("requestId"),
      },
      platform.error.code === "unauthorized" ? 401 : 403,
    );
  }
  const elevation = await getPlatformOrganizationContext(
    context.env.CONTROL_DB,
    organizationId,
    session?.session.id ?? "",
    platform.value.userId,
  );
  return elevation.canEdit
    ? { userId: platform.value.userId }
    : context.json(
        {
          code: "platform_elevation_required",
          message:
            "Enable a current Platform Administrator elevation before recovering an administrator.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        403,
      );
}

async function ensureAdministratorRecoverySetup(
  context: Context<WorkerHonoEnvironment>,
  organizationId: string,
): Promise<Response | true> {
  try {
    const status = await getSetupStatus(context.env, organizationId);
    return status.launched
      ? true
      : context.json(
          {
            code: "admin_recovery_not_required",
            message: "Administrator recovery is available only after setup has been launched.",
            requestId: context.get("requestId"),
          } satisfies ProblemDetails,
          409,
        );
  } catch {
    return context.json(
      {
        code: "setup_recovery_unavailable",
        message: "Administrator recovery status is temporarily unavailable.",
        requestId: context.get("requestId"),
      } satisfies ProblemDetails,
      503,
    );
  }
}

async function cleanupOrphanRecoveredUser(
  db: D1Database,
  userId: string,
  email: string,
): Promise<void> {
  await db
    .prepare(
      `DELETE FROM user
       WHERE id = ? AND email = ?
         AND NOT EXISTS (SELECT 1 FROM member WHERE userId = ?)`,
    )
    .bind(userId, email, userId)
    .run()
    .catch(() => undefined);
}

function buildRecoverMembershipStatement(
  db: D1Database,
  params: {
    readonly existingMembership: boolean;
    readonly membershipId: string;
    readonly now: number;
    readonly organizationId: string;
    readonly userId: string;
  },
): D1PreparedStatement {
  if (params.existingMembership) {
    return db
      .prepare(
        `UPDATE member SET role = 'admin'
         WHERE id = ? AND organizationId = ? AND userId = ?
           AND NOT EXISTS (
             SELECT 1 FROM member existing_admin
             WHERE existing_admin.organizationId = ?
               AND existing_admin.role IN ('owner', 'admin')
           )`,
      )
      .bind(params.membershipId, params.organizationId, params.userId, params.organizationId);
  }
  return db
    .prepare(
      `INSERT INTO member (id, organizationId, userId, role, createdAt)
       SELECT ?, ?, ?, 'admin', ?
       WHERE NOT EXISTS (
         SELECT 1 FROM member existing_admin
         WHERE existing_admin.organizationId = ?
           AND existing_admin.role IN ('owner', 'admin')
       )`,
    )
    .bind(
      params.membershipId,
      params.organizationId,
      params.userId,
      params.now,
      params.organizationId,
    );
}

async function hasActiveOrganizationAdmin(
  db: D1Database,
  organizationId: string,
): Promise<boolean> {
  const membershipCount = await db
    .prepare(
      `SELECT COUNT(*) AS count FROM member WHERE organizationId = ? AND role IN ('owner', 'admin')`,
    )
    .bind(organizationId)
    .first<{ count: number }>();
  return (membershipCount?.count ?? 0) > 0;
}

async function recoverAdministratorIdentity(
  context: Context<WorkerHonoEnvironment>,
  organizationId: string,
  request: AdministratorRecoveryRequest,
): Promise<AdministratorRecoveryIdentity | Response> {
  if (await hasActiveOrganizationAdmin(context.env.CONTROL_DB, organizationId)) {
    return context.json(
      {
        code: "admin_recovery_not_required",
        message: "Administrator recovery is not required for this Organization.",
        requestId: context.get("requestId"),
      } satisfies ProblemDetails,
      409,
    );
  }
  const now = Date.now();
  const existingUser = await context.env.CONTROL_DB.prepare(
    "SELECT id FROM user WHERE lower(email) = lower(?) LIMIT 1",
  )
    .bind(request.email)
    .first<{ id: string }>();
  const userId = existingUser?.id ?? crypto.randomUUID();
  const existingMembership = await context.env.CONTROL_DB.prepare(
    "SELECT id, role, profileId FROM member WHERE organizationId = ? AND userId = ? LIMIT 1",
  )
    .bind(organizationId, userId)
    .first<{
      id: string;
      profileId: string | null;
      role: AdministratorRecoveryIdentity["previousRole"];
    }>();
  const membershipId = existingMembership?.id ?? crypto.randomUUID();
  const statements = [
    context.env.CONTROL_DB.prepare(
      `INSERT OR IGNORE INTO user (id, name, email, emailVerified, createdAt, updatedAt, twoFactorEnabled)
       VALUES (?, ?, ?, 1, ?, ?, 0)`,
    ).bind(userId, request.displayName, request.email, now, now),
    buildRecoverMembershipStatement(context.env.CONTROL_DB, {
      existingMembership: existingMembership !== null,
      membershipId,
      now,
      organizationId,
      userId,
    }),
  ];
  let batchResults: D1Result[];
  try {
    batchResults = await context.env.CONTROL_DB.batch(statements);
  } catch {
    return context.json(
      {
        code: "admin_recovery_conflict",
        message: "The administrator identity could not be recovered.",
        requestId: context.get("requestId"),
      } satisfies ProblemDetails,
      409,
    );
  }
  if (batchResults[1]?.meta.changes !== 1) {
    if (existingUser === null) {
      await cleanupOrphanRecoveredUser(context.env.CONTROL_DB, userId, request.email);
    }
    return context.json(
      {
        code: "admin_recovery_not_required",
        message: "Administrator recovery is not required for this Organization.",
        requestId: context.get("requestId"),
      } satisfies ProblemDetails,
      409,
    );
  }
  return {
    createdMembership: existingMembership === null,
    createdUser: existingUser === null,
    email: request.email,
    existingProfileId: existingMembership?.profileId ?? null,
    membershipId,
    previousRole: existingMembership?.role ?? null,
    userId,
  };
}

async function createAdministratorRecoveryProfile(
  context: Context<WorkerHonoEnvironment>,
  organizationId: string,
  actorUserId: string,
  request: AdministratorRecoveryRequest,
  identity: AdministratorRecoveryIdentity,
): Promise<string | Response> {
  if (identity.existingProfileId !== null) {
    return identity.existingProfileId;
  }
  let profileId: string | null = null;
  try {
    const profile = await createOrganizationProfile(context.env, {
      actorUserId,
      organizationId,
      profile: organizationProfileRequestSchema.parse({
        displayName: request.displayName,
        receiveAdminNotifications: true,
      }),
      requestId: context.get("requestId"),
    });
    profileId = profile.id;
    const linkResult = await context.env.CONTROL_DB.prepare(
      "UPDATE member SET profileId = ? WHERE id = ? AND organizationId = ? AND profileId IS NULL",
    )
      .bind(profile.id, identity.membershipId, organizationId)
      .run();
    if (linkResult.meta.changes !== 1) {
      throw new Error("admin_recovery_profile_link_conflict");
    }
    return profile.id;
  } catch {
    const cleanup = identity.createdMembership
      ? [
          context.env.CONTROL_DB.prepare(
            "DELETE FROM member WHERE id = ? AND organizationId = ? AND userId = ?",
          ).bind(identity.membershipId, organizationId, identity.userId),
        ]
      : identity.previousRole
        ? [
            context.env.CONTROL_DB.prepare(
              "UPDATE member SET role = ? WHERE id = ? AND organizationId = ? AND userId = ?",
            ).bind(identity.previousRole, identity.membershipId, organizationId, identity.userId),
          ]
        : [];
    if (identity.createdUser)
      cleanup.push(
        context.env.CONTROL_DB.prepare("DELETE FROM user WHERE id = ? AND email = ?").bind(
          identity.userId,
          identity.email,
        ),
      );
    await context.env.CONTROL_DB.batch(cleanup).catch(() => undefined);
    if (profileId) {
      await deleteOrganizationProfile(context.env, {
        actorUserId,
        organizationId,
        profileId,
        requestId: context.get("requestId"),
      }).catch(() => undefined);
    }
    return context.json(
      {
        code: "admin_recovery_unavailable",
        message: "The administrator Profile could not be created.",
        requestId: context.get("requestId"),
      } satisfies ProblemDetails,
      503,
    );
  }
}

export async function recoverAdministrator(
  context: Context<WorkerHonoEnvironment>,
): Promise<Response> {
  validateStartupConfig(context.env);
  const requestUrl = new URL(context.req.url);
  const organizationId = await resolveCanonicalOrganizationId(requestUrl, context.env);
  if (!organizationId) {
    return context.json(
      {
        code: "not_found",
        message: "Administrator recovery requires a registered canonical hostname.",
        requestId: context.get("requestId"),
      } satisfies ProblemDetails,
      404,
    );
  }
  const authorization = await authorizeAdministratorRecovery(context, requestUrl, organizationId);
  if (authorization instanceof Response) return authorization;
  const request = await readAdministratorRecoveryRequest(context);
  if (request instanceof Response) return request;
  const setup = await ensureAdministratorRecoverySetup(context, organizationId);
  if (setup instanceof Response) return setup;
  try {
    await assertEmailProviderRecipientAvailable(context.env.CONTROL_DB, request.email);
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
        message: "The email suppression list could not be checked.",
        requestId: context.get("requestId"),
      } satisfies ProblemDetails,
      503,
    );
  }
  const identity = await recoverAdministratorIdentity(context, organizationId, request);
  if (identity instanceof Response) return identity;
  const profile = await createAdministratorRecoveryProfile(
    context,
    organizationId,
    authorization.userId,
    request,
    identity,
  );
  if (profile instanceof Response) return profile;
  await context.env.CONTROL_DB.prepare(
    "INSERT INTO platform_audit_events (id, actor_user_id, organization_id, action, target_type, target_id, request_id, change_summary, occurred_at) VALUES (?, ?, ?, 'organization.admin.recovered', 'organization_membership', ?, ?, ?, ?)",
  )
    .bind(
      crypto.randomUUID(),
      authorization.userId,
      organizationId,
      identity.membershipId,
      context.get("requestId"),
      JSON.stringify({
        email: identity.email,
        profileCreated: identity.existingProfileId === null,
        role: "administrator",
      }),
      new Date().toISOString(),
    )
    .run();
  return context.json({
    membershipId: identity.membershipId,
    requestId: context.get("requestId"),
    success: true,
    userId: identity.userId,
  });
}
