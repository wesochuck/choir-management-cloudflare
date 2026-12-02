import { identityMatches } from "./communicationStore/shared";
import { z } from "zod";

interface GiftKey {
  organizationId: string;
  purchaseId: string;
}
export function readTicketGift(storage: DurableObjectStorage, input: GiftKey) {
  if (!identityMatches(storage, input.organizationId)) return null;
  return (
    storage.sql
      .exec<{
        mode: string;
        recipientName: string;
        email: string;
        message: string;
        claimEmail: string | null;
        nonce: string | null;
        sender: string;
        title: string;
        startsAt: string;
        quantity: number;
        timezone: string;
        venue: string;
      }>(
        `SELECT gift_mode AS mode,recipient_name AS recipientName,recipient_email AS email,gift_message AS message,
       claim_email AS claimEmail, claim_nonce AS nonce,buyer_name AS sender,event_title AS title,
       event_starts_at AS startsAt,quantity,event_timezone AS timezone,
       COALESCE(NULLIF(v.name,''),e.location,'') AS venue
     FROM ticket_purchases p LEFT JOIN events e ON e.id=p.event_id LEFT JOIN venues v ON v.id=e.venue_id
     WHERE p.id=? AND p.status='paid' AND gift_mode IS NOT NULL`,
        input.purchaseId,
      )
      .toArray()
      .at(0) ?? null
  );
}

export function requestGiftClaim(
  storage: DurableObjectStorage,
  input: GiftKey & { email: string },
) {
  if (
    !identityMatches(storage, input.organizationId) ||
    !z.email().max(320).safeParse(input.email).success
  )
    return false;
  const now = Date.now();
  const nonce = crypto.randomUUID();
  // One pending verification per gift. Limit mail even if a shared link is forwarded.
  const changed = storage.sql.exec(
    `UPDATE ticket_purchases SET claim_email=?, claim_nonce=?, claim_requested_at=?
    WHERE id=? AND status='paid' AND gift_mode='share' AND recipient_email=''
    AND (claim_requested_at IS NULL OR claim_requested_at < ?)`,
    input.email.toLowerCase(),
    nonce,
    now,
    input.purchaseId,
    now - 15 * 60_000,
  );
  if (!changed.rowsWritten) return false;
  const due = new Date(now).toISOString();
  storage.sql.exec(
    "INSERT INTO scheduled_job_outbox(job_id,kind,idempotency_key,due_at,created_at) VALUES (?,'ticket_gift',?,?,?)",
    nonce,
    `gift-claim:${input.purchaseId}:${nonce}`,
    due,
    due,
  );
  return true;
}

export function confirmGiftClaim(
  storage: DurableObjectStorage,
  input: GiftKey & { nonce: string },
) {
  if (!identityMatches(storage, input.organizationId)) return false;
  return (
    storage.sql
      .exec(
        `UPDATE ticket_purchases SET recipient_email=claim_email, claim_email=NULL,claim_nonce=NULL
    WHERE id=? AND status='paid' AND gift_mode='share' AND recipient_email='' AND claim_nonce=? AND claim_requested_at>=? RETURNING id`,
        input.purchaseId,
        input.nonce,
        Date.now() - 30 * 60_000,
      )
      .toArray().length === 1
  );
}
