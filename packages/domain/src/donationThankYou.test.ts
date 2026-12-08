import { describe, expect, it } from "vitest";

import {
  DONATION_THANK_YOU_TEMPLATE_ID,
  buildTaxAcknowledgmentMarkdown,
  canSendDonationThankYouEmail,
  formatDonationDateInTimeZone,
  hasDonationThankYouEmailProblem,
  isDonationThankYouTemplate,
  renderDonationThankYouEmail,
} from "./donationThankYou";

describe("donationThankYou domain helpers", () => {
  const baseDonation = {
    amountCents: 12_500,
    buyerName: "Clara Schumann",
    createdAt: "2026-12-08T02:30:00.000Z",
    paymentMethod: "check",
    selectedLevelName: "Patron",
    sponsorName: null,
    tributeName: "Robert Schumann",
    tributeType: "memory",
  } as const;

  it("identifies the Donation Thank-You system template ID", () => {
    expect(isDonationThankYouTemplate(DONATION_THANK_YOU_TEMPLATE_ID)).toBe(true);
    expect(isDonationThankYouTemplate("5f0ca4a5-7e4c-4e1a-9a1c-000000000013")).toBe(false);
  });

  it("formats gift dates in the Organization timezone", () => {
    expect(formatDonationDateInTimeZone("2026-12-08T02:30:00.000Z", "America/New_York")).toBe(
      "December 7, 2026",
    );
    expect(formatDonationDateInTimeZone("2026-12-08T02:30:00.000Z", "UTC")).toBe(
      "December 8, 2026",
    );
  });

  it("renders a full thank-you email with level, tribute, personal note, and tax acknowledgment", () => {
    const rendered = renderDonationThankYouEmail({
      donation: baseDonation,
      organizationName: "Cascade Chorale",
      personalNote: "It was wonderful seeing you at the winter concert!",
      taxAcknowledgment: {
        enabled: true,
        legalName: "Cascade Chorale Inc.",
        statement:
          "Cascade Chorale Inc. is a 501(c)(3) nonprofit organization. No goods or services were provided in exchange for this gift.",
        taxId: "91-1234567",
      },
      timezone: "America/New_York",
    });

    expect(rendered.subject).toBe("Thank you for supporting Cascade Chorale");
    expect(rendered.contentMarkdown).toContain("Hi Clara Schumann,");
    expect(rendered.contentMarkdown).toContain("- **Donation amount:** $125.00");
    expect(rendered.contentMarkdown).toContain("- **Gift date:** December 7, 2026");
    expect(rendered.contentMarkdown).toContain("- **Payment method:** Check");
    expect(rendered.contentMarkdown).toContain("- **Giving level:** Patron");
    expect(rendered.contentMarkdown).toContain("- **Tribute:** In memory of Robert Schumann");
    expect(rendered.contentMarkdown).toContain(
      "It was wonderful seeing you at the winter concert!",
    );
    expect(rendered.contentMarkdown).toContain("**Tax-deductible acknowledgment**");
    expect(rendered.contentMarkdown).toContain("- **Organization:** Cascade Chorale Inc.");
    expect(rendered.contentMarkdown).toContain("- **Tax ID (EIN):** 91-1234567");
    expect(rendered.contentMarkdown).not.toContain("\n\n\n");
  });

  it("collapses optional sections cleanly when level, tribute, personal note, and tax acknowledgment are omitted", () => {
    const rendered = renderDonationThankYouEmail({
      donation: {
        amountCents: 5_000,
        buyerName: "Alex Donor",
        createdAt: "2026-12-07T15:00:00.000Z",
        paymentMethod: "stripe",
        selectedLevelName: null,
        sponsorName: null,
        tributeName: "",
        tributeType: "none",
      },
      organizationName: "Cascade Chorale",
      personalNote: "",
      taxAcknowledgment: { enabled: false },
      timezone: "UTC",
    });

    expect(rendered.contentMarkdown).toContain("- **Donation amount:** $50.00");
    expect(rendered.contentMarkdown).toContain("- **Payment method:** Online (Stripe)");
    expect(rendered.contentMarkdown).not.toContain("Giving level");
    expect(rendered.contentMarkdown).not.toContain("Tribute");
    expect(rendered.contentMarkdown).not.toContain("Tax-deductible acknowledgment");
    expect(rendered.contentMarkdown).not.toContain("\n\n\n");
  });

  it("omits tax acknowledgment when disabled and falls back to organization name when legalName is blank", () => {
    expect(buildTaxAcknowledgmentMarkdown(null, "Cascade Chorale")).toBe("");
    expect(buildTaxAcknowledgmentMarkdown({ enabled: false, taxId: "12-3456789" }, "Cascade")).toBe(
      "",
    );
    const enabled = buildTaxAcknowledgmentMarkdown(
      { enabled: true, legalName: "", statement: "", taxId: "12-3456789" },
      "Cascade Chorale",
    );
    expect(enabled).toContain("- **Organization:** Cascade Chorale");
    expect(enabled).toContain("- **Tax ID (EIN):** 12-3456789");
    expect(enabled).toContain("No goods or services were provided");
  });

  it("evaluates send eligibility and email delivery problems accurately", () => {
    expect(canSendDonationThankYouEmail({ buyerEmail: "a@example.test", status: "paid" })).toBe(
      true,
    );
    expect(canSendDonationThankYouEmail({ buyerEmail: "   ", status: "paid" })).toBe(false);
    expect(canSendDonationThankYouEmail({ buyerEmail: "a@example.test", status: "refunded" })).toBe(
      false,
    );
    expect(canSendDonationThankYouEmail({ buyerEmail: "a@example.test", status: "pending" })).toBe(
      false,
    );

    expect(hasDonationThankYouEmailProblem({ thankYouEmailStatus: "failed" })).toBe(true);
    expect(hasDonationThankYouEmailProblem({ thankYouEmailStatus: "suppressed" })).toBe(true);
    expect(
      hasDonationThankYouEmailProblem({
        thankYouEmailProviderStatus: "bounced",
        thankYouEmailStatus: "sent",
      }),
    ).toBe(true);
    expect(
      hasDonationThankYouEmailProblem({
        thankYouEmailProviderStatus: "delivered",
        thankYouEmailStatus: "sent",
      }),
    ).toBe(false);
  });
});
