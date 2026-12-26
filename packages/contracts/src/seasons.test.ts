import { describe, expect, it } from "vitest";

import { seasonCreateRequestSchema, seasonUpdateRequestSchema } from "./seasons";

describe("seasonCreateRequestSchema", () => {
  const validSeason = {
    duesAmountCents: 10_000,
    endsAt: "2026-12-01T00:00:00.000Z",
    name: "Fall 2026",
    startsAt: "2026-09-01T00:00:00.000Z",
  };

  it("caps duesAmountCents at 10_000_000", () => {
    expect(
      seasonCreateRequestSchema.safeParse({ ...validSeason, duesAmountCents: 10_000_000 }).success,
    ).toBe(true);
    expect(
      seasonCreateRequestSchema.safeParse({ ...validSeason, duesAmountCents: 10_000_001 }).success,
    ).toBe(false);
    expect(
      seasonUpdateRequestSchema.safeParse({ ...validSeason, duesAmountCents: 10_000_001 }).success,
    ).toBe(false);
  });

  it("requires endsAt to be on or after startsAt", () => {
    expect(
      seasonCreateRequestSchema.safeParse({
        ...validSeason,
        endsAt: validSeason.startsAt,
      }).success,
    ).toBe(true);
    const reversed = seasonCreateRequestSchema.safeParse({
      ...validSeason,
      endsAt: "2026-08-31T23:59:59.000Z",
    });
    expect(reversed.success).toBe(false);
    expect(reversed.error?.issues).toContainEqual(
      expect.objectContaining({
        path: ["endsAt"],
      }),
    );
  });
});
