import { suppressCommunicationBatch } from "./suppression";
import type { SqlStorageValue } from "@cloudflare/workers-types";
import {
  communicationDeliveryRecipientSchema,
  communicationDeliverySummarySchema,
  communicationRecipientSubjectId,
  type CommunicationDeliveryIssue,
} from "@choir/contracts";
import {
  communicationDeliveryIssueKind,
  communicationFailureCategory,
  hasAcceptableContactIdentity,
  lastNameSortKey,
  shouldIncludeUnpublishedUpcomingPerformances,
  summarizeCommunicationDeliveries,
  usesUpcomingPerformancesPlaceholder,
} from "@choir/domain";
import { z } from "zod";

import {
  COMMUNICATION_DELIVERY_BATCH_SIZE,
  MAX_COMMUNICATION_DELIVERIES,
  communicationAutomationSchema,
  type DeliveryRow,
} from "./contracts";
import {
  COMMUNICATION_MESSAGE_EVENT_ID_SQL,
  createDeliverySubjectResolver,
} from "./renderedSubject";
import {
  eventCommunicationContext,
  identityMatches,
  parseDeliverySubject,
  queryUpcomingPerformancesForCommunication,
  readMessage,
} from "./shared";

interface ProfileDeliveryRow {
  readonly [column: string]: SqlStorageValue;
  readonly attempts: number;
  readonly channel: "email" | "sms";
  readonly destination: string;
  readonly eventId: string | null;
  readonly failureDetail: string;
  readonly lastAttemptAt: string | null;
  readonly messageId: string;
  readonly providerEventAt: string | null;
  readonly providerReason: string;
  readonly providerStatus:
    "accepted" | "bounced" | "complained" | "deferred" | "delivered" | "failed" | "rejected" | null;
  readonly recipientName: string;
  readonly renderedSubject: string | null;
  readonly status: "failed" | "processing" | "queued" | "sent" | "suppressed";
  readonly subject: string | null;
  readonly updatedAt: string;
}

export function listProfileDeliveriesFromStore(
  storage: DurableObjectStorage,
  input: { readonly organizationId: string | null; readonly profileId: string | null },
): Response {
  if (!input.organizationId || !identityMatches(storage, input.organizationId)) {
    return Response.json({ code: "organization_not_found" }, { status: 404 });
  }
  const profileId = z.uuid().safeParse(input.profileId);
  if (!profileId.success) return Response.json({ code: "profile_not_found" }, { status: 404 });
  const resolveSubject = createDeliverySubjectResolver(storage);
  const rows = storage.sql
    .exec<ProfileDeliveryRow>(
      `SELECT d.id, d.message_id AS messageId, m.subject, d.rendered_subject AS renderedSubject,
         ${COMMUNICATION_MESSAGE_EVENT_ID_SQL} AS eventId,
         d.recipient_name AS recipientName,
         d.channel, d.destination, d.status, d.attempts,
         d.failure_detail AS failureDetail, d.last_attempt_at AS lastAttemptAt,
         d.provider_status AS providerStatus, d.provider_event_at AS providerEventAt,
         d.provider_reason AS providerReason, d.updated_at AS updatedAt
       FROM communication_deliveries d
       LEFT JOIN communication_messages m ON m.id = d.message_id
       WHERE d.profile_id = ?
       ORDER BY COALESCE(d.last_attempt_at, d.updated_at) DESC, d.id DESC
       LIMIT 25`,
      profileId.data,
    )
    .toArray()
    .map((row) => {
      const resolvedSubject = resolveSubject({
        eventId: row.eventId,
        recipientName: row.recipientName,
        renderedSubject: row.renderedSubject,
        subject: row.subject,
      });
      const boundedSubject =
        resolvedSubject.length > 0 ? resolvedSubject.slice(0, 300) : "(no subject)";
      return {
        attempts: row.attempts,
        channel: row.channel,
        destination: row.destination,
        failureDetail: row.failureDetail.slice(0, 2_000),
        lastAttemptAt: row.lastAttemptAt ?? row.updatedAt,
        messageId: row.messageId,
        providerEventAt: row.providerEventAt,
        providerReason: row.providerReason.slice(0, 500),
        providerStatus: row.providerStatus,
        recipientName: row.recipientName,
        status: row.status,
        subject: boundedSubject,
        updatedAt: row.updatedAt,
      };
    });
  return Response.json({ deliveries: rows });
}

