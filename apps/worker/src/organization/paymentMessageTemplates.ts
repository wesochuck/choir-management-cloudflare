import {
  renderCommunicationTemplate,
  systemCommunicationTemplateRegistry,
  type SystemCommunicationTemplateKey,
} from "@choir/domain";

import { readSystemCommunicationTemplate } from "./systemCommunicationTemplates";

export type PaymentMessageTemplateKind = "donation_confirmation" | "dues_confirmation";

interface PaymentMessageTemplate {
  readonly channel: "Email";
  readonly contentMarkdown: string;
  readonly id: string;
  readonly kind: PaymentMessageTemplateKind;
  readonly subject: string;
  readonly title: string;
}

const paymentTemplateKeys: Readonly<
  Record<PaymentMessageTemplateKind, SystemCommunicationTemplateKey>
> = {
  donation_confirmation: "donationConfirmation",
  dues_confirmation: "duesConfirmation",
};

function toPaymentMessageTemplate(kind: PaymentMessageTemplateKind): PaymentMessageTemplate {
  const template = systemCommunicationTemplateRegistry[paymentTemplateKeys[kind]];
  return {
    channel: "Email",
    contentMarkdown: template.contentMarkdown,
    id: template.id,
    kind,
    subject: template.subject,
    title: template.title,
  };
}

export const paymentMessageTemplates: readonly PaymentMessageTemplate[] = [
  toPaymentMessageTemplate("donation_confirmation"),
  toPaymentMessageTemplate("dues_confirmation"),
] as const;

const previousDonationConfirmationTemplate = {
  contentMarkdown:
    "Hi {singerName},\n\n## Thank you for your donation\n\nYour donation to {organizationName} was received.\n\n- **Amount:** {paymentAmount}\n- **Status:** {paymentStatus}\n\n{{DONATION_RECEIPT_LINK}}\n\nPlease keep this receipt for your records.",
  subject: "Donation receipt from {organizationName}",
  title: "Donation Payment Receipt",
} as const;

function readPaymentMessageTemplate(
  storage: DurableObjectStorage,
  kind: PaymentMessageTemplateKind,
): { readonly hasCanonicalReceiptBody: boolean; readonly template: PaymentMessageTemplate } {
  const key = paymentTemplateKeys[kind];
  const fallback = systemCommunicationTemplateRegistry[key];
  const stored = readSystemCommunicationTemplate(storage, key, { channel: "Email" });
  return {
    hasCanonicalReceiptBody:
      kind === "donation_confirmation" &&
      (stored.contentMarkdown === fallback.contentMarkdown ||
        stored.contentMarkdown === previousDonationConfirmationTemplate.contentMarkdown),
    template: {
      channel: "Email",
      contentMarkdown: stored.contentMarkdown,
      id: stored.id,
      kind,
      subject: stored.subject,
      title: stored.title,
    },
  };
}

export function renderPaymentMessageTemplate(
  storage: DurableObjectStorage,
  kind: PaymentMessageTemplateKind,
  recipientName: string,
  values: Readonly<Record<string, string>>,
): {
  readonly contentMarkdown: string;
  readonly hasCanonicalReceiptBody: boolean;
  readonly subject: string;
} {
  const { hasCanonicalReceiptBody, template } = readPaymentMessageTemplate(storage, kind);
  return {
    contentMarkdown: renderCommunicationTemplate(template.contentMarkdown, recipientName, values),
    hasCanonicalReceiptBody,
    subject: renderCommunicationTemplate(template.subject, recipientName, values),
  };
}

export function seedPaymentSystemCommunicationTemplates(sql: SqlStorage): void {
  const now = new Date().toISOString();
  for (const template of paymentMessageTemplates) {
    sql.exec(
      `INSERT INTO communication_templates
        (id, title, channel, subject, content_markdown, is_system, created_at, updated_at)
       SELECT ?, ?, ?, ?, ?, 1, ?, ?
       WHERE NOT EXISTS (SELECT 1 FROM communication_templates WHERE id = ?)`,
      template.id,
      template.title,
      template.channel,
      template.subject,
      template.contentMarkdown,
      now,
      now,
      template.id,
    );
  }
}

export function refreshUnmodifiedPaymentMessageTemplates(sql: SqlStorage): void {
  const now = new Date().toISOString();
  for (const template of paymentMessageTemplates) {
    sql.exec(
      `UPDATE communication_templates
       SET title = ?, channel = ?, subject = ?, content_markdown = ?, updated_at = ?
       WHERE id = ? AND is_system = 1 AND updated_at = created_at`,
      template.title,
      template.channel,
      template.subject,
      template.contentMarkdown,
      now,
      template.id,
    );
  }
}

export function refreshUnmodifiedDonationConfirmationTemplate(sql: SqlStorage): void {
  const template = systemCommunicationTemplateRegistry.donationConfirmation;
  const now = new Date().toISOString();
  sql.exec(
    `UPDATE communication_templates
     SET title = ?, channel = ?, subject = ?, content_markdown = ?, updated_at = ?
     WHERE id = ? AND is_system = 1 AND channel = 'Email'
       AND (updated_at = created_at OR
         (title = ? AND subject = ? AND content_markdown = ?))`,
    template.title,
    template.channel,
    template.subject,
    template.contentMarkdown,
    now,
    template.id,
    previousDonationConfirmationTemplate.title,
    previousDonationConfirmationTemplate.subject,
    previousDonationConfirmationTemplate.contentMarkdown,
  );
}
