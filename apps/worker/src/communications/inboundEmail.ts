import type { InboundEmailAlias, InboundEmailEventStatus } from "@choir/contracts";
import {
  audienceFromInboundEmailAlias,
  communicationReach,
  parseInboundRecipientTag,
  summarizeInboundAliasTarget,
} from "@choir/domain";
import PostalMime, { addressParser, type Email as ParsedPostalMimeEmail } from "postal-mime";

import type { Env } from "../env";
import {
  resolveInboundAliasRouteByTag,
  type ResolvedInboundAliasRoute,
} from "../organization/inboundEmailRouteRegistry";
import { resolveRecipients } from "../organization/organizationCommunications";
import { organizationStoreStub } from "../organization/rpc/client";
import {
  MAX_INBOUND_RAW_EMAIL_BYTES,
  deleteInboundAttachments,
  uploadInboundAttachments,
  validateInboundAttachments,
  type StoredInboundAttachmentRecord,
  type ValidatedInboundAttachment,
} from "./inboundAttachments";
import { verifyInboundEmailAuthentication } from "./inboundAuth";
import { sendInboundRelayReceipt } from "./inboundReceipts";
import { sanitizeInboundEmailContent, type SanitizedInboundContent } from "./inboundSanitizer";

const MAX_INBOUND_RECIPIENTS = 500;

interface AuthorizedInboundSender {
  readonly email: string;
  readonly name: string;
  readonly userId: string;
}

interface VerifiedInboundContext {
  readonly authorizedSender: AuthorizedInboundSender;
  readonly baseAddress: string;
  readonly canonicalOrigin: string | null;
  readonly dedupeKey: string;
  readonly parsed: ParsedPostalMimeEmail;
  readonly route: ResolvedInboundAliasRoute;
  readonly sanitized: SanitizedInboundContent;
  readonly sourceMessageId: string | null;
}

async function authorizeVerifiedOrganizationAdminSender(
  db: D1Database,
  organizationId: string,
  normalizedSenderEmail: string,
): Promise<AuthorizedInboundSender | null> {
  const row = await db
    .prepare(
      `SELECT u.id AS userId, u.name AS name, u.email AS email
       FROM member m
       JOIN user u ON u.id = m.userId
       WHERE m.organizationId = ?
         AND lower(u.email) = ?
         AND u.emailVerified = 1
         AND m.role IN ('owner', 'admin')
       LIMIT 1`,
    )
    .bind(organizationId, normalizedSenderEmail)
    .first<AuthorizedInboundSender>();
  if (!row) return null;
  return {
    email: row.email.trim().toLowerCase(),
    name: row.name.trim() || "Organization Administrator",
    userId: row.userId,
  };
}

async function computeInboundDedupeKey(input: {
  readonly aliasId: string;
  readonly dateHeader: string;
  readonly messageIdHeader: string | null;
  readonly rawSize: number;
  readonly senderEmail: string;
  readonly subject: string;
}): Promise<string> {
  const material = input.messageIdHeader?.trim()
    ? `${input.aliasId}|${input.messageIdHeader.trim()}`
    : `${input.aliasId}|${input.senderEmail}|${input.subject}|${input.dateHeader}|${String(input.rawSize)}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(material));
  const hex = Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  return `inbound-relay:${hex.slice(0, 48)}`;
}

function canonicalOriginForHost(hostname: string | null): string | null {
  if (!hostname?.trim()) return null;
  const host = hostname.trim().toLowerCase();
  const protocol = host === "localhost" || host.startsWith("localhost:") ? "http" : "https";
  return `${protocol}://${host}`;
}

function resolveSourceMessageId(parsed: ParsedPostalMimeEmail, headers: Headers): string | null {
  const parsedId = parsed.messageId?.trim() ?? "";
  if (parsedId.length > 0) return parsedId;
  const headerId = headers.get("message-id")?.trim() ?? "";
  return headerId.length > 0 ? headerId : null;
}

