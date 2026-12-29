import type { OrganizationMembershipSummary } from "@choir/contracts";

import { compactRoleLabel, membershipRoleLabel } from "./utils";

function standaloneRoleLabel(membership: OrganizationMembershipSummary): string | null {
  if (membership.websiteOnly) return "Website Editor";
  if (membership.boxOfficeOnly) return "Box Office";
  if (membership.treasurerOnly) return "Treasurer";
  return null;
}

function memberGrantBadges(membership: OrganizationMembershipSummary, compact: boolean): string[] {
  if (membership.role !== "member") return [];
  const badges: string[] = [];
  if (membership.websiteEditor) badges.push(compact ? "Website" : "Website Editor access");
  if (membership.boxOffice) badges.push(compact ? "Box Office" : "Box Office access");
  if (membership.treasurer) badges.push(compact ? "Treasurer" : "Treasurer access");
  return badges;
}

export function MembershipRoleBadges({
  compact = false,
  membership,
}: {
  readonly compact?: boolean;
  readonly membership: OrganizationMembershipSummary;
}) {
  const standalone = standaloneRoleLabel(membership);
  if (standalone) {
    return (
      <div className="status-pill-group">
        <span className="status-pill status-pill--neutral">{standalone}</span>
      </div>
    );
  }
  const rolePillClass =
    membership.role === "owner"
      ? "status-pill status-pill--info"
      : membership.role === "administrator"
        ? "status-pill status-pill--success"
        : "status-pill status-pill--neutral";
  const badges = memberGrantBadges(membership, compact);

  return (
    <div className="status-pill-group">
      <span className={rolePillClass}>
        {compact ? compactRoleLabel(membership.role) : membershipRoleLabel(membership.role)}
      </span>
      {badges.map((label) => (
        <span className="status-pill status-pill--neutral" key={label}>
          {label}
        </span>
      ))}
    </div>
  );
}
