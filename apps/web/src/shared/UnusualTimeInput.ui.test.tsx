import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { UnusualTimeInput } from "./UnusualTimeInput";

function Editor({
  initial = "18:00",
  save,
  type = "time",
  disabled = false,
  readOnly = false,
}: {
  readonly initial?: string;
  readonly save: () => void;
  readonly type?: "time" | "datetime-local";
  readonly disabled?: boolean;
  readonly readOnly?: boolean;
}) {
  const [value, setValue] = useState(initial);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <UnusualTimeInput
        aria-label="Start"
        disabled={disabled}
        readOnly={readOnly}
        type={type}
        value={value}
        onChange={(event) => {
          setValue(event.target.value);
        }}
      />
      <button type="submit">Save</button>
    </form>
  );
}
describe("unusual time input", () => {
  it("prompts on blur and accepts an unchanged confirmed value", () => {
    render(<Editor save={vi.fn()} />);
    const input = screen.getByLabelText("Start");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "02:30" } });
    expect(screen.queryByText("Check this time")).toBeNull();
    fireEvent.blur(input);
    expect(screen.getByText(/2:30 AM/)).toBeTruthy();
    fireEvent.click(screen.getByText("Keep time"));
    fireEvent.blur(input);
    expect(screen.queryByText("Check this time")).toBeNull();
  });
  it("blocks saving an unconfirmed edited time", () => {
    const save = vi.fn();
    render(<Editor save={save} />);
    fireEvent.change(screen.getByLabelText("Start"), { target: { value: "02:30" } });
    fireEvent.click(screen.getByText("Save"));
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByText("Change time")).toBeTruthy();
  });
  it("seeds an empty time input to 12:00 on primary pointerdown without unusual-time prompt", () => {
    render(<Editor initial="" save={vi.fn()} type="time" />);
    const input = screen.getByLabelText<HTMLInputElement>("Start");
    expect(input.value).toBe("");
    fireEvent.pointerDown(input, { button: 0 });
    expect(input.value).toBe("12:00");
    fireEvent.blur(input);
    expect(screen.queryByText("Check this time")).toBeNull();
  });
  it("seeds an empty datetime-local input to today at 12:00 on primary pointerdown", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 4, 8, 20, 11, 0));
      render(<Editor initial="" save={vi.fn()} type="datetime-local" />);
      const input = screen.getByLabelText<HTMLInputElement>("Start");
      expect(input.value).toBe("");
      fireEvent.pointerDown(input, { button: 0 });
      expect(input.value).toBe("2026-05-08T12:00");
    } finally {
      vi.useRealTimers();
    }
  });
  it("preserves existing values and ignores focus-only, right-click, disabled, or readonly", () => {
    const { rerender } = render(<Editor initial="14:30" save={vi.fn()} type="time" />);
    const input = screen.getByLabelText<HTMLInputElement>("Start");
    fireEvent.pointerDown(input, { button: 0 });
    expect(input.value).toBe("14:30");

    rerender(<Editor initial="" key="focus" save={vi.fn()} type="time" />);
    const emptyInput = screen.getByLabelText<HTMLInputElement>("Start");
    fireEvent.focus(emptyInput);
    expect(emptyInput.value).toBe("");
    fireEvent.pointerDown(emptyInput, { button: 2 });
    expect(emptyInput.value).toBe("");

    rerender(<Editor disabled initial="" key="disabled" save={vi.fn()} type="time" />);
    const disabledInput = screen.getByLabelText<HTMLInputElement>("Start");
    fireEvent.pointerDown(disabledInput, { button: 0 });
    expect(disabledInput.value).toBe("");

    rerender(<Editor initial="" key="readonly" readOnly save={vi.fn()} type="time" />);
    const readOnlyInput = screen.getByLabelText<HTMLInputElement>("Start");
    fireEvent.pointerDown(readOnlyInput, { button: 0 });
    expect(readOnlyInput.value).toBe("");
  });

  it("does not hijack Cancel/Close buttons or submit buttons from unrelated forms", () => {
    const save = vi.fn();
    const cancel = vi.fn();
    const otherSubmit = vi.fn();
    render(
      <div>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <UnusualTimeInput aria-label="Start" type="time" defaultValue="18:00" />
          <button onClick={cancel} type="button">
            Cancel
          </button>
          <button type="submit">Save</button>
        </form>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            otherSubmit();
          }}
        >
          <button type="submit">Other Save</button>
        </form>
      </div>,
    );

    const input = screen.getByLabelText("Start");
    fireEvent.change(input, { target: { value: "02:30" } });

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Check this time")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Other Save" }));
    expect(otherSubmit).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Check this time")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByText("Check this time")).toBeTruthy();
  });
});