interface IssueContactRow {
  readonly [column: string]: SqlStorageValue;
  readonly displayName: string | null;
  readonly email: string | null;
  readonly firstName: string | null;
  readonly id: string;
  readonly lastName: string | null;
  readonly normalizedPhone: string | null;
  readonly phone: string | null;
  readonly profileId: string | null;
}

interface IssueProfileRow {
  readonly [column: string]: SqlStorageValue;
  readonly globalStatus: "Active" | "Idle" | "Inactive";
  readonly hidden: number;
  readonly id: string;
}

interface IssueProfileContactRow {
  readonly [column: string]: SqlStorageValue;
  readonly email: string | null;
  readonly id: string;
  readonly profileId: string;
}

interface IssueRecipientLookup {
  readonly contactsById: ReadonlyMap<string, IssueContactRow>;
  readonly primaryContactByProfileId: ReadonlyMap<string, IssueProfileContactRow>;
  readonly profilesById: ReadonlyMap<string, IssueProfileRow>;
}

function loadIssueRecipientLookup(
  storage: DurableObjectStorage,
  contactIds: readonly string[],
  profileIds: readonly string[],
): IssueRecipientLookup {
  const contactsById = new Map<string, IssueContactRow>();
  const allProfileIds = new Set(profileIds);
  if (contactIds.length > 0) {
    const placeholders = contactIds.map(() => "?").join(", ");
    const rows = storage.sql
      .exec<IssueContactRow>(
        `SELECT id, first_name AS firstName, last_name AS lastName, display_name AS displayName,
           email, phone, normalized_phone AS normalizedPhone, profile_id AS profileId
         FROM contacts
         WHERE id IN (${placeholders})`,
        ...contactIds,
      )
      .toArray();
    for (const row of rows) {
      contactsById.set(row.id, row);
      if (row.profileId) allProfileIds.add(row.profileId);
    }
  }

  const profilesById = new Map<string, IssueProfileRow>();
  const primaryContactByProfileId = new Map<string, IssueProfileContactRow>();
  const profileIdList = [...allProfileIds];
  if (profileIdList.length > 0) {
    const placeholders = profileIdList.map(() => "?").join(", ");
    const profileRows = storage.sql
      .exec<IssueProfileRow>(
        `SELECT id, global_status AS globalStatus, hidden
         FROM profiles WHERE id IN (${placeholders})`,
        ...profileIdList,
      )
      .toArray();
    for (const row of profileRows) profilesById.set(row.id, row);
  }
  if (profileIds.length > 0) {
    const placeholders = profileIds.map(() => "?").join(", ");
    const contactRows = storage.sql
      .exec<IssueProfileContactRow>(
        `SELECT id, profile_id AS profileId, email
         FROM contacts
         WHERE profile_id IN (${placeholders})
         ORDER BY created_at, id`,
        ...profileIds,
      )
      .toArray();
    for (const row of contactRows) {
      if (!primaryContactByProfileId.has(row.profileId)) {
        primaryContactByProfileId.set(row.profileId, row);
      }
    }
  }

  return { contactsById, primaryContactByProfileId, profilesById };
}

function isProfileArchived(profile: IssueProfileRow | undefined): boolean {
  return profile?.globalStatus === "Inactive" && profile.hidden === 1;
}

function resolveContactIssueCapabilities(
  contact: IssueContactRow | undefined,
  baseEditable: boolean,
  profilesById: ReadonlyMap<string, IssueProfileRow>,
) {
  if (!contact) {
    return {
      canArchiveProfile: false,
      canClearEmail: false,
      canDeleteContact: false,
      canEditEmail: false,
      recipientStatus: "contact_removed" as const,
    };
  }
  const linkedProfile = contact.profileId ? profilesById.get(contact.profileId) : undefined;
  const archived = isProfileArchived(linkedProfile);
  const canKeepWithoutEmail = hasAcceptableContactIdentity({
    displayName: contact.displayName,
    email: null,
    firstName: contact.firstName,
    lastName: contact.lastName,
    normalizedEmail: null,
    normalizedPhone: contact.normalizedPhone,
    phone: contact.phone,
    profileId: contact.profileId,
  });
  return {
    canArchiveProfile: baseEditable && linkedProfile !== undefined && !archived,
    canClearEmail: baseEditable && contact.email !== null && canKeepWithoutEmail,
    canDeleteContact: baseEditable && contact.profileId === null,
    canEditEmail: baseEditable,
    recipientStatus: archived
      ? ("profile_archived" as const)
      : contact.email === null
        ? ("email_removed" as const)
        : ("active" as const),
  };
}

