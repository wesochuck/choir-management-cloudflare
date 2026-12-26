import {
  systemCommunicationTemplateRegistry,
  type SystemCommunicationTemplateKey,
} from "@choir/domain";

import { readSystemCommunicationTemplate } from "./systemCommunicationTemplates";

export type TicketMessageTemplateKind =
  | "bundle_confirmation"
  | "bundle_refund"
  | "confirmation"
  | "gift_confirmation"
  | "refund"
  | "reminder";

export interface TicketMessageTemplate {
  readonly channel: "Email";
  readonly contentMarkdown: string;
  readonly id: string;
  readonly kind: TicketMessageTemplateKind;
  readonly subject: string;
  readonly title: string;
}

const ticketTemplateKeys: Readonly<
  Record<TicketMessageTemplateKind, SystemCommunicationTemplateKey>
> = {
  bundle_confirmation: "ticketBundleConfirmation",
  bundle_refund: "ticketBundleRefund",
  confirmation: "ticketConfirmation",
  gift_confirmation: "ticketGiftConfirmation",
  refund: "ticketRefund",
  reminder: "ticketReminder",
};

function toTicketMessageTemplate(kind: TicketMessageTemplateKind): TicketMessageTemplate {
  const template = systemCommunicationTemplateRegistry[ticketTemplateKeys[kind]];
  return {
    channel: "Email",
    contentMarkdown: template.contentMarkdown,
    id: template.id,
    kind,
    subject: template.subject,
    title: template.title,
  };
}

export const ticketMessageTemplates: readonly TicketMessageTemplate[] = [
  toTicketMessageTemplate("confirmation"),
  toTicketMessageTemplate("bundle_confirmation"),
  toTicketMessageTemplate("gift_confirmation"),
  toTicketMessageTemplate("reminder"),
  toTicketMessageTemplate("refund"),
  toTicketMessageTemplate("bundle_refund"),
] as const;

export function readTicketMessageTemplate(
  storage: DurableObjectStorage,
  kind: TicketMessageTemplateKind,
): TicketMessageTemplate {
  const key = ticketTemplateKeys[kind];
  const stored = readSystemCommunicationTemplate(storage, key, { requireSystem: false });
  return {
    channel: "Email",
    contentMarkdown: stored.contentMarkdown,
    id: stored.id,
    kind,
    subject: stored.subject,
    title: stored.title,
  };
}

export function refreshUnmodifiedTicketRefundTemplates(sql: SqlStorage): void {
  const now = new Date().toISOString();
  for (const template of ticketMessageTemplates.filter(
    ({ kind }) => kind === "refund" || kind === "bundle_refund",
  )) {
    sql.exec(
      `UPDATE communication_templates
       SET title = ?, channel = ?, subject = ?, content_markdown = ?, updated_at = ?
       WHERE id = ? AND is_system = 1 AND channel = 'Email' AND updated_at = created_at`,
      template.title,
      template.channel,
      template.subject,
      template.contentMarkdown,
      now,
      template.id,
    );
  }
}

/** Add optional event details only to the built-in admission emails, preserving customized bodies. */
export function withDefaultTicketDoorsOpenTime(
  contentMarkdown: string,
  kind: "confirmation" | "gift_confirmation" | "reminder" | "refund",
  doorsOpenTime: string,
): string {
  if (!doorsOpenTime || kind === "refund") return contentMarkdown;
  const isDefault = ticketMessageTemplates.some(
    (template) => template.kind === kind && template.contentMarkdown === contentMarkdown,
  );
  return isDefault
    ? contentMarkdown.replace(
        "- **Date:** {eventDate}",
        `- **Date:** {eventDate}\n- **Doors open:** ${doorsOpenTime}`,
      )
    : contentMarkdown;
}
