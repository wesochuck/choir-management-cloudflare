import type { OrganizationMembershipSummary } from "@choir/contracts";

import { compactRoleLabel, membershipRoleLabel } from "./utils";

export function MembershipRoleBadges({
  compact = false,
  membership,
}: {
  readonly compact?: boolean;
  readonly membership: OrganizationMembershipSummary;
}) {
  if (membership.websiteOnly) {
    return (
      <div className="status-pill-group">
        <span className="status-pill status-pill--neutral">Website Editor</span>
      </div>
    );
  }
  if (membership.boxOfficeOnly) {
    return (
      <div className="status-pill-group">
        <span className="status-pill status-pill--neutral">Box Office</span>
      </div>
    );
  }
  const rolePillClass =
    membership.role === "owner"
      ? "status-pill status-pill--info"
      : membership.role === "administrator"
        ? "status-pill status-pill--success"
        : "status-pill status-pill--neutral";

  return (
    <div className="status-pill-group">
      <span className={rolePillClass}>
        {compact ? compactRoleLabel(membership.role) : membershipRoleLabel(membership.role)}
      </span>
      {membership.websiteEditor && membership.role === "member" ? (
        <span className="status-pill status-pill--neutral">
          {compact ? "Website" : "Website Editor access"}
        </span>
      ) : null}
      {membership.boxOffice && membership.role === "member" ? (
        <span className="status-pill status-pill--neutral">
          {compact ? "Box Office" : "Box Office access"}
        </span>
      ) : null}
    </div>
  );
}
