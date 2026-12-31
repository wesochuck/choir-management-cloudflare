import { organizationBrandingSchema } from "@choir/contracts";
import {
  CommunicationRenderLimitError,
  DEFAULT_COMMUNICATION_RENDER_BODY_LIMIT,
  replaceBoundedPattern,
  systemCommunicationTemplateIds,
} from "@choir/domain";
import { z } from "zod";
import type { Env } from "../../env";
import { issuePlayerToken } from "../../organization/organizationPlayerLinks";
import { readPollTokenExpiry } from "../../organization/organizationPollLinks";
import { issueRsvpToken } from "../../organization/organizationRsvpLinks";
import { issueSignedLink } from "../../security/signedLinks";
import { resolveActiveCustomPublicOrigin } from "../../tenancy/resolveOrganization";
import { mutateOrganizationStore, readOrganizationStore } from "../../organization/rpc/repository";
import type { DeliveryJob } from "../contracts";
export type JobConsumerEnv = Pick<
  Env,
  | "BREVO_API_KEY"
  | "BREVO_SMS_ALLOWED_RECIPIENTS"
  | "BREVO_SMS_SENDER"
  | "EXTERNAL_EFFECTS_MODE"
  | "ORGANIZATION_FILES"
  | "ORGANIZATION_STORE"
  | "PRODUCT_BASE_DOMAIN"
  | "SIGNED_LINK_SECRET"
> &
  Partial<
    Pick<
      Env,
      | "APP_ENV"
      | "WALLETWALLET_API_KEY"
      | "CONTROL_DB"
      | "PLATFORM_EMAIL"
      | "PLATFORM_EMAIL_ALLOWED_RECIPIENTS"
      | "PLATFORM_EMAIL_FROM"
      | "PLATFORM_EMAIL_MODE"
      | "STRIPE_SECRET_KEY"
    >
  >;
export type DeadLetterConsumerEnv = Pick<Env, "CONTROL_DB"> &
  Partial<Pick<Env, "ORGANIZATION_STORE">>;

export const claimResponseSchema = z.object({
  claimed: z.boolean(),
  status: z.string(),
});
export const completionResponseSchema = z.object({ completed: z.boolean() });
export const deliveryAttemptSchema = z.number().int().min(1).max(10);
const failureResponseSchema = z.object({ failed: z.boolean() });
export const terminalResponseSchema = z.object({ terminal: z.boolean() });
const eventReminderResultResponseSchema = z.object({ recorded: z.boolean() });
const providerNotificationFields = {
  providerEventAt: z.string().max(100).nullable(),
  providerMessageId: z.string().max(512).nullable(),
  providerReason: z.string().max(500),
  providerStatus: z
    .enum(["accepted", "delivered", "deferred", "bounced", "failed", "rejected", "complained"])
    .nullable(),
};
const optionalDoorsOpenTimeSchema = z
  .union([z.literal(""), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)])
  .nullish()
  .transform((value) => value ?? "");

