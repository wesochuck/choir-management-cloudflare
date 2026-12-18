import type { PlatformEmailFeedbackView } from "@choir/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { AuthApiError } from "../../../api/client";
import {
  acknowledgePlatformEmailFeedbackDeadLetter,
  acknowledgePlatformEmailProviderEvent,
  listPlatformEmailFeedbackDeadLetters,
  listPlatformEmailProviderEvents,
  retryPlatformEmailFeedbackDeadLetter,
  retryPlatformEmailProviderEvent,
} from "../../../api/platform";
import { queryKeys } from "../../../api/queryKeys";
import { EmailFeedbackActionDialog } from "./EmailFeedbackActionDialog";
import { EmailProviderFeedbackContent } from "./EmailProviderFeedbackContent";
import { type EmailFeedbackActionTarget, type EmailFeedbackState } from "./shared";

async function performEmailFeedbackAction(target: EmailFeedbackActionTarget, reason: string) {
  switch (target.action) {
    case "retry-event":
      return retryPlatformEmailProviderEvent(target.event.eventId, reason);
    case "acknowledge-event":
      return acknowledgePlatformEmailProviderEvent(target.event.eventId, reason);
    case "retry-dead-letter":
      return retryPlatformEmailFeedbackDeadLetter(target.deadLetter.id, reason);
    case "acknowledge-dead-letter":
      return acknowledgePlatformEmailFeedbackDeadLetter(target.deadLetter.id, reason);
    default: {
      const exhaustiveTarget: never = target;
      throw new Error(`Unsupported email feedback action: ${String(exhaustiveTarget)}`);
    }
  }
}

export function EmailProviderFeedbackDirectory() {
  const queryClient = useQueryClient();
  const [view, setView] = useState<PlatformEmailFeedbackView>("open");
  const [actionTarget, setActionTarget] = useState<EmailFeedbackActionTarget | null>(null);
  const [actionReason, setActionReason] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const feedbackQuery = useQuery({
    queryFn: async ({ signal }) => {
      const [events, deadLetters] = await Promise.all([
        listPlatformEmailProviderEvents(null, signal, view),
        listPlatformEmailFeedbackDeadLetters(null, signal, view),
      ]);
      return {
        deadLetters: deadLetters.deadLetters,
        events: events.events,
        hasMoreDeadLetters: deadLetters.nextCursor !== null,
        hasMoreEvents: events.nextCursor !== null,
      };
    },
    queryKey: queryKeys.platform.emailFeedback({ view }),
  });

  const actionMutation = useMutation({
    mutationFn: ({
      reason,
      target,
    }: {
      readonly reason: string;
      readonly target: EmailFeedbackActionTarget;
    }) => performEmailFeedbackAction(target, reason),
    onError: (failure: unknown) => {
      setActionError(
        failure instanceof AuthApiError
          ? failure.message
          : "The provider feedback action could not be completed. Refresh and try again.",
      );
    },
    onMutate: () => {
      setActionError(null);
    },
    onSuccess: (result) => {
      setSuccess(
        result.actionStatus === "retry_requested"
          ? "The normalized provider event was queued for another correlation attempt."
          : result.actionStatus === "retry_unavailable"
            ? "This record cannot be retried. Malformed queue messages are acknowledge-only."
            : "The provider feedback record was acknowledged. Its audit history was retained.",
      );
      setActionTarget(null);
      setActionReason("");
      void queryClient.invalidateQueries({ queryKey: queryKeys.platform.emailFeedback({ view }) });
    },
  });

  const actionBusy = actionMutation.isPending;

  const feedback: EmailFeedbackState = feedbackQuery.isFetching
    ? { status: "loading" }
    : feedbackQuery.isError
      ? { status: "error" }
      : feedbackQuery.data !== undefined
        ? { ...feedbackQuery.data, status: "ready" }
        : { status: "loading" };

  function openAction(target: EmailFeedbackActionTarget): void {
    setActionTarget(target);
    setActionError(null);
    setActionReason("");
  }

  function closeAction(): void {
    if (actionBusy) return;
    setActionTarget(null);
    setActionError(null);
    setActionReason("");
  }

  function submitAction(): Promise<void> {
    if (!actionTarget) return Promise.resolve();
    const reason = actionReason.trim();
    if (reason.length < 3 || reason.length > 500) {
      setActionError("Enter a reason between 3 and 500 characters.");
      return Promise.resolve();
    }
    actionMutation.mutate({ reason, target: actionTarget });
    return Promise.resolve();
  }

  function refresh(): void {
    setSuccess(null);
    void feedbackQuery.refetch();
  }

  function changeView(nextView: PlatformEmailFeedbackView): void {
    setSuccess(null);
    setView(nextView);
  }

  return (
    <div className="platform-directory" aria-live="polite">
      <h4>Email provider feedback</h4>
      <p>
        Cloudflare Email Sending events are normalized and correlated to the originating
        notification. Retry acts on the stored normalized event only; raw provider payloads and
        email bodies are not retained. Queue dead letters below are acknowledge-only when the
        original message was malformed.
      </p>
      <div className="platform-dead-letter-toolbar">
        <label className="field" htmlFor="platform-email-feedback-view">
          <span>Show</span>
          <select
            id="platform-email-feedback-view"
            onChange={(event) => {
              changeView(event.target.value === "all" ? "all" : "open");
            }}
            value={view}
          >
            <option value="open">Needs review</option>
            <option value="all">All records</option>
          </select>
        </label>
        <button
          className="button button--secondary button--control-height"
          disabled={feedback.status === "loading"}
          onClick={refresh}
          type="button"
        >
          {feedback.status === "loading" ? "Refreshing…" : "Refresh"}
        </button>
      </div>
      {success ? (
        <p className="notice notice--success" role="status">
          {success}
        </p>
      ) : null}
      {feedback.status === "loading" ? <p>Loading email feedback…</p> : null}
      {feedback.status === "error" ? (
        <p className="notice notice--error" role="alert">
          Email provider feedback could not be loaded. Refresh and try again.
        </p>
      ) : null}
      {feedback.status === "ready" ? (
        <EmailProviderFeedbackContent feedback={feedback} openAction={openAction} />
      ) : null}
      <EmailFeedbackActionDialog
        actionBusy={actionBusy}
        actionError={actionError}
        actionReason={actionReason}
        actionTarget={actionTarget}
        closeAction={closeAction}
        setActionReason={setActionReason}
        submitAction={submitAction}
      />
    </div>
  );
}
