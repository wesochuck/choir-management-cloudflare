import type { SqlStorageValue } from "@cloudflare/workers-types";
import { futureIsoDate } from "@choir/testkit";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";

import {
  claimCheckoutReminder,
  confirmCheckoutReminderSend,
} from "./checkoutReminderDeliveryStore";
import { recordDeliveryResults, retryMessage } from "./communicationStore/messages";
import {
  DEFAULT_CONTACT_TEST_ORG_ID as ORG_ID,
  isReadQuery,
  isRowArray,
  seedOrganization,
  toSupportedValue,
  uuidFor,
} from "./contactTestkit";
import { sendBulkDonationThankYouEmailsInStore } from "./donation/thankYouEmail";
import { combineRecognitionListings, listRecognitionListings } from "./donationRecognitionStore";
import { migrateOrganization } from "./migrations";
import { claimMusicTrackImportCleanupBatchInStore } from "./music/trackImportStore/cleanup";
import {
  currentFolderRows,
  folderRowsForEvents,
  profileRows,
  selectedPerformanceRows,
} from "./musicFolderReport/queries";
import {
  finishPrivateFileReclamation,
  privateFileIsReferenced,
  abortPrivateFileReclamation,
  claimPrivateFileReclamation,
} from "./organizationStore/files";
import { completeJob } from "./organizationStore/provision";
import { recordEventReminderResult } from "./schedulingStore";
import { listPollsFromStore, managePollInStore } from "./pollStore";
import { readRsvpFollowUpJobFromStore } from "./schedulingStore";
import { manageSeatingInStore, readSingerSeatingFromStore } from "./seatingStore";
import { readStripeConnectEligibilityFromStore } from "./stripeConnectStore";
import { listStripePaymentReconciliationCandidatesInStore } from "./stripePaymentReconciliationStore";

function createRealDoSqliteContext(organizationId: string = ORG_ID): {
  readonly db: DatabaseSync;
  readonly storage: DurableObjectStorage;
} {
  const db = new DatabaseSync(":memory:");
  let depth = 0;

  const exec = <T extends Record<string, SqlStorageValue> = Record<string, SqlStorageValue>>(
    query: string,
    ...bindings: readonly unknown[]
  ) => {
    if (bindings.length > 100) {
      throw new Error(
        `Durable Object SQL permits at most 100 bindings; got ${String(bindings.length)}.`,
      );
    }
    const statement = db.prepare(query);
    const params = bindings.map(toSupportedValue);
    if (isReadQuery(query) || /\bRETURNING\b/i.test(query)) {
      const rawRows: unknown = statement.all(...params);
      const fallback: readonly T[] = [];
      const rows: T[] = isRowArray(rawRows, fallback) ? rawRows : [];
      return {
        *[Symbol.iterator]() {
          yield* rows;
        },
        one(): T {
          const first = rows[0];
          if (first === undefined) throw new Error("Expected exactly one row.");
          return first;
        },
        rowsRead: rows.length,
        rowsWritten: 0,
        toArray(): T[] {
          return rows;
        },
      };
    }
    const info = statement.run(...params);
    const empty: T[] = [];
    return {
      *[Symbol.iterator]() {
        yield* empty;
      },
      one(): T {
        throw new Error("Expected exactly one row.");
      },
      rowsRead: 0,
      rowsWritten: Number(info.changes),
      toArray(): T[] {
        return empty;
      },
    };
  };

  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- test-only structural DO storage adapter with real SQLite + rowsWritten + 100-bind check.
  const storage = {
    getAlarm() {
      return Promise.resolve(null);
    },
    setAlarm() {
      return Promise.resolve();
    },
    sql: { exec },
    transactionSync<T>(fn: () => T): T {
      if (depth > 0) return fn();
      db.exec("BEGIN");
      depth += 1;
      try {
        const result = fn();
        depth -= 1;
        db.exec("COMMIT");
        return result;
      } catch (error: unknown) {
        depth -= 1;
        try {
          db.exec("ROLLBACK");
        } catch {
          // Preserve original error
        }
        throw error;
      }
    },
  } as unknown as DurableObjectStorage;

  migrateOrganization(storage);
  seedOrganization(db, organizationId);
  return { db, storage };
}

