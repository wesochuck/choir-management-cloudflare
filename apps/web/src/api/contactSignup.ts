import {
  contactListSignupLinkResponseSchema,
  contactSignupSettingsResponseSchema,
  publicContactSignupInfoResponseSchema,
  publicContactSignupSubmitResponseSchema,
  type ContactListSignupLink,
  type ContactListSignupLinkAction,
  type ContactSignupSettings,
  type PublicContactSignupInfo,
  type PublicContactSignupSubmitResponse,
} from "@choir/contracts";

import { requestJson } from "./client";

export async function getOrganizationContactSignupSettings(
  signal?: AbortSignal,
): Promise<ContactSignupSettings> {
  const result = await requestJson(
    "/api/organization/contacts/signup-settings",
    contactSignupSettingsResponseSchema,
    { signal: signal ?? null },
  );
  return { enabled: result.enabled, updatedAt: result.updatedAt };
}

export async function updateOrganizationContactSignupSettings(
  enabled: boolean,
): Promise<ContactSignupSettings> {
  const result = await requestJson(
    "/api/organization/contacts/signup-settings",
    contactSignupSettingsResponseSchema,
    {
      body: JSON.stringify({ enabled }),
      method: "PATCH",
    },
  );
  return { enabled: result.enabled, updatedAt: result.updatedAt };
}

export async function getOrganizationContactListSignupLink(
  listId: string,
  signal?: AbortSignal,
): Promise<ContactListSignupLink> {
  const result = await requestJson(
    `/api/organization/contact-lists/${encodeURIComponent(listId)}/signup-link`,
    contactListSignupLinkResponseSchema,
    { signal: signal ?? null },
  );
  return {
    enabled: result.enabled,
    listId: result.listId,
    token: result.token,
    updatedAt: result.updatedAt,
  };
}

export async function updateOrganizationContactListSignupLink(
  listId: string,
  action: ContactListSignupLinkAction,
): Promise<ContactListSignupLink> {
  const result = await requestJson(
    `/api/organization/contact-lists/${encodeURIComponent(listId)}/signup-link`,
    contactListSignupLinkResponseSchema,
    {
      body: JSON.stringify({ action }),
      method: "POST",
    },
  );
  return {
    enabled: result.enabled,
    listId: result.listId,
    token: result.token,
    updatedAt: result.updatedAt,
  };
}

export async function getPublicContactSignupInfo(
  token?: string | null,
  signal?: AbortSignal,
): Promise<PublicContactSignupInfo> {
  const query = token ? `?token=${encodeURIComponent(token)}` : "";
  const result = await requestJson(
    `/api/public/contacts/signup${query}`,
    publicContactSignupInfoResponseSchema,
    { signal: signal ?? null },
  );
  return {
    enabled: result.enabled,
    kind: result.kind,
    listDescription: result.listDescription,
    listName: result.listName,
    organizationName: result.organizationName,
  };
}

export async function submitPublicContactSignup(input: {
  readonly email: string;
  readonly firstName?: string | undefined;
  readonly lastName?: string | undefined;
  readonly token?: string | undefined;
}): Promise<PublicContactSignupSubmitResponse> {
  return requestJson("/api/public/contacts/signup", publicContactSignupSubmitResponseSchema, {
    body: JSON.stringify(input),
    method: "POST",
  });
}
