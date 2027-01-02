import type { PlatformEmailSuppression } from "@choir/contracts";
import { DataTable, Dialog, DialogClose } from "@choir/ui";
import {
  type InfiniteData,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { AuthApiError } from "../api/client";
import {
  listPlatformEmailSuppressions,
  releaseLocalPlatformEmailSuppression,
  releasePlatformEmailSuppression,
} from "../api/platform";
import { queryKeys } from "../api/queryKeys";

type FilterStatus = "active" | "all";
type LocalSuppression = PlatformEmailSuppression["localSuppressions"][number];
type LoadState =
  | { readonly status: "error" }
  | { readonly status: "loading" }
  | {
      readonly rows: readonly PlatformEmailSuppression[];
      readonly status: "ready";
      readonly nextCursor: string | null;
    };

function reasonLabel(reason: PlatformEmailSuppression["reason"]): string {
  switch (reason) {
    case "bounce":
      return "Bounce";
    case "complaint":
      return "Complaint";
    case "provider_rejected":
      return "Provider rejection";
  }
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(new Date(value));
}

type SuppressionsPage = Awaited<ReturnType<typeof listPlatformEmailSuppressions>>;

// eslint-disable-next-line complexity -- PlatformEmailSuppressions coordinates filtering, release dialog, and local release dialog.
export function PlatformEmailSuppressions() {
  const queryClient = useQueryClient();
  const [draftQuery, setDraftQuery] = useState("");
  const [draftStatus, setDraftStatus] = useState<FilterStatus>("active");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<FilterStatus>("active");
  const [releaseTarget, setReleaseTarget] = useState<PlatformEmailSuppression | null>(null);
  const [releaseReason, setReleaseReason] = useState("");
  const [releaseError, setReleaseError] = useState<string | null>(null);
  const [localReleaseTarget, setLocalReleaseTarget] = useState<{
    readonly local: LocalSuppression;
    readonly row: PlatformEmailSuppression;
  } | null>(null);
  const [localReleaseReason, setLocalReleaseReason] = useState("");
  const [localReleaseError, setLocalReleaseError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const queryKey = queryKeys.platform.emailSuppressions({ query, status: statusFilter });
  const suppressionsQuery = useInfiniteQuery<
    SuppressionsPage,
    Error,
    InfiniteData<SuppressionsPage, string | undefined>,
    typeof queryKey,
    string | undefined
  >({
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    initialPageParam: undefined,
    queryFn: ({ pageParam, signal }) =>
      listPlatformEmailSuppressions({
        cursor: pageParam ?? null,
        query,
        signal,
        status: statusFilter,
      }),
    queryKey,
  });

  const state: LoadState = useMemo(() => {
    if (suppressionsQuery.isError && !suppressionsQuery.data) return { status: "error" };
    if (suppressionsQuery.data !== undefined) {
      const pages = suppressionsQuery.data.pages;
      const lastPage = pages[pages.length - 1];
      return {
        nextCursor: lastPage?.nextCursor ?? null,
        rows: pages.flatMap((page) => page.suppressions),
        status: "ready",
      };
    }
    return { status: "loading" };
  }, [suppressionsQuery.data, suppressionsQuery.isError]);

  const loadingMore = suppressionsQuery.isFetchingNextPage;
  const loadMoreError = suppressionsQuery.isFetchNextPageError;

  const releaseMutation = useMutation({
    mutationFn: ({ email, reason }: { readonly email: string; readonly reason: string }) =>
      releasePlatformEmailSuppression(email, reason),
    onError: (error: unknown) => {
      setReleaseError(
        error instanceof AuthApiError
          ? error.message
          : "The suppression could not be released. Refresh and try again.",
      );
    },
    onMutate: () => {
      setReleaseError(null);
    },
    onSuccess: (response) => {
      queryClient.setQueryData<InfiniteData<SuppressionsPage, string | undefined>>(
        queryKey,
        (current) => {
          if (!current) return current;
          return {
            ...current,
            pages: current.pages.map((page) => ({
              ...page,
              suppressions: page.suppressions
                .map((row) =>
                  row.email === response.email
                    ? { ...row, active: false, updatedAt: response.updatedAt }
                    : row,
                )
                .filter((row) => statusFilter !== "active" || row.active),
            })),
          };
        },
      );
      void queryClient.invalidateQueries({ queryKey: ["platform", "email-suppressions"] });
      setSuccess(`Application suppression released for ${response.email}.`);
      setReleaseTarget(null);
      setReleaseReason("");
      setReleaseError(null);
    },
  });

  const localReleaseMutation = useMutation({
    mutationFn: (input: {
      readonly email: string;
      readonly organizationId: string;
      readonly organizationName: string;
      readonly profileId: string;
      readonly reason: string;
    }) =>
      releaseLocalPlatformEmailSuppression({
        email: input.email,
        organizationId: input.organizationId,
        profileId: input.profileId,
        reason: input.reason,
      }),
    onError: (error: unknown) => {
      setLocalReleaseError(
        error instanceof AuthApiError
          ? error.message
          : "The local provider suppression could not be released. Refresh and try again.",
      );
    },
    onMutate: () => {
      setLocalReleaseError(null);
    },
    onSuccess: (response, variables) => {
      queryClient.setQueryData<InfiniteData<SuppressionsPage, string | undefined>>(
        queryKey,
        (current) => {
          if (!current) return current;
          return {
            ...current,
            pages: current.pages.map((page) => ({
              ...page,
              suppressions: page.suppressions.map((row) =>
                row.email === response.email
                  ? {
                      ...row,
                      localSuppressions: row.localSuppressions.map((local) =>
                        local.organizationId === response.organizationId &&
                        local.profileId === response.profileId
                          ? { ...local, active: false, updatedAt: response.updatedAt }
                          : local,
                      ),
                    }
                  : row,
              ),
            })),
          };
        },
      );
      void queryClient.invalidateQueries({ queryKey: ["platform", "email-suppressions"] });
      setSuccess(
        `Local provider suppression released for ${variables.email} in ${variables.organizationName}. Manual or Cloudflare-managed suppression may still block delivery.`,
      );
      setLocalReleaseTarget(null);
      setLocalReleaseReason("");
      setLocalReleaseError(null);
    },
  });

  const releasing = releaseMutation.isPending;
  const localReleasing = localReleaseMutation.isPending;

  async function loadMore(): Promise<void> {
    if (!suppressionsQuery.hasNextPage || suppressionsQuery.isFetchingNextPage) return;
    await suppressionsQuery.fetchNextPage();
  }

  function applyFilters(): void {
    setSuccess(null);
    setQuery(draftQuery.trim());
    setStatusFilter(draftStatus);
  }

  function clearFilters(): void {
    setSuccess(null);
    setDraftQuery("");
    setDraftStatus("active");
    setQuery("");
    setStatusFilter("active");
  }

  function openReleaseDialog(row: PlatformEmailSuppression): void {
    setReleaseTarget(row);
    setReleaseReason("");
    setReleaseError(null);
  }

  function closeReleaseDialog(): void {
    if (releasing) return;
    setReleaseTarget(null);
    setReleaseReason("");
    setReleaseError(null);
  }

  function releaseSuppression(): void {
    if (!releaseTarget || releasing) return;
    const reason = releaseReason.trim();
    if (reason.length < 3) {
      setReleaseError(
        "Enter at least three characters explaining why this address is safe to release.",
      );
      return;
    }
    releaseMutation.mutate({ email: releaseTarget.email, reason });
  }

  function openLocalReleaseDialog(row: PlatformEmailSuppression, local: LocalSuppression): void {
    setLocalReleaseTarget({ local, row });
    setLocalReleaseReason("");
    setLocalReleaseError(null);
  }

  function closeLocalReleaseDialog(): void {
    if (localReleasing) return;
    setLocalReleaseTarget(null);
    setLocalReleaseReason("");
    setLocalReleaseError(null);
  }

  function releaseLocalSuppression(): void {
    if (!localReleaseTarget || localReleasing) return;
    const reason = localReleaseReason.trim();
    if (reason.length < 3) {
      setLocalReleaseError(
        "Enter at least three characters explaining why this local block is safe to release.",
      );
      return;
    }
    localReleaseMutation.mutate({
      email: localReleaseTarget.row.email,
      organizationId: localReleaseTarget.local.organizationId,
      organizationName: localReleaseTarget.local.organizationName,
      profileId: localReleaseTarget.local.profileId,
      reason,
    });
  }

  return (
    <div className="platform-email-suppressions">
      <p className="platform-email-suppressions__intro">
        This is the application-wide suppression list checked before native Cloudflare Email Sending
        requests. The Organization rows below are separate from this global layer, user or manager
        “do not email” choices, and Cloudflare&apos;s provider-managed suppression state.
      </p>
      {success ? (
        <p className="notice notice--success" role="status">
          {success}
        </p>
      ) : null}
      <form
        className="platform-email-suppressions__filters"
        onSubmit={(event) => {
          event.preventDefault();
          applyFilters();
        }}
      >
        <label className="field" htmlFor="platform-suppression-search">
          <span>Search recipient</span>
          <input
            id="platform-suppression-search"
            maxLength={320}
            onChange={(event) => {
              setDraftQuery(event.target.value);
            }}
            placeholder="name@example.com"
            type="search"
            value={draftQuery}
          />
        </label>
        <label className="field" htmlFor="platform-suppression-status">
          <span>Records</span>
          <select
            id="platform-suppression-status"
            onChange={(event) => {
              setDraftStatus(event.target.value === "all" ? "all" : "active");
            }}
            value={draftStatus}
          >
            <option value="active">Active only</option>
            <option value="all">All records</option>
          </select>
        </label>
        <div className="platform-email-suppressions__filter-actions">
          <button className="button button--primary button--control-height" type="submit">
            Apply filters
          </button>
          <button
            className="button button--secondary button--control-height"
            onClick={clearFilters}
            type="button"
          >
            Clear
          </button>
        </div>
      </form>
      {state.status === "loading" ? <p role="status">Loading suppressions…</p> : null}
      {state.status === "error" ? (
        <p className="notice notice--error" role="alert">
          Global email suppressions could not be loaded. Refresh and try again.
        </p>
      ) : null}
      {state.status === "ready" ? (
        <>
          <DataTable
            columns={[
              {
                header: "Recipient",
                id: "email",
                render: (row) => <strong>{row.email}</strong>,
                sortValue: (row) => row.email,
              },
              {
                header: "Status",
                id: "status",
                render: (row) => (
                  <span className="status-pill">{row.active ? "Active" : "Inactive"}</span>
                ),
                sortValue: (row) => row.active,
              },
              {
                header: "Reason",
                id: "reason",
                render: (row) => reasonLabel(row.reason),
                sortValue: (row) => reasonLabel(row.reason),
              },
              {
                header: "Provider detail",
                id: "detail",
                render: (row) => (
                  <span className="platform-email-suppressions__detail">
                    <span>{row.detail || "No additional detail recorded."}</span>
                    <small>Event: {row.sourceEventId}</small>
                    <small>Provider message: {row.providerMessageId}</small>
                    {row.localSuppressions.length > 0 ? (
                      <span>
                        <strong>Organization provider suppressions</strong>
                        {row.localSuppressions.map((local) => (
                          <span key={`${local.organizationId}:${local.profileId}`}>
                            {local.organizationName} · {local.active ? "active" : "released"} ·{" "}
                            {local.active ? (
                              <button
                                className="text-button"
                                onClick={() => {
                                  openLocalReleaseDialog(row, local);
                                }}
                                type="button"
                              >
                                Release local block
                              </button>
                            ) : (
                              "local release recorded"
                            )}
                          </span>
                        ))}
                      </span>
                    ) : null}
                  </span>
                ),
              },
              {
                header: "Updated",
                id: "updated",
                render: (row) => formatDate(row.updatedAt),
                sortValue: (row) => row.updatedAt,
              },
              {
                header: "Actions",
                id: "actions",
                mobileLabel: "Manage",
                render: (row) =>
                  row.active ? (
                    <button
                      className="text-button"
                      onClick={() => {
                        openReleaseDialog(row);
                      }}
                      type="button"
                    >
                      Release block
                    </button>
                  ) : (
                    <span>Released</span>
                  ),
              },
            ]}
            emptyMessage={
              query.length > 0
                ? "No suppressions match this recipient search."
                : "No email suppressions are recorded."
            }
            initialSort={{ columnId: "updated", direction: "desc" }}
            keySelector={(row) => row.email}
            rows={state.rows}
          />
          {loadMoreError ? (
            <p className="notice notice--error" role="alert">
              The next page could not be loaded. Try again.
            </p>
          ) : null}
          {state.nextCursor ? (
            <div className="platform-load-more">
              <button
                className="button button--secondary"
                disabled={loadingMore}
                onClick={() => {
                  void loadMore();
                }}
                type="button"
              >
                {loadingMore ? "Loading…" : "Load more suppressions"}
              </button>
            </div>
          ) : null}
        </>
      ) : null}
      <Dialog
        description="Use this only after confirming that the recipient mailbox issue has been resolved."
        onClose={closeReleaseDialog}
        open={releaseTarget !== null}
        title="Release suppression?"
      >
        <form
          className="form-stack"
          onSubmit={(event) => {
            event.preventDefault();
            releaseSuppression();
          }}
        >
          {releaseError ? (
            <p className="notice notice--error" id="platform-release-error" role="alert">
              {releaseError}
            </p>
          ) : null}
          <p>
            {releaseTarget
              ? `Release the application block for ${releaseTarget.email}?`
              : "Release this application block?"}
          </p>
          <p className="notice notice--warning" role="status">
            This clears only the application-wide block. Cloudflare may still reject delivery while
            its provider-managed suppression remains. A new bounce or complaint will re-suppress the
            address.
          </p>
          <label className="field" htmlFor="platform-suppression-release-reason">
            <span>Reason for release</span>
            <textarea
              aria-describedby={releaseError ? "platform-release-error" : undefined}
              aria-invalid={Boolean(releaseError)}
              id="platform-suppression-release-reason"
              maxLength={500}
              minLength={3}
              onChange={(event) => {
                setReleaseReason(event.target.value);
              }}
              required
              rows={3}
              value={releaseReason}
            />
          </label>
          <div className="dialog__actions">
            <DialogClose asChild>
              <button className="button button--secondary" disabled={releasing} type="button">
                Cancel
              </button>
            </DialogClose>
            <button
              aria-busy={releasing}
              className="button button--primary"
              disabled={releasing}
              type="submit"
            >
              {releasing ? "Releasing…" : "Release suppression"}
            </button>
          </div>
        </form>
      </Dialog>
      <Dialog
        description="This clears only the application’s local Organization provider suppression. It does not remove Cloudflare-managed suppression and does not change a user or manager do-not-email choice."
        onClose={closeLocalReleaseDialog}
        open={localReleaseTarget !== null}
        title="Release local provider suppression?"
      >
        <form
          className="form-stack"
          onSubmit={(event) => {
            event.preventDefault();
            releaseLocalSuppression();
          }}
        >
          {localReleaseError ? (
            <p className="notice notice--error" id="platform-local-release-error" role="alert">
              {localReleaseError}
            </p>
          ) : null}
          <p>
            {localReleaseTarget
              ? `Release the local provider block for ${localReleaseTarget.row.email} in ${localReleaseTarget.local.organizationName}?`
              : "Release this local provider block?"}
          </p>
          <p className="notice notice--warning" role="status">
            Confirm the mailbox or account issue is resolved first. The global application block,
            explicit user or manager opt-out, and Cloudflare-managed suppression remain separate.
          </p>
          <label className="field" htmlFor="platform-local-suppression-release-reason">
            <span>Reason for local release</span>
            <textarea
              aria-describedby={localReleaseError ? "platform-local-release-error" : undefined}
              aria-invalid={Boolean(localReleaseError)}
              id="platform-local-suppression-release-reason"
              maxLength={500}
              minLength={3}
              onChange={(event) => {
                setLocalReleaseReason(event.target.value);
              }}
              required
              rows={3}
              value={localReleaseReason}
            />
          </label>
          <div className="dialog__actions">
            <DialogClose asChild>
              <button className="button button--secondary" disabled={localReleasing} type="button">
                Cancel
              </button>
            </DialogClose>
            <button
              aria-busy={localReleasing}
              className="button button--primary"
              disabled={localReleasing}
              type="submit"
            >
              {localReleasing ? "Releasing…" : "Release local block"}
            </button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
