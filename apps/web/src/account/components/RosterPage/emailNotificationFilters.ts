import type { OrganizationProfile } from "@choir/contracts";

import type {
  RosterEmailNotificationFilterId,
  RosterEmailNotificationFilterMode,
  RosterEmailNotificationGroup,
} from "./types";

export interface RosterEmailNotificationFilterDef {
  readonly id: RosterEmailNotificationFilterId;
  readonly group: RosterEmailNotificationGroup;
  readonly label: string;
  readonly tone: "error" | "info" | "neutral" | "primary" | "success" | "warning";
  readonly match: (profile: OrganizationProfile) => boolean;
}

export const ROSTER_EMAIL_NOTIFICATION_GROUPS: readonly {
  readonly id: RosterEmailNotificationGroup;
  readonly label: string;
}[] = [
  { id: "delivery", label: "Delivery status" },
  { id: "alerts", label: "Admin alerts (opt-in)" },
  { id: "reminders", label: "Event reminders" },
];

export const ROSTER_EMAIL_NOTIFICATION_FILTERS: readonly RosterEmailNotificationFilterDef[] = [
  // Delivery status
  {
    id: "allowed",
    group: "delivery",
    label: "Allowed",
    tone: "success",
    match: (p) => !p.doNotEmail && !p.providerEmailSuppressed,
  },
  {
    id: "alwaysCopied",
    group: "delivery",
    label: "Always copied",
    tone: "info",
    match: (p) => p.receiveAllCommunications,
  },
  {
    id: "blocked",
    group: "delivery",
    label: "Email blocked",
    tone: "warning",
    match: (p) => p.doNotEmail,
  },
  {
    id: "suppressed",
    group: "delivery",
    label: "Suppressed",
    tone: "error",
    match: (p) => p.providerEmailSuppressed,
  },
  // Admin alerts (opt-in)
  {
    id: "admin",
    group: "alerts",
    label: "Admin notifications",
    tone: "primary",
    match: (p) => p.receiveAdminNotifications,
  },
  {
    id: "audition",
    group: "alerts",
    label: "Audition notices",
    tone: "primary",
    match: (p) => p.receiveAuditionNotifications,
  },
  {
    id: "rsvpDecline",
    group: "alerts",
    label: "RSVP decline notices",
    tone: "primary",
    match: (p) => p.receiveRsvpDeclineNotices,
  },
  {
    id: "financial",
    group: "alerts",
    label: "Financial alerts",
    tone: "primary",
    match: (p) => p.receiveFinancialAlerts,
  },
  // Event reminders (default on)
  {
    id: "remRehearsal",
    group: "reminders",
    label: "Rehearsals",
    tone: "neutral",
    match: (p) => p.receiveRehearsalReminders,
  },
  {
    id: "remPerformance",
    group: "reminders",
    label: "Performances",
    tone: "neutral",
    match: (p) => p.receivePerformanceReminders,
  },
  {
    id: "remOther",
    group: "reminders",
    label: "Other events",
    tone: "neutral",
    match: (p) => p.receiveOtherEventReminders,
  },
  {
    id: "anyRemOff",
    group: "reminders",
    label: "Any reminder off",
    tone: "warning",
    match: (p) =>
      !p.receiveRehearsalReminders ||
      !p.receivePerformanceReminders ||
      !p.receiveOtherEventReminders,
  },
];

const FILTER_BY_ID = new Map<RosterEmailNotificationFilterId, RosterEmailNotificationFilterDef>(
  ROSTER_EMAIL_NOTIFICATION_FILTERS.map((def) => [def.id, def]),
);

export function getEmailNotificationFilterDef(
  id: RosterEmailNotificationFilterId,
): RosterEmailNotificationFilterDef | undefined {
  return FILTER_BY_ID.get(id);
}

export function isProfileEmailDeliverable(profile: OrganizationProfile): boolean {
  return !profile.doNotEmail && !profile.providerEmailSuppressed;
}

export function profileMatchesEmailNotificationFilters(
  profile: OrganizationProfile,
  selectedIds: readonly RosterEmailNotificationFilterId[],
  mode: RosterEmailNotificationFilterMode,
): boolean {
  if (selectedIds.length === 0) return true;
  if (mode === "or") {
    return selectedIds.some((id) => FILTER_BY_ID.get(id)?.match(profile) ?? false);
  }
  return selectedIds.every((id) => FILTER_BY_ID.get(id)?.match(profile) ?? false);
}

export function computeEmailNotificationCounts(
  profiles: readonly OrganizationProfile[],
): ReadonlyMap<RosterEmailNotificationFilterId, number> {
  const counts = new Map<RosterEmailNotificationFilterId, number>();
  for (const def of ROSTER_EMAIL_NOTIFICATION_FILTERS) {
    counts.set(def.id, 0);
  }
  for (const profile of profiles) {
    for (const def of ROSTER_EMAIL_NOTIFICATION_FILTERS) {
      if (def.match(profile)) {
        counts.set(def.id, (counts.get(def.id) ?? 0) + 1);
      }
    }
  }
  return counts;
}

export interface ProfileNotificationBadgeInfo {
  readonly alertLabels: readonly string[];
  readonly overrideMuted: boolean;
  readonly overrideNote: string | null;
  readonly reminderOffLabel: string | null;
}

export function getProfileNotificationBadges(
  profile: OrganizationProfile,
): ProfileNotificationBadgeInfo {
  const alertLabels: string[] = [];
  if (profile.receiveAdminNotifications) alertLabels.push("Admin");
  if (profile.receiveAuditionNotifications) alertLabels.push("Auditions");
  if (profile.receiveRsvpDeclineNotices) alertLabels.push("RSVP decline");
  if (profile.receiveFinancialAlerts) alertLabels.push("Financial");

  const offCount = [
    !profile.receiveRehearsalReminders,
    !profile.receivePerformanceReminders,
    !profile.receiveOtherEventReminders,
  ].filter(Boolean).length;

  const reminderOffLabel =
    offCount === 3
      ? "All reminders off"
      : offCount > 0
        ? `${String(offCount)} reminder${offCount === 1 ? "" : "s"} off`
        : null;

  const overrideMuted = profile.doNotEmail || profile.providerEmailSuppressed;
  const overrideNote = profile.providerEmailSuppressed
    ? "Provider suppression active."
    : profile.doNotEmail && alertLabels.length > 0
      ? "Blocked by Do not email — won't receive alerts above."
      : null;

  return {
    alertLabels,
    overrideMuted,
    overrideNote,
    reminderOffLabel,
  };
}
