import {
  COMMUNICATION_RECIPIENTS_MAX,
  communicationDeliveryRecipientsPageResponseSchema,
  communicationDeliverySummarySchema,
  communicationHistoryPageResponseSchema,
  communicationMessageSchema,
  communicationMessagesResponseSchema,
  communicationRecipientSubjectFromLegacy,
  communicationRecipientSubjectSchema,
  communicationScheduledMessagesResponseSchema,
  communicationTemplateSchema,
  communicationTemplatesResponseSchema,
  type CommunicationAudienceRequest,
  type CommunicationChannel,
  type CommunicationDeliveryRecipient,
  type CommunicationDeliverySummary,
  type CommunicationDraftRequest,
  type CommunicationHistoryItem,
  type CommunicationMessage,
  type CommunicationReach,
  type CommunicationRecipientSubject,
  type CommunicationRsvpIneligibility,
  type CommunicationScheduledMessage,
  type CommunicationSendRequest,
  type CommunicationTemplate,
  type CommunicationTemplateRequest,
} from "@choir/contracts";
import {
  communicationReach,
  dedupeCommunicationCandidates,
  isPerformer,
  normalizeEmail,
  type CommunicationRecipientCandidate,
} from "@choir/domain";
import { z } from "zod";

import type { Env } from "../env";
import { issueSignedLink } from "../security/signedLinks";
import {
  issuePromotionReviewSnapshot,
  verifyPromotionReviewSnapshot,
} from "../communications/promotionReviewSnapshot";
import { CommunicationRepositoryError } from "./communicationRepositoryError";
import { listOrganizationProfileEmails } from "./profiles";
import { organizationStoreStub } from "./rpc/client";
import type { communicationAutomationSchema } from "./communicationStore/contracts";
import {
  mutateOrganizationStore,
  readOrganizationStore,
  storeErrorCode,
  storeErrorStatus,
} from "./rpc/repository";
import { deliveryJobResponseSchema, type InboxNotification } from "./communicationStore/contracts";

const candidateResponseSchema = z.object({
  contactsOverLimit: z.boolean().default(false),
  audienceOverLimit: z.boolean().default(false),
  ticketBuyerPurchasesOverLimit: z.number().int().nonnegative().default(0),
  undeliverableTicketBuyerPurchases: z.number().int().nonnegative().default(0),
  recipients: z.array(
    z.object({
      displayName: z.string().min(1).max(200),
      doNotEmail: z.boolean(),
      email: z.string().max(320).nullable(),
      emailSuppressed: z.boolean(),
      emailUnsubscribed: z.boolean().default(false),
      phone: z.string().max(40).nullable().default(null),
      profileId: z.uuid(),
      providerBounced: z.boolean().default(false),
      smsSuppressed: z.boolean().default(false),
      smsUnsubscribed: z.boolean().default(false),
      subject: communicationRecipientSubjectSchema.optional(),
      voicePart: z.string().max(100),
    }),
  ),
});
// D1 permits at most 100 bound parameters per statement. Each email uses one.
const EMAIL_SUPPRESSION_LOOKUP_BATCH_SIZE = 100;
export { CommunicationRepositoryError } from "./communicationRepositoryError";
export {
  handleTestEmailDelivery,
  renderTestEmailPayload,
  TestEmailValidationError,
} from "./communicationTestEmail";
export { deliveryJobResponseSchema } from "./communicationStore/contracts";
const retryResponseSchema = z.object({
  messageId: z.uuid(),
  retried: z.number().int().nonnegative(),
});

async function failure(response: Response): Promise<CommunicationRepositoryError> {
  return new CommunicationRepositoryError(
    await storeErrorCode(response, "communication_repository_error"),
    storeErrorStatus(response),
  );
}

async function post(
  env: Pick<Env, "ORGANIZATION_STORE">,
  organizationId: string,
  path: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const response = await mutateOrganizationStore(env, organizationId, path, body);
  if (!response.ok) throw await failure(response);
  return response;
}

