import type { ProblemDetails } from "@choir/contracts";
import { CommunicationRenderLimitError, MusicCsvError } from "@choir/domain";
import { z } from "zod";

import { EmailRecipientSuppressedError } from "../../communications/emailFeedback";
import { CommunicationRepositoryError } from "../../organization/organizationCommunications";
import { MusicRepositoryError } from "../../organization/organizationMusic";

const communicationErrorMessages: Record<string, string> = {
  organization_timezone_unavailable:
    "The Organization timezone could not be loaded. No test email was sent. Try again.",
  test_email_delivery_disabled: "Organization email delivery is currently disabled.",
  test_email_recipient_suppressed:
    "This test email recipient is currently suppressed due to a previous bounce or spam complaint.",
  test_email_sandbox_recipient_not_allowlisted:
    "This test email recipient is not on the sandbox allowlist.",
  communication_draft_revision_conflict:
    "This draft was modified in another session. Reload the draft to view current changes.",
  communication_audience_exceeds_limit:
    "The audience exceeds the 10,000-recipient limit. Narrow the selection before sending.",
  event_promotion_audience_exceeds_limit:
    "This audience exceeds the 10,000-recipient promotion limit. Narrow the source events or Contact filters.",
  event_promotion_draft_required: "Save this promotion draft before sending.",
  event_promotion_initial_exists: "An initial announcement already exists for this performance.",
  event_promotion_not_eligible:
    "This event is not eligible for promotion. The performance must be published, active, upcoming, and ticket sales enabled.",
  event_promotion_parent_not_found:
    "The parent announcement for this follow-up could not be found.",
  event_promotion_review_expired:
    "The recipient review has expired. Review the recipients again before sending.",
  event_promotion_review_required:
    "Review the current recipients before sending this announcement.",
  event_promotion_review_stale:
    "The audience or message changed after review. Review the recipients again before sending.",
  ticket_service_audience_exceeds_limit:
    "This performance has more than 10,000 paid ticket orders, so its complete ticket-holder audience exceeds the message limit. No message was sent.",
};

export function communicationProblem(error: unknown, requestIdValue: string, message: string) {
  console.error(
    JSON.stringify({
      event: "communication_route_error",
      error: error instanceof Error ? error.message : String(error),
      requestId: requestIdValue,
    }),
  );
  if (error instanceof CommunicationRenderLimitError) {
    return {
      problem: {
        code: error.code,
        message: error.message,
        requestId: requestIdValue,
      } satisfies ProblemDetails,
      status: 400 as const,
    };
  }
  const suppression = error instanceof EmailRecipientSuppressedError;
  const repositoryError = error instanceof CommunicationRepositoryError ? error : null;
  const status = suppression ? error.status : repositoryError ? repositoryError.status : 503;
  return {
    problem: {
      code: suppression
        ? error.code
        : repositoryError
          ? repositoryError.code
          : "service_unavailable",
      message: suppression
        ? error.message
        : repositoryError && repositoryError.code in communicationErrorMessages
          ? (communicationErrorMessages[repositoryError.code] ?? message)
          : message,
      requestId: requestIdValue,
    } satisfies ProblemDetails,
    status,
  };
}

export function musicImportProblem(
  error: unknown,
  requestIdValue: string,
): { readonly problem: ProblemDetails; readonly status: 400 | 404 | 409 | 500 | 503 } {
  if (error instanceof MusicRepositoryError) {
    return {
      problem: {
        code: error.code,
        message: "The music catalog import could not be completed.",
        requestId: requestIdValue,
      },
      status: error.status,
    };
  }
  if (error instanceof MusicCsvError) {
    const row = error.row === null ? "" : ` (row ${String(error.row)})`;
    return {
      problem: {
        code: "validation_failed",
        message: `${error.message}${row}`,
        requestId: requestIdValue,
      },
      status: 400,
    };
  }
  if (error instanceof z.ZodError) {
    return {
      problem: {
        code: "validation_failed",
        message: "The music CSV contains invalid values.",
        requestId: requestIdValue,
      },
      status: 400,
    };
  }
  return {
    problem: {
      code: "service_unavailable",
      message: "The music catalog import could not be completed.",
      requestId: requestIdValue,
    },
    status: 503,
  };
}