export const ticketNotificationJobSchema = z.object({
  doorsOpenTime: optionalDoorsOpenTimeSchema,
  buyerName: z.string().min(1).max(200),
  contentMarkdown: z.string().max(100_000),
  currency: z.string().regex(/^[A-Za-z]{3}$/),
  destination: z.email(),
  discountAmountCents: z.number().int().nonnegative().default(0),
  discountCode: z.string().max(64).nullable().default(null),
  discountedSubtotalCents: z.number().int().nonnegative().default(0),
  donationAmountCents: z.number().int().nonnegative().default(0),
  donationDisplayName: z.string().max(200).nullable().optional(),
  donationFeeCents: z.number().int().nonnegative().default(0),
  donationPublicationClosedAt: z.string().nullable().optional(),
  donationPublicationName: z.string().max(120).nullable().optional(),
  donationPublicationRecognitionDate: z.string().nullable().optional(),
  donationPublicationTimezone: z.string().max(100).nullable().optional(),
  donationRecognitionOptIn: z.number().int().min(0).max(1).nullable().optional(),
  eventStartsAt: z.iso.datetime(),
  eventTitle: z.string().min(1).max(500),
  feeCents: z.number().int().nonnegative().default(0),
  giftMessage: z
    .string()
    .max(500)
    .nullish()
    .transform((value) => value ?? ""),
  giftMode: z
    .enum(["email", "share"])
    .nullish()
    .transform((value) => value ?? null),
  id: z.uuid(),
  amountPaidCents: z.number().int().nonnegative(),
  bundleEvents: z
    .array(
      z.object({
        id: z.string().optional(),
        location: z.string().default(""),
        doorsOpenTime: optionalDoorsOpenTimeSchema,
        startsAt: z.iso.datetime(),
        title: z.string(),
        venueAddress: z.string().default(""),
        venueName: z.string().default(""),
      }),
    )
    .default([]),
  bundleTitle: z.string().nullable(),
  eventLocation: z.string().default(""),
  kind: z.enum(["confirmation", "reminder", "refund"]),
  purchaseId: z.uuid(),
  quantity: z.number().int().positive(),
  recipientEmail: z
    .string()
    .max(320)
    .nullish()
    .transform((value) => value ?? ""),
  recipientName: z
    .string()
    .max(200)
    .nullish()
    .transform((value) => value ?? ""),
  originalSubtotalCents: z.number().int().nonnegative().default(0),
  refundDate: z.iso.datetime().nullable(),
  status: z.enum(["queued", "processing", "suppressed"]),
  subject: z.string().max(300),
  timezone: z.string().min(1).max(100),
  venueAddress: z.string().default(""),
  venueName: z.string().default(""),
  ...providerNotificationFields,
});
export const paymentNotificationJobSchema = z.object({
  contentMarkdown: z.string().max(100_000),
  destination: z.email(),
  id: z.uuid(),
  paymentType: z.enum(["donation", "dues"]),
  recipientName: z.string().min(1).max(200),
  resourceId: z.uuid(),
  status: z.enum(["queued", "processing"]),
  subject: z.string().max(300),
  ...providerNotificationFields,
});
export const auditionNotificationJobSchema = z.object({
  auditionId: z.string().min(1).max(200),
  contentMarkdown: z.string().max(100_000),
  destination: z.email(),
  id: z.uuid(),
  kind: z.enum([
    "inquiry_confirmation",
    "scheduled_confirmation",
    "audition_reminder",
    "admin_alert",
    "direct_message",
  ]),
  recipientName: z.string().min(1).max(200),
  status: z.enum(["queued", "processing"]),
  subject: z.string().max(300),
  ...providerNotificationFields,
});
export const organizationExportJobSchema = z.object({
  actorType: z.enum(["organization_member", "platform_administrator"]),
  actorUserId: z.string().min(1).max(128),
  archiveKey: z.string().nullable(),
  byteCount: z.number().int().nonnegative().nullable(),
  checksumSha256: z.string().nullable(),
  errorCode: z.string().nullable(),
  exportId: z.uuid(),
  format: z.literal("json"),
  requestId: z.uuid(),
  status: z.enum(["queued", "processing", "completed", "failed"]),
});
export const organizationExportSnapshotSchema = z.object({
  files: z.array(
    z.object({
      checksums: z.record(z.string(), z.string()),
      contentType: z.string(),
      fileName: z.string(),
      id: z.string(),
      sizeBytes: z.number().int().nonnegative(),
      storageKey: z.string(),
      uploadedAt: z.string().nullable(),
    }),
  ),
  metadata: z.record(z.string(), z.unknown()),
  records: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))),
  safety: z.object({
    fileCount: z.number().int().nonnegative(),
    maxRowsPerTable: z.number().int().positive(),
    tableCounts: z.record(z.string(), z.number().int().nonnegative()),
    tooLarge: z.boolean(),
  }),
});
export const deadLetterInsertSql = `INSERT INTO job_dead_letters
  (id, queue_name, message_id, message_valid, observed_attempt,
   organization_id, job_id, job_kind, idempotency_key,
   first_seen_at, last_seen_at, observation_count)
 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
 ON CONFLICT(id) DO UPDATE SET
   last_seen_at = excluded.last_seen_at,
   observed_attempt = excluded.observed_attempt,
   observation_count = job_dead_letters.observation_count + 1`;

export function retryDelaySeconds(attempt: number): number {
  const exponentialDelay = Math.min(300, 2 ** attempt);
  const deterministicJitter = (attempt * 17) % 11;
  return exponentialDelay + deterministicJitter;
}

