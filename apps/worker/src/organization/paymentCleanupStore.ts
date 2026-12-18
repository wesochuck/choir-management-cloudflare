import { z } from "zod";

const requestSchema = z.object({
  organizationId: z.string().min(1).max(128),
  now: z.iso.datetime().optional(),
});

export function expireStalePaymentsInStore(
  storage: DurableObjectStorage,
  input: unknown,
): Response {
  const request = requestSchema.safeParse(input);
  if (!request.success) return Response.json({ code: "invalid_payment_cleanup" }, { status: 400 });
  const organizationId = storage.sql
    .exec<{ readonly organizationId: string }>(
      "SELECT organization_id AS organizationId FROM organization_metadata LIMIT 1",
    )
    .toArray()
    .at(0)?.organizationId;
  if (organizationId !== request.data.organizationId) {
    return Response.json({ code: "organization_identity_conflict" }, { status: 409 });
  }
  const now = request.data.now ?? new Date().toISOString();
  const cutoff = new Date(new Date(now).getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
  let expired = 0;
  storage.transactionSync(() => {
    storage.sql.exec(
      `UPDATE payment_attempts SET status = 'expired', expired_at = ?, updated_at = ?
       WHERE status = 'pending' AND resource_id IN (
         SELECT id FROM ticket_purchases
         WHERE status = 'pending' AND (
           (expires_at IS NOT NULL AND expires_at != '' AND expires_at < ?)
           OR created_at < ?
         )
       )`,
      now,
      now,
      now,
      cutoff,
    );
    storage.sql.exec(
      `UPDATE discount_code_redemptions
       SET status = 'released', released_at = ?, updated_at = ?
       WHERE status = 'pending' AND purchase_id IN (
         SELECT id FROM ticket_purchases
         WHERE status = 'pending' AND (
           (expires_at IS NOT NULL AND expires_at != '' AND expires_at < ?)
           OR created_at < ?
         )
       )`,
      now,
      now,
      now,
      cutoff,
    );
    const expiredTickets = storage.sql
      .exec<{ readonly id: string }>(
        `UPDATE ticket_purchases SET status = 'expired', expired_at = ?, updated_at = ?
         WHERE status = 'pending' AND (
           (expires_at IS NOT NULL AND expires_at != '' AND expires_at < ?)
           OR created_at < ?
         )
         RETURNING id`,
        now,
        now,
        now,
        cutoff,
      )
      .toArray().length;
    storage.sql.exec(
      `UPDATE payment_attempts SET status = 'expired', expired_at = ?, updated_at = ?
       WHERE status = 'pending' AND resource_id IN (
         SELECT id FROM donations
         WHERE status = 'pending' AND (
           (expires_at IS NOT NULL AND expires_at != '' AND expires_at < ?)
           OR created_at < ?
         )
           AND NOT EXISTS (
             SELECT 1 FROM donation_expirations expiration
             WHERE expiration.donation_id = donations.id
           )
       )`,
      now,
      now,
      now,
      cutoff,
    );
    const expiredDonations = storage.sql
      .exec<{ readonly donation_id: string }>(
        `INSERT OR IGNORE INTO donation_expirations (donation_id, stripe_event_id, expired_at)
         SELECT id, 'cleanup:' || id, ? FROM donations
         WHERE status = 'pending' AND (
           (expires_at IS NOT NULL AND expires_at != '' AND expires_at < ?)
           OR created_at < ?
         )
           AND NOT EXISTS (
             SELECT 1 FROM donation_expirations expiration
             WHERE expiration.donation_id = donations.id
           )
         RETURNING donation_id`,
        now,
        now,
        cutoff,
      )
      .toArray().length;
    const expiredDues = storage.sql
      .exec<{ readonly dues_id: string }>(
        `INSERT OR IGNORE INTO dues_expirations (dues_id, stripe_event_id, expired_at)
         SELECT id, 'cleanup:' || id, ? FROM dues
         WHERE status = 'pending' AND created_at < ?
           AND NOT EXISTS (
             SELECT 1 FROM dues_expirations expiration
             WHERE expiration.dues_id = dues.id
           )
         RETURNING dues_id`,
        now,
        cutoff,
      )
      .toArray().length;
    storage.sql.exec(
      `UPDATE payment_attempts SET status = 'expired', expired_at = ?, updated_at = ?
       WHERE status = 'pending' AND created_at < ?`,
      now,
      now,
      cutoff,
    );
    expired = expiredTickets + expiredDonations + expiredDues;
    if (expired > 0) {
      storage.sql.exec(
        `INSERT OR IGNORE INTO audit_events
          (id, actor_type, actor_id, action, target_type, target_id,
           request_id, change_summary, occurred_at)
         VALUES (?, 'system', 'scheduler', 'payment.pending_expired',
          'payment_cleanup', ?, ?, ?, ?)`,
        `payment-cleanup:${now}`,
        organizationId,
        `payment-cleanup:${now}`,
        JSON.stringify({ cutoff, expired }),
        now,
      );
    }
  });
  return Response.json({ expired });
}
