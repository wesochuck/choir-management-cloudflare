import type { OrganizationMfaSatisfiedBy } from "@choir/contracts";
import { failure, success, type DomainResult } from "@choir/domain";

type OrganizationRole = "administrator" | "member" | "owner";

export const MEMBER_ACTIVITY_TOUCH_INTERVAL_MS = 15 * 60 * 1_000;

export type OrganizationAuthorizationScope =
  | "box_office"
  | "box_office_or_treasurer"
  | "member_or_box_office"
  | "member_or_treasurer"
  | "shell"
  | "treasurer"
  | "website";

interface BetterAuthMemberRow {
  readonly assertionExpiresAt: number | null;
  readonly boxOffice: number;
  readonly lastActiveAt: number | null;
  readonly mfaRequired: number;
  readonly organizationId: string;
  readonly profileId: string | null;
  readonly role: string;
  readonly sessionAssuranceMethod: string | null;
  readonly treasurer: number;
  readonly userId: string;
  readonly websiteEditor: number;
}

interface OrganizationAuthStatusRow extends BetterAuthMemberRow {
  readonly assertionMethod: string | null;
  readonly hasPasskey: number;
  readonly platformAdminRevokedAt: string | null;
  readonly platformAdminUserId: string | null;
  readonly platformMfaEnrolledAt: string | null;
  readonly platformRecoveryCodesConfirmedAt: string | null;
  readonly sessionExpiresAt: number | null;
  readonly twoFactorEnabled: number | null;
  readonly twoFactorVerified: number | null;
}

export interface OrganizationAuthorizationContext {
  readonly active: boolean;
  readonly boxOffice?: boolean;
  readonly boxOfficeOnly?: boolean;
  readonly mfaRequired: boolean;
  readonly organizationId: string;
  readonly profileId?: string | null;
  readonly profileLinked: boolean;
  readonly role: OrganizationRole;
  readonly treasurer?: boolean;
  readonly treasurerOnly?: boolean;
  readonly userId: string;
  readonly websiteEditor?: boolean;
  readonly websiteOnly?: boolean;
}

export interface OrganizationAuthStatusDetail {
  readonly authorization: OrganizationAuthorizationContext;
  readonly mfaRequired: boolean;
  readonly mfaSatisfied: boolean;
  readonly mfaSatisfiedBy: OrganizationMfaSatisfiedBy;
  readonly mfaVerifiedUntil: number | null;
  readonly platformMfaStatus: {
    readonly activePlatformAdministrator: boolean;
    readonly enrollmentComplete: boolean;
    readonly hasPasskey: boolean;
    readonly twoFactorEnabled: boolean;
  };
  readonly twoFactorEnabled: boolean;
  readonly twoFactorVerified: boolean;
}

export function authorizeOrganization(
  resolvedOrganizationId: string,
  membership: OrganizationAuthorizationContext | null,
): DomainResult<OrganizationAuthorizationContext> {
  if (!membership) {
    return failure("unauthorized", "Sign in is required.");
  }
  if (!membership.active || membership.organizationId !== resolvedOrganizationId) {
    return failure("forbidden", "This Organization Membership cannot access the requested host.");
  }
  return success(membership);
}

function normalizeBetterAuthRole(role: string): OrganizationRole | null {
  switch (role) {
    case "admin":
      return "administrator";
    case "member":
    case "owner":
      return role;
    default:
      return null;
  }
}

function scopedStandaloneRole(
  role: string,
  scope: OrganizationAuthorizationScope | undefined,
): DomainResult<
  Pick<
    OrganizationAuthorizationContext,
    | "boxOffice"
    | "boxOfficeOnly"
    | "role"
    | "treasurer"
    | "treasurerOnly"
    | "websiteEditor"
    | "websiteOnly"
  >
> | null {
  if (role === "website_editor") {
    return scope === "shell" || scope === "website"
      ? success({ role: "member", websiteEditor: true, websiteOnly: true })
      : failure(
          "forbidden",
          "This identity is not an active member of the requested Organization.",
        );
  }
  if (role === "box_office") {
    return scope === "shell" ||
      scope === "box_office" ||
      scope === "box_office_or_treasurer" ||
      scope === "member_or_box_office"
      ? success({ boxOffice: true, boxOfficeOnly: true, role: "member" })
      : failure(
          "forbidden",
          "This identity is not an active member of the requested Organization.",
        );
  }
  if (role === "treasurer") {
    return scope === "shell" ||
      scope === "treasurer" ||
      scope === "box_office_or_treasurer" ||
      scope === "member_or_treasurer"
      ? success({ role: "member", treasurer: true, treasurerOnly: true })
      : failure(
          "forbidden",
          "This identity is not an active member of the requested Organization.",
        );
  }
  return null;
}

