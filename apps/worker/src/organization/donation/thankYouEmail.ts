import type {
  DonationThankYouBulkSendRequest,
  DonationThankYouBulkSkipReason,
  DonationThankYouEmailSendRequest,
  DonationThankYouPreviewRequest,
} from "@choir/contracts";
import {
  DONATION_THANK_YOU_TEMPLATE_ID,
  donationThankYouTemplate,
  renderDonationThankYouEmail,
} from "@choir/domain";

import { storedDonationSettings } from "../donationSettingsStore";
import { insertPaymentNotificationRecord } from "../paymentNotificationStore";
import { donationById, donationResult, donationResults } from "./queries";
import { type DonationRow, donationSelect } from "./types";

interface OrganizationThankYouContext {
  readonly organizationId: string;
  readonly organizationName: string;
  readonly timezone: string;
}

interface StoredThankYouTemplate {
  readonly contentMarkdown: string;
  readonly id: string;
  readonly subject: string;
}

function readOrganizationThankYouContext(
  storage: DurableObjectStorage,
): OrganizationThankYouContext | null {
  const row = storage.sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly organizationId: string;
      readonly organizationName: string;
      readonly timezone: string;
    }>(
      `SELECT organization_id AS organizationId, name AS organizationName, timezone
       FROM organization_metadata LIMIT 1`,
    )
    .toArray()
    .at(0);
  if (!row) return null;
  return {
    organizationId: row.organizationId,
    organizationName: row.organizationName,
    timezone: row.timezone || "UTC",
  };
}

function readDonationThankYouTemplate(storage: DurableObjectStorage): StoredThankYouTemplate {
  const row = storage.sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly contentMarkdown: string;
      readonly subject: string;
    }>(
      `SELECT subject, content_markdown AS contentMarkdown
       FROM communication_templates
       WHERE id = ? AND is_system = 1 AND channel = 'Email'
       LIMIT 1`,
      DONATION_THANK_YOU_TEMPLATE_ID,
    )
    .toArray()
    .at(0);
  if (!row) {
    return {
      contentMarkdown: donationThankYouTemplate.contentMarkdown,
      id: donationThankYouTemplate.id,
      subject: donationThankYouTemplate.subject,
    };
  }
  return {
    contentMarkdown: row.contentMarkdown,
    id: DONATION_THANK_YOU_TEMPLATE_ID,
    subject: row.subject,
  };
}

function nonEmpty(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : null;
}

export function queueDonationThankYouEmailInTransaction(
  storage: DurableObjectStorage,
  input: {
    readonly dedupeKey: string;
    readonly donation: DonationRow;
    readonly occurredAt: string;
    readonly organizationName: string;
    readonly personalNote?: string | undefined;
    readonly subjectOverride?: string | undefined;
    readonly contentMarkdownOverride?: string | undefined;
    readonly taxAcknowledgment: ReturnType<typeof storedDonationSettings>["taxAcknowledgment"];
    readonly template: StoredThankYouTemplate;
    readonly timezone: string;
  },
): { readonly notificationId: string; readonly queued: boolean } {
  const rendered = renderDonationThankYouEmail({
    donation: {
      amountCents: input.donation.amountCents,
      buyerName: input.donation.buyerName,
      createdAt: input.donation.createdAt,
      paymentMethod: input.donation.paymentMethod,
      selectedLevelName: input.donation.selectedLevelName,
      sponsorName: input.donation.sponsorName,
      tributeName: input.donation.tributeName,
      tributeType: input.donation.tributeType,
    },
    organizationName: input.organizationName,
    personalNote: input.personalNote,
    taxAcknowledgment: input.taxAcknowledgment,
    template: {
      contentMarkdown: input.template.contentMarkdown,
      subject: input.template.subject,
    },
    timezone: input.timezone,
  });
  const subject = nonEmpty(input.subjectOverride) ?? rendered.subject;
  const contentMarkdown = nonEmpty(input.contentMarkdownOverride) ?? rendered.contentMarkdown;
  const result = insertPaymentNotificationRecord(
    storage,
    {
      contentMarkdown,
      dedupeKey: input.dedupeKey,
      destination: input.donation.buyerEmail.trim().toLowerCase(),
      paymentType: "donation",
      recipientName: input.donation.buyerName,
      resourceId: input.donation.id,
      subject,
    },
    input.occurredAt,
  );
  storage.sql.exec(
    `UPDATE donations
     SET thank_you_sent_at = ?, thank_you_method = 'email',
         thank_you_notification_id = ?, updated_at = ?
     WHERE id = ?`,
    input.occurredAt,
    result.notificationId,
    input.occurredAt,
    input.donation.id,
  );
  return result;
}

