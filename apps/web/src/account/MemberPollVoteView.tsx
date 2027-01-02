import type { PublicPollDetailsResponse } from "@choir/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { getPublicPollDetails, submitPublicPollVote } from "../api/public";
import { queryKeys } from "../api/queryKeys";
import { PollForm } from "../public/PublicPollView";

type PollDetails = PublicPollDetailsResponse;

type ViewStatus =
  | { type: "loading" }
  | { type: "no_token" }
  | { type: "not_found"; message?: string }
  | { type: "ready"; details: PollDetails }
  | { type: "submitting"; details: PollDetails }
  | { type: "submit_error"; details: PollDetails; errorMessage: string }
  | { type: "submitted"; details: PollDetails };

function formatExpiry(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
    year: "numeric",
  });
}

function derivePollViewStatus(
  token: string | null,
  pollId: string,
  isError: boolean,
  data: PollDetails | undefined,
): ViewStatus {
  if (!token) return { type: "no_token" };
  if (isError) return { type: "not_found" };
  if (data === undefined) return { type: "loading" };
  if (pollId && data.pollId !== pollId) {
    return { message: "The poll link does not match the requested poll ID.", type: "not_found" };
  }
  return { details: data, type: "ready" };
}

function useMemberPollVoteState({
  enabled,
  pollId,
  search,
}: {
  readonly enabled: boolean;
  readonly pollId: string;
  readonly search: string;
}) {
  const token = useMemo(() => {
    const rawSearch = search ? search : typeof window !== "undefined" ? window.location.search : "";
    return new URLSearchParams(rawSearch).get("token")?.trim() ?? null;
  }, [search]);

  const [submissionState, setSubmissionState] = useState<
    | { readonly type: "ready"; readonly details: PollDetails }
    | { readonly type: "submitting"; readonly details: PollDetails }
    | {
        readonly type: "submit_error";
        readonly details: PollDetails;
        readonly errorMessage: string;
      }
    | { readonly type: "submitted"; readonly details: PollDetails }
    | null
  >(null);

  const pollQuery = useQuery({
    enabled: enabled && Boolean(token),
    queryFn: ({ signal }) => getPublicPollDetails(token ?? "", signal),
    queryKey: [...queryKeys.organization.memberPolls, token ?? ""] as const,
  });

  const status: ViewStatus = useMemo(
    () => submissionState ?? derivePollViewStatus(token, pollId, pollQuery.isError, pollQuery.data),
    [pollId, pollQuery.data, pollQuery.isError, submissionState, token],
  );

  return { pollQuery, setSubmissionState, status, token };
}

