import type { PlatformJobDeadLetterSummary, PlatformJobDeadLetterView } from "@choir/contracts";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { AuthApiError } from "../../../api/client";
import {
  dismissPlatformJobDeadLetter,
  listPlatformJobDeadLetters,
  retryPlatformJobDeadLetter,
} from "../../../api/platform";
import { queryKeys } from "../../../api/queryKeys";
import { QueueDeadLetterActionDialog } from "./QueueDeadLetterActionDialog";
import { QueueDeadLetterContent } from "./QueueDeadLetterContent";
import type { DeadLetterActionTarget, DeadLetterState } from "./shared";

async function performQueueAction(target: DeadLetterActionTarget, reason: string) {
  if (target.action === "retry") {
    return retryPlatformJobDeadLetter(target.deadLetter.id, reason);
  }
  return dismissPlatformJobDeadLetter(target.deadLetter.id, reason);
}

export function QueueDeadLetterDirectory() {
  const queryClient = useQueryClient();
  const [view, setView] = useState<PlatformJobDeadLetterView>("open");
  const [actionTarget, setActionTarget] = useState<DeadLetterActionTarget | null>(null);
  const [actionReason, setActionReason] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const deadLettersQuery = useQuery({
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) => listPlatformJobDeadLetters(null, signal, view),
    queryKey: queryKeys.platform.deadLetters({ view }),
  });

  const actionMutation = useMutation({
    mutationFn: ({
      reason,
      target,
    }: {
      readonly reason: string;
      readonly target: DeadLetterActionTarget;
    }) => performQueueAction(target, reason),
    onError: (failure: unknown) => {
      setActionError(
        failure instanceof AuthApiError
          ? failure.message
          : "The queue failure action could not be completed. Refresh and try again.",
      );
    },
    onMutate: () => {
      setActionError(null);
    },
    onSuccess: (result) => {
      if (result.actionStatus === "retry_failed") {
        setActionError("The retry attempt failed. Review the queue failure details and try again.");
      } else {
        setSuccess(
          result.actionStatus === "retry_queued"
            ? "The job was reset and a fresh queue attempt was created."
            : result.actionStatus === "retry_requested"
              ? "A retry was requested for the dead-lettered job."
              : "The dead-letter record was dismissed. The originating job was not deleted.",
        );
      }
      setActionTarget(null);
      setActionReason("");
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["platform", "dead-letters"] }),
        queryClient.invalidateQueries({ queryKey: queryKeys.platform.setupStatus }),
      ]);
    },
  });

  const actionBusy = actionMutation.isPending;

  const deadLetters: DeadLetterState = deadLettersQuery.isPending
    ? { status: "loading" }
    : deadLettersQuery.isError
      ? { status: "error" }
      : {
          deadLetters: deadLettersQuery.data.deadLetters,
          hasMore: deadLettersQuery.data.nextCursor !== null,
          status: "ready",
        };

  function openAction(
    action: DeadLetterActionTarget["action"],
    deadLetter: PlatformJobDeadLetterSummary,
  ): void {
    setActionTarget({ action, deadLetter });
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
    void deadLettersQuery.refetch();
  }

  function changeView(nextView: PlatformJobDeadLetterView): void {
    setView(nextView);
  }

  return (
    <div className="platform-directory" aria-live="polite">
      <h4>Queue dead letters</h4>
      <p>
        These are final queue-failure records, not a second inbox. The original queue message has
        already been acknowledged and its payload is not stored here. Retry creates a fresh attempt
        from the originating record; dismiss only clears this incident from the needs-review list.
      </p>
      <QueueDeadLetterContent
        deadLetters={deadLetters}
        onRefresh={refresh}
        onViewChange={changeView}
        openAction={openAction}
        success={success}
        setSuccess={setSuccess}
        view={view}
      />
      <QueueDeadLetterActionDialog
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
