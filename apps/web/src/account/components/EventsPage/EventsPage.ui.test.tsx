import type { OrganizationEvent, OrganizationVenue } from "@choir/contracts";
import { organizationEventSchema } from "@choir/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { queryKeys } from "../../../api/queryKeys";
import { EventsPage } from "./page";
import { resetEventEditorMocks } from "./EventEditorDialog/testHarness";

vi.mock("../../../api/communications", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    listOrganizationCommunicationTemplates: vi.fn(),
    listOrganizationEventPromotionMessages: vi.fn(),
    previewOrganizationCommunicationReach: vi.fn(),
  };
});

vi.mock("../../../api/contacts", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    listOrganizationContactLists: vi.fn(),
  };
});

vi.mock("../../../api/events", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    archiveOrganizationEvent: vi.fn(),
    createOrganizationEvent: vi.fn(),
    createOrganizationVenue: vi.fn(),
    getOrganizationCalendarSettings: vi.fn(),
    listOrganizationEvents: vi.fn(),
    listOrganizationVenues: vi.fn(),
    updateOrganizationEvent: vi.fn(),
    listOrganizationEventAttendance: vi.fn(),
  };
});

vi.mock("../../../api/organization", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getOrganizationBranding: vi.fn(),
    getOrganizationRosterConfiguration: vi.fn(),
  };
});

vi.mock("../../../api/platform", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getOrganizationProviderStatus: vi.fn(),
  };
});

vi.mock("../../../api/profiles", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    listOrganizationProfiles: vi.fn(),
  };
});

import {
  archiveOrganizationEvent,
  createOrganizationEvent,
  getOrganizationCalendarSettings,
  getOrganizationRosterConfiguration as getAuthRosterConfiguration,
  listOrganizationEvents,
  listOrganizationVenues,
  updateOrganizationEvent,
} from "../../../api";

const venueId = "22222222-2222-4222-8222-222222222222";
const perfId = "11111111-1111-4111-8111-111111111111";
const otherId = "33333333-3333-4333-8333-333333333333";
const rehearsalId = "44444444-4444-4444-8444-444444444444";

