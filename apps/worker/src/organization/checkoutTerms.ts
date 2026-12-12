import { z } from "zod";

// Stripe requires at least 30 minutes remaining when it receives the request.
// Keep the local hold and Stripe expiry anchored to the same reservation on every retry.
export function checkoutExpiresAt(createdAt: string): number {
  return Math.floor(Date.parse(createdAt) / 1000) + 31 * 60;
}

export const completedCheckoutSchema = z.object({
  amountTotalCents: z.number().int().positive(),
  currency: z.literal("usd"),
  providerPaymentId: z.string().trim().min(1).max(256),
});

export function checkoutMatches(
  operation: z.infer<typeof completedCheckoutSchema> & { readonly providerSessionId: string },
  sessionId: string,
  expectedCents: number,
  currency = "usd",
): boolean {
  return (
    operation.currency === currency.toLowerCase() &&
    operation.amountTotalCents === expectedCents &&
    (sessionId === operation.providerSessionId || sessionId.startsWith("pending_"))
  );
}

export function checkoutMismatch(): Response {
  return Response.json({ code: "stripe_checkout_mismatch" }, { status: 409 });
}