function makeIds(count: number, offset = 1000): string[] {
  return Array.from({ length: count }, (_, idx) => uuidFor(offset + idx));
}

describe("DO SQLite 100-bind-parameter limit & R3 DO store fixes (real migrated SQLite)", () => {
  it("R2 #19: trackImportStore/cleanup handles >100 candidate file IDs without exceeding 100 SQL bindings", () => {
    const { db, storage } = createRealDoSqliteContext(ORG_ID);
    const now = "2026-06-01T12:00:00.000Z";
    const sessionId = uuidFor(1);
    const pieceId = uuidFor(2);

    db.prepare(
      `INSERT INTO music_pieces
         (id, title, composer, arranger, duration_seconds, notes, section_buckets_json,
          genres_json, track_file_ids_json, created_at, updated_at)
       VALUES (?, 'Anthem', '', '', 180, '', '[]', '[]', '{}', ?, ?)`,
    ).run(pieceId, now, now);
    db.prepare(
      `INSERT INTO music_track_import_sessions
         (id, actor_user_id, client_batch_key, manifest_digest, state, manifest_revision,
          cleanup_round, created_at, last_user_action_at, expires_at, absolute_expires_at)
       VALUES (?, 'user-1', 'batch-1', 'digest-1', 'cleanup_pending', 1, 0, ?, ?, ?, ?)`,
    ).run(sessionId, now, now, futureIsoDate({ days: 7 }), futureIsoDate({ days: 14 }));

    const fileIds = makeIds(110, 2000);
    for (let i = 0; i < fileIds.length; i += 1) {
      const fid = fileIds[i];
      if (!fid) continue;
      const itemId = uuidFor(3000 + i);
      const storageKey = `organizations/${ORG_ID}/private/${fid}`;
      db.prepare(
        `INSERT INTO private_files
           (id, storage_key, file_name, content_type, size_bytes, status, uploaded_by, request_id, created_at)
         VALUES (?, ?, 'track.mp3', 'audio/mpeg', 100, 'ready', 'user-1', ?, ?)`,
      ).run(fid, storageKey, uuidFor(4000 + i), now);
      db.prepare(
        `INSERT INTO music_track_import_items
           (id, session_id, client_file_id, file_name, size_bytes, last_modified_ms,
            sha256_hex, content_type, piece_id, part_key, status,
            current_attempt_id, current_file_id, error_code, created_at, updated_at)
         VALUES (?, ?, ?, 'track.mp3', 100, 1, 'sha', 'audio/mpeg', ?, 'S1', 'uploaded',
                 ?, ?, NULL, ?, ?)`,
      ).run(itemId, sessionId, `c-${String(i)}`, pieceId, fid, fid, now, now);
      db.prepare(
        `INSERT INTO music_track_import_file_attempts
           (id, session_id, item_id, attempt_number, storage_key, status, created_at)
         VALUES (?, ?, ?, 1, ?, 'ready', ?)`,
      ).run(fid, sessionId, itemId, storageKey, now);
    }

    const batch = claimMusicTrackImportCleanupBatchInStore(storage, {
      limit: 25,
      now,
      organizationId: ORG_ID,
      sessionId,
    });
    expect(batch.attempts).toHaveLength(25);
  });

  it("R2 #19: musicFolderReport/queries handles >100 eventIds and profileIds", () => {
    const { storage } = createRealDoSqliteContext(ORG_ID);
    const eventIds = makeIds(110, 5000);
    const profileIds = makeIds(110, 6000);

    expect(selectedPerformanceRows(storage, eventIds)).toEqual([]);
    expect(folderRowsForEvents(storage, eventIds)).toEqual([]);
    expect(profileRows(storage, profileIds)).toEqual([]);
    expect(currentFolderRows(storage, eventIds)).toEqual([]);
  });

  it("R2 #19: donation/thankYouEmail handles >100 donationIds in bulk send", async () => {
    const { storage } = createRealDoSqliteContext(ORG_ID);
    const donationIds = makeIds(110, 7000);

    const res = sendBulkDonationThankYouEmailsInStore(storage, {
      actorUserId: "user-1",
      organizationId: ORG_ID,
      payload: { donationIds },
      requestId: uuidFor(7999),
    });
    expect(res.response.status).toBe(200);
    const body: { skipped: unknown[] } = await res.response.json();
    expect(body.skipped).toHaveLength(110);
  });

  it("R2 #19: stripePaymentReconciliationStore handles >100 requestedIds", () => {
    const { storage } = createRealDoSqliteContext(ORG_ID);
    const paymentAttemptIds = makeIds(110, 8000);

    const result = listStripePaymentReconciliationCandidatesInStore(storage, {
      organizationId: ORG_ID,
      paymentAttemptIds,
    });
    expect(result.candidates).toEqual([]);
  });

  it("R2 #19: checkoutReminderDeliveryStore handles >100 profileIds in claim and confirm", () => {
    const { db, storage } = createRealDoSqliteContext(ORG_ID);
    const now = new Date().toISOString();
    const recipientId = uuidFor(9001);
    const reminderId = uuidFor(9002);
    const attemptId = uuidFor(9003);
    const resourceId = uuidFor(9004);
    const eventId = uuidFor(9005);
    const future = futureIsoDate({ days: 30 });

    db.prepare(
      `INSERT INTO events (id, title, type, starts_at, is_ticketing_enabled, ticket_capacity, created_at, updated_at)
       VALUES (?, 'Concert', 'Performance', ?, 1, 10, ?, ?)`,
    ).run(eventId, future, now, now);
    db.prepare(
      `INSERT INTO ticket_purchases
         (id, checkout_request_id, event_id, event_title, event_starts_at, event_timezone,
          buyer_name, buyer_email, quantity, unit_price_cents, fee_cents, amount_paid_cents,
          currency, provider_session_id, provider_payment_id, status, marketing_opt_in,
          created_at, updated_at)
       VALUES (?, ?, ?, 'Concert', ?, 'UTC', 'Buyer', 'buyer@example.test', 1, 1000, 0, 1000,
               'usd', 'sess-1', '', 'pending', 0, ?, ?)`,
    ).run(resourceId, uuidFor(9006), eventId, future, now, now);
    db.prepare(
      `INSERT INTO checkout_reminder_recipients
         (id, email, newest_attempt_id, opted_out)
       VALUES (?, 'buyer@example.test', ?, 0)`,
    ).run(recipientId, attemptId);
    db.prepare(
      `INSERT INTO checkout_reminders
         (id, generation, recipient_id, attempt_id, kind, resource_id, state, choices_json,
          nonce, started_at, due_at)
       VALUES (?, 1, ?, ?, 'ticket', ?, 'queued', ?, 'nonce-1', ?, ?)`,
    ).run(
      reminderId,
      recipientId,
      attemptId,
      resourceId,
      JSON.stringify({
        amountCents: 1000,
        bundleId: null,
        discountCode: null,
        email: "buyer@example.test",
        eventIds: [eventId],
        kind: "ticket",
        levelId: null,
        quantity: 1,
        resourceId,
      }),
      now,
      now,
    );
    db.prepare(
      `UPDATE checkout_reminder_settings SET enabled = 1, generation = 1 WHERE id = 1`,
    ).run();

    const profileIds = makeIds(110, 9100);
    const claimed = claimCheckoutReminder(storage, {
      externallySuppressed: false,
      id: reminderId,
      organizationId: ORG_ID,
      profileIds,
    });
    expect(claimed).not.toBeNull();

    const confirmed = confirmCheckoutReminderSend(storage, {
      externallySuppressed: false,
      id: reminderId,
      organizationId: ORG_ID,
      profileIds,
    });
    expect(confirmed).toBe(true);
  });

  it("R2 #19: schedulingStore handles >100 targeted profileIds and voiceParts", () => {
    const { db, storage } = createRealDoSqliteContext(ORG_ID);
    const now = new Date().toISOString();
    const eventId = uuidFor(10001);
    const jobId = uuidFor(10002);
    const profileIds = makeIds(110, 10100);
    const voiceParts = Array.from({ length: 110 }, (_, i) => `Part-${String(i)}`);

    db.prepare(
      `INSERT INTO events
         (id, title, type, starts_at, other_event_audience_json, created_at, updated_at)
       VALUES (?, 'Workshop', 'Other', ?, ?, ?, ?)`,
    ).run(
      eventId,
      futureIsoDate({ days: 14 }),
      JSON.stringify({ profileIds, type: "targeted", voiceParts }),
      now,
      now,
    );
    db.prepare(
      `INSERT INTO scheduled_job_outbox
         (job_id, kind, idempotency_key, due_at, created_at)
       VALUES (?, 'rsvp_follow_up', ?, ?, ?)`,
    ).run(jobId, `rsvp_follow_up:${eventId}`, now, now);

    const response = readRsvpFollowUpJobFromStore(storage, ORG_ID, jobId);
    expect(response.status).toBe(200);
  });

  it("R2 #19: donationRecognitionStore handles >100 listing IDs in list and combine", () => {
    const { db, storage } = createRealDoSqliteContext(ORG_ID);
    const now = new Date().toISOString();
    const listingIds = makeIds(110, 11000);

    const insertListing = db.prepare(
      `INSERT INTO donation_recognition_listings
         (id, donor_group_key, display_name, status, publication_id, revision, created_at, updated_at)
       VALUES (?, ?, 'Donor', 'awaiting_next_program', NULL, 1, ?, ?)`,
    );
    for (const id of listingIds) {
      insertListing.run(id, `group:${id}`, now, now);
    }

    const listed = listRecognitionListings(storage, {
      organizationId: ORG_ID,
      status: "awaiting_next_program",
    });
    expect(listed.status).toBe(200);

    const combined = combineRecognitionListings(storage, {
      actorUserId: "user-1",
      mutation: {
        listingIds: listingIds.slice(0, 50),
        requestId: uuidFor(11999),
      },
      organizationId: ORG_ID,
    });
    expect(combined.status).toBe(200);
  });

  it("R2 #19: seatingStore handles >100 assigned profileIds in manageSeating and readSingerSeating", async () => {
    const { db, storage } = createRealDoSqliteContext(ORG_ID);
    const now = new Date().toISOString();
    const eventId = uuidFor(12001);
    const chartId = uuidFor(12002);
    const profileIds = makeIds(110, 12100);

    db.prepare(
      `INSERT INTO events (id, title, type, starts_at, created_at, updated_at)
       VALUES (?, 'Big Gala', 'Performance', ?, ?, ?)`,
    ).run(eventId, futureIsoDate({ days: 21 }), now, now);

    const insertProfile = db.prepare(
      `INSERT INTO profiles (id, display_name, voice_part, global_status, created_at, updated_at)
       VALUES (?, ?, 'Soprano 1', 'Active', ?, ?)`,
    );
    const insertRoster = db.prepare(
      `INSERT INTO event_rosters (event_id, profile_id, rsvp, created_at, updated_at)
       VALUES (?, ?, 'Yes', ?, ?)`,
    );
    const assignments: Record<string, string> = {};
    for (let i = 0; i < profileIds.length; i += 1) {
      const pid = profileIds[i];
      if (!pid) continue;
      insertProfile.run(pid, `Singer ${String(i)}`, now, now);
      insertRoster.run(eventId, pid, now, now);
      assignments[`0-${String(i)}`] = pid;
    }

    const createRes = await manageSeatingInStore(
      storage,
      new Request("https://organization.internal/internal/seating/manage", {
        body: JSON.stringify({
          action: "create_chart",
          actorUserId: "user-1",
          chart: {
            assignments,
            formationId: "columns-standard",
            id: chartId,
            name: "Main Chart",
            rowCounts: [110],
            sectionSuggestions: {},
            sortOrder: 0,
            venueId: null,
          },
          eventId,
          organizationId: ORG_ID,
          requestId: uuidFor(12999),
        }),
        method: "POST",
      }),
    );
    expect(createRes.status).toBe(200);

    const singerRes = readSingerSeatingFromStore(storage, {
      chartId,
      eventId,
      organizationId: ORG_ID,
      profileId: profileIds[0] ?? null,
    });
    expect(singerRes.status).toBe(200);
    const singerBody: { profiles: unknown[] } = await singerRes.json();
    expect(singerBody.profiles).toHaveLength(110);
  });

  it("R2 #19: pollStore handles >100 polls in listPollsFromStore and 100 optionIds in submit_poll_response", async () => {
    const { db, storage } = createRealDoSqliteContext(ORG_ID);
    const now = new Date().toISOString();
    const pollIds = makeIds(110, 13000);
    const optionIds = makeIds(100, 13500);
    const profileId = uuidFor(13990);

    const insertPoll = db.prepare(
      `INSERT INTO polls (id, title, description, multiple_choice, expires_at, archived_at, created_by, created_at, updated_at)
       VALUES (?, 'Poll', '', 1, ?, '', 'user-1', ?, ?)`,
    );
    const insertOption = db.prepare(
      `INSERT INTO poll_options (id, poll_id, label, sort_order) VALUES (?, ?, ?, ?)`,
    );
    for (const pid of pollIds) {
      insertPoll.run(pid, futureIsoDate({ days: 10 }), now, now);
    }
    const targetPollId = pollIds[0];
    if (!targetPollId) throw new Error("Expected poll id");
    for (let i = 0; i < optionIds.length; i += 1) {
      const oid = optionIds[i];
      if (!oid) continue;
      insertOption.run(oid, targetPollId, `Option ${String(i)}`, i);
    }

    const listed = listPollsFromStore(storage, ORG_ID);
    expect(listed.status).toBe(200);
    const listedBody: unknown[] = await listed.json();
    expect(listedBody).toHaveLength(110);

    // 100 optionIds + pollId would be 101 bind params without json_each
    const submitRes = await managePollInStore(
      storage,
      new Request("https://organization.internal/internal/polls/manage", {
        body: JSON.stringify({
          action: "submit_poll_response",
          actorUserId: "user-1",
          organizationId: ORG_ID,
          pollId: targetPollId,
          requestId: uuidFor(13999),
          response: {
            optionIds,
            profileId,
            profileName: "Voter",
          },
        }),
        method: "POST",
      }),
    );
    expect(submitRes.status).toBe(200);
  });

  it("R2 #21 & R3: communicationStore/messages clears stale provider_* columns on retry and skips side effects when rowsWritten === 0", async () => {
    const { db, storage } = createRealDoSqliteContext(ORG_ID);
    const now = "2026-06-01T12:00:00.000Z";
    const messageId = uuidFor(14001);
    const failedDeliveryId = uuidFor(14002);
    const alreadySentDeliveryId = uuidFor(14003);
    const contactId = uuidFor(14004);
    const contactId2 = uuidFor(14008);
    const jobId = uuidFor(14005);

    db.prepare(
      `INSERT INTO contacts (id, display_name, email, normalized_email, source, created_at, updated_at)
       VALUES (?, 'Contact One', 'c1@example.test', 'c1@example.test', 'manual', ?, ?),
              (?, 'Contact Two', 'c2@example.test', 'c2@example.test', 'manual', ?, ?)`,
    ).run(contactId, now, now, contactId2, now, now);

    db.prepare(
      `INSERT INTO communication_messages
         (id, channel, status, subject, content_markdown, audience_json, reach_json, created_by, created_at, updated_at)
       VALUES (?, 'Email', 'Failed', 'Subject', 'Body', ?, ?, 'user-1', ?, ?)`,
    ).run(
      messageId,
      JSON.stringify({
        eventId: null,
        globalStatuses: ["Active"],
        profileIds: [],
        rsvp: "All",
        targetAudiences: ["Members"],
        voiceParts: [],
      }),
      JSON.stringify({ both: 0, email: 1, sms: 0, total: 1, unreachable: 0 }),
      now,
      now,
    );

    db.prepare(
      `INSERT INTO communication_deliveries
         (id, message_id, profile_id, recipient_name, channel, destination, status,
          failure_detail, provider_message_id, provider_status, provider_event_id,
          provider_event_at, provider_reason, provider_smtp_status_code,
          provider_smtp_enhanced_status_code, created_at, updated_at)
       VALUES (?, ?, ?, 'Contact One', 'email', 'c1@example.test', 'failed',
               'SMTP error', 'pm-stale', 'bounced', 'evt-stale', ?, '550 Unknown', '550', '5.1.1', ?, ?)`,
    ).run(failedDeliveryId, messageId, contactId, now, now, now);

    const retryRes = await retryMessage(
      storage,
      {
        action: "retry",
        actorUserId: "user-1",
        jobId: uuidFor(14006),
        messageId,
        organizationId: ORG_ID,
        requestId: uuidFor(14007),
      },
      "2026-06-01T12:05:00.000Z",
    );
    expect(retryRes.status).toBe(200);

    const retriedRow = db
      .prepare(
        `SELECT status, failure_detail AS failureDetail, provider_message_id AS providerMessageId,
                provider_status AS providerStatus, provider_event_id AS providerEventId,
                provider_event_at AS providerEventAt, provider_reason AS providerReason,
                provider_smtp_status_code AS smtpCode,
                provider_smtp_enhanced_status_code AS smtpEnhancedCode
         FROM communication_deliveries WHERE id = ?`,
      )
      .get(failedDeliveryId);
    expect(retriedRow).toEqual({
      failureDetail: "",
      providerEventAt: null,
      providerEventId: null,
      providerMessageId: null,
      providerReason: "",
      providerStatus: null,
      smtpCode: "",
      smtpEnhancedCode: "",
      status: "queued",
    });

    // R3: recordDeliveryResults when delivery is already 'sent' (rowsWritten === 0)
    db.prepare(
      `INSERT INTO communication_deliveries
         (id, message_id, profile_id, recipient_name, channel, destination, status,
          recipient_subject_json, created_at, updated_at)
       VALUES (?, ?, ?, 'Contact Two', 'email', 'c2@example.test', 'sent', ?, ?, ?)`,
    ).run(
      alreadySentDeliveryId,
      messageId,
      contactId2,
      JSON.stringify({ contactId: contactId2, kind: "contact" }),
      now,
      now,
    );
    db.prepare(
      `INSERT INTO scheduled_job_outbox (job_id, kind, idempotency_key, due_at, created_at)
       VALUES (?, 'communication_delivery', ?, ?, ?)`,
    ).run(jobId, `communication:${messageId}:replay`, now, now);

    const recRes = recordDeliveryResults(
      storage,
      {
        action: "delivery-result",
        jobId,
        organizationId: ORG_ID,
        results: [
          {
            deliveryId: alreadySentDeliveryId,
            failureDetail: "",
            providerMessageId: "pm-replay",
            status: "sent",
          },
        ],
      },
      "2026-06-01T12:06:00.000Z",
    );
    expect(recRes.status).toBe(200);

    // No preference row or email_activity row should have been written when rowsWritten === 0
    const prefCount = db
      .prepare(
        "SELECT COUNT(*) AS count FROM contact_communication_preferences WHERE contact_id = ?",
      )
      .get(contactId2);
    expect(prefCount).toEqual({ count: 0 });
    const activityCount = db
      .prepare("SELECT COUNT(*) AS count FROM email_activity WHERE source_id = ?")
      .get(alreadySentDeliveryId);
    expect(activityCount).toEqual({ count: 0 });
  });

  it("R3: stripeConnectStore propagates SQL errors instead of swallowing them in countQuery", () => {
    const { db, storage } = createRealDoSqliteContext(ORG_ID);
    const now = "2026-06-01T12:00:00.000Z";

    db.prepare(
      `INSERT INTO stripe_connect_accounts
         (organization_id, account_id, details_submitted, charges_enabled, payouts_enabled,
          requirements_due_json, created_at, updated_at)
       VALUES (?, 'acct_123456', 1, 1, 1, '[]', ?, ?)`,
    ).run(ORG_ID, now, now);

    db.exec("DROP TABLE ticket_purchases");

    expect(() => readStripeConnectEligibilityFromStore(storage, ORG_ID)).toThrow();
  });

  it("R3: organizationStore/files preserves original uploaded_by across reclamation claim and abort", async () => {
    const { db, storage } = createRealDoSqliteContext(ORG_ID);
    const now = "2026-06-01T12:00:00.000Z";
    const fileId = uuidFor(15001);
    const storageKey = `organizations/${ORG_ID}/private/${fileId}`;
    const originalUploader = "user-original-uploader";
    const reclaimingAdmin = "user-reclaiming-admin";
    const reclaimRequestId = uuidFor(15002);

    db.prepare(
      `INSERT INTO private_files
         (id, storage_key, file_name, content_type, size_bytes, status, uploaded_by, request_id, created_at, ready_at)
       VALUES (?, ?, 'photo.png', 'image/png', 123, 'ready', ?, ?, ?, ?)`,
    ).run(fileId, storageKey, originalUploader, uuidFor(15003), now, now);

    const claimRes = await claimPrivateFileReclamation(
      storage,
      new Request("https://organization.internal/internal/files/reclaim/claim", {
        body: JSON.stringify({
          actorUserId: reclaimingAdmin,
          fileId,
          organizationId: ORG_ID,
          requestId: reclaimRequestId,
          websiteEditorOnly: false,
        }),
        method: "POST",
      }),
    );
    expect(claimRes.status).toBe(200);

    const duringClaim = db
      .prepare("SELECT status, uploaded_by AS uploadedBy FROM private_files WHERE id = ?")
      .get(fileId);
    expect(duringClaim).toEqual({ status: "pending", uploadedBy: originalUploader });

    const abortRes = await abortPrivateFileReclamation(
      storage,
      new Request("https://organization.internal/internal/files/reclaim/abort", {
        body: JSON.stringify({
          actorUserId: reclaimingAdmin,
          fileId,
          organizationId: ORG_ID,
          requestId: reclaimRequestId,
          storageKey,
        }),
        method: "POST",
      }),
    );
    expect(abortRes.status).toBe(200);

    const afterAbort = db
      .prepare("SELECT status, uploaded_by AS uploadedBy FROM private_files WHERE id = ?")
      .get(fileId);
    expect(afterAbort).toEqual({ status: "ready", uploadedBy: originalUploader });
  });
});