interface Recipient {
  readonly email: string;
  readonly name: string;
  readonly phone: string;
  readonly profileId: string;
  readonly subject: CommunicationRecipientSubject;
  readonly unsubscribeUrl: string | null;
}

async function globallySuppressedEmails(
  database: D1Database,
  recipients: readonly { readonly email: string }[],
): Promise<ReadonlySet<string>> {
  const emails = [
    ...new Set(
      recipients.map(({ email }) => normalizeEmail(email)).filter((email) => email.length > 0),
    ),
  ];
  if (emails.length === 0) return new Set();
  const suppressed = new Set<string>();
  for (let offset = 0; offset < emails.length; offset += EMAIL_SUPPRESSION_LOOKUP_BATCH_SIZE) {
    const batch = emails.slice(offset, offset + EMAIL_SUPPRESSION_LOOKUP_BATCH_SIZE);
    const placeholders = batch.map(() => "?").join(", ");
    const result = await database
      .prepare(
        `SELECT email_normalized AS emailNormalized FROM email_recipient_suppressions
         WHERE active = 1 AND email_normalized IN (${placeholders})`,
      )
      .bind(...batch)
      .all<{ readonly emailNormalized: string }>();
    for (const { emailNormalized } of result.results) suppressed.add(emailNormalized);
  }
  return suppressed;
}

export interface AutomatedCommunicationRecipient {
  readonly email: string;
  readonly name: string;
  readonly phone: string;
  readonly profileId: string;
  readonly userId?: string;
}

type AutomatedCommunicationEnv = Pick<Env, "ORGANIZATION_STORE" | "SIGNED_LINK_SECRET">;

const RSVP_INELIGIBLE_PREVIEW_LIMIT = 200;

