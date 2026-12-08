import { renderCommunicationTemplate } from "./communications";
import type { DonationStatus } from "./donations";

export const DONATION_THANK_YOU_TEMPLATE_ID = "5f0ca4a5-7e4c-4e1a-9a1c-000000000021";

export const DEFAULT_DONATION_TAX_ACKNOWLEDGMENT_STATEMENT =
  "No goods or services were provided in exchange for this contribution. Please retain this acknowledgment for your tax records.";

export const donationThankYouTemplate = {
  channel: "Email",
  contentMarkdown: [
    "Hi {recipientName},",
    "",
    "## Thank you for your generous gift",
    "",
    "Thank you for supporting {organizationName}. Your generosity makes our music and community programs possible.",
    "",
    "**Gift summary**",
    "",
    "- **Donation amount:** {donationAmount}",
    "- **Gift date:** {donationDate}",
    "- **Payment method:** {paymentMethod}",
    "{donationDetails}",
    "",
    "{personalNote}",
    "",
    "{taxAcknowledgment}",
    "",
    "With gratitude,",
    "{organizationName}",
  ].join("\n"),
  id: DONATION_THANK_YOU_TEMPLATE_ID,
  subject: "Thank you for supporting {organizationName}",
  title: "Donation Thank-You",
} as const;

export const donationThankYouPlaceholderTags = [
  "{recipientName}",
  "{organizationName}",
  "{donationAmount}",
  "{donationDate}",
  "{paymentMethod}",
  "{donationLevel}",
  "{tributeDetails}",
  "{donationDetails}",
  "{personalNote}",
  "{taxAcknowledgment}",
  "{organizationEin}",
  "{taxAcknowledgmentStatement}",
] as const;

export function isDonationThankYouTemplate(id: string): boolean {
  return id === DONATION_THANK_YOU_TEMPLATE_ID;
}

export interface DonationTaxAcknowledgmentInput {
  readonly enabled?: boolean | undefined;
  readonly legalName?: string | undefined;
  readonly statement?: string | undefined;
  readonly taxId?: string | undefined;
}

export interface DonationThankYouRenderDonation {
  readonly amountCents: number;
  readonly buyerName: string;
  readonly createdAt: string;
  readonly paymentMethod?: string | undefined;
  readonly selectedLevelName?: string | null | undefined;
  readonly sponsorName?: string | null | undefined;
  readonly tributeName: string;
  readonly tributeType: string;
}

export interface DonationThankYouRenderInput {
  readonly donation: DonationThankYouRenderDonation;
  readonly organizationName: string;
  readonly personalNote?: string | undefined;
  readonly taxAcknowledgment?: DonationTaxAcknowledgmentInput | null | undefined;
  readonly template?: {
    readonly contentMarkdown: string;
    readonly subject: string;
  };
  readonly timezone?: string | undefined;
}

export interface DonationThankYouRenderedEmail {
  readonly contentMarkdown: string;
  readonly subject: string;
}

export function formatDonationPaymentMethodLabel(method?: string | null): string {
  switch (method) {
    case "check":
      return "Check";
    case "cash":
      return "Cash";
    case "bank_transfer":
      return "Bank transfer";
    case "card_offline":
      return "Card (Offline)";
    case "other":
      return "Other";
    default:
      return "Online (Stripe)";
  }
}

export function formatDonationTributeSummary(tributeType: string, tributeName: string): string {
  const trimmedName = tributeName.trim();
  if (tributeType === "honor") {
    return trimmedName ? `In honor of ${trimmedName}` : "In honor";
  }
  if (tributeType === "memory") {
    return trimmedName ? `In memory of ${trimmedName}` : "In memory";
  }
  return "";
}

export function formatDonationAmountUsd(amountCents: number): string {
  const safeCents = Number.isFinite(amountCents) ? Math.max(0, Math.round(amountCents)) : 0;
  return `$${(safeCents / 100).toLocaleString("en-US", {
    maximumFractionDigits: 2,
    minimumFractionDigits: 2,
  })}`;
}

export function formatDonationDateInTimeZone(isoTimestamp: string, timezone = "UTC"): string {
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) return isoTimestamp;
  try {
    return new Intl.DateTimeFormat("en-US", {
      day: "numeric",
      month: "long",
      timeZone: timezone || "UTC",
      year: "numeric",
    }).format(parsed);
  } catch {
    return new Intl.DateTimeFormat("en-US", {
      day: "numeric",
      month: "long",
      timeZone: "UTC",
      year: "numeric",
    }).format(parsed);
  }
}

