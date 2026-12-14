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

it("only accepts site paths and credential-free HTTPS for callout buttons", () => {
  const home = { layout: "overlay", featuredId: null, teaser: "News" };
  const accepts = (href: string, label = "More") =>
    publicWebsiteSettingsRequestSchema.safeParse({ homepage: { ...home, button: { href, label } } })
      .success;
  for (const url of ["/donate", "https://example.test/opera?year=2026#join"])
    expect(accepts(url)).toBe(true);
  for (const url of [
    "",
    "javascript:alert(1)",
    "//evil.test",
    "/\\evil.test",
    "/\t/evil.test",
    "http://example.test",
    "https://user:pass@example.test",
  ])
    expect(accepts(url)).toBe(false);
  expect(accepts("/", " ")).toBe(false);
  expect(
    publicWebsiteSettingsRequestSchema.parse({ homepage: { ...home, button: null } }).homepage
      ?.button,
  ).toBeNull();
});