function resolveIssueCapabilities(
  subject: ReturnType<typeof parseDeliverySubject>,
  recipientId: string,
  baseEditable: boolean,
  lookup: IssueRecipientLookup,
): {
  readonly canArchiveProfile: boolean;
  readonly canClearEmail: boolean;
  readonly canDeleteContact: boolean;
  readonly canEditEmail: boolean;
  readonly recipientStatus: "active" | "email_removed" | "contact_removed" | "profile_archived";
} {
  if (subject.kind === "contact") {
    return resolveContactIssueCapabilities(
      lookup.contactsById.get(recipientId),
      baseEditable,
      lookup.profilesById,
    );
  }
  if (subject.kind === "profile") {
    const profile = lookup.profilesById.get(recipientId);
    if (!profile) {
      return {
        canArchiveProfile: false,
        canClearEmail: false,
        canDeleteContact: false,
        canEditEmail: false,
        recipientStatus: "contact_removed",
      };
    }
    const archived = isProfileArchived(profile);
    const primaryContact = lookup.primaryContactByProfileId.get(recipientId);
    return {
      canArchiveProfile: baseEditable && !archived,
      canClearEmail: baseEditable && primaryContact?.email != null,
      canDeleteContact: false,
      canEditEmail: baseEditable,
      recipientStatus: archived
        ? "profile_archived"
        : primaryContact?.email == null
          ? "email_removed"
          : "active",
    };
  }
  return {
    canArchiveProfile: false,
    canClearEmail: false,
    canDeleteContact: false,
    canEditEmail: false,
    recipientStatus: "active",
  };
}

function buildDeliveryIssue(
  record: DeliveryRow,
  issueKind: NonNullable<ReturnType<typeof communicationDeliveryIssueKind>>,
  subject: ReturnType<typeof parseDeliverySubject>,
  recipientId: string,
  lookup: IssueRecipientLookup,
): CommunicationDeliveryIssue {
  const baseEditable =
    record.channel === "email" &&
    issueKind !== "complained" &&
    (subject.kind === "profile" || subject.kind === "contact") &&
    z.uuid().safeParse(recipientId).success &&
    z.uuid().safeParse(record.id).success;
  const capabilities = resolveIssueCapabilities(subject, recipientId, baseEditable, lookup);
  const detail = record.providerReason || record.failureDetail;
  return {
    attempts: record.attempts,
    canArchiveProfile: capabilities.canArchiveProfile,
    canClearEmail: capabilities.canClearEmail,
    canDeleteContact: capabilities.canDeleteContact,
    canEditEmail: capabilities.canEditEmail,
    category: communicationFailureCategory(detail),
    channel: record.channel,
    deliveryId: record.id,
    destination: record.destination.slice(0, 320),
    failureDetail: record.failureDetail.slice(0, 500),
    issueKind,
    lastSeen: record.updatedAt,
    providerReason: record.providerReason.slice(0, 500),
    providerStatus: record.providerStatus,
    recipientId: recipientId.slice(0, 128),
    recipientKind: subject.kind,
    recipientName: record.recipientName,
    recipientStatus: capabilities.recipientStatus,
    status: record.status,
  };
}

function collectCommunicationDeliveryIssues(
  storage: DurableObjectStorage,
  records: readonly DeliveryRow[],
  issuesReviewedAt: string | null,
) {
  const candidates: {
    readonly issueKind: NonNullable<ReturnType<typeof communicationDeliveryIssueKind>>;
    readonly recipientId: string;
    readonly record: DeliveryRow;
    readonly subject: ReturnType<typeof parseDeliverySubject>;
  }[] = [];
  const contactIdSet = new Set<string>();
  const profileIdSet = new Set<string>();
  let hasMoreIssues = false;
  let unresolvedIssueCount = 0;

  for (const record of records) {
    const issueKind = communicationDeliveryIssueKind(record.status, record.providerStatus);
    if (!issueKind) continue;
    if (!issuesReviewedAt || record.updatedAt > issuesReviewedAt) {
      unresolvedIssueCount += 1;
    }
    if (candidates.length < 100) {
      const subject = parseDeliverySubject(record.recipientSubjectJson, record.profileId);
      const recipientId = communicationRecipientSubjectId(subject);
      candidates.push({ issueKind, recipientId, record, subject });
      if (z.uuid().safeParse(recipientId).success) {
        if (subject.kind === "contact") contactIdSet.add(recipientId);
        else if (subject.kind === "profile") profileIdSet.add(recipientId);
      }
    } else {
      hasMoreIssues = true;
    }
  }

  const lookup = loadIssueRecipientLookup(storage, [...contactIdSet], [...profileIdSet]);
  const issues = candidates.map(({ issueKind, recipientId, record, subject }) =>
    buildDeliveryIssue(record, issueKind, subject, recipientId, lookup),
  );
  return { hasMoreIssues, issues, unresolvedIssueCount };
}