export function queueManualDonationThankYouEmailInTransaction(
  storage: DurableObjectStorage,
  input: {
    readonly donationId: string;
    readonly occurredAt: string;
    readonly requestId: string;
  },
): boolean {
  const org = readOrganizationThankYouContext(storage);
  if (!org) return false;
  const donation = donationById(storage, input.donationId);
  if (donation?.status !== "paid" || donation.buyerEmail.trim().length === 0) {
    return false;
  }
  const settings = storedDonationSettings(storage);
  const template = readDonationThankYouTemplate(storage);
  const result = queueDonationThankYouEmailInTransaction(storage, {
    dedupeKey: `donation-thank-you-manual:${input.requestId}:${donation.id}`,
    donation,
    occurredAt: input.occurredAt,
    organizationName: org.organizationName,
    taxAcknowledgment: settings.taxAcknowledgment,
    template,
    timezone: org.timezone,
  });
  return result.queued;
}

export function previewDonationThankYouEmailInStore(
  storage: DurableObjectStorage,
  input: {
    readonly organizationId: string;
    readonly payload: DonationThankYouPreviewRequest;
    readonly requestId: string;
  },
): Response {
  const org = readOrganizationThankYouContext(storage);
  if (org?.organizationId !== input.organizationId) {
    return Response.json({ code: "organization_identity_conflict" }, { status: 409 });
  }
  const donation = donationById(storage, input.payload.donationId);
  if (!donation) {
    return Response.json({ code: "donation_not_found" }, { status: 404 });
  }
  if (donation.status !== "paid") {
    return Response.json({ code: "donation_not_paid" }, { status: 409 });
  }
  if (donation.buyerEmail.trim().length === 0) {
    return Response.json({ code: "donor_email_missing" }, { status: 400 });
  }
  const settings = storedDonationSettings(storage);
  const template = readDonationThankYouTemplate(storage);
  const rendered = renderDonationThankYouEmail({
    donation: {
      amountCents: donation.amountCents,
      buyerName: donation.buyerName,
      createdAt: donation.createdAt,
      paymentMethod: donation.paymentMethod,
      selectedLevelName: donation.selectedLevelName,
      sponsorName: donation.sponsorName,
      tributeName: donation.tributeName,
      tributeType: donation.tributeType,
    },
    organizationName: org.organizationName,
    personalNote: input.payload.personalNote,
    taxAcknowledgment: settings.taxAcknowledgment,
    template: {
      contentMarkdown: template.contentMarkdown,
      subject: template.subject,
    },
    timezone: org.timezone,
  });
  return Response.json({
    contentMarkdown: rendered.contentMarkdown,
    recipientEmail: donation.buyerEmail.trim(),
    recipientName: donation.buyerName,
    requestId: input.requestId,
    subject: rendered.subject,
    taxAcknowledgmentConfigured: Boolean(settings.taxAcknowledgment?.enabled),
    templateId: template.id,
  });
}

export function sendDonationThankYouEmailInStore(
  storage: DurableObjectStorage,
  input: {
    readonly actorUserId: string;
    readonly organizationId: string;
    readonly payload: DonationThankYouEmailSendRequest;
    readonly requestId: string;
  },
): { readonly queued: boolean; readonly response: Response } {
  const org = readOrganizationThankYouContext(storage);
  if (org?.organizationId !== input.organizationId) {
    return {
      queued: false,
      response: Response.json({ code: "organization_identity_conflict" }, { status: 409 }),
    };
  }
  const donation = donationById(storage, input.payload.donationId);
  if (!donation) {
    return {
      queued: false,
      response: Response.json({ code: "donation_not_found" }, { status: 404 }),
    };
  }
  if (donation.status !== "paid") {
    return {
      queued: false,
      response: Response.json({ code: "donation_not_paid" }, { status: 409 }),
    };
  }
  if (donation.buyerEmail.trim().length === 0) {
    return {
      queued: false,
      response: Response.json({ code: "donor_email_missing" }, { status: 400 }),
    };
  }
  const settings = storedDonationSettings(storage);
  const template = readDonationThankYouTemplate(storage);
  const now = new Date().toISOString();
  let queued = false;
  let notificationId = "";
  storage.transactionSync(() => {
    const result = queueDonationThankYouEmailInTransaction(storage, {
      contentMarkdownOverride: input.payload.contentMarkdown,
      dedupeKey: `donation-thank-you:${donation.id}:${input.requestId}`,
      donation,
      occurredAt: now,
      organizationName: org.organizationName,
      personalNote: input.payload.personalNote,
      subjectOverride: input.payload.subject,
      taxAcknowledgment: settings.taxAcknowledgment,
      template,
      timezone: org.timezone,
    });
    queued = result.queued;
    notificationId = result.notificationId;
    storage.sql.exec(
      `INSERT INTO audit_events
        (id, actor_type, actor_id, action, target_type, target_id, request_id, change_summary, occurred_at)
       VALUES (?, 'organization_member', ?, 'donation.thank_you_emailed', 'donation', ?, ?, ?, ?)`,
      `donation-thank-you-email:${input.requestId}`,
      input.actorUserId,
      donation.id,
      input.requestId,
      JSON.stringify({
        customized: Boolean(
          nonEmpty(input.payload.subject) ?? nonEmpty(input.payload.contentMarkdown),
        ),
        notificationId,
      }),
      now,
    );
  });
  const updated = donationById(storage, donation.id);
  if (!updated) {
    return {
      queued,
      response: Response.json({ code: "donation_not_found" }, { status: 404 }),
    };
  }
  return {
    queued,
    response: Response.json({
      donation: donationResult(updated),
      requestId: input.requestId,
    }),
  };
}