const venue: OrganizationVenue = {
  address: "1 Hall Way",
  createdAt: "2026-01-01T00:00:00.000Z",
  id: venueId,
  name: "City Concert Hall",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const performanceEvent: OrganizationEvent = organizationEventSchema.parse({
  callTime: "09:30",
  createdAt: "2026-01-01T00:00:00.000Z",
  details: "Holiday Parade performance",
  id: perfId,
  location: venue.name,
  rsvpDeadlineDate: "2026-11-16",
  rsvpDeadlinePassed: false,
  startsAt: "2026-11-21T15:00:00.000Z",
  title: "2026 Holiday Parade",
  type: "Performance",
  updatedAt: "2026-01-01T00:00:00.000Z",
  venueId,
});

const otherEvent: OrganizationEvent = organizationEventSchema.parse({
  callTime: "",
  createdAt: "2026-01-01T00:00:00.000Z",
  details: "Community outreach social",
  id: otherId,
  location: venue.name,
  otherEventAudience: { type: "everyone" },
  otherEventRsvpMode: "optional",
  otherEventStaffingGoal: null,
  rsvpDeadlineDate: null,
  rsvpDeadlinePassed: false,
  startsAt: "2026-12-05T19:00:00.000Z",
  title: "Community Social",
  type: "Other",
  updatedAt: "2026-01-01T00:00:00.000Z",
  venueId,
});

const rehearsalEvent: OrganizationEvent = organizationEventSchema.parse({
  callTime: "17:45",
  createdAt: "2026-01-01T00:00:00.000Z",
  details: "Weekly rehearsal",
  id: rehearsalId,
  location: venue.name,
  parentPerformanceId: perfId,
  rsvpDeadlineDate: null,
  rsvpDeadlinePassed: false,
  startsAt: "2026-11-14T23:00:00.000Z",
  title: "Parade Rehearsal",
  type: "Rehearsal",
  updatedAt: "2026-01-01T00:00:00.000Z",
  venueId,
});

beforeEach(() => {
  resetEventEditorMocks();
  vi.mocked(listOrganizationEvents).mockResolvedValue([
    performanceEvent,
    otherEvent,
    rehearsalEvent,
  ]);
  vi.mocked(listOrganizationVenues).mockResolvedValue([venue]);
  vi.mocked(getOrganizationCalendarSettings).mockResolvedValue({
    timezone: "America/New_York",
  });
  vi.mocked(getAuthRosterConfiguration).mockResolvedValue({
    attendanceReportWarningThreshold: 1,
    onBreakTimeoutDays: 365,
    onBreakTimeoutEnabled: true,
    performerLabel: "Performer",
    rehearsalAttendanceReportsEnabled: true,
    rosterStructure: "sections_only",
    rsvpEmergencyCancelEnabled: true,
    rsvpExpiryEnabled: true,
    rsvpFollowUpEnabled: true,
    rsvpFollowUpLeadHours: 48,
    sections: [{ code: "S", color: "#123456", name: "Soprano", trackOnly: false }],
    statusAutomationEnabled: true,
    statusAutomationMissThreshold: 3,
    statusAutomationRecoveryEnabled: true,
    voiceParts: [{ fullName: "Soprano", label: "S", sectionCode: "S" }],
  });
  vi.mocked(updateOrganizationEvent).mockReset();
});

describe("EventsPage RSVP deep-link and returnTo round-trip", () => {
  it("opens Performance event to RSVP section, invalidates RSVP queries on save, and returns to /admin/rsvp", async () => {
    const user = userEvent.setup();
    const navigate = vi.fn();
    const updatedEvent: OrganizationEvent = {
      ...performanceEvent,
      rsvpDeadlineDate: "2026-11-18",
    };
    vi.mocked(updateOrganizationEvent).mockResolvedValue(updatedEvent);

    const queryClient = new QueryClient();
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    render(
      <QueryClientProvider client={queryClient}>
        <EventsPage
          enabled
          initialEventId={perfId}
          initialSection="rsvp"
          navigate={navigate}
          returnTo={`/admin/rsvp?eventId=${perfId}`}
        />
      </QueryClientProvider>,
    );

    const dialog = await screen.findByRole("dialog", { name: "Edit event" });
    expect(within(dialog).getByRole("tab", { name: /RSVPs & reminders/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(within(dialog).getByRole("button", { name: "Back to RSVPs" })).toBeInTheDocument();

    const deadlineInput = within(dialog).getByLabelText(/Member RSVP deadline/);
    await user.clear(deadlineInput);
    await user.type(deadlineInput, "2026-11-18");

    await user.click(within(dialog).getByRole("button", { name: "Save event" }));

    await waitFor(() => {
      expect(vi.mocked(updateOrganizationEvent)).toHaveBeenCalledWith(
        perfId,
        expect.objectContaining({ rsvpDeadlineDate: "2026-11-18" }),
      );
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.organization.events,
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.organization.attendance(perfId),
    });
    expect(navigate).toHaveBeenCalledWith(`/admin/rsvp?eventId=${perfId}`);
  });

  it("opens Other event to RSVP section and returns to /admin/rsvp when Back to RSVPs is clicked", async () => {
    const user = userEvent.setup();
    const navigate = vi.fn();

    render(
      <QueryClientProvider client={new QueryClient()}>
        <EventsPage
          enabled
          initialEventId={otherId}
          initialSection="rsvp"
          navigate={navigate}
          returnTo={`/admin/rsvp?eventId=${otherId}`}
        />
      </QueryClientProvider>,
    );

    const dialog = await screen.findByRole("dialog", { name: "Edit event" });
    expect(within(dialog).getByRole("tab", { name: /RSVPs & reminders/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(within(dialog).getByLabelText("RSVP mode")).toHaveValue("optional");

    await user.click(within(dialog).getByRole("button", { name: "Back to RSVPs" }));
    expect(navigate).toHaveBeenCalledWith(`/admin/rsvp?eventId=${otherId}`);
  });

  it("renders recoverable alert and ← Back to RSVPs link for missing or Rehearsal events", async () => {
    const navigate = vi.fn();

    const { unmount } = render(
      <QueryClientProvider client={new QueryClient()}>
        <EventsPage
          enabled
          initialEventId={rehearsalId}
          initialSection="rsvp"
          navigate={navigate}
          returnTo="/admin/rsvp"
        />
      </QueryClientProvider>,
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Rehearsals do not have separate RSVP settings.",
    );
    expect(screen.queryByRole("dialog", { name: "Edit event" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "← Back to RSVPs" })).toHaveAttribute(
      "href",
      "/admin/rsvp",
    );

    unmount();

    render(
      <QueryClientProvider client={new QueryClient()}>
        <EventsPage
          enabled
          initialEventId="00000000-0000-4000-8000-000000000000"
          initialSection="rsvp"
          navigate={navigate}
          returnTo="/admin/rsvp"
        />
      </QueryClientProvider>,
    );

    expect(await screen.findByRole("alert")).toHaveTextContent("could not be found");
    expect(screen.getByRole("link", { name: "← Back to RSVPs" })).toBeInTheDocument();
  });
});

describe("EventsPage bulk rehearsals past event filtering", () => {
  it("hides past performances by default and defaults to the earliest upcoming performance", async () => {
    const user = userEvent.setup();
    const pastPerformance = organizationEventSchema.parse({
      ...performanceEvent,
      id: "55555555-5555-4555-8555-555555555555",
      startsAt: "2022-03-27T20:00:00.000Z",
      title: "Animal Crackers",
    });
    const upcomingPerformance = organizationEventSchema.parse({
      ...performanceEvent,
      id: "66666666-6666-4666-8666-666666666666",
      startsAt: "2099-05-10T20:00:00.000Z",
      title: "Spring Showcase",
    });
    vi.mocked(listOrganizationEvents).mockResolvedValue([pastPerformance, upcomingPerformance]);

    render(
      <QueryClientProvider client={new QueryClient()}>
        <EventsPage enabled />
      </QueryClientProvider>,
    );

    const bulkButton = await screen.findByRole("button", { name: "Bulk add rehearsals" });
    await waitFor(() => {
      expect(bulkButton).toBeEnabled();
    });
    await user.click(bulkButton);

    const dialog = await screen.findByRole("dialog", { name: "Bulk add rehearsals" });
    const targetSelect = within(dialog).getByRole("combobox", { name: "Target performance" });
    expect(targetSelect).toHaveValue(upcomingPerformance.id);
    expect(within(targetSelect).queryByRole("option", { name: /Animal Crackers/ })).toBeNull();
    expect(within(targetSelect).getByRole("option", { name: /Spring Showcase/ })).toBeVisible();

    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("checkbox", { name: "Show past events" }));
    await user.click(screen.getByRole("button", { name: "Bulk add rehearsals" }));

    const dialogWithPast = await screen.findByRole("dialog", { name: "Bulk add rehearsals" });
    const targetSelectWithPast = within(dialogWithPast).getByRole("combobox", {
      name: "Target performance",
    });
    expect(targetSelectWithPast).toHaveValue(upcomingPerformance.id);
    expect(
      within(targetSelectWithPast).getByRole("option", { name: /Animal Crackers/ }),
    ).toBeInTheDocument();
  });

  it("disables Bulk add rehearsals when only past performances exist and Show past events is unchecked", async () => {
    const user = userEvent.setup();
    const pastPerformance = organizationEventSchema.parse({
      ...performanceEvent,
      id: "77777777-7777-4777-8777-777777777777",
      startsAt: "2022-03-27T20:00:00.000Z",
      title: "Animal Crackers",
    });
    vi.mocked(listOrganizationEvents).mockResolvedValue([pastPerformance]);

    render(
      <QueryClientProvider client={new QueryClient()}>
        <EventsPage enabled />
      </QueryClientProvider>,
    );

    const bulkButton = await screen.findByRole("button", { name: "Bulk add rehearsals" });
    expect(bulkButton).toBeDisabled();

    await user.click(screen.getByRole("checkbox", { name: "Show past events" }));
    expect(bulkButton).toBeEnabled();
  });

  it("exposes Bulk add rehearsals in the Performance overflow menu pre-targeted to that performance", async () => {
    const user = userEvent.setup();
    const firstUpcoming = organizationEventSchema.parse({
      ...performanceEvent,
      id: "88888888-8888-4888-8888-888888888888",
      startsAt: "2099-04-01T20:00:00.000Z",
      title: "April Gala",
    });
    const secondUpcoming = organizationEventSchema.parse({
      ...performanceEvent,
      id: "99999999-9999-4999-8999-999999999999",
      startsAt: "2099-06-01T20:00:00.000Z",
      title: "June Concert",
    });
    const upcomingOther = organizationEventSchema.parse({
      ...otherEvent,
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      startsAt: "2099-05-01T20:00:00.000Z",
      title: "May Social",
    });
    vi.mocked(listOrganizationEvents).mockResolvedValue([
      firstUpcoming,
      upcomingOther,
      secondUpcoming,
    ]);

    render(
      <QueryClientProvider client={new QueryClient()}>
        <EventsPage enabled />
      </QueryClientProvider>,
    );

    expect(await screen.findByRole("button", { name: "New event" })).toBeVisible();
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Bulk add rehearsals" })).toBeEnabled();
    });

    const [otherOverflow] = screen.getAllByRole("button", { name: "More actions for May Social" });
    if (!otherOverflow) throw new Error("Expected overflow button for May Social");
    await user.click(otherOverflow);
    expect(screen.queryByRole("menuitem", { name: "Bulk add rehearsals" })).toBeNull();
    await user.keyboard("{Escape}");

    const [perfOverflow] = screen.getAllByRole("button", {
      name: "More actions for June Concert",
    });
    if (!perfOverflow) throw new Error("Expected overflow button for June Concert");
    await user.click(perfOverflow);
    await user.click(await screen.findByRole("menuitem", { name: "Bulk add rehearsals" }));

    const dialog = await screen.findByRole("dialog", { name: "Bulk add rehearsals" });
    expect(within(dialog).getByRole("combobox", { name: "Target performance" })).toHaveValue(
      secondUpcoming.id,
    );
  });

  it("previews the computed start date and supports scheduling by start date", async () => {
    const user = userEvent.setup();
    const springPerformance = organizationEventSchema.parse({
      ...performanceEvent,
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      startsAt: "2027-05-06T23:00:00.000Z", // Thu May 6, 2027 7:00 PM EDT
      title: "Ham & Eggs 2027 Thursday",
    });
    vi.mocked(listOrganizationEvents).mockResolvedValue([springPerformance]);
    vi.mocked(getOrganizationCalendarSettings).mockResolvedValue({
      timezone: "America/New_York",
    });
    vi.mocked(createOrganizationEvent).mockImplementation((request) =>
      Promise.resolve(
        organizationEventSchema.parse({
          ...springPerformance,
          id: crypto.randomUUID(),
          parentPerformanceId: request.parentPerformanceId,
          startsAt: request.startsAt,
          title: request.title,
          type: request.type,
          venueId: request.venueId,
        }),
      ),
    );

    render(
      <QueryClientProvider client={new QueryClient()}>
        <EventsPage enabled />
      </QueryClientProvider>,
    );

    const bulkButton = await screen.findByRole("button", { name: "Bulk add rehearsals" });
    await waitFor(() => {
      expect(bulkButton).toBeEnabled();
    });
    await user.click(bulkButton);

    const dialog = await screen.findByRole("dialog", { name: "Bulk add rehearsals" });
    const titleInput = within(dialog).getByLabelText("Rehearsal title *");
    expect(titleInput).toHaveValue("Ham & Eggs 2027 Thursday rehearsal");
    await user.clear(titleInput);
    await user.type(titleInput, "Ham & Eggs 2027 rehearsal");
    expect(within(dialog).getByText("Choose a day of the week to preview dates.")).toBeVisible();

    await user.selectOptions(within(dialog).getByRole("combobox", { name: "Day of week" }), "1");
    await waitFor(() => {
      expect(within(dialog).getByRole("status")).toHaveTextContent(
        /First rehearsal:.*Mar 15, 2027/,
      );
    });
    expect(within(dialog).getByRole("status")).toHaveTextContent(/Last:.*May 3, 2027/);
    expect(within(dialog).getByRole("status")).toHaveTextContent(
      "8 weekly rehearsals named “Ham & Eggs 2027 rehearsal” leading up to Ham & Eggs 2027 Thursday.",
    );

    // Switch to Start date mode and confirm it pre-fills the computed start date
    await user.click(within(dialog).getByRole("radio", { name: "Start date" }));
    const startDateInput = within(dialog).getByLabelText("First rehearsal date");
    expect(startDateInput).toHaveValue("2027-03-15");

    // Pick a later start date (3 Mondays before May 6: Apr 19, Apr 26, May 3)
    await user.clear(startDateInput);
    await user.type(startDateInput, "2027-04-19");
    await waitFor(() => {
      expect(within(dialog).getByRole("status")).toHaveTextContent(
        "3 weekly rehearsals named “Ham & Eggs 2027 rehearsal” leading up to Ham & Eggs 2027 Thursday.",
      );
    });

    // Switch back to Number of rehearsals and confirm Count syncs to 3
    await user.click(within(dialog).getByRole("radio", { name: "Number of rehearsals" }));
    expect(within(dialog).getByRole("spinbutton", { name: "Count" })).toHaveValue(3);

    // Switch back to Start date and submit
    await user.click(within(dialog).getByRole("radio", { name: "Start date" }));
    await user.selectOptions(
      within(dialog).getByRole("combobox", { name: "Rehearsal venue *" }),
      venueId,
    );
    await user.click(within(dialog).getByRole("button", { name: "Generate rehearsals" }));

    await waitFor(() => {
      expect(createOrganizationEvent).toHaveBeenCalledTimes(3);
    });
    expect(
      vi.mocked(createOrganizationEvent).mock.calls.map(([request]) => ({
        startsAt: request.startsAt,
        title: request.title,
      })),
    ).toEqual([
      { startsAt: "2027-04-19T23:00:00.000Z", title: "Ham & Eggs 2027 rehearsal" },
      { startsAt: "2027-04-26T23:00:00.000Z", title: "Ham & Eggs 2027 rehearsal" },
      { startsAt: "2027-05-03T23:00:00.000Z", title: "Ham & Eggs 2027 rehearsal" },
    ]);
  });

  it("supports selecting multiple events and bulk archiving them with confirmation", async () => {
    const user = userEvent.setup();
    const firstRehearsal = organizationEventSchema.parse({
      ...otherEvent,
      id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      startsAt: "2099-03-01T23:00:00.000Z",
      title: "Rehearsal One",
      type: "Rehearsal",
    });
    const secondRehearsal = organizationEventSchema.parse({
      ...otherEvent,
      id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      startsAt: "2099-03-08T23:00:00.000Z",
      title: "Rehearsal Two",
      type: "Rehearsal",
    });
    vi.mocked(listOrganizationEvents).mockResolvedValue([firstRehearsal, secondRehearsal]);
    vi.mocked(archiveOrganizationEvent).mockResolvedValue(undefined);

    render(
      <QueryClientProvider client={new QueryClient()}>
        <EventsPage enabled />
      </QueryClientProvider>,
    );

    const selectAll = await screen.findByRole("checkbox", { name: "Select all visible events" });
    await user.click(selectAll);

    const bulkBar = await screen.findByRole("region", { name: "Bulk event actions" });
    expect(bulkBar).toHaveTextContent("2 events selected");

    await user.click(within(bulkBar).getByRole("button", { name: "Archive selected" }));
    const confirmDialog = await screen.findByRole("dialog", { name: "Archive 2 events?" });
    expect(within(confirmDialog).getByText("Rehearsal One")).toBeVisible();
    expect(within(confirmDialog).getByText("Rehearsal Two")).toBeVisible();

    await user.click(within(confirmDialog).getByRole("button", { name: "Archive 2 events" }));
    await waitFor(() => {
      expect(archiveOrganizationEvent).toHaveBeenCalledTimes(2);
    });
    expect(archiveOrganizationEvent).toHaveBeenCalledWith(firstRehearsal.id);
    expect(archiveOrganizationEvent).toHaveBeenCalledWith(secondRehearsal.id);
    expect(await screen.findByText("2 events archived.")).toBeVisible();
  });
});