function sortRecipientsByLastName<
  T extends { readonly id: string; readonly recipientName: string },
>(rows: readonly T[]): T[] {
  return rows
    .map((row) => ({
      lastNameKey: lastNameSortKey(row.recipientName),
      nameKey: row.recipientName.trim().toLowerCase(),
      row,
    }))
    .sort(
      (left, right) =>
        left.lastNameKey.localeCompare(right.lastNameKey) ||
        left.nameKey.localeCompare(right.nameKey) ||
        left.row.id.localeCompare(right.row.id),
    )
    .map((entry) => entry.row);
}

export function readCommunicationSummaryFromStore(
  storage: DurableObjectStorage,
  organizationId: string | null,
  messageId: string | null,
): Response {
  if (!organizationId || !identityMatches(storage, organizationId))
    return Response.json({ code: "organization_not_found" }, { status: 404 });
  const parsedMessageId = z.uuid().safeParse(messageId);
  if (!parsedMessageId.success || !readMessage(storage, parsedMessageId.data))
    return Response.json({ code: "communication_message_not_found" }, { status: 404 });
  const messageMeta = storage.sql
    .exec<{ readonly issuesReviewedAt: string | null }>(
      "SELECT issues_reviewed_at AS issuesReviewedAt FROM communication_messages WHERE id = ? LIMIT 1",
      parsedMessageId.data,
    )
    .toArray()
    .at(0);
  const issuesReviewedAt = messageMeta?.issuesReviewedAt ?? null;
  const records = storage.sql
    .exec<DeliveryRow>(
      `SELECT id, message_id AS messageId, profile_id AS profileId, recipient_name AS recipientName,
        channel, destination, status, attempts, failure_detail AS failureDetail,
        provider_status AS providerStatus, provider_reason AS providerReason,
        recipient_subject_json AS recipientSubjectJson, updated_at AS updatedAt
       FROM communication_deliveries WHERE message_id = ? ORDER BY id LIMIT ${String(MAX_COMMUNICATION_DELIVERIES)}`,
      parsedMessageId.data,
    )
    .toArray();
  const sortedRecords = sortRecipientsByLastName(records);
  const summary = summarizeCommunicationDeliveries(parsedMessageId.data, sortedRecords);
  const { hasMoreIssues, issues, unresolvedIssueCount } = collectCommunicationDeliveryIssues(
    storage,
    sortedRecords,
    issuesReviewedAt,
  );
  return Response.json(
    communicationDeliverySummarySchema.parse({
      ...summary,
      hasMoreIssues,
      issues,
      issuesReviewedAt,
      recipients: sortedRecords.slice(0, 1_000).map((record) => ({
        channel: record.channel,
        providerStatus: record.providerStatus,
        recipientName: record.recipientName,
        status: record.status,
      })),
      unresolvedIssueCount,
    }),
  );
}

interface RecipientRow {
  readonly [column: string]: SqlStorageValue;
  readonly channel: "email" | "sms";
  readonly id: string;
  readonly providerStatus:
    "accepted" | "delivered" | "deferred" | "bounced" | "failed" | "rejected" | "complained" | null;
  readonly recipientName: string;
  readonly status: "failed" | "processing" | "queued" | "sent" | "suppressed";
}

