import { organizationRequest, provisionOrganization, seedAuthUser } from "@choir/testkit";
import { env, exports } from "cloudflare:workers";
import { applyD1Migrations, reset } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, inject, it } from "vitest";

function binding<T>(value: T | undefined, name: string): T {
  if (value === undefined) throw new Error(`The ${name} integration-test binding is missing.`);
  return value;
}

const database = binding(env.CONTROL_DB, "CONTROL_DB");
const stores = binding(env.ORGANIZATION_STORE, "ORGANIZATION_STORE");

interface ManifestPayload {
  readonly display: string;
  readonly icons: readonly { readonly purpose: string; readonly src: string }[];
  readonly name: string;
  readonly short_name: string;
  readonly start_url: string;
  readonly theme_color: string;
}

describe("Web app manifest endpoint", () => {
  beforeEach(async () => {
    await applyD1Migrations(database, [...inject("controlMigrations")]);
    await seedAuthUser(database, "manifest-owner", "manifest.owner@example.test", "Manifest Owner");
    await provisionOrganization(database, stores, {
      id: "organization-manifest-alpha",
      name: "Bayview Chamber Choir",
      role: "admin",
      slug: "bayview",
      userId: "manifest-owner",
    });
  });

  afterEach(async () => {
    await reset();
  });

  it("serves an Organization-branded manifest on active canonical hosts", async () => {
    const response = await exports.default.fetch(
      organizationRequest("bayview.localhost", "/manifest.webmanifest"),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/manifest+json; charset=utf-8");
    expect(response.headers.get("vary")).toBe("Host");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");

    const manifest = await response.json<ManifestPayload>();
    expect(manifest.name).toBe("Bayview Chamber Choir");
    expect(manifest.short_name).toBe("Bayview");
    expect(manifest.start_url).toBe("/dashboard");
    expect(manifest.display).toBe("standalone");
    expect(manifest.icons.some((icon) => icon.purpose === "maskable")).toBe(true);
  });

  it("serves / as start_url on active custom public domains", async () => {
    await database
      .prepare(
        `INSERT INTO organization_domains
         (id, organization_id, hostname, kind, status, routing_version, created_at, updated_at)
         VALUES (?, ?, ?, 'custom_public', 'active', 1, ?, ?)`,
      )
      .bind(
        "domain-custom-bayview",
        "organization-manifest-alpha",
        "bayviewchoir.example.test",
        "2026-08-01T00:00:00.000Z",
        "2026-08-01T00:00:00.000Z",
      )
      .run();

    const response = await exports.default.fetch(
      organizationRequest("bayviewchoir.example.test", "/manifest.webmanifest"),
    );

    expect(response.status).toBe(200);
    const manifest = await response.json<ManifestPayload>();
    expect(manifest.name).toBe("Bayview Chamber Choir");
    expect(manifest.start_url).toBe("/");
  });

  it("falls back to default branding for suspended Organizations and unknown apex hosts", async () => {
    await database
      .prepare(`UPDATE organizations SET lifecycle_state = 'suspended' WHERE id = ?`)
      .bind("organization-manifest-alpha")
      .run();

    const suspendedResponse = await exports.default.fetch(
      organizationRequest("bayview.localhost", "/manifest.webmanifest"),
    );
    expect(suspendedResponse.status).toBe(200);
    const suspendedManifest = await suspendedResponse.json<ManifestPayload>();
    expect(suspendedManifest.name).toBe("Choir Management");
    expect(suspendedManifest.short_name).toBe("Choir Portal");
    expect(suspendedManifest.start_url).toBe("/");

    const apexResponse = await exports.default.fetch(
      organizationRequest("localhost", "/manifest.webmanifest"),
    );
    expect(apexResponse.status).toBe(200);
    const apexManifest = await apexResponse.json<ManifestPayload>();
    expect(apexManifest.name).toBe("Choir Management");
    expect(apexManifest.start_url).toBe("/");
  });

  it("supports HEAD and rejects mutating HTTP methods with 405", async () => {
    const headResponse = await exports.default.fetch(
      organizationRequest("bayview.localhost", "/manifest.webmanifest", undefined, {
        method: "HEAD",
      }),
    );
    expect(headResponse.status).toBe(200);
    expect(headResponse.headers.get("content-type")).toBe(
      "application/manifest+json; charset=utf-8",
    );
    expect(await headResponse.text()).toBe("");

    const postResponse = await exports.default.fetch(
      organizationRequest("bayview.localhost", "/manifest.webmanifest", undefined, {
        method: "POST",
      }),
    );
    expect(postResponse.status).toBe(405);
    expect(postResponse.headers.get("allow")).toBe("GET, HEAD");
    expect(postResponse.headers.get("x-content-type-options")).toBe("nosniff");
  });
});
