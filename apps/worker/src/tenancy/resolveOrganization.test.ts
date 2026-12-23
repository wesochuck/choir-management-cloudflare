import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { toSupportedValue } from "../organization/contactTestkit";
import { resolveActiveCustomPublicOrigin } from "./resolveOrganization";

function createControlDb() {
  const raw = new DatabaseSync(":memory:");
  const directory = new URL("../control/migrations/", import.meta.url);
  for (const file of readdirSync(directory)
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    raw.exec(readFileSync(new URL(file, directory), "utf8"));
  }
  const db = {
    prepare(query: string) {
      return {
        bind(...values: readonly unknown[]) {
          const bound: SQLInputValue[] = values.map(toSupportedValue);
          return {
            first<T>() {
              const row = raw.prepare(query).get(...bound);
              // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Node SQLite test adapter mirrors D1's caller-declared row shape.
              return Promise.resolve((row ?? null) as T | null);
            },
          };
        },
      };
    },
  };
  return {
    close: () => {
      raw.close();
    },
    db,
    raw,
  };
}

function seedOrganization(raw: DatabaseSync, id: string, slug: string): void {
  raw
    .prepare(
      `INSERT INTO organizations (id, name, slug, lifecycle_state, durable_object_key, operational_schema_version, created_at, updated_at)
       VALUES (?, ?, ?, 'active', ?, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
    )
    .run(id, slug, slug, `do-${id}`);
}

function seedDomain(
  raw: DatabaseSync,
  params: {
    readonly id: string;
    readonly organizationId: string;
    readonly hostname: string;
    readonly kind: "canonical" | "custom_public";
    readonly status: "pending" | "active" | "disabled";
  },
): void {
  raw
    .prepare(
      `INSERT INTO organization_domains (id, organization_id, hostname, kind, status, routing_version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
    )
    .run(params.id, params.organizationId, params.hostname, params.kind, params.status);
}

describe("resolveActiveCustomPublicOrigin", () => {
  it("returns normalized https origin for an active custom public hostname", async () => {
    const harness = createControlDb();
    try {
      seedOrganization(harness.raw, "org-1", "org-one");
      seedDomain(harness.raw, {
        id: "d-canon",
        organizationId: "org-1",
        hostname: "org-one.musicsite.org",
        kind: "canonical",
        status: "active",
      });
      seedDomain(harness.raw, {
        id: "d-custom",
        organizationId: "org-1",
        hostname: "WWW.ExampleChoir.org.",
        kind: "custom_public",
        status: "active",
      });
      await expect(resolveActiveCustomPublicOrigin(harness.db, "org-1")).resolves.toBe(
        "https://www.examplechoir.org",
      );
    } finally {
      harness.close();
    }
  });

  it("ignores canonical, pending, disabled, and other-organization domains", async () => {
    const harness = createControlDb();
    try {
      seedOrganization(harness.raw, "org-1", "org-one");
      seedOrganization(harness.raw, "org-2", "org-two");
      seedDomain(harness.raw, {
        id: "d-canon",
        organizationId: "org-1",
        hostname: "org-one.musicsite.org",
        kind: "canonical",
        status: "active",
      });
      seedDomain(harness.raw, {
        id: "d-pending",
        organizationId: "org-1",
        hostname: "pending.examplechoir.org",
        kind: "custom_public",
        status: "pending",
      });
      seedDomain(harness.raw, {
        id: "d-disabled",
        organizationId: "org-1",
        hostname: "disabled.examplechoir.org",
        kind: "custom_public",
        status: "disabled",
      });
      seedDomain(harness.raw, {
        id: "d-other",
        organizationId: "org-2",
        hostname: "other.examplechoir.org",
        kind: "custom_public",
        status: "active",
      });
      await expect(resolveActiveCustomPublicOrigin(harness.db, "org-1")).resolves.toBeNull();
    } finally {
      harness.close();
    }
  });

  it.each(["https://example.org", "example.org/path", "bad host.org", "localhost", ""])(
    "rejects invalid hostname %j",
    async (hostname) => {
      const harness = createControlDb();
      try {
        seedOrganization(harness.raw, "org-1", "org-one");
        seedDomain(harness.raw, {
          id: "d-bad",
          organizationId: "org-1",
          hostname,
          kind: "custom_public",
          status: "active",
        });
        await expect(resolveActiveCustomPublicOrigin(harness.db, "org-1")).resolves.toBeNull();
      } finally {
        harness.close();
      }
    },
  );
});
