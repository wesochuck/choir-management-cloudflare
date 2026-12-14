import {
  doorAccessOrderSchema,
  doorAccessPerformanceSchema,
  type DoorAccessOrder,
  type DoorAccessPerformance,
  type TicketScanResult,
} from "@choir/contracts";
import { doorAccessExpiresAtSeconds, doorAccessSlug } from "@choir/domain";
import { z } from "zod";
import type { DurableObjectStorage, SqlStorageValue } from "@cloudflare/workers-types";

import { validateTicketNumber, validateTicketScanResult } from "./ticketingStore/scanning";

interface IdentityMetadataRow {
  readonly [column: string]: SqlStorageValue;
  readonly name: string;
  readonly organizationId: string;
  readonly timezone: string;
}

interface DoorAccessEventRow {
  readonly [column: string]: SqlStorageValue;
  readonly doorsOpenTime: string;
  readonly id: string;
  readonly isArchived: number;
  readonly isCanceled: number;
  readonly isTicketingEnabled: number;
  readonly location: string;
  readonly startsAt: string;
  readonly ticketCapacity: number | null;
  readonly title: string;
  readonly type: string;
  readonly venueName: string;
}

export interface DoorAccessLinkRow {
  readonly [column: string]: SqlStorageValue;
  readonly eventId: string;
  readonly expiresAt: number;
  readonly issuedAt: number;
  readonly nonce: string;
  readonly revokedAt: string | null;
  readonly shareSlug: string;
  readonly updatedAt: string;
}

interface RedactedDoorOrderRow {
  readonly [column: string]: SqlStorageValue;
  readonly bundleId: string | null;
  readonly bundleTitle: string;
  readonly buyerName: string;
  readonly createdAt: string;
  readonly giftMode: string | null;
  readonly id: string;
  readonly quantity: number;
  readonly recipientName: string;
  readonly refundRequested: number;
  readonly status: string;
}

function readOrganizationMetadata(
  storage: DurableObjectStorage,
  organizationId: string,
): IdentityMetadataRow | null {
  const row = storage.sql
    .exec<IdentityMetadataRow>(
      "SELECT organization_id AS organizationId, name, timezone FROM organization_metadata LIMIT 1",
    )
    .toArray()
    .at(0);
  return row?.organizationId === organizationId ? row : null;
}

function readEligiblePerformance(
  storage: DurableObjectStorage,
  eventId: string,
): DoorAccessEventRow | null {
  const row = storage.sql
    .exec<DoorAccessEventRow>(
      `SELECT e.id, e.title, e.type, e.starts_at AS startsAt,
         COALESCE(e.doors_open_time, '') AS doorsOpenTime,
         COALESCE(e.location, '') AS location,
         COALESCE(v.name, '') AS venueName,
         e.ticket_capacity AS ticketCapacity,
         e.is_archived AS isArchived,
         e.is_canceled AS isCanceled,
         e.is_ticketing_enabled AS isTicketingEnabled
       FROM events e
       LEFT JOIN venues v ON v.id = e.venue_id
       WHERE e.id = ? LIMIT 1`,
      eventId,
    )
    .toArray()
    .at(0);
  if (
    row?.type !== "Performance" ||
    row.isTicketingEnabled !== 1 ||
    row.isArchived === 1 ||
    row.isCanceled === 1
  ) {
    return null;
  }
  return row;
}

function readDoorLinkRow(storage: DurableObjectStorage, eventId: string): DoorAccessLinkRow | null {
  return (
    storage.sql
      .exec<DoorAccessLinkRow>(
        `SELECT event_id AS eventId, nonce, share_slug AS shareSlug,
           issued_at AS issuedAt, expires_at AS expiresAt,
           revoked_at AS revokedAt, updated_at AS updatedAt
         FROM ticket_door_access_links
         WHERE event_id = ? LIMIT 1`,
        eventId,
      )
      .toArray()
      .at(0) ?? null
  );
}

function verifyActiveDoorLink(
  storage: DurableObjectStorage,
  input: {
    readonly eventId: string;
    readonly nonce: string;
    readonly nowSeconds: number;
    readonly organizationId: string;
  },
): {
  readonly event: DoorAccessEventRow;
  readonly link: DoorAccessLinkRow;
  readonly metadata: IdentityMetadataRow;
} | null {
  const metadata = readOrganizationMetadata(storage, input.organizationId);
  if (!metadata) return null;
  const link = readDoorLinkRow(storage, input.eventId);
  if (
    link?.revokedAt !== null ||
    link.nonce !== input.nonce ||
    link.expiresAt <= input.nowSeconds
  ) {
    return null;
  }
  const event = readEligiblePerformance(storage, link.eventId);
  if (!event) return null;
  return { event, link, metadata };
}

