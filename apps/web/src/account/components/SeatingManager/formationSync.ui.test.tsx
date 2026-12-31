import type { OrganizationRosterConfiguration, SeatingConfiguration } from "@choir/contracts";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { FormationEditor } from "./shared";

vi.mock("../../../api/organization", () => ({
  updateOrganizationSeatingConfiguration: vi.fn((config: SeatingConfiguration) =>
    Promise.resolve(config),
  ),
}));

const bandRoster: OrganizationRosterConfiguration = {
  attendanceReportWarningThreshold: 1,
  onBreakTimeoutDays: 365,
  onBreakTimeoutEnabled: true,
  performerLabel: "Musician",
  rehearsalAttendanceReportsEnabled: true,
  rosterStructure: "sections_only",
  rsvpEmergencyCancelEnabled: true,
  rsvpExpiryEnabled: true,
  rsvpFollowUpEnabled: true,
  rsvpFollowUpLeadHours: 48,
  sections: [
    { code: "WW", color: "#2563eb", name: "Woodwinds", trackOnly: false },
    { code: "BR", color: "#16a34a", name: "Brass", trackOnly: false },
  ],
  statusAutomationEnabled: true,
  statusAutomationMissThreshold: 3,
  statusAutomationRecoveryEnabled: true,
  voiceParts: [],
};

const staleConfiguration: SeatingConfiguration = {
  defaultFormationId: "columns-standard",
  formations: [
    {
      id: "columns-standard",
      isVoicePartLayout: false,
      name: "Standard Columns",
      sectionOrder: ["S", "A", "T", "B"],
      strategy: "vertical_column",
    },
  ],
};

describe("FormationEditor stale reference recovery", () => {
  it("shows a warning banner and syncs unknown items to the current roster in one click", async () => {
    const user = userEvent.setup();
    render(<FormationEditor initial={staleConfiguration} onSaved={vi.fn()} roster={bandRoster} />);

    expect(
      screen.getByText(/1 formation references sections or parts that no longer exist/i),
    ).toBeInTheDocument();
    expect(screen.getByText("Unknown item (S)")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Sync with current sections/i }));

    expect(screen.queryByText("Unknown item (S)")).not.toBeInTheDocument();
    expect(screen.getByText("Woodwinds (WW)")).toBeInTheDocument();
    expect(screen.getByText("Brass (BR)")).toBeInTheDocument();
    expect(
      screen.getByText(/Updated formations to match your current roster configuration/i),
    ).toBeInTheDocument();
  });
});
