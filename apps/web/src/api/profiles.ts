import {
  emailActivityPageResponseSchema,
  memberEmailChangeConfirmationResponseSchema,
  memberEmailChangeResponseSchema,
  memberProfileResponseSchema,
  organizationDirectoryResponseSchema,
  organizationMembershipsResponseSchema,
  organizationProfileResponseSchema,
  organizationProfileArchiveRequestSchema,
  type OrganizationProfileArchiveRequest,
  organizationProfileDeleteResponseSchema,
  organizationProfileDeleteRequestSchema,
  type OrganizationProfileDeleteRequest,
  organizationProfilesResponseSchema,
  organizationProfileImportResponseSchema,
  organizationProfileFolderNumberSchema,
  organizationProfileFolderNumbersResponseSchema,
  organizationProfileActivityResponseSchema,
  organizationProfilePerformanceHistoryResponseSchema,
  organizationProfileStatusHistoryResponseSchema,
  organizationMemberRoleUpdateResponseSchema,
  organizationImpersonationStatusResponseSchema,
  profileReconciliationCandidatesResponseSchema,
  profileReconciliationPreviewResponseSchema,
  profileReconciliationResponseSchema,
  type OrganizationProfileDeleteResponse,
  type ProfileReconciliationCandidatesResponse,
  type ProfileReconciliationPreviewRequest,
  type ProfileReconciliationPreviewResponse,
  type ProfileReconciliationExecuteRequest,
  type ProfileReconciliationResponse,
  type OrganizationInvitationRole,
  type OrganizationMemberRoleUpdateResponse,
  type OrganizationImpersonationStatusResponse,
  type MemberProfile,
  type MemberProfileUpdateRequest,
  type OrganizationDirectoryProfile,
  type OrganizationMembershipsResponse,
  type OrganizationProfile,
  type OrganizationProfileImportMode,
  type OrganizationProfileImportResponse,
  type OrganizationProfileFolderNumber,
  type OrganizationProfileFolderNumberUpdate,
  type OrganizationProfileRequest,
  type EmailActivityCategory,
  type EmailActivityPageResponse,
  type OrganizationProfileActivityResponse,
  type OrganizationProfilePerformanceHistoryResponse,
  type OrganizationProfileStatusHistoryResponse,
} from "@choir/contracts";

import { request } from "./client";

export async function listOrganizationProfiles(
  signal?: AbortSignal,
): Promise<readonly OrganizationProfile[]> {
  const response = await request("/api/organization/profiles", { signal: signal ?? null });
  return organizationProfilesResponseSchema.parse(await response.json()).profiles;
}

export async function listOrganizationMemberships(
  signal?: AbortSignal,
): Promise<OrganizationMembershipsResponse> {
  const response = await request("/api/organization/members", { signal: signal ?? null });
  return organizationMembershipsResponseSchema.parse(await response.json());
}

export async function linkOrganizationMembershipProfile(
  membershipId: string,
  profileId: string,
): Promise<void> {
  await request(`/api/organization/members/${encodeURIComponent(membershipId)}/profile`, {
    body: JSON.stringify({ profileId }),
    method: "PUT",
  });
}

export async function updateOrganizationMemberRole(
  membershipId: string,
  role: OrganizationInvitationRole,
  expectedRole: OrganizationInvitationRole,
): Promise<OrganizationMemberRoleUpdateResponse> {
  const response = await request(
    `/api/organization/members/${encodeURIComponent(membershipId)}/role`,
    {
      body: JSON.stringify({ expectedRole, role }),
      method: "PUT",
    },
  );
  return organizationMemberRoleUpdateResponseSchema.parse(await response.json());
}

export async function createOrganizationProfile(
  profile: OrganizationProfileRequest,
  email?: string,
): Promise<OrganizationProfile> {
  const response = await request("/api/organization/profiles", {
    body: JSON.stringify({ ...profile, ...(email ? { email } : {}) }),
    method: "POST",
  });
  return organizationProfileResponseSchema.parse(await response.json());
}

export async function importOrganizationProfilesCsv(
  csv: string,
  options: {
    readonly createNew?: boolean;
    readonly dryRun?: boolean;
    readonly mode?: OrganizationProfileImportMode;
  } = {},
): Promise<OrganizationProfileImportResponse> {
  const params = new URLSearchParams();
  if (options.mode) params.set("mode", options.mode);
  if (options.createNew !== undefined) params.set("createNew", String(options.createNew));
  if (options.dryRun) params.set("dryRun", "true");
  const query = params.toString();
  const response = await request(`/api/organization/profiles/import${query ? `?${query}` : ""}`, {
    body: csv,
    headers: { "content-type": "text/csv; charset=utf-8" },
    method: "POST",
  });
  return organizationProfileImportResponseSchema.parse(await response.json());
}

