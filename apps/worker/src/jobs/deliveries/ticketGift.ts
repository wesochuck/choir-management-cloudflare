import { formatCommunicationEventDate } from "@choir/domain";
import { organizationStoreStub } from "../../organization/rpc/client";
import { deliverOrganizationCommunication } from "../../communications/provider";
import { ticketGiftLink } from "../../security/ticketGiftLinks";
import {
  deliveryOrigin,
  readOrganizationBrandingConfig,
  readOrganizationEmailSenderConfig,
  type JobConsumerEnv,
} from "./shared";
import type { DeliveryJob } from "../contracts";

import { escapeMarkdown } from "../../organization/ticketSaleAlerts";
import type { readTicketGift } from "../../organization/ticketGiftStore";
type Gift = NonNullable<ReturnType<typeof readTicketGift>>;
function destinationForGift(gift: Gift, verifying: boolean, nonce: string | undefined) {
  if (verifying) return nonce && nonce === gift.nonce ? gift.claimEmail : null;
  return gift.mode === "email" ? gift.email : null;
}
function buildTicketGiftContent(gift: Gift, url: string, verifying: boolean): string {
  if (verifying) {
    return `Confirm this address for future ticket recovery.\n\n[Verify email](${url})`;
  }
  return [
    `You have ${String(gift.quantity)} concert ${gift.quantity === 1 ? "ticket" : "tickets"} from ${escapeMarkdown(gift.sender)}.`,
    escapeMarkdown(gift.title),
    formatCommunicationEventDate(gift.startsAt, gift.timezone),
    escapeMarkdown(gift.venue),
    escapeMarkdown(gift.message),
    `[Open my gift](${url})`,
    "No account needed. Save this email or use Find my tickets later.",
  ]
    .filter(Boolean)
    .join("\n\n");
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
  const [origin, branding, sender] = await Promise.all([
    deliveryOrigin(env, job.organizationId, { unsubscribeUrl: null }),
    readOrganizationBrandingConfig(env, job.organizationId),
    readOrganizationEmailSenderConfig(env, job.organizationId),
  ]);
  const url = await ticketGiftLink(
    env.SIGNED_LINK_SECRET,
    origin,
    job.organizationId,
    purchaseId,
    gift.startsAt,
    verifying ? nonce : undefined,
  );
  const contentMarkdown = buildTicketGiftContent(gift, url, verifying);
  const subject = verifying
    ? "Verify your gift ticket email"
    : `${gift.sender.replace(/[\r\n]/g, " ")} sent you concert tickets`;
  const result = await deliverOrganizationCommunication(env, {
    channel: "email",
    contentMarkdown,
    deliveryId: job.jobId,
    destination,
    fromName: sender.fromName ?? undefined,
    messageId: job.jobId,
    organizationId: job.organizationId,
    organizationLogoUrl: branding.logoFileId ? `${origin}/api/public/logo` : null,
    organizationName: branding.organizationName || undefined,
    physicalAddress: branding.physicalAddress,
    recipientName: gift.recipientName,
    replyTo: sender.replyTo ?? undefined,
    sendingDomain: sender.sendingDomain ?? undefined,
    sourceId: `gift:${job.jobId}`,
    sourceKind: "ticket_notification",
    subject,
    unsubscribeUrl: null,
  });
  if (result.status === "sent" || result.status === "failed") {
    await organizationStoreStub(env, job.organizationId).recordTransactionalEmailLog({
      automatic: true,
      href: "/admin/tickets",
      id: job.jobId,
      kind: "ticket_gift",
      organizationId: job.organizationId,
      recipientCount: 1,
      status: result.status,
      subject,
    });
  }
  if (result.status === "failed") throw new Error("Ticket gift delivery failed");
}
