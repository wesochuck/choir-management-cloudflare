import { expect, it } from "vitest";
import { publicWebsiteSettingsRequestSchema } from "./organization";

it("accepts an explicitly blank or whitespace-only hero headline", () => {
  for (const heroHeadline of ["", " \n "])
    expect(publicWebsiteSettingsRequestSchema.parse({ heroHeadline }).heroHeadline).toBe("");
});
it("keeps the existing default for omitted headlines and the length limit", () => {
  expect(publicWebsiteSettingsRequestSchema.parse({}).heroHeadline).toBe("Welcome to Our Choir");
  expect(
    publicWebsiteSettingsRequestSchema.safeParse({ heroHeadline: "x".repeat(301) }).success,
  ).toBe(false);
});

it("reads legacy sites and rejects invalid homepage preferences", () => {
  expect(publicWebsiteSettingsRequestSchema.parse({}).homepage).toBeUndefined();
  const home = { layout: "photo-below", featuredId: null, teaser: "Coming soon" };
  expect(publicWebsiteSettingsRequestSchema.parse({ homepage: home }).homepage).toEqual(home);
  for (const invalid of [
    { layout: "custom" },
    { featuredId: "elsewhere" },
    { teaser: "x".repeat(241) },
  ]) {
    expect(
      publicWebsiteSettingsRequestSchema.safeParse({ homepage: { ...home, ...invalid } }).success,
    ).toBe(false);
  }
});