export async function updateOrganizationProfile(
  profileId: string,
  profile: OrganizationProfileRequest,
  email?: string,
): Promise<OrganizationProfile> {
  const response = await request(`/api/organization/profiles/${encodeURIComponent(profileId)}`, {
    body: JSON.stringify({ ...profile, ...(email ? { email } : {}) }),
    method: "PUT",
  });
  return organizationProfileResponseSchema.parse(await response.json());
}

export async function archiveOrganizationProfile(
  profileId: string,
  options: OrganizationProfileArchiveRequest = { contacts: "keep" },
): Promise<OrganizationProfile> {
  const { contacts } = organizationProfileArchiveRequestSchema.parse(options);
  const response = await request(
    `/api/organization/profiles/${encodeURIComponent(profileId)}/archive`,
    {
      body: JSON.stringify({ contacts }),
      method: "POST",
    },
  );
  return organizationProfileResponseSchema.parse(await response.json());
}

export async function deleteOrganizationProfile(
  profileId: string,
  options: OrganizationProfileDeleteRequest = { contacts: "keep" },
): Promise<OrganizationProfileDeleteResponse> {
  const { contacts } = organizationProfileDeleteRequestSchema.parse(options);
  const response = await request(
    `/api/organization/profiles/${encodeURIComponent(profileId)}?contacts=${contacts}`,
    {
      method: "DELETE",
    },
  );
  return organizationProfileDeleteResponseSchema.parse(await response.json());
}

export async function getOrganizationProfilePerformanceHistory(
  profileId: string,
  signal?: AbortSignal,
): Promise<OrganizationProfilePerformanceHistoryResponse> {
  const response = await request(
    `/api/organization/profiles/${encodeURIComponent(profileId)}/performance-history`,
    { signal: signal ?? null },
  );
  return organizationProfilePerformanceHistoryResponseSchema.parse(await response.json());
}

export async function getOrganizationProfileStatusHistory(
  profileId: string,
  signal?: AbortSignal,
): Promise<OrganizationProfileStatusHistoryResponse> {
  const response = await request(
    `/api/organization/profiles/${encodeURIComponent(profileId)}/status-history`,
    { signal: signal ?? null },
  );
  return organizationProfileStatusHistoryResponseSchema.parse(await response.json());
}

export async function getOrganizationProfileActivity(
  profileId: string,
  signal?: AbortSignal,
): Promise<OrganizationProfileActivityResponse> {
  const response = await request(
    `/api/organization/profiles/${encodeURIComponent(profileId)}/activity`,
    { signal: signal ?? null },
  );
  return organizationProfileActivityResponseSchema.parse(await response.json());
}

export async function getOrganizationProfileFolderNumbers(
  profileId: string,
  signal?: AbortSignal,
): Promise<readonly OrganizationProfileFolderNumber[]> {
  const response = await request(
    `/api/organization/profiles/${encodeURIComponent(profileId)}/folder-numbers`,
    { signal: signal ?? null },
  );
  return organizationProfileFolderNumbersResponseSchema.parse(await response.json()).folderNumbers;
}

export async function updateOrganizationProfileFolderNumber(
  profileId: string,
  eventId: string,
  folder: OrganizationProfileFolderNumberUpdate,
): Promise<OrganizationProfileFolderNumber> {
  const response = await request(
    `/api/organization/profiles/${encodeURIComponent(profileId)}/folder-numbers/${encodeURIComponent(eventId)}`,
    { body: JSON.stringify(folder), method: "PUT" },
  );
  return organizationProfileFolderNumberSchema.parse(await response.json());
}

export async function getMemberProfile(signal?: AbortSignal): Promise<MemberProfile> {
  const response = await request("/api/singer/profile", { signal: signal ?? null });
  return memberProfileResponseSchema.parse(await response.json());
}

export async function updateMemberProfile(
  profile: MemberProfileUpdateRequest,
): Promise<MemberProfile> {
  const response = await request("/api/singer/profile", {
    body: JSON.stringify(profile),
    method: "PUT",
  });
  return memberProfileResponseSchema.parse(await response.json());
}

