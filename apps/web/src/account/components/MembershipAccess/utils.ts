import type {
  OrganizationInvitationRequest,
  OrganizationInvitationRole,
  OrganizationMembershipSummary,
} from "@choir/contracts";

export function displayInvitationDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(value),
  );
}

export function formatInvitationCreatedMessage(email: string, expiresAt: string): string {
  return `Invitation created for ${email}. It expires ${displayInvitationDate(expiresAt)}.`;
}

export function invitationRoleLabel(role: OrganizationInvitationRequest["role"]): string {
  switch (role) {
    case "administrator":
      return "Organization Administrator";
    case "box_office":
      return "Box Office";
    case "treasurer":
      return "Treasurer";
    case "member":
      return "Organization Member";
    case "owner":
      return "Organization Owner";
    case "website_editor":
      return "Website Editor";
  }
}

export function membershipRoleLabel(role: OrganizationInvitationRole): string {
  switch (role) {
    case "administrator":
      return "Organization Administrator";
    case "member":
      return "Organization Member";
    case "owner":
      return "Organization Owner";
  }
}

export function compactRoleLabel(role: OrganizationInvitationRole): string {
  switch (role) {
    case "owner":
      return "Owner";
    case "administrator":
      return "Admin";
    case "member":
      return "Member";
  }
}

export function parseInvitationRole(value: string): OrganizationInvitationRequest["role"] {
  if (
    value === "owner" ||
    value === "administrator" ||
    value === "website_editor" ||
    value === "box_office" ||
    value === "treasurer"
  ) {
    return value;
  }
  return "member";
}

export function parseMembershipRole(value: string): OrganizationInvitationRole {
  if (value === "owner" || value === "administrator") {
    return value;
  }
  return "member";
}

export function isSelfMembership(
  membership: OrganizationMembershipSummary,
  currentUserId?: string,
  currentUserEmail?: string,
): boolean {
  if (currentUserId && membership.userId === currentUserId) {
    return true;
  }
  return currentUserEmail?.toLowerCase() === membership.email.toLowerCase();
}

export function isElevatedMembership(membership: OrganizationMembershipSummary): boolean {
  return (
    membership.role === "owner" ||
    membership.role === "administrator" ||
    membership.websiteOnly === true ||
    membership.websiteEditor === true ||
    membership.boxOfficeOnly === true ||
    membership.boxOffice === true ||
    membership.treasurerOnly === true ||
    membership.treasurer === true
  );
}

export function roleSortKey(membership: OrganizationMembershipSummary): string {
  if (membership.websiteOnly) return "3-website-editor";
  if (membership.boxOfficeOnly) return "4-box-office";
  if (membership.treasurerOnly) return "5-treasurer";
  switch (membership.role) {
    case "owner":
      return "0-owner";
    case "administrator":
      return "1-administrator";
    case "member":
      if (membership.websiteEditor && membership.boxOffice && membership.treasurer) {
        return "2-member-delegated";
      }
      if (membership.websiteEditor && membership.boxOffice) return "2-member-delegated";
      if (membership.websiteEditor) return "2-member-website-editor";
      if (membership.boxOffice) return "2-member-box-office";
      if (membership.treasurer) return "2-member-treasurer";
      return "2-member";
  }
}
