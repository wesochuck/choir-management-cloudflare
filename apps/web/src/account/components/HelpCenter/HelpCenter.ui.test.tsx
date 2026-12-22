import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { HelpViewerContext } from "../../help/types";
import { HelpCenterPage } from "./HelpCenterPage";
import { HelpDrawer } from "./HelpDrawer";

const adminViewer: HelpViewerContext = {
  audiences: new Set(["account", "member", "admin", "owner"]),
  isPlatformReadOnly: false,
  modules: [{ enabled: false, id: "ticketing", label: "Ticketing" }],
  performerLabel: "Musician",
  rosterStructure: "sections_only",
};

const memberViewer: HelpViewerContext = {
  audiences: new Set(["account", "member"]),
  isPlatformReadOnly: false,
  modules: [{ enabled: true, id: "seating", label: "Seating" }],
  performerLabel: "Singer",
  rosterStructure: "sections_with_parts",
};

describe("HelpDrawer & HelpCenterPage", () => {
  it("opens contextual help for the active route and closes on allowed interactive navigation", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onNavigate = vi.fn().mockResolvedValue(true);

    render(
      <HelpDrawer
        onClose={onClose}
        onNavigate={onNavigate}
        open
        route={{ pathname: "/admin/rsvp", search: "" }}
        viewer={adminViewer}
      />,
    );

    expect(
      screen.getByRole("heading", { name: /Events, RSVP Deadlines & Attendance Reconciliation/i }),
    ).toBeInTheDocument();

    const firstEventsLink = screen.getAllByRole("link", { name: /Manage Events/i })[0];
    expect(firstEventsLink).toBeDefined();
    if (firstEventsLink) await user.click(firstEventsLink);
    expect(onNavigate).toHaveBeenCalledWith("/admin/events");
    expect(onClose).toHaveBeenCalled();
  });

  it("supports full-text search with Back navigation and inline glossary definitions inside the drawer", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onNavigate = vi.fn().mockResolvedValue(true);

    render(
      <HelpDrawer
        onClose={onClose}
        onNavigate={onNavigate}
        open
        route={{ pathname: "/admin/rsvp", search: "" }}
        viewer={adminViewer}
      />,
    );

    // Inline glossary button opens a definition without closing the drawer
    const rsvpTerm = screen.getByRole("button", { name: "RSVP Deadline" });
    await user.click(rsvpTerm);
    expect(screen.getByRole("region", { name: "RSVP Deadline" })).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    // Full-text search matches body/step text and jumps in-drawer with a Back button
    await user.type(screen.getByLabelText("Search help guides"), "double-counted");
    expect(screen.getByText(/Matching section:/i)).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: /Seasons, Online Dues & Recording Cash Payments/i }),
    );
    expect(
      screen.getByRole("heading", { name: /Seasons, Online Dues & Recording Cash Payments/i }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Back to previous help guide/i }));
    expect(
      screen.getByRole("heading", { name: /Events, RSVP Deadlines & Attendance Reconciliation/i }),
    ).toBeInTheDocument();
  });

  it("keeps the drawer open if navigation is blocked by unsaved changes", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onNavigate = vi.fn().mockResolvedValue(false);

    render(
      <HelpDrawer
        onClose={onClose}
        onNavigate={onNavigate}
        open
        route={{ pathname: "/admin/rsvp", search: "" }}
        viewer={adminViewer}
      />,
    );

    const firstEventsLink = screen.getAllByRole("link", { name: /Manage Events/i })[0];
    expect(firstEventsLink).toBeDefined();
    if (firstEventsLink) await user.click(firstEventsLink);
    expect(onNavigate).toHaveBeenCalledWith("/admin/events");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("renders disabled-module affordance with Enable module link and Glossary search", async () => {
    const user = userEvent.setup();
    const onNavigate = vi.fn();

    const { rerender } = render(
      <HelpCenterPage
        onNavigate={onNavigate}
        pathname="/help/ticketing-donations-dues"
        viewer={adminViewer}
      />,
    );

    expect(screen.getAllByText("Module disabled").length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: "Enable module" }).length).toBeGreaterThan(0);

    rerender(
      <HelpCenterPage onNavigate={onNavigate} pathname="/help/glossary" viewer={adminViewer} />,
    );

    const searchInput = screen.getByLabelText("Filter glossary terms");
    await user.type(searchInput, "On Break Timeout");
    expect(screen.getByRole("heading", { name: "On Break Timeout" })).toBeInTheDocument();
  });

  it("shows member-accessible link on Seating guide and Start here cards on /help", () => {
    const onNavigate = vi.fn();
    const { rerender } = render(
      <HelpCenterPage
        onNavigate={onNavigate}
        pathname="/help/seating-and-formations"
        viewer={memberViewer}
      />,
    );
    expect(screen.getAllByRole("link", { name: /My Schedule/i }).length).toBeGreaterThan(0);

    rerender(<HelpCenterPage onNavigate={onNavigate} pathname="/help" viewer={memberViewer} />);
    expect(screen.getByRole("heading", { name: "Start here" })).toBeInTheDocument();
  });
});
