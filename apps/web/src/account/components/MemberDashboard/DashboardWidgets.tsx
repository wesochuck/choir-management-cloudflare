import type { MemberDashboardResponse } from "@choir/contracts";

import { AppLink } from "../AuthenticatedShell/navigation";

function DashboardDuesWidget({
  dashboard,
  activeSeasonLabel,
  navigate,
}: {
  readonly dashboard: MemberDashboardResponse;
  readonly activeSeasonLabel: string;
  readonly navigate: (href: string) => void;
}) {
  if (dashboard.activeSeasonState === "unavailable")
    return (
      <fieldset className="member-dashboard__widget">
        <legend className="member-dashboard__widget-legend">Season dues</legend>
        <p className="notice notice--warning" role="status">
          Season dues are temporarily unavailable.
        </p>
      </fieldset>
    );
  if (!dashboard.activeSeason) return null;
  const isPaid = dashboard.activeSeason.duesStatus === "paid";
  return (
    <fieldset
      className={`member-dashboard__widget${isPaid ? " member-dashboard__widget--paid" : ""}`}
    >
      <legend className="member-dashboard__widget-legend">Season dues</legend>
      <div className="member-dashboard__widget-dues">
        <span className="member-dashboard__widget-dues-name">
          {dashboard.activeSeason.season.name}
        </span>
        {!isPaid ? (
          <span className="member-dashboard__widget-status">{activeSeasonLabel}</span>
        ) : null}
      </div>
      {isPaid ? (
        <>
          <p className="member-dashboard__dues-paid">
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <circle cx="12" cy="12" r="10" />
              <path d="m7 12 3 3 7-7" />
            </svg>
            Paid in full
          </p>
          <p className="member-dashboard__dues-thanks">
            Thank you! Your dues are paid for this season.
          </p>
        </>
      ) : null}
      <AppLink href="/dues" onNavigate={navigate}>
        View dues details
      </AppLink>
    </fieldset>
  );
}

export function DashboardWidgets({
  activeSeasonLabel,
  dashboard,
  navigate,
  onSelectBulletin,
}: {
  readonly activeSeasonLabel: string;
  readonly dashboard: MemberDashboardResponse;
  readonly navigate: (href: string) => void;
  readonly onSelectBulletin: (id: string) => void;
}) {
  const isPaid =
    dashboard.activeSeasonState === "ready" && dashboard.activeSeason?.duesStatus === "paid";
  const duesWidget = (
    <DashboardDuesWidget
      dashboard={dashboard}
      activeSeasonLabel={activeSeasonLabel}
      navigate={navigate}
    />
  );
  return (
    <aside className="member-dashboard__widgets" aria-label="Member updates">
      {!isPaid ? duesWidget : null}
      {dashboard.pollsState === "unavailable" ? (
        <fieldset className="member-dashboard__widget">
          <legend className="member-dashboard__widget-legend">Polls</legend>
          <p className="notice notice--warning" role="status">
            Polls are temporarily unavailable.
          </p>
        </fieldset>
      ) : dashboard.polls.length > 0 ? (
        <fieldset className="member-dashboard__widget">
          <legend className="member-dashboard__widget-legend">Active polls</legend>
          <ul className="member-dashboard__link-list">
            {dashboard.polls.map((poll) => (
              <li key={poll.id}>
                <AppLink
                  href={`/member/polls/${encodeURIComponent(poll.id)}?token=${encodeURIComponent(poll.linkToken)}`}
                  onNavigate={navigate}
                >
                  {poll.title}
                </AppLink>
              </li>
            ))}
          </ul>
        </fieldset>
      ) : null}
      <fieldset className="member-dashboard__widget">
        <legend className="member-dashboard__widget-legend">Bulletins</legend>
        {dashboard.bulletinsState === "unavailable" ? (
          <p className="notice notice--warning" role="status">
            Updates are temporarily unavailable.
          </p>
        ) : dashboard.bulletins.length === 0 ? (
          <p className="empty-state">No recent updates.</p>
        ) : (
          <ul className="member-dashboard__bulletin-list">
            {dashboard.bulletins.map((bulletin) => (
              <li key={bulletin.id}>
                <button
                  type="button"
                  onClick={() => {
                    onSelectBulletin(bulletin.id);
                  }}
                >
                  <strong>{bulletin.subject || "Update"}</strong>
                  <span>{bulletin.preview}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </fieldset>
      <fieldset className="member-dashboard__widget">
        <legend className="member-dashboard__widget-legend">Resources</legend>
        {dashboard.resourcesState === "unavailable" ? (
          <p className="notice notice--warning" role="status">
            Resources are temporarily unavailable.
          </p>
        ) : dashboard.resources.length === 0 ? (
          <p className="empty-state">No resources available.</p>
        ) : (
          <ul className="member-dashboard__link-list">
            {dashboard.resources.map((resource) => (
              <li key={resource.id}>
                <a
                  href={
                    resource.fileId
                      ? `/api/organization/files/${encodeURIComponent(resource.fileId)}`
                      : (resource.url ?? "#")
                  }
                >
                  {resource.title}
                </a>
              </li>
            ))}
          </ul>
        )}
        <AppLink href="/member/resources" onNavigate={navigate}>
          View all resources
        </AppLink>
      </fieldset>
      {isPaid ? duesWidget : null}
    </aside>
  );
}
