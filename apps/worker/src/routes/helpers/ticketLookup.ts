import {
  publicTicketLookupRequestSchema,
  publicTicketLookupResponseSchema,
  type ProblemDetails,
} from "@choir/contracts";
import {
  formatCommunicationEventDate,
  renderCommunicationTemplate,
  systemCommunicationTemplateRegistry,
} from "@choir/domain";
import type { Context } from "hono";

import {
  assertEmailProviderRecipientAvailable,
  EmailRecipientSuppressedError,
} from "../../communications/emailFeedback";
import {
  dispatchOrganizationEmail,
  loadOrganizationEmailContext,
} from "../../communications/organizationEmailDispatch";
import { validateStartupConfig } from "../../env";
import { organizationStoreStub } from "../../organization/rpc/client";
import { readOrganizationCommunicationTemplate } from "../../organization/organizationCommunications";
import type { LookupTicketOrder } from "../../organization/ticketLookupStore";
import { evaluateEdgeRateLimit } from "../../security/edgeRateLimit";
import { issueSignedLink } from "../../security/signedLinks";
import {
  resolveActiveCustomPublicOrigin,
  resolveOrganization,
} from "../../tenancy/resolveOrganization";
import type { WorkerHonoEnvironment } from "../helpers";
import { sha256Hex } from "./checkoutPreflight";

function sanitizeMarkdownText(value: string): string {
  return value.replace(/[[\]*_`~\\]/g, "\\$&").trim();
}

async function readTicketLookupTemplate(
  env: WorkerHonoEnvironment["Bindings"],
  organizationId: string,
): Promise<{ readonly contentMarkdown: string; readonly subject: string }> {
  const fallback = systemCommunicationTemplateRegistry.ticketLookup;
  try {
    return await readOrganizationCommunicationTemplate(env, organizationId, fallback.id);
  } catch {
    return fallback;
  }
}

async function buildLookupEmailMarkdown(params: {
  readonly env: WorkerHonoEnvironment["Bindings"];
  readonly orders: readonly LookupTicketOrder[];
  readonly organizationId: string;
  readonly organizationName: string;
  readonly origin: string;
  readonly recipientName: string;
  readonly template: { readonly contentMarkdown: string; readonly subject: string };
}): Promise<{ readonly contentMarkdown: string; readonly subject: string }> {
  const { env, orders, organizationId, organizationName, origin, recipientName, template } = params;
  const issuedAt = Math.floor(Date.now() / 1_000);
  const lines = await Promise.all(
    orders.map(async (order) => {
      const latestEventEndsAt = Math.floor(Date.parse(order.latestStartsAt) / 1_000) + 86_400;
      const token = await issueSignedLink(env.SIGNED_LINK_SECRET, {
        algorithm: "HS256",
        expiresAt: Math.max(issuedAt + 7 * 24 * 60 * 60, latestEventEndsAt),
        issuedAt,
        nonce: crypto.randomUUID(),
        organizationId,
        purpose: order.recipientMatch ? "ticket_gift" : "ticket_receipt",
        resourceId: order.id,
        version: 1,
      });
      const link = order.recipientMatch
        ? `${origin}/tickets/order/success#gift=${encodeURIComponent(token)}`
        : `${origin}/tickets/order/success?token=${encodeURIComponent(token)}`;
      const nextDate = formatCommunicationEventDate(order.nextStartsAt, order.timezone);
      const admitsLabel = `Admits ${String(order.quantity)}`;
      if (order.bundleTitle) {
        const concertLabel =
          order.concertCount === 1 ? "1 concert" : `${String(order.concertCount)} concerts`;
        return `- **${sanitizeMarkdownText(order.bundleTitle)}** (${admitsLabel}) — ${concertLabel} · Next: ${nextDate} — [View tickets](${link})`;
      }
      const venueSuffix = order.venueName ? ` · ${sanitizeMarkdownText(order.venueName)}` : "";
      if (order.recipientMatch) {
        return `- **${sanitizeMarkdownText(order.eventTitle)}** (${admitsLabel}, Gift) — ${nextDate}${venueSuffix} — [View gift ticket / QR code](${link})`;
      }
      if (order.giftMode) {
        const giftLabel = order.recipientName?.trim()
          ? `Gift for ${sanitizeMarkdownText(order.recipientName)}`
          : "Gift";
        return `- **${sanitizeMarkdownText(order.eventTitle)}** (${admitsLabel}, ${giftLabel}) — ${nextDate}${venueSuffix} — [View gift order](${link})`;
      }
      return `- **${sanitizeMarkdownText(order.eventTitle)}** (${admitsLabel}) — ${nextDate}${venueSuffix} — [View ticket / QR code](${link})`;
    }),
  );
  const lookupList = lines.join("\n");
  const values: Readonly<Record<string, string>> = {
    organizationName,
  };
  const renderedBody = renderCommunicationTemplate(
    template.contentMarkdown,
    recipientName,
    values,
  ).trim();
  const contentMarkdown = /\{\{TICKET_LOOKUP_LIST\}\}/i.test(renderedBody)
    ? renderedBody.replace(/\{\{TICKET_LOOKUP_LIST\}\}/gi, () => lookupList)
    : `${renderedBody}\n\n${lookupList}`;
  const subject = renderCommunicationTemplate(template.subject, recipientName, values, {
    field: "subject",
  }).replace(/[\r\n]/g, " ");
  return { contentMarkdown, subject };
}

