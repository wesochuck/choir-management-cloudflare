import type { OrganizationEvent, OrganizationEventRequest } from "@choir/contracts";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithQueryClient as render } from "../../../shared/queryTestUtils";
import { EventEditorDialog } from "./dialogs";
import {
  resetEventEditorMocks,
  stateWithVenues,
  switchToSection,
  venueHall,
} from "./EventEditorDialog/testHarness";
import { emptyEvent } from "./utils";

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
    createOrganizationVenue: vi.fn(),
    listOrganizationVenues: vi.fn(),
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

beforeEach(() => {
  resetEventEditorMocks();
});

describe("EventEditorDialog ticketing section and returnTo navigation", () => {
  it("renders ticket sales section with heading for Performance events", async () => {
    const performanceEvent: OrganizationEventRequest = {
      ...emptyEvent,
      isTicketingEnabled: true,
      type: "Performance",
      venueId: venueHall.id,
      rsvpDeadlineDate: "2026-10-10",
    };

    render(
      <EventEditorDialog
        busy={false}
        dialogOpen={true}
        editingId="event-perf-1"
        error={null}
        event={performanceEvent}
        eventStart="2028-12-01T19:00"
        graphicFile={null}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        setEvent={vi.fn()}
        setEventStart={vi.fn()}
        setGraphicFile={vi.fn()}
        state={stateWithVenues([venueHall])}
      />,
    );
    await switchToSection(/Ticket sales/);

    const section = document.getElementById("event-editor-section-tickets");
    expect(section).toBeInTheDocument();
    expect(section).toHaveAttribute("data-section", "tickets");
    expect(screen.getByRole("heading", { level: 3, name: /Ticket sales/i })).toBeInTheDocument();
    expect(screen.getByLabelText("Ticket capacity")).toBeInTheDocument();
    expect(screen.getByLabelText("Advance price (USD)")).toBeInTheDocument();
    expect(screen.getByLabelText("Day-of price (USD)")).toBeInTheDocument();
  });

  it("renders Back to Ticketing button when clean and returnTo points to ticketing", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const performanceEvent: OrganizationEventRequest = {
      ...emptyEvent,
      isTicketingEnabled: true,
      title: "Same Title",
      type: "Performance",
      venueId: venueHall.id,
      rsvpDeadlineDate: "2026-10-10",
    };

    // Render clean: event matches initial draft by using same title twice via key remount.
    // The dialog captures initialDraft on mount, so a freshly mounted clean dialog shows Back.
    render(
      <EventEditorDialog
        busy={false}
        dialogOpen={true}
        editingId="event-perf-1"
        error={null}
        event={performanceEvent}
        eventStart="2028-12-01T19:00"
        graphicFile={null}
        onClose={onClose}
        onSubmit={vi.fn()}
        returnTo="/admin/tickets?eventId=event-perf-1"
        setEvent={vi.fn()}
        setEventStart={vi.fn()}
        setGraphicFile={vi.fn()}
        state={stateWithVenues([venueHall])}
      />,
    );

    // Force clean by ensuring no dirty: initialDraft equals event on first mount.
    // The component's initialDraft is captured once, so this render is clean.
    const backButton = await screen.findByRole("button", { name: "Back to Ticketing" });
    expect(backButton).toBeInTheDocument();

    await user.click(backButton);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("renders save bar instead of Back to Ticketing when form has unsaved changes", () => {
    const initialEvent: OrganizationEventRequest = {
      ...emptyEvent,
      title: "Initial Title",
      type: "Performance",
      venueId: venueHall.id,
      rsvpDeadlineDate: "2026-10-10",
    };
    const modifiedEvent: OrganizationEventRequest = {
      ...initialEvent,
      title: "Changed Title",
    };

    const { rerender } = render(
      <EventEditorDialog
        busy={false}
        dialogOpen={true}
        editingId="event-perf-1"
        error={null}
        event={initialEvent}
        eventStart="2028-12-01T19:00"
        graphicFile={null}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        returnTo="/admin/tickets?eventId=event-perf-1"
        setEvent={vi.fn()}
        setEventStart={vi.fn()}
        setGraphicFile={vi.fn()}
        state={stateWithVenues([venueHall])}
      />,
    );

    // Initially clean, Back should be present. Then rerender with modified title to simulate dirty.
    // Note: initialDraft is captured once, so second render with different title becomes dirty.
    rerender(
      <EventEditorDialog
        busy={false}
        dialogOpen={true}
        editingId="event-perf-1"
        error={null}
        event={modifiedEvent}
        eventStart="2028-12-01T19:00"
        graphicFile={null}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        returnTo="/admin/tickets?eventId=event-perf-1"
        setEvent={vi.fn()}
        setEventStart={vi.fn()}
        setGraphicFile={vi.fn()}
        state={stateWithVenues([venueHall])}
      />,
    );

    expect(screen.queryByRole("button", { name: "Back to Ticketing" })).not.toBeInTheDocument();
    expect(screen.getAllByText("Unsaved changes").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Save event" })).toBeInTheDocument();
  });

  it("selects Ticket Sales section when initialSection is tickets", () => {
    vi.useFakeTimers();
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    const performanceEvent: OrganizationEventRequest = {
      ...emptyEvent,
      isTicketingEnabled: true,
      type: "Performance",
      venueId: venueHall.id,
      rsvpDeadlineDate: "2026-10-10",
    };

    render(
      <EventEditorDialog
        busy={false}
        dialogOpen={true}
        editingId="event-perf-1"
        error={null}
        event={performanceEvent}
        eventStart="2028-12-01T19:00"
        graphicFile={null}
        initialSection="tickets"
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        setEvent={vi.fn()}
        setEventStart={vi.fn()}
        setGraphicFile={vi.fn()}
        state={stateWithVenues([venueHall])}
      />,
    );

    vi.advanceTimersByTime(100);
    expect(screen.getByRole("tab", { name: /Ticket sales/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    const capacityInput = document.getElementById("events-page-capacity");
    expect(document.activeElement).toBe(capacityInput);
    vi.useRealTimers();
  });

  it("exposes mobile Event section dropdown synchronized to sidebar state", async () => {
    const user = userEvent.setup();
    const performanceEvent: OrganizationEventRequest = {
      ...emptyEvent,
      title: "Mobile Sync",
      type: "Performance",
      venueId: venueHall.id,
      rsvpDeadlineDate: "2026-10-10",
    };
    render(
      <EventEditorDialog
        busy={false}
        dialogOpen={true}
        editingId={null}
        error={null}
        event={performanceEvent}
        eventStart="2028-12-01T19:00"
        graphicFile={null}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        setEvent={vi.fn()}
        setEventStart={vi.fn()}
        setGraphicFile={vi.fn()}
        state={stateWithVenues([venueHall])}
      />,
    );
    const select = screen.getByLabelText("Event section");
    await user.selectOptions(select, "rsvp");
    expect(screen.getByRole("tab", { name: /RSVPs & reminders/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByLabelText(/Member RSVP deadline/)).toBeInTheDocument();
    const region = within(screen.getByRole("region", { name: /Event editor save bar/ }));
    expect(region.getByRole("button", { name: /Create event|Save event/ })).toBeInTheDocument();
  });

  it("renders View ticket sales link for saved ticketed Performances and navigates on click", async () => {
    const user = userEvent.setup();
    const navigate = vi.fn();
    const performanceEvent: OrganizationEventRequest = {
      ...emptyEvent,
      isTicketingEnabled: true,
      title: "2026 Christmas Concert",
      type: "Performance",
      venueId: venueHall.id,
      rsvpDeadlineDate: "2026-10-10",
    };

    render(
      <EventEditorDialog
        busy={false}
        dialogOpen={true}
        editingId="event-perf-1"
        error={null}
        event={performanceEvent}
        eventStart="2028-12-01T19:00"
        graphicFile={null}
        initialSection="tickets"
        navigate={navigate}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        setEvent={vi.fn()}
        setEventStart={vi.fn()}
        setGraphicFile={vi.fn()}
        state={stateWithVenues([venueHall])}
      />,
    );

    const salesLink = screen.getByRole("link", { name: "View ticket sales →" });
    expect(salesLink).toHaveAttribute("href", "/admin/tickets?eventId=event-perf-1");

    await user.click(salesLink);
    expect(navigate).toHaveBeenCalledWith("/admin/tickets?eventId=event-perf-1");
  });

  it("omits View ticket sales link for new events, non-ticketed events, unsaved ticketing enablement, or without ticketing access", () => {
    const baseState = stateWithVenues([venueHall]);
    if (baseState.status !== "ready") throw new Error("Expected ready state");
    const savedDisabledEvent: OrganizationEvent = {
      ...emptyEvent,
      createdAt: "2026-01-01T00:00:00.000Z",
      id: "event-unsaved-ticketing",
      isCanceled: false,
      isTicketingEnabled: false,
      rsvpDeadlineAt: null,
      rsvpDeadlinePassed: false,
      rsvpSelfServiceOpen: false,
      startsAt: "2028-12-01T19:00:00.000Z",
      ticketSlug: null,
      title: "Spring Concert",
      type: "Performance",
      updatedAt: "2026-01-01T00:00:00.000Z",
      venueId: venueHall.id,
    };
    const performanceEvent: OrganizationEventRequest = {
      ...emptyEvent,
      isTicketingEnabled: true,
      title: "Spring Concert",
      type: "Performance",
      venueId: venueHall.id,
      rsvpDeadlineDate: "2026-10-10",
    };

    // New (unsaved) event
    const { rerender } = render(
      <EventEditorDialog
        busy={false}
        dialogOpen={true}
        editingId={null}
        error={null}
        event={performanceEvent}
        eventStart="2028-12-01T19:00"
        graphicFile={null}
        initialSection="tickets"
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        setEvent={vi.fn()}
        setEventStart={vi.fn()}
        setGraphicFile={vi.fn()}
        state={baseState}
      />,
    );
    expect(screen.queryByRole("link", { name: "View ticket sales →" })).not.toBeInTheDocument();

    // Ticketing disabled in form
    rerender(
      <EventEditorDialog
        busy={false}
        dialogOpen={true}
        editingId="event-perf-1"
        error={null}
        event={{ ...performanceEvent, isTicketingEnabled: false }}
        eventStart="2028-12-01T19:00"
        graphicFile={null}
        initialSection="tickets"
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        setEvent={vi.fn()}
        setEventStart={vi.fn()}
        setGraphicFile={vi.fn()}
        state={baseState}
      />,
    );
    expect(screen.queryByRole("link", { name: "View ticket sales →" })).not.toBeInTheDocument();

    // Ticketing toggled on in form, but not yet saved on server
    rerender(
      <EventEditorDialog
        busy={false}
        dialogOpen={true}
        editingId="event-unsaved-ticketing"
        error={null}
        event={performanceEvent}
        eventStart="2028-12-01T19:00"
        graphicFile={null}
        initialSection="tickets"
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        setEvent={vi.fn()}
        setEventStart={vi.fn()}
        setGraphicFile={vi.fn()}
        state={{ ...baseState, events: [savedDisabledEvent] }}
      />,
    );
    expect(screen.queryByRole("link", { name: "View ticket sales →" })).not.toBeInTheDocument();

    // User lacks ticketing module access
    rerender(
      <EventEditorDialog
        busy={false}
        canManageTicketing={false}
        dialogOpen={true}
        editingId="event-perf-1"
        error={null}
        event={performanceEvent}
        eventStart="2028-12-01T19:00"
        graphicFile={null}
        initialSection="tickets"
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        setEvent={vi.fn()}
        setEventStart={vi.fn()}
        setGraphicFile={vi.fn()}
        state={baseState}
      />,
    );
    expect(screen.queryByRole("link", { name: "View ticket sales →" })).not.toBeInTheDocument();
  });

  it("prompts before discarding unsaved changes when clicking View ticket sales", async () => {
    const user = userEvent.setup();
    const navigate = vi.fn();
    const initialEvent: OrganizationEventRequest = {
      ...emptyEvent,
      isTicketingEnabled: true,
      title: "2026 Christmas Concert",
      type: "Performance",
      venueId: venueHall.id,
      rsvpDeadlineDate: "2026-10-10",
    };

    const { rerender } = render(
      <EventEditorDialog
        busy={false}
        dialogOpen={true}
        editingId="event-perf-1"
        error={null}
        event={initialEvent}
        eventStart="2028-12-01T19:00"
        graphicFile={null}
        initialSection="tickets"
        navigate={navigate}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        setEvent={vi.fn()}
        setEventStart={vi.fn()}
        setGraphicFile={vi.fn()}
        state={stateWithVenues([venueHall])}
      />,
    );

    rerender(
      <EventEditorDialog
        busy={false}
        dialogOpen={true}
        editingId="event-perf-1"
        error={null}
        event={{ ...initialEvent, ticketCapacity: 550 }}
        eventStart="2028-12-01T19:00"
        graphicFile={null}
        initialSection="tickets"
        navigate={navigate}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        setEvent={vi.fn()}
        setEventStart={vi.fn()}
        setGraphicFile={vi.fn()}
        state={stateWithVenues([venueHall])}
      />,
    );

    await user.click(screen.getByRole("link", { name: "View ticket sales →" }));
    expect(await screen.findByText("Discard unsaved changes?")).toBeInTheDocument();
    expect(navigate).not.toHaveBeenCalled();

    // Cancel keeps user in dialog
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(navigate).not.toHaveBeenCalled();

    // Confirm discard navigates to ticket sales
    await user.click(screen.getByRole("link", { name: "View ticket sales →" }));
    await user.click(await screen.findByRole("button", { name: "Discard changes" }));
    expect(navigate).toHaveBeenCalledWith("/admin/tickets?eventId=event-perf-1");
  });
});