export function MemberPollVoteView({
  enabled,
  navigate,
  pollId,
  search,
}: {
  readonly enabled: boolean;
  readonly navigate: (href: string) => void;
  readonly pollId: string;
  readonly search: string;
}) {
  const queryClient = useQueryClient();
  const { pollQuery, setSubmissionState, status, token } = useMemberPollVoteState({
    enabled,
    pollId,
    search,
  });

  const handleRetry = () => {
    if (!token) return;
    setSubmissionState(null);
    void pollQuery.refetch();
  };

  const submitVoteMutation = useMutation({
    mutationFn: ({
      optionIds,
      voteToken,
    }: {
      readonly details: PollDetails;
      readonly optionIds: string[];
      readonly voteToken: string;
    }) => submitPublicPollVote(voteToken, optionIds),
    onError: (err: unknown, variables) => {
      const message =
        err instanceof Error && err.message
          ? err.message
          : "Your vote could not be submitted. Please try again.";
      setSubmissionState({
        details: variables.details,
        errorMessage: message,
        type: "submit_error",
      });
    },
    onMutate: (variables) => {
      setSubmissionState({ details: variables.details, type: "submitting" });
    },
    onSuccess: (_result, variables) => {
      setSubmissionState({
        details: { ...variables.details, responseOptionIds: variables.optionIds },
        type: "submitted",
      });
      void queryClient.invalidateQueries({ queryKey: queryKeys.organization.memberPolls });
    },
  });

  const handleSubmit = (optionIds: string[]) => {
    if (!token || (status.type !== "ready" && status.type !== "submit_error")) {
      return;
    }
    submitVoteMutation.mutate({ details: status.details, optionIds, voteToken: token });
  };

  if (!enabled) return null;

  const currentStatus: ViewStatus = !token ? { type: "no_token" } : status;

  return (
    <section aria-labelledby="member-poll-title" className="account-section">
      <div className="mb-4">
        <button
          className="button button--secondary"
          onClick={() => {
            navigate("/dashboard");
          }}
          type="button"
        >
          ← Back to Dashboard
        </button>
      </div>

      {currentStatus.type === "no_token" ? (
        <div className="card space-y-4">
          <h1 id="member-poll-title">Poll Link Required</h1>
          <p className="notice notice--info" role="status">
            A valid poll link token is required to vote. Please open this poll from your Member
            Dashboard or invitation email.
          </p>
          <div>
            <button
              className="button button--primary"
              onClick={() => {
                navigate("/dashboard");
              }}
              type="button"
            >
              Return to Dashboard
            </button>
          </div>
        </div>
      ) : null}

      {currentStatus.type === "loading" ? (
        <div className="card space-y-4">
          <h1 id="member-poll-title">Loading Poll…</h1>
          <p className="notice notice--info" role="status">
            Loading poll options…
          </p>
        </div>
      ) : null}

      {currentStatus.type === "not_found" ? (
        <div className="card space-y-4">
          <h1 id="member-poll-title">Link Not Found</h1>
          <p className="notice notice--error" role="alert">
            {currentStatus.message ??
              "This poll link is invalid or expired. Contact an Organization manager for a new link."}
          </p>
          <div className="flex flex-wrap gap-2 mt-4">
            <button className="button button--primary" onClick={handleRetry} type="button">
              Retry
            </button>
            <button
              className="button button--secondary"
              onClick={() => {
                navigate("/dashboard");
              }}
              type="button"
            >
              Return to Dashboard
            </button>
          </div>
        </div>
      ) : null}

      {currentStatus.type === "submitted" ? (
        <div className="card space-y-4">
          <h1 id="member-poll-title">Vote Submitted</h1>
          <p className="notice notice--success" role="status">
            Thank you, {currentStatus.details.profileName}. Your vote has been recorded.
          </p>
          <div className="flex flex-wrap gap-2 mt-4">
            {currentStatus.details.canSubmit ? (
              <button
                className="button button--primary"
                onClick={() => {
                  setSubmissionState({ details: currentStatus.details, type: "ready" });
                }}
                type="button"
              >
                Change Vote
              </button>
            ) : null}
            <button
              className="button button--secondary"
              onClick={() => {
                navigate("/dashboard");
              }}
              type="button"
            >
              Return to Dashboard
            </button>
          </div>
        </div>
      ) : null}

      {currentStatus.type === "ready" ||
      currentStatus.type === "submitting" ||
      currentStatus.type === "submit_error" ? (
        <div className="card space-y-4">
          <h1 id="member-poll-title">{currentStatus.details.title}</h1>
          {currentStatus.details.description ? (
            <p className="whitespace-pre-wrap text-sm">{currentStatus.details.description}</p>
          ) : null}
          {currentStatus.details.expiresAt ? (
            <p className="text-sm text-text-muted">
              Closes {formatExpiry(currentStatus.details.expiresAt)}
            </p>
          ) : null}

          <hr className="my-4" />

          <p>
            Hello <strong>{currentStatus.details.profileName}</strong>, please share your vote.
          </p>

          <PollForm
            backLabel="Return to Dashboard"
            busy={currentStatus.type === "submitting"}
            details={currentStatus.details}
            onBack={() => {
              navigate("/dashboard");
            }}
            onSubmit={handleSubmit}
          />
          {currentStatus.type === "submit_error" ? (
            <p className="notice notice--error" role="alert">
              {currentStatus.errorMessage}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
