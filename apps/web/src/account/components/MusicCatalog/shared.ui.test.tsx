import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";

import { MusicGenreFilter, MusicGenrePicker } from "./shared";

describe("MusicGenrePicker", () => {
  it("focuses the filter input immediately when opened so the user can type right away", async () => {
    const user = userEvent.setup();
    render(
      <MusicGenrePicker
        availableGenres={["Barbershop", "Broadway", "Choral", "Christmas Secular"]}
        onChange={vi.fn()}
        selected={[]}
      />,
    );

    const summary = screen.getByLabelText("Select genres");
    const filterInput = screen.getByLabelText("Filter genres");

    expect(filterInput).not.toHaveFocus();

    await user.click(summary);

    expect(summary.closest("details")).toHaveAttribute("open");
    expect(filterInput).toHaveFocus();

    await user.keyboard("Christ");

    expect(filterInput).toHaveValue("Christ");
    expect(screen.getByRole("button", { name: "Christmas Secular" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Broadway" })).not.toBeInTheDocument();
  });

  it("does not open or focus the filter input when disabled", async () => {
    const user = userEvent.setup();
    render(
      <MusicGenrePicker
        availableGenres={["Barbershop", "Choral"]}
        disabled
        onChange={vi.fn()}
        selected={[]}
      />,
    );

    const summary = screen.getByLabelText("Select genres");
    const filterInput = screen.getByLabelText("Filter genres");

    await user.click(summary);

    expect(summary.closest("details")).not.toHaveAttribute("open");
    expect(filterInput).not.toHaveFocus();
  });

  it("removes a selected genre chip without opening the picker or focusing the filter input", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <MusicGenrePicker
        availableGenres={["Barbershop", "Choral"]}
        onChange={onChange}
        selected={["Choral"]}
      />,
    );

    const summary = screen.getByLabelText("Select genres");
    const filterInput = screen.getByLabelText("Filter genres");

    await user.click(screen.getByRole("button", { name: "Remove Choral genre" }));

    expect(onChange).toHaveBeenCalledWith([]);
    expect(summary.closest("details")).not.toHaveAttribute("open");
    expect(filterInput).not.toHaveFocus();
  });
});

describe("MusicGenreFilter", () => {
  it("focuses the filter input immediately when opened and returns focus to summary on Escape", async () => {
    const user = userEvent.setup();
    const onSearchChange = vi.fn();
    render(
      <MusicGenreFilter
        genres={["Barbershop", "Broadway", "Choral"]}
        mode="or"
        onModeChange={vi.fn()}
        onSearchChange={onSearchChange}
        onToggle={vi.fn()}
        search=""
        selected={[]}
      />,
    );

    const summary = screen.getByText("Genres").closest("summary");
    if (!summary) {
      throw new Error("Expected Genres summary element");
    }
    const filterInput = screen.getByLabelText("Filter genres");

    await user.click(summary);

    expect(summary.closest("details")).toHaveAttribute("open");
    expect(filterInput).toHaveFocus();

    await user.keyboard("B");
    expect(onSearchChange).toHaveBeenCalledWith("B");

    await user.keyboard("{Escape}");
    expect(summary.closest("details")).not.toHaveAttribute("open");
    expect(summary).toHaveFocus();
  });
});
