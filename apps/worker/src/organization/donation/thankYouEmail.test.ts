import {
  donationRecordSchema,
  donationThankYouBulkSendResponseSchema,
  donationThankYouPreviewResponseSchema,
} from "@choir/contracts";
import { DONATION_THANK_YOU_TEMPLATE_ID } from "@choir/domain";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  countFor,
  createFreshContactContext,
  DEFAULT_CONTACT_TEST_ORG_ID as organizationId,
} from "../contactTestkit";
import { updateDonationSettingsInStore } from "../donationSettingsStore";
import { seedDonationThankYouSystemCommunicationTemplate } from "../schema/templates";
import { createManualDonation } from "./manual";
import { refundDonation, updateDonationThankYou } from "./mutations";
import { listDonationsFromStore } from "./queries";
import {
  previewDonationThankYouEmailInStore,
  sendBulkDonationThankYouEmailsInStore,
  sendDonationThankYouEmailInStore,
} from "./thankYouEmail";

function toDurableObjectStorage(
  contactStorage: ReturnType<typeof createFreshContactContext>["storage"],
): DurableObjectStorage {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- test-only structural adapter for the sql/transactionSync surface; call-site compatibility is verified by typecheck.
  return contactStorage as unknown as DurableObjectStorage;
}

const DEFAULT_MANUAL_DONATION = {
  amountCents: 10_000,
  anonymous: false,
  buyerEmail: "donor@example.test",
  buyerName: "Ada Donor",
  marketingConsent: false,
  paymentMethod: "check" as "check" | "cash" | "bank_transfer" | "card_offline" | "other",
  paymentReference: "Check #101",
  sendThankYouEmail: false,
  thankYouSent: false,
  tributeName: "",
  tributeNotifyEmail: "",
  tributeType: "none" as "honor" | "memory" | "none",
};

function recordManual(
  storage: DurableObjectStorage,
  overrides?: Partial<typeof DEFAULT_MANUAL_DONATION>,
): string {
  const donationId = crypto.randomUUID();
  const response = createManualDonation(storage, {
    action: "create_manual_donation",
    actorUserId: "user-admin-1",
    donation: {
      ...DEFAULT_MANUAL_DONATION,
      ...overrides,
    },
    donationId,
    organizationId,
    requestId: crypto.randomUUID(),
  });
  expect(response.status).toBe(201);
  return donationId;
}

const templateRowSchema = z.object({
  id: z.string(),
  is_system: z.number(),
  title: z.string(),
});
const donationWrapperSchema = z.object({ donation: donationRecordSchema });
const donationsListSchema = z.object({ donations: z.array(donationRecordSchema) });

