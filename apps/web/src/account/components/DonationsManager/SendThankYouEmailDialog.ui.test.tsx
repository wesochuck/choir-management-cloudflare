import type {
  DonationRecord,
  DonationThankYouPreviewRequest,
  DonationThankYouPreviewResponse,
} from "@choir/contracts";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as ApiModule from "../../../api";
import { renderWithQueryClient } from "../../../shared/queryTestUtils";
import { SendThankYouEmailDialog } from "./SendThankYouEmailDialog";

const previewMock =
  vi.fn<
    (
      payload: DonationThankYouPreviewRequest,
      signal?: AbortSignal,
    ) => Promise<DonationThankYouPreviewResponse>
  >();

vi.mock("../../../api", async () => {
  const actual = await vi.importActual<typeof ApiModule>("../../../api");
  return {
    ...actual,
    previewOrganizationDonationThankYouEmail: (
      payload: DonationThankYouPreviewRequest,
      signal?: AbortSignal,
    ) => previewMock(payload, signal),
  };
});

const baseDonation: DonationRecord = {
  amountCents: 10_000,
  anonymous: false,
  artworkFileId: null,
  artworkFileName: null,
  artworkInstructions: null,
  artworkStatus: "not_applicable",
  artworkUploadedAt: null,
  buyerEmail: "donor@example.org",
  buyerName: "Ada Donor",
  createdAt: "2026-12-01T12:00:00.000Z",
  expiredAt: null,
  feeCents: 0,
  id: "00000000-0000-4000-8000-000000000099",
  includesProgramAd: false,
  marketingConsent: false,
  patronId: null,
  paymentMethod: "stripe",
  paymentReference: "",
  processorFeeCents: null,
  processorFeeReconciledAt: null,
  providerBalanceTransactionId: null,
  refundRequested: false,
  selectedLevelId: null,
  selectedLevelName: "Patron",
  sponsorName: null,
  status: "paid",
  thankYouSentAt: null,
  tributeName: "",
  tributeNotifyEmail: "",
  tributeType: "none",
  updatedAt: "2026-12-01T12:00:00.000Z",
};

describe("SendThankYouEmailDialog", () => {
  beforeEach(() => {
    previewMock.mockReset();
    previewMock.mockResolvedValue({
      contentMarkdown: "Hi Ada Donor,\n\nThank you for your generous $100.00 gift.",
      recipientEmail: "donor@example.org",
      recipientName: "Ada Donor",
      requestId: "00000000-0000-4000-8000-000000000100",
      subject: "Thank you for supporting Cascade Chorale",
      taxAcknowledgmentConfigured: false,
      templateId: "5f0ca4a5-7e4c-4e1a-9a1c-000000000021",
    });
  });

  it("loads the rendered preview, adds a personal note, and sends the thank-you email", async () => {
    const user = userEvent.setup();
    const onSend = vi.fn(() => Promise.resolve());
    const onClose = vi.fn();

    renderWithQueryClient(
      <SendThankYouEmailDialog
        busy={false}
        donation={baseDonation}
        onClose={onClose}
        onSend={onSend}
        open={true}
      />,
    );

    const dialog = await screen.findByRole("dialog", { name: "Send donation thank-you email" });
    expect(
      await within(dialog).findByText(/Thank you for your generous \$100\.00 gift\./),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(/Nonprofit tax acknowledgment.*is currently off/),
    ).toBeInTheDocument();

    await user.type(
      within(dialog).getByLabelText("Personal note (optional)"),
      "Wonderful seeing you!",
    );
    await user.click(within(dialog).getByRole("button", { name: "Send thank-you email" }));

    expect(onSend).toHaveBeenCalledWith({
      donationId: baseDonation.id,
      personalNote: "Wonderful seeing you!",
    });
    expect(onClose).toHaveBeenCalled();
  });

  it("allows customizing the full subject and markdown body before sending", async () => {
    const user = userEvent.setup();
    const onSend = vi.fn(() => Promise.resolve());

    renderWithQueryClient(
      <SendThankYouEmailDialog
        busy={false}
        donation={baseDonation}
        onClose={vi.fn()}
        onSend={onSend}
        open={true}
      />,
    );

    const dialog = await screen.findByRole("dialog", { name: "Send donation thank-you email" });
    await within(dialog).findByText(/Thank you for your generous \$100\.00 gift\./);

    await user.click(within(dialog).getByRole("button", { name: "Customize full message" }));
    const subjectInput = within(dialog).getByLabelText("Subject");
    await user.clear(subjectInput);
    await user.type(subjectInput, "Personal thanks from the choir");

    const bodyInput = within(dialog).getByLabelText("Message (Markdown)");
    await user.clear(bodyInput);
    await user.type(bodyInput, "Dear Ada, thank you!");

    await user.click(within(dialog).getByRole("button", { name: "Send thank-you email" }));
    expect(onSend).toHaveBeenCalledWith({
      contentMarkdown: "Dear Ada, thank you!",
      donationId: baseDonation.id,
      personalNote: "",
      subject: "Personal thanks from the choir",
    });
  });
});
