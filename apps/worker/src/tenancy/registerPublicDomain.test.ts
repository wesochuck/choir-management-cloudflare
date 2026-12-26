import { describe, expect, it, vi } from "vitest";

import type { Env } from "../env";
import { removePublicDomain } from "./registerPublicDomain";

describe("removePublicDomain (R3 #14)", () => {
  it("propagates Cloudflare provider deletion errors instead of swallowing them", async () => {
    const fetchSpy = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          errors: [{ message: "Cloudflare API unavailable" }],
          success: false,
        }),
        { headers: { "content-type": "application/json" }, status: 503 },
      ),
    );
    vi.stubGlobal("fetch", fetchSpy);

    const batchSpy = vi.fn();
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- test-only partial Env
    const fakeEnv = {
      CLOUDFLARE_API_TOKEN: "token",
      CLOUDFLARE_CUSTOM_HOSTNAMES_ZONE_ID: "zone",
      CONTROL_DB: {
        batch: batchSpy,
        prepare: () => ({
          bind: () => ({
            first: () =>
              Promise.resolve({
                createdAt: "2026-01-01T00:00:00.000Z",
                hostname: "choir.example.org",
                id: "11111111-1111-4111-8111-111111111111",
                kind: "custom_public",
                organizationId: "org-1",
                providerError: null,
                providerHostnameId: "cf-host-1",
                providerSslStatus: "active",
                providerStatus: "active",
                routingVersion: 1,
                status: "active",
                updatedAt: "2026-01-01T00:00:00.000Z",
                validationRecordsJson: "[]",
              }),
          }),
        }),
      },
      CUSTOM_DOMAIN_PROVIDER_MODE: "cloudflare",
    } as unknown as Env;

    try {
      await expect(
        removePublicDomain(fakeEnv, {
          actorUserId: "user-1",
          domainId: "11111111-1111-4111-8111-111111111111",
          organizationId: "org-1",
          requestId: "22222222-2222-4222-8222-222222222222",
        }),
      ).rejects.toThrow("Cloudflare API unavailable");
      expect(batchSpy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
