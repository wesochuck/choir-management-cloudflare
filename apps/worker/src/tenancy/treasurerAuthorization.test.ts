import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it } from "vitest";

import {
  authorizeOrganizationMember,
  type OrganizationAuthDatabase,
} from "./authorizeOrganization";

const migrationDirectory = new URL("../control/migrations/", import.meta.url);
const migrationFiles = readdirSync(migrationDirectory)
  .filter((name) => name.endsWith(".sql"))
  .sort();

function toSqlInputValues(values: readonly unknown[]): SQLInputValue[] {
  return values.map((value) => {
    if (
      value === null ||
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "bigint" ||
      value instanceof Uint8Array
    ) {
      return value;
    }
    throw new TypeError(`Unsupported SQLite test parameter type: ${typeof value}`);
  });
}

function createControlDb() {
  const db = new DatabaseSync(":memory:");
  for (const file of migrationFiles) {
    db.exec(readFileSync(new URL(file, migrationDirectory), "utf8"));
  }
  const adapter: OrganizationAuthDatabase = {
    prepare(query: string) {
      const stmt = db.prepare(query);
      return {
        bind(...values: unknown[]) {
          const bound = toSqlInputValues(values);
          return {
            first<T = Record<string, unknown>>(): Promise<T | null> {
              const row = stmt.get(...bound);
              // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- real SQLite row mirrors caller generic
              return Promise.resolve(row ? ({ ...row } as T) : null);
            },
            run() {
              stmt.run(...bound);
              return Promise.resolve({ success: true });
            },
          };
        },
      };
    },
  };
  return { adapter, db };
}

describe("Treasurer Access authorization (real D1 schema)", () => {
  it("isolates treasurer-only, member+treasurer, box_office, website_editor, member, cross-org, and MFA", async () => {
    const { adapter, db } = createControlDb();
    try {
      db.exec(`
        INSERT INTO organizations (id, name, slug, lifecycle_state, durable_object_key, mfa_required, created_at, updated_at)
          VALUES
            ('org-a', 'Choir A', 'choir-a', 'active', 'org-a', 0, 1, 1),
            ('org-b', 'Choir B', 'choir-b', 'active', 'org-b', 1, 1, 1);
        INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt)
          VALUES
            ('u-treasurer-only', 'T Only', 'to@example.test', 1, 1, 1),
            ('u-member-treasurer', 'M Treas', 'mt@example.test', 1, 1, 1),
            ('u-box', 'Box', 'box@example.test', 1, 1, 1),
            ('u-web', 'Web', 'web@example.test', 1, 1, 1),
            ('u-member', 'Mem', 'mem@example.test', 1, 1, 1),
            ('u-mfa-treasurer', 'MFA Treas', 'mfat@example.test', 1, 1, 1);
        INSERT INTO member (id, organizationId, userId, role, createdAt, profileId, websiteEditor, boxOffice, treasurer)
          VALUES
            ('m-to', 'org-a', 'u-treasurer-only', 'treasurer', 1, NULL, 0, 0, 1),
            ('m-mt', 'org-a', 'u-member-treasurer', 'member', 1, 'p-mt', 0, 0, 1),
            ('m-box', 'org-a', 'u-box', 'box_office', 1, NULL, 0, 1, 0),
            ('m-web', 'org-a', 'u-web', 'website_editor', 1, NULL, 1, 0, 0),
            ('m-mem', 'org-a', 'u-member', 'member', 1, 'p-mem', 0, 0, 0),
            ('m-mfa', 'org-b', 'u-mfa-treasurer', 'treasurer', 1, NULL, 0, 0, 1);
      `);

      // Treasurer-only: allowed on shell, treasurer, box_office_or_treasurer, member_or_treasurer
      const toShell = await authorizeOrganizationMember(
        adapter,
        "org-a",
        "s1",
        "u-treasurer-only",
        {
          scope: "shell",
        },
      );
      expect(toShell.ok && toShell.value.treasurerOnly).toBe(true);

      const toTreas = await authorizeOrganizationMember(
        adapter,
        "org-a",
        "s1",
        "u-treasurer-only",
        {
          scope: "treasurer",
        },
      );
      expect(toTreas.ok && toTreas.value.treasurer).toBe(true);

      const toOrders = await authorizeOrganizationMember(
        adapter,
        "org-a",
        "s1",
        "u-treasurer-only",
        {
          scope: "box_office_or_treasurer",
        },
      );
      expect(toOrders.ok).toBe(true);

      // Treasurer-only: denied on default member routes, box_office, website
      expect(
        (await authorizeOrganizationMember(adapter, "org-a", "s1", "u-treasurer-only")).ok,
      ).toBe(false);
      expect(
        (
          await authorizeOrganizationMember(adapter, "org-a", "s1", "u-treasurer-only", {
            scope: "box_office",
          })
        ).ok,
      ).toBe(false);
      expect(
        (
          await authorizeOrganizationMember(adapter, "org-a", "s1", "u-treasurer-only", {
            scope: "website",
          })
        ).ok,
      ).toBe(false);

      // Member + Treasurer: allowed on default member AND treasurer scopes, NOT box_office
      const mtDefault = await authorizeOrganizationMember(
        adapter,
        "org-a",
        "s1",
        "u-member-treasurer",
      );
      expect(mtDefault.ok && mtDefault.value.treasurer && !mtDefault.value.treasurerOnly).toBe(
        true,
      );
      expect(
        (
          await authorizeOrganizationMember(adapter, "org-a", "s1", "u-member-treasurer", {
            scope: "treasurer",
          })
        ).ok,
      ).toBe(true);
      expect(
        (
          await authorizeOrganizationMember(adapter, "org-a", "s1", "u-member-treasurer", {
            scope: "box_office",
          })
        ).ok,
      ).toBe(false);

      // Box Office, Website Editor, regular Member denied on treasurer scope
      for (const uid of ["u-box", "u-web", "u-member"]) {
        expect(
          (await authorizeOrganizationMember(adapter, "org-a", "s1", uid, { scope: "treasurer" }))
            .ok,
        ).toBe(false);
      }

      // Cross-org isolation: org-a treasurer denied on org-b
      expect(
        (
          await authorizeOrganizationMember(adapter, "org-b", "s1", "u-treasurer-only", {
            scope: "treasurer",
          })
        ).ok,
      ).toBe(false);

      // MFA enforced on org-b
      expect(
        (
          await authorizeOrganizationMember(adapter, "org-b", "s1", "u-mfa-treasurer", {
            scope: "treasurer",
          })
        ).ok,
      ).toBe(false);
    } finally {
      db.close();
    }
  });
});
