import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";

import { DonationLevelDialog } from "./DonationLevelDialog";
import { DonationLevelsTab } from "./DonationLevelsTab";

describe("DonationLevelsTab and DonationLevelDialog", () => {
  it("groups program ads and year-round giving when there is no current publication", () => {
    const editLevel = vi.fn();
    const deleteLevel = vi.fn();
    const newLevel = vi.fn();

    render(
      <DonationLevelsTab
        busy={false}
        deleteLevel={deleteLevel}
        editLevel={editLevel}
        newLevel={newLevel}
        onViewPublication={vi.fn()}
        settingsState={{
          settings: {
            buttonText: "Donate",
            description: "Support our choir.",
            levels: [
              {
                amountCents: 5000,
                artworkInstructions: "",
                benefit: "Mention in program",
                id: "lvl-1",
                includesProgramAd: false,
                label: "Friend",
              },
              {
                amountCents: 25000,
                artworkInstructions: "Half page ad: 300 DPI",
                benefit: "Half page program ad",
                id: "lvl-2",
                includesProgramAd: true,
                label: "Corporate Sponsor",
              },
            ],
            thankYouMessage: "Thank you!",
          },
          status: "ready",
        }}
      />,
    );

    expect(screen.getByRole("heading", { name: "No current publication" })).toBeInTheDocument();
    expect(screen.getByText(/Program ad levels are hidden on Donate/)).toBeInTheDocument();
    expect(
      within(screen.getByRole("region", { name: "Program ad levels" })).getByText(
        "Corporate Sponsor",
      ),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("region", { name: "Year-round giving" })).getByText("Friend"),
    ).toBeInTheDocument();
    expect(screen.getByText("Custom amount")).toBeInTheDocument();
  });

  it("toggles Includes a program advertisement and shows artwork instructions in DonationLevelDialog", async () => {
    const user = userEvent.setup();
    const setLevelIncludesProgramAd = vi.fn();
    const setLevelArtworkInstructions = vi.fn();
    const saveLevel = vi.fn((e: React.SyntheticEvent) => {
      e.preventDefault();
      return Promise.resolve();
    });

    const { rerender } = render(
      <DonationLevelDialog
        busy={false}
        editingLevelId="lvl-2"
        levelAmount="250"
        levelArtworkInstructions=""
        levelBenefit="Half page ad"
        levelIncludesProgramAd={false}
        levelLabel="Corporate Sponsor"
        onClose={vi.fn()}
        open={true}
        saveLevel={saveLevel}
        setLevelAmount={vi.fn()}
        setLevelArtworkInstructions={setLevelArtworkInstructions}
        setLevelBenefit={vi.fn()}
        setLevelIncludesProgramAd={setLevelIncludesProgramAd}
        setLevelLabel={vi.fn()}
      />,
    );

    const checkbox = screen.getByLabelText("Includes a program advertisement");
    expect(checkbox).not.toBeChecked();
    expect(screen.queryByLabelText("Artwork instructions")).not.toBeInTheDocument();

    await user.click(checkbox);
    expect(setLevelIncludesProgramAd).toHaveBeenCalledWith(true);

    // Rerender with levelIncludesProgramAd = true
    rerender(
      <DonationLevelDialog
        busy={false}
        editingLevelId="lvl-2"
        levelAmount="250"
        levelArtworkInstructions="Quarter page color ad"
        levelBenefit="Half page ad"
        levelIncludesProgramAd={true}
        levelLabel="Corporate Sponsor"
        onClose={vi.fn()}
        open={true}
        saveLevel={saveLevel}
        setLevelAmount={vi.fn()}
        setLevelArtworkInstructions={setLevelArtworkInstructions}
        setLevelBenefit={vi.fn()}
        setLevelIncludesProgramAd={setLevelIncludesProgramAd}
        setLevelLabel={vi.fn()}
      />,
    );

    const instructionsTextarea = screen.getByLabelText("Artwork instructions");
    expect(instructionsTextarea).toBeInTheDocument();
    expect(instructionsTextarea).toHaveValue("Quarter page color ad");

    fireEvent.change(instructionsTextarea, { target: { value: "Updated specs" } });
    expect(setLevelArtworkInstructions).toHaveBeenCalledWith("Updated specs");
  });

  it("automatically sorts donor levels by amount from lowest to highest", () => {
    const editLevel = vi.fn();
    const deleteLevel = vi.fn();
    const newLevel = vi.fn();

    render(
      <DonationLevelsTab
        busy={false}
        deleteLevel={deleteLevel}
        editLevel={editLevel}
        newLevel={newLevel}
        onViewPublication={vi.fn()}
        settingsState={{
          settings: {
            buttonText: "Donate",
            description: "Support our choir.",
            levels: [
              {
                amountCents: 25000,
                artworkInstructions: "",
                benefit: "Invitation to VIP reception",
                id: "lvl-benefactor",
                includesProgramAd: false,
                label: "Benefactor",
              },
              {
                amountCents: 1,
                artworkInstructions: "",
                benefit: "No benefit specified",
                id: "lvl-penny",
                includesProgramAd: false,
                label: "Penny Supporter",
              },
              {
                amountCents: 5000,
                artworkInstructions: "",
                benefit: "Mention in program",
                id: "lvl-supporter",
                includesProgramAd: false,
                label: "Supporter",
              },
              {
                amountCents: 2500,
                artworkInstructions: "",
                benefit: "Mention in program",
                id: "lvl-friend",
                includesProgramAd: false,
                label: "Friend",
              },
            ],
            thankYouMessage: "Thank you!",
          },
          status: "ready",
        }}
      />,
    );

    const rows = screen.getAllByRole("row");
    const levelHeaders = rows.slice(1).map((row) => row.querySelector("th")?.textContent);
    expect(levelHeaders).toEqual(["Penny Supporter", "Friend", "Supporter", "Benefactor"]);
  });
});
