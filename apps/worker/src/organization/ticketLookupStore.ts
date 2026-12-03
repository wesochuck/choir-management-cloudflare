import { z } from "zod";
import { identityMatches } from "./communicationStore/shared";

const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1_000;
const IP_MAX_REQUESTS = 10;
const EMAIL_MAX_REQUESTS = 3;
const UPCOMING_BUFFER_MS = 24 * 60 * 60 * 1_000;
const MAX_MATCHING_PURCHASES = 50;
const MAX_EMAIL_ORDERS = 20;

interface PurchaseLookupRow extends Record<string, SqlStorageValue> {
  readonly bundleId: string | null;
  readonly bundleTitle: string;
  readonly giftMode: "email" | "share" | null;
  readonly recipientMatch: number;
  readonly recipientName: string;
  readonly buyerEmail: string;
  readonly buyerName: string;
  readonly eventId: string;
  readonly eventStartsAt: string;
  readonly eventTitle: string;
  readonly id: string;
  readonly includedEventsJson: string;
  readonly quantity: number;
  readonly timezone: string;
}

interface IncludedEventSummary {
  readonly id: string;
  readonly location: string;
  readonly startsAt: string;
  readonly title: string;
  readonly venueName: string;
}

export interface LookupTicketOrder {
  readonly giftMode?: "email" | "share" | null;
  readonly recipientMatch?: boolean;
  readonly recipientName?: string;
  readonly bundleTitle: string;
  readonly buyerName: string;
  readonly concertCount: number;
  readonly eventTitle: string;
  readonly id: string;
  readonly latestStartsAt: string;
  readonly nextStartsAt: string;
  readonly quantity: number;
  readonly timezone: string;
  readonly venueName: string;
}

export type TicketLookupStoreResult =
  | { readonly state: "unavailable" }
  | { readonly retryAfterSeconds: number; readonly state: "rate_limited" }
  | { readonly state: "suppressed" }
  | {
      readonly buyerEmail: string;
      readonly orders: readonly LookupTicketOrder[];
      readonly organizationName: string;
      readonly state: "ok";
    };

function consumeBucket(
  storage: DurableObjectStorage,
  bucketKey: string,
  nowMs: number,
  maxRequests: number,
): { readonly allowed: boolean; readonly retryAfterSeconds: number } {
  const existing = storage.sql
    .exec<{ readonly requestCount: number; readonly windowStartedAt: number }>(
      `SELECT window_started_at AS windowStartedAt, request_count AS requestCount
       FROM public_rate_limit_buckets WHERE bucket_key = ? LIMIT 1`,
      bucketKey,
    )
    .toArray()
    .at(0);
  if (!existing || nowMs - existing.windowStartedAt >= RATE_LIMIT_WINDOW_MS) {
    storage.sql.exec(
      `INSERT INTO public_rate_limit_buckets (bucket_key, window_started_at, request_count)
       VALUES (?, ?, 1)
       ON CONFLICT(bucket_key) DO UPDATE SET window_started_at = excluded.window_started_at, request_count = 1`,
      bucketKey,
      nowMs,
    );
    return { allowed: true, retryAfterSeconds: 0 };
  }
  if (existing.requestCount >= maxRequests) {
    const remainingMs = Math.max(1_000, RATE_LIMIT_WINDOW_MS - (nowMs - existing.windowStartedAt));
    return { allowed: false, retryAfterSeconds: Math.ceil(remainingMs / 1_000) };
  }
  storage.sql.exec(
    `UPDATE public_rate_limit_buckets SET request_count = request_count + 1 WHERE bucket_key = ?`,
    bucketKey,
  );
  return { allowed: true, retryAfterSeconds: 0 };
}

const includedEventSummarySchema = z.object({
  id: z.string(),
  location: z.string().catch(""),
  startsAt: z.string(),
  title: z.string().catch(""),
  venueName: z.string().catch(""),
});

function parseIncludedEvents(json: string): readonly IncludedEventSummary[] {
  try {
    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    const results: IncludedEventSummary[] = [];
    for (const item of parsed) {
      const checked = includedEventSummarySchema.safeParse(item);
      if (checked.success) results.push(checked.data);
    }
    return results;
  } catch {
    return [];
  }
}

