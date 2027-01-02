import {
  calculateOnBreakInactiveAt,
  getAssignableVoiceParts,
  lastNameSortKey,
  resolveVoicePartLabel,
} from "@choir/domain";
import {
  organizationProfileRequestSchema,
  organizationRosterConfigurationRequestSchema,
  type OrganizationProfile,
  type OrganizationProfileImportChange,
  type OrganizationProfileImportMode,
  type OrganizationProfileRequest,
} from "@choir/contracts";
import { readAuditionRow, recordAuditionUpdateSideEffects } from "../auditionStore/records";
import {
  recalculateProfileStatuses,
  recordProfileStatusChange,
  readRosterAutomationConfiguration,
} from "../statusAutomationStore";

import { primaryRosterContactSql, rosterContactConflict, saveRosterContact } from "./rosterContact";

import { privateFileIsReferenced } from "./files";

import {
  profileIdSchema,
  profileCreateSchema,
  profileUpdateSchema,
  profileImportSchema,
  memberProfileUpdateSchema,
  profilePhotoOperationSchema,
  type OrganizationProfileRow,
  profileResult,
  organizationIdentity,
} from "./storeShared";

const PROFILE_SELECT_COLUMNS = `p.id, (SELECT c.email FROM contacts c WHERE c.id = ${primaryRosterContactSql}) AS email, display_name AS displayName, phone, voice_part AS voicePart,
          global_status AS globalStatus, notes, show_in_directory AS showInDirectory,
          accessible_seating_requested AS accessibleSeatingRequested,
          show_email_in_directory AS showEmailInDirectory,
          show_phone_in_directory AS showPhoneInDirectory,
          do_not_email AS doNotEmail, receive_attendance_reports AS receiveAttendanceReports,
          receive_rsvp_decline_notices AS receiveRsvpDeclineNotices,
          receive_admin_notifications AS receiveAdminNotifications,
          receive_all_communications AS receiveAllCommunications,
          receive_audition_notifications AS receiveAuditionNotifications,
          receive_financial_alerts AS receiveFinancialAlerts,
          receive_rehearsal_reminders AS receiveRehearsalReminders,
          receive_performance_reminders AS receivePerformanceReminders,
          receive_other_event_reminders AS receiveOtherEventReminders,
          is_section_leader AS isSectionLeader, photo_file_id AS photoFileId,
         last_bounce_at AS lastBounceAt, bounce_reason AS bounceReason,
         provider_email_suppressed AS providerEmailSuppressed,
         status_is_manual AS statusIsManual, status_changed_at AS statusChangedAt,
         status_change_reason AS statusChangeReason, hidden,
         created_at AS createdAt, updated_at AS updatedAt`;

export function getProfileIdentity(
  storage: DurableObjectStorage,
  encodedProfileId: string,
): Response {
  const profileId = profileIdSchema.safeParse(decodeURIComponent(encodedProfileId));
  if (!profileId.success) {
    return Response.json({ code: "invalid_profile_id" }, { status: 400 });
  }
  const profile = storage.sql
    .exec<Record<string, SqlStorageValue> & { id: string }>(
      "SELECT id FROM profiles WHERE id = ? LIMIT 1",
      profileId.data,
    )
    .toArray()
    .at(0);
  return profile
    ? Response.json({ exists: true, profileId: profile.id })
    : Response.json({ code: "profile_not_found" }, { status: 404 });
}

export function listProfiles(
  storage: DurableObjectStorage,
  organizationId: string | null,
): Response {
  if (!organizationId || organizationIdentity(storage)?.organizationId !== organizationId) {
    return Response.json({ code: "organization_not_found" }, { status: 404 });
  }
  const configuration = readRosterAutomationConfiguration(storage);
  const timezone = storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly timezone: string }>(
      "SELECT timezone FROM organization_metadata LIMIT 1",
    )
    .one().timezone;
  const profiles = storage.sql
    .exec<OrganizationProfileRow>(
      `SELECT ${PROFILE_SELECT_COLUMNS}
       FROM profiles p ORDER BY display_name COLLATE NOCASE ASC, id ASC LIMIT 500`,
    )
    .toArray()
    .map((profile) => ({
      ...profileResult(
        profile,
        calculateOnBreakInactiveAt({
          enabled: configuration.onBreakTimeoutEnabled,
          isManual: profile.statusIsManual === 1,
          now: new Date(),
          status: profile.globalStatus,
          statusChangedAt: profile.statusChangedAt,
          timeoutDays: configuration.onBreakTimeoutDays,
          timezone,
        }),
      ),
    }));
  return Response.json({ profiles });
}

export function readProfile(storage: DurableObjectStorage, profileId: string) {
  const row = storage.sql
    .exec<OrganizationProfileRow>(
      `SELECT ${PROFILE_SELECT_COLUMNS}
       FROM profiles p WHERE p.id = ? LIMIT 1`,
      profileId,
    )
    .toArray()
    .at(0);
  if (!row) return null;
  const configuration = readRosterAutomationConfiguration(storage);
  const timezone = storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly timezone: string }>(
      "SELECT timezone FROM organization_metadata LIMIT 1",
    )
    .one().timezone;
  return profileResult(
    row,
    calculateOnBreakInactiveAt({
      enabled: configuration.onBreakTimeoutEnabled,
      isManual: row.statusIsManual === 1,
      now: new Date(),
      status: row.globalStatus,
      statusChangedAt: row.statusChangedAt,
      timeoutDays: configuration.onBreakTimeoutDays,
      timezone,
    }),
  );
}

