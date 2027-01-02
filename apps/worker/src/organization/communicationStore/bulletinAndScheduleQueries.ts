import type { SqlStorageValue } from "@cloudflare/workers-types";
import { communicationScheduledMessageSchema } from "@choir/contracts";
import {
  CommunicationRenderLimitError,
  DEFAULT_COMMUNICATION_RENDER_BODY_LIMIT,
  DEFAULT_COMMUNICATION_RENDER_SUBJECT_LIMIT,
  formatUpcomingPerformancesList,
  renderCommunicationTemplate,
  replaceBoundedPattern,
  replaceUpcomingPerformancesPlaceholder,
  shouldIncludeUnpublishedUpcomingPerformances,
  usesUpcomingPerformancesPlaceholder,
} from "@choir/domain";
import { z } from "zod";

import {
  eventCommunicationContext,
  identityMatches,
  queryUpcomingPerformancesForCommunication,
} from "./shared";
import { COMMUNICATION_MESSAGE_EVENT_ID_SQL } from "./renderedSubject";
import { upcomingCommunications } from "./upcoming";

function renderBulletinContentWithLinks(
  storage: DurableObjectStorage,
  raw: { readonly contentMarkdown: string; readonly recipientName: string },
  context: Record<string, string> | null,
  eventId: string | null,
  targetAudiences: readonly string[],
  upcomingByVisibility: Map<boolean, ReturnType<typeof queryUpcomingPerformancesForCommunication>>,
): string {
  try {
    const templatedContent = renderCommunicationTemplate(
      raw.contentMarkdown,
      raw.recipientName,
      context ?? undefined,
      { field: "body" },
    );
    const bodyLimit = { field: "body" as const, limit: DEFAULT_COMMUNICATION_RENDER_BODY_LIMIT };
    let contentWithLinks = replaceBoundedPattern(
      templatedContent,
      /\{\{RSVP_LINKS\}\}|\{rsvpLinks\}/gi,
      () => (eventId ? "[Open RSVP](/schedule)" : "RSVP link unavailable"),
      bodyLimit,
    );
    contentWithLinks = replaceBoundedPattern(
      contentWithLinks,
      /\{\{PLAYER_LINK\}\}|\{playerLink\}/gi,
      () => (eventId ? "[Open practice player](/practice)" : "Practice player unavailable"),
      bodyLimit,
    );
    contentWithLinks = replaceBoundedPattern(
      contentWithLinks,
      /\{\{TICKET_LINK\}\}|\{ticketLink\}/gi,
      () => "[View ticket order](/tickets)",
      bodyLimit,
    );
    contentWithLinks = replaceBoundedPattern(
      contentWithLinks,
      /\{\{TICKET_ORDER_LINK\}\}|\{ticketOrderLink\}/gi,
      () => "[View order details](/tickets)",
      bodyLimit,
    );
    contentWithLinks = replaceBoundedPattern(
      contentWithLinks,
      /\{\{AUDITION_LINK\}\}|\{auditionLink\}/gi,
      () => "[Review audition details](/auditions)",
      bodyLimit,
    );

    if (usesUpcomingPerformancesPlaceholder(contentWithLinks)) {
      const includeUnpublished = shouldIncludeUnpublishedUpcomingPerformances(targetAudiences);
      let upcoming = upcomingByVisibility.get(includeUnpublished);
      if (!upcoming) {
        upcoming = queryUpcomingPerformancesForCommunication(storage, includeUnpublished);
        upcomingByVisibility.set(includeUnpublished, upcoming);
      }
      contentWithLinks = replaceUpcomingPerformancesPlaceholder(
        contentWithLinks,
        formatUpcomingPerformancesList(upcoming.performances, {
          allowRelativeLinks: true,
          includeInternalNotes: includeUnpublished,
          nowMs: Date.now(),
          timezone: upcoming.timezone,
        }),
      );
    }
    return contentWithLinks;
  } catch (error: unknown) {
    if (!(error instanceof CommunicationRenderLimitError)) throw error;
    return raw.contentMarkdown.slice(0, DEFAULT_COMMUNICATION_RENDER_BODY_LIMIT);
  }
}