it("protects the active organization logo until replaced", () => {
  const { db, storage } = createRealDoSqliteContext();
  const file = uuidFor(333);
  db.prepare("UPDATE organization_metadata SET logo_file_id=?").run(file);
  expect(privateFileIsReferenced(storage, file)).toBe(true);
  db.prepare("UPDATE organization_metadata SET logo_file_id=NULL").run();
  expect(privateFileIsReferenced(storage, file)).toBe(false);
});

it.each(["claimed", "completed"] as const)(
  "keeps reminder completion atomic and safe from late dead letters (%s)",
  async (status) => {
    const { db, storage } = createRealDoSqliteContext();
    const event = uuidFor(334),
      jobId = uuidFor(335),
      idempotencyKey = "event-reminder:" + ORG_ID + ":" + event,
      now = new Date().toISOString();
    db.prepare(
      "INSERT INTO events(id,title,type,starts_at,created_at,updated_at,reminder_sent_at) VALUES (?,'Test','Rehearsal',?,?,?,?)",
    ).run(event, now, now, now, status === "claimed" ? null : now);
    db.prepare(
      "INSERT INTO scheduled_job_outbox(job_id,kind,idempotency_key,due_at,created_at) VALUES (?,'event_reminder',?,?,?)",
    ).run(jobId, idempotencyKey, now, now);
    db.prepare(
      "INSERT INTO job_ledger(idempotency_key,job_id,kind,status,attempt,claimed_at) VALUES (?,?,'event_reminder',?,2,?)",
    ).run(idempotencyKey, jobId, status, now);
    const input = { jobId, idempotencyKey, attempt: 2 };
    if (status === "claimed") {
      recordEventReminderResult(storage, {
        ...input,
        attempt: 1,
        status: "failed",
        organizationId: ORG_ID,
      });
      expect(db.prepare("SELECT status FROM job_ledger").get()).toMatchObject({
        status: "claimed",
      });
      recordEventReminderResult(storage, {
        ...input,
        attempt: 1,
        status: "terminal",
        organizationId: ORG_ID,
      });
      expect(db.prepare("SELECT status FROM job_ledger").get()).toMatchObject({
        status: "failed",
      });
      db.prepare("UPDATE job_ledger SET status = 'claimed' WHERE idempotency_key = ?").run(
        idempotencyKey,
      );
      await completeJob(
        storage,
        new Request("https://organization.internal", {
          method: "POST",
          body: JSON.stringify({ ...input, completedAt: now }),
        }),
      );
      expect(db.prepare("SELECT reminder_sent_at FROM events").get()).toMatchObject({
        reminder_sent_at: now,
      });
    }
    for (const result of ["terminal", "failed", "terminal"])
      recordEventReminderResult(storage, { ...input, status: result, organizationId: ORG_ID });
    expect(db.prepare("SELECT status FROM job_ledger").get()).toMatchObject({
      status: "completed",
    });
    expect(db.prepare("SELECT reminder_sent_at FROM events").get()).toMatchObject({
      reminder_sent_at: now,
    });
  },
);