export function readMemberProfile(
  storage: DurableObjectStorage,
  organizationId: string | null,
  rawProfileId: string | null,
): Response {
  const profileId = profileIdSchema.safeParse(rawProfileId);
  if (!organizationId || organizationIdentity(storage)?.organizationId !== organizationId) {
    return Response.json({ code: "organization_not_found" }, { status: 404 });
  }
  if (!profileId.success) {
    return Response.json({ code: "invalid_profile_id" }, { status: 400 });
  }
  const profile = readProfile(storage, profileId.data);
  return profile
    ? Response.json(profile)
    : Response.json({ code: "profile_not_found" }, { status: 404 });
}

export function listDirectoryProfiles(
  storage: DurableObjectStorage,
  organizationId: string | null,
): Response {
  if (!organizationId || organizationIdentity(storage)?.organizationId !== organizationId) {
    return Response.json({ code: "organization_not_found" }, { status: 404 });
  }
  const profiles = storage.sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly displayName: string;
      readonly id: string;
      readonly photoFileId: string | null;
      readonly phone: string;
      readonly showEmailInDirectory: number;
      readonly voicePart: string;
    }>(
      `SELECT id, display_name AS displayName,
         CASE WHEN show_phone_in_directory = 1 THEN phone ELSE '' END AS phone,
         show_email_in_directory AS showEmailInDirectory, voice_part AS voicePart,
         photo_file_id AS photoFileId
       FROM profiles
       WHERE global_status != 'Inactive' AND show_in_directory = 1 AND hidden = 0
       ORDER BY display_name COLLATE NOCASE ASC, id ASC LIMIT 500`,
    )
    .toArray()
    .map((profile) => ({
      lastName: lastNameSortKey(profile.displayName),
      name: profile.displayName.toLowerCase(),
      profile,
    }))
    .sort(
      (left, right) =>
        left.lastName.localeCompare(right.lastName) ||
        left.name.localeCompare(right.name) ||
        left.profile.id.localeCompare(right.profile.id),
    )
    .map(({ profile }) => profile);
  return Response.json({ profiles });
}

function resolveConfiguredVoicePart(
  storage: DurableObjectStorage,
  voicePart: string,
): { valid: true; canonicalLabel: string } | { valid: false; configuredVoiceParts: string[] } {
  const trimmed = voicePart.trim();
  if (trimmed === "") return { valid: true, canonicalLabel: "" };
  try {
    const raw = storage.sql
      .exec<{ readonly configuration: string }>(
        "SELECT roster_configuration_json AS configuration FROM organization_metadata LIMIT 1",
      )
      .one().configuration;
    const configuration: unknown = JSON.parse(raw);
    const parsed = organizationRosterConfigurationRequestSchema.safeParse(configuration);
    if (!parsed.success) return { valid: false, configuredVoiceParts: [] };
    const assignableParts = getAssignableVoiceParts(parsed.data.sections, parsed.data.voiceParts);
    const resolution = resolveVoicePartLabel(trimmed, assignableParts);
    if (resolution.matched) {
      return { valid: true, canonicalLabel: resolution.canonicalLabel };
    }
    return {
      valid: false,
      configuredVoiceParts: assignableParts.map((vp) => vp.label),
    };
  } catch {
    return { valid: false, configuredVoiceParts: [] };
  }
}

function performerLabel(storage: DurableObjectStorage): string {
  try {
    const raw = storage.sql
      .exec<{ readonly configuration: string }>(
        "SELECT roster_configuration_json AS configuration FROM organization_metadata LIMIT 1",
      )
      .one().configuration;
    const parsed = organizationRosterConfigurationRequestSchema.safeParse(
      JSON.parse(raw) as unknown,
    );
    return parsed.success ? parsed.data.performerLabel : "Performer";
  } catch {
    return "Performer";
  }
}

function toSqlBit(value: boolean): number {
  return value ? 1 : 0;
}

