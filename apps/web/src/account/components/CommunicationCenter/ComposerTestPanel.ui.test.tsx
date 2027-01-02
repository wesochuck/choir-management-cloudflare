import type { MemberProfile, OrganizationEvent, OrganizationProfile } from "@choir/contracts";
import { futureIsoDate, pastIsoDate } from "@choir/testkit";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../api/profiles", () => ({
  getMemberProfile: vi.fn(),
  listOrganizationProfiles: vi.fn(),
}));

import { getMemberProfile, listOrganizationProfiles } from "../../../api/profiles";
import { ComposerTestPanel } from "./ComposerTestPanel";

function makeProfile(
  overrides: Partial<OrganizationProfile> & { readonly displayName: string; readonly id: string },
): OrganizationProfile {
  return {
    bounceReason: "",
    createdAt: pastIsoDate({ days: 30 }),
    doNotEmail: false,
    email: "",
    globalStatus: "Active",
    hidden: false,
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
    statusChangeReason: "Initial",
    statusChangedAt: pastIsoDate({ days: 30 }),
    statusIsManual: false,
    updatedAt: pastIsoDate({ days: 1 }),
    voicePart: "Tenor",
    ...overrides,
  };
}

const ADMIN_ID = "11111111-1111-4111-8111-111111111111";
const SINGER_ID = "22222222-2222-4222-8222-222222222222";
const NO_PART_ID = "33333333-3333-4333-8333-333333333333";

const performanceEvent: OrganizationEvent = {
  advancePriceCents: 0,
  callTime: "",
  createdAt: pastIsoDate({ days: 10 }),
  dayOfPriceCents: 0,
  details: "",
  doorsOpenTime: "",
  durationMinutes: 90,
  exemptFromDonationsProcessing: false,
  exemptFromRsvpProcessing: false,
  id: "44444444-4444-4444-8444-444444444444",
  isCanceled: false,
  isTicketingEnabled: false,
  location: "Grand Hall",
  parentPerformanceId: null,
  publicDetails: "",
  publicGraphicFileId: null,
  publishOnWebsite: false,
  rsvpDeadlineAt: null,
  rsvpDeadlineDate: null,
  rsvpDeadlinePassed: false,
  rsvpFollowUpLeadHours: null,
  rsvpFollowUpMode: "inherit",
  rsvpSelfServiceOpen: true,
  setList: [],
  setListApproved: false,
  setListDefaultTransitionSeconds: 0,
  startsAt: futureIsoDate({ days: 5 }),
  ticketCapacity: null,
  ticketSlug: null,
  title: "Winter Concert",
  type: "Performance",
  updatedAt: pastIsoDate({ days: 1 }),
  venueId: null,
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("ComposerTestPanel", () => {
  it("defaults to live test as the signed-in admin's linked profile and sends profileId", async () => {
    const user = userEvent.setup();
    const onSend = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    vi.mocked(listOrganizationProfiles).mockResolvedValue([
      makeProfile({
        displayName: "Admin User",
        email: "admin@example.test",
        id: ADMIN_ID,
        voicePart: "Bass",
      }),
      makeProfile({
        displayName: "Sam Singer",
        email: "sam@example.test",
        id: SINGER_ID,
        voicePart: "Tenor",
      }),
    ]);
    vi.mocked(getMemberProfile).mockResolvedValue({
      displayName: "Admin User",
      email: "admin@example.test",
      globalStatus: "Active",
      id: ADMIN_ID,
      phone: "",
      photoFileId: null,
      receiveOtherEventReminders: true,
      receivePerformanceReminders: true,
      receiveRehearsalReminders: true,
      showEmailInDirectory: true,
      showInDirectory: true,
      showPhoneInDirectory: true,
      voicePart: "Bass",
    } satisfies MemberProfile);

    render(
      <ComposerTestPanel
        busy={false}
        contentMarkdown="Please RSVP: {{RSVP_LINKS}}"
        idPrefix="communication"
        onClose={onClose}
        onSend={onSend}
        selectedEvent={performanceEvent}
        subject="Concert reminder"
      />,
    );

    const liveRadio = await screen.findByRole("radio", {
      name: "Live test as a member (real links)",
    });
    await waitFor(() => {
      expect(liveRadio).toBeChecked();
    });

    const select = screen.getByLabelText("Member recipient");
    expect(select).toHaveValue(ADMIN_ID);

    await user.click(screen.getByRole("button", { name: "Send test email" }));

    await waitFor(() => {
      expect(onSend).toHaveBeenCalledWith({
        profileId: ADMIN_ID,
        recipientLabel: "Admin User (admin@example.test)",
      });
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("lets the admin pick another member and warns when that member has no voice part for RSVP links", async () => {
    const user = userEvent.setup();
    const onSend = vi.fn().mockResolvedValue(undefined);

    vi.mocked(listOrganizationProfiles).mockResolvedValue([
      makeProfile({
        displayName: "Admin User",
        email: "admin@example.test",
        id: ADMIN_ID,
        voicePart: "Bass",
      }),
      makeProfile({
        displayName: "No Part Manager",
        email: "manager@example.test",
        id: NO_PART_ID,
        voicePart: "",
      }),
    ]);
    vi.mocked(getMemberProfile).mockResolvedValue({
      displayName: "Admin User",
      email: "admin@example.test",
      globalStatus: "Active",
      id: ADMIN_ID,
      phone: "",
      photoFileId: null,
      receiveOtherEventReminders: true,
      receivePerformanceReminders: true,
      receiveRehearsalReminders: true,
      showEmailInDirectory: true,
      showInDirectory: true,
      showPhoneInDirectory: true,
      voicePart: "Bass",
    } satisfies MemberProfile);

    render(
      <ComposerTestPanel
        busy={false}
        contentMarkdown="Please RSVP: {{RSVP_LINKS}}"
        idPrefix="communication"
        onClose={vi.fn()}
        onSend={onSend}
        selectedEvent={performanceEvent}
        subject="Concert reminder"
      />,
    );

    const select = await screen.findByLabelText("Member recipient");
    await user.selectOptions(select, NO_PART_ID);

    expect(screen.getByRole("status")).toHaveTextContent(
      "This member has no voice part assigned, so submitting an RSVP link for this event will be blocked until a voice part is assigned.",
    );

    await user.click(screen.getByRole("button", { name: "Send test email" }));
    await waitFor(() => {
      expect(onSend).toHaveBeenCalledWith({
        profileId: NO_PART_ID,
        recipientLabel: "No Part Manager (manager@example.test)",
      });
    });
  });

  it("supports switching to Sample preview mode and sending to an arbitrary email", async () => {
    const user = userEvent.setup();
    const onSend = vi.fn().mockResolvedValue(undefined);

    vi.mocked(listOrganizationProfiles).mockResolvedValue([]);
    vi.mocked(getMemberProfile).mockRejectedValue(new Error("No linked profile"));

    render(
      <ComposerTestPanel
        busy={false}
        contentMarkdown="Hello"
        idPrefix="communication"
        onClose={vi.fn()}
        onSend={onSend}
        selectedEvent={null}
        subject="Hello"
      />,
    );

    const emailInput = screen.getByLabelText("Test recipient email");
    await user.type(emailInput, "preview@example.test");
    await user.click(screen.getByRole("button", { name: "Send test email" }));

    await waitFor(() => {
      expect(onSend).toHaveBeenCalledWith({ email: "preview@example.test" });
    });
  });
});
