import { CommunicationRenderLimitError } from "@choir/domain";
import { describe, expect, it } from "vitest";

import { CommunicationRepositoryError } from "../../organization/organizationCommunications";
import { communicationProblem } from "./routeErrors";

describe("routeErrors communicationProblem", () => {
  it("maps typed promotion errors to actionable problem details", () => {
    const overflow = communicationProblem(
      new CommunicationRepositoryError("event_promotion_audience_exceeds_limit", 409),
      "req-1",
      "Fallback message",
    );
    expect(overflow.status).toBe(409);
    expect(overflow.problem).toMatchObject({
      code: "event_promotion_audience_exceeds_limit",
      message:
        "This audience exceeds the 10,000-recipient promotion limit. Narrow the source events or Contact filters.",
      requestId: "req-1",
    });

    const stale = communicationProblem(
      new CommunicationRepositoryError("event_promotion_review_stale", 409),
      "req-2",
      "Fallback message",
    );
    expect(stale.status).toBe(409);
    expect(stale.problem).toMatchObject({
      code: "event_promotion_review_stale",
      message:
        "The audience or message changed after review. Review the recipients again before sending.",
      requestId: "req-2",
    });

    const expired = communicationProblem(
      new CommunicationRepositoryError("event_promotion_review_expired", 409),
      "req-3",
      "Fallback message",
    );
    expect(expired.status).toBe(409);
    expect(expired.problem).toMatchObject({
      code: "event_promotion_review_expired",
      message: "The recipient review has expired. Review the recipients again before sending.",
      requestId: "req-3",
    });

    const conflict = communicationProblem(
      new CommunicationRepositoryError("communication_draft_revision_conflict", 409),
      "req-4",
      "Fallback message",
    );
    expect(conflict.status).toBe(409);
    expect(conflict.problem).toMatchObject({
      code: "communication_draft_revision_conflict",
      message:
        "This draft was modified in another session. Reload the draft to view current changes.",
      requestId: "req-4",
    });
  });

  it("uses the fallback message when the error code is unknown", () => {
    const unknownError = communicationProblem(
      new CommunicationRepositoryError("unknown_code", 400),
      "req-5",
      "Custom fallback message",
    );
    expect(unknownError.status).toBe(400);
    expect(unknownError.problem).toMatchObject({
      code: "unknown_code",
      message: "Custom fallback message",
      requestId: "req-5",
    });
  });

  it("maps CommunicationRenderLimitError to HTTP 400 validation problem details (SEC-01)", () => {
    const result = communicationProblem(
      new CommunicationRenderLimitError("body", 120),
      "req-6",
      "Fallback message",
    );
    expect(result.status).toBe(400);
    expect(result.problem).toEqual({
      code: "communication_render_limit_exceeded",
      message: "Rendered communication body exceeds the maximum length of 120 characters.",
      requestId: "req-6",
    });
  });

  it("maps suppressed test-email repository errors to actionable problem details", () => {
    const notAllowlisted = communicationProblem(
      new CommunicationRepositoryError("test_email_sandbox_recipient_not_allowlisted", 400),
      "req-7",
      "Fallback message",
    );
    expect(notAllowlisted.status).toBe(400);
    expect(notAllowlisted.problem).toEqual({
      code: "test_email_sandbox_recipient_not_allowlisted",
      message: "This test email recipient is not on the sandbox allowlist.",
      requestId: "req-7",
    });

    const suppressed = communicationProblem(
      new CommunicationRepositoryError("test_email_recipient_suppressed", 409),
      "req-8",
      "Fallback message",
    );
    expect(suppressed.status).toBe(409);
    expect(suppressed.problem).toEqual({
      code: "test_email_recipient_suppressed",
      message:
        "This test email recipient is currently suppressed due to a previous bounce or spam complaint.",
      requestId: "req-8",
    });

    const disabled = communicationProblem(
      new CommunicationRepositoryError("test_email_delivery_disabled", 503),
      "req-9",
      "Fallback message",
    );
    expect(disabled.status).toBe(503);
    expect(disabled.problem).toEqual({
      code: "test_email_delivery_disabled",
      message: "Organization email delivery is currently disabled.",
      requestId: "req-9",
    });
  });
});