export async function resolveRecipients(
  env: Env,
  database: D1Database,
  organizationId: string,
  audience: CommunicationAudienceRequest,
  channel: CommunicationChannel,
  unsubscribeOrigin: string | null,
): Promise<{
  readonly audienceOverLimit: boolean;
  readonly recipients: readonly Recipient[];
  readonly rsvpIneligible: CommunicationRsvpIneligibility;
  readonly ticketBuyerPurchasesOverLimit: number;
  readonly undeliverableTicketBuyerPurchases: number;
}> {
  const [response, emails] = await Promise.all([
    post(env, organizationId, "/internal/communications/audience", {
      audience,
      includeEmailCopies: channel !== "SMS",
      organizationId,
    }),
    listOrganizationProfileEmails(database, organizationId),
  ]);
  const resolution = candidateResponseSchema.parse(await response.json());
  const candidates = resolution.recipients;
  const issuedAt = Math.floor(Date.now() / 1_000);
  const voicePartByProfileId = new Map<string, string>();
  for (const candidate of candidates) {
    const subject: CommunicationRecipientSubject =
      candidate.subject ?? communicationRecipientSubjectFromLegacy(candidate.profileId);
    if (subject.kind === "profile" && !voicePartByProfileId.has(subject.profileId)) {
      voicePartByProfileId.set(subject.profileId, candidate.voicePart);
    }
  }
  // Each audience was built independently in the store. Merge by normalized
  // destination with suppression precedence: an active unsubscribe,
  // suppression, explicit unsubscribed status, or provider bounce from any
  // identity blocks that destination even when another audience selected it.
  // Member emails resolve from D1 identity data; contacts and commerce carry
  // their own delivery email. Precompute the lookup Map once (never .find in
  // a growing loop).
  const domainCandidates: CommunicationRecipientCandidate[] = candidates.map((candidate) => {
    const subject: CommunicationRecipientSubject =
      candidate.subject ?? communicationRecipientSubjectFromLegacy(candidate.profileId);
    const isMember = subject.kind === "profile" && emails.has(subject.profileId);
    return {
      displayName: candidate.displayName,
      doNotEmail: candidate.doNotEmail,
      email: candidate.email ?? (isMember ? (emails.get(subject.profileId) ?? null) : null),
      emailSuppressed: candidate.emailSuppressed,
      emailUnsubscribed: candidate.emailUnsubscribed,
      phone: candidate.phone,
      providerBounced: candidate.providerBounced,
      smsSuppressed: candidate.smsSuppressed,
      smsUnsubscribed: candidate.smsUnsubscribed,
      subjectId: subjectIdOf(subject),
      subjectKind: subject.kind,
    };
  });
  const resolved = dedupeCommunicationCandidates(domainCandidates);
  const audienceOverLimit =
    resolution.audienceOverLimit ||
    resolution.contactsOverLimit ||
    resolved.length > COMMUNICATION_RECIPIENTS_MAX;
  const globallySuppressed = await globallySuppressedEmails(database, resolved);
  const recipients: Recipient[] = [];
  for (let offset = 0; offset < resolved.length; offset += 100) {
    recipients.push(
      ...(await Promise.all(
        resolved.slice(offset, offset + 100).map(async (recipient) => {
          const subject = subjectFromKindId(recipient.subjectKind, recipient.subjectId);
          // Phase 7 typed unsubscribe subject: profile and contact recipients
          // carry their kind in `resourceId` with the underlying ID in
          // `subjectId`. Legacy profile tokens omit `resourceId` and still verify
          // as profiles. Phase 9 resolves Ticket Buyer and Donor audiences to
          // contact subjects, so commerce recipients carry contact tokens too;
          // historical `ticket_purchase`/`donation` subjects never verify and are
          // never minted for new sends.
          const tokenable =
            !audienceOverLimit &&
            audience.ticketBuyerMode !== "ticket_service" &&
            recipient.email !== "" &&
            unsubscribeOrigin !== null &&
            (subject.kind === "contact" || subject.kind === "profile");
          const token = tokenable
            ? await issueSignedLink(env.SIGNED_LINK_SECRET, {
                algorithm: "HS256",
                expiresAt: issuedAt + 365 * 24 * 60 * 60,
                issuedAt,
                organizationId,
                purpose: "unsubscribe",
                resourceId: subject.kind,
                revocation: "email-v1",
                subjectId: recipient.subjectId,
                version: 1,
              })
            : null;
          return {
            email: globallySuppressed.has(normalizeEmail(recipient.email)) ? "" : recipient.email,
            name: recipient.displayName,
            phone: recipient.phone,
            profileId: recipient.subjectId,
            subject,
            unsubscribeUrl:
              token && unsubscribeOrigin
                ? `${unsubscribeOrigin}/unsubscribe?token=${encodeURIComponent(token)}`
                : null,
          };
        }),
      )),
    );
  }
  const ineligible =
    channel !== "SMS" && audience.targetAudiences.includes("Members")
      ? recipients
          .filter(
            (recipient) =>
              recipient.subject.kind === "profile" &&
              recipient.email.trim().length > 0 &&
              !isPerformer({ voicePart: voicePartByProfileId.get(recipient.profileId) ?? "" }),
          )
          .sort(
            (left, right) =>
              left.name.localeCompare(right.name, undefined, { sensitivity: "base" }) ||
              left.profileId.localeCompare(right.profileId),
          )
      : [];
  const rsvpIneligible: CommunicationRsvpIneligibility = {
    missingVoicePartCount: ineligible.length,
    recipients: ineligible.slice(0, RSVP_INELIGIBLE_PREVIEW_LIMIT).map((recipient) => ({
      displayName: recipient.name,
      profileId: recipient.profileId,
      reason: "missing_voice_part",
    })),
  };
  return {
    audienceOverLimit,
    recipients,
    rsvpIneligible,
    ticketBuyerPurchasesOverLimit: resolution.ticketBuyerPurchasesOverLimit,
    undeliverableTicketBuyerPurchases: resolution.undeliverableTicketBuyerPurchases,
  };
}

