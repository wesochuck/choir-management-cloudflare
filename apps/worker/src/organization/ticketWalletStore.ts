import { identityMatches } from "./communicationStore/shared";

interface PassKey {
  organizationId: string;
  purchaseId: string;
  eventId: string;
}

export function claimTicketWalletPass(
  storage: DurableObjectStorage,
  { organizationId, purchaseId, eventId }: PassKey,
) {
  const organization = storage.sql
    .exec<{ name: string }>(
      "SELECT name FROM organization_metadata WHERE organization_id = ?",
      organizationId,
    )
    .toArray()[0];
  const paid = storage.sql
    .exec("SELECT 1 FROM ticket_purchases WHERE id = ? AND status = 'paid'", purchaseId)
    .toArray()[0];
  if (!organization || !paid) return { state: "unavailable" } as const;
  const now = Date.now();
  const leaseUntil = now + 60_000;
  const claimed = storage.sql
    .exec(
      `INSERT INTO ticket_event_wallet_passes (purchase_id, event_id, retry_after) VALUES (?, ?, ?)
     ON CONFLICT (purchase_id, event_id) DO UPDATE SET retry_after = ?
     WHERE share_url IS NULL AND retry_after <= ? RETURNING purchase_id`,
      purchaseId,
      eventId,
      leaseUntil,
      leaseUntil,
      now,
    )
    .toArray()[0];
  if (!claimed) {
    const pass = storage.sql
      .exec<{ shareUrl: string | null }>(
        `SELECT share_url AS shareUrl FROM ticket_event_wallet_passes
         WHERE purchase_id = ? AND event_id = ?`,
        purchaseId,
        eventId,
      )
      .one();
    return pass.shareUrl
      ? ({ state: "ready", shareUrl: pass.shareUrl } as const)
      : ({ state: "unavailable" } as const);
  }
  const details = storage.sql
    .exec<{ id: string; details: string }>(
      `SELECT id, substr(public_details,1,2049) AS details FROM events
     WHERE type='Performance' AND id = ?`,
      eventId,
    )
    .toArray();
  return { state: "claimed", organizationName: organization.name, details } as const;
}

export function finishTicketWalletPass(
  storage: DurableObjectStorage,
  input: PassKey & ({ shareUrl: string } | { retryAfter: number }),
) {
  if (!identityMatches(storage, input.organizationId)) throw new Error("Organization mismatch");
  const updated = storage.sql
    .exec(
      `UPDATE ticket_event_wallet_passes SET share_url = ?, retry_after = ?
       WHERE purchase_id = ? AND event_id = ? AND share_url IS NULL
         AND EXISTS (SELECT 1 FROM ticket_purchases WHERE id = ? AND status = 'paid')
       RETURNING purchase_id`,
      "shareUrl" in input ? input.shareUrl : null,
      "retryAfter" in input ? input.retryAfter : null,
      input.purchaseId,
      input.eventId,
      input.purchaseId,
    )
    .toArray();
  return updated.length === 1;
}
