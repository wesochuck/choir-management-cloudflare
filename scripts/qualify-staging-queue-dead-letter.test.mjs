import { describe, expect, it } from "vitest";

import {
  deadLetterId,
  ownedFailureRows,
  queueDeadLetterQualificationPlan,
  safeQueueDeadLetterSummary,
} from "./qualify-staging-queue-dead-letter.mjs";

describe("staging queue dead-letter qualification helpers", () => {
  it("plans a bounded, provider-independent failure fixture", () => {
    expect(queueDeadLetterQualificationPlan()).toEqual([
      "sign in and verify the fresh Platform Administrator factor in memory",
      "run canonical-LCC maintenance before taking the dead-letter baseline",
      "snapshot open queue dead letters without printing operational payloads",
      "enqueue one staging-only audition_notification queue dead-letter fixture via the maintenance API",
      "poll for the new Organization-owned audition_notification dead letter with bounded waits (up to five minutes)",
      "dismiss each newly owned dead letter once and prove a repeated dismissal is idempotent",
      "leave no audition or provider-recipient state behind and never invoke queue retry",
    ]);
  });

  it("returns redacted failure evidence", () => {
    const summary = safeQueueDeadLetterSummary({
      cleanupCompleted: true,
      deadLetterCount: 2,
      dismissalCount: 2,
      duplicateDismissalGuarded: true,
      qualificationOwned: true,
      idempotencyKey: "contains operational detail",
    });
    expect(summary).toEqual({
      cleanupCompleted: true,
      deadLetterCount: 2,
      dismissalCount: 2,
      duplicateDismissalGuarded: true,
      qualificationOwned: true,
    });
    expect(JSON.stringify(summary)).not.toContain("operational detail");
  });

  it("uses the baseline snapshot instead of comparing clocks from separate Workers", () => {
    const rows = [
      {
        firstSeenAt: "2026-08-13T12:30:39.672Z",
        id: "new-dead-letter",
        idempotencyKey: "audition-notification:notification-id",
        jobKind: "audition_notification",
        organizationId: "organization-id",
      },
    ];

    expect(ownedFailureRows(rows, new Set(), "organization-id")).toEqual(rows);
    expect(ownedFailureRows(rows, new Set(["new-dead-letter"]), "organization-id")).toEqual([]);
    expect(
      ownedFailureRows(rows, new Set(), "organization-id", "audition-notification:notification-id"),
    ).toEqual(rows);
    expect(
      ownedFailureRows(rows, new Set(), "organization-id", "audition-notification:other-id"),
    ).toEqual([]);
  });

  it("accepts opaque queue dead-letter identifiers returned by the platform API", () => {
    const identifier = "choir-management-jobs-dlq-staging:message-0123456789abcdef";

    expect(deadLetterId(identifier, "dead-letter ID")).toBe(identifier);
    expect(() => deadLetterId("", "dead-letter ID")).toThrow(
      "dead-letter ID must be a non-empty queue dead-letter identifier.",
    );
    expect(() => deadLetterId("x".repeat(513), "dead-letter ID")).toThrow(
      "dead-letter ID must be a non-empty queue dead-letter identifier.",
    );
  });
});