async function resolveAndValidateEnvelope(
  message: ForwardableEmailMessage,
  env: Env,
): Promise<{ readonly baseAddress: string; readonly route: ResolvedInboundAliasRoute } | null> {
  const baseAddress = env.INBOUND_EMAIL_BASE_ADDRESS?.trim() ?? "";
  if (!baseAddress) {
    message.setReject("Inbound group email is not enabled.");
    return null;
  }
  if (message.rawSize > MAX_INBOUND_RAW_EMAIL_BYTES) {
    message.setReject("Message exceeds the 22 MB inbound size limit.");
    return null;
  }
  const routingTag = parseInboundRecipientTag(message.to, baseAddress);
  if (!routingTag) {
    message.setReject("Unknown recipient address.");
    return null;
  }
  const route = await resolveInboundAliasRouteByTag(env.CONTROL_DB, routingTag);
  if (!route) {
    message.setReject("Unknown recipient address.");
    return null;
  }
  return { baseAddress, route };
}

async function parseAndAuthorizeInboundMessage(
  message: ForwardableEmailMessage,
  env: Env,
): Promise<VerifiedInboundContext | null> {
  const resolved = await resolveAndValidateEnvelope(message, env);
  if (!resolved) return null;
  const { baseAddress, route } = resolved;

  const rawBuffer = await new Response(message.raw).arrayBuffer();
  if (rawBuffer.byteLength > MAX_INBOUND_RAW_EMAIL_BYTES) {
    message.setReject("Message exceeds the 22 MB inbound size limit.");
    return null;
  }

  const parsed = await PostalMime.parse(rawBuffer);
  const fromHeaders = parsed.headers.filter((header) => header.key === "from");
  if (fromHeaders.length !== 1) {
    message.setReject("Message must have exactly one From header.");
    return null;
  }
  const parsedFromAddresses = addressParser(fromHeaders[0]?.value ?? "", { flatten: true })
    .map((entry) => entry.address)
    .filter((address): address is string => Boolean(address && address.trim().length > 0));
  // Per Cloudflare Email Workers guidance, inspect only the first Authentication-Results
  // header in raw MIME order rather than message.headers.get(), which joins repeated fields.
  const firstAuthenticationResults =
    parsed.headers.find((header) => header.key === "authentication-results")?.value ?? null;
  const authCheck = verifyInboundEmailAuthentication({
    authenticationResultsHeader: firstAuthenticationResults,
    autoSubmittedHeader: message.headers.get("auto-submitted"),
    envelopeFrom: message.from,
    inboundBaseAddress: baseAddress,
    parsedFromAddresses,
    platformFromAddress: env.PLATFORM_EMAIL_FROM,
    precedenceHeader: message.headers.get("precedence"),
  });
  if (!authCheck.ok) {
    message.setReject(authCheck.reason);
    return null;
  }

  const authorizedSender = await authorizeVerifiedOrganizationAdminSender(
    env.CONTROL_DB,
    route.organizationId,
    authCheck.senderEmail,
  );
  if (!authorizedSender) {
    message.setReject("Sender is not authorized for this group.");
    return null;
  }

  const sanitized = sanitizeInboundEmailContent({
    html: parsed.html,
    subject: parsed.subject ?? message.headers.get("subject") ?? undefined,
    text: parsed.text,
  });
  const sourceMessageId = resolveSourceMessageId(parsed, message.headers);
  const dedupeKey = await computeInboundDedupeKey({
    aliasId: route.aliasId,
    dateHeader: message.headers.get("date") ?? "",
    messageIdHeader: sourceMessageId,
    rawSize: rawBuffer.byteLength,
    senderEmail: authorizedSender.email,
    subject: sanitized.subject,
  });

  return {
    authorizedSender,
    baseAddress,
    canonicalOrigin: canonicalOriginForHost(route.canonicalHostname),
    dedupeKey,
    parsed,
    route,
    sanitized,
    sourceMessageId,
  };
}

