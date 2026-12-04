import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";
import type { ModuleState } from "@choir/contracts";

import { AppLink, Navigation, SidebarWorkspaceHeading } from "./navigation";
import type { NavigationGroup } from "./types";
import { memberGroups, organizationGroups, pageDescription, routeHasModule } from "./utils";
import { renderOrganizationPage, workspaceNavigation } from "./workspacesUtils";

const groups: readonly NavigationGroup[] = [
  {
    label: "Overview",
    items: [
      { href: "/admin", label: "Admin overview" },
      { href: "/admin/roster", label: "Roster" },
    ],
  },
  {
    label: "Settings",
    items: [
      { href: "/admin/settings", label: "Organization settings" },
      { href: "/admin/settings/modules", label: "Modules" },
    ],
  },
];

function currentLinks(): readonly HTMLAnchorElement[] {
  return [...document.querySelectorAll<HTMLAnchorElement>('a[aria-current="page"]')];
}

describe("sidebar navigation behavior", () => {
  it("shows member icons and supports collapsing groups and revealing the active destination", () => {
    const navigate = vi.fn();
    const { rerender } = render(
      <Navigation memberStyle groups={memberGroups} navigate={navigate} pathname="/dashboard" />,
    );
    expect(screen.getAllByRole("link")).toHaveLength(7);
    for (const link of screen.getAllByRole("link")) {
      expect(link.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    }
    const membership = screen.getByRole("button", { name: "Your membership" });
    fireEvent.click(membership);
    expect(membership).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("link", { name: "My schedule" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Practice" })).toBeVisible();
    rerender(
      <Navigation memberStyle groups={memberGroups} navigate={navigate} pathname="/profile" />,
    );
    expect(membership).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("link", { name: /My Profile/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
    fireEvent.click(screen.getByRole("link", { name: "Season dues" }));
    expect(navigate).toHaveBeenCalledWith("/dues");
  });

  it("renders Member compact icon rail with accessible tooltips, active highlights, and group flyouts", () => {
    const navigate = vi.fn();
    const { rerender } = render(
      <Navigation
        memberStyle
        compact
        groups={memberGroups}
        navigate={navigate}
        pathname="/dashboard"
      />,
    );

    const links = screen.getAllByRole("link");
    expect(links.some((l) => l.getAttribute("href") === "/dashboard")).toBe(true);

    const membershipBtn = screen.getByRole("button", { name: "Your membership" });
    const practiceBtn = screen.getByRole("button", { name: "Practice & resources" });
    expect(membershipBtn).toBeVisible();
    expect(practiceBtn).toBeVisible();

    expect(membershipBtn).toHaveAttribute("popovertarget");
    expect(practiceBtn).toHaveAttribute("popovertarget");

    const flyouts = document.querySelectorAll(".organization-nav__flyout");
    expect(flyouts.length).toBeGreaterThanOrEqual(2);

    rerender(
      <Navigation
        memberStyle
        compact
        groups={memberGroups}
        navigate={navigate}
        pathname="/practice"
      />,
    );
    expect(practiceBtn).toHaveAttribute("data-active", "true");
  });

  it("shares one workspace heading hierarchy without duplicating organization name", () => {
    const { container } = render(<SidebarWorkspaceHeading workspaceName="Organization Admin" />);
    expect(screen.getByRole("heading", { level: 2, name: "Organization Admin" })).toBeVisible();
    const context = container.querySelector(".sidebar-context");
    expect(context).not.toBeNull();
    expect([...(context?.children ?? [])].map((child) => child.tagName)).toEqual(["H2"]);
    expect(container.querySelector("h1")).toBeNull();
    expect(container.querySelector(".sidebar-context__org")).toBeNull();
  });

  it("wraps long workspace names instead of clipping", () => {
    const longWorkspace = "Organization Administration and Extended Workspace Label";
    const { container } = render(<SidebarWorkspaceHeading workspaceName={longWorkspace} />);
    const title = screen.getByRole("heading", { level: 2, name: longWorkspace });
    expect(title).toBeVisible();
    expect(title).toHaveClass("sidebar-context__title");
    const context = container.querySelector(".sidebar-context");
    expect(context).not.toBeNull();
    expect(title.getAttribute("title")).toBeNull();
  });

  it("marks exactly one current-page link for an exact route", () => {
    render(<Navigation groups={groups} navigate={() => undefined} pathname="/admin/roster" />);
    const current = currentLinks();
    expect(current).toHaveLength(1);
    expect(current[0]?.getAttribute("href")).toBe("/admin/roster");
    expect(screen.getByRole("link", { name: "Roster(current)" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("prefers the most specific nested match and never marks the parent", () => {
    render(
      <Navigation groups={groups} navigate={() => undefined} pathname="/admin/settings/modules" />,
    );
    const current = currentLinks();
    expect(current).toHaveLength(1);
    expect(current[0]?.getAttribute("href")).toBe("/admin/settings/modules");
    expect(screen.getByRole("link", { name: "Organization settings" })).not.toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("matches nested roster detail routes to the roster destination", () => {
    render(
      <Navigation groups={groups} navigate={() => undefined} pathname="/admin/roster/detail" />,
    );
    expect(currentLinks().map((link) => link.getAttribute("href"))).toEqual(["/admin/roster"]);
  });

  it("marks /admin/donations active when viewing /admin/patrons alias (#180)", () => {
    const donationsGroups: readonly NavigationGroup[] = [
      {
        label: "Finance",
        items: [{ href: "/admin/donations", label: "Donations & giving", module: "donations" }],
      },
    ];
    render(
      <Navigation groups={donationsGroups} navigate={() => undefined} pathname="/admin/patrons" />,
    );
    expect(currentLinks().map((link) => link.getAttribute("href"))).toEqual(["/admin/donations"]);
  });

  it("renders text-first navigation without repetitive dots", () => {
    const { container } = render(
      <Navigation groups={groups} navigate={() => undefined} pathname="/admin" />,
    );
    expect(container.querySelectorAll(".workspace-nav__dot")).toHaveLength(0);
    expect(screen.getByRole("link", { name: "Admin overview(current)" })).toBeVisible();
  });

  it("preserves native behavior for modified and non-primary clicks", () => {
    const onNavigate = vi.fn();
    render(
      <AppLink href="/admin/roster" onNavigate={onNavigate}>
        Roster
      </AppLink>,
    );
    const link = screen.getByRole("link", { name: "Roster" });

    for (const eventInit of [
      { button: 1 },
      { altKey: true },
      { ctrlKey: true },
      { metaKey: true },
      { shiftKey: true },
    ] as const) {
      const event = new MouseEvent("click", { bubbles: true, button: 0, ...eventInit });
      const prevented = !link.dispatchEvent(event);
      expect(prevented).toBe(false);
    }
    expect(onNavigate).not.toHaveBeenCalled();

    fireEvent.click(link);
    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(onNavigate).toHaveBeenCalledWith("/admin/roster");
  });

  it("filters module-gated destinations without exposing new routes", () => {
    const allHrefs = new Set(
      organizationGroups.flatMap((group) => group.items.map((item) => item.href)),
    );
    const modules: readonly ModuleState[] = [
      { category: "people", enabled: true, id: "roster", label: "Roster" },
      { category: "events", enabled: false, id: "events", label: "Events" },
    ];
    const visible = organizationGroups
      .map((group) => ({
        ...group,
        items: group.items.filter((item) => routeHasModule(item, modules)),
      }))
      .filter((group) => group.items.length > 0);
    const visibleHrefs = visible.flatMap((group) => group.items.map((item) => item.href));
    expect(visibleHrefs).not.toContain("/admin/events");
    expect(visibleHrefs).toContain("/admin/roster");
    for (const href of visibleHrefs) {
      expect(allHrefs.has(href)).toBe(true);
    }
  });

  it("keeps workspace navigation scoped to the active workspace", () => {
    const organization = workspaceNavigation("organization", organizationGroups, []);
    const account = workspaceNavigation("account", organizationGroups, []);
    expect(organization.flatMap((group) => group.items.map((item) => item.href))).toContain(
      "/admin/roster",
    );
    expect(account.flatMap((group) => group.items.map((item) => item.href))).not.toContain(
      "/admin/roster",
    );
  });

  it("resolves route-specific settings subtitles instead of falling back to generic settings (#173)", () => {
    expect(pageDescription("/admin/settings")).toBe(
      "Manage organization preferences, team access, terminology, and defaults.",
    );
    expect(pageDescription("/admin/settings/security")).toBe(
      "Manage two-factor authentication and organization security policies.",
    );
    expect(pageDescription("/admin/settings/modules")).toBe(
      "Enable or disable feature modules for your organization.",
    );
    expect(pageDescription("/admin/settings/setup-checklist")).toBe(
      "Review configuration steps to prepare your organization for launch.",
    );
    expect(pageDescription("/admin/attendance")).toBeNull();
  });

  it("redirects legacy /admin/invitations routes to Roster invitations when roster is enabled and Team & access when disabled", () => {
    const navigateEnabled = vi.fn();
    render(
      <>
        {renderOrganizationPage(
          { pathname: "/admin/settings/invitations", search: "" },
          true,
          true,
          navigateEnabled,
          () => null,
          true,
        )}
      </>,
    );
    expect(navigateEnabled).toHaveBeenCalledWith("/admin/roster?section=invitations", {
      replace: true,
    });

    const navigateDisabled = vi.fn();
    render(
      <>
        {renderOrganizationPage(
          { pathname: "/admin/invitations", search: "" },
          true,
          true,
          navigateDisabled,
          () => null,
          false,
        )}
      </>,
    );
    expect(navigateDisabled).toHaveBeenCalledWith("/admin/settings?tab=team", {
      replace: true,
    });
  });

  it("redirects /admin/patrons to canonical /admin/donations preserving query parameters (#180)", () => {
    const navigate = vi.fn();
    const notFound = () => null;
    const page = renderOrganizationPage(
      { pathname: "/admin/patrons", search: "?tab=levels&view=patrons" },
      true,
      true,
      navigate,
      notFound,
    );
    render(<>{page}</>);
    expect(navigate).toHaveBeenCalledWith("/admin/donations?tab=levels&view=patrons", {
      replace: true,
    });
  });
});

describe("registry aliases retain exactly one active destination", () => {
  it.each([
    ["/admin/music", "/admin/library"],
    ["/admin/music/settings", "/admin/library"],
    ["/admin/ticketing", "/admin/tickets"],
    ["/admin/tickets/scan", "/admin/tickets"],
    ["/admin/invitations", "/admin/settings"],
    ["/admin/communications/polls", "/admin/polls"],
    ["/admin/patrons?range=all", "/admin/donations"],
    ["/directory?from=admin", "/directory?from=admin"],
    ["/admin/settings/modules", "/admin/settings/modules"],
  ])("%s highlights %s", (pathname, href) => {
    render(
      <Navigation groups={organizationGroups} navigate={() => undefined} pathname={pathname} />,
    );
    expect(currentLinks()).toHaveLength(1);
    expect(currentLinks()[0]?.getAttribute("href")).toBe(href);
  });
});