export function listCommunicationRecipientsFromStore(
  storage: DurableObjectStorage,
  input: {
    readonly cursor?: string | null;
    readonly limit?: string | number | null;
    readonly messageId: string | null;
    readonly organizationId: string | null;
  },
): Response {
  if (!input.organizationId || !identityMatches(storage, input.organizationId)) {
    return Response.json({ code: "organization_not_found" }, { status: 404 });
  }
  const parsedMessageId = z.uuid().safeParse(input.messageId);
  if (!parsedMessageId.success || !readMessage(storage, parsedMessageId.data)) {
    return Response.json({ code: "communication_message_not_found" }, { status: 404 });
  }

  const rawLimit = Number(input.limit ?? 100);
  const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 100) : 100;
  const cursor = input.cursor && input.cursor.length <= 128 ? input.cursor : null;

  const allRows = storage.sql
    .exec<RecipientRow>(
      `SELECT id, recipient_name AS recipientName, channel, status, provider_status AS providerStatus
       FROM communication_deliveries
       WHERE message_id = ?
       ORDER BY id ASC
       LIMIT ${String(MAX_COMMUNICATION_DELIVERIES)}`,
      parsedMessageId.data,
    )
    .toArray();
  const sortedRows = sortRecipientsByLastName(allRows);

  let startIndex = 0;
  if (cursor) {
    const cursorIndex = sortedRows.findIndex((row) => row.id === cursor);
    startIndex = cursorIndex === -1 ? sortedRows.length : cursorIndex + 1;
  }

  const windowRows = sortedRows.slice(startIndex, startIndex + limit + 1);
  const hasMore = windowRows.length > limit;
  const pageRows = hasMore ? windowRows.slice(0, limit) : windowRows;

  const recipients = pageRows.map((r) =>
    communicationDeliveryRecipientSchema.parse({
      channel: r.channel,
      providerStatus: r.providerStatus,
      recipientName: r.recipientName,
      status: r.status,
    }),
  );

  const lastRow = pageRows.at(-1);
  const nextCursor = hasMore && lastRow ? lastRow.id : null;

  return Response.json({
    nextCursor,
    recipients,
  });
}

function readPracticePlayerLinkLifetimeDays(storage: DurableObjectStorage): number {
  return (
    storage.sql
      .exec<{ readonly lifetimeDays: number }>(
        "SELECT practice_player_link_lifetime_days AS lifetimeDays FROM organization_metadata LIMIT 1",
      )
      .toArray()
      .at(0)?.lifetimeDays ?? 180
  );
}

