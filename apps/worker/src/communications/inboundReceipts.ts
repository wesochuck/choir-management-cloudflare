import type { Env } from "../env";
import { sendViaCloudflareEmail } from "./cloudflareTransport";
import {
  escapeEmailHtml,
  renderEmailAction,
  renderEmailDocument,
  renderEmailHighlight,
} from "./emailPresentation";
import { configuredPlatformEmailSender } from "./provider";

export interface InboundReceiptInput {
  readonly aliasLabel: string;
  readonly attachmentFilenames?: readonly string[] | undefined;
  readonly canonicalOrigin: string | null;
  readonly kind: "queued" | "rejected";
  readonly messageId?: string | null | undefined;
  readonly organizationId: string;
  readonly organizationName: string;
  readonly originalSubject: string;
  readonly receiptId: string;
  readonly recipientCount?: number | undefined;
  readonly rejectionReason?: string | undefined;
  readonly senderEmail: string;
  readonly targetSummary: string;
}

function receiptHistoryUrl(input: InboundReceiptInput): string | null {
  if (!input.canonicalOrigin) return null;
  if (input.messageId) {
    return `${input.canonicalOrigin}/admin/communications?section=messages&message=${encodeURIComponent(input.messageId)}`;
  }
  return `${input.canonicalOrigin}/admin/communications?section=email-in`;
}

function formatReceiptAttachmentSection(attachmentNames: readonly string[]): {
  readonly html: string;
  readonly text: string;
} {
  if (attachmentNames.length === 0) return { html: "", text: "" };
  return {
    html: `<p style="color:#30343b;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:22px;margin:0 0 12px;"><strong>Attachments forwarded (${String(attachmentNames.length)}):</strong> ${escapeEmailHtml(attachmentNames.join(", "))}</p>`,
    text: `\nAttachments forwarded (${String(attachmentNames.length)}): ${attachmentNames.join(", ")}`,
  };
}

function buildReceiptContent(input: InboundReceiptInput): {
  readonly html: string;
  readonly subject: string;
  readonly text: string;
} {
  const isQueued = input.kind === "queued";
  const count = input.recipientCount ?? 0;
  const recipientWord = count === 1 ? "recipient" : "recipients";
  const reason = input.rejectionReason ?? "Your email could not be delivered to this group.";
  const historyUrl = receiptHistoryUrl(input);
  const attachments = formatReceiptAttachmentSection(input.attachmentFilenames ?? []);

  const subject = isQueued
    ? `Sent to ${input.aliasLabel}: ${input.originalSubject}`
    : `Could not send to ${input.aliasLabel}: ${input.originalSubject}`;

  const bodyHtml = isQueued
    ? `${renderEmailHighlight(
        `<p style="color:#17181d;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:21px;margin:0;">Your email to <strong>${escapeEmailHtml(input.aliasLabel)}</strong> (${escapeEmailHtml(input.targetSummary)}) has been queued for <strong>${String(count)}</strong> ${recipientWord}.</p>`,
      )}${attachments.html}<p style="color:#30343b;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:22px;margin:0 0 12px;">Member replies will be directed to your email address.</p>${historyUrl ? renderEmailAction("View delivery status", historyUrl) : ""}`
    : `${renderEmailHighlight(
        `<p style="color:#17181d;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:21px;margin:0;"><strong>Not sent:</strong> ${escapeEmailHtml(reason)}</p>`,
      )}<p style="color:#30343b;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:22px;margin:0 0 12px;">Target group: ${escapeEmailHtml(input.aliasLabel)} (${escapeEmailHtml(input.targetSummary)}).</p>${historyUrl ? renderEmailAction("Manage email-in addresses", historyUrl) : ""}`;

  const text = isQueued
    ? `Your email to ${input.aliasLabel} (${input.targetSummary}) has been queued for ${String(count)} ${recipientWord}.${attachments.text}\n\nMember replies will be directed to your email address.${historyUrl ? `\n\nView delivery status: ${historyUrl}` : ""}`
    : `Not sent: ${reason}\n\nTarget group: ${input.aliasLabel} (${input.targetSummary}).${historyUrl ? `\n\nManage email-in addresses: ${historyUrl}` : ""}`;

  const html = renderEmailDocument({
    bodyHtml,
    heading: isQueued ? "Group email queued" : "Group email could not be sent",
    organizationName: input.organizationName,
    preheader: isQueued
      ? `Queued for ${String(count)} ${recipientWord} in ${input.aliasLabel}`
      : reason,
  });

  return { html, subject: subject.slice(0, 300), text };
}

function isReceiptSendingEnabled(
  env: Pick<Env, "EXTERNAL_EFFECTS_MODE" | "PLATFORM_EMAIL" | "PLATFORM_EMAIL_MODE">,
): boolean {
  return (
    env.EXTERNAL_EFFECTS_MODE === "sandbox" &&
    env.PLATFORM_EMAIL_MODE === "sandbox" &&
    Boolean(env.PLATFORM_EMAIL)
  );
}

export async function sendInboundRelayReceipt(
  env: Pick<
    Env,
    | "CONTROL_DB"
    | "EXTERNAL_EFFECTS_MODE"
    | "PLATFORM_EMAIL"
    | "PLATFORM_EMAIL_ALLOWED_RECIPIENTS"
    | "PLATFORM_EMAIL_FROM"
    | "PLATFORM_EMAIL_MODE"
  > &
    Partial<Pick<Env, "ORGANIZATION_STORE">>,
  input: InboundReceiptInput,
): Promise<void> {
  if (!isReceiptSendingEnabled(env)) return;

  const sender = configuredPlatformEmailSender(env);
  if (!sender.fromEmail) return;

  const content = buildReceiptContent(input);
  try {
    const result = await sendViaCloudflareEmail(
      env,
      {
        from: { email: sender.fromEmail, name: input.organizationName },
        headers: {
          "Auto-Submitted": "auto-generated",
          "X-Entity-Ref-ID": input.receiptId,
        },
        html: content.html,
        organizationId: input.organizationId,
        sourceId: input.receiptId,
        sourceKind: "inbound_relay_receipt",
        subject: content.subject,
        text: content.text,
        to: input.senderEmail,
      },
      {
        allowlistBehavior: "suppress",
        suppressedBehavior: "silent",
      },
    );
    if (env.ORGANIZATION_STORE) {
      const { organizationStoreStub } = await import("../organization/rpc/client");
      await organizationStoreStub(
        { ORGANIZATION_STORE: env.ORGANIZATION_STORE },
        input.organizationId,
      ).recordEmailActivity({
        actorId: "",
        actorType: "system",
        automatic: true,
        category: "system",
        contactId: null,
        failureDetail: result.failureDetail,
        href: input.messageId
          ? `/admin/communications?section=messages&message=${encodeURIComponent(input.messageId)}`
          : "/admin/communications?section=email-in",
        occurredAt: new Date().toISOString(),
        organizationId: input.organizationId,
        profileId: null,
        providerMessageId: result.providerMessageId,
        recipientEmail: input.senderEmail,
        recipientName: "",
        sourceId: input.receiptId,
        sourceKind: "inbound_relay_receipt",
        status: result.status,
        subject: content.subject,
      });
    }
  } catch {
    // Best-effort receipt: never fail inbound email intake because the receipt could not send.
  }
}
