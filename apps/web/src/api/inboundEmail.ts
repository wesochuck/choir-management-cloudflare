import {
  inboundEmailAliasDeleteResponseSchema,
  inboundEmailAliasResponseSchema,
  inboundEmailAliasesResponseSchema,
  inboundEmailEventsResponseSchema,
  type InboundEmailAlias,
  type InboundEmailAliasCreateRequest,
  type InboundEmailAliasUpdateRequest,
  type InboundEmailAliasesResponse,
  type InboundEmailEventsResponse,
} from "@choir/contracts";
import { requestJson } from "./client";

export async function listOrganizationInboundEmailAliases(
  eventId?: string | null,
  signal?: AbortSignal,
): Promise<InboundEmailAliasesResponse> {
  const query = eventId ? `?eventId=${encodeURIComponent(eventId)}` : "";
  return requestJson(
    `/api/organization/communications/inbound-aliases${query}`,
    inboundEmailAliasesResponseSchema,
    signal ? { signal } : undefined,
  );
}

export async function createOrganizationInboundEmailAlias(
  input: InboundEmailAliasCreateRequest,
): Promise<InboundEmailAlias> {
  const data = await requestJson(
    "/api/organization/communications/inbound-aliases",
    inboundEmailAliasResponseSchema,
    {
      body: JSON.stringify(input),
      headers: { "content-type": "application/json" },
      method: "POST",
    },
  );
  return data.alias;
}

export async function updateOrganizationInboundEmailAlias(
  aliasId: string,
  input: InboundEmailAliasUpdateRequest,
): Promise<InboundEmailAlias> {
  const data = await requestJson(
    `/api/organization/communications/inbound-aliases/${encodeURIComponent(aliasId)}`,
    inboundEmailAliasResponseSchema,
    {
      body: JSON.stringify(input),
      headers: { "content-type": "application/json" },
      method: "PATCH",
    },
  );
  return data.alias;
}

export async function rotateOrganizationInboundEmailAlias(
  aliasId: string,
): Promise<InboundEmailAlias> {
  const data = await requestJson(
    `/api/organization/communications/inbound-aliases/${encodeURIComponent(aliasId)}/rotate`,
    inboundEmailAliasResponseSchema,
    {
      body: JSON.stringify({}),
      headers: { "content-type": "application/json" },
      method: "POST",
    },
  );
  return data.alias;
}

export async function deleteOrganizationInboundEmailAlias(aliasId: string): Promise<string> {
  const data = await requestJson(
    `/api/organization/communications/inbound-aliases/${encodeURIComponent(aliasId)}`,
    inboundEmailAliasDeleteResponseSchema,
    { method: "DELETE" },
  );
  return data.id;
}

export async function listOrganizationInboundEmailEvents(
  cursor?: string | null,
  signal?: AbortSignal,
): Promise<InboundEmailEventsResponse> {
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
  return requestJson(
    `/api/organization/communications/inbound-aliases/events${query}`,
    inboundEmailEventsResponseSchema,
    signal ? { signal } : undefined,
  );
}