function subjectIdOf(subject: CommunicationRecipientSubject): string {
  switch (subject.kind) {
    case "profile":
      return subject.profileId;
    case "contact":
      return subject.contactId;
    case "ticket_purchase":
      return subject.purchaseId;
    case "donation":
      return subject.donationId;
    case "user":
      return subject.userId;
  }
}

function subjectFromKindId(
  kind: CommunicationRecipientSubject["kind"],
  id: string,
): CommunicationRecipientSubject {
  switch (kind) {
    case "profile":
      return { kind, profileId: id };
    case "contact":
      return { kind, contactId: id };
    case "ticket_purchase":
      return { kind, purchaseId: id };
    case "donation":
      return { kind, donationId: id };
    case "user":
      return { kind, userId: id };
  }
}

export async function previewCommunicationReach(
  env: Env,
  database: D1Database,
  organizationId: string,
  request: Pick<CommunicationSendRequest, "audience" | "channel"> & {
    readonly contentMarkdown?: string | undefined;
    readonly draftRevision?: number | undefined;
    readonly eventPromotion?: NonNullable<CommunicationSendRequest["eventPromotion"]> | undefined;
    readonly messageId?: string | undefined;
    readonly subject?: string | undefined;
  },
): Promise<
  CommunicationReach & {
    readonly reviewSnapshot?: string;
    readonly rsvpIneligible: CommunicationRsvpIneligibility;
  }
> {
  const resolution = await resolveRecipients(
    env,
    database,
    organizationId,
    request.audience,
    request.channel,
    null,
  );
  const reach = communicationReach(
    resolution.recipients,
    request.channel,
    resolution.undeliverableTicketBuyerPurchases,
    resolution.ticketBuyerPurchasesOverLimit,
    resolution.audienceOverLimit,
  );
  if (!request.eventPromotion && !request.messageId) {
    return { ...reach, rsvpIneligible: resolution.rsvpIneligible };
  }
  if (
    !request.messageId ||
    !request.draftRevision ||
    request.contentMarkdown === undefined ||
    request.subject === undefined
  ) {
    throw new CommunicationRepositoryError("event_promotion_review_context_required", 400);
  }
  const reviewSnapshot = await issuePromotionReviewSnapshot(env.SIGNED_LINK_SECRET, {
    audience: request.audience,
    channel: request.channel,
    contentMarkdown: request.contentMarkdown,
    draftRevision: request.draftRevision,
    eventId: request.eventPromotion?.eventId ?? null,
    messageId: request.messageId,
    organizationId,
    recipients: resolution.recipients,
    subject: request.subject,
  });
  return { ...reach, reviewSnapshot, rsvpIneligible: resolution.rsvpIneligible };
}

interface ActorContext {
  readonly actorUserId: string;
  readonly actorUserName?: string | undefined;
  readonly organizationId: string;
  readonly requestId: string;
}

export async function saveCommunicationDraft(
  env: Env,
  database: D1Database,
  context: ActorContext,
  message: CommunicationDraftRequest,
): Promise<CommunicationMessage> {
  const resolution = await resolveRecipients(
    env,
    database,
    context.organizationId,
    message.audience,
    message.channel,
    null,
  );
  const reach = communicationReach(
    resolution.recipients,
    message.channel,
    resolution.undeliverableTicketBuyerPurchases,
    resolution.ticketBuyerPurchasesOverLimit,
    resolution.audienceOverLimit,
  );
  const response = await post(env, context.organizationId, "/internal/communications/manage", {
    action: "save-draft",
    ...context,
    message,
    messageId: message.messageId ?? crypto.randomUUID(),
    reach,
  });
  return communicationMessageSchema.parse(await response.json());
}

