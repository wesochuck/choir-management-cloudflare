import type { PublicWebsiteSettingsRequest } from "@choir/contracts";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { NavigationSettingsTab } from "./NavigationSettingsTab";

function baseDraft(
  overrides?: Partial<PublicWebsiteSettingsRequest>,
): PublicWebsiteSettingsRequest {
  return {
    aboutUsText: "",
    bodyFont: "system",
    contactEmail: "info@example.test",
    enabledNavigation: ["donations"],
    headerFont: "system",
    heroFileId: null,
    heroHeadline: "Welcome",
    heroSubtitle: "Voices united",
    historyText: "",
    logoFileId: null,
    showBrandingHeaderFooter: true,
    ...overrides,
  };
}

describe("NavigationSettingsTab", () => {
  it("shows unified reorderable Header menu in Hosted here mode and saves navigationOrder", () => {
    const onChange = vi.fn();
    render(
      <NavigationSettingsTab
        busy={false}
        draft={baseDraft({
          externalNavigationLinks: [
            { id: "merch-1", label: "Merch", url: "https://merch.example.org", newTab: true },
          ],
          pageLabels: {
            donations: { navigationLabel: "Become a friend", heading: "Become a friend of LCC" },
          },
        })}
        onChange={onChange}
        readiness={{ publishedPerformanceCount: 2, ticketedPerformanceCount: 0 }}
      />,
    );

    expect(screen.getByText("Header menu")).toBeInTheDocument();
    expect(screen.getByText("Order")).toBeInTheDocument();
    expect(screen.getByText("In menu")).toBeInTheDocument();
    expect(screen.getByText("Become a friend")).toBeInTheDocument();
    expect(screen.getByText("Merch")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Move Merch up" }));
    expect(onChange).toHaveBeenCalledWith("navigationOrder", expect.any(Array));
    const lastOrder: unknown = onChange.mock.calls.at(-1)?.[1];
    expect(Array.isArray(lastOrder)).toBe(true);
    if (Array.isArray(lastOrder)) {
      expect(lastOrder.indexOf("ext:merch-1")).toBeLessThan(lastOrder.indexOf("auditions"));
    }

    fireEvent.click(screen.getByRole("button", { name: /Hosted elsewhere/i }));
    expect(onChange).toHaveBeenCalledWith("showBrandingHeaderFooter", false);
  });

  it("shows standalone pages with readiness badges, copy/view/setup links, and page headings only in Hosted elsewhere mode", () => {
    const onChange = vi.fn();
    render(
      <NavigationSettingsTab
        busy={false}
        draft={baseDraft({
          showBrandingHeaderFooter: false,
          externalWebsiteUrl: "https://lancasterchorus.org",
          pageLabels: {
            donations: { navigationLabel: "Become a friend", heading: "Become a friend of LCC" },
          },
        })}
        onChange={onChange}
        readiness={{ publishedPerformanceCount: 3, ticketedPerformanceCount: 0 }}
      />,
    );

    expect(screen.getByText("Standalone pages")).toBeInTheDocument();
    expect(screen.queryByText("Header menu")).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Menu label/i)).not.toBeInTheDocument();
    expect(screen.getByText("3 published performances")).toBeInTheDocument();
    expect(screen.getByText("No ticketed events open")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Become a friend of LCC")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Copy .* link/i })).toHaveLength(4);
    expect(screen.getAllByRole("link", { name: /View page/i })).toHaveLength(4);
    expect(screen.getByRole("link", { name: /Set up/i })).toHaveAttribute("href", "/admin/tickets");
  });
});