export async function recordJobFailure(env: JobConsumerEnv, job: DeliveryJob): Promise<void> {
  try {
    const failureResponse = await mutateOrganizationStore(
      env,
      job.organizationId,
      "/internal/jobs/fail",
      {
        attempt: job.attempt,
        failedAt: new Date().toISOString(),
        idempotencyKey: job.idempotencyKey,
        jobId: job.jobId,
      },
    );
    const failure = failureResponseSchema.safeParse(await failureResponse.json());
    if (!failureResponse.ok || !failure.success || !failure.data.failed) {
      console.error(
        JSON.stringify({
          event: "queue_job_failure_record_rejected",
          jobId: job.jobId,
          kind: job.kind,
          organizationId: job.organizationId,
        }),
      );
      return;
    }
    if (job.kind === "event_reminder" && env.CONTROL_DB) {
      try {
        await recordEventReminderResult(env, job, "failed");
      } catch (error: unknown) {
        console.error(
          JSON.stringify({
            errorType: error instanceof Error ? error.name : "UnknownError",
            event: "event_reminder_failure_result_failed",
            jobId: job.jobId,
            organizationId: job.organizationId,
          }),
        );
      }
    }
  } catch (error: unknown) {
    console.error(
      JSON.stringify({
        errorType: error instanceof Error ? error.name : "UnknownError",
        event: "queue_job_failure_record_failed",
        jobId: job.jobId,
        kind: job.kind,
        organizationId: job.organizationId,
      }),
    );
  }
}

export async function recordEventReminderResult(
  env: Pick<JobConsumerEnv, "ORGANIZATION_STORE">,
  job: DeliveryJob,
  status: "failed" | "sent" | "terminal",
): Promise<void> {
  const response = await mutateOrganizationStore(
    env,
    job.organizationId,
    "/internal/scheduling/event-reminder-result",
    {
      attempt: job.attempt,
      idempotencyKey: job.idempotencyKey,
      jobId: job.jobId,
      organizationId: job.organizationId,
      status,
    },
  );
  const result = eventReminderResultResponseSchema.safeParse(await response.json());
  if (!response.ok || !result.success || !result.data.recorded) {
    throw new Error("The event reminder result was rejected.");
  }
}

const pollPlaceholderPattern = /\{\{POLL_LINK:([0-9a-f-]{36})\}\}/gi;
const rsvpPlaceholderPattern = /\{\{RSVP_LINKS\}\}|\{rsvpLinks\}/i;
const rsvpPlaceholderReplacementPattern = /\{\{RSVP_LINKS\}\}|\{rsvpLinks\}/gi;
const playerPlaceholderPattern = /\{\{PLAYER_LINK\}\}|\{playerLink\}/i;
const playerPlaceholderReplacementPattern = /\{\{PLAYER_LINK\}\}|\{playerLink\}/gi;
const ticketLinkPlaceholderPattern = /\{\{TICKET_LINK\}\}|\{ticketLink\}/i;
const eventTicketLinkPlaceholderPattern = /\{\{EVENT_TICKET_LINK\}\}/i;
const eventTicketLinkPlaceholderReplacementPattern = /\{\{EVENT_TICKET_LINK\}\}/gi;
const ticketOrderLinkPlaceholderPattern = /\{\{TICKET_ORDER_LINK\}\}|\{ticketOrderLink\}/i;
const ticketLinksPlaceholderReplacementPattern =
  /\{\{TICKET_LINK\}\}|\{ticketLink\}|\{\{TICKET_ORDER_LINK\}\}|\{ticketOrderLink\}/gi;
const auditionLinkPlaceholderPattern = /\{\{AUDITION_LINK\}\}|\{auditionLink\}/i;
const auditionLinkPlaceholderReplacementPattern = /\{\{AUDITION_LINK\}\}|\{auditionLink\}/gi;

export const scheduledEventTemplateIds = {
  attendanceReport: systemCommunicationTemplateIds.attendanceReport,
  eventRsvpFollowUp: systemCommunicationTemplateIds.eventRsvpFollowUp,
  otherEventReminder: systemCommunicationTemplateIds.otherEventReminder,
  performanceReminder: systemCommunicationTemplateIds.performanceReminder,
  rehearsalReminder: systemCommunicationTemplateIds.rehearsalReminder,
  ticketCloseout: systemCommunicationTemplateIds.ticketCloseout,
} as const;

function formatNoLoginActionLink(label: string, url: string): string {
  return `[${label}](${url}) (No login required.)`;
}

