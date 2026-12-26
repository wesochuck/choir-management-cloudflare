import type { TicketConfirmationSettings } from "@choir/contracts";
import {
  systemCommunicationTemplateHref,
  systemCommunicationTemplateRegistry,
  type SystemCommunicationTemplateKey,
} from "@choir/domain";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";
import * as apiModule_communications from "../../../api/communications";
import { ConfirmationPanel } from "./ConfirmationPanel";

const EXPECTED_TICKET_TEMPLATE_KEYS: readonly SystemCommunicationTemplateKey[] = [
  "ticketConfirmation",
  "ticketBundleConfirmation",
  "ticketGiftConfirmation",
  "ticketGiftRecipient",
  "ticketLookup",
  "ticketReminder",
  "ticketRefund",
  "ticketBundleRefund",
  "ticketCloseout",
];

describe("ConfirmationPanel", () => {
  const sampleSettings: TicketConfirmationSettings = {
    admissionInstructions: "Present your QR code at the door.",
    pendingMessage: "Order is processing.",
    qrCodeInstructions: "Show this code at the door.",
    successMessage: "Tickets confirmed!",
    willCallInstructions: "Present your QR code at the door.",
  };

  it("renders admission wording fields and links to ticket email templates without fetching them", () => {
    const listSpy = vi.spyOn(apiModule_communications, "listOrganizationCommunicationTemplates");

    render(
      <ConfirmationPanel
        confirmationDraft={sampleSettings}
        confirmationLoadError={null}
        confirmationLoaded={true}
        confirmationSaving={false}
        onSubmit={vi.fn()}
        setConfirmationDraft={vi.fn()}
      />,
    );

    expect(screen.getByLabelText("Success Message")).toHaveValue("Tickets confirmed!");
    expect(screen.getByLabelText("Pending / Unverified Message")).toHaveValue(
      "Order is processing.",
    );
    expect(screen.getByLabelText("Admission Instructions")).toHaveValue(
      "Present your QR code at the door.",
    );
    expect(screen.getByLabelText("QR Code Instructions")).toHaveValue(
      "Show this code at the door.",
    );

    expect(screen.getByRole("link", { name: "Manage all templates" })).toHaveAttribute(
      "href",
      "/admin/communications?tab=templates",
    );

    for (const key of EXPECTED_TICKET_TEMPLATE_KEYS) {
      const template = systemCommunicationTemplateRegistry[key];
      expect(screen.getByText(template.title)).toBeInTheDocument();
      expect(screen.getByRole("link", { name: `Edit ${template.title} template` })).toHaveAttribute(
        "href",
        systemCommunicationTemplateHref(key),
      );
    }

    expect(listSpy).not.toHaveBeenCalled();
  });

  it("shows load state when confirmation settings have not loaded yet", () => {
    render(
      <ConfirmationPanel
        confirmationDraft={sampleSettings}
        confirmationLoadError="Could not load settings."
        confirmationLoaded={false}
        confirmationSaving={false}
        onSubmit={vi.fn()}
        setConfirmationDraft={vi.fn()}
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent("Could not load settings.");
  });
});
