import { failure, success, type DomainResult } from "@choir/domain";
import { z } from "zod";

import type { Env } from "../env";

const organizationRouteSchema = z.object({
  organizationId: z.string().min(1),
  routeKind: z.enum(["canonical", "custom_public"]),
  routingVersion: z.number().int().positive(),
});

export type OrganizationRoute = z.infer<typeof organizationRouteSchema>;

function normalizeHostname(hostname: string): string {
  return hostname.trim().toLowerCase().replace(/\.$/, "");
}

export async function resolveOrganization(
  requestUrl: URL,
  env: Env,
): Promise<DomainResult<OrganizationRoute>> {
  const hostname = normalizeHostname(requestUrl.hostname);
  if (!hostname || hostname.length > 253) {
    return failure("validation_failed", "The request hostname is invalid.");
  }

  // organization_domains.hostname has a UNIQUE index in D1. Querying the authoritative
  // registry directly avoids paying a KV round-trip followed by a mandatory D1 confirmation
  // on every request, while keeping poisoned KV entries incapable of misrouting tenants.
  const row = await env.CONTROL_DB.prepare(
    `SELECT organization_id AS organizationId, kind AS routeKind,
      routing_version AS routingVersion
     FROM organization_domains
     WHERE hostname = ? AND status = 'active'
     LIMIT 1`,
  )
    .bind(hostname)
    .first<OrganizationRoute>();
  const route = organizationRouteSchema.safeParse(row);
  if (!route.success) {
    return failure("not_found", "No active Organization is configured for this hostname.");
  }

  return success(route.data);
}

const VALID_PUBLIC_HOSTNAME_PATTERN =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

export async function resolveActiveCustomPublicOrigin(
  controlDb: {
    prepare(query: string): {
      bind(...values: readonly unknown[]): {
        first<T>(): Promise<T | null>;
      };
    };
  },
  organizationId: string,
): Promise<string | null> {
  const row = await controlDb
    .prepare(
      `SELECT hostname
       FROM organization_domains
       WHERE organization_id = ? AND kind = 'custom_public' AND status = 'active'
       ORDER BY created_at ASC, id ASC
       LIMIT 1`,
    )
    .bind(organizationId)
    .first<{ readonly hostname: string }>();
  if (!row?.hostname) {
    return null;
  }
  const normalized = normalizeHostname(row.hostname);
  if (!normalized || normalized.length > 253 || !VALID_PUBLIC_HOSTNAME_PATTERN.test(normalized)) {
    return null;
  }
  return `https://${normalized}`;
}
