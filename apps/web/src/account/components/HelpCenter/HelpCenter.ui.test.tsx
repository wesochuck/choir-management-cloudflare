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
});
