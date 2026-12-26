import {
  formatCommunicationEventDate,
  renderCommunicationTemplate,
  systemCommunicationTemplateRegistry,
} from "@choir/domain";
import { organizationStoreStub } from "../../organization/rpc/client";
import {
  dispatchOrganizationEmail,
  loadOrganizationEmailContext,
} from "../../communications/organizationEmailDispatch";
import { readOrganizationCommunicationTemplate } from "../../organization/organizationCommunications";
import { ticketGiftLink } from "../../security/ticketGiftLinks";
import type { JobConsumerEnv } from "./shared";
import type { DeliveryJob } from "../contracts";

import { escapeMarkdown } from "../../organization/ticketSaleAlerts";
import type { readTicketGift } from "../../organization/ticketGiftStore";

type Gift = NonNullable<ReturnType<typeof readTicketGift>>;

function destinationForGift(gift: Gift, verifying: boolean, nonce: string | undefined) {
  if (verifying) return nonce && nonce === gift.nonce ? gift.claimEmail : null;
  return gift.mode === "email" ? gift.email : null;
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

async function readGiftRecipientTemplate(
  env: JobConsumerEnv,
  organizationId: string,
): Promise<{ readonly contentMarkdown: string; readonly subject: string }> {
  const fallback = systemCommunicationTemplateRegistry.ticketGiftRecipient;
  try {
    return await readOrganizationCommunicationTemplate(env, organizationId, fallback.id);
  } catch {
    return fallback;
  }
}

function buildGiftRecipientContent(
  gift: Gift,
  url: string,
  template: { readonly contentMarkdown: string; readonly subject: string },
): { readonly contentMarkdown: string; readonly subject: string } {
  const linkMarkdown = `[Open my gift](${url})`;
  const values: Readonly<Record<string, string>> = {
    eventDate: formatCommunicationEventDate(gift.startsAt, gift.timezone),
    eventTitle: escapeMarkdown(gift.title),
    giftMessage: escapeMarkdown(gift.message),
    giftSenderName: escapeMarkdown(gift.sender),
    ticketQuantity: String(gift.quantity),
    ticketWord: gift.quantity === 1 ? "ticket" : "tickets",
    venueName: escapeMarkdown(gift.venue),
  };
  const renderedBody = normalizeRenderedMarkdown(
    renderCommunicationTemplate(template.contentMarkdown, gift.recipientName, values),
  );
  const contentMarkdown = /\{\{GIFT_TICKET_LINK\}\}/i.test(renderedBody)
    ? renderedBody.replace(/\{\{GIFT_TICKET_LINK\}\}/gi, () => linkMarkdown)
    : `${renderedBody}\n\n${linkMarkdown}`;
  const subject = renderCommunicationTemplate(
    template.subject,
    gift.recipientName,
    {
      ...values,
      eventTitle: gift.title.replace(/[\r\n]/g, " "),
      giftMessage: gift.message.replace(/[\r\n]/g, " "),
      giftSenderName: gift.sender.replace(/[\r\n]/g, " "),
      venueName: gift.venue.replace(/[\r\n]/g, " "),
    },
    { field: "subject" },
  ).replace(/[\r\n]/g, " ");
  return { contentMarkdown, subject };
}

export async function deliverTicketGift(env: JobConsumerEnv, job: DeliveryJob) {
  const [kind, purchaseId, nonce] = job.idempotencyKey.split(":");
  if (!purchaseId) throw new Error("Invalid ticket gift job");
  const gift = await organizationStoreStub(env, job.organizationId).readTicketGift({
    organizationId: job.organizationId,
    purchaseId,
  });
  if (!gift) return;
  const verifying = kind === "gift-claim";
  const destination = destinationForGift(gift, verifying, nonce);
  if (!destination) return;
  const [emailContext, template] = await Promise.all([
    loadOrganizationEmailContext(env, job.organizationId),
    verifying ? Promise.resolve(null) : readGiftRecipientTemplate(env, job.organizationId),
  ]);
  const url = await ticketGiftLink(
    env.SIGNED_LINK_SECRET,
    emailContext.origin,
    job.organizationId,
    purchaseId,
    gift.startsAt,
    verifying ? nonce : undefined,
  );
  const { contentMarkdown, subject } = verifying
    ? {
        contentMarkdown: `Confirm this address for future ticket recovery.\n\n[Verify email](${url})`,
        subject: "Verify your gift ticket email",
      }
    : buildGiftRecipientContent(
        gift,
        url,
        template ?? systemCommunicationTemplateRegistry.ticketGiftRecipient,
      );
  const result = await dispatchOrganizationEmail(env, {
    automatic: true,
    category: "commerce",
    contentMarkdown,
    context: emailContext,
    deliveryId: job.jobId,
    destination,
    href: "/admin/tickets",
    messageId: job.jobId,
    organizationId: job.organizationId,
    recipientName: gift.recipientName,
    recordActivity: "rpc",
    sourceId: job.jobId,
    sourceKind: "ticket_gift",
    subject,
  });
  if (result.status === "failed") throw new Error("Ticket gift delivery failed");
}
