import {
  donationPublicationCloseMutationSchema,
  donationPublicationSchema,
  donationPaymentMethodSchema,
  donationTributeTypeSchema,
  recognitionListingSchema,
  recognitionListingsCombineMutationSchema,
  recognitionListingsIncludeMutationSchema,
  recognitionListingSplitMutationSchema,
  recognitionListingStatusSchema,
  recognitionListingUpdateMutationSchema,
  type DonationPublication,
  type RecognitionListing,
  type RecognitionListingGift,
  type RecognitionListingStatus,
} from "@choir/contracts";
import { resolveCombinedGivingLevel, resolveProgramRecognitionWindow } from "@choir/domain";
import type { z } from "zod";
import { storedDonationSettings } from "./donationSettingsStore";

function identity(storage: DurableObjectStorage, organizationId: string): boolean {
  return (
    storage.sql
      .exec<{ organizationId: string }>(
        "SELECT organization_id AS organizationId FROM organization_metadata LIMIT 1",
      )
      .one().organizationId === organizationId
  );
}

function audit(
  storage: DurableObjectStorage,
  input: { actorUserId: string; requestId: string },
  action: string,
  targetId: string,
  summary: unknown,
): void {
  storage.sql.exec(
    `INSERT INTO audit_events(id,actor_type,actor_id,action,target_type,target_id,request_id,change_summary,occurred_at)
     VALUES(?,'organization_member',?,?,'donation_recognition',?,?,?,?)`,
    `${action}:${input.requestId}`,
    input.actorUserId,
    action,
    targetId,
    input.requestId,
    JSON.stringify(summary),
    new Date().toISOString(),
  );
}

function donorGroupKey(patronId: string | null, buyerEmail: string, donationId: string): string {
  if (patronId) return `patron:${patronId}`;
  const normalized = buyerEmail.trim().toLowerCase();
  if (normalized) return `email:${normalized}`;
  return `donation:${donationId}`;
}

function currentPublicationRow(storage: DurableObjectStorage): DonationPublication | null {
  const row = storage.sql
    .exec<{ json: string }>(
      `SELECT json_object('id',id,'name',name,'recognitionDate',recognition_date,'artworkDate',artwork_date,'timezone',timezone,'revision',revision,'closedAt',closed_at) AS json
       FROM donation_publications WHERE current = 1 LIMIT 1`,
    )
    .toArray()[0];
  return row ? donationPublicationSchema.parse(JSON.parse(row.json)) : null;
}

function nonEmpty(value: string | null | undefined, fallback: string): string {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : fallback;
}

function isGiftEligibleForRecognition(
  storage: DurableObjectStorage,
  donation: {
    readonly id: string;
    readonly status: string;
    readonly anonymous: number;
    readonly recognitionOptIn: number | null;
    readonly selectedLevelId: string | null;
  },
): boolean {
  if (donation.status !== "paid" || donation.anonymous === 1 || donation.recognitionOptIn !== 1) {
    return false;
  }
  const existingLink = storage.sql
    .exec<{ readonly listingId: string }>(
      "SELECT listing_id AS listingId FROM donation_recognition_listing_gifts WHERE donation_id = ? LIMIT 1",
      donation.id,
    )
    .toArray()[0];
  if (existingLink) return false;
  if (!donation.selectedLevelId) return true;
  const level = storedDonationSettings(storage).levels.find(
    (l) => l.id === donation.selectedLevelId,
  );
  return level?.eligibleForProgramRecognition !== false;
}

/**
 * Enqueue a paid, opted-in, eligible donation into the program recognition lifecycle.
 * Safe to call inside an existing `storage.transactionSync` block. Idempotent per donationId.
 */