function buildLookupOrder(
  row: PurchaseLookupRow,
  venueByEventId: ReadonlyMap<string, string>,
  nowMs: number,
): LookupTicketOrder | null {
  const included = parseIncludedEvents(row.includedEventsJson);
  const events: readonly IncludedEventSummary[] =
    included.length > 0
      ? included
      : [
          {
            id: row.eventId,
            location: "",
            startsAt: row.eventStartsAt,
            title: row.eventTitle,
            venueName: venueByEventId.get(row.eventId) ?? "",
          },
        ];
  const validEvents = events
    .map((event) => ({ event, time: Date.parse(event.startsAt) }))
    .filter((entry) => Number.isFinite(entry.time))
    .sort((a, b) => a.time - b.time);
  const latest = validEvents.at(-1);
  if (!latest || latest.time + UPCOMING_BUFFER_MS < nowMs) return null;
  const nextUpcoming =
    validEvents.find((entry) => entry.time + UPCOMING_BUFFER_MS >= nowMs) ?? latest;
  const venueName =
    nextUpcoming.event.venueName.trim() ||
    nextUpcoming.event.location.trim() ||
    (venueByEventId.get(nextUpcoming.event.id) ?? "");
  return {
    bundleTitle: row.bundleId ? row.bundleTitle.trim() : "",
    buyerName: row.buyerName,
    giftMode: row.giftMode,
    recipientMatch: Boolean(row.recipientMatch),
    recipientName: row.recipientName,
    concertCount: validEvents.length,
    eventTitle: row.eventTitle,
    id: row.id,
    latestStartsAt: latest.event.startsAt,
    nextStartsAt: nextUpcoming.event.startsAt,
    quantity: row.quantity,
    timezone: row.timezone,
    venueName,
  };
}

export function lookupUpcomingTicketsByEmail(
  storage: DurableObjectStorage,
  input: {
    readonly clientKey: string;
    readonly emailKey: string;
    readonly normalizedEmail: string;
    readonly nowMs: number;
    readonly organizationId: string;
  },
): TicketLookupStoreResult {
  if (!identityMatches(storage, input.organizationId)) return { state: "unavailable" };
  const organization = storage.sql
    .exec<{ readonly name: string }>(
      "SELECT name FROM organization_metadata WHERE organization_id = ? LIMIT 1",
      input.organizationId,
    )
    .toArray()
    .at(0);
  if (!organization) return { state: "unavailable" };

  storage.sql.exec(
    "DELETE FROM public_rate_limit_buckets WHERE window_started_at < ?",
    input.nowMs - RATE_LIMIT_WINDOW_MS * 2,
  );
  const ipLimit = consumeBucket(
    storage,
    `ticket_lookup:ip:${input.clientKey}`,
    input.nowMs,
    IP_MAX_REQUESTS,
  );
  if (!ipLimit.allowed) {
    return { retryAfterSeconds: ipLimit.retryAfterSeconds, state: "rate_limited" };
  }
  const emailLimit = consumeBucket(
    storage,
    `ticket_lookup:email:${input.emailKey}`,
    input.nowMs,
    EMAIL_MAX_REQUESTS,
  );
  if (!emailLimit.allowed) {
    return { state: "suppressed" };
  }

  const rows = storage.sql
    .exec<PurchaseLookupRow>(
      `SELECT id, event_id AS eventId, event_title AS eventTitle, event_starts_at AS eventStartsAt,
              event_timezone AS timezone, bundle_id AS bundleId, bundle_title AS bundleTitle,
              included_events_json AS includedEventsJson, buyer_name AS buyerName,
              buyer_email AS buyerEmail, quantity,
              gift_mode AS giftMode, recipient_name AS recipientName,
              normalized_buyer_email IS NOT ? AS recipientMatch
       FROM ticket_purchases
       WHERE (status = 'paid' AND normalized_buyer_email = ?) OR (status='paid' AND gift_mode IS NOT NULL AND recipient_email=?)
       ORDER BY created_at DESC
       LIMIT ?`,
      input.normalizedEmail,
      input.normalizedEmail,
      input.normalizedEmail,
      MAX_MATCHING_PURCHASES,
    )
    .toArray();
  if (rows.length === 0) {
    return {
      buyerEmail: input.normalizedEmail,
      orders: [],
      organizationName: organization.name,
      state: "ok",
    };
  }

  const eventIds = [...new Set(rows.map((row) => row.eventId).filter(Boolean))].slice(0, 100);
  const venueByEventId = new Map<string, string>();
  if (eventIds.length > 0) {
    const eventRows = storage.sql
      .exec<{ readonly id: string; readonly location: string; readonly venueName: string }>(
        `SELECT e.id AS id, COALESCE(v.name, '') AS venueName, COALESCE(e.location, '') AS location
         FROM events e
         LEFT JOIN venues v ON v.id = e.venue_id
         WHERE e.id IN (${eventIds.map(() => "?").join(",")})`,
        ...eventIds,
      )
      .toArray();
    for (const eventRow of eventRows) {
      venueByEventId.set(eventRow.id, eventRow.venueName.trim() || eventRow.location.trim());
    }
  }

  const upcomingOrders = rows
    .map((row) => buildLookupOrder(row, venueByEventId, input.nowMs))
    .filter((order): order is LookupTicketOrder => order !== null)
    .sort((a, b) => Date.parse(a.nextStartsAt) - Date.parse(b.nextStartsAt))
    .slice(0, MAX_EMAIL_ORDERS);

  return {
    buyerEmail: input.normalizedEmail,
    orders: upcomingOrders,
    organizationName: organization.name,
    state: "ok",
  };
}