export async function requestMemberEmailChange(email: string): Promise<string> {
  const response = await request("/api/singer/profile/email-change", {
    body: JSON.stringify({ email }),
    method: "POST",
  });
  return memberEmailChangeResponseSchema.parse(await response.json()).email;
}

export async function confirmMemberEmailChange(
  token: string,
): Promise<{ readonly email: string; readonly status: "confirmed" }> {
  const response = await request("/api/account/email-change/confirm", {
    body: JSON.stringify({ token }),
    method: "POST",
  });
  const parsed = memberEmailChangeConfirmationResponseSchema.parse(await response.json());
  return { email: parsed.email, status: parsed.status };
}

export async function listOrganizationDirectory(
  signal?: AbortSignal,
): Promise<readonly OrganizationDirectoryProfile[]> {
  const response = await request("/api/singer/directory", { signal: signal ?? null });
  return organizationDirectoryResponseSchema.parse(await response.json()).profiles;
}

export async function setOrganizationProfilePhoto(
  profileId: string,
  fileId: string,
): Promise<void> {
  await request(
    `/api/organization/profiles/${encodeURIComponent(profileId)}/photo/${encodeURIComponent(fileId)}`,
    { method: "PUT" },
  );
}

export async function deleteOrganizationProfilePhoto(profileId: string): Promise<void> {
  await request(`/api/organization/profiles/${encodeURIComponent(profileId)}/photo`, {
    method: "DELETE",
  });
}

export async function getOrganizationImpersonationStatus(
  signal?: AbortSignal,
): Promise<OrganizationImpersonationStatusResponse> {
  const response = await request("/api/organization/impersonation/status", {
    signal: signal ?? null,
  });
  return organizationImpersonationStatusResponseSchema.parse(await response.json());
}

export async function startOrganizationImpersonation(
  profileId: string,
): Promise<OrganizationImpersonationStatusResponse> {
  const response = await request("/api/organization/impersonation", {
    body: JSON.stringify({ profileId }),
    method: "POST",
  });
  return organizationImpersonationStatusResponseSchema.parse(await response.json());
}

export async function stopOrganizationImpersonation(): Promise<OrganizationImpersonationStatusResponse> {
  const response = await request("/api/organization/impersonation/stop", {
    method: "POST",
  });
  return organizationImpersonationStatusResponseSchema.parse(await response.json());
}

export async function getProfileReconciliationCandidates(
  membershipId: string,
  query?: string,
  signal?: AbortSignal,
): Promise<ProfileReconciliationCandidatesResponse> {
  const params = new URLSearchParams();
  params.set("membershipId", membershipId);
  if (query) params.set("q", query);
  const response = await request(
    `/api/organization/profile-reconciliations/candidates?${params.toString()}`,
    {
      signal: signal ?? null,
    },
  );
  return profileReconciliationCandidatesResponseSchema.parse(await response.json());
}

export async function previewProfileReconciliation(
  input: ProfileReconciliationPreviewRequest,
  signal?: AbortSignal,
): Promise<ProfileReconciliationPreviewResponse> {
  const response = await request("/api/organization/profile-reconciliations/preview", {
    body: JSON.stringify(input),
    method: "POST",
    signal: signal ?? null,
  });
  return profileReconciliationPreviewResponseSchema.parse(await response.json());
}

export async function executeProfileReconciliation(
  input: ProfileReconciliationExecuteRequest,
): Promise<ProfileReconciliationResponse> {
  const response = await request("/api/organization/profile-reconciliations", {
    body: JSON.stringify(input),
    method: "POST",
  });
  return profileReconciliationResponseSchema.parse(await response.json());
}

export interface EmailActivityQueryOptions {
  readonly category?: EmailActivityCategory | undefined;
  readonly cursor?: string | null | undefined;
  readonly includeSuppressed?: boolean | undefined;
  readonly limit?: number | undefined;
}

export async function listOrganizationProfileEmails(
  profileId: string,
  options: EmailActivityQueryOptions = {},
  signal?: AbortSignal,
): Promise<EmailActivityPageResponse> {
  const params = new URLSearchParams();
  if (options.category) params.set("category", options.category);
  if (options.includeSuppressed) params.set("includeSuppressed", "true");
  if (options.cursor) params.set("cursor", options.cursor);
  if (options.limit) params.set("limit", String(options.limit));
  const query = params.toString();
  const response = await request(
    `/api/organization/profiles/${encodeURIComponent(profileId)}/emails${query ? `?${query}` : ""}`,
    { signal: signal ?? null },
  );
  return emailActivityPageResponseSchema.parse(await response.json());
}