async function assertCommunicationReview(
  env: Env,
  organizationId: string,
  message: CommunicationSendRequest,
  recipients: readonly Recipient[],
): Promise<void> {
  if (
    !message.eventPromotion &&
    communicationReach(recipients, message.channel).total <= 500 &&
    !message.reviewSnapshot
  )
    return;
  if (!message.reviewSnapshot || !message.messageId || !message.expectedRevision) {
    throw new CommunicationRepositoryError("event_promotion_review_required", 409);
  }
  const reviewStatus = await verifyPromotionReviewSnapshot(
    env.SIGNED_LINK_SECRET,
    message.reviewSnapshot,
    {
      audience: message.audience,
      channel: message.channel,
      contentMarkdown: message.contentMarkdown,
      draftRevision: message.expectedRevision,
      eventId: message.eventPromotion?.eventId ?? null,
      messageId: message.messageId,
      organizationId: organizationId,
      recipients: recipients,
      subject: message.subject,
    },
  );
  if (reviewStatus !== "valid") {
    throw new CommunicationRepositoryError(
      reviewStatus === "expired"
        ? "event_promotion_review_expired"
        : reviewStatus === "stale"
          ? "event_promotion_review_stale"
          : "event_promotion_review_invalid",
      409,
    );
  }
}

export async function sendOrganizationCommunication(
  env: Env,
  database: D1Database,
  context: ActorContext & { readonly organizationOrigin: string },
  message: CommunicationSendRequest,
  idempotencyKey?: string,
): Promise<CommunicationMessage> {
  const resolution = await resolveRecipients(
    env,
    database,
    context.organizationId,
    message.audience,
    message.channel,
    context.organizationOrigin,
  );
  if (resolution.ticketBuyerPurchasesOverLimit > 0) {
    throw new CommunicationRepositoryError(
      message.eventPromotion
        ? "event_promotion_audience_exceeds_limit"
        : "ticket_service_audience_exceeds_limit",
      409,
    );
  }
  if (resolution.audienceOverLimit) {
    throw new CommunicationRepositoryError("communication_audience_exceeds_limit", 409);
  }
  await assertCommunicationReview(env, context.organizationId, message, resolution.recipients);
  const response = await post(env, context.organizationId, "/internal/communications/manage", {
    action: "send",
    ...context,
    dedupeKey: message.eventPromotion
      ? `event-promotion:${message.eventPromotion.eventId}:${message.eventPromotion.announcementKind}:${message.eventPromotion.parentMessageId ?? "initial"}:${message.messageId ?? "new"}`
      : idempotencyKey,
    jobId: crypto.randomUUID(),
    message,
    messageId: message.messageId ?? crypto.randomUUID(),
    recipients: resolution.recipients,
    audienceOverLimit: resolution.audienceOverLimit,
    ticketBuyerPurchasesOverLimit: resolution.ticketBuyerPurchasesOverLimit,
    undeliverableTicketBuyerPurchases: resolution.undeliverableTicketBuyerPurchases,
  });
  return communicationMessageSchema.parse(await response.json());
}

export async function cancelOrganizationCommunication(
  env: Env,
  context: ActorContext,
  messageId: string,
): Promise<CommunicationMessage> {
  const response = await post(env, context.organizationId, "/internal/communications/manage", {
    action: "cancel",
    ...context,
    messageId,
  });
  return communicationMessageSchema.parse(await response.json());
}

export async function readOrganizationCommunicationTemplate(
  env: AutomatedCommunicationEnv,
  organizationId: string,
  templateId: string,
): Promise<CommunicationTemplate> {
  const response = await readOrganizationStore(
    env,
    organizationId,
    "/internal/communications/template",
    {
      templateId,
    },
  );
  if (!response.ok) throw await failure(response);
  return communicationTemplateSchema.parse(await response.json());
}

