import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { findExpiringDateFixtures } from "./check-date-fixtures.mjs";

describe("findExpiringDateFixtures", () => {
  it("runs against the current repository and returns no expiring date violations", () => {
    const violations = findExpiringDateFixtures();
    expect(violations).toEqual([]);
  });
});

it("requires split ticket specs and checks their deadlines except historic fixtures", () => {
  const root = mkdtempSync(join(tmpdir(), "choir-dates-"));
  try {
    for (const path of [
      "apps/web/src/account/RsvpManagerPage.test.tsx",
      "apps/web/e2e/support/ticketingFixtures.ts",
    ]) {
      mkdirSync(join(root, path, ".."), { recursive: true });
      writeFileSync(join(root, path), "");
    }
    expect(() => findExpiringDateFixtures({ root })).toThrow(/ticketing/);
    const file = "apps/web/e2e/ticketing.example.spec.ts";
    writeFileSync(
      join(root, file),
      'startsAt: "2025-01-01"\nendsAt: "2025-01-02" // historic-fixture',
    );
    expect(findExpiringDateFixtures({ root, now: "2025-02-01" })).toMatchObject([
      { file, line: 1 },
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
