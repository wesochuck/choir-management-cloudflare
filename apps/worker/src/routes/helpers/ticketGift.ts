import type { Context } from "hono";
import { z } from "zod";
import { recipientTicketSchema } from "@choir/contracts";
import { validateStartupConfig } from "../../env";
import { readPublicTicketPurchase, TicketingError } from "../../organization/organizationTicketing";
import { organizationStoreStub } from "../../organization/rpc/client";
import { walletApiKey } from "../../payments/ticketWallet";
import { evaluateEdgeRateLimit } from "../../security/edgeRateLimit";
import { verifySignedLinkScope } from "../../security/signedLinks";
import { resolveOrganization } from "../../tenancy/resolveOrganization";
import type { WorkerHonoEnvironment } from "../helpers";

const token = z.string().min(1).max(4096);
const giftRequest = z.discriminatedUnion("action", [
  z.object({ action: z.literal("read"), token }),
  z.object({ action: z.literal("claim"), token, email: z.email().max(320) }),
  z.object({ action: z.literal("verify"), token }),
]);

function giftUnavailableResponse(context: Context<WorkerHonoEnvironment>) {
  return context.json({ code: "gift_unavailable", message: "This gift is unavailable." }, 404);
}

async function performGiftAction(
  context: Context<WorkerHonoEnvironment>,
  data: z.infer<typeof giftRequest>,
  key: { organizationId: string; purchaseId: string },
  nonce: string | undefined,
) {
  const stub = organizationStoreStub(context.env, key.organizationId);
  if (data.action === "claim") {
    return (await stub.requestGiftClaim({ ...key, email: data.email }))
      ? context.json({ ok: true })
      : context.json(
          { message: "A verification was recently requested or this gift is already claimed." },
          409,
        );
  }
  if (data.action === "verify") {
    return nonce && (await stub.confirmGiftClaim({ ...key, nonce }))
      ? context.json({ ok: true })
      : giftUnavailableResponse(context);
  }
  return readRecipientTicket(context, key);
}

export async function ticketGift(context: Context<WorkerHonoEnvironment>) {
  validateStartupConfig(context.env);
  context.header("Cache-Control", "no-store");
  context.header("Referrer-Policy", "no-referrer");
  const resolved = await resolveOrganization(new URL(context.req.url), context.env);
  if (
    !resolved.ok ||
    !context.req.header("content-type")?.toLowerCase().startsWith("application/json")
  )
    return giftUnavailableResponse(context);
  const request = giftRequest.safeParse(await context.req.json<unknown>().catch(() => null));
  if (!request.success) return giftUnavailableResponse(context);
  const { organizationId } = resolved.value;
  const { action, token } = request.data;
  const limit = await giftRateLimit(context, organizationId, action);
  if (limit) return limit;
  const auth = await verifySignedLinkScope(context.env.SIGNED_LINK_SECRET, token, {
    expectedPurpose: action === "verify" ? "ticket_gift_claim" : "ticket_gift",
    expectedOrganizationId: organizationId,
  });
  if (!auth?.resourceId) return giftUnavailableResponse(context);
  const key = { organizationId, purchaseId: auth.resourceId };
  try {
    return await performGiftAction(context, request.data, key, auth.nonce);
  } catch (error: unknown) {
    if (error instanceof TicketingError && error.status === 404) {
      return giftUnavailableResponse(context);
    }
    return context.json(
      { code: "service_unavailable", message: "Gift tickets are temporarily unavailable." },
      503,
    );
  }
}

async function readRecipientTicket(
  context: Context<WorkerHonoEnvironment>,
  key: { organizationId: string; purchaseId: string },
) {
  const stub = organizationStoreStub(context.env, key.organizationId);
  const gift = await stub.readTicketGift(key);
  if (!gift)
    return context.json({ code: "gift_unavailable", message: "This gift is unavailable." }, 404);
  const order = await readPublicTicketPurchase(context.env, key.organizationId, key.purchaseId);
  if (!order.scanToken)
    return context.json({ code: "gift_unavailable", message: "This gift is unavailable." }, 404);
  return context.json(
    recipientTicketSchema.parse({
      purchaseId: order.id,
      eventId: order.eventId,
      sender: gift.sender,
      recipientName: gift.recipientName,
      title: order.eventTitle,
      startsAt: order.eventStartsAt,
      doorsOpenTime: order.doorsOpenTime,
      timezone: order.timezone,
      quantity: order.quantity,
      message: gift.message,
      venue: order.venueName || order.location,
      venueName: order.venueName,
      venueAddress: order.venueAddress,
      location: order.location,
      scanToken: order.scanToken,
      walletAvailable: Boolean(walletApiKey(context.env)),
      canClaim: gift.mode === "share" && !gift.email,
    }),
  );
}

function giftRateLimit(
  context: Context<WorkerHonoEnvironment>,
  organizationId: string,
  action: string,
) {
  return evaluateEdgeRateLimit({
    env: context.env,
    clientIp: context.req.header("cf-connecting-ip") ?? "unknown",
    limiterName: action === "read" ? "PUBLIC_READ_RATE_LIMITER" : "PUBLIC_MUTATION_RATE_LIMITER",
    operation: "ticket_gift",
    organizationId,
    requestId: context.get("requestId"),
  });
}