async function rejectWithDirectorReceipt(
  env: Env,
  context: VerifiedInboundContext,
  input: {
    readonly aliasId: string | null;
    readonly aliasLabel: string;
    readonly attachmentCount: number;
    readonly reason: string;
    readonly status: Exclude<InboundEmailEventStatus, "queued">;
    readonly targetSummary: string;
  },
): Promise<void> {
  const stub = organizationStoreStub(env, context.route.organizationId);
  const recorded = await stub.recordInboundEmailRejection({
    aliasId: input.aliasId,
    aliasLabel: input.aliasLabel,
    attachmentCount: input.attachmentCount,
    dedupeKey: context.dedupeKey,
    organizationId: context.route.organizationId,
    rejectionReason: input.reason,
    routingTag: context.route.routingTag,
    senderEmail: context.authorizedSender.email,
    senderName: context.authorizedSender.name,
    senderUserId: context.authorizedSender.userId,
    status: input.status,
    subject: context.sanitized.subject,
  });
  await sendInboundRelayReceipt(env, {
    aliasLabel: input.aliasLabel,
    canonicalOrigin: context.canonicalOrigin,
    kind: "rejected",
    organizationId: context.route.organizationId,
    organizationName: context.route.organizationName,
    originalSubject: context.sanitized.subject,
    receiptId: `inbound-reject:${recorded.eventId}`,
    rejectionReason: input.reason,
    senderEmail: context.authorizedSender.email,
    targetSummary: input.targetSummary,
  });
}

async function commitAndNotifyBroadcast(
  env: Env,
  context: VerifiedInboundContext,
  alias: InboundEmailAlias,
  targetSummary: string,
  attachments: readonly ValidatedInboundAttachment[],
  recipients: Awaited<ReturnType<typeof resolveRecipients>>["recipients"],
): Promise<void> {
  const messageId = crypto.randomUUID();
  const jobId = crypto.randomUUID();
  const requestId = crypto.randomUUID();
  const stub = organizationStoreStub(env, context.route.organizationId);
  let uploadedAttachments: readonly StoredInboundAttachmentRecord[] = [];

  if (attachments.length > 0) {
    uploadedAttachments = await uploadInboundAttachments(
      env.ORGANIZATION_FILES,
      context.route.organizationId,
      messageId,
      attachments,
    );
  }

  try {
    const committed = await stub.commitInboundEmailCommunication({
      aliasId: alias.id,
      aliasLabel: alias.label,
      attachments: [...uploadedAttachments],
      contentMarkdown: context.sanitized.contentMarkdown || "(See attached files.)",
      dedupeKey: context.dedupeKey,
      jobId,
      messageId,
      organizationId: context.route.organizationId,
      recipients: [...recipients],
      requestId,
      routingTag: context.route.routingTag,
      sanitizedHtml: context.sanitized.sanitizedHtml || null,
      senderEmail: context.authorizedSender.email,
      senderName: context.authorizedSender.name,
      senderUserId: context.authorizedSender.userId,
      sourceMessageId: context.sourceMessageId,
      subject: context.sanitized.subject,
    });
    if (committed.duplicate) {
      if (uploadedAttachments.length > 0) {
        await deleteInboundAttachments(
          env.ORGANIZATION_FILES,
          context.route.organizationId,
          uploadedAttachments.map((item) => item.r2Key),
        ).catch(() => undefined);
      }
      return;
    }

    await sendInboundRelayReceipt(env, {
      aliasLabel: alias.label,
      attachmentFilenames: uploadedAttachments.map((item) => item.filename),
      canonicalOrigin: context.canonicalOrigin,
      kind: "queued",
      messageId: committed.messageId,
      organizationId: context.route.organizationId,
      organizationName: context.route.organizationName,
      originalSubject: context.sanitized.subject,
      receiptId: `inbound-queued:${committed.messageId}`,
      recipientCount: committed.recipientCount,
      senderEmail: context.authorizedSender.email,
      targetSummary,
    });
  } catch (error: unknown) {
    if (uploadedAttachments.length > 0) {
      await deleteInboundAttachments(
        env.ORGANIZATION_FILES,
        context.route.organizationId,
        uploadedAttachments.map((item) => item.r2Key),
      ).catch(() => undefined);
    }
    throw error;
  }
}

