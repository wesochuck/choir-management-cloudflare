import type { Context } from "hono";
import { z } from "zod";
import type { WorkerHonoEnvironment } from "../helpers";
import { validateStartupConfig } from "../../env";
import {
  isWalletPassEventExpired,
  issueWalletPass,
  resolveWalletPassEvent,
  walletApiKey,
  walletPassBody,
} from "../../payments/ticketWallet";
import { resolveOrganization } from "../../tenancy/resolveOrganization";
import { verifySignedLinkScope } from "../../security/signedLinks";
import { organizationStoreStub } from "../../organization/rpc/client";
import { readPublicTicketPurchase, TicketingError } from "../../organization/organizationTicketing";

const walletRequest = z.object({
  eventId: z.string().min(1).max(128).optional(),
  token: z.string().min(1).max(4096),
});

function logWalletUnavailable(details: Record<string, unknown>): void {
  console.error(JSON.stringify({ event: "ticket_wallet_unavailable", ...details }));
}

function walletErrorDetails(error: unknown): {
  readonly errorMessage: string;
  readonly errorType: string;
} {
  return {
    errorMessage: error instanceof Error ? error.message.slice(0, 200) : "unknown",
    errorType: error instanceof Error ? error.name : typeof error,
  };
}

async function resolveOrIssueWalletPass(params: {
  readonly env: WorkerHonoEnvironment["Bindings"];
  readonly eventId: string | undefined;
  readonly key: string;
  readonly organizationId: string;
  readonly purchaseId: string;
}): Promise<
  { readonly status: "expired" | "missing" | "unavailable" } | { readonly shareUrl: string }
> {
  const { env, eventId, key, organizationId, purchaseId } = params;
  let order;
  try {
    order = await readPublicTicketPurchase(env, organizationId, purchaseId);
  } catch (error: unknown) {
    if (error instanceof TicketingError && error.status === 404) {
      return { status: "missing" };
    }
    throw error;
  }
  if (!order.scanToken) return { status: "missing" };
  const targetEvent = resolveWalletPassEvent(order, eventId);
  if (!targetEvent) return { status: "missing" };
  if (isWalletPassEventExpired(targetEvent.startsAt)) return { status: "expired" };
  const stub = organizationStoreStub(env, organizationId);
  const claim = await stub.claimTicketWalletPass({
    eventId: targetEvent.id,
    organizationId,
    purchaseId,
  });
  if (claim.state === "ready") return { shareUrl: claim.shareUrl };
  if (claim.state !== "claimed") {
    logWalletUnavailable({
      eventId: targetEvent.id,
      organizationId,
      purchaseId,
      reason: "claim_unavailable",
    });
    return { status: "unavailable" };
  }
  const eventDetails = claim.details.find((row) => row.id === targetEvent.id)?.details ?? "";
  const pass = await issueWalletPass(
    key,
    walletPassBody(order, targetEvent, order.scanToken, claim.organizationName, eventDetails),
  );
  if ("rejected" in pass) {
    logWalletUnavailable({
      eventId: targetEvent.id,
      organizationId,
      providerError: pass.providerError,
      purchaseId,
      reason: "provider_rejected",
      status: pass.status,
    });
    await stub.finishTicketWalletPass({
      eventId: targetEvent.id,
      organizationId,
      purchaseId,
      retryAfter: Date.now() + 60000,
    });
    return { status: "unavailable" };
  }
  const saved = await stub.finishTicketWalletPass({
    eventId: targetEvent.id,
    organizationId,
    purchaseId,
    shareUrl: pass.shareUrl,
  });
  return saved ? pass : { status: "missing" };
}

export async function ticketWallet(context: Context<WorkerHonoEnvironment>) {
  validateStartupConfig(context.env);
  context.header("Cache-Control", "no-store");
  const missing = () =>
    context.json(
      {
        code: "ticket_wallet_not_found",
        message: "Ticket unavailable.",
        requestId: context.get("requestId"),
      },
      404,
    );
  const expired = () =>
    context.json(
      {
        code: "ticket_wallet_expired",
        message: "This concert has already passed.",
        requestId: context.get("requestId"),
      },
      410,
    );
  const unavailable = () =>
    context.json(
      {
        code: "ticket_wallet_unavailable",
        message: "Wallet is currently unavailable. Use the QR code on your receipt.",
        requestId: context.get("requestId"),
      },
      503,
    );
  const resolved = await resolveOrganization(new URL(context.req.url), context.env);
  if (!context.req.header("content-type")?.toLowerCase().startsWith("application/json"))
    return missing();
  const input = walletRequest.safeParse(await context.req.json<unknown>().catch(() => null));
  if (!resolved.ok || !input.success) return missing();
  const organizationId = resolved.value.organizationId;
  const envelope =
    (await verifySignedLinkScope(context.env.SIGNED_LINK_SECRET, input.data.token, {
      expectedOrganizationId: organizationId,
      expectedPurpose: "ticket_receipt",
    })) ??
    (await verifySignedLinkScope(context.env.SIGNED_LINK_SECRET, input.data.token, {
      expectedOrganizationId: organizationId,
      expectedPurpose: "ticket_gift",
    }));
  if (!envelope?.resourceId) return missing();
  const purchaseId = envelope.resourceId;
  try {
    if (
      envelope.purpose === "ticket_gift" &&
      !(await organizationStoreStub(context.env, organizationId).readTicketGift({
        organizationId,
        purchaseId,
      }))
    )
      return missing();
    const key = walletApiKey(context.env);
    if (!key) {
      logWalletUnavailable({ organizationId, reason: "missing_api_key" });
      return unavailable();
    }
    const result = await resolveOrIssueWalletPass({
      env: context.env,
      eventId: input.data.eventId,
      key,
      organizationId,
      purchaseId,
    });
    if ("shareUrl" in result) return context.json(result);
    if (result.status === "expired") return expired();
    return result.status === "missing" ? missing() : unavailable();
  } catch (error: unknown) {
    logWalletUnavailable({
      ...walletErrorDetails(error),
      organizationId,
      purchaseId,
      reason: "unexpected_error",
    });
    // The provider assigns its own serial. Never replay an ambiguous create.
    return unavailable();
  }
}