function insertProfileRow(
  storage: DurableObjectStorage,
  context: {
    readonly actorUserId: string;
    readonly organizationId: string;
    readonly requestId: string;
  },
  profile: OrganizationProfileRequest,
  profileId: string,
  canonicalVoicePart: string,
  auditAction: "profile.created" | "profile.imported",
  occurredAt: string,
): void {
  storage.sql.exec(
    `INSERT INTO profiles
      (id, display_name, phone, voice_part, global_status, notes, show_in_directory,
       do_not_email, receive_attendance_reports, receive_rsvp_decline_notices,
       receive_admin_notifications, receive_all_communications, receive_audition_notifications, receive_financial_alerts, is_section_leader,
       receive_rehearsal_reminders, receive_performance_reminders,
       receive_other_event_reminders,
       status_is_manual, status_changed_at, status_change_reason, created_at, updated_at, hidden,
       accessible_seating_requested)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    profileId,
    profile.displayName,
    profile.phone,
    canonicalVoicePart,
    profile.globalStatus,
    profile.notes,
    profile.showInDirectory ? 1 : 0,
    profile.doNotEmail ? 1 : 0,
    profile.receiveAttendanceReports ? 1 : 0,
    profile.receiveRsvpDeclineNotices ? 1 : 0,
    profile.receiveAdminNotifications ? 1 : 0,
    toSqlBit(profile.receiveAllCommunications ?? false),
    toSqlBit(profile.receiveAuditionNotifications ?? false),
    profile.receiveFinancialAlerts ? 1 : 0,
    profile.isSectionLeader ? 1 : 0,
    toSqlBit(profile.receiveRehearsalReminders ?? true),
    toSqlBit(profile.receivePerformanceReminders ?? true),
    toSqlBit(profile.receiveOtherEventReminders ?? true),
    profile.statusIsManual ? 1 : 0,
    occurredAt,
    "Initial status",
    occurredAt,
    occurredAt,
    profile.hidden ? 1 : 0,
    toSqlBit(profile.accessibleSeatingRequested === true),
  );
  saveRosterContact(storage, { ...context, profileId }, profile);
  storage.sql.exec(
    `INSERT INTO audit_events
      (id, actor_type, actor_id, action, target_type, target_id,
       request_id, change_summary, occurred_at)
     VALUES (?, 'organization_member', ?, ?, 'profile', ?, ?, ?, ?)`,
    crypto.randomUUID(),
    context.actorUserId,
    auditAction,
    profileId,
    context.requestId,
    JSON.stringify({ displayName: profile.displayName, globalStatus: profile.globalStatus }),
    occurredAt,
  );
}

export async function createProfile(
  storage: DurableObjectStorage,
  request: Request,
): Promise<Response> {
  const parsed = profileCreateSchema.safeParse(await request.json());
  if (!parsed.success) {
    return Response.json({ code: "invalid_profile" }, { status: 400 });
  }
  if (organizationIdentity(storage)?.organizationId !== parsed.data.organizationId) {
    return Response.json({ code: "organization_identity_conflict" }, { status: 409 });
  }
  const occurredAt = new Date().toISOString();
  const profile = parsed.data.profile;
  if (rosterContactConflict(storage, parsed.data.profileId, profile.email)) {
    return Response.json(
      {
        code: "contact_duplicate_email",
        message: "This email belongs to another Contact. Resolve the Contact link before saving.",
      },
      { status: 400 },
    );
  }
  const voicePartResolution = resolveConfiguredVoicePart(storage, profile.voicePart);
  if (!voicePartResolution.valid) {
    return Response.json(
      {
        code: "voice_part_not_configured",
        configuredVoiceParts: voicePartResolution.configuredVoiceParts,
        performerLabel: performerLabel(storage),
        rejectedValue: profile.voicePart,
      },
      { status: 400 },
    );
  }
  const canonicalVoicePart = voicePartResolution.canonicalLabel;
  storage.transactionSync(() => {
    insertProfileRow(
      storage,
      parsed.data,
      profile,
      parsed.data.profileId,
      canonicalVoicePart,
      "profile.created",
      occurredAt,
    );
  });
  recalculateProfileStatuses(
    storage,
    parsed.data.organizationId,
    new Date(occurredAt),
    parsed.data.requestId,
    [parsed.data.profileId],
  );
  return Response.json(readProfile(storage, parsed.data.profileId));
}

export type ConvertAuditionToProfileResult =
  | {
      readonly ok: true;
      readonly profile: OrganizationProfile;
    }
  | {
      readonly ok: false;
      readonly status: 400 | 404 | 409;
      readonly code: string;
      readonly message: string;
      readonly configuredVoiceParts?: readonly string[];
      readonly performerLabel?: string;
      readonly rejectedValue?: string;
    };

export function convertAuditionToProfileInStore(
  storage: DurableObjectStorage,
  input: {
    readonly actorUserId: string;
    readonly auditionId: string;
    readonly organizationId: string;
    readonly profileId: string;
    readonly requestId: string;
    readonly voicePart?: string;
  },
): ConvertAuditionToProfileResult {
  if (organizationIdentity(storage)?.organizationId !== input.organizationId) {
    return {
      code: "organization_identity_conflict",
      message: "The Organization identity does not match this store.",
      ok: false,
      status: 409,
    };
  }
  const occurredAt = new Date().toISOString();
  let errorResult: ConvertAuditionToProfileResult | null = null;
  storage.transactionSync(() => {
    const previous = readAuditionRow(storage, input.auditionId);
    if (!previous) {
      errorResult = {
        code: "audition_not_found",
        message: "The audition was not found.",
        ok: false,
        status: 404,
      };
      return;
    }
    if (previous.status === "completed") {
      errorResult = {
        code: "audition_already_converted",
        message: "This audition has already been converted to an Organization Profile.",
        ok: false,
        status: 409,
      };
      return;
    }
    const email = previous.email.trim();
    if (rosterContactConflict(storage, input.profileId, email || undefined)) {
      errorResult = {
        code: "contact_duplicate_email",
        message: "This email belongs to another Contact. Resolve the Contact link before saving.",
        ok: false,
        status: 409,
      };
      return;
    }
    const rawVoicePart = input.voicePart ?? previous.voicePart ?? "";
    const voicePartResolution = resolveConfiguredVoicePart(storage, rawVoicePart);
    if (!voicePartResolution.valid) {
      errorResult = {
        code: "voice_part_not_configured",
        configuredVoiceParts: voicePartResolution.configuredVoiceParts,
        message: "The voice part is not configured for this Organization.",
        ok: false,
        performerLabel: performerLabel(storage),
        rejectedValue: rawVoicePart,
        status: 409,
      };
      return;
    }
    const profileRequest: OrganizationProfileRequest = organizationProfileRequestSchema.parse({
      displayName: previous.name,
      ...(email ? { email } : {}),
      phone: previous.phone ?? "",
      voicePart: voicePartResolution.canonicalLabel,
    });
    insertProfileRow(
      storage,
      {
        actorUserId: input.actorUserId,
        organizationId: input.organizationId,
        requestId: input.requestId,
      },
      profileRequest,
      input.profileId,
      voicePartResolution.canonicalLabel,
      "profile.created",
      occurredAt,
    );
    storage.sql.exec(
      "UPDATE auditions SET status = 'completed', updated_at = ? WHERE id = ? AND status != 'completed'",
      occurredAt,
      input.auditionId,
    );
    recordAuditionUpdateSideEffects(
      storage,
      input.auditionId,
      { status: "completed" },
      previous,
      { actorUserId: input.actorUserId, requestId: input.requestId },
      occurredAt,
    );
  });
  if (errorResult !== null) return errorResult;
  recalculateProfileStatuses(storage, input.organizationId, new Date(occurredAt), input.requestId, [
    input.profileId,
  ]);
  const created = readProfile(storage, input.profileId);
  if (!created) {
    return {
      code: "service_unavailable",
      message: "The created Organization Profile could not be read.",
      ok: false,
      status: 409,
    };
  }
  return { ok: true, profile: created };
}

interface ExistingProfileImportRow {
  readonly [column: string]: SqlStorageValue;
  readonly displayName: string;
  readonly email: string | null;
  readonly globalStatus: "Active" | "Idle" | "Inactive";
  readonly id: string;
  readonly isSectionLeader: number;
  readonly notes: string;
  readonly phone: string;
  readonly statusIsManual: number;
  readonly voicePart: string;
}

function mergeRosterString(
  existing: string,
  incoming: string,
  mode: OrganizationProfileImportMode,
): string {
  if (mode === "fill_blanks") return existing.trim() ? existing : incoming;
  if (mode === "overwrite_non_blank") return incoming.trim() ? incoming : existing;
  return incoming;
}

interface RosterImportPresentColumns {
  readonly email: boolean;
  readonly notes: boolean;
  readonly phone: boolean;
  readonly sectionLeader: boolean;
  readonly status: boolean;
  readonly voicePart: boolean;
}

interface MergedProfileImportFields {
  readonly changedFields: string[];
  readonly displayName: string;
  readonly email: string | undefined;
  readonly globalStatus: "Active" | "Idle" | "Inactive";
  readonly isSectionLeader: boolean;
  readonly notes: string;
  readonly phone: string;
  readonly voicePart: string;
}

function mergeRosterDisplayName(
  existing: string,
  incoming: string,
  mode: OrganizationProfileImportMode,
): string {
  if (mode === "fill_blanks") return existing.trim() ? existing : incoming;
  return incoming.trim() ? incoming : existing;
}

function mergeRosterVoicePart(
  storage: DurableObjectStorage,
  existing: string,
  incoming: string,
  mode: OrganizationProfileImportMode,
  isPresent: boolean,
): string {
  if (!isPresent) return existing;
  const candidate = mergeRosterString(existing, incoming, mode);
  if (candidate === existing) return existing;
  const resolution = resolveConfiguredVoicePart(storage, candidate);
  return resolution.valid ? resolution.canonicalLabel : existing;
}

function diffProfileFields(
  storage: DurableObjectStorage,
  existing: ExistingProfileImportRow,
  next: Omit<MergedProfileImportFields, "changedFields">,
): string[] {
  const existingEmail = existing.email ?? "";
  const existingLeader = existing.isSectionLeader === 1;
  const checks: readonly [boolean, string][] = [
    [next.displayName !== existing.displayName, "Name"],
    [next.email !== undefined && next.email !== existingEmail, "Email"],
    [next.phone !== existing.phone, "Phone"],
    [next.voicePart !== existing.voicePart, performerLabel(storage)],
    [next.globalStatus !== existing.globalStatus, "Status"],
    [next.notes !== existing.notes, "Notes"],
    [next.isSectionLeader !== existingLeader, "Section Leader"],
  ];
  return checks.filter(([changed]) => changed).map(([, label]) => label);
}

function mergeProfileImportFields(
  storage: DurableObjectStorage,
  existing: ExistingProfileImportRow,
  incoming: OrganizationProfileRequest,
  mode: OrganizationProfileImportMode,
  presentColumns: RosterImportPresentColumns,
): MergedProfileImportFields {
  const existingEmail = existing.email ?? "";
  const existingLeader = existing.isSectionLeader === 1;
  const next = {
    displayName: mergeRosterDisplayName(existing.displayName, incoming.displayName, mode),
    email: presentColumns.email
      ? mergeRosterString(existingEmail, incoming.email ?? "", mode)
      : undefined,
    globalStatus:
      presentColumns.status && mode !== "fill_blanks"
        ? incoming.globalStatus
        : existing.globalStatus,
    isSectionLeader: presentColumns.sectionLeader
      ? mode === "fill_blanks"
        ? existingLeader || incoming.isSectionLeader
        : incoming.isSectionLeader
      : existingLeader,
    notes: presentColumns.notes
      ? mergeRosterString(existing.notes, incoming.notes, mode)
      : existing.notes,
    phone: presentColumns.phone
      ? mergeRosterString(existing.phone, incoming.phone, mode)
      : existing.phone,
    voicePart: mergeRosterVoicePart(
      storage,
      existing.voicePart,
      incoming.voicePart,
      mode,
      presentColumns.voicePart,
    ),
  };
  return { ...next, changedFields: diffProfileFields(storage, existing, next) };
}

function writeImportedProfileUpdate(
  storage: DurableObjectStorage,
  context: {
    readonly actorUserId: string;
    readonly mode: OrganizationProfileImportMode;
    readonly occurredAt: string;
    readonly organizationId: string;
    readonly requestId: string;
  },
  existing: ExistingProfileImportRow,
  profile: OrganizationProfileRequest,
  merged: MergedProfileImportFields,
  emailChanged: boolean,
): void {
  if (merged.globalStatus !== existing.globalStatus) {
    recordProfileStatusChange(storage, {
      actor: {
        actorId: context.actorUserId,
        actorType: "organization_member",
        requestId: context.requestId,
      },
      newStatus: merged.globalStatus,
      occurredAt: context.occurredAt,
      profileId: existing.id,
      reason: "Updated by roster CSV import.",
      triggerId: "",
      triggerType: "manual_status_selection",
    });
  }
  storage.sql.exec(
    `UPDATE profiles
        SET display_name = ?,
            phone = ?,
            voice_part = ?,
            global_status = ?,
            notes = ?,
            is_section_leader = ?,
            updated_at = ?
      WHERE id = ?`,
    merged.displayName,
    merged.phone,
    merged.voicePart,
    merged.globalStatus,
    merged.notes,
    toSqlBit(merged.isSectionLeader),
    context.occurredAt,
    existing.id,
  );
  if (emailChanged) {
    saveRosterContact(
      storage,
      {
        actorUserId: context.actorUserId,
        organizationId: context.organizationId,
        profileId: existing.id,
        requestId: context.requestId,
      },
      { ...profile, displayName: merged.displayName, email: merged.email },
    );
  }
  storage.sql.exec(
    `INSERT INTO audit_events
      (id, actor_type, actor_id, action, target_type, target_id,
       request_id, change_summary, occurred_at)
     VALUES (?, 'organization_member', ?, 'profile.updated', 'profile', ?, ?, ?, ?)`,
    crypto.randomUUID(),
    context.actorUserId,
    existing.id,
    context.requestId,
    JSON.stringify({
      changedFields: merged.changedFields,
      displayName: merged.displayName,
      globalStatus: merged.globalStatus,
      mode: context.mode,
      source: "csv_import",
    }),
    context.occurredAt,
  );
}

function claimEmailOrConflict(
  storage: DurableObjectStorage,
  claimedEmails: Map<string, string>,
  profileId: string,
  email: string | undefined,
): boolean {
  if (!email) return true;
  const normalized = email.trim().toLowerCase();
  const claimedBy = claimedEmails.get(normalized);
  if ((claimedBy && claimedBy !== profileId) || rosterContactConflict(storage, profileId, email)) {
    return false;
  }
  claimedEmails.set(normalized, profileId);
  return true;
}

const DUPLICATE_CONTACT_EMAIL_MESSAGE =
  "Email already belongs to a Contact. Correct the row or explicitly resolve the existing Contact/Profile link.";

function readExistingProfilesForImport(
  storage: DurableObjectStorage,
  ids: readonly string[],
): Map<string, ExistingProfileImportRow> {
  const existing = new Map<string, ExistingProfileImportRow>();
  if (ids.length === 0) return existing;
  for (let offset = 0; offset < ids.length; offset += 80) {
    const chunk = ids.slice(offset, offset + 80);
    const placeholders = chunk.map(() => "?").join(", ");
    const rows = storage.sql
      .exec<ExistingProfileImportRow>(
        `SELECT p.id, (SELECT c.email FROM contacts c WHERE c.id = ${primaryRosterContactSql}) AS email,
                p.display_name AS displayName, p.phone, p.voice_part AS voicePart,
                p.global_status AS globalStatus, p.notes, p.is_section_leader AS isSectionLeader,
                p.status_is_manual AS statusIsManual
         FROM profiles p
         WHERE p.id IN (${placeholders})`,
        ...chunk,
      )
      .toArray();
    for (const row of rows) existing.set(row.id.toLowerCase(), row);
  }
  return existing;
}

export async function importProfiles(
  storage: DurableObjectStorage,
  request: Request,
): Promise<Response> {
  const parsed = profileImportSchema.safeParse(await request.json());
  if (!parsed.success) return Response.json({ code: "invalid_profile_import" }, { status: 400 });
  if (organizationIdentity(storage)?.organizationId !== parsed.data.organizationId) {
    return Response.json({ code: "organization_identity_conflict" }, { status: 409 });
  }
  const invalidProfile = parsed.data.profiles.find(
    ({ profile }) => !resolveConfiguredVoicePart(storage, profile.voicePart).valid,
  );
  if (invalidProfile) {
    const resolution = resolveConfiguredVoicePart(storage, invalidProfile.profile.voicePart);
    return Response.json(
      {
        code: "voice_part_not_configured",
        configuredVoiceParts: resolution.valid ? [] : resolution.configuredVoiceParts,
        performerLabel: performerLabel(storage),
        rejectedValue: invalidProfile.profile.voicePart,
      },
      { status: 400 },
    );
  }

  const { createNew, dryRun, mode } = parsed.data;
  const presentColumns: RosterImportPresentColumns = parsed.data.presentColumns ?? {
    email: true,
    notes: true,
    phone: true,
    sectionLeader: true,
    status: true,
    voicePart: true,
  };
  const requestedIds = [
    ...new Set(
      parsed.data.profiles.flatMap((entry) =>
        entry.existingProfileId ? [entry.existingProfileId.toLowerCase()] : [],
      ),
    ),
  ];
  const existingById = readExistingProfilesForImport(storage, requestedIds);
  const seenExistingIds = new Set<string>();
  const claimedEmails = new Map<string, string>();
  const occurredAt = new Date().toISOString();
  const updateContext = {
    actorUserId: parsed.data.actorUserId,
    mode,
    occurredAt,
    organizationId: parsed.data.organizationId,
    requestId: parsed.data.requestId,
  };

  let created = 0;
  let updated = 0;
  let unchanged = 0;
  let skippedWithoutId = 0;
  let emailsPersisted = 0;
  let phonesPersisted = 0;
  const changes: OrganizationProfileImportChange[] = [];
  const conflicts: { row: number; message: string }[] = [];

  const handleExistingEntry = (
    row: number,
    existingProfileId: string,
    profile: OrganizationProfileRequest,
  ): void => {
    const lookupId = existingProfileId.toLowerCase();
    if (seenExistingIds.has(lookupId)) {
      conflicts.push({ row, message: "Duplicate Profile ID in CSV." });
      return;
    }
    seenExistingIds.add(lookupId);
    const existing = existingById.get(lookupId);
    if (!existing) {
      conflicts.push({ row, message: "Profile ID was not found in this Organization." });
      return;
    }
    const merged = mergeProfileImportFields(storage, existing, profile, mode, presentColumns);
    if (merged.changedFields.length === 0) {
      unchanged += 1;
      return;
    }
    const emailChanged = merged.email !== undefined && merged.email !== (existing.email ?? "");
    if (emailChanged && !claimEmailOrConflict(storage, claimedEmails, existing.id, merged.email)) {
      conflicts.push({ row, message: DUPLICATE_CONTACT_EMAIL_MESSAGE });
      return;
    }
    if (!dryRun) {
      writeImportedProfileUpdate(storage, updateContext, existing, profile, merged, emailChanged);
    }
    changes.push({
      changedFields: merged.changedFields,
      displayName: merged.displayName,
      profileId: existing.id,
      row,
    });
    updated += 1;
    if (emailChanged && merged.email) emailsPersisted += 1;
    if (merged.phone !== existing.phone && merged.phone) phonesPersisted += 1;
  };

  const applyAll = () => {
    for (const [index, entry] of parsed.data.profiles.entries()) {
      const row = entry.row ?? index + 2;
      if (entry.existingProfileId) {
        handleExistingEntry(row, entry.existingProfileId, entry.profile);
        continue;
      }
      if (!createNew) {
        skippedWithoutId += 1;
        continue;
      }
      if (!claimEmailOrConflict(storage, claimedEmails, entry.profileId, entry.profile.email)) {
        conflicts.push({ row, message: DUPLICATE_CONTACT_EMAIL_MESSAGE });
        continue;
      }
      if (!dryRun) {
        persistImportedProfile(storage, parsed.data, entry.profile, entry.profileId, occurredAt);
      }
      created += 1;
      emailsPersisted += Number(Boolean(entry.profile.email));
      phonesPersisted += Number(Boolean(entry.profile.phone));
    }
  };

  if (dryRun) {
    applyAll();
  } else {
    storage.transactionSync(applyAll);
  }

  return Response.json({
    changes,
    conflicts,
    created,
    dryRun,
    emailsPersisted,
    imported: created + updated,
    mode,
    phonesPersisted,
    skipped: conflicts.length + skippedWithoutId,
    unchanged,
    updated,
  });
}

export async function updateProfile(
  storage: DurableObjectStorage,
  request: Request,
): Promise<Response> {
  const parsed = profileUpdateSchema.safeParse(await request.json());
  if (!parsed.success) return Response.json({ code: "invalid_profile" }, { status: 400 });
  if (organizationIdentity(storage)?.organizationId !== parsed.data.organizationId) {
    return Response.json({ code: "organization_identity_conflict" }, { status: 409 });
  }
  const existing = storage.sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly globalStatus: "Active" | "Idle" | "Inactive";
      readonly statusChangedAt: string;
      readonly statusIsManual: number;
      readonly voicePart: string;
    }>(
      "SELECT global_status AS globalStatus, status_is_manual AS statusIsManual, status_changed_at AS statusChangedAt, voice_part AS voicePart FROM profiles WHERE id = ? LIMIT 1",
      parsed.data.profileId,
    )
    .toArray()
    .at(0);
  if (!existing) return Response.json({ code: "profile_not_found" }, { status: 404 });
  const occurredAt = new Date().toISOString();
  const profile = parsed.data.profile;
  if (rosterContactConflict(storage, parsed.data.profileId, profile.email)) {
    return Response.json(
      {
        code: "contact_duplicate_email",
        message: "This email belongs to another Contact. Resolve the Contact link before saving.",
      },
      { status: 400 },
    );
  }
  let canonicalVoicePart: string;
  if (profile.voicePart === existing.voicePart) {
    // A preexisting track-only or legacy assignment is preserved when unrelated Profile fields
    // are saved, without losing that value or blocking edits.
    canonicalVoicePart = existing.voicePart;
  } else {
    const voicePartResolution = resolveConfiguredVoicePart(storage, profile.voicePart);
    if (!voicePartResolution.valid) {
      return Response.json(
        {
          code: "voice_part_not_configured",
          configuredVoiceParts: voicePartResolution.configuredVoiceParts,
          performerLabel: performerLabel(storage),
          rejectedValue: profile.voicePart,
        },
        { status: 400 },
      );
    }
    canonicalVoicePart = voicePartResolution.canonicalLabel;
  }
  storage.transactionSync(() => {
    if (profile.globalStatus !== existing.globalStatus) {
      recordProfileStatusChange(storage, {
        actor: {
          actorId: parsed.data.actorUserId,
          actorType: "organization_member",
          requestId: parsed.data.requestId,
        },
        newStatus: profile.globalStatus,
        occurredAt,
        profileId: parsed.data.profileId,
        reason: profile.statusIsManual
          ? "Manual status update."
          : "Manual status selection; Profile Status Automation remains enabled.",
        triggerId: "",
        triggerType: "manual_status_selection",
      });
    }
    // Singer-owned reminder preferences are only overwritten when the caller
    // explicitly provides them, so older payloads and unrelated edits preserve
    // saved values.
    const preferenceUpdates: string[] = [];
    const preferenceBindings: number[] = [];
    if (profile.receiveAllCommunications !== undefined) {
      preferenceUpdates.push("receive_all_communications = ?");
      preferenceBindings.push(toSqlBit(profile.receiveAllCommunications));
    }
    if (profile.receiveAuditionNotifications !== undefined) {
      preferenceUpdates.push("receive_audition_notifications = ?");
      preferenceBindings.push(toSqlBit(profile.receiveAuditionNotifications));
    }
    if (profile.receiveRehearsalReminders !== undefined) {
      preferenceUpdates.push("receive_rehearsal_reminders = ?");
      preferenceBindings.push(toSqlBit(profile.receiveRehearsalReminders));
    }
    if (profile.receivePerformanceReminders !== undefined) {
      preferenceUpdates.push("receive_performance_reminders = ?");
      preferenceBindings.push(toSqlBit(profile.receivePerformanceReminders));
    }
    if (profile.receiveOtherEventReminders !== undefined) {
      preferenceUpdates.push("receive_other_event_reminders = ?");
      preferenceBindings.push(toSqlBit(profile.receiveOtherEventReminders));
    }
    storage.sql.exec(
      `UPDATE profiles SET display_name = ?, phone = ?, voice_part = ?, global_status = ?, status_is_manual = ?,
         notes = ?, show_in_directory = ?, do_not_email = ?, receive_attendance_reports = ?,
         receive_rsvp_decline_notices = ?, receive_admin_notifications = ?,
         receive_financial_alerts = ?, is_section_leader = ?, hidden = ?,
         accessible_seating_requested = COALESCE(?, accessible_seating_requested), updated_at = ?${
           preferenceUpdates.length > 0 ? `, ${preferenceUpdates.join(", ")}` : ""
         } WHERE id = ?`,
      profile.displayName,
      profile.phone,
      canonicalVoicePart,
      profile.globalStatus,
      toSqlBit(profile.statusIsManual),
      profile.notes,
      toSqlBit(profile.showInDirectory),
      toSqlBit(profile.doNotEmail),
      toSqlBit(profile.receiveAttendanceReports),
      toSqlBit(profile.receiveRsvpDeclineNotices),
      toSqlBit(profile.receiveAdminNotifications),
      toSqlBit(profile.receiveFinancialAlerts),
      toSqlBit(profile.isSectionLeader),
      toSqlBit(profile.hidden),
      profile.accessibleSeatingRequested === undefined
        ? null
        : toSqlBit(profile.accessibleSeatingRequested),
      occurredAt,
      ...preferenceBindings,
      parsed.data.profileId,
    );
    if (
      profile.globalStatus === existing.globalStatus &&
      !profile.statusIsManual &&
      existing.statusIsManual === 1 &&
      profile.globalStatus === "Idle"
    ) {
      storage.sql.exec(
        "UPDATE profiles SET status_changed_at = ?, status_change_reason = ?, updated_at = ? WHERE id = ?",
        occurredAt,
        "Automatic management re-enabled; On Break timeout restarted.",
        occurredAt,
        parsed.data.profileId,
      );
    }
    saveRosterContact(storage, parsed.data, profile);
    storage.sql.exec(
      `INSERT INTO audit_events
        (id, actor_type, actor_id, action, target_type, target_id,
         request_id, change_summary, occurred_at)
       VALUES (?, 'organization_member', ?, 'profile.updated', 'profile', ?, ?, ?, ?)`,
      crypto.randomUUID(),
      parsed.data.actorUserId,
      parsed.data.profileId,
      parsed.data.requestId,
      JSON.stringify({ displayName: profile.displayName, globalStatus: profile.globalStatus }),
      occurredAt,
    );
  });
  return Response.json(readProfile(storage, parsed.data.profileId));
}

export async function updateMemberProfile(
  storage: DurableObjectStorage,
  request: Request,
): Promise<Response> {
  const parsed = memberProfileUpdateSchema.safeParse(await request.json());
  if (!parsed.success) return Response.json({ code: "invalid_profile" }, { status: 400 });
  if (organizationIdentity(storage)?.organizationId !== parsed.data.organizationId) {
    return Response.json({ code: "organization_identity_conflict" }, { status: 409 });
  }
  if (!readProfile(storage, parsed.data.profileId)) {
    return Response.json({ code: "profile_not_found" }, { status: 404 });
  }
  const occurredAt = new Date().toISOString();
  // Singer-owned directory and reminder preferences are only overwritten when explicitly
  // provided, so older payloads preserve saved values.
  const selfPreferenceFields = [
    { column: "show_email_in_directory", key: "showEmailInDirectory" },
    { column: "show_phone_in_directory", key: "showPhoneInDirectory" },
    { column: "receive_other_event_reminders", key: "receiveOtherEventReminders" },
    { column: "receive_performance_reminders", key: "receivePerformanceReminders" },
    { column: "receive_rehearsal_reminders", key: "receiveRehearsalReminders" },
  ] as const;
  const selfPreferences: {
    readonly column: string;
    readonly key: string;
    readonly value: boolean;
  }[] = [];
  for (const { column, key } of selfPreferenceFields) {
    const value = parsed.data.profile[key];
    if (value !== undefined) selfPreferences.push({ column, key, value });
  }
  const selfPreferenceSummary: Record<string, boolean> = {};
  for (const { key, value } of selfPreferences) selfPreferenceSummary[key] = value;
  storage.transactionSync(() => {
    storage.sql.exec(
      `UPDATE profiles
       SET display_name = ?, phone = ?, show_in_directory = ?, updated_at = ?${
         selfPreferences.length > 0
           ? `, ${selfPreferences.map(({ column }) => `${column} = ?`).join(", ")}`
           : ""
       }
       WHERE id = ?`,
      parsed.data.profile.displayName,
      parsed.data.profile.phone,
      parsed.data.profile.showInDirectory ? 1 : 0,
      occurredAt,
      ...selfPreferences.map(({ value }) => (value ? 1 : 0)),
      parsed.data.profileId,
    );
    storage.sql.exec(
      `INSERT INTO audit_events
        (id, actor_type, actor_id, action, target_type, target_id,
         request_id, change_summary, occurred_at)
        VALUES (?, 'organization_member', ?, 'profile.self_updated', 'profile', ?, ?, ?, ?)`,
      crypto.randomUUID(),
      parsed.data.actorUserId,
      parsed.data.profileId,
      parsed.data.requestId,
      JSON.stringify({
        displayName: parsed.data.profile.displayName,
        showInDirectory: parsed.data.profile.showInDirectory,
        ...selfPreferenceSummary,
      }),
      occurredAt,
    );
  });
  return Response.json(readProfile(storage, parsed.data.profileId));
}

export async function manageProfilePhoto(
  storage: DurableObjectStorage,
  request: Request,
): Promise<Response> {
  const parsed = profilePhotoOperationSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return Response.json({ code: "invalid_profile_photo_operation" }, { status: 400 });
  const operation = parsed.data;
  if (organizationIdentity(storage)?.organizationId !== operation.organizationId) {
    return Response.json({ code: "organization_identity_conflict" }, { status: 409 });
  }
  const profile = readProfile(storage, operation.profileId);
  if (!profile) return Response.json({ code: "profile_not_found" }, { status: 404 });
  if (operation.action === "attach") {
    const file = storage.sql
      .exec<{
        readonly [column: string]: SqlStorageValue;
        readonly contentType: string;
        readonly sizeBytes: number;
      }>(
        "SELECT content_type AS contentType, size_bytes AS sizeBytes FROM private_files WHERE id = ? AND status = 'ready' LIMIT 1",
        operation.fileId,
      )
      .toArray()
      .at(0);
    if (
      !file ||
      !["image/jpeg", "image/png", "image/webp"].includes(file.contentType) ||
      file.sizeBytes > 5 * 1024 * 1024
    ) {
      return Response.json({ code: "invalid_profile_photo_file" }, { status: 409 });
    }
    if (
      profile.photoFileId !== operation.fileId &&
      privateFileIsReferenced(storage, operation.fileId)
    ) {
      return Response.json({ code: "profile_photo_file_in_use" }, { status: 409 });
    }
  }
  const nextFileId = operation.action === "attach" ? operation.fileId : null;
  const occurredAt = new Date().toISOString();
  storage.transactionSync(() => {
    storage.sql.exec(
      "UPDATE profiles SET photo_file_id = ?, updated_at = ? WHERE id = ?",
      nextFileId,
      occurredAt,
      operation.profileId,
    );
    storage.sql.exec(
      `INSERT INTO audit_events (id, actor_type, actor_id, action, target_type, target_id, request_id, change_summary, occurred_at)
       VALUES (?, 'organization_member', ?, ?, 'profile', ?, ?, ?, ?)`,
      crypto.randomUUID(),
      operation.actorUserId,
      operation.action === "attach" ? "profile.photo_attached" : "profile.photo_removed",
      operation.profileId,
      operation.requestId,
      JSON.stringify({ nextFileId, previousFileId: profile.photoFileId }),
      occurredAt,
    );
  });
  return Response.json({
    previousFileId: profile.photoFileId,
    profile: readProfile(storage, operation.profileId),
  });
}

function persistImportedProfile(
  storage: DurableObjectStorage,
  context: { organizationId: string; actorUserId: string; requestId: string },
  profile: OrganizationProfileRequest,
  profileId: string,
  occurredAt: string,
): void {
  const resolution = resolveConfiguredVoicePart(storage, profile.voicePart);
  const canonicalVoicePart = resolution.valid ? resolution.canonicalLabel : profile.voicePart;
  insertProfileRow(
    storage,
    context,
    profile,
    profileId,
    canonicalVoicePart,
    "profile.imported",
    occurredAt,
  );
}
