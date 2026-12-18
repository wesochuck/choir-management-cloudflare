import { describe, expect, it } from "vitest";
import { router } from "./router";

const testEnv = {
  APP_ENV: "staging",
  PRODUCT_BASE_DOMAIN: "staging.musicsite.org",
};

describe("router CORS policy", () => {
  it("reflects exact same-origin CORS headers with Vary: Origin and PATCH allowed", async () => {
    const response = await router.request(
      "https://alpha.staging.musicsite.org/api/unknown",
      {
        headers: { origin: "https://alpha.staging.musicsite.org" },
        method: "OPTIONS",
      },
      testEnv,
    );
    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBe(
      "https://alpha.staging.musicsite.org",
    );
    expect(response.headers.get("access-control-allow-credentials")).toBe("true");
    expect(response.headers.get("access-control-allow-methods")).toContain("PATCH");
    expect(response.headers.get("vary")).toContain("Origin");
  });

  it("denies credentialed CORS for sibling tenant subdomains while keeping Vary: Origin", async () => {
    const preflight = await router.request(
      "https://alpha.staging.musicsite.org/api/unknown",
      {
        headers: { origin: "https://bravo.staging.musicsite.org" },
        method: "OPTIONS",
      },
      testEnv,
    );
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBeNull();
    expect(preflight.headers.get("access-control-allow-credentials")).toBeNull();
    expect(preflight.headers.get("vary")).toContain("Origin");

    const request = await router.request(
      "https://alpha.staging.musicsite.org/api/unknown",
      {
        headers: { origin: "https://bravo.staging.musicsite.org" },
        method: "GET",
      },
      testEnv,
    );
    expect(request.status).toBe(404);
    expect(request.headers.get("access-control-allow-origin")).toBeNull();
    expect(request.headers.get("vary")).toContain("Origin");
  });

  it("omits access-control-allow-origin when Origin is absent while setting Vary: Origin", async () => {
    const response = await router.request(
      "https://alpha.staging.musicsite.org/api/unknown",
      { method: "GET" },
      testEnv,
    );
    expect(response.status).toBe(404);
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
    expect(response.headers.get("vary")).toContain("Origin");
  });
});
