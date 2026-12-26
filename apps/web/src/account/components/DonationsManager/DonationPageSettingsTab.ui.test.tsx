import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";
import type { DonationSettings } from "@choir/contracts";

import { DonationPageSettingsTab } from "./DonationPageSettingsTab";

const settings: DonationSettings = {
  buttonText: "Support our Music",
  description: "Your gift supports our work.",
  levels: [],
  thankYouMessage: "Your support keeps our music going.",
};

describe("DonationPageSettingsTab", () => {
  it("exposes a bounded plain-text thank-you message setting", () => {
    const setThankYouMessage = vi.fn();
    render(
      <DonationPageSettingsTab
        busy={false}
        portalButtonText={settings.buttonText}
        portalDescription={settings.description}
        portalThankYouMessage={settings.thankYouMessage ?? ""}
        savePortalSettings={(event) => {
          event.preventDefault();
          return Promise.resolve();
        }}
        setPortalButtonText={vi.fn()}
        setPortalDescription={vi.fn()}
        setPortalThankYouMessage={setThankYouMessage}
        settingsState={{ settings, status: "ready" }}
      />,
    );

    const message = screen.getByRole("textbox", {
      name: /^Thank-you message after donation/,
    });
    expect(message).toHaveValue("Your support keeps our music going.");
    expect(message).toHaveAttribute("maxLength", "2000");
    expect(message).toHaveAttribute("aria-describedby", "donation-portal-thank-you-help");
    expect(screen.getByText(/cannot contain HTML/)).toBeInTheDocument();

    fireEvent.change(message, { target: { value: "Thank you for giving." } });
    expect(setThankYouMessage).toHaveBeenCalledWith("Thank you for giving.");
  });

  it("warns when ticket checkout donations are enabled while Donations payments are inactive", () => {
    const { rerender } = render(
      <DonationPageSettingsTab
        busy={false}
        checkoutDonationEnabled={true}
        donationsPaymentActive={false}
        portalButtonText={settings.buttonText}
        portalDescription={settings.description}
        portalThankYouMessage={settings.thankYouMessage ?? ""}
        savePortalSettings={(event) => {
          event.preventDefault();
          return Promise.resolve();
        }}
        setCheckoutDonationEnabled={vi.fn()}
        setPortalButtonText={vi.fn()}
        setPortalDescription={vi.fn()}
        setPortalThankYouMessage={vi.fn()}
        settingsState={{ settings, status: "ready" }}
      />,
    );

    const status = screen.getByRole("status");
    expect(status).toHaveTextContent(
      /Online Donations payments are currently inactive, so ticket buyers will not see this prompt yet/,
    );
    expect(screen.getByRole("link", { name: "Payment Settings" })).toHaveAttribute(
      "href",
      "/admin/settings#payments-settings",
    );

    rerender(
      <DonationPageSettingsTab
        busy={false}
        checkoutDonationEnabled={true}
        donationsPaymentActive={true}
        portalButtonText={settings.buttonText}
        portalDescription={settings.description}
        portalThankYouMessage={settings.thankYouMessage ?? ""}
        savePortalSettings={(event) => {
          event.preventDefault();
          return Promise.resolve();
        }}
        setCheckoutDonationEnabled={vi.fn()}
        setPortalButtonText={vi.fn()}
        setPortalDescription={vi.fn()}
        setPortalThankYouMessage={vi.fn()}
        settingsState={{ settings, status: "ready" }}
      />,
    );

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("renders nonprofit tax acknowledgment settings and link to the Donation Thank-You template", () => {
    const setTaxEnabled = vi.fn();
    const setTaxId = vi.fn();
    render(
      <DonationPageSettingsTab
        busy={false}
        portalButtonText={settings.buttonText}
        portalDescription={settings.description}
        portalThankYouMessage={settings.thankYouMessage ?? ""}
        savePortalSettings={(event) => {
          event.preventDefault();
          return Promise.resolve();
        }}
        setPortalButtonText={vi.fn()}
        setPortalDescription={vi.fn()}
        setPortalThankYouMessage={vi.fn()}
        setTaxAcknowledgmentEnabled={setTaxEnabled}
        setTaxAcknowledgmentLegalName={vi.fn()}
        setTaxAcknowledgmentStatement={vi.fn()}
        setTaxAcknowledgmentTaxId={setTaxId}
        settingsState={{ settings, status: "ready" }}
        taxAcknowledgmentEnabled={false}
        taxAcknowledgmentLegalName=""
        taxAcknowledgmentStatement="No goods or services were provided."
        taxAcknowledgmentTaxId=""
      />,
    );

    expect(screen.getByRole("link", { name: "Edit thank-you email template" })).toHaveAttribute(
      "href",
      "/admin/communications?tab=templates&templateId=5f0ca4a5-7e4c-4e1a-9a1c-000000000021",
    );
    expect(screen.getByRole("link", { name: "Edit payment receipt template" })).toHaveAttribute(
      "href",
      "/admin/communications?tab=templates&templateId=5f0ca4a5-7e4c-4e1a-9a1c-000000000013",
    );

    fireEvent.click(
      screen.getByLabelText("Include nonprofit tax-deductible acknowledgment in thank-you emails"),
    );
    expect(setTaxEnabled).toHaveBeenCalledWith(true);

    fireEvent.change(screen.getByLabelText("Tax ID / EIN (optional)"), {
      target: { value: "91-1234567" },
    });
    expect(setTaxId).toHaveBeenCalledWith("91-1234567");
  });
});