export async function queueAutomatedOrganizationCommunication(
  env: AutomatedCommunicationEnv,
  context: ActorContext & { readonly organizationOrigin: string },
  input: {
    readonly automation?: z.infer<typeof communicationAutomationSchema> | undefined;
    readonly contentMarkdown: string;
    readonly dedupeKey?: string;
    readonly eventId: string | null;
    readonly inboxNotification?: InboxNotification | undefined;
    readonly recipients: readonly AutomatedCommunicationRecipient[];
    readonly subject: string;
  },
): Promise<CommunicationMessage> {
  const issuedAt = Math.floor(Date.now() / 1_000);
  const recipients = await Promise.all(
    input.recipients.map(async (recipient) => {
      const trimmedProfileId = recipient.profileId.trim();
      if (!trimmedProfileId) {
        const trimmedUserId = recipient.userId?.trim();
        const userKey =
          trimmedUserId && trimmedUserId.length > 0
            ? trimmedUserId
            : recipient.email.trim().toLowerCase();
        return {
          email: recipient.email,
          name: recipient.name,
          phone: recipient.phone,
          profileId: `user:${userKey}`,
          subject: { kind: "user" as const, userId: userKey },
          unsubscribeUrl: null,
        };
      }
      const unsubscribeToken = recipient.email
        ? await issueSignedLink(env.SIGNED_LINK_SECRET, {
            algorithm: "HS256",
            expiresAt: issuedAt + 365 * 24 * 60 * 60,
            issuedAt,
            organizationId: context.organizationId,
            purpose: "unsubscribe",
            resourceId: "profile",
            revocation: "email-v1",
            subjectId: trimmedProfileId,
            version: 1,
          })
        : null;
      return {
        email: recipient.email,
        name: recipient.name,
        phone: recipient.phone,
        profileId: trimmedProfileId,
        unsubscribeUrl:
          unsubscribeToken && recipient.email
            ? `${context.organizationOrigin}/unsubscribe?token=${encodeURIComponent(unsubscribeToken)}`
            : null,
      };
    }),
  );
  const profileAudienceIds = recipients
    .filter((recipient) => !("subject" in recipient))
    .map(({ profileId }) => profileId);
  const response = await post(env, context.organizationId, "/internal/communications/manage", {
    action: "send",
    actorType: "organization_system",
    ...context,
    automation: input.automation,
    dedupeKey: input.dedupeKey,
    inboxNotification: input.inboxNotification,
    jobId: crypto.randomUUID(),
    message: {
      audience: {
        eventId: input.eventId,
        globalStatuses: ["Active"],
        profileIds: profileAudienceIds,
        rsvp: "All",
        targetAudiences: ["Members"],
        voiceParts: [],
      },
      channel: "Email",
      contentMarkdown: input.contentMarkdown,
      subject: input.subject,
    },
    messageId: crypto.randomUUID(),
    recipients,
  });
  return communicationMessageSchema.parse(await response.json());
}

export async function listOrganizationCommunications(
  env: Env,
  organizationId: string,
): Promise<readonly CommunicationMessage[]> {
  const response = await readOrganizationStore(env, organizationId, "/internal/communications");
  if (!response.ok) throw await failure(response);
  return communicationMessagesResponseSchema.omit({ requestId: true }).parse(await response.json())
    .messages;
}

export async function listOrganizationEventPromotionMessages(
  env: Env,
  organizationId: string,
  eventId: string,
): Promise<readonly CommunicationMessage[]> {
  const response = await readOrganizationStore(
    env,
    organizationId,
    "/internal/communications/promotions",
    { eventId },
  );
  if (!response.ok) throw await failure(response);
  return communicationMessagesResponseSchema.omit({ requestId: true }).parse(await response.json())
    .messages;
}

export async function listOrganizationScheduledMessages(
  env: Env,
  organizationId: string,
): Promise<readonly CommunicationScheduledMessage[]> {
  const response = await readOrganizationStore(
    env,
    organizationId,
    "/internal/communications/scheduled",
  );
  if (!response.ok) throw await failure(response);
  return communicationScheduledMessagesResponseSchema
    .omit({ requestId: true })
    .parse(await response.json()).messages;
}