export async function renderAuditionLink(
  env: Pick<JobConsumerEnv, "PRODUCT_BASE_DOMAIN" | "SIGNED_LINK_SECRET"> &
    Partial<Pick<JobConsumerEnv, "CONTROL_DB">>,
  organizationId: string,
  content: string,
  auditionId: string,
  kind: z.infer<typeof auditionNotificationJobSchema>["kind"],
  maxLength = DEFAULT_COMMUNICATION_RENDER_BODY_LIMIT,
): Promise<string> {
  const hasPlaceholder = auditionLinkPlaceholderPattern.test(content);
  // Scheduling always sends a link, including for Organizations whose older copy of the system
  // template predates the placeholder. This keeps customized templates useful without allowing
  // the scheduling workflow to silently omit the applicant's update link.
  if (!hasPlaceholder && kind !== "scheduled_confirmation" && kind !== "audition_reminder") {
    if (content.length > maxLength) {
      throw new CommunicationRenderLimitError("body", maxLength);
    }
    return content;
  }
  const issuedAt = Math.floor(Date.now() / 1_000);
  const token = await issueSignedLink(env.SIGNED_LINK_SECRET, {
    algorithm: "HS256",
    expiresAt: issuedAt + 90 * 24 * 60 * 60,
    issuedAt,
    nonce: crypto.randomUUID(),
    organizationId,
    purpose: "audition",
    resourceId: auditionId,
    subjectId: auditionId,
    version: 1,
  });
  const link = `${await publicDeliveryOrigin(env, organizationId, { unsubscribeUrl: null })}/auditions?token=${encodeURIComponent(token)}`;
  const replacement = formatNoLoginActionLink("Review or update your audition", link);
  if (hasPlaceholder) {
    return replaceBoundedPattern(
      content,
      auditionLinkPlaceholderReplacementPattern,
      () => replacement,
      { field: "body", limit: maxLength },
    );
  }
  const trimmed = content.trimEnd();
  const combinedLength = trimmed.length + 2 + replacement.length;
  if (combinedLength > maxLength) {
    throw new CommunicationRenderLimitError("body", maxLength);
  }
  return `${trimmed}\n\n${replacement}`;
}

export const scheduledEventJobResponseSchema = z.object({
  event: z.object({
    callTime: z.string(),
    details: z.string(),
    durationMinutes: z.number().int().nullable(),
    id: z.uuid(),
    location: z.string(),
    parentPerformanceId: z.uuid().nullable(),
    startsAt: z.iso.datetime(),
    title: z.string(),
    type: z.string(),
    timezone: z.string().min(1).max(100),
    venueAddress: z.string(),
    venueName: z.string(),
  }),
  eventId: z.uuid(),
  recipients: z.array(
    z.object({
      phone: z.string(),
      profileId: z.uuid(),
      recipientName: z.string(),
    }),
  ),
});

export const attendanceReportJobResponseSchema = scheduledEventJobResponseSchema.extend({
  linkedRehearsalRows: z.array(
    z.object({
      attendance: z.string().nullable(),
      displayName: z.string().nullable(),
      eventId: z.uuid(),
      eventStartsAt: z.iso.datetime(),
      eventTitle: z.string(),
      profileId: z.uuid().nullable(),
      rsvp: z.string().nullable(),
    }),
  ),
  performerProfileIds: z.array(z.uuid()),
  reportProfiles: z.array(
    z.object({
      displayName: z.string(),
      doNotEmail: z.number().int(),
      emailSuppressed: z.number().int(),
      globalStatus: z.string(),
      id: z.uuid(),
      receiveAttendanceReports: z.number().int(),
    }),
  ),
  roster: z.array(
    z.object({
      attendance: z.string(),
      displayName: z.string(),
      profileId: z.uuid(),
      rsvp: z.string(),
      voicePart: z.string(),
    }),
  ),
  warningThreshold: z.number().int().min(1).max(10),
});

export const scheduledReportMemberSchema = z.object({
  email: z.string().max(320),
  profileId: z.uuid().nullable(),
  role: z.enum(["admin", "owner"]),
});

export async function resolveCanonicalOrigin(
  env: Partial<Pick<JobConsumerEnv, "CONTROL_DB">>,
  organizationId: string,
): Promise<string | null> {
  if (!env.CONTROL_DB) return null;
  const row = await env.CONTROL_DB.prepare(
    `SELECT hostname
     FROM organization_domains
     WHERE organization_id = ? AND kind = 'canonical' AND status = 'active'
     ORDER BY created_at, id
     LIMIT 1`,
  )
    .bind(organizationId)
    .first<{ readonly hostname: string }>();
  return row?.hostname ? `https://${row.hostname}` : null;
}