export function readCommunicationJobFromStore(
  storage: DurableObjectStorage,
  organizationId: string | null,
  jobId: string | null,
): Response {
  if (!organizationId || !identityMatches(storage, organizationId))
    return Response.json({ code: "organization_not_found" }, { status: 404 });
  const parsedJobId = z.uuid().safeParse(jobId);
  if (!parsedJobId.success)
    return Response.json({ code: "communication_job_not_found" }, { status: 404 });
  const job = storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly idempotencyKey: string }>(
      `SELECT idempotency_key AS idempotencyKey FROM scheduled_job_outbox
       WHERE job_id = ? AND kind = 'communication_delivery' LIMIT 1`,
      parsedJobId.data,
    )
    .toArray()
    .at(0);
  const messageId = job?.idempotencyKey.split(":")[1];
  if (!messageId) return Response.json({ code: "communication_job_not_found" }, { status: 404 });
  const message = readMessage(storage, messageId);
  if (!message) return Response.json({ code: "communication_message_not_found" }, { status: 404 });
  const deliveries = storage.transactionSync(() => {
    const current = storage.sql
      .exec<{
        readonly canceledAt: string | null;
        readonly status: "Draft" | "Failed" | "Queued" | "Sent";
      }>(
        `SELECT status, canceled_at AS canceledAt
         FROM communication_messages WHERE id = ? LIMIT 1`,
        messageId,
      )
      .toArray()
      .at(0);
    if (!current || current.canceledAt || current.status !== "Queued") return [];
    const now = new Date().toISOString();
    const assigned =
      storage.sql
        .exec<{ readonly id: string }>(
          "SELECT id FROM communication_deliveries WHERE message_id = ? AND delivery_job_id = ? LIMIT 1",
          messageId,
          parsedJobId.data,
        )
        .toArray().length > 0;
    if (!assigned) {
      const claimPending = (status: "queued" | "processing") =>
        storage.sql.exec(
          `UPDATE communication_deliveries SET delivery_job_id = ?
         WHERE id IN (SELECT id FROM communication_deliveries
           WHERE message_id = ? AND delivery_job_id IS NULL AND status = ?
           ORDER BY id LIMIT ?)`,
          parsedJobId.data,
          messageId,
          status,
          COMMUNICATION_DELIVERY_BATCH_SIZE,
        ).rowsWritten;
      // Pre-batch Workers may have left processing rows without ownership.
      // Separate indexed seeks avoid sorting all remaining rows across statuses.
      if (claimPending("queued") === 0) claimPending("processing");
    }
    suppressCommunicationBatch(
      storage,
      messageId,
      parsedJobId.data,
      message.audience.ticketBuyerMode === "ticket_service",
    );
    const queued = storage.sql
      .exec<
        Pick<
          DeliveryRow,
          | "channel"
          | "destination"
          | "id"
          | "profileId"
          | "recipientName"
          | "recipientSubjectJson"
          | "unsubscribeUrl"
        >
      >(
        `SELECT id, message_id AS messageId, profile_id AS profileId, recipient_name AS recipientName,
          channel, destination, unsubscribe_url AS unsubscribeUrl,
          recipient_subject_json AS recipientSubjectJson
         FROM communication_deliveries WHERE message_id = ? AND delivery_job_id = ? AND status IN ('queued', 'processing')
         ORDER BY id LIMIT ${String(COMMUNICATION_DELIVERY_BATCH_SIZE)}`,
        messageId,
        parsedJobId.data,
      )
      .toArray();
    storage.sql.exec(
      `UPDATE communication_deliveries SET status = 'processing', updated_at = ?
       WHERE message_id = ? AND delivery_job_id = ? AND status = 'queued'`,
      now,
      messageId,
      parsedJobId.data,
    );
    return queued.map(
      ({
        channel,
        destination,
        id,
        profileId,
        recipientName,
        recipientSubjectJson,
        unsubscribeUrl,
      }) => ({
        channel,
        destination,
        id,
        profileId,
        recipientName,
        subject: parseDeliverySubject(recipientSubjectJson, profileId),
        unsubscribeUrl,
      }),
    );
  });
  const eventId = message.eventPromotion?.eventId ?? message.audience.eventId;
  const context = eventCommunicationContext(
    storage,
    eventId,
    message.audience.ticketBuyerMode === "ticket_service" || message.eventPromotion !== null,
  );
  const upcomingPerformancesContext = usesUpcomingPerformancesPlaceholder(message.contentMarkdown)
    ? queryUpcomingPerformancesForCommunication(
        storage,
        shouldIncludeUnpublishedUpcomingPerformances(message.audience.targetAudiences),
      )
    : null;
  const { attachments, automation, inboundRelay } = readDeliveryJobMetadata(storage, messageId);
  const practicePlayerLinkLifetimeDays = readPracticePlayerLinkLifetimeDays(storage);
  return Response.json({
    attachments,
    automation,
    contentMarkdown: message.contentMarkdown,
    context,
    deliveries,
    inboundRelay,
    messageId,
    practicePlayerLinkLifetimeDays,
    subject: message.subject,
    ticketServiceNotice: message.audience.ticketBuyerMode === "ticket_service",
    upcomingPerformancesContext,
  });
}

function readDeliveryJobMetadata(storage: DurableObjectStorage, messageId: string) {
  const metadataRow = storage.sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly automationJson: string | null;
      readonly inboundRelayJson: string | null;
    }>(
      "SELECT automation_json AS automationJson, inbound_relay_json AS inboundRelayJson FROM communication_messages WHERE id = ? LIMIT 1",
      messageId,
    )
    .toArray()
    .at(0);
  const rawAutomation: unknown = metadataRow?.automationJson
    ? JSON.parse(metadataRow.automationJson)
    : null;
  const inboundRelay: unknown = metadataRow?.inboundRelayJson
    ? JSON.parse(metadataRow.inboundRelayJson)
    : null;
  const attachments =
    inboundRelay !== null
      ? storage.sql
          .exec<{
            readonly [column: string]: SqlStorageValue;
            readonly contentType: string;
            readonly filename: string;
            readonly id: string;
            readonly r2Key: string;
            readonly sizeBytes: number;
          }>(
            `SELECT id, filename, content_type AS contentType, size_bytes AS sizeBytes, r2_key AS r2Key
             FROM communication_message_attachments
             WHERE message_id = ? AND cleaned_up_at IS NULL
             ORDER BY created_at, id
             LIMIT 10`,
            messageId,
          )
          .toArray()
      : [];
  return {
    attachments,
    automation: rawAutomation === null ? null : communicationAutomationSchema.parse(rawAutomation),
    inboundRelay,
  };
}