function toDoorAccessOrder(row: RedactedDoorOrderRow): DoorAccessOrder {
  const giftMode = row.giftMode === "email" || row.giftMode === "share" ? row.giftMode : undefined;
  const recipientName = row.recipientName.trim() || undefined;
  return doorAccessOrderSchema.parse({
    bundleId: row.bundleId,
    bundleTitle: row.bundleTitle,
    buyerName: row.buyerName,
    createdAt: row.createdAt,
    ...(giftMode ? { giftMode } : {}),
    id: row.id,
    quantity: row.quantity,
    ...(recipientName ? { recipientName } : {}),
    refundRequested: row.refundRequested === 1,
    status: row.status,
  });
}

function toDoorAccessPerformance(
  event: DoorAccessEventRow,
  metadata: IdentityMetadataRow,
): DoorAccessPerformance {
  return doorAccessPerformanceSchema.parse({
    doorsOpenTime: event.doorsOpenTime,
    id: event.id,
    location: event.location,
    organizationName: metadata.name,
    startsAt: event.startsAt,
    ticketCapacity: event.ticketCapacity,
    timezone: metadata.timezone,
    title: event.title,
    venueName: event.venueName,
  });
}

export function readDoorAccessLinkStatusInStore(
  storage: DurableObjectStorage,
  input: { readonly eventId: string; readonly organizationId: string },
):
  | { readonly ok: false; readonly code: string; readonly status: 404 }
  | {
      readonly ok: true;
      readonly link: DoorAccessLinkRow | null;
      readonly nowSeconds: number;
    } {
  if (
    !readOrganizationMetadata(storage, input.organizationId) ||
    !z.uuid().safeParse(input.eventId).success
  ) {
    return { code: "ticket_event_not_found", ok: false, status: 404 };
  }
  const event = readEligiblePerformance(storage, input.eventId);
  if (!event) {
    return { code: "ticket_event_not_found", ok: false, status: 404 };
  }
  return {
    link: readDoorLinkRow(storage, input.eventId),
    nowSeconds: Math.floor(Date.now() / 1_000),
    ok: true,
  };
}

export function ensureDoorAccessLinkInStore(
  storage: DurableObjectStorage,
  input: {
    readonly actorUserId: string;
    readonly digest: string;
    readonly eventId: string;
    readonly nonce: string;
    readonly organizationId: string;
    readonly requestId: string;
    readonly rotate: boolean;
  },
):
  | { readonly ok: false; readonly code: string; readonly status: 404 | 409 }
  | { readonly ok: true; readonly link: DoorAccessLinkRow } {
  if (
    !readOrganizationMetadata(storage, input.organizationId) ||
    !z.uuid().safeParse(input.eventId).success
  ) {
    return { code: "ticket_event_not_found", ok: false, status: 404 };
  }
  const event = readEligiblePerformance(storage, input.eventId);
  if (!event) {
    return { code: "ticket_event_not_found", ok: false, status: 404 };
  }
  const nowSeconds = Math.floor(Date.now() / 1_000);
  const existing = readDoorLinkRow(storage, input.eventId);
  if (existing && !input.rotate && existing.revokedAt === null && existing.expiresAt > nowSeconds) {
    return { link: existing, ok: true };
  }
  let expiresAt: number;
  try {
    expiresAt = doorAccessExpiresAtSeconds(event.startsAt);
  } catch {
    return { code: "door_access_window_closed", ok: false, status: 409 };
  }
  if (expiresAt <= nowSeconds) {
    return { code: "door_access_window_closed", ok: false, status: 409 };
  }
  const updatedAt = new Date(nowSeconds * 1_000).toISOString();
  const shareSlug = existing?.shareSlug ?? doorAccessSlug(event.title);
  const action = existing ? "ticket.door_access.rotated" : "ticket.door_access.created";
  const link: DoorAccessLinkRow = {
    eventId: input.eventId,
    expiresAt,
    issuedAt: nowSeconds,
    nonce: input.nonce,
    revokedAt: null,
    shareSlug,
    updatedAt,
  };
  storage.transactionSync(() => {
    storage.sql.exec(
      `INSERT INTO ticket_door_access_links
        (event_id, nonce, share_slug, share_code_digest, issued_at, expires_at, revoked_at, created_by, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)
       ON CONFLICT(event_id) DO UPDATE SET
         nonce = excluded.nonce,
         share_slug = COALESCE(ticket_door_access_links.share_slug, excluded.share_slug),
         share_code_digest = excluded.share_code_digest,
         issued_at = excluded.issued_at,
         expires_at = excluded.expires_at,
         revoked_at = NULL,
         created_by = excluded.created_by,
         updated_at = excluded.updated_at`,
      link.eventId,
      link.nonce,
      link.shareSlug,
      input.digest,
      link.issuedAt,
      link.expiresAt,
      input.actorUserId,
      link.updatedAt,
    );
    storage.sql.exec(
      `INSERT INTO audit_events
        (id, actor_type, actor_id, action, target_type, target_id,
         request_id, change_summary, occurred_at)
       VALUES (?, 'organization_member', ?, ?, 'event', ?, ?, ?, ?)`,
      `ticket-door-access:${input.requestId}`,
      input.actorUserId,
      action,
      input.eventId,
      input.requestId,
      JSON.stringify({
        expiresAt: new Date(expiresAt * 1_000).toISOString(),
        rotate: input.rotate,
      }),
      updatedAt,
    );
  });
  return { link, ok: true };
}

