import { describe, expect, it } from "vitest";

import { emailAddressSchema } from "./primitives";

describe("emailAddressSchema", () => {
  it("accepts valid emails up to 320 characters and rejects longer values", () => {
    expect(emailAddressSchema.safeParse("singer@example.test").success).toBe(true);
    const overLimit = `${"a".repeat(310)}@example.test`;
    expect(overLimit.length).toBeGreaterThan(320);
    expect(emailAddressSchema.safeParse(overLimit).success).toBe(false);
  });
});
