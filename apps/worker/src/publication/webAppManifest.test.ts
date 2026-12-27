import { describe, expect, it } from "vitest";

import { buildWebAppManifest, createWebAppManifestResponse } from "./webAppManifest";

describe("buildWebAppManifest", () => {
  it("builds an Organization-branded manifest with /dashboard start_url and slug short_name on canonical hosts", () => {
    const manifest = buildWebAppManifest({
      accentColor: "#225c45",
      orgName: "Fallback Name",
      orgSlug: "lmc",
      publishedName: "Lancaster Men's Chorus",
      routeKind: "canonical",
    });

    expect(manifest.name).toBe("Lancaster Men's Chorus");
    expect(manifest.short_name).toBe("lmc");
    expect(manifest.start_url).toBe("/dashboard");
    expect(manifest.theme_color).toBe("#225c45");
    expect(manifest.display).toBe("standalone");
    expect(manifest.icons.some((icon) => icon.purpose === "maskable")).toBe(true);
  });

  it("uses / as start_url on custom public domains and rejects invalid hex theme colors", () => {
    const manifest = buildWebAppManifest({
      accentColor: "not-a-hex",
      orgName: "Harmonia",
      orgSlug: "harmonia",
      publishedName: "Harmonia",
      routeKind: "custom_public",
    });

    expect(manifest.name).toBe("Harmonia");
    expect(manifest.short_name).toBe("harmonia");
    expect(manifest.start_url).toBe("/");
    expect(manifest.theme_color).toBe("#173f5f");
  });

  it("falls back to a derived short_name from the D1 Organization name when slug and published name are absent", () => {
    const manifest = buildWebAppManifest({
      orgName: "Northside Voices",
      orgSlug: "   ",
      publishedName: "   ",
      routeKind: "canonical",
    });

    expect(manifest.name).toBe("Northside Voices");
    expect(manifest.short_name).toBe("Northside");
  });

  it("falls back to default branding when no Organization names are available", () => {
    const manifest = buildWebAppManifest({
      routeKind: "canonical",
    });

    expect(manifest.name).toBe("Choir Management");
    expect(manifest.short_name).toBe("Choir Portal");
    expect(manifest.start_url).toBe("/dashboard");
    expect(manifest.theme_color).toBe("#173f5f");
  });
});

describe("createWebAppManifestResponse", () => {
  it("returns the manifest JSON with proper cache, Vary, content-type, and security headers", async () => {
    const manifest = buildWebAppManifest({
      routeKind: "canonical",
    });

    const response = createWebAppManifestResponse(manifest);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/manifest+json; charset=utf-8");
    expect(response.headers.get("vary")).toBe("Host");
    expect(response.headers.get("cache-control")).toBe("public, max-age=300");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    const parsed = await response.json<{
      name: string;
      short_name: string;
      start_url: string;
      theme_color: string;
    }>();
    expect(parsed.name).toBe("Choir Management");
    expect(parsed.short_name).toBe("Choir Portal");
    expect(parsed.start_url).toBe("/dashboard");
    expect(parsed.theme_color).toBe("#173f5f");
  });

  it("returns an empty body for HEAD requests while preserving headers", async () => {
    const manifest = buildWebAppManifest({
      orgName: "Northside Voices",
      routeKind: "custom_public",
    });

    const response = createWebAppManifestResponse(manifest, "HEAD");

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/manifest+json; charset=utf-8");
    expect(response.headers.get("vary")).toBe("Host");
    expect(await response.text()).toBe("");
  });
});