export function revokeDoorAccessLinkInStore(
  storage: DurableObjectStorage,
  input: {
    readonly actorUserId: string;
    readonly eventId: string;
    readonly organizationId: string;
    readonly requestId: string;
  },
):
  | { readonly ok: false; readonly code: string; readonly status: 404 }
  | { readonly ok: true; readonly link: DoorAccessLinkRow | null } {
  if (
    !readOrganizationMetadata(storage, input.organizationId) ||
    !z.uuid().safeParse(input.eventId).success
  ) {
    return { code: "ticket_event_not_found", ok: false, status: 404 };
  }
  const event = readEligiblePerformance(storage, input.eventId);
  if (!event) {
    return { code: "ticket_event_not_found", ok: false, status: 404 };
  }
  const existing = readDoorLinkRow(storage, input.eventId);
  if (!existing) {
    return { link: null, ok: true };
  }
  if (existing.revokedAt !== null) {
    return { link: existing, ok: true };
  }
  const revokedAt = new Date().toISOString();
  storage.transactionSync(() => {
    storage.sql.exec(
      `UPDATE ticket_door_access_links
       SET revoked_at = ?, share_code_digest = NULL, updated_at = ?
       WHERE event_id = ?`,
      revokedAt,
      revokedAt,
      input.eventId,
    );
    storage.sql.exec(
      `INSERT INTO audit_events
        (id, actor_type, actor_id, action, target_type, target_id,
         request_id, change_summary, occurred_at)
       VALUES (?, 'organization_member', ?, 'ticket.door_access.revoked', 'event', ?, ?, ?, ?)`,
      `ticket-door-access-revoke:${input.requestId}`,
      input.actorUserId,
      input.eventId,
      input.requestId,
      JSON.stringify({ revokedAt }),
      revokedAt,
    );
  });
  return {
    link: { ...existing, revokedAt, updatedAt: revokedAt },
    ok: true,
  };
}

export function redeemDoorAccessShareInStore(
  storage: DurableObjectStorage,
  input: {
    readonly digest: string;
    readonly organizationId: string;
    readonly slug: string;
  },
): DoorAccessLinkRow | null {
  if (!readOrganizationMetadata(storage, input.organizationId)) return null;
  const nowSeconds = Math.floor(Date.now() / 1_000);
  const link =
    storage.sql
      .exec<DoorAccessLinkRow>(
        `SELECT l.event_id AS eventId, l.nonce, l.share_slug AS shareSlug,
           l.issued_at AS issuedAt, l.expires_at AS expiresAt,
           l.revoked_at AS revokedAt, l.updated_at AS updatedAt
         FROM ticket_door_access_links l
         JOIN events e ON e.id = l.event_id
         WHERE l.share_code_digest = ?
           AND l.share_slug = ?
           AND l.revoked_at IS NULL
           AND l.expires_at > ?
           AND e.type = 'Performance'
           AND e.is_ticketing_enabled = 1
           AND e.is_archived = 0
           AND e.is_canceled = 0
         LIMIT 1`,
        input.digest,
        input.slug,
        nowSeconds,
      )
      .toArray()
      .at(0) ?? null;
  return link;
}