export async function handleInboundEmail(
  message: ForwardableEmailMessage,
  env: Env,
): Promise<void> {
  const context = await parseAndAuthorizeInboundMessage(message, env);
  if (!context) return;

  const stub = organizationStoreStub(env, context.route.organizationId);
  const intake = await stub.evaluateInboundEmailIntake({
    aliasId: context.route.aliasId,
    baseAddress: context.baseAddress,
    dedupeKey: context.dedupeKey,
    organizationId: context.route.organizationId,
  });
  if (intake.decision === "duplicate") return;

  if (intake.decision === "reject") {
    await rejectWithDirectorReceipt(env, context, {
      aliasId: intake.alias?.id ?? null,
      aliasLabel: intake.alias?.label ?? context.route.routingTag,
      attachmentCount: context.parsed.attachments.length,
      reason: intake.reason,
      status: intake.status,
      targetSummary: intake.alias
        ? summarizeInboundAliasTarget(intake.alias)
        : context.route.routingTag,
    });
    return;
  }

  const alias = intake.alias;
  const targetSummary = summarizeInboundAliasTarget(alias);
  const attachmentValidation = validateInboundAttachments(context.parsed.attachments);
  if (!attachmentValidation.ok) {
    await rejectWithDirectorReceipt(env, context, {
      aliasId: alias.id,
      aliasLabel: alias.label,
      attachmentCount: context.parsed.attachments.length,
      reason: attachmentValidation.reason,
      status: "rejected_size_or_attachment",
      targetSummary,
    });
    return;
  }

  if (!context.sanitized.contentMarkdown.trim() && attachmentValidation.attachments.length === 0) {
    await rejectWithDirectorReceipt(env, context, {
      aliasId: alias.id,
      aliasLabel: alias.label,
      attachmentCount: 0,
      reason: "Your email had no message text or attachments to send.",
      status: "rejected_size_or_attachment",
      targetSummary,
    });
    return;
  }

  const resolution = await resolveRecipients(
    env,
    env.CONTROL_DB,
    context.route.organizationId,
    audienceFromInboundEmailAlias(alias),
    "Email",
    context.canonicalOrigin,
  );
  const reach = communicationReach(resolution.recipients, "Email");

  if (reach.total === 0) {
    await rejectWithDirectorReceipt(env, context, {
      aliasId: alias.id,
      aliasLabel: alias.label,
      attachmentCount: attachmentValidation.attachments.length,
      reason: `No deliverable recipients matched "${targetSummary}". Check RSVP statuses or email delivery preferences.`,
      status: "rejected_no_recipients",
      targetSummary,
    });
    return;
  }

  if (resolution.audienceOverLimit || reach.total > MAX_INBOUND_RECIPIENTS) {
    await rejectWithDirectorReceipt(env, context, {
      aliasId: alias.id,
      aliasLabel: alias.label,
      attachmentCount: attachmentValidation.attachments.length,
      reason: `This group currently resolves ${String(reach.total)} recipients, which exceeds the ${String(MAX_INBOUND_RECIPIENTS)}-recipient email-in limit. Please send through the Communications portal review workflow.`,
      status: "rejected_recipient_limit",
      targetSummary,
    });
    return;
  }

  await commitAndNotifyBroadcast(
    env,
    context,
    alias,
    targetSummary,
    attachmentValidation.attachments,
    resolution.recipients,
  );
}
