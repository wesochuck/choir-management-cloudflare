import { describe, expect, it } from "vitest";
import {
  DOOR_ACCESS_EXPIRY_AFTER_START_SECONDS,
  doorAccessCodePattern,
  doorAccessExpiresAtSeconds,
  doorAccessPathSlug,
  doorAccessSlug,
  isDoorAccessPath,
} from "./doorAccessLinks";

describe("doorAccessLinks", () => {
  it("normalizes performance titles into bounded door slugs", () => {
    expect(doorAccessSlug("Winter Candlelight Concert!")).toBe("winter-candlelight-concert");
    expect(doorAccessSlug("  Café & Chœurs  ")).toBe("cafe-ch-urs");
    expect(doorAccessSlug("🎵")).toBe("performance");
    const longSlug = doorAccessSlug("Annual Holiday Choral Festival Performance ".repeat(5));
    expect(longSlug.length).toBeLessThanOrEqual(48);
    expect(longSlug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  });

  it("extracts valid door paths and rejects invalid ones", () => {
    expect(doorAccessPathSlug("/door/winter-concert")).toBe("winter-concert");
    expect(doorAccessPathSlug("/door/winter-concert/")).toBe("winter-concert");
    expect(isDoorAccessPath("/door/winter-concert")).toBe(true);
    expect(doorAccessPathSlug("/door")).toBeNull();
    expect(doorAccessPathSlug("/door/")).toBeNull();
    expect(doorAccessPathSlug("/door/UpperCase")).toBeNull();
    expect(doorAccessPathSlug(`/door/${"a".repeat(49)}`)).toBeNull();
    expect(doorAccessPathSlug("/door/a/b")).toBeNull();
    expect(isDoorAccessPath("/tickets/winter-concert")).toBe(false);
  });

  it("validates 128-bit base64url door access codes", () => {
    expect(doorAccessCodePattern.test("AAAAAAAAAAAAAAAAAAAAAQ")).toBe(true);
    expect(doorAccessCodePattern.test("short")).toBe(false);
    expect(doorAccessCodePattern.test("AAAAAAAAAAAAAAAAAAAAAB")).toBe(false);
  });

  it("computes expiry 24 hours after performance start", () => {
    const start = "2026-12-20T19:30:00.000Z";
    expect(doorAccessExpiresAtSeconds(start)).toBe(
      Math.floor(Date.parse(start) / 1_000) + DOOR_ACCESS_EXPIRY_AFTER_START_SECONDS,
    );
    expect(() => doorAccessExpiresAtSeconds("not-a-date")).toThrow(RangeError);
  });
});