it("resumes a pending reclamation but never a pending upload", async () => {
  const { db, storage } = createRealDoSqliteContext();
  const fileId = crypto.randomUUID(),
    storageKey = "organizations/" + ORG_ID + "/private/" + fileId,
    now = new Date().toISOString();
  const input = {
    organizationId: ORG_ID,
    fileId,
    actorUserId: "admin",
    requestId: crypto.randomUUID(),
  };
  const request = (body: unknown) =>
    new Request("https://organization.internal", { method: "POST", body: JSON.stringify(body) });
  db.prepare(
    "INSERT INTO private_files (id,storage_key,file_name,content_type,size_bytes,status,uploaded_by,request_id,created_at) VALUES (?,?,'x.png','image/png',10,'pending','admin',?,?)",
  ).run(fileId, storageKey, input.requestId, now);
  expect((await claimPrivateFileReclamation(storage, request(input))).status).toBe(409);
  db.prepare("UPDATE private_files SET ready_at=?").run(now);
  const replay = await claimPrivateFileReclamation(
    storage,
    request({ ...input, requestId: crypto.randomUUID() }),
  );
  expect(replay.status).toBe(200);
  expect(await replay.json()).toMatchObject({ requestId: input.requestId, storageKey });
  expect(
    (await finishPrivateFileReclamation(storage, request({ ...input, storageKey }))).status,
  ).toBe(200);
  expect(db.prepare("SELECT count(*) AS n FROM private_files").get()).toEqual({ n: 0 });
});
it("clears expired orphan claims when cleanup finds no file", async () => {
  const { db, storage } = createRealDoSqliteContext();
  const fileId = crypto.randomUUID();
  db.prepare(
    "INSERT INTO sponsor_upload_claims(file_id,checkout_request_id,level_id,size_bytes,created_at,expires_at) VALUES (?,?,'gold',1,?,?)",
  ).run(fileId, crypto.randomUUID(), "2020-01-01", "2020-01-02");
  await claimPrivateFileReclamation(
    storage,
    new Request("https://organization.internal", {
      method: "POST",
      body: JSON.stringify({
        organizationId: ORG_ID,
        fileId,
        actorUserId: "system_cleanup",
        requestId: crypto.randomUUID(),
      }),
    }),
  );
  expect(db.prepare("SELECT count(*) AS n FROM sponsor_upload_claims").get()).toEqual({ n: 0 });
});