async function sendTicketLookupEmail(params: {
  readonly buyerEmail: string;
  readonly env: WorkerHonoEnvironment["Bindings"];
  readonly orders: readonly LookupTicketOrder[];
  readonly organizationId: string;
  readonly organizationName: string;
  readonly requestOrigin: string;
}): Promise<void> {
  const { buyerEmail, env, orders, organizationId, organizationName, requestOrigin } = params;
  try {
    await assertEmailProviderRecipientAvailable(env.CONTROL_DB, buyerEmail);
  } catch (error: unknown) {
    if (error instanceof EmailRecipientSuppressedError) return;
    throw error;
  }
  const [emailContext, customPublicOrigin, template] = await Promise.all([
    loadOrganizationEmailContext(env, organizationId, {
      fallbackOrigin: requestOrigin,
    }),
    resolveActiveCustomPublicOrigin(env.CONTROL_DB, organizationId),
    readTicketLookupTemplate(env, organizationId),
  ]);
  const displayOrg = emailContext.branding.organizationName || organizationName;
  const firstOrder = orders[0];
  const rawRecipientName = firstOrder
    ? firstOrder.recipientMatch
      ? (firstOrder.recipientName ?? "").trim()
      : firstOrder.buyerName.trim()
    : "";
  const recipientName = rawRecipientName.length > 0 ? rawRecipientName : buyerEmail;
  const { contentMarkdown, subject } = await buildLookupEmailMarkdown({
    env,
    orders,
    organizationId,
    organizationName: displayOrg,
    origin: customPublicOrigin ?? emailContext.origin,
    recipientName,
    template,
  });
  const deliveryId = crypto.randomUUID();
  await dispatchOrganizationEmail(env, {
    automatic: true,
    category: "commerce",
    contentMarkdown,
    context: emailContext,
    deliveryId,
    destination: buyerEmail,
    href: "/admin/tickets",
    messageId: deliveryId,
    organizationId,
    organizationName: displayOrg || undefined,
    recipientName,
    recordActivity: "rpc",
    sourceId: deliveryId,
    sourceKind: "ticket_lookup",
    subject,
  });
}

export async function ticketLookup(context: Context<WorkerHonoEnvironment>) {
  validateStartupConfig(context.env);
  context.header("Cache-Control", "no-store");
  const requestId = context.get("requestId");
  const resolved = await resolveOrganization(new URL(context.req.url), context.env);
  if (!resolved.ok) {
    return context.json(
      {
        code: "not_found",
        message: "Ticketing is not available for this hostname.",
        requestId,
      } satisfies ProblemDetails,
      404,
    );
  }
  const parsed = publicTicketLookupRequestSchema.safeParse(
    await context.req.json<unknown>().catch(() => null),
  );
  if (!parsed.success) {
    return context.json(
      {
        code: "validation_failed",
        message: "Enter a valid email address.",
        requestId,
      } satisfies ProblemDetails,
      400,
    );
  }

  const organizationId = resolved.value.organizationId;
  const clientIp = context.req.header("cf-connecting-ip")?.trim() ?? "unknown";
  const edgeLimit = await evaluateEdgeRateLimit({
    clientIp,
    env: context.env,
    limiterName: "PUBLIC_MUTATION_RATE_LIMITER",
    operation: "ticket_lookup",
    organizationId,
    requestId,
  });
  if (edgeLimit) return edgeLimit;

  const normalizedEmail = parsed.data.email.trim().toLowerCase();
  const [clientKey, emailKey] = await Promise.all([
    sha256Hex(clientIp || "unknown"),
    sha256Hex(normalizedEmail),
  ]);
  const stub = organizationStoreStub(context.env, organizationId);
  const lookup = await stub.lookupUpcomingTicketsByEmail({
    clientKey,
    emailKey,
    normalizedEmail,
    nowMs: Date.now(),
    organizationId,
  });
  if (lookup.state === "rate_limited") {
    return context.json(
      {
        code: "public_rate_limit_exceeded",
        message: "Too many ticket lookup requests. Please try again later.",
        requestId,
      } satisfies ProblemDetails,
      429,
      { "retry-after": String(lookup.retryAfterSeconds) },
    );
  }
  if (lookup.state === "ok" && lookup.orders.length > 0) {
    try {
      await sendTicketLookupEmail({
        buyerEmail: lookup.buyerEmail,
        env: context.env,
        orders: lookup.orders,
        organizationId,
        organizationName: lookup.organizationName,
        requestOrigin: new URL(context.req.url).origin,
      });
    } catch (error: unknown) {
      console.error(
        JSON.stringify({
          errorType: error instanceof Error ? error.name : typeof error,
          event: "ticket_lookup_delivery_failed",
          organizationId,
          requestId,
        }),
      );
    }
  }
  return context.json(publicTicketLookupResponseSchema.parse({ accepted: true, requestId }));
}
