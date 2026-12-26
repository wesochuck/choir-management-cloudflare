import type {
  EmailActivityCategory,
  EmailActivityEntry,
  EmailActivityPageResponse,
} from "@choir/contracts";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";

import { listOrganizationContactEmails } from "../../api/contacts";
import { listOrganizationProfileEmails } from "../../api/profiles";
import { queryKeys } from "../../api/queryKeys";
import { safePublicLinkUrl } from "../../shared/markdownLinks";

const CATEGORY_OPTIONS: readonly {
  readonly label: string;
  readonly value: "all" | EmailActivityCategory;
}[] = [
  { label: "All categories", value: "all" },
  { label: "Campaigns", value: "campaign" },
  { label: "Reminders", value: "reminder" },
  { label: "Commerce", value: "commerce" },
  { label: "Auditions", value: "audition" },
  { label: "Alerts", value: "alert" },
  { label: "Portal", value: "portal" },
  { label: "System", value: "system" },
  { label: "Test", value: "test" },
];

function isCategoryFilter(value: string): value is "all" | EmailActivityCategory {
  return CATEGORY_OPTIONS.some((option) => option.value === value);
}

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function categoryBadgeLabel(category: EmailActivityCategory): string {
  switch (category) {
    case "campaign":
      return "Campaign";
    case "reminder":
      return "Reminder";
    case "commerce":
      return "Commerce";
    case "audition":
      return "Audition";
    case "alert":
      return "Alert";
    case "portal":
      return "Portal";
    case "system":
      return "System";
    case "test":
      return "Test";
  }
}

function deliveryStatusBadge(entry: EmailActivityEntry): {
  readonly className: string;
  readonly label: string;
  readonly reason: string;
} {
  if (entry.status === "suppressed") {
    return {
      className: "status-pill status-pill--warning",
      label: "Suppressed",
      reason: entry.failureDetail,
    };
  }
  if (entry.providerStatus === "bounced") {
    return {
      className: "status-pill status-pill--suppressed",
      label: "Bounced",
      reason: entry.providerReason || entry.failureDetail,
    };
  }
  if (entry.providerStatus === "complained") {
    return {
      className: "status-pill status-pill--suppressed",
      label: "Spam complaint",
      reason: entry.providerReason || entry.failureDetail,
    };
  }
  if (
    entry.status === "failed" ||
    entry.providerStatus === "failed" ||
    entry.providerStatus === "rejected"
  ) {
    return {
      className: "status-pill status-pill--suppressed",
      label: "Failed",
      reason: entry.providerReason || entry.failureDetail,
    };
  }
  if (entry.providerStatus === "deferred") {
    return {
      className: "status-pill status-pill--warning",
      label: "Deferred",
      reason: entry.providerReason || entry.failureDetail,
    };
  }
  if (entry.providerStatus === "delivered") {
    return {
      className: "status-pill status-pill--success",
      label: "Delivered",
      reason: "",
    };
  }
  return {
    className: "status-pill status-pill--neutral",
    label: "Sent",
    reason: "",
  };
}

export interface EmailActivityListProps {
  readonly entityId: string;
  readonly entityKind: "contact" | "profile";
  readonly idPrefix: string;
}

export function EmailActivityList({ entityId, entityKind, idPrefix }: EmailActivityListProps) {
  const [categoryFilter, setCategoryFilter] = useState<"all" | EmailActivityCategory>("all");
  const [includeSuppressed, setIncludeSuppressed] = useState(false);
  const category = categoryFilter === "all" ? undefined : categoryFilter;

  const query = useInfiniteQuery<EmailActivityPageResponse>({
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) => {
      const cursor = typeof pageParam === "string" ? pageParam : null;
      return entityKind === "profile"
        ? listOrganizationProfileEmails(
            entityId,
            { category, cursor, includeSuppressed, limit: 25 },
            signal,
          )
        : listOrganizationContactEmails(
            entityId,
            { category, cursor, includeSuppressed, limit: 25 },
            signal,
          );
    },
    queryKey:
      entityKind === "profile"
        ? queryKeys.organization.profileEmails(entityId, { category, includeSuppressed })
        : queryKeys.organization.contactEmails(entityId, { category, includeSuppressed }),
  });

  const items = query.data ? query.data.pages.flatMap((page) => page.items) : [];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <label className="sr-only" htmlFor={`${idPrefix}-email-category`}>
          Filter by email category
        </label>
        <select
          className="w-auto min-w-[10rem]"
          id={`${idPrefix}-email-category`}
          onChange={(event) => {
            const nextValue = event.target.value;
            if (isCategoryFilter(nextValue)) {
              setCategoryFilter(nextValue);
            }
          }}
          value={categoryFilter}
        >
          {CATEGORY_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>

        <label
          className="checkbox-row"
          htmlFor={`${idPrefix}-email-suppressed`}
          style={{ minHeight: "var(--control-height)" }}
        >
          <input
            checked={includeSuppressed}
            id={`${idPrefix}-email-suppressed`}
            onChange={(event) => {
              setIncludeSuppressed(event.target.checked);
            }}
            type="checkbox"
          />
          <span>Show suppressed / skipped</span>
        </label>
      </div>

      {query.isPending ? (
        <p className="notice notice--info" role="status">
          Loading email history…
        </p>
      ) : query.isError ? (
        <p className="notice notice--error" role="alert">
          Email history could not be loaded. Try again later.
        </p>
      ) : items.length === 0 ? (
        <p className="field-help">No emails match the current filter.</p>
      ) : (
        <ul className="profile-activity__timeline">
          {items.map((entry) => {
            const badge = deliveryStatusBadge(entry);
            return (
              <li className="profile-activity__timeline-item" key={entry.id}>
                <div className="profile-activity__timeline-row">
                  <div className="profile-activity__timeline-main">
                    <span className={badge.className}>{badge.label}</span>
                    <span className="status-pill status-pill--neutral">
                      {categoryBadgeLabel(entry.category)}
                    </span>
                    <strong className="profile-activity__timeline-title">{entry.subject}</strong>
                  </div>
                  <time className="profile-activity__timeline-time" dateTime={entry.occurredAt}>
                    {formatDateTime(entry.occurredAt)}
                  </time>
                </div>
                <div className="profile-activity__timeline-meta">
                  <span>
                    {entry.recipientEmail}
                    {badge.reason ? ` · ${badge.reason}` : ""}
                  </span>
                  <span className="profile-activity__timeline-actor">
                    {entry.automatic ? "Automatic" : "By administrator"}
                    {entry.href &&
                    entry.href.startsWith("/") &&
                    !entry.href.startsWith("//") &&
                    safePublicLinkUrl(entry.href) !== null ? (
                      <>
                        {" · "}
                        <a className="underline" href={entry.href}>
                          Open source
                        </a>
                      </>
                    ) : null}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {query.hasNextPage ? (
        <div>
          <button
            className="button button--secondary button--control-height"
            disabled={query.isFetchingNextPage}
            onClick={() => {
              void query.fetchNextPage();
            }}
            type="button"
          >
            {query.isFetchingNextPage ? "Loading more…" : "Load more emails"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
