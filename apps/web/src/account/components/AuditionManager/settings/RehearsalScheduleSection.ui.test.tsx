import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";
import type {
  OrganizationAuditionSettings,
  OrganizationEvent,
  OrganizationVenue,
} from "@choir/contracts";
import { RegularRehearsalScheduleSection } from "./RehearsalScheduleSection";

const VENUE_MAIN: OrganizationVenue = {
  address: "100 Main St",
  createdAt: "2026-01-01T00:00:00.000Z",
  id: "11111111-1111-4111-8111-111111111111",
  name: "Main Hall",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const BASE_DRAFT: OrganizationAuditionSettings = {
  adminNotifyEnabled: false,
  adminNotifyUsers: [],
  confirmationMessage: "Thanks!",
  defaultPerformanceId: null,
  enabled: true,
  migrationReviews: [],
  mode: "open_inquiry",
  placementOptionSource: "sections",
  rehearsalNotes: "",
  rehearsalSchedule: [
    {
      dayOfWeek: "tuesday",
      endTime: "21:30",
      locationName: "",
      startTime: "19:00",
      venueId: VENUE_MAIN.id,
    },
  ],
  slots: [],
  startDate: "2027-01-05",
  venueId: null,
};

const MATCHING_EVENT: OrganizationEvent = {
  advancePriceCents: 0,
  callTime: "",
  createdAt: "2026-01-01T00:00:00.000Z",
  dayOfPriceCents: 0,
  details: "",
  doorsOpenTime: "",
  durationMinutes: 150,
  exemptFromDonationsProcessing: false,
  exemptFromRsvpProcessing: false,
  id: "33333333-3333-4333-8333-333333333333",
  isCanceled: false,
  isTicketingEnabled: false,
  location: "",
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
  startsAt: "2027-01-06T00:00:00.000Z",
  ticketCapacity: null,
  title: "Weekly Rehearsal",
  type: "Rehearsal",
  updatedAt: "2026-01-01T00:00:00.000Z",
  venueId: VENUE_MAIN.id,
};

function renderSection(
  draft: OrganizationAuditionSettings,
  events: readonly OrganizationEvent[],
  onApplySuggestedPattern = vi.fn(),
) {
  return render(
    <RegularRehearsalScheduleSection
      draft={draft}
      events={events}
      onAddSession={vi.fn()}
      onAddVenue={vi.fn()}
      onApplySuggestedPattern={onApplySuggestedPattern}
      onRemoveSession={vi.fn()}
      onUpdateNotes={vi.fn()}
      onUpdateStartDate={vi.fn()}
      rehearsalDay="tuesday"
      rehearsalEnd="21:30"
      rehearsalError={null}
      rehearsalStart="19:00"
      rehearsalVenueId={VENUE_MAIN.id}
      setRehearsalDay={vi.fn()}
      setRehearsalEnd={vi.fn()}
      setRehearsalStart={vi.fn()}
      setRehearsalVenueId={vi.fn()}
      timezone="America/New_York"
      venues={[VENUE_MAIN]}
    />,
  );
}

describe("RegularRehearsalScheduleSection", () => {
  it("shows a warning and create link when no rehearsal events exist", () => {
    renderSection(BASE_DRAFT, []);

    const region = screen.getByRole("region", { name: "Events calendar check" });
    expect(region).toHaveTextContent("No rehearsal events are set up on the Events calendar yet.");
    expect(screen.getByRole("link", { name: "Create rehearsal event" })).toHaveAttribute(
      "href",
      "/admin/events?action=create&type=Rehearsal&returnTo=%2Fadmin%2Fauditions%3Ftab%3Dsettings",
    );
  });

  it("shows a confirmation notice when schedule and calendar events match", () => {
    renderSection(BASE_DRAFT, [MATCHING_EVENT]);

    expect(
      screen.getByText("Matches 1 rehearsal event on the Events calendar."),
    ).toBeInTheDocument();
  });

  it("flags start date weekday mismatch when start date falls on Monday for a Tuesday schedule", () => {
    renderSection({ ...BASE_DRAFT, startDate: "2027-01-04" }, [MATCHING_EVENT]);

    const region = screen.getByRole("region", { name: "Events calendar check" });
    expect(region).toHaveTextContent(/falls on a Monday/i);
    expect(region).toHaveTextContent(/No rehearsal event is scheduled on/i);
    expect(screen.getByText("Monday, Jan 4, 2027")).toBeInTheDocument();
  });

  it("offers a one-click Use calendar schedule button when schedule is empty or mismatched", async () => {
    const user = userEvent.setup();
    const onApplySuggestedPattern = vi.fn();
    renderSection(
      { ...BASE_DRAFT, rehearsalSchedule: [], startDate: null },
      [MATCHING_EVENT],
      onApplySuggestedPattern,
    );

    await user.click(screen.getByRole("button", { name: "Use calendar schedule" }));
    expect(onApplySuggestedPattern).toHaveBeenCalledWith({
      sessions: [
        {
          dayOfWeek: "tuesday",
          endTime: "21:30",
          locationName: "",
          startTime: "19:00",
          venueId: VENUE_MAIN.id,
        },
      ],
      startDate: "2027-01-05",
    });
  });
});
