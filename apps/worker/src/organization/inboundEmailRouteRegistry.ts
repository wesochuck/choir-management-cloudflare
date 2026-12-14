export interface ResolvedInboundAliasRoute {
  readonly aliasId: string;
  readonly canonicalHostname: string | null;
  readonly organizationId: string;
  readonly organizationName: string;
  readonly routingTag: string;
  readonly status: "active" | "disabled";
}

export async function upsertInboundAliasRoute(
  db: D1Database,
  input: {
    readonly aliasId: string;
    readonly organizationId: string;
    readonly routingTag: string;
    readonly status: "active" | "disabled";
  },
): Promise<{ readonly ok: true } | { readonly code: "routing_tag_in_use"; readonly ok: false }> {
  const now = new Date().toISOString();
  const normalizedTag = input.routingTag.trim().toLowerCase();
  try {
    const updated = await db
      .prepare(
        `UPDATE inbound_email_alias_routes
         SET routing_tag = ?, status = ?, updated_at = ?
         WHERE organization_id = ? AND alias_id = ?`,
      )
      .bind(normalizedTag, input.status, now, input.organizationId, input.aliasId)
      .run();
    if (updated.meta.changes > 0) {
      return { ok: true };
    }
    await db
      .prepare(
        `INSERT INTO inbound_email_alias_routes
          (id, organization_id, alias_id, routing_tag, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        crypto.randomUUID(),
        input.organizationId,
        input.aliasId,
        normalizedTag,
        input.status,
        now,
        now,
      )
      .run();
    return { ok: true };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    if (
      message.includes("UNIQUE constraint failed") &&
      message.includes("inbound_email_alias_routes")
    ) {
      return { code: "routing_tag_in_use", ok: false };
    }
    throw error;
  }
}

export async function deleteInboundAliasRoute(
  db: D1Database,
  organizationId: string,
  aliasId: string,
): Promise<void> {
  await db
    .prepare("DELETE FROM inbound_email_alias_routes WHERE organization_id = ? AND alias_id = ?")
    .bind(organizationId, aliasId)
    .run();
}

export async function resolveInboundAliasRouteByTag(
  db: D1Database,
  routingTag: string,
): Promise<ResolvedInboundAliasRoute | null> {
  const normalizedTag = routingTag.trim().toLowerCase();
  const row = await db
    .prepare(
      `SELECT r.organization_id AS organizationId,
              r.alias_id AS aliasId,
              r.routing_tag AS routingTag,
              r.status AS status,
              o.name AS organizationName,
              (SELECT d.hostname FROM organization_domains d
               WHERE d.organization_id = o.id AND d.kind = 'canonical' AND d.status = 'active'
               ORDER BY d.created_at ASC LIMIT 1) AS canonicalHostname
       FROM inbound_email_alias_routes r
       JOIN organizations o ON o.id = r.organization_id
       WHERE r.routing_tag = ?
         AND o.lifecycle_state = 'active'
       LIMIT 1`,
    )
    .bind(normalizedTag)
    .first<ResolvedInboundAliasRoute>();
  return row ?? null;
}