export async function publicDeliveryOrigin(
  env: Pick<JobConsumerEnv, "PRODUCT_BASE_DOMAIN"> & Partial<Pick<JobConsumerEnv, "CONTROL_DB">>,
  organizationId: string,
  delivery: { readonly unsubscribeUrl: string | null },
  canonicalOrigin?: string | null,
): Promise<string> {
  if (env.CONTROL_DB) {
    const customOrigin = await resolveActiveCustomPublicOrigin(env.CONTROL_DB, organizationId);
    if (customOrigin) return customOrigin;
  }
  return deliveryOrigin(env, organizationId, delivery, canonicalOrigin);
}

export async function deliveryOrigin(
  env: Pick<JobConsumerEnv, "PRODUCT_BASE_DOMAIN"> & Partial<Pick<JobConsumerEnv, "CONTROL_DB">>,
  organizationId: string,
  delivery: { readonly unsubscribeUrl: string | null },
  canonicalOrigin?: string | null,
): Promise<string> {
  const resolvedCanonicalOrigin =
    canonicalOrigin !== undefined
      ? canonicalOrigin
      : await resolveCanonicalOrigin(env, organizationId);
  if (resolvedCanonicalOrigin) return resolvedCanonicalOrigin;
  if (delivery.unsubscribeUrl) return new URL(delivery.unsubscribeUrl).origin;
  if (!env.PRODUCT_BASE_DOMAIN || env.PRODUCT_BASE_DOMAIN === "localhost") {
    return "http://localhost";
  }
  return `https://${env.PRODUCT_BASE_DOMAIN}`;
}

export async function renderRsvpLinks(
  env: Pick<JobConsumerEnv, "PRODUCT_BASE_DOMAIN" | "SIGNED_LINK_SECRET"> &
    Partial<Pick<JobConsumerEnv, "CONTROL_DB">>,
  organizationId: string,
  content: string,
  eventId: string | null,
  delivery: {
    readonly profileId: string;
    readonly unsubscribeUrl: string | null;
  },
  canonicalOrigin?: string | null,
  maxLength = DEFAULT_COMMUNICATION_RENDER_BODY_LIMIT,
): Promise<string> {
  if (!rsvpPlaceholderPattern.test(content)) {
    if (content.length > maxLength) {
      throw new CommunicationRenderLimitError("body", maxLength);
    }
    return content;
  }
  if (!eventId) {
    return replaceBoundedPattern(
      content,
      rsvpPlaceholderReplacementPattern,
      () => "RSVP link unavailable; select an event before sending this message.",
      { field: "body", limit: maxLength },
    );
  }
  const token = await issueRsvpToken(env, organizationId, eventId, delivery.profileId);
  const rsvpLink = `${await deliveryOrigin(env, organizationId, delivery, canonicalOrigin)}/rsvp?token=${encodeURIComponent(token)}`;
  const replacement = formatNoLoginActionLink("Open RSVP page", rsvpLink);
  return replaceBoundedPattern(content, rsvpPlaceholderReplacementPattern, () => replacement, {
    field: "body",
    limit: maxLength,
  });
}

export async function renderPlayerLinks(
  env: Pick<JobConsumerEnv, "PRODUCT_BASE_DOMAIN" | "SIGNED_LINK_SECRET"> &
    Partial<Pick<JobConsumerEnv, "CONTROL_DB">>,
  organizationId: string,
  content: string,
  eventId: string | null,
  delivery: {
    readonly profileId: string;
    readonly unsubscribeUrl: string | null;
  },
  canonicalOrigin?: string | null,
  maxLength = DEFAULT_COMMUNICATION_RENDER_BODY_LIMIT,
  practicePlayerLinkLifetimeDays?: number,
): Promise<string> {
  if (!playerPlaceholderPattern.test(content)) {
    if (content.length > maxLength) {
      throw new CommunicationRenderLimitError("body", maxLength);
    }
    return content;
  }
  if (!eventId) {
    return replaceBoundedPattern(
      content,
      playerPlaceholderReplacementPattern,
      () => "Practice player unavailable; select an event before sending this message.",
      { field: "body", limit: maxLength },
    );
  }
  const token = await issuePlayerToken(
    env,
    organizationId,
    eventId,
    delivery.profileId,
    undefined,
    practicePlayerLinkLifetimeDays,
  );
  const playerLink = `${await deliveryOrigin(env, organizationId, delivery, canonicalOrigin)}/player?token=${encodeURIComponent(token)}`;
  const replacement = formatNoLoginActionLink("Open practice player", playerLink);
  return replaceBoundedPattern(content, playerPlaceholderReplacementPattern, () => replacement, {
    field: "body",
    limit: maxLength,
  });
}