function renderBulletinSubject(
  raw: { readonly recipientName: string; readonly subject: string },
  context: Record<string, string> | null,
): string {
  try {
    const subjectContext = context
      ? {
          ...context,
          eventLocation:
            context.eventLocationText && context.eventLocationText.length > 0
              ? context.eventLocationText
              : (context.eventLocation ?? ""),
        }
      : undefined;
    return renderCommunicationTemplate(raw.subject, raw.recipientName, subjectContext, {
      field: "subject",
    });
  } catch (error: unknown) {
    if (!(error instanceof CommunicationRenderLimitError)) throw error;
    return raw.subject.slice(0, DEFAULT_COMMUNICATION_RENDER_SUBJECT_LIMIT);
  }
}

function bulletinPreview(value: string): string {
  return value
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\{\{POLL_LINK:[0-9a-f-]{36}\}\}/gi, "Respond to poll")
    .replace(/\{\{[^}]+\}\}/g, "")
    .replace(/[`*_#>()!-]/g, " ")
    .replace(/[[]/g, " ")
    .replace(/]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 320);
}

interface MemberBulletinQueryResult {
  readonly [column: string]: SqlStorageValue;
  readonly audienceJson: string;
  readonly contentMarkdown: string;
  readonly id: string;
  readonly recipientName: string;
  readonly renderedSubject: string | null;
  readonly sentAt: string;
  readonly subject: string;
}

export function listMemberBulletinsFromStore(
  storage: DurableObjectStorage,
  input: { readonly organizationId: string | null; readonly profileId: string | null },
): Response {
  if (!input.organizationId || !identityMatches(storage, input.organizationId)) {
    return Response.json({ code: "organization_not_found" }, { status: 404 });
  }
  const profileId = z.uuid().safeParse(input.profileId);
  if (!profileId.success) {
    return Response.json({ bulletins: [] });
  }

  const rawBulletins = storage.sql
    .exec<MemberBulletinQueryResult & { readonly eventId: string | null }>(
      `SELECT m.id, m.subject, m.content_markdown AS contentMarkdown,
         m.audience_json AS audienceJson, m.sent_at AS sentAt,
         ${COMMUNICATION_MESSAGE_EVENT_ID_SQL} AS eventId,
         MAX(d.rendered_subject) AS renderedSubject,
         COALESCE(NULLIF(d.recipient_name, ''), p.display_name, '') AS recipientName
       FROM communication_messages m
       LEFT JOIN profiles p ON p.id = ?
       JOIN communication_deliveries d ON d.message_id = m.id
       WHERE m.status = 'Sent' AND d.profile_id = ? AND d.status = 'sent'
       GROUP BY m.id
       ORDER BY sentAt DESC, m.id DESC LIMIT 5`,
      profileId.data,
      profileId.data,
    )
    .toArray();

  const upcomingByVisibility = new Map<
    boolean,
    ReturnType<typeof queryUpcomingPerformancesForCommunication>
  >();

  const bulletins = rawBulletins.map((raw) => {
    let eventId: string | null =
      typeof raw.eventId === "string" && raw.eventId.length > 0 ? raw.eventId : null;
    let targetAudiences: readonly string[] = [];
    try {
      const parsedAudience: unknown = JSON.parse(raw.audienceJson);
      if (typeof parsedAudience === "object" && parsedAudience !== null) {
        if (
          !eventId &&
          "eventId" in parsedAudience &&
          typeof parsedAudience.eventId === "string" &&
          parsedAudience.eventId.length > 0
        ) {
          eventId = parsedAudience.eventId;
        }
        if ("targetAudiences" in parsedAudience && Array.isArray(parsedAudience.targetAudiences)) {
          targetAudiences = parsedAudience.targetAudiences.filter(
            (target): target is string => typeof target === "string",
          );
        }
      }
    } catch {
      // Ignore malformed audienceJson
    }
    const context = eventCommunicationContext(storage, eventId);
    const persistedSubject = raw.renderedSubject?.trim();
    const templatedSubject =
      persistedSubject && persistedSubject.length > 0
        ? persistedSubject
        : renderBulletinSubject(raw, context);
    const contentWithLinks = renderBulletinContentWithLinks(
      storage,
      raw,
      context,
      eventId,
      targetAudiences,
      upcomingByVisibility,
    );

    return {
      contentMarkdown: contentWithLinks,
      id: raw.id,
      preview: bulletinPreview(contentWithLinks),
      sentAt: raw.sentAt,
      subject: templatedSubject,
    };
  });

  return Response.json({ bulletins });
}

interface ScheduledTicketMessageRow {
  readonly [column: string]: SqlStorageValue;
  readonly eventId: string | null;
  readonly eventTitle: string;
  readonly id: string;
  readonly kind: "confirmation" | "reminder" | "refund";
  readonly scheduledAt: string;
  readonly enqueuedAt: string | null;
  readonly status: "failed" | "processing" | "queued" | "sent" | "suppressed";
  readonly subject: string;
}

interface ScheduledAuditionMessageRow {
  readonly [column: string]: SqlStorageValue;
  readonly auditionName: string;
  readonly id: string;
  readonly kind:
    | "admin_alert"
    | "audition_reminder"
    | "direct_message"
    | "inquiry_confirmation"
    | "scheduled_confirmation";
  readonly scheduledAt: string;
  readonly enqueuedAt: string | null;
  readonly status: "failed" | "processing" | "queued" | "sent" | "suppressed";
  readonly subject: string;
}

interface ScheduledOutboxMessageRow {
  readonly [column: string]: SqlStorageValue;
  readonly dueAt: string;
  readonly enqueuedAt: string | null;
  readonly idempotencyKey: string;
  readonly jobId: string;
  readonly jobStatus: "claimed" | "completed" | "failed" | null;
  readonly kind:
    | "attendance_report"
    | "event_reminder"
    | "rsvp_follow_up"
    | "ticket_closeout"
    | "ticket_will_call"
    | "donor_list_reminder";
}

function notificationStatus(
  message: {
    readonly status: ScheduledTicketMessageRow["status"];
    readonly scheduledAt: string;
    readonly enqueuedAt: string | null;
  },
  now: Date,
): "Failed" | "Queued" | "Scheduled" | "Sent" | "Skipped" {
  if (message.status === "failed") return "Failed";
  if (message.status === "suppressed") return "Skipped";
  if (message.status === "sent") return "Sent";
  return message.status === "queued" &&
    !message.enqueuedAt &&
    Date.parse(message.scheduledAt) > now.getTime()
    ? "Scheduled"
    : "Queued";
}

function scheduledJobStatus(
  enqueuedAt: string | null,
  jobStatus: ScheduledOutboxMessageRow["jobStatus"],
): "Failed" | "Queued" | "Scheduled" | "Sent" {
  if (jobStatus === "completed") return "Sent";
  if (jobStatus === "failed") return "Failed";
  return enqueuedAt ? "Queued" : "Scheduled";
}

function scheduledEventId(job: ScheduledOutboxMessageRow, organizationId: string): string {
  const prefix =
    job.kind === "ticket_will_call"
      ? `ticket-will-call:${organizationId}:`
      : job.kind === "donor_list_reminder"
        ? `donor-list:${organizationId}:`
        : null;
  if (prefix) {
    return job.idempotencyKey.startsWith(prefix)
      ? job.idempotencyKey.slice(prefix.length, prefix.length + 36)
      : "";
  }
  const parts = job.idempotencyKey.split(":");
  return (parts.at(-2) === "retry" ? parts.at(-3) : parts.at(-1)) ?? "";
}

export function listCommunicationScheduledMessagesFromStore(
  storage: DurableObjectStorage,
  organizationId: string | null,
): Response {
  if (!organizationId || !identityMatches(storage, organizationId)) {
    return Response.json({ code: "organization_not_found" }, { status: 404 });
  }
  const now = new Date();
  const timezone = storage.sql
    .exec<{ readonly timezone: string }>("SELECT timezone FROM organization_metadata LIMIT 1")
    .one().timezone;
  const messages: z.infer<typeof communicationScheduledMessageSchema>[] = storage.sql
    .exec<ScheduledTicketMessageRow>(
      `SELECT n.id,
        CASE WHEN n.dedupe_key LIKE 'ticket-refund:%' THEN 'refund' ELSE n.kind END AS kind,
        COALESCE(
          n.rendered_subject,
          CASE
            WHEN p.bundle_title <> '' THEN REPLACE(REPLACE(REPLACE(n.subject, '{ticketBundleName}', p.bundle_title), '{eventTitle}', p.bundle_title), '{buyerName}', p.buyer_name)
            WHEN COALESCE(e.title, p.event_title) <> '' THEN REPLACE(REPLACE(REPLACE(n.subject, '{eventTitle}', COALESCE(e.title, p.event_title)), '{ticketBundleName}', COALESCE(e.title, p.event_title)), '{buyerName}', p.buyer_name)
            ELSE n.subject
          END
        ) AS subject,
        n.status,
        n.scheduled_for AS scheduledAt,
        (SELECT enqueued_at FROM scheduled_job_outbox WHERE idempotency_key = ('ticket-notification:' || n.id)) AS enqueuedAt,
        n.event_id AS eventId,
        COALESCE(NULLIF(p.bundle_title, ''), e.title, p.event_title) AS eventTitle
       FROM ticket_notifications n
       JOIN ticket_purchases p ON p.id = n.purchase_id
       LEFT JOIN events e ON e.id = n.event_id
       ORDER BY n.scheduled_for DESC, n.id DESC LIMIT 100`,
    )
    .toArray()
    .map((row) =>
      communicationScheduledMessageSchema.parse({
        timezone,
        eventId: row.eventId,
        eventTitle: row.eventTitle,
        id: row.id,
        kind:
          row.kind === "reminder"
            ? "ticket_reminder"
            : row.kind === "refund"
              ? "ticket_refund"
              : "ticket_confirmation",
        recipientCount: 1,
        scheduledAt: row.scheduledAt,
        status: notificationStatus(row, now),
        subject: row.subject,
      }),
    );

  const auditionMessages = storage.sql
    .exec<ScheduledAuditionMessageRow>(
      `SELECT n.id, n.kind, n.subject, n.status,
        n.scheduled_for AS scheduledAt,
        (SELECT enqueued_at FROM scheduled_job_outbox WHERE idempotency_key = ('audition-notification:' || n.id)) AS enqueuedAt,
        a.name AS auditionName
       FROM audition_notifications n
       JOIN auditions a ON a.id = n.audition_id
       WHERE n.kind IN ('scheduled_confirmation', 'audition_reminder')
       ORDER BY n.scheduled_for DESC, n.id DESC LIMIT 100`,
    )
    .toArray();
  for (const message of auditionMessages) {
    messages.push(
      communicationScheduledMessageSchema.parse({
        timezone,
        eventId: null,
        eventTitle: `Audition: ${message.auditionName}`,
        id: message.id,
        kind: message.kind === "audition_reminder" ? "audition_reminder" : "audition_confirmation",
        recipientCount: 1,
        scheduledAt: message.scheduledAt,
        status: notificationStatus(message, now),
        subject: message.subject,
      }),
    );
  }

  const scheduledJobs = storage.sql
    .exec<ScheduledOutboxMessageRow>(
      `SELECT o.job_id AS jobId, o.kind, o.idempotency_key AS idempotencyKey,
        o.due_at AS dueAt, o.enqueued_at AS enqueuedAt, l.status AS jobStatus
       FROM scheduled_job_outbox o
       LEFT JOIN job_ledger l ON l.job_id = o.job_id
       WHERE o.kind IN ('event_reminder', 'rsvp_follow_up', 'attendance_report', 'ticket_closeout', 'ticket_will_call', 'donor_list_reminder')
       ORDER BY o.due_at DESC, o.job_id DESC LIMIT 100`,
    )
    .toArray();
  for (const job of scheduledJobs) {
    const eventId = scheduledEventId(job, organizationId);
    const event = storage.sql
      .exec<{ readonly [column: string]: SqlStorageValue; readonly title: string }>(
        "SELECT title FROM events WHERE id = ? LIMIT 1",
        eventId,
      )
      .toArray()
      .at(0);
    if (!event) continue;
    messages.push(
      communicationScheduledMessageSchema.parse({
        timezone,
        eventId,
        eventTitle: event.title,
        id: job.jobId,
        kind: job.kind,
        recipientCount: 0,
        scheduledAt: job.dueAt,
        status: scheduledJobStatus(job.enqueuedAt, job.jobStatus),
        subject:
          job.kind === "event_reminder"
            ? "Event reminder: " + event.title
            : job.kind === "rsvp_follow_up"
              ? "RSVP follow-up: " + event.title
              : job.kind === "ticket_closeout"
                ? "Ticket closeout: " + event.title
                : job.kind === "ticket_will_call"
                  ? "Will-call list: " + event.title
                  : job.kind === "donor_list_reminder"
                    ? "Donor list: " + event.title
                    : "Attendance report: " + event.title,
      }),
    );
  }
  messages.push(...upcomingCommunications(storage, organizationId, now));
  messages.sort((left, right) => {
    if (left.status === "Scheduled" && right.status !== "Scheduled") return -1;
    if (right.status === "Scheduled" && left.status !== "Scheduled") return 1;
    return (
      (left.status === "Scheduled" ? 1 : -1) *
      (Date.parse(left.scheduledAt) - Date.parse(right.scheduledAt))
    );
  });
  return Response.json({ messages: messages.slice(0, 200) });
}
