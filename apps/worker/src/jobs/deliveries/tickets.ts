import type { z } from "zod";
import { walletApiKey } from "../../payments/ticketWallet";
import { withDefaultTicketDoorsOpenTime } from "../../organization/ticketMessageTemplates";
import { escapeMarkdown } from "../../organization/ticketSaleAlerts";
import {
  formatCommunicationEventDate,
  renderCommunicationTemplate,
  resolveProgramRecognitionWindow,
  systemCommunicationTemplateRegistry,
} from "@choir/domain";
import { deliverOrganizationCommunication } from "../../communications/provider";
import { invokeOrganizationRpc, organizationStoreStub } from "../../organization/rpc/client";
import type { DeliveryJob } from "../contracts";
import type { JobConsumerEnv } from "./shared";
import { formatTicketBundleEventList } from "./ticketEventList";
import {
  addTicketWalletHint,
  publicDeliveryOrigin,
  readOrganizationBrandingConfig,
  readOrganizationEmailSenderConfig,
  renderSafeTicketSnapshotContent,
  renderTicketLinks,
  ticketNotificationJobSchema,
} from "./shared";

function money(cents: number, currency: string): string {
  return new Intl.NumberFormat("en-US", {
    currency: currency.toUpperCase(),
    style: "currency",
  }).format(cents / 100);
}

function formatDoorsOpenTime(doorsOpenTime: string): string {
  const trimmed = doorsOpenTime.trim();
  if (!trimmed) return "";
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(trimmed);
  if (!match) return trimmed;
  const hour = Number(match[1]);
  const minutes = match[2] ?? "00";
  return `${String(hour % 12 || 12)}:${minutes} ${hour >= 12 ? "PM" : "AM"}`;
}

