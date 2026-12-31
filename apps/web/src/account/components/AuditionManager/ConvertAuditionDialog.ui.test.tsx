import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  organizationRosterConfigurationRequestSchema,
  type OrganizationAudition,
} from "@choir/contracts";
import { ConvertAuditionDialog } from "./ConvertAuditionDialog";

const rosterConfiguration = organizationRosterConfigurationRequestSchema.parse({
  sections: [
    { code: "T", color: "#2563eb", name: "Tenors", trackOnly: false },
    { code: "B", color: "#7c3aed", name: "Basses", trackOnly: false },
    { code: "M", color: "#64748b", name: "Mix", trackOnly: true },
  ],
  voiceParts: [
    { fullName: "Tenor 1", label: "T1", sectionCode: "T" },
    { fullName: "Bass 1", label: "B1", sectionCode: "B" },
    { fullName: "Bass 2", label: "B2", sectionCode: "B" },
    { fullName: "Full Mix", label: "Choir Mix", sectionCode: "M" },
  ],
});

function makeAudition(overrides: Partial<OrganizationAudition> = {}): OrganizationAudition {
  return {
    createdAt: "2026-12-28T20:00:00.000Z",
    email: "singer@example.test",
    id: "11111111-1111-4111-8111-111111111111",
    name: "Seth",
    phone: "7404157328",
    requestedSlots: [],
    slots: [],
    status: "contacted",
    updatedAt: "2026-12-28T20:00:00.000Z",
    voicePart: "Basses",
    ...overrides,
  };
}

describe("ConvertAuditionDialog", () => {
  it("requires assigning a configured part when inquiry only contains a section label", async () => {
    const onConvert = vi.fn().mockResolvedValue(undefined);
    const audition = makeAudition({ voicePart: "Basses" });

    render(
      <ConvertAuditionDialog
        audition={audition}
        onCancel={vi.fn()}
        onConvert={onConvert}
        onRetryRosterConfig={vi.fn()}
        rosterConfigError={false}
        rosterConfigPending={false}
        rosterConfiguration={rosterConfiguration}
      />,
    );

    expect(screen.getByText(/Submitted on inquiry:/i)).toBeInTheDocument();
    expect(screen.getByText("Basses")).toBeInTheDocument();

    const submit = screen.getByRole("button", { name: "Convert to Profile" });
    expect(submit).toBeDisabled();

    const select = screen.getByRole("combobox");
    expect(select).toHaveValue("");
    expect(screen.queryByRole("option", { name: /Choir Mix/i })).not.toBeInTheDocument();

    fireEvent.change(select, { target: { value: "B2" } });
    expect(submit).toBeEnabled();

    fireEvent.click(submit);
    await waitFor(() => {
      expect(onConvert).toHaveBeenCalledWith(audition, "B2");
    });
  });

  it("pre-selects a matching configured voice part", async () => {
    const onConvert = vi.fn().mockResolvedValue(undefined);
    const audition = makeAudition({ voicePart: "B1" });

    render(
      <ConvertAuditionDialog
        audition={audition}
        onCancel={vi.fn()}
        onConvert={onConvert}
        onRetryRosterConfig={vi.fn()}
        rosterConfigError={false}
        rosterConfigPending={false}
        rosterConfiguration={rosterConfiguration}
      />,
    );

    expect(screen.queryByText(/Submitted on inquiry:/i)).not.toBeInTheDocument();
    expect(screen.getByRole("combobox")).toHaveValue("B1");

    const submit = screen.getByRole("button", { name: "Convert to Profile" });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    await waitFor(() => {
      expect(onConvert).toHaveBeenCalledWith(audition, "B1");
    });
  });

  it("shows a retry action when roster configuration fails to load", () => {
    const onRetry = vi.fn();
    render(
      <ConvertAuditionDialog
        audition={makeAudition()}
        onCancel={vi.fn()}
        onConvert={vi.fn()}
        onRetryRosterConfig={onRetry}
        rosterConfigError
        rosterConfigPending={false}
        rosterConfiguration={null}
      />,
    );

    expect(screen.getByRole("button", { name: "Convert to Profile" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