function checkMemberScope(
  scope: OrganizationAuthorizationScope | undefined,
  flags: {
    readonly boxOffice: boolean;
    readonly treasurer: boolean;
    readonly websiteEditor: boolean;
  },
): string | null {
  switch (scope) {
    case "website":
      return flags.websiteEditor ? null : "Website Editor access is required.";
    case "box_office":
      return flags.boxOffice ? null : "Box Office access is required.";
    case "treasurer":
      return flags.treasurer ? null : "Treasurer access is required.";
    case "box_office_or_treasurer":
      return flags.boxOffice || flags.treasurer
        ? null
        : "Box Office or Treasurer access is required.";
    default:
      return null;
  }
}

function scopedMemberRole(
  row: BetterAuthMemberRow,
  scope: OrganizationAuthorizationScope | undefined,
): DomainResult<
  Pick<
    OrganizationAuthorizationContext,
    | "boxOffice"
    | "boxOfficeOnly"
    | "role"
    | "treasurer"
    | "treasurerOnly"
    | "websiteEditor"
    | "websiteOnly"
  >
> {
  const standalone = scopedStandaloneRole(row.role, scope);
  if (standalone) return standalone;
  const role = normalizeBetterAuthRole(row.role);
  if (!role)
    return failure(
      "forbidden",
      "This identity is not an active member of the requested Organization.",
    );
  const websiteEditor = row.websiteEditor === 1;
  const boxOffice = row.boxOffice === 1;
  const treasurer = row.treasurer === 1;
  if (role === "member") {
    const scopeError = checkMemberScope(scope, { boxOffice, treasurer, websiteEditor });
    if (scopeError) return failure("forbidden", scopeError);
  }
  return success({
    role,
    ...(websiteEditor ? { websiteEditor: true } : {}),
    ...(boxOffice ? { boxOffice: true } : {}),
    ...(treasurer ? { treasurer: true } : {}),
  });
}

export interface OrganizationAuthDatabase {
  prepare(query: string): {
    bind(...values: unknown[]): {
      first<T = Record<string, unknown>>(): Promise<T | null>;
      run(): Promise<unknown>;
    };
  };
}

async function touchMemberLastActiveIfStale(
  database: OrganizationAuthDatabase,
  row: Pick<BetterAuthMemberRow, "lastActiveAt" | "organizationId" | "userId">,
  nowTime: number,
  options: {
    readonly mfaRequired: boolean;
    readonly mfaSatisfied: boolean;
    readonly recordActivity: boolean | undefined;
    readonly waitUntil: ((promise: Promise<unknown>) => void) | undefined;
  },
): Promise<void> {
  if (options.recordActivity === false) return;
  if (options.mfaRequired && !options.mfaSatisfied) return;
  if (row.lastActiveAt !== null && nowTime - row.lastActiveAt < MEMBER_ACTIVITY_TOUCH_INTERVAL_MS) {
    return;
  }
  const updatePromise = database
    .prepare(
      `UPDATE member
       SET lastActiveAt = ?
       WHERE organizationId = ? AND userId = ?
         AND (lastActiveAt IS NULL OR lastActiveAt < ?)`,
    )
    .bind(nowTime, row.organizationId, row.userId, nowTime - MEMBER_ACTIVITY_TOUCH_INTERVAL_MS + 1)
    .run();
  if (options.waitUntil) {
    // Schedule non-critical activity tracking off the HTTP response path.
    options.waitUntil(
      updatePromise.catch(() => {
        // Activity timestamps are best-effort; do not surface unhandled rejections.
      }),
    );
    return;
  }
  await updatePromise;
}