export function enqueuePaidGiftForRecognition(
  storage: DurableObjectStorage,
  donationId: string,
  qualifiedAtIso: string,
): void {
  const donation = storage.sql
    .exec<{
      readonly id: string;
      readonly status: string;
      readonly anonymous: number;
      readonly recognitionOptIn: number | null;
      readonly recognitionDisplayName: string | null;
      readonly buyerName: string;
      readonly buyerEmail: string;
      readonly patronId: string | null;
      readonly selectedLevelId: string | null;
    }>(
      `SELECT id, status, anonymous, recognition_opt_in AS recognitionOptIn,
              recognition_display_name AS recognitionDisplayName,
              buyer_name AS buyerName, buyer_email AS buyerEmail,
              patron_id AS patronId, selected_level_id AS selectedLevelId
       FROM donations WHERE id = ? LIMIT 1`,
      donationId,
    )
    .toArray()[0];

  if (!donation || !isGiftEligibleForRecognition(storage, donation)) return;

  const currentPub = currentPublicationRow(storage);
  const qualifiedAtMs = Date.parse(qualifiedAtIso);
  const window = resolveProgramRecognitionWindow(
    currentPub,
    Number.isFinite(qualifiedAtMs) ? qualifiedAtMs : Date.now(),
  );

  const targetStatus: RecognitionListingStatus =
    window.acceptsImmediateRecognition && window.publication
      ? "in_review"
      : "awaiting_next_program";
  const targetPublicationId =
    targetStatus === "in_review" && window.publication ? window.publication.id : null;

  const groupKey = donorGroupKey(donation.patronId, donation.buyerEmail, donation.id);
  const now = new Date().toISOString();

  const existingListing = storage.sql
    .exec<{ readonly id: string }>(
      `SELECT id FROM donation_recognition_listings
       WHERE donor_group_key = ? AND status = ? AND publication_id IS ?
       LIMIT 1`,
      groupKey,
      targetStatus,
      targetPublicationId,
    )
    .toArray()[0];

  if (existingListing) {
    storage.sql.exec(
      `INSERT INTO donation_recognition_listing_gifts (donation_id, listing_id, added_at)
       VALUES (?, ?, ?)`,
      donation.id,
      existingListing.id,
      now,
    );
    storage.sql.exec(
      `UPDATE donation_recognition_listings
       SET updated_at = ?, revision = revision + 1
       WHERE id = ?`,
      now,
      existingListing.id,
    );
    return;
  }

  const listingId = crypto.randomUUID();
  const displayName = nonEmpty(donation.recognitionDisplayName, donation.buyerName);
  storage.sql.exec(
    `INSERT INTO donation_recognition_listings
       (id, donor_group_key, display_name, status, publication_id, revision, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
    listingId,
    groupKey,
    displayName,
    targetStatus,
    targetPublicationId,
    now,
    now,
  );
  storage.sql.exec(
    `INSERT INTO donation_recognition_listing_gifts (donation_id, listing_id, added_at)
     VALUES (?, ?, ?)`,
    donation.id,
    listingId,
    now,
  );
}

/**
 * Unlink a refunded donation from any non-included recognition listing.
 * Removes the listing if no gifts remain.
 */
export function unlinkRefundedGiftFromRecognition(
  storage: DurableObjectStorage,
  donationId: string,
): void {
  const link = storage.sql
    .exec<{ readonly listingId: string; readonly status: string }>(
      `SELECT g.listing_id AS listingId, l.status
       FROM donation_recognition_listing_gifts g
       JOIN donation_recognition_listings l ON l.id = g.listing_id
       WHERE g.donation_id = ? LIMIT 1`,
      donationId,
    )
    .toArray()[0];
  if (!link || link.status === "included") return;

  storage.sql.exec(
    "DELETE FROM donation_recognition_listing_gifts WHERE donation_id = ?",
    donationId,
  );
  const remaining = storage.sql
    .exec<{ readonly count: number }>(
      "SELECT COUNT(*) AS count FROM donation_recognition_listing_gifts WHERE listing_id = ?",
      link.listingId,
    )
    .one().count;
  if (remaining === 0) {
    storage.sql.exec("DELETE FROM donation_recognition_listings WHERE id = ?", link.listingId);
  } else {
    storage.sql.exec(
      "UPDATE donation_recognition_listings SET updated_at = ?, revision = revision + 1 WHERE id = ?",
      new Date().toISOString(),
      link.listingId,
    );
  }
}

/**
 * Move all `awaiting_next_program` listings into `in_review` for a newly opened publication,
 * merging with any existing `in_review` listing for the same donor_group_key.
 * Call inside `saveDonationPublication`'s transactionSync.
 */
export function pullAwaitingListingsIntoPublication(
  storage: DurableObjectStorage,
  publicationId: string,
  now: string,
): void {
  const awaiting = storage.sql
    .exec<{ readonly id: string; readonly donorGroupKey: string }>(
      `SELECT id, donor_group_key AS donorGroupKey
       FROM donation_recognition_listings
       WHERE status = 'awaiting_next_program'`,
    )
    .toArray();

  for (const item of awaiting) {
    const existingTarget = storage.sql
      .exec<{ readonly id: string }>(
        `SELECT id FROM donation_recognition_listings
         WHERE donor_group_key = ? AND status = 'in_review' AND publication_id = ?
         LIMIT 1`,
        item.donorGroupKey,
        publicationId,
      )
      .toArray()[0];

    if (existingTarget) {
      storage.sql.exec(
        "UPDATE donation_recognition_listing_gifts SET listing_id = ? WHERE listing_id = ?",
        existingTarget.id,
        item.id,
      );
      storage.sql.exec("DELETE FROM donation_recognition_listings WHERE id = ?", item.id);
      storage.sql.exec(
        "UPDATE donation_recognition_listings SET updated_at = ?, revision = revision + 1 WHERE id = ?",
        now,
        existingTarget.id,
      );
    } else {
      storage.sql.exec(
        `UPDATE donation_recognition_listings
         SET status = 'in_review', publication_id = ?, updated_at = ?, revision = revision + 1
         WHERE id = ?`,
        publicationId,
        now,
        item.id,
      );
    }
  }
}

export function closeDonationPublication(
  storage: DurableObjectStorage,
  input: {
    organizationId: string;
    actorUserId: string;
    mutation: z.infer<typeof donationPublicationCloseMutationSchema>;
  },
): Response {
  if (!identity(storage, input.organizationId)) {
    return Response.json({ code: "organization_not_found" }, { status: 404 });
  }
  const m = donationPublicationCloseMutationSchema.parse(input.mutation);
  return storage.transactionSync(() => {
    if (
      storage.sql
        .exec(
          "SELECT id FROM audit_events WHERE id = ? LIMIT 1",
          `donation.publication_closed:${m.requestId}`,
        )
        .toArray().length
    ) {
      return Response.json({ success: true, current: currentPublicationRow(storage) });
    }
    const existing = storage.sql
      .exec<{ readonly revision: number; readonly closedAt: string | null }>(
        "SELECT revision, closed_at AS closedAt FROM donation_publications WHERE id = ?",
        m.id,
      )
      .toArray()[0];
    if (!existing) {
      return Response.json({ code: "publication_not_found" }, { status: 404 });
    }
    if (existing.revision !== m.expectedRevision) {
      return Response.json({ code: "publication_revision_conflict" }, { status: 409 });
    }
    const now = new Date().toISOString();
    storage.sql.exec(
      "UPDATE donation_publications SET closed_at = COALESCE(closed_at, ?), revision = revision + 1 WHERE id = ?",
      now,
      m.id,
    );
    audit(storage, { ...input, requestId: m.requestId }, "donation.publication_closed", m.id, {
      closedAt: existing.closedAt ?? now,
      revision: existing.revision + 1,
    });
    return Response.json({ success: true, current: currentPublicationRow(storage) });
  });
}

interface ListingRow {
  readonly [column: string]: SqlStorageValue;
  readonly id: string;
  readonly displayName: string;
  readonly status: string;
  readonly publicationId: string | null;
  readonly publicationName: string | null;
  readonly revision: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly includedAt: string | null;
}

interface ListingGiftRow {
  readonly [column: string]: SqlStorageValue;
  readonly listingId: string;
  readonly donationId: string;
  readonly amountCents: number;
  readonly buyerName: string;
  readonly buyerEmail: string;
  readonly createdAt: string;
  readonly paymentMethod: string;
  readonly selectedLevelName: string | null;
  readonly tributeType: string;
  readonly tributeName: string;
}

function countListingsByStatus(
  storage: DurableObjectStorage,
  status: RecognitionListingStatus,
  publicationId?: string,
): number {
  if (publicationId && status !== "awaiting_next_program") {
    return storage.sql
      .exec<{ readonly count: number }>(
        "SELECT COUNT(*) AS count FROM donation_recognition_listings WHERE status = ? AND publication_id = ?",
        status,
        publicationId,
      )
      .one().count;
  }
  return storage.sql
    .exec<{ readonly count: number }>(
      "SELECT COUNT(*) AS count FROM donation_recognition_listings WHERE status = ?",
      status,
    )
    .one().count;
}

function hydrateGiftsByListing(
  storage: DurableObjectStorage,
  listingIds: readonly string[],
): Map<string, RecognitionListingGift[]> {
  const giftsByListing = new Map<string, RecognitionListingGift[]>();
  if (listingIds.length === 0) return giftsByListing;
  const placeholders = listingIds.map(() => "?").join(",");
  const giftRows = storage.sql
    .exec<ListingGiftRow>(
      `SELECT g.listing_id AS listingId, d.id AS donationId,
              d.amount_cents AS amountCents, d.buyer_name AS buyerName,
              d.buyer_email AS buyerEmail, d.created_at AS createdAt,
              COALESCE(d.payment_method, 'stripe') AS paymentMethod,
              d.selected_level_name AS selectedLevelName,
              d.tribute_type AS tributeType, d.tribute_name AS tributeName
       FROM donation_recognition_listing_gifts g
       JOIN donations d ON d.id = g.donation_id
       WHERE g.listing_id IN (${placeholders})
       ORDER BY d.created_at ASC, d.id ASC`,
      ...listingIds,
    )
    .toArray();
  for (const g of giftRows) {
    const list = giftsByListing.get(g.listingId) ?? [];
    const pm = donationPaymentMethodSchema.safeParse(g.paymentMethod);
    const tt = donationTributeTypeSchema.safeParse(g.tributeType);
    list.push({
      amountCents: g.amountCents,
      buyerEmail: g.buyerEmail,
      buyerName: g.buyerName,
      createdAt: g.createdAt,
      donationId: g.donationId,
      paymentMethod: pm.success ? pm.data : "stripe",
      selectedLevelName: g.selectedLevelName ?? null,
      tributeName: g.tributeName,
      tributeType: tt.success ? tt.data : "none",
    });
    giftsByListing.set(g.listingId, list);
  }
  return giftsByListing;
}

export function listRecognitionListings(
  storage: DurableObjectStorage,
  input: {
    organizationId: string;
    status?: RecognitionListingStatus | undefined;
    publicationId?: string | undefined;
  },
): Response {
  if (!identity(storage, input.organizationId)) {
    return Response.json({ code: "organization_not_found" }, { status: 404 });
  }

  const settings = storedDonationSettings(storage);
  const currentPub = currentPublicationRow(storage);
  const publications = storage.sql
    .exec<{ json: string }>(
      `SELECT json_object('id',id,'name',name,'recognitionDate',recognition_date,'artworkDate',artwork_date,'timezone',timezone,'revision',revision,'closedAt',closed_at) AS json
       FROM donation_publications ORDER BY current DESC, id DESC LIMIT 100`,
    )
    .toArray()
    .map((r) => donationPublicationSchema.parse(JSON.parse(r.json)));

  const awaitingCount = countListingsByStatus(storage, "awaiting_next_program");
  const inReviewCount = countListingsByStatus(storage, "in_review", input.publicationId);
  const includedCount = countListingsByStatus(storage, "included", input.publicationId);

  const whereParts: string[] = [];
  const params: SqlStorageValue[] = [];
  if (input.status) {
    whereParts.push("l.status = ?");
    params.push(input.status);
  }
  if (input.publicationId && input.status !== "awaiting_next_program") {
    whereParts.push("l.publication_id = ?");
    params.push(input.publicationId);
  }
  const whereClause = whereParts.length > 0 ? `WHERE ${whereParts.join(" AND ")}` : "";

  const rows = storage.sql
    .exec<ListingRow>(
      `SELECT l.id, l.display_name AS displayName, l.status,
              l.publication_id AS publicationId, p.name AS publicationName,
              l.revision, l.created_at AS createdAt, l.updated_at AS updatedAt,
              l.included_at AS includedAt
       FROM donation_recognition_listings l
       LEFT JOIN donation_publications p ON p.id = l.publication_id
       ${whereClause}
       ORDER BY l.display_name COLLATE NOCASE ASC, l.id ASC
       LIMIT 500`,
      ...params,
    )
    .toArray();

  const giftsByListing = hydrateGiftsByListing(
    storage,
    rows.map((r) => r.id),
  );

  const listings: RecognitionListing[] = [];
  for (const row of rows) {
    const gifts = giftsByListing.get(row.id) ?? [];
    if (gifts.length === 0) continue;
    const totalAmountCents = gifts.reduce((sum, g) => sum + g.amountCents, 0);
    const fallbackLevelName = gifts.find((g) => g.selectedLevelName)?.selectedLevelName ?? null;
    const givingLevelName = resolveCombinedGivingLevel(
      totalAmountCents,
      settings.levels,
      fallbackLevelName,
    );
    const parsedStatus = recognitionListingStatusSchema.parse(row.status);
    listings.push(
      recognitionListingSchema.parse({
        createdAt: row.createdAt,
        displayName: row.displayName,
        giftCount: gifts.length,
        gifts,
        givingLevelName,
        id: row.id,
        includedAt: row.includedAt ?? null,
        publicationId: row.publicationId ?? null,
        publicationName: row.publicationName ?? null,
        revision: row.revision,
        status: parsedStatus,
        totalAmountCents,
        updatedAt: row.updatedAt,
      }),
    );
  }

  return Response.json({
    awaitingCount,
    currentPublication: currentPub,
    includedCount,
    inReviewCount,
    listings,
    publications,
  });
}

export function updateRecognitionListing(
  storage: DurableObjectStorage,
  input: {
    organizationId: string;
    actorUserId: string;
    mutation: z.infer<typeof recognitionListingUpdateMutationSchema>;
  },
): Response {
  if (!identity(storage, input.organizationId)) {
    return Response.json({ code: "organization_not_found" }, { status: 404 });
  }
  const m = recognitionListingUpdateMutationSchema.parse(input.mutation);
  return storage.transactionSync(() => {
    if (
      storage.sql
        .exec(
          "SELECT id FROM audit_events WHERE id = ? LIMIT 1",
          `donation.recognition_updated:${m.requestId}`,
        )
        .toArray().length
    ) {
      return Response.json({ success: true });
    }
    const existing = storage.sql
      .exec<{ readonly revision: number; readonly status: string }>(
        "SELECT revision, status FROM donation_recognition_listings WHERE id = ?",
        m.listingId,
      )
      .toArray()[0];
    if (!existing) {
      return Response.json({ code: "recognition_listing_not_found" }, { status: 404 });
    }
    if (existing.revision !== m.expectedRevision) {
      return Response.json({ code: "recognition_revision_conflict" }, { status: 409 });
    }
    const now = new Date().toISOString();
    storage.sql.exec(
      "UPDATE donation_recognition_listings SET display_name = ?, updated_at = ?, revision = revision + 1 WHERE id = ?",
      m.displayName,
      now,
      m.listingId,
    );
    audit(
      storage,
      { ...input, requestId: m.requestId },
      "donation.recognition_updated",
      m.listingId,
      {
        displayName: m.displayName,
      },
    );
    return Response.json({ success: true });
  });
}

export function combineRecognitionListings(
  storage: DurableObjectStorage,
  input: {
    organizationId: string;
    actorUserId: string;
    mutation: z.infer<typeof recognitionListingsCombineMutationSchema>;
  },
): Response {
  if (!identity(storage, input.organizationId)) {
    return Response.json({ code: "organization_not_found" }, { status: 404 });
  }
  const m = recognitionListingsCombineMutationSchema.parse(input.mutation);
  const uniqueIds = [...new Set(m.listingIds)];
  if (uniqueIds.length < 2) {
    return Response.json(
      { code: "validation_failed", message: "Select at least two listings to combine." },
      { status: 400 },
    );
  }
  return storage.transactionSync(() => {
    if (
      storage.sql
        .exec(
          "SELECT id FROM audit_events WHERE id = ? LIMIT 1",
          `donation.recognition_combined:${m.requestId}`,
        )
        .toArray().length
    ) {
      return Response.json({ success: true, listingId: uniqueIds[0] });
    }
    const placeholders = uniqueIds.map(() => "?").join(",");
    const rows = storage.sql
      .exec<{
        readonly id: string;
        readonly status: string;
        readonly publicationId: string | null;
        readonly displayName: string;
      }>(
        `SELECT id, status, publication_id AS publicationId, display_name AS displayName
         FROM donation_recognition_listings WHERE id IN (${placeholders})`,
        ...uniqueIds,
      )
      .toArray();
    if (rows.length !== uniqueIds.length) {
      return Response.json({ code: "recognition_listing_not_found" }, { status: 404 });
    }
    const primary = rows.find((r) => r.id === uniqueIds[0]);
    if (!primary) {
      return Response.json({ code: "recognition_listing_not_found" }, { status: 404 });
    }
    if (primary.status === "included") {
      return Response.json({ code: "recognition_already_included" }, { status: 409 });
    }
    const mismatch = rows.some(
      (r) => r.status !== primary.status || r.publicationId !== primary.publicationId,
    );
    if (mismatch) {
      return Response.json(
        {
          code: "recognition_combine_mismatch",
          message: "Listings must share the same status and program.",
        },
        { status: 409 },
      );
    }
    const absorbedIds = uniqueIds.slice(1);
    const now = new Date().toISOString();
    for (const absorbedId of absorbedIds) {
      storage.sql.exec(
        "UPDATE donation_recognition_listing_gifts SET listing_id = ? WHERE listing_id = ?",
        primary.id,
        absorbedId,
      );
      storage.sql.exec("DELETE FROM donation_recognition_listings WHERE id = ?", absorbedId);
    }
    const finalName = nonEmpty(m.displayName, primary.displayName);
    storage.sql.exec(
      "UPDATE donation_recognition_listings SET display_name = ?, updated_at = ?, revision = revision + 1 WHERE id = ?",
      finalName,
      now,
      primary.id,
    );
    audit(
      storage,
      { ...input, requestId: m.requestId },
      "donation.recognition_combined",
      primary.id,
      {
        absorbedIds,
        displayName: finalName,
      },
    );
    return Response.json({ success: true, listingId: primary.id });
  });
}

export function splitRecognitionListing(
  storage: DurableObjectStorage,
  input: {
    organizationId: string;
    actorUserId: string;
    mutation: z.infer<typeof recognitionListingSplitMutationSchema>;
  },
): Response {
  if (!identity(storage, input.organizationId)) {
    return Response.json({ code: "organization_not_found" }, { status: 404 });
  }
  const m = recognitionListingSplitMutationSchema.parse(input.mutation);
  return storage.transactionSync(() => {
    if (
      storage.sql
        .exec(
          "SELECT id FROM audit_events WHERE id = ? LIMIT 1",
          `donation.recognition_split:${m.requestId}`,
        )
        .toArray().length
    ) {
      return Response.json({ success: true });
    }
    const listing = storage.sql
      .exec<{
        readonly id: string;
        readonly status: string;
        readonly publicationId: string | null;
        readonly revision: number;
      }>(
        "SELECT id, status, publication_id AS publicationId, revision FROM donation_recognition_listings WHERE id = ?",
        m.listingId,
      )
      .toArray()[0];
    if (!listing) {
      return Response.json({ code: "recognition_listing_not_found" }, { status: 404 });
    }
    if (listing.status === "included") {
      return Response.json({ code: "recognition_already_included" }, { status: 409 });
    }
    if (listing.revision !== m.expectedRevision) {
      return Response.json({ code: "recognition_revision_conflict" }, { status: 409 });
    }
    const giftCount = storage.sql
      .exec<{ readonly count: number }>(
        "SELECT COUNT(*) AS count FROM donation_recognition_listing_gifts WHERE listing_id = ?",
        m.listingId,
      )
      .one().count;
    if (giftCount < 2) {
      return Response.json(
        { code: "recognition_cannot_split_single", message: "Listing has only one gift." },
        { status: 409 },
      );
    }
    const gift = storage.sql
      .exec<{ readonly buyerName: string; readonly recognitionDisplayName: string | null }>(
        `SELECT d.buyer_name AS buyerName, d.recognition_display_name AS recognitionDisplayName
         FROM donation_recognition_listing_gifts g
         JOIN donations d ON d.id = g.donation_id
         WHERE g.listing_id = ? AND g.donation_id = ? LIMIT 1`,
        m.listingId,
        m.donationId,
      )
      .toArray()[0];
    if (!gift) {
      return Response.json({ code: "donation_not_found" }, { status: 404 });
    }
    const now = new Date().toISOString();
    const newListingId = crypto.randomUUID();
    storage.sql.exec(
      `INSERT INTO donation_recognition_listings
         (id, donor_group_key, display_name, status, publication_id, revision, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
      newListingId,
      `split:${m.donationId}`,
      nonEmpty(gift.recognitionDisplayName, gift.buyerName),
      listing.status,
      listing.publicationId,
      now,
      now,
    );
    storage.sql.exec(
      "UPDATE donation_recognition_listing_gifts SET listing_id = ? WHERE donation_id = ?",
      newListingId,
      m.donationId,
    );
    storage.sql.exec(
      "UPDATE donation_recognition_listings SET updated_at = ?, revision = revision + 1 WHERE id = ?",
      now,
      m.listingId,
    );
    audit(
      storage,
      { ...input, requestId: m.requestId },
      "donation.recognition_split",
      m.listingId,
      {
        donationId: m.donationId,
        newListingId,
      },
    );
    return Response.json({ success: true, newListingId });
  });
}

