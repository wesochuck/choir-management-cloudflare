import { issueSignedLink } from "./signedLinks";

export async function ticketGiftLink(
  secret: string,
  origin: string,
  organizationId: string,
  purchaseId: string,
  startsAt: string,
  claimNonce?: string,
) {
  const issuedAt = Math.floor(Date.now() / 1000);
  const token = await issueSignedLink(secret, {
    algorithm: "HS256",
    version: 1,
    issuedAt,
    expiresAt: claimNonce
      ? issuedAt + 1800
      : Math.max(issuedAt + 86400 * 7, Math.floor(Date.parse(startsAt) / 1000) + 86400),
    organizationId,
    resourceId: purchaseId,
    nonce: claimNonce ?? crypto.randomUUID(),
    purpose: claimNonce ? "ticket_gift_claim" : "ticket_gift",
  });
  return `${origin}/tickets/order/success#${claimNonce ? "claim" : "gift"}=${encodeURIComponent(token)}`;
}