export async function authorizeOrganizationMember(
  database: OrganizationAuthDatabase,
  resolvedOrganizationId: string,
  sessionId: string | null | undefined,
  userId: string | null | undefined,
  options: {
    readonly enforceMfa?: boolean;
    readonly now?: Date;
    readonly recordActivity?: boolean;
    readonly scope?: OrganizationAuthorizationScope;
    readonly waitUntil?: (promise: Promise<unknown>) => void;
  } = {},
): Promise<DomainResult<OrganizationAuthorizationContext>> {
  if (!sessionId || !userId) {
    return failure("unauthorized", "Sign in is required.");
  }

  const row = await database
    .prepare(
      `SELECT m.boxOffice, m.lastActiveAt, m.organizationId, m.profileId, m.role, m.treasurer, m.userId, m.websiteEditor,
        o.mfa_required AS mfaRequired,
        oma.expires_at AS assertionExpiresAt,
        saa.method AS sessionAssuranceMethod
       FROM member m
       JOIN organizations o ON o.id = m.organizationId
       LEFT JOIN organization_mfa_assertions oma
         ON oma.organization_id = m.organizationId
         AND oma.user_id = m.userId
         AND oma.session_id = ?
       LEFT JOIN session_auth_assurance saa
         ON saa.session_id = ?
         AND saa.user_id = m.userId
       WHERE m.organizationId = ? AND m.userId = ?
       LIMIT 1`,
    )
    .bind(sessionId, sessionId, resolvedOrganizationId, userId)
    .first<BetterAuthMemberRow>();
  if (!row) {
    return failure(
      "forbidden",
      "This identity is not an active member of the requested Organization.",
    );
  }
  const scopedRole = scopedMemberRole(row, options.scope);
  if (!scopedRole.ok) return scopedRole;
  const mfaRequired = row.mfaRequired === 1;
  const nowTime = (options.now ?? new Date()).getTime();
  const mfaSatisfied =
    row.sessionAssuranceMethod === "passkey" ||
    (row.assertionExpiresAt !== null && row.assertionExpiresAt > nowTime);
  if (options.enforceMfa !== false && mfaRequired && !mfaSatisfied) {
    return failure("unauthorized", "A recent Organization MFA verification is required.");
  }

  const result = authorizeOrganization(resolvedOrganizationId, {
    active: true,
    mfaRequired,
    organizationId: row.organizationId,
    profileId: row.profileId,
    profileLinked: Boolean(row.profileId),
    userId: row.userId,
    ...scopedRole.value,
  });

  if (result.ok) {
    await touchMemberLastActiveIfStale(database, row, nowTime, {
      mfaRequired,
      mfaSatisfied,
      recordActivity: options.recordActivity,
      waitUntil: options.waitUntil,
    });
  }

  return result;
}

function resolveAuthStatusMfaSatisfaction(
  row: OrganizationAuthStatusRow,
  nowTime: number,
): {
  readonly mfaSatisfiedBy: OrganizationMfaSatisfiedBy;
  readonly mfaVerifiedUntil: number | null;
} {
  if (row.sessionAssuranceMethod === "passkey") {
    const expiresAt = row.sessionExpiresAt
      ? row.sessionExpiresAt < 10_000_000_000
        ? row.sessionExpiresAt * 1000
        : row.sessionExpiresAt
      : null;
    return { mfaSatisfiedBy: "passkey", mfaVerifiedUntil: expiresAt };
  }
  if (row.assertionExpiresAt && row.assertionExpiresAt > nowTime) {
    return {
      mfaSatisfiedBy: row.assertionMethod === "recovery_code" ? "recovery_code" : "totp",
      mfaVerifiedUntil: row.assertionExpiresAt,
    };
  }
  return { mfaSatisfiedBy: null, mfaVerifiedUntil: null };
}

function resolvePlatformMfaStatus(
  row: OrganizationAuthStatusRow,
  twoFactorEnabled: boolean,
  twoFactorVerified: boolean,
): OrganizationAuthStatusDetail["platformMfaStatus"] {
  const activePlatformAdministrator =
    row.platformAdminUserId !== null && row.platformAdminRevokedAt === null;
  const enrollmentComplete =
    activePlatformAdministrator &&
    row.platformMfaEnrolledAt !== null &&
    row.platformRecoveryCodesConfirmedAt !== null &&
    twoFactorEnabled &&
    twoFactorVerified;
  return {
    activePlatformAdministrator,
    enrollmentComplete,
    hasPasskey: row.hasPasskey === 1,
    twoFactorEnabled: activePlatformAdministrator && twoFactorEnabled && twoFactorVerified,
  };
}