export async function readCommunicationDeliverySummary(
  env: Env,
  organizationId: string,
  messageId: string,
): Promise<CommunicationDeliverySummary> {
  const response = await readOrganizationStore(
    env,
    organizationId,
    "/internal/communications/summary",
    {
      messageId,
    },
  );
  if (!response.ok) throw await failure(response);
  return communicationDeliverySummarySchema.parse(await response.json());
}

export async function retryCommunicationDeliveries(
  env: Env,
  context: ActorContext,
  messageId: string,
): Promise<number> {
  const response = await post(env, context.organizationId, "/internal/communications/manage", {
    action: "retry",
    ...context,
    jobId: crypto.randomUUID(),
    messageId,
  });
  return retryResponseSchema.parse(await response.json()).retried;
}

export async function deleteCommunicationDraft(
  env: Env,
  context: ActorContext,
  messageId: string,
): Promise<void> {
  await post(env, context.organizationId, "/internal/communications/manage", {
    action: "delete-draft",
    ...context,
    messageId,
  });
}

export async function listCommunicationHistory(
  env: Env,
  organizationId: string,
  options?: {
    search?: string;
    cursor?: string | null;
    limit?: string | number | null;
    origin?: string | null;
    status?: string | null;
    includePreviews?: boolean;
  },
): Promise<{
  readonly items: readonly CommunicationHistoryItem[];
  readonly nextCursor: string | null;
}> {
  const page = await organizationStoreStub(env, organizationId).readCommunicationHistory({
    organizationId,
    ...options,
  });
  if (!page) throw new Error("Organization not found.");
  return communicationHistoryPageResponseSchema.omit({ requestId: true }).parse(page);
}

export async function listCommunicationRecipients(
  env: Env,
  organizationId: string,
  options: {
    cursor?: string | null;
    limit?: string | number | null;
    messageId: string;
  },
): Promise<{
  readonly nextCursor: string | null;
  readonly recipients: readonly CommunicationDeliveryRecipient[];
}> {
  const parameters: Record<string, string> = { messageId: options.messageId };
  if (options.cursor) parameters.cursor = options.cursor;
  if (options.limit !== undefined && options.limit !== null) {
    parameters.limit = String(options.limit);
  }
  const response = await readOrganizationStore(
    env,
    organizationId,
    "/internal/communications/recipients",
    parameters,
  );
  if (!response.ok) throw await failure(response);
  return communicationDeliveryRecipientsPageResponseSchema
    .omit({ requestId: true })
    .parse(await response.json());
}

export async function listCommunicationTemplates(
  env: Env,
  organizationId: string,
  options?: {
    cursor?: string | null;
    limit?: string | number | null;
  },
): Promise<{
  readonly nextCursor: string | null;
  readonly templates: readonly CommunicationTemplate[];
}> {
  const parameters: Record<string, string> = {};
  if (options?.cursor) parameters.cursor = options.cursor;
  if (options?.limit != null) {
    parameters.limit = String(options.limit);
  }
  const response = await readOrganizationStore(
    env,
    organizationId,
    "/internal/communications/templates",
    parameters,
  );
  if (!response.ok) throw await failure(response);
  const parsed = communicationTemplatesResponseSchema
    .omit({ requestId: true })
    .parse(await response.json());
  return {
    nextCursor: parsed.nextCursor ?? null,
    templates: parsed.templates,
  };
}

export async function saveCommunicationTemplate(
  env: Env,
  context: ActorContext,
  template: CommunicationTemplateRequest,
): Promise<CommunicationTemplate> {
  const response = await post(env, context.organizationId, "/internal/communications/manage", {
    action: "save-template",
    ...context,
    template,
    templateId: crypto.randomUUID(),
  });
  return communicationTemplateSchema.parse(await response.json());
}