export function addTicketWalletHint(
  content: string,
  enabled: boolean,
  maxLength = DEFAULT_COMMUNICATION_RENDER_BODY_LIMIT,
): string {
  if (!enabled) {
    if (content.length > maxLength) {
      throw new CommunicationRenderLimitError("body", maxLength);
    }
    return content;
  }
  let replaced = false;
  return replaceBoundedPattern(
    content,
    ticketLinkPlaceholderPattern,
    (match) => {
      if (replaced) return match[0];
      replaced = true;
      return (
        match[0] +
        "\n\nTo save your ticket to Apple Wallet or Google Wallet, open your ticket and choose **Add to Wallet**. WalletWallet will open so you can save the pass."
      );
    },
    { field: "body", limit: maxLength },
  );
}

export async function renderTicketLinks(
  env: Pick<JobConsumerEnv, "PRODUCT_BASE_DOMAIN" | "SIGNED_LINK_SECRET"> &
    Partial<Pick<JobConsumerEnv, "CONTROL_DB">>,
  organizationId: string,
  content: string,
  purchaseId: string,
  eventStartsAt: string,
  isRefund = false,
  canonicalOrigin?: string | null,
  maxLength = DEFAULT_COMMUNICATION_RENDER_BODY_LIMIT,
  orderLinkLabel?: string,
): Promise<string> {
  if (
    !ticketLinkPlaceholderPattern.test(content) &&
    !ticketOrderLinkPlaceholderPattern.test(content)
  ) {
    if (content.length > maxLength) {
      throw new CommunicationRenderLimitError("body", maxLength);
    }
    return content;
  }
  const issuedAt = Math.floor(Date.now() / 1_000);
  const eventEndsAt = Math.floor(new Date(eventStartsAt).getTime() / 1_000) + 86_400;
  const token = await issueSignedLink(env.SIGNED_LINK_SECRET, {
    algorithm: "HS256",
    expiresAt: Math.max(issuedAt + 7 * 24 * 60 * 60, eventEndsAt),
    issuedAt,
    nonce: crypto.randomUUID(),
    organizationId,
    purpose: "ticket_receipt",
    resourceId: purchaseId,
    version: 1,
  });
  const link = `${await publicDeliveryOrigin(env, organizationId, { unsubscribeUrl: null }, canonicalOrigin)}/tickets/order/success?token=${encodeURIComponent(token)}`;
  return replaceBoundedPattern(
    content,
    ticketLinksPlaceholderReplacementPattern,
    (match) =>
      isRefund || /order/i.test(match[0])
        ? `[${orderLinkLabel ?? "View order details"}](${link})`
        : `[View ticket / QR code](${link})`,
    { field: "body", limit: maxLength },
  );
}

export function renderEventTicketLink(
  content: string,
  eventTicketPath: string | null,
  canonicalOrigin: string | null,
  maxLength = DEFAULT_COMMUNICATION_RENDER_BODY_LIMIT,
): string {
  if (!eventTicketLinkPlaceholderPattern.test(content)) {
    if (content.length > maxLength) {
      throw new CommunicationRenderLimitError("body", maxLength);
    }
    return content;
  }
  if (!eventTicketPath || !canonicalOrigin || !eventTicketPath.startsWith("/")) {
    return replaceBoundedPattern(
      content,
      eventTicketLinkPlaceholderReplacementPattern,
      () => "Ticket purchase page unavailable.",
      { field: "body", limit: maxLength },
    );
  }
  const link = new URL(eventTicketPath, canonicalOrigin).toString();
  return replaceBoundedPattern(
    content,
    eventTicketLinkPlaceholderReplacementPattern,
    () => `[View event details and buy tickets](${link})`,
    { field: "body", limit: maxLength },
  );
}

