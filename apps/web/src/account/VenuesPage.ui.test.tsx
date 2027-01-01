import type { OrganizationVenue } from "@choir/contracts";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createOrganizationVenue, listOrganizationVenues } from "../api/events";
import { renderWithQueryClient } from "../shared/queryTestUtils";
import { VenuesPage } from "./VenuesPage";

vi.mock("../api/events", () => ({
  createOrganizationVenue: vi.fn(),
  deleteOrganizationVenue: vi.fn(),
  listOrganizationVenues: vi.fn(),
  updateOrganizationVenue: vi.fn(),
}));

const existingVenue: OrganizationVenue = {
  address: "123 Main St",
  createdAt: "2026-01-01T00:00:00.000Z",
  id: "venue-1",
  name: "Town Hall",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

describe("VenuesPage returnTo flow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listOrganizationVenues).mockResolvedValue([existingVenue]);
  });

  it("opens the create dialog when initialAction is create and lets users return to the event after saving", async () => {
    const user = userEvent.setup();
    const navigate = vi.fn();
    vi.mocked(createOrganizationVenue).mockResolvedValue({
      address: "3901 N High St",
      createdAt: "2026-01-02T00:00:00.000Z",
      id: "venue-2",
      name: "Whetstone Park of Roses",
      updatedAt: "2026-01-02T00:00:00.000Z",
    });

    renderWithQueryClient(
      <VenuesPage
        enabled={true}
        initialAction="create"
        navigate={navigate}
        returnTo="/admin/events?eventId=event-1&section=schedule"
      />,
    );

    expect(await screen.findByRole("dialog", { name: "Add venue" })).toBeInTheDocument();

    await user.type(screen.getByLabelText("Name"), "Whetstone Park of Roses");
    await user.type(screen.getByLabelText("Address"), "3901 N High St");
    await user.click(screen.getByRole("button", { name: "Create venue" }));

    await waitFor(() => {
      expect(createOrganizationVenue).toHaveBeenCalledWith(
        "Whetstone Park of Roses",
        "3901 N High St",
      );
    });

    expect(await screen.findByText("Venue created.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Back to event →" }));
    expect(navigate).toHaveBeenCalledWith("/admin/events?eventId=event-1&section=schedule");
  });

  it("renders a back link in the heading when returnTo is present", async () => {
    const user = userEvent.setup();
    const navigate = vi.fn();

    renderWithQueryClient(
      <VenuesPage
        enabled={true}
        navigate={navigate}
        returnTo="/admin/events?eventId=event-1&section=schedule"
      />,
    );

    const backButton = await screen.findByRole("button", { name: "← Back to event" });
    await user.click(backButton);
    expect(navigate).toHaveBeenCalledWith("/admin/events?eventId=event-1&section=schedule");
  });
});