describe("Donation thank-you email workflow (DO SQLite)", () => {
  it("seeds the Donation Thank-You system template and previews with configured tax acknowledgment", async () => {
    const ctx = createFreshContactContext();
    const storage = toDurableObjectStorage(ctx.storage);
    seedDonationThankYouSystemCommunicationTemplate(storage.sql);

    const templateRow = templateRowSchema.parse(
      ctx.db
        .prepare("SELECT id, title, is_system FROM communication_templates WHERE id = ?")
        .get(DONATION_THANK_YOU_TEMPLATE_ID),
    );
    expect(templateRow).toEqual({
      id: DONATION_THANK_YOU_TEMPLATE_ID,
      is_system: 1,
      title: "Donation Thank-You",
    });

    // Customize the system template subject and verify preview respects it
    ctx.db
      .prepare("UPDATE communication_templates SET subject = ? WHERE id = ?")
      .run("Warm thanks from {organizationName}!", DONATION_THANK_YOU_TEMPLATE_ID);

    updateDonationSettingsInStore(
      storage,
      organizationId,
      {
        buttonText: "Support our Music",
        description: "Support our choir.",
        levels: [],
        taxAcknowledgment: {
          enabled: true,
          legalName: "Cascade Chorale Society",
          statement: "Cascade Chorale Society is a 501(c)(3) nonprofit. No goods were provided.",
          taxId: "91-7654321",
        },
        thankYouMessage: "Thank you!",
      },
      { actorUserId: "user-admin-1", requestId: crypto.randomUUID() },
    );

    const donationId = recordManual(storage, {
      amountCents: 25_000,
      buyerEmail: "clara@example.test",
      buyerName: "Clara Donor",
      tributeName: "Johannes",
      tributeType: "honor",
    });

    const previewResponse = previewDonationThankYouEmailInStore(storage, {
      organizationId,
      payload: {
        donationId,
        personalNote: "Thank you for attending the gala!",
      },
      requestId: crypto.randomUUID(),
    });
    expect(previewResponse.status).toBe(200);
    const preview = donationThankYouPreviewResponseSchema.parse(await previewResponse.json());
    expect(preview.subject).toBe("Warm thanks from Contacts Test Org!");
    expect(preview.recipientEmail).toBe("clara@example.test");
    expect(preview.taxAcknowledgmentConfigured).toBe(true);
    expect(preview.contentMarkdown).toContain("Hi Clara Donor,");
    expect(preview.contentMarkdown).toContain("$250.00");
    expect(preview.contentMarkdown).toContain("In honor of Johannes");
    expect(preview.contentMarkdown).toContain("Thank you for attending the gala!");
    expect(preview.contentMarkdown).toContain("Cascade Chorale Society");
    expect(preview.contentMarkdown).toContain("91-7654321");
  });

  it("queues a single thank-you email, enforces tenant & state boundaries, and surfaces delivery status", async () => {
    const ctx = createFreshContactContext();
    const storage = toDurableObjectStorage(ctx.storage);
    const donationId = recordManual(storage, {
      buyerEmail: "donor@example.test",
      buyerName: "Grace Donor",
    });

    // Cross-tenant isolation check
    const wrongOrg = sendDonationThankYouEmailInStore(storage, {
      actorUserId: "user-admin-1",
      organizationId: "other-org",
      payload: { donationId, personalNote: "" },
      requestId: crypto.randomUUID(),
    });
    expect(wrongOrg.response.status).toBe(409);
    expect(wrongOrg.queued).toBe(false);

    // Send with customized subject and content
    const sendResult = sendDonationThankYouEmailInStore(storage, {
      actorUserId: "user-admin-1",
      organizationId,
      payload: {
        contentMarkdown: "Dear Grace,\n\nThank you from the bottom of our hearts!",
        donationId,
        personalNote: "",
        subject: "A heartfelt thank you from our choir",
      },
      requestId: crypto.randomUUID(),
    });
    expect(sendResult.queued).toBe(true);
    expect(sendResult.response.status).toBe(200);
    const { donation: sentDonation } = donationWrapperSchema.parse(
      await sendResult.response.json(),
    );
    expect(sentDonation.thankYouSentAt).toBeTruthy();
    expect(sentDonation.thankYouMethod).toBe("email");
    expect(sentDonation.thankYouEmailStatus).toBe("queued");
    expect(sentDonation.thankYouNotificationId).toBeTruthy();

    expect(countFor(ctx.db, "SELECT COUNT(*) AS count FROM payment_notifications")).toBe(1);
    expect(
      countFor(
        ctx.db,
        "SELECT COUNT(*) AS count FROM scheduled_job_outbox WHERE kind = 'payment_notification'",
      ),
    ).toBe(1);

    // Simulate provider bounce feedback updating payment_notifications
    const notificationId = sentDonation.thankYouNotificationId;
    if (!notificationId) throw new Error("Expected thankYouNotificationId to be set.");
    ctx.db
      .prepare(
        `UPDATE payment_notifications
         SET status = 'sent', provider_status = 'bounced', provider_reason = 'Mailbox full'
         WHERE id = ?`,
      )
      .run(notificationId);

    const listResponse = listDonationsFromStore(storage, organizationId);
    const listJson = donationsListSchema.parse(await listResponse.json());
    const refreshed = listJson.donations[0];
    if (!refreshed) throw new Error("Expected donation row.");
    expect(refreshed.thankYouEmailStatus).toBe("sent");
    expect(refreshed.thankYouEmailProviderStatus).toBe("bounced");
    expect(refreshed.thankYouEmailFailureDetail).toBe("Mailbox full");

    // Manual undo clears thank-you status and method
    const undoResponse = updateDonationThankYou(storage, {
      action: "update_donation_thank_you",
      actorUserId: "user-admin-1",
      donationId,
      organizationId,
      requestId: crypto.randomUUID(),
      thankYouSent: false,
    });
    expect(undoResponse.status).toBe(200);
    const undone = donationRecordSchema.parse(await undoResponse.json());
    expect(undone.thankYouSentAt).toBeNull();
    expect(undone.thankYouMethod).toBeNull();
    expect(undone.thankYouNotificationId).toBeNull();

    // Refunded donation cannot be emailed
    refundDonation(storage, {
      action: "refund_donation",
      actorUserId: "user-admin-1",
      donationId,
      organizationId,
      requestId: crypto.randomUUID(),
    });
    const refundedAttempt = sendDonationThankYouEmailInStore(storage, {
      actorUserId: "user-admin-1",
      organizationId,
      payload: { donationId, personalNote: "" },
      requestId: crypto.randomUUID(),
    });
    expect(refundedAttempt.response.status).toBe(409);
    expect(refundedAttempt.queued).toBe(false);
  });

  it("bulk-sends pending thank-you emails while skipping missing emails, already-sent, refunded, and unknown IDs", async () => {
    const ctx = createFreshContactContext();
    const storage = toDurableObjectStorage(ctx.storage);

    const eligible1 = recordManual(storage, { buyerEmail: "one@example.test", buyerName: "One" });
    const eligible2 = recordManual(storage, { buyerEmail: "two@example.test", buyerName: "Two" });
    const noEmail = recordManual(storage, { buyerEmail: "", buyerName: "No Email" });
    const alreadySent = recordManual(storage, {
      buyerEmail: "done@example.test",
      buyerName: "Already Done",
      thankYouSent: true,
    });
    const refunded = recordManual(storage, { buyerEmail: "ref@example.test", buyerName: "Ref" });
    refundDonation(storage, {
      action: "refund_donation",
      actorUserId: "user-admin-1",
      donationId: refunded,
      organizationId,
      requestId: crypto.randomUUID(),
    });
    const missingId = crypto.randomUUID();

    const bulk = sendBulkDonationThankYouEmailsInStore(storage, {
      actorUserId: "user-admin-1",
      organizationId,
      payload: {
        donationIds: [eligible1, eligible2, noEmail, alreadySent, refunded, missingId],
      },
      requestId: crypto.randomUUID(),
    });

    expect(bulk.queuedCount).toBe(2);
    expect(bulk.response.status).toBe(200);
    const parsed = donationThankYouBulkSendResponseSchema.parse(await bulk.response.json());
    expect(parsed.queuedCount).toBe(2);
    expect(parsed.donations.map((d) => d.id).sort()).toEqual([eligible1, eligible2].sort());
    expect(parsed.donations.every((d) => d.thankYouMethod === "email")).toBe(true);
    expect(parsed.skipped).toEqual([
      { donationId: noEmail, reason: "missing_email" },
      { donationId: alreadySent, reason: "already_sent" },
      { donationId: refunded, reason: "not_paid" },
      { donationId: missingId, reason: "not_found" },
    ]);

    // Running bulk again skips the two just-emailed gifts as already_sent
    const secondRun = sendBulkDonationThankYouEmailsInStore(storage, {
      actorUserId: "user-admin-1",
      organizationId,
      payload: { donationIds: [eligible1, eligible2] },
      requestId: crypto.randomUUID(),
    });
    expect(secondRun.queuedCount).toBe(0);
    const secondParsed = donationThankYouBulkSendResponseSchema.parse(
      await secondRun.response.json(),
    );
    expect(secondParsed.skipped).toEqual([
      { donationId: eligible1, reason: "already_sent" },
      { donationId: eligible2, reason: "already_sent" },
    ]);
  });

  it("queues a thank-you email automatically when recording a manual donation with sendThankYouEmail=true", async () => {
    const ctx = createFreshContactContext();
    const storage = toDurableObjectStorage(ctx.storage);
    const donationId = recordManual(storage, {
      buyerEmail: "manual@example.test",
      buyerName: "Manual Donor",
      sendThankYouEmail: true,
    });

    const listResponse = listDonationsFromStore(storage, organizationId);
    const listJson = donationsListSchema.parse(await listResponse.json());
    const created = listJson.donations[0];
    if (!created) throw new Error("Expected donation row.");
    expect(created.id).toBe(donationId);
    expect(created.thankYouMethod).toBe("email");
    expect(created.thankYouEmailStatus).toBe("queued");
    expect(created.thankYouSentAt).toBeTruthy();
    expect(countFor(ctx.db, "SELECT COUNT(*) AS count FROM payment_notifications")).toBe(1);
  });
});
