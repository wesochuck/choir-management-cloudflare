import type { DurableObjectStorage } from "@cloudflare/workers-types";
import { z } from "zod";

import { auditionSystemCommunicationTemplateIds } from "../schema";
import { insertNotificationReceipt } from "../notificationInboxStore";
import { primaryRosterContactSql } from "../organizationStore/rosterContact";
import {
  openInquiryRehearsalDetailsSummary,
  renderAuditionSystemCommunication,
  storedAuditionSettings,
} from "./helpers";

export function queueAuditionNotification(
  storage: DurableObjectStorage,
  input: {
    readonly auditionId: string;
    readonly contentMarkdown: string;
    readonly dedupeKey: string;
    readonly destination: string;
    readonly kind:
      | "inquiry_confirmation"
      | "scheduled_confirmation"
      | "audition_reminder"
      | "admin_alert"
      | "direct_message";
    readonly profileId?: string | null;
    readonly recipientName: string;
    readonly subject: string;
    readonly scheduledFor: string;
  },
): string | null {
  if (!z.email().safeParse(input.destination).success) return null;
  const existing = storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly id: string }>(
      "SELECT id FROM audition_notifications WHERE dedupe_key = ? LIMIT 1",
      input.dedupeKey,
    )
    .toArray()
    .at(0);
  if (existing) return existing.id;
  const notificationId = crypto.randomUUID();
  const now = new Date().toISOString();
  storage.sql.exec(
    `INSERT INTO audition_notifications
      (id, audition_id, dedupe_key, kind, destination, recipient_name, subject,
       content_markdown, status, scheduled_for, created_at, updated_at, profile_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?)`,
    notificationId,
    input.auditionId,
    input.dedupeKey,
    input.kind,
    input.destination,
    input.recipientName,
    input.subject,
    input.contentMarkdown,
    input.scheduledFor,
    now,
    now,
    input.profileId ?? null,
  );
  storage.sql.exec(
    `INSERT INTO scheduled_job_outbox (job_id, kind, idempotency_key, due_at, created_at)
     VALUES (?, 'audition_notification', ?, ?, ?)`,
    crypto.randomUUID(),
    `audition-notification:${notificationId}`,
    input.scheduledFor,
    now,
  );
  return notificationId;
}

function resolveAuditionAlertDestination(
  contactEmail: string | null,
  fallbackEmail: string | undefined,
): string | null {
  const primary = contactEmail?.trim() ?? "";
  if (z.email().safeParse(primary).success) return primary;
  const fallback = fallbackEmail?.trim() ?? "";
  if (z.email().safeParse(fallback).success) return fallback;
  return null;
}

export function queueCreateNotifications(
  storage: DurableObjectStorage,
  auditionId: string,
  name: string,
  email: string,
  profileEmails?: Readonly<Record<string, string>>,
): void {
  const now = new Date().toISOString();
  const isOpenInquiry = storedAuditionSettings(storage).mode === "open_inquiry";
  const message = isOpenInquiry
    ? renderAuditionSystemCommunication(
        storage,
        auditionSystemCommunicationTemplateIds.openInquirySubmission,
        name,
        { rehearsalDetails: openInquiryRehearsalDetailsSummary(storage) },
      )
    : renderAuditionSystemCommunication(
        storage,
        auditionSystemCommunicationTemplateIds.submission,
        name,
      );
  queueAuditionNotification(storage, {
    auditionId,
    contentMarkdown: message.contentMarkdown,
    dedupeKey: `audition-confirmation:${auditionId}`,
    destination: email,
    kind: "inquiry_confirmation",
    recipientName: name,
    scheduledFor: now,
    subject: message.subject,
  });

  const recipients = storage.sql
    .exec<{
      readonly displayName: string;
      readonly email: string | null;
      readonly profileId: string;
    }>(
      `SELECT p.id AS profileId, p.display_name AS displayName,
              (SELECT c.email FROM contacts c WHERE c.id = ${primaryRosterContactSql}) AS email
       FROM profiles p
       WHERE p.global_status = 'Active'
         AND p.do_not_email = 0
         AND p.provider_email_suppressed = 0
         AND p.receive_audition_notifications = 1`,
    )
    .toArray();

  const alertHeading = isOpenInquiry ? "New singer inquiry" : "New audition inquiry";
  const alertBody = isOpenInquiry
    ? `**${name}** submitted an inquiry to join.\n\nReview the inquiry in Auditions & Inquiries.`
    : `**${name}** submitted an audition inquiry.\n\nReview the inquiry in Audition Manager.`;
  const alertSubject = isOpenInquiry ? `New inquiry: ${name}` : `Audition inquiry: ${name}`;
  const receiptBody = isOpenInquiry
    ? `${name} submitted an inquiry to join.`
    : `${name} submitted an audition inquiry.`;

  for (const recipient of recipients) {
    const destination = resolveAuditionAlertDestination(
      recipient.email,
      profileEmails?.[recipient.profileId],
    );
    const dedupeKey = `audition-admin-alert:${auditionId}:${recipient.profileId}`;
    if (destination) {
      queueAuditionNotification(storage, {
        auditionId,
        contentMarkdown: `## ${alertHeading}\n\n${alertBody}`,
        dedupeKey,
        destination,
        kind: "admin_alert",
        profileId: recipient.profileId,
        recipientName: recipient.displayName || "Organization administrator",
        scheduledFor: now,
        subject: alertSubject,
      });
    }
    insertNotificationReceipt(storage, {
      body: receiptBody,
      destinationPath: "/admin/auditions",
      kind: "audition",
      now,
      originalOccurredAt: now,
      recipientProfileId: recipient.profileId,
      sourceKey: dedupeKey,
      title: alertSubject,
    });
  }
}
