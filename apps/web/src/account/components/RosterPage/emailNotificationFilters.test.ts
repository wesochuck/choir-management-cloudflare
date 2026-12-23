import type { OrganizationProfile } from "@choir/contracts";
import { describe, expect, it } from "vitest";

import {
  computeEmailNotificationCounts,
  getProfileNotificationBadges,
  isProfileEmailDeliverable,
  profileMatchesEmailNotificationFilters,
} from "./emailNotificationFilters";

function makeProfile(overrides: Partial<OrganizationProfile> = {}): OrganizationProfile {
  return {
    bounceReason: "",
    createdAt: "2026-01-01T00:00:00.000Z",
    displayName: "Member",
    doNotEmail: false,
    email: "member@example.org",
    globalStatus: "Active",
    hidden: false,
    id: "00000000-0000-0000-0000-000000000001",
    isSectionLeader: false,
    lastBounceAt: "",
    notes: "",
    onBreakInactiveAt: null,
    phone: "",
    photoFileId: null,
    providerEmailSuppressed: false,
    receiveAdminNotifications: false,
    receiveAllCommunications: false,
    receiveAttendanceReports: true,
    receiveAuditionNotifications: false,
    receiveFinancialAlerts: false,
    receiveOtherEventReminders: true,
    receivePerformanceReminders: true,
    receiveRehearsalReminders: true,
    receiveRsvpDeclineNotices: false,
    showEmailInDirectory: true,
    showInDirectory: true,
    showPhoneInDirectory: true,
    statusChangeReason: "Initial status",
    statusChangedAt: "2026-01-01T00:00:00.000Z",
    statusIsManual: false,
    updatedAt: "2026-01-01T00:00:00.000Z",
    voicePart: "Soprano 1",
    ...overrides,
  };
}

describe("emailNotificationFilters", () => {
  it("evaluates deliverable status correctly", () => {
    expect(isProfileEmailDeliverable(makeProfile())).toBe(true);
    expect(isProfileEmailDeliverable(makeProfile({ doNotEmail: true }))).toBe(false);
    expect(isProfileEmailDeliverable(makeProfile({ providerEmailSuppressed: true }))).toBe(false);
  });

  it("matches selected filters with OR and AND modes", () => {
    const adminOnly = makeProfile({ receiveAdminNotifications: true });
    const both = makeProfile({
      receiveAdminNotifications: true,
      receiveFinancialAlerts: true,
    });

    expect(profileMatchesEmailNotificationFilters(adminOnly, [], "and")).toBe(true);
    expect(profileMatchesEmailNotificationFilters(adminOnly, ["admin", "financial"], "or")).toBe(
      true,
    );
    expect(profileMatchesEmailNotificationFilters(adminOnly, ["admin", "financial"], "and")).toBe(
      false,
    );
    expect(profileMatchesEmailNotificationFilters(both, ["admin", "financial"], "and")).toBe(true);
  });

  it("computes counts across all notification groups", () => {
    const profiles = [
      makeProfile({ receiveAdminNotifications: true, receiveAuditionNotifications: true }),
      makeProfile({
        doNotEmail: true,
        receiveAuditionNotifications: true,
        receiveRehearsalReminders: false,
      }),
      makeProfile({
        providerEmailSuppressed: true,
        receiveAllCommunications: true,
        receiveFinancialAlerts: true,
        receiveOtherEventReminders: false,
        receivePerformanceReminders: false,
        receiveRehearsalReminders: false,
      }),
    ];

    const counts = computeEmailNotificationCounts(profiles);
    expect(counts.get("allowed")).toBe(1);
    expect(counts.get("alwaysCopied")).toBe(1);
    expect(counts.get("blocked")).toBe(1);
    expect(counts.get("suppressed")).toBe(1);
    expect(counts.get("admin")).toBe(1);
    expect(counts.get("audition")).toBe(2);
    expect(counts.get("financial")).toBe(1);
    expect(counts.get("anyRemOff")).toBe(2);
    expect(counts.get("remRehearsal")).toBe(1);
  });

  it("builds notification badges and override notes accurately", () => {
    const blockedWithAlert = makeProfile({
      doNotEmail: true,
      receiveAuditionNotifications: true,
      receiveRsvpDeclineNotices: true,
    });
    expect(getProfileNotificationBadges(blockedWithAlert)).toEqual({
      alertLabels: ["Auditions", "RSVP decline"],
      overrideMuted: true,
      overrideNote: "Blocked by Do not email — won't receive alerts above.",
      reminderOffLabel: null,
    });

    const allRemindersOff = makeProfile({
      receiveOtherEventReminders: false,
      receivePerformanceReminders: false,
      receiveRehearsalReminders: false,
    });
    expect(getProfileNotificationBadges(allRemindersOff)).toEqual({
      alertLabels: [],
      overrideMuted: false,
      overrideNote: null,
      reminderOffLabel: "All reminders off",
    });

    const oneReminderOff = makeProfile({ receiveOtherEventReminders: false });
    expect(getProfileNotificationBadges(oneReminderOff).reminderOffLabel).toBe("1 reminder off");

    const suppressed = makeProfile({ providerEmailSuppressed: true });
    expect(getProfileNotificationBadges(suppressed).overrideNote).toBe(
      "Provider suppression active.",
    );
  });
});