export function markRecognitionListingsIncluded(
  storage: DurableObjectStorage,
  input: {
    organizationId: string;
    actorUserId: string;
    mutation: z.infer<typeof recognitionListingsIncludeMutationSchema>;
  },
): Response {
  if (!identity(storage, input.organizationId)) {
    return Response.json({ code: "organization_not_found" }, { status: 404 });
  }
  const m = recognitionListingsIncludeMutationSchema.parse(input.mutation);
  const uniqueIds = [...new Set(m.listingIds)];
  return storage.transactionSync(() => {
    if (
      storage.sql
        .exec(
          "SELECT id FROM audit_events WHERE id = ? LIMIT 1",
          `donation.recognition_included:${m.requestId}`,
        )
        .toArray().length
    ) {
      return Response.json({ success: true, includedCount: uniqueIds.length });
    }
    const pubExists = storage.sql
      .exec("SELECT id FROM donation_publications WHERE id = ? LIMIT 1", m.publicationId)
      .toArray().length;
    if (!pubExists) {
      return Response.json({ code: "publication_not_found" }, { status: 404 });
    }
    const now = new Date().toISOString();
    let updatedCount = 0;
    for (const listingId of uniqueIds) {
      const listing = storage.sql
        .exec<{ readonly id: string; readonly status: string }>(
          "SELECT id, status FROM donation_recognition_listings WHERE id = ? LIMIT 1",
          listingId,
        )
        .toArray()[0];
      if (!listing) continue;
      if (listing.status === "included") continue;
      storage.sql.exec(
        `UPDATE donation_recognition_listings
         SET status = 'included', publication_id = ?, included_at = ?, included_by = ?,
             updated_at = ?, revision = revision + 1
         WHERE id = ?`,
        m.publicationId,
        now,
        input.actorUserId,
        now,
        listingId,
      );
      // Mirror inclusion on donation_publication_inclusions for each linked gift.
      const giftRows = storage.sql
        .exec<{ readonly donationId: string; readonly artworkFileId: string | null }>(
          `SELECT d.id AS donationId, d.artwork_file_id AS artworkFileId
           FROM donation_recognition_listing_gifts g
           JOIN donations d ON d.id = g.donation_id
           WHERE g.listing_id = ?`,
          listingId,
        )
        .toArray();
      for (const gift of giftRows) {
        const oldInc = storage.sql
          .exec<{ readonly revision: number }>(
            "SELECT revision FROM donation_publication_inclusions WHERE donation_id = ? LIMIT 1",
            gift.donationId,
          )
          .toArray()[0];
        storage.sql.exec(
          `INSERT INTO donation_publication_inclusions
             (donation_id, publication_id, revision, artwork_file_id, recorded_at, actor_id)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(donation_id) DO UPDATE SET
             publication_id = excluded.publication_id,
             revision = excluded.revision,
             artwork_file_id = excluded.artwork_file_id,
             recorded_at = excluded.recorded_at,
             actor_id = excluded.actor_id`,
          gift.donationId,
          m.publicationId,
          (oldInc?.revision ?? 0) + 1,
          gift.artworkFileId,
          now,
          input.actorUserId,
        );
      }
      updatedCount += 1;
    }
    audit(
      storage,
      { ...input, requestId: m.requestId },
      "donation.recognition_included",
      m.publicationId,
      { listingIds: uniqueIds, includedCount: updatedCount },
    );
    return Response.json({ success: true, includedCount: updatedCount });
  });
}