export async function updateCommunicationTemplate(
  env: Env,
  context: ActorContext,
  templateId: string,
  template: CommunicationTemplateRequest,
): Promise<CommunicationTemplate> {
  const response = await post(env, context.organizationId, "/internal/communications/manage", {
    action: "update-template",
    ...context,
    template,
    templateId,
  });
  return communicationTemplateSchema.parse(await response.json());
}

export async function resetCommunicationTemplateToSystemDefault(
  env: Env,
  context: ActorContext,
  templateId: string,
): Promise<CommunicationTemplate> {
  const response = await post(env, context.organizationId, "/internal/communications/manage", {
    action: "reset-template-to-system-default",
    ...context,
    templateId,
  });
  return communicationTemplateSchema.parse(await response.json());
}

export async function deleteCommunicationTemplate(
  env: Env,
  context: ActorContext,
  templateId: string,
): Promise<void> {
  await post(env, context.organizationId, "/internal/communications/manage", {
    action: "delete-template",
    ...context,
    templateId,
  });
}

export async function unsubscribeOrganizationProfile(
  env: Env,
  organizationId: string,
  profileId: string,
  requestId: string,
): Promise<void> {
  await post(env, organizationId, "/internal/communications/unsubscribe", {
    organizationId,
    profileId,
    requestId,
  });
}

export async function unsubscribeOrganizationContact(
  env: Env,
  organizationId: string,
  contactId: string,
  requestId: string,
): Promise<void> {
  await post(env, organizationId, "/internal/communications/contact-unsubscribe", {
    contactId,
    organizationId,
    requestId,
  });
}

/**
 * Phase 7 typed unsubscribe subject.
 *
 * Tokens carry `subjectId` (the underlying profile or contact UUID) plus
 * `resourceId` (`"profile"` | `"contact"`). Tokens minted before Phase 7
 * omit `resourceId` and verify as profiles. Any other `resourceId`,
 * missing revocation, or non-UUID subject is rejected without touching
 * storage. Signature verification (constant-time) and org binding happen in
 * `verifySignedLinkScope`, so a modified ID or cross-org replay fails
 * closed.
 */
export function parseUnsubscribeSubject(envelope: {
  readonly resourceId?: string | undefined;
  readonly subjectId?: string | undefined;
}):
  | { readonly contactId: string; readonly kind: "contact" }
  | { readonly kind: "profile"; readonly profileId: string }
  | null {
  const subjectId = envelope.subjectId;
  if (typeof subjectId !== "string" || subjectId.length === 0) return null;
  const kind = envelope.resourceId;
  if (kind === undefined) return { kind: "profile", profileId: subjectId };
  if (kind === "profile") return { kind: "profile", profileId: subjectId };
  if (kind === "contact") return { contactId: subjectId, kind: "contact" };
  return null;
}

export async function readCommunicationDeliveryJob(
  env: Pick<Env, "ORGANIZATION_STORE">,
  organizationId: string,
  jobId: string,
) {
  const response = await readOrganizationStore(
    env,
    organizationId,
    "/internal/communications/job",
    {
      jobId,
    },
  );
  if (!response.ok) throw new Error("The Organization store rejected the communication job.");
  return deliveryJobResponseSchema.parse(await response.json());
}

export async function recordCommunicationDeliveryResults(
  env: Pick<Env, "ORGANIZATION_STORE">,
  input: {
    readonly jobId: string;
    readonly organizationId: string;
    readonly results: readonly {
      readonly deliveryId: string;
      readonly failureDetail: string;
      readonly providerMessageId: string | null;
      readonly renderedSubject?: string | null;
      readonly status: "failed" | "sent" | "suppressed";
    }[];
  },
): Promise<void> {
  const response = await mutateOrganizationStore(
    env,
    input.organizationId,
    "/internal/communications/manage",
    { action: "delivery-result", ...input },
  );
  if (!response.ok) throw new Error("The Organization store rejected communication results.");
}
