import { describe, expect, it } from "vitest";

import { organizationAuditionSettingsSchema } from "./auditions";

describe("organizationAuditionSettingsSchema", () => {
  const baseSettings = {
    confirmationMessage: "Confirmed",
    defaultPerformanceId: null,
    enabled: true,
    mode: "audition" as const,
  };

  it("rejects duplicate slot start times that represent the same instant with different formatting", () => {
    const result = organizationAuditionSettingsSchema.safeParse({
      ...baseSettings,
      slots: [
        {
          startsAt: "2026-09-01T14:00:00Z",
          endsAt: "2026-09-01T14:30:00Z",
        },
        {
          startsAt: "2026-09-01T14:00:00.000Z",
          endsAt: "2026-09-01T14:45:00.000Z",
        },
      ],
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues).toContainEqual(
      expect.objectContaining({
        message: "Audition slots must have unique start times.",
        path: ["slots", 1, "startsAt"],
      }),
    );
  });

  it("accepts slots with distinct start instants", () => {
    const result = organizationAuditionSettingsSchema.safeParse({
      ...baseSettings,
      slots: [
        {
          startsAt: "2026-09-01T14:00:00Z",
          endsAt: "2026-09-01T14:30:00Z",
        },
        {
          startsAt: "2026-09-01T14:30:00.000Z",
          endsAt: "2026-09-01T15:00:00.000Z",
        },
      ],
    });
    expect(result.success).toBe(true);
  });
});