/**
 * Single-query authorization + Organization MFA + Platform Administrator status
 * lookup for `/api/organization/auth-status`. Consolidates what previously took
 * two overlapping multi-table D1 joins plus a separate `/api/platform/mfa/status`
 * round-trip on every workspace load.
 */
export async function authorizeOrganizationAuthStatus(
  database: OrganizationAuthDatabase,
  resolvedOrganizationId: string,
  sessionId: string | null | undefined,
  userId: string | null | undefined,
  options: {
    readonly now?: Date;
    readonly recordActivity?: boolean;
    readonly scope?: OrganizationAuthorizationScope;
    readonly waitUntil?: (promise: Promise<unknown>) => void;
  } = {},
): Promise<DomainResult<OrganizationAuthStatusDetail>> {
  if (!sessionId || !userId) {
    return failure("unauthorized", "Sign in is required.");
  }

  const row = await database
    .prepare(
      `SELECT m.boxOffice, m.lastActiveAt, m.organizationId, m.profileId, m.role, m.treasurer, m.userId, m.websiteEditor,
        o.mfa_required AS mfaRequired,
        u.twoFactorEnabled AS twoFactorEnabled,
        tf.verified AS twoFactorVerified,
        oma.expires_at AS assertionExpiresAt,
        oma.method AS assertionMethod,
        saa.method AS sessionAssuranceMethod,
        s.expiresAt AS sessionExpiresAt,
        pa.user_id AS platformAdminUserId,
        pa.revoked_at AS platformAdminRevokedAt,
        pa.mfa_enrolled_at AS platformMfaEnrolledAt,
        pa.recovery_codes_confirmed_at AS platformRecoveryCodesConfirmedAt,
        EXISTS(SELECT 1 FROM passkey p WHERE p.userId = m.userId) AS hasPasskey
       FROM member m
       JOIN organizations o ON o.id = m.organizationId
       JOIN user u ON u.id = m.userId
       LEFT JOIN twoFactor tf ON tf.userId = m.userId
       LEFT JOIN organization_mfa_assertions oma
         ON oma.organization_id = m.organizationId
         AND oma.user_id = m.userId
         AND oma.session_id = ?
       LEFT JOIN session_auth_assurance saa
         ON saa.session_id = ?
         AND saa.user_id = m.userId
       LEFT JOIN session s
         ON s.id = ?
         AND s.userId = m.userId
       LEFT JOIN platform_administrators pa
         ON pa.user_id = m.userId
       WHERE m.organizationId = ? AND m.userId = ?
       LIMIT 1`,
    )
    .bind(sessionId, sessionId, sessionId, resolvedOrganizationId, userId)
    .first<OrganizationAuthStatusRow>();
  if (!row) {
    return failure(
      "forbidden",
      "This identity is not an active member of the requested Organization.",
    );
  }
  const scopedRole = scopedMemberRole(row, options.scope);
  if (!scopedRole.ok) return scopedRole;

  const nowTime = (options.now ?? new Date()).getTime();
  const { mfaSatisfiedBy, mfaVerifiedUntil } = resolveAuthStatusMfaSatisfaction(row, nowTime);
  const mfaRequired = row.mfaRequired === 1;
  const mfaSatisfied = !mfaRequired || mfaSatisfiedBy !== null;
  const authResult = authorizeOrganization(resolvedOrganizationId, {
    active: true,
    mfaRequired,
    organizationId: row.organizationId,
    profileId: row.profileId,
    profileLinked: Boolean(row.profileId),
    userId: row.userId,
    ...scopedRole.value,
  });
  if (!authResult.ok) return authResult;

  await touchMemberLastActiveIfStale(database, row, nowTime, {
    mfaRequired,
    mfaSatisfied,
    recordActivity: options.recordActivity,
    waitUntil: options.waitUntil,
  });

  const twoFactorEnabled = row.twoFactorEnabled === 1;
  const twoFactorVerified = row.twoFactorVerified === 1;
  return success({
    authorization: authResult.value,
    mfaRequired,
    mfaSatisfied,
    mfaSatisfiedBy,
    mfaVerifiedUntil,
    platformMfaStatus: resolvePlatformMfaStatus(row, twoFactorEnabled, twoFactorVerified),
    twoFactorEnabled,
    twoFactorVerified,
  });
}