export function buildDonationDetailsMarkdown(
  donation: Pick<
    DonationThankYouRenderDonation,
    "selectedLevelName" | "sponsorName" | "tributeName" | "tributeType"
  >,
): string {
  const lines: string[] = [];
  const levelName = donation.selectedLevelName?.trim() ?? "";
  if (levelName) {
    lines.push(`- **Giving level:** ${levelName}`);
  }
  const sponsorName = donation.sponsorName?.trim() ?? "";
  if (sponsorName) {
    lines.push(`- **Sponsor recognition:** ${sponsorName}`);
  }
  const tribute = formatDonationTributeSummary(donation.tributeType, donation.tributeName);
  if (tribute) {
    lines.push(`- **Tribute:** ${tribute}`);
  }
  return lines.join("\n");
}

function nonEmpty(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : null;
}

export function buildTaxAcknowledgmentMarkdown(
  taxAcknowledgment: DonationTaxAcknowledgmentInput | null | undefined,
  organizationName: string,
): string {
  if (!taxAcknowledgment?.enabled) return "";
  const legalName = nonEmpty(taxAcknowledgment.legalName) ?? nonEmpty(organizationName) ?? "";
  const taxId = nonEmpty(taxAcknowledgment.taxId) ?? "";
  const statement =
    nonEmpty(taxAcknowledgment.statement) ?? DEFAULT_DONATION_TAX_ACKNOWLEDGMENT_STATEMENT;
  const lines: string[] = ["**Tax-deductible acknowledgment**", ""];
  if (legalName) {
    lines.push(`- **Organization:** ${legalName}`);
  }
  if (taxId) {
    lines.push(`- **Tax ID (EIN):** ${taxId}`);
  }
  lines.push("", statement);
  return lines.join("\n");
}

function buildTaxPlaceholderValues(
  taxAcknowledgment: DonationTaxAcknowledgmentInput | null | undefined,
  organizationName: string,
): {
  readonly organizationEin: string;
  readonly taxAcknowledgment: string;
  readonly taxAcknowledgmentStatement: string;
} {
  if (!taxAcknowledgment?.enabled) {
    return {
      organizationEin: "",
      taxAcknowledgment: "",
      taxAcknowledgmentStatement: "",
    };
  }
  return {
    organizationEin: nonEmpty(taxAcknowledgment.taxId) ?? "",
    taxAcknowledgment: buildTaxAcknowledgmentMarkdown(taxAcknowledgment, organizationName),
    taxAcknowledgmentStatement:
      nonEmpty(taxAcknowledgment.statement) ?? DEFAULT_DONATION_TAX_ACKNOWLEDGMENT_STATEMENT,
  };
}

function normalizeRenderedMarkdown(markdown: string): string {
  return markdown
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/g, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function renderDonationThankYouEmail(
  input: DonationThankYouRenderInput,
): DonationThankYouRenderedEmail {
  const template = input.template ?? {
    contentMarkdown: donationThankYouTemplate.contentMarkdown,
    subject: donationThankYouTemplate.subject,
  };
  const organizationName = nonEmpty(input.organizationName) ?? "the Organization";
  const taxValues = buildTaxPlaceholderValues(input.taxAcknowledgment, organizationName);

  const values: Readonly<Record<string, string>> = {
    ...taxValues,
    donationAmount: formatDonationAmountUsd(input.donation.amountCents),
    donationDate: formatDonationDateInTimeZone(input.donation.createdAt, input.timezone),
    donationDetails: buildDonationDetailsMarkdown(input.donation),
    donationLevel: nonEmpty(input.donation.selectedLevelName) ?? "",
    organizationName,
    paymentMethod: formatDonationPaymentMethodLabel(input.donation.paymentMethod),
    personalNote: nonEmpty(input.personalNote) ?? "",
    tributeDetails: formatDonationTributeSummary(
      input.donation.tributeType,
      input.donation.tributeName,
    ),
  };

  const subject = renderCommunicationTemplate(template.subject, input.donation.buyerName, values, {
    field: "subject",
  })
    .replace(/[\r\n]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();

  const rawBody = renderCommunicationTemplate(
    template.contentMarkdown,
    input.donation.buyerName,
    values,
    { field: "body" },
  );

  return {
    contentMarkdown: normalizeRenderedMarkdown(rawBody),
    subject: nonEmpty(subject) ?? `Thank you for supporting ${organizationName}`,
  };
}

export function canSendDonationThankYouEmail(donation: {
  readonly buyerEmail: string;
  readonly status: DonationStatus;
}): boolean {
  return donation.status === "paid" && donation.buyerEmail.trim().length > 0;
}

export function hasDonationThankYouEmailProblem(donation: {
  readonly thankYouEmailProviderStatus?: string | null | undefined;
  readonly thankYouEmailStatus?: string | null | undefined;
}): boolean {
  if (donation.thankYouEmailStatus === "failed" || donation.thankYouEmailStatus === "suppressed") {
    return true;
  }
  return (
    donation.thankYouEmailProviderStatus === "bounced" ||
    donation.thankYouEmailProviderStatus === "failed" ||
    donation.thankYouEmailProviderStatus === "rejected" ||
    donation.thankYouEmailProviderStatus === "complained"
  );
}