export function readDoorAccessSnapshotInStore(
  storage: DurableObjectStorage,
  input: {
    readonly eventId: string;
    readonly nonce: string;
    readonly organizationId: string;
  },
): {
  readonly expiresAt: string;
  readonly orders: readonly DoorAccessOrder[];
  readonly performance: DoorAccessPerformance;
} | null {
  const verified = verifyActiveDoorLink(storage, {
    ...input,
    nowSeconds: Math.floor(Date.now() / 1_000),
  });
  if (!verified) return null;
  // Defense-in-depth redaction: omit buyer_email, recipient_email, and all cent/payment columns at SQL level.
  const rows = storage.sql
    .exec<RedactedDoorOrderRow>(
      `SELECT id, bundle_id AS bundleId, COALESCE(bundle_title, '') AS bundleTitle,
         buyer_name AS buyerName, gift_mode AS giftMode,
         COALESCE(recipient_name, '') AS recipientName,
         quantity, status, created_at AS createdAt,
         EXISTS (SELECT 1 FROM payment_attempts pa
           WHERE pa.payment_type IN ('ticket', 'bundle')
             AND pa.resource_id = ticket_purchases.id
             AND pa.refund_requested_at IS NOT NULL) AS refundRequested
       FROM ticket_purchases
       WHERE (bundle_id IS NULL AND event_id = ?)
          OR id IN (SELECT purchase_id FROM ticket_bundle_allocations WHERE event_id = ?)
       ORDER BY created_at DESC, id DESC
       LIMIT 2000`,
      verified.event.id,
      verified.event.id,
    )
    .toArray();
  return {
    expiresAt: new Date(verified.link.expiresAt * 1_000).toISOString(),
    orders: rows.map(toDoorAccessOrder),
    performance: toDoorAccessPerformance(verified.event, verified.metadata),
  };
}

export function readDoorAccessWillCallInStore(
  storage: DurableObjectStorage,
  input: {
    readonly eventId: string;
    readonly nonce: string;
    readonly organizationId: string;
  },
): {
  readonly eventId: string;
  readonly eventTitle: string;
  readonly rows: readonly {
    readonly bundleId: string | null;
    readonly buyerName: string;
    readonly id: string;
    readonly quantity: number;
    readonly recipientName?: string | undefined;
    readonly status: "expired" | "paid" | "pending" | "refunded";
  }[];
  readonly timezone: string;
} | null {
  const verified = verifyActiveDoorLink(storage, {
    ...input,
    nowSeconds: Math.floor(Date.now() / 1_000),
  });
  if (!verified) return null;
  const rows = storage.sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly bundleId: string | null;
      readonly buyerName: string;
      readonly id: string;
      readonly quantity: number;
      readonly recipientName: string;
      readonly status: "expired" | "paid" | "pending" | "refunded";
    }>(
      `SELECT id, bundle_id AS bundleId, buyer_name AS buyerName,
         COALESCE(recipient_name, '') AS recipientName, quantity, status
       FROM ticket_purchases
       WHERE status = 'paid'
         AND ((bundle_id IS NULL AND event_id = ?)
           OR id IN (SELECT purchase_id FROM ticket_bundle_allocations WHERE event_id = ?))
       ORDER BY created_at, id
       LIMIT 10000`,
      verified.event.id,
      verified.event.id,
    )
    .toArray();
  return {
    eventId: verified.event.id,
    eventTitle: verified.event.title,
    rows: rows.map((row) => ({
      bundleId: row.bundleId,
      buyerName: row.buyerName,
      id: row.id,
      quantity: row.quantity,
      ...(row.recipientName.trim() ? { recipientName: row.recipientName.trim() } : {}),
      status: row.status,
    })),
    timezone: verified.metadata.timezone,
  };
}

export function validateDoorAccessTicketScanInStore(
  storage: DurableObjectStorage,
  input:
    | {
        readonly eventId: string;
        readonly nonce: string;
        readonly organizationId: string;
        readonly purchaseId: string;
        readonly requestId: string;
        readonly scanNonce: string;
      }
    | {
        readonly eventId: string;
        readonly nonce: string;
        readonly organizationId: string;
        readonly requestId: string;
        readonly ticketNumber: string;
      },
):
  | { readonly ok: false; readonly code: "invalid_link" }
  | { readonly ok: true; readonly result: TicketScanResult } {
  const verified = verifyActiveDoorLink(storage, {
    eventId: input.eventId,
    nonce: input.nonce,
    nowSeconds: Math.floor(Date.now() / 1_000),
    organizationId: input.organizationId,
  });
  if (!verified) {
    return { code: "invalid_link", ok: false };
  }
  const actorUserId = `door:${verified.event.id}`;
  if ("ticketNumber" in input) {
    const result = validateTicketNumber(
      storage,
      {
        actorUserId,
        eventId: verified.event.id,
        organizationId: input.organizationId,
        requestId: input.requestId,
        ticketNumber: input.ticketNumber,
      },
      "door_access",
    );
    return { ok: true, result };
  }
  const result = validateTicketScanResult(
    storage,
    {
      action: "validate_ticket_scan",
      actorUserId,
      eventId: verified.event.id,
      organizationId: input.organizationId,
      purchaseId: input.purchaseId,
      requestId: input.requestId,
      scanNonce: input.scanNonce,
    },
    "door_access",
  );
  return { ok: true, result };
}