function normalizeRenderedMarkdown(markdown: string): string {
  return markdown
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .filter((line) => !/^- \*\*[^*]+:\*\*\s*$/.test(line.trim()))
    .map((line) => line.replace(/[ \t]+$/g, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function buildGiftBuyerConfirmationEmail(
  notification: {
    readonly amountPaidCents: number;
    readonly buyerName: string;
    readonly currency: string;
    readonly doorsOpenTime: string;
    readonly eventLocation: string;
    readonly eventStartsAt: string;
    readonly eventTitle: string;
    readonly giftMessage: string;
    readonly giftMode: "email" | "share";
    readonly quantity: number;
    readonly recipientEmail: string;
    readonly recipientName: string;
    readonly timezone: string;
    readonly venueAddress: string;
    readonly venueName: string;
  },
  template: {
    readonly contentMarkdown: string;
    readonly subject: string;
  } = systemCommunicationTemplateRegistry.ticketGiftConfirmation,
): {
  readonly contentMarkdown: string;
  readonly orderLinkLabel: string;
  readonly subject: string;
} {
  const recipientDisplay = notification.recipientName.trim() || "your recipient";
  const deliverySummary =
    notification.giftMode === "email"
      ? notification.recipientEmail.trim()
        ? `Emailed to ${escapeMarkdown(notification.recipientEmail.trim())}`
        : "Emailed to recipient"
      : "Shareable gift link (ready to copy on your order page)";
  const venue = notification.venueName.trim() || notification.eventLocation.trim();
  const giftMessageSection = notification.giftMessage.trim()
    ? `**Your gift message:** ${escapeMarkdown(notification.giftMessage.trim())}`
    : "";
  const giftDeliveryNote =
    notification.giftMode === "share"
      ? `Open your gift order page to copy and share the private gift link with ${escapeMarkdown(recipientDisplay)}. They won't see the price.`
      : `We've emailed ${escapeMarkdown(recipientDisplay)} their gift tickets separately without showing the price.`;
  const orderLinkLabel =
    notification.giftMode === "share" ? "View gift order & share link" : "View gift order receipt";
  const values: Readonly<Record<string, string>> = {
    eventDate: formatCommunicationEventDate(notification.eventStartsAt, notification.timezone),
    eventLocation: escapeMarkdown(notification.eventLocation.trim()),
    eventTitle: escapeMarkdown(notification.eventTitle),
    giftDeliveryNote,
    giftDeliverySummary: deliverySummary,
    giftMessage: escapeMarkdown(notification.giftMessage.trim()),
    giftMessageSection,
    giftRecipientName: escapeMarkdown(recipientDisplay),
    ticketAmount: money(notification.amountPaidCents, notification.currency),
    ticketQuantity: String(notification.quantity),
    venueAddress: escapeMarkdown(notification.venueAddress.trim()),
    venueName: escapeMarkdown(venue),
  };
  const bodyWithDoors = withDefaultTicketDoorsOpenTime(
    template.contentMarkdown,
    "gift_confirmation",
    notification.doorsOpenTime
      ? escapeMarkdown(formatDoorsOpenTime(notification.doorsOpenTime))
      : "",
  );
  const renderedBody = normalizeRenderedMarkdown(
    renderCommunicationTemplate(bodyWithDoors, escapeMarkdown(notification.buyerName), values),
  );
  const hasOrderLink =
    /\{\{TICKET_ORDER_LINK\}\}|\{ticketOrderLink\}|\{\{TICKET_LINK\}\}|\{ticketLink\}/i.test(
      renderedBody,
    );
  const contentMarkdown = hasOrderLink ? renderedBody : `${renderedBody}\n\n{{TICKET_ORDER_LINK}}`;
  const subject = renderCommunicationTemplate(
    template.subject,
    notification.buyerName,
    {
      ...values,
      eventTitle: notification.eventTitle.replace(/[\r\n]/g, " "),
    },
    { field: "subject" },
  ).replace(/[\r\n]/g, " ");
  return {
    contentMarkdown,
    orderLinkLabel,
    subject,
  };
}

function resolveTicketNotificationContent(
  notification: z.infer<typeof ticketNotificationJobSchema>,
  templateValues: Readonly<Record<string, string>>,
  walletEnabled: boolean,
): {
  readonly orderLinkLabel: string | undefined;
  readonly subject: string;
  readonly templatedContent: string;
} {
  if (notification.kind === "confirmation" && notification.giftMode !== null) {
    const giftEmail = buildGiftBuyerConfirmationEmail(
      {
        amountPaidCents: notification.amountPaidCents,
        buyerName: notification.buyerName,
        currency: notification.currency,
        doorsOpenTime: notification.doorsOpenTime,
        eventLocation: notification.eventLocation,
        eventStartsAt: notification.eventStartsAt,
        eventTitle: notification.eventTitle,
        giftMessage: notification.giftMessage,
        giftMode: notification.giftMode,
        quantity: notification.quantity,
        recipientEmail: notification.recipientEmail,
        recipientName: notification.recipientName,
        timezone: notification.timezone,
        venueAddress: notification.venueAddress,
        venueName: notification.venueName,
      },
      {
        contentMarkdown: notification.contentMarkdown,
        subject: notification.subject,
      },
    );
    return {
      orderLinkLabel: giftEmail.orderLinkLabel,
      subject: giftEmail.subject,
      templatedContent: giftEmail.contentMarkdown,
    };
  }
  const renderedContent = renderCommunicationTemplate(
    withDefaultTicketDoorsOpenTime(
      notification.contentMarkdown,
      notification.kind,
      notification.doorsOpenTime,
    ),
    notification.buyerName,
    templateValues,
  );
  return {
    orderLinkLabel: undefined,
    subject: renderCommunicationTemplate(
      notification.subject,
      notification.buyerName,
      templateValues,
    ),
    templatedContent: addTicketWalletHint(
      renderedContent,
      notification.kind === "confirmation" && walletEnabled,
    ),
  };
}

function buildTicketRecognitionLine(
  notification: z.infer<typeof ticketNotificationJobSchema>,
): string {
  if (notification.donationRecognitionOptIn !== 1) {
    return "**Program recognition:** Your donation will remain private.";
  }
  const trimmedDisplay = notification.donationDisplayName?.trim();
  const listedAs = escapeMarkdown(
    trimmedDisplay && trimmedDisplay.length > 0 ? trimmedDisplay : notification.buyerName,
  );
  const pubWindow = notification.donationPublicationName
    ? resolveProgramRecognitionWindow(
        {
          artworkDate: null,
          closedAt: notification.donationPublicationClosedAt ?? null,
          id: "notification-pub",
          name: notification.donationPublicationName,
          recognitionDate: notification.donationPublicationRecognitionDate ?? null,
          timezone: notification.donationPublicationTimezone ?? notification.timezone,
        },
        Date.now(),
      )
    : null;
  return pubWindow?.acceptsImmediateRecognition && notification.donationPublicationName
    ? `**Program recognition:** Listed as ${listedAs} in ${escapeMarkdown(notification.donationPublicationName)}.`
    : `**Program recognition:** Listed as ${listedAs} in the next available program.`;
}

function buildTicketPaymentSummary(
  notification: z.infer<typeof ticketNotificationJobSchema>,
): string {
  const hasDiscount = Boolean(notification.discountCode);
  const hasDonation = notification.donationAmountCents > 0;
  if (!hasDiscount && !hasDonation) return "";
  if (notification.kind === "refund" && hasDonation && !hasDiscount) {
    return `\n\nThis refund includes your ${money(notification.donationAmountCents, notification.currency)} optional donation.`;
  }
  const lines: string[] = ["", "", "### Payment summary", ""];
  if (hasDiscount && notification.discountCode) {
    lines.push(
      `- **Discount code:** ${notification.discountCode}`,
      `- **Original subtotal:** ${money(notification.originalSubtotalCents, notification.currency)}`,
      `- **Discount:** -${money(notification.discountAmountCents, notification.currency)}`,
      `- **Discounted subtotal:** ${money(notification.discountedSubtotalCents, notification.currency)}`,
    );
  } else {
    lines.push(
      `- **Tickets subtotal:** ${money(notification.discountedSubtotalCents, notification.currency)}`,
    );
  }
  if (hasDonation) {
    lines.push(
      `- **Optional donation:** ${money(notification.donationAmountCents, notification.currency)} (charitable contribution)`,
    );
  }
  if (notification.feeCents > 0 || hasDiscount) {
    lines.push(`- **Processing fee:** ${money(notification.feeCents, notification.currency)}`);
  }
  lines.push(`- **Total:** ${money(notification.amountPaidCents, notification.currency)}`);
  if (hasDonation && notification.kind !== "refund") {
    lines.push("", buildTicketRecognitionLine(notification));
  }
  return lines.join("\n");
}

export async function deliverTicketNotificationJob(
  env: JobConsumerEnv,
  job: DeliveryJob,
): Promise<void> {
  const objectStub = organizationStoreStub(env, job.organizationId);
  const url = new URL("https://organization.internal/internal/ticketing/notification-job");
  url.searchParams.set("organizationId", job.organizationId);
  url.searchParams.set("jobId", job.jobId);
  const response = await invokeOrganizationRpc(objectStub, url);
  const notification = ticketNotificationJobSchema.safeParse(
    await response.json().catch(() => null),
  );
  if (!response.ok || !notification.success) {
    throw new Error("The ticket notification job is unavailable.");
  }
  if (notification.data.status === "suppressed") {
    return;
  }
  const bundleEventList = formatTicketBundleEventList(
    notification.data.bundleEvents,
    notification.data.timezone,
  );
  const templateValues = {
    buyerName: notification.data.buyerName,
    eventDate: formatCommunicationEventDate(
      notification.data.eventStartsAt,
      notification.data.timezone,
    ),
    eventLocation: notification.data.eventLocation,
    eventTitle: notification.data.eventTitle,
    refundAmount: money(notification.data.amountPaidCents, notification.data.currency),
    refundDate: notification.data.refundDate
      ? formatCommunicationEventDate(notification.data.refundDate, notification.data.timezone)
      : "",
    ticketAmount: new Intl.NumberFormat("en-US", {
      currency: notification.data.currency.toUpperCase(),
      style: "currency",
    }).format(notification.data.amountPaidCents / 100),
    ticketBundleName: notification.data.bundleTitle ?? "",
    ticketDiscount: money(notification.data.discountAmountCents, notification.data.currency),
    ticketDiscountCode: notification.data.discountCode ?? "",
    ticketEventList: bundleEventList,
    TICKET_EVENT_LIST: bundleEventList,
    ticketFee: money(notification.data.feeCents, notification.data.currency),
    ticketOriginalSubtotal: money(
      notification.data.originalSubtotalCents,
      notification.data.currency,
    ),
    ticketQuantity: String(notification.data.quantity),
    ticketSubtotal: money(notification.data.discountedSubtotalCents, notification.data.currency),
    venueAddress: notification.data.venueAddress,
    venueName: notification.data.venueName,
  };
  const {
    orderLinkLabel,
    subject: renderedSubject,
    templatedContent,
  } = resolveTicketNotificationContent(
    notification.data,
    templateValues,
    Boolean(walletApiKey(env)),
  );
  const contentWithTicketLink = await renderTicketLinks(
    env,
    job.organizationId,
    templatedContent,
    notification.data.purchaseId,
    notification.data.eventStartsAt,
    notification.data.kind === "refund",
    undefined,
    undefined,
    orderLinkLabel,
  );
  const paymentSummary = buildTicketPaymentSummary(notification.data);
  const [senderConfig, branding] = await Promise.all([
    readOrganizationEmailSenderConfig(env, job.organizationId),
    readOrganizationBrandingConfig(env, job.organizationId),
  ]);
  const origin = await publicDeliveryOrigin(env, job.organizationId, { unsubscribeUrl: null });
  const logoUrl = branding.logoFileId ? `${origin}/api/public/logo` : null;
  const safeBody =
    renderSafeTicketSnapshotContent(
      templatedContent,
      notification.data.kind === "refund",
      orderLinkLabel,
    ) + paymentSummary;
  const result = await deliverOrganizationCommunication(env, {
    channel: "email",
    contentMarkdown: contentWithTicketLink + paymentSummary,
    deliveryId: notification.data.id,
    destination: notification.data.destination,
    fromName: senderConfig.fromName ?? undefined,
    messageId: notification.data.id,
    organizationId: job.organizationId,
    organizationLogoUrl: logoUrl,
    organizationName: branding.organizationName || undefined,
    physicalAddress: branding.physicalAddress,
    recipientName: notification.data.buyerName,
    replyTo: senderConfig.replyTo ?? undefined,
    sendingDomain: senderConfig.sendingDomain ?? undefined,
    sourceId: notification.data.id,
    sourceKind: "ticket_notification",
    subject: renderedSubject,
    unsubscribeUrl: null,
  });
  const recordResponse = await invokeOrganizationRpc(
    objectStub,
    "https://organization.internal/internal/ticketing/manage",
    {
      body: JSON.stringify({
        action: "record_ticket_notification_result",
        failureDetail: result.failureDetail,
        jobId: job.jobId,
        organizationId: job.organizationId,
        providerMessageId: result.providerMessageId,
        renderedContentMarkdown: safeBody,
        renderedSubject,
        status: result.status,
      }),
      headers: { "content-type": "application/json" },
      method: "POST",
    },
  );
  if (!recordResponse.ok) throw new Error("The ticket notification result was rejected.");
}