export function renderSafeTicketSnapshotContent(
  content: string,
  isRefund = false,
  orderLinkLabel?: string,
): string {
  return content.replace(ticketLinksPlaceholderReplacementPattern, (placeholder) =>
    isRefund || /order/i.test(placeholder)
      ? `[${orderLinkLabel ?? "View order details"}](#)`
      : "[View ticket / QR code](#)",
  );
}

export async function renderPollLinks(
  env: Pick<JobConsumerEnv, "PRODUCT_BASE_DOMAIN" | "SIGNED_LINK_SECRET"> &
    Partial<Pick<JobConsumerEnv, "CONTROL_DB" | "ORGANIZATION_STORE">>,
  organizationId: string,
  content: string,
  delivery: {
    readonly profileId: string;
    readonly unsubscribeUrl: string | null;
  },
  canonicalOrigin?: string | null,
  maxLength = DEFAULT_COMMUNICATION_RENDER_BODY_LIMIT,
): Promise<string> {
  const pollIds = [
    ...new Set(
      [...content.matchAll(pollPlaceholderPattern)]
        .map((match) => match[1])
        .filter((id): id is string => typeof id === "string"),
    ),
  ];
  if (pollIds.length === 0) {
    if (content.length > maxLength) {
      throw new CommunicationRenderLimitError("body", maxLength);
    }
    return content;
  }

  const origin = await deliveryOrigin(env, organizationId, delivery, canonicalOrigin);
  const issuedAt = Math.floor(Date.now() / 1_000);
  const tokens = new Map(
    await Promise.all(
      pollIds.map(async (pollId) => {
        const expiresAt = await readPollTokenExpiry(env, organizationId, pollId, issuedAt);
        return [
          pollId,
          await issueSignedLink(env.SIGNED_LINK_SECRET, {
            algorithm: "HS256",
            expiresAt,
            issuedAt,
            nonce: crypto.randomUUID(),
            organizationId,
            purpose: "poll",
            resourceId: pollId,
            subjectId: delivery.profileId,
            version: 1,
          }),
        ] as const;
      }),
    ),
  );
  return replaceBoundedPattern(
    content,
    pollPlaceholderPattern,
    (match) => {
      const pollId = match[1] ?? "";
      const token = tokens.get(pollId);
      return token
        ? `[Respond Here (No login required)](${origin}/poll?token=${encodeURIComponent(token)})`
        : "Poll link unavailable; please contact your organization.";
    },
    { field: "body", limit: maxLength },
  );
}

export async function readOrganizationEmailSenderConfig(
  env: Pick<Env, "ORGANIZATION_STORE">,
  organizationId: string,
): Promise<{
  readonly fromName: string | null;
  readonly replyTo: string | null;
  readonly sendingDomain: string | null;
}> {
  try {
    const response = await readOrganizationStore(env, organizationId, "/internal/email-settings");
    if (!response.ok) return { fromName: null, replyTo: null, sendingDomain: null };
    const raw: unknown = await response.json();
    const parsed = z
      .object({
        settings: z
          .object({
            customDomain: z.string().nullable().optional(),
            customDomainStatus: z.string().nullable().optional(),
            fromName: z.string().nullable().optional(),
            replyToEmail: z.string().nullable().optional(),
          })
          .optional(),
      })
      .safeParse(raw);
    const settings = parsed.success ? parsed.data.settings : undefined;
    return {
      fromName: settings?.fromName ?? null,
      replyTo: settings?.replyToEmail ?? null,
      sendingDomain:
        settings?.customDomainStatus === "active" ? (settings.customDomain ?? null) : null,
    };
  } catch {
    return { fromName: null, replyTo: null, sendingDomain: null };
  }
}

export async function readOrganizationBrandingConfig(
  env: Pick<Env, "ORGANIZATION_STORE">,
  organizationId: string,
): Promise<{
  readonly logoFileId: string | null;
  readonly organizationName: string;
  readonly physicalAddress: string | null;
}> {
  try {
    const response = await readOrganizationStore(env, organizationId, "/internal/branding");
    if (!response.ok) return { logoFileId: null, organizationName: "", physicalAddress: null };
    const parsed = organizationBrandingSchema.safeParse(await response.json());
    if (!parsed.success) return { logoFileId: null, organizationName: "", physicalAddress: null };
    return {
      logoFileId: parsed.data.logoFileId,
      organizationName: parsed.data.organizationName,
      physicalAddress: parsed.data.physicalAddress,
    };
  } catch {
    return { logoFileId: null, organizationName: "", physicalAddress: null };
  }
}