export function sendBulkDonationThankYouEmailsInStore(
  storage: DurableObjectStorage,
  input: {
    readonly actorUserId: string;
    readonly organizationId: string;
    readonly payload: DonationThankYouBulkSendRequest;
    readonly requestId: string;
  },
): { readonly queuedCount: number; readonly response: Response } {
  const org = readOrganizationThankYouContext(storage);
  if (org?.organizationId !== input.organizationId) {
    return {
      queuedCount: 0,
      response: Response.json({ code: "organization_identity_conflict" }, { status: 409 }),
    };
  }
  const uniqueIds = [...new Set(input.payload.donationIds)];
  const placeholders = uniqueIds.map(() => "?").join(", ");
  const loadedRows = storage.sql
    .exec<DonationRow>(`${donationSelect} WHERE d.id IN (${placeholders})`, ...uniqueIds)
    .toArray();
  const byId = new Map(loadedRows.map((row) => [row.id, row]));
  const settings = storedDonationSettings(storage);
  const template = readDonationThankYouTemplate(storage);
  const now = new Date().toISOString();

  const skipped: {
    readonly donationId: string;
    readonly reason: DonationThankYouBulkSkipReason;
  }[] = [];
  const queuedIds: string[] = [];

  storage.transactionSync(() => {
    for (const donationId of uniqueIds) {
      const donation = byId.get(donationId);
      if (!donation) {
        skipped.push({ donationId, reason: "not_found" });
        continue;
      }
      if (donation.status !== "paid") {
        skipped.push({ donationId, reason: "not_paid" });
        continue;
      }
      if (donation.buyerEmail.trim().length === 0) {
        skipped.push({ donationId, reason: "missing_email" });
        continue;
      }
      if (donation.thankYouSentAt) {
        skipped.push({ donationId, reason: "already_sent" });
        continue;
      }
      const result = queueDonationThankYouEmailInTransaction(storage, {
        dedupeKey: `donation-thank-you-bulk:${input.requestId}:${donation.id}`,
        donation,
        occurredAt: now,
        organizationName: org.organizationName,
        taxAcknowledgment: settings.taxAcknowledgment,
        template,
        timezone: org.timezone,
      });
      if (result.queued) {
        queuedIds.push(donation.id);
      }
    }
    if (queuedIds.length > 0) {
      storage.sql.exec(
        `INSERT INTO audit_events
          (id, actor_type, actor_id, action, target_type, target_id, request_id, change_summary, occurred_at)
         VALUES (?, 'organization_member', ?, 'donation.thank_you_bulk_emailed', 'organization', ?, ?, ?, ?)`,
        `donation-thank-you-bulk:${input.requestId}`,
        input.actorUserId,
        input.organizationId,
        input.requestId,
        JSON.stringify({
          queuedCount: queuedIds.length,
          skippedCount: skipped.length,
        }),
        now,
      );
    }
  });

  const updatedRows =
    queuedIds.length > 0
      ? storage.sql
          .exec<DonationRow>(
            `${donationSelect} WHERE d.id IN (${queuedIds.map(() => "?").join(", ")})`,
            ...queuedIds,
          )
          .toArray()
      : [];

  return {
    queuedCount: queuedIds.length,
    response: Response.json({
      donations: donationResults(updatedRows),
      queuedCount: queuedIds.length,
      requestId: input.requestId,
      skipped,
    }),
  };
}
