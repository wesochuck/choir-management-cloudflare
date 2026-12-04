import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { EMPTY_CHECKOUT_DONATION, type CheckoutDonationSelection } from "./checkoutDonationState";
import { TicketCheckoutDonationFields } from "./TicketCheckoutDonationFields";

function Harness({
  enabled = true,
  publication = null,
}: {
  readonly enabled?: boolean;
  readonly publication?: {
    readonly closedAt?: string | null;
    readonly id: string;
    readonly name: string;
    readonly artworkDate: string | null;
    readonly recognitionDate: string | null;
    readonly revision: number;
    readonly timezone: string;
  } | null;
}) {
  const [value, setValue] = useState<CheckoutDonationSelection>(EMPTY_CHECKOUT_DONATION);
  return (
    <>
      <TicketCheckoutDonationFields
        config={{
          description: "Add an optional gift to your ticket order.",
          enabled,
          heading: "Support our music",
          publication,
          suggestedAmountsCents: [500, 1_000, 2_500],
        }}
        nowMs={Date.parse("2026-03-01T12:00:00.000Z")}
        onChange={setValue}
        value={value}
      />
      <output data-testid="selected-cents">{value.amountCents}</output>
      <output data-testid="selected-optin">{String(value.recognitionOptIn)}</output>
    </>
  );
}

describe("TicketCheckoutDonationFields", () => {
  it("renders nothing when disabled", () => {
    render(<Harness enabled={false} />);
    expect(screen.queryByText("Support our music")).not.toBeInTheDocument();
  });

  it("defaults to No thanks and lets buyers pick presets, custom amounts, and ADR 0076 recognition", () => {
    render(
      <Harness
        publication={{
          artworkDate: null,
          closedAt: null,
          id: "00000000-0000-4000-8000-000000000001",
          name: "Spring Concert Program",
          recognitionDate: "2026-04-01",
          revision: 1,
          timezone: "America/Los_Angeles",
        }}
      />,
    );

    expect(screen.getByRole("button", { name: "No thanks" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "+$10" }));
    expect(screen.getByTestId("selected-cents")).toHaveTextContent("1000");

    const optIn = screen.getByRole("checkbox", {
      name: "List my name in the Spring Concert Program",
    });
    expect(optIn).not.toBeChecked();
    fireEvent.click(optIn);
    expect(screen.getByTestId("selected-optin")).toHaveTextContent("true");
    expect(screen.getByLabelText("Name as it should appear (optional)")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Custom" }));
    const customInput = screen.getByLabelText("Custom donation amount (USD)");
    fireEvent.change(customInput, { target: { value: "0.50" } });
    expect(screen.getByRole("alert")).toHaveTextContent("Donations must be at least $1.00.");
    expect(screen.getByTestId("selected-cents")).toHaveTextContent("0");

    fireEvent.change(customInput, { target: { value: "15" } });
    expect(screen.getByTestId("selected-cents")).toHaveTextContent("1500");

    fireEvent.click(screen.getByRole("button", { name: "No thanks" }));
    expect(screen.getByTestId("selected-cents")).toHaveTextContent("0");
    expect(screen.getByTestId("selected-optin")).toHaveTextContent("false");
  });
});
