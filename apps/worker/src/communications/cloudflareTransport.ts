import type { EmailProviderSourceKind } from "./emailFeedback";
import {
  attachProviderRouteResult,
  isEmailProviderSuppressed,
  markEmailProviderRouteUnknown,
  prepareEmailProviderRoute,
} from "./emailFeedback";

export interface CloudflareEmailTransportConfig {
  readonly CONTROL_DB?: D1Database | undefined;
  readonly PLATFORM_EMAIL?: SendEmail | undefined;
  readonly PLATFORM_EMAIL_ALLOWED_RECIPIENTS?: string | undefined;
  readonly PLATFORM_EMAIL_FROM?: string | undefined;
  readonly PLATFORM_EMAIL_MODE?: string | undefined;
}

export interface CloudflareEmailAttachment {
  readonly content: Uint8Array;
  readonly disposition: "attachment";
  readonly filename: string;
  readonly type: string;
}

export interface CloudflareEmailSendInput {
  readonly attachments?: readonly CloudflareEmailAttachment[] | undefined;
  readonly from: { readonly email: string; readonly name: string };
  readonly headers?: Readonly<Record<string, string>> | undefined;
  readonly html?: string | undefined;
  readonly organizationId?: string | null | undefined;
  readonly replyTo?: { readonly email: string; readonly name: string } | undefined;
  readonly sourceId?: string | undefined;
  readonly sourceKind?: EmailProviderSourceKind | undefined;
  readonly subject: string;
  readonly text: string;
  readonly to: string;
}

export type CloudflareEmailSendResult =
  | {
      readonly failureDetail: string;
      readonly providerMessageId: string | null;
      readonly status: "suppressed";
    }
  | {
      readonly failureDetail: "";
      readonly providerMessageId: string;
      readonly status: "sent";
    };

function parseAllowlist(value: string | undefined): ReadonlySet<string> {
  return new Set(
    (value ?? "")
      .split(",")
      .map((entry) => entry.trim().toLowerCase())
      .filter(Boolean),
  );
}

interface SendTransportOptions {
  readonly allowlistBehavior?: "reject" | "suppress";
  readonly missingTransportMessage?: string;
  readonly suppressedBehavior?: "silent" | "suppress";
}

function buildRouteInput(
  controlDatabase: D1Database | undefined,
  recipient: string,
  input: CloudflareEmailSendInput,
) {
  if (!controlDatabase || !input.sourceKind || !input.sourceId) return null;
  return {
    destination: recipient,
    organizationId: input.organizationId ?? null,
    sourceId: input.sourceId,
    sourceKind: input.sourceKind,
  };
}

function buildEmailMessage(recipient: string, input: CloudflareEmailSendInput) {
  return {
    from: input.from,
    ...(input.headers ? { headers: { ...input.headers } } : {}),
    ...(input.html !== undefined ? { html: input.html } : {}),
    ...(input.replyTo ? { replyTo: input.replyTo } : {}),
    subject: input.subject,
    text: input.text,
    to: recipient,
    ...(input.attachments && input.attachments.length > 0
      ? { attachments: [...input.attachments] }
      : {}),
  };
}

async function checkSuppressionAndAllowlist(
  config: CloudflareEmailTransportConfig,
  recipient: string,
  options?: SendTransportOptions,
): Promise<CloudflareEmailSendResult | null> {
  if (config.PLATFORM_EMAIL_MODE === "disabled") {
    return { failureDetail: "", providerMessageId: null, status: "suppressed" };
  }
  const allowedRecipients = parseAllowlist(config.PLATFORM_EMAIL_ALLOWED_RECIPIENTS);
  if (allowedRecipients.size > 0 && !allowedRecipients.has(recipient)) {
    if (options?.allowlistBehavior === "reject") {
      throw new Error("The platform email recipient is not allowlisted.");
    }
    return {
      failureDetail: "sandbox recipient is not allowlisted",
      providerMessageId: null,
      status: "suppressed",
    };
  }
  if (config.CONTROL_DB && (await isEmailProviderSuppressed(config.CONTROL_DB, recipient))) {
    return {
      failureDetail:
        options?.suppressedBehavior === "silent"
          ? ""
          : "recipient is suppressed by provider feedback",
      providerMessageId: null,
      status: "suppressed",
    };
  }
  return null;
}

/**
 * Single Cloudflare Email Sending transport primitive (ADR 0089).
 *
 * This is the ONLY production module permitted to call `PLATFORM_EMAIL.send(...)`
 * (enforced by `scripts/check-email-transport-boundaries.mjs`). It centralizes
 * sandbox allowlisting, global D1 suppression checks, and D1 `email_provider_routes`
 * reservation/attachment/unknown-state tracking.
 */
export async function sendViaCloudflareEmail(
  config: CloudflareEmailTransportConfig,
  input: CloudflareEmailSendInput,
  options?: SendTransportOptions,
): Promise<CloudflareEmailSendResult> {
  const recipient = input.to.trim().toLowerCase();
  const blocked = await checkSuppressionAndAllowlist(config, recipient, options);
  if (blocked) return blocked;

  const transport = config.PLATFORM_EMAIL;
  if (!transport) {
    throw new Error(
      options?.missingTransportMessage ?? "The Cloudflare email binding is not configured.",
    );
  }

  const controlDatabase = config.CONTROL_DB;
  const routeInput = buildRouteInput(controlDatabase, recipient, input);
  const route =
    routeInput && controlDatabase
      ? await prepareEmailProviderRoute(controlDatabase, routeInput)
      : null;
  if (route?.alreadyAccepted && route.providerMessageId) {
    return { failureDetail: "", providerMessageId: route.providerMessageId, status: "sent" };
  }

  let result: Awaited<ReturnType<SendEmail["send"]>>;
  try {
    result = await transport.send(buildEmailMessage(recipient, input));
  } catch (error: unknown) {
    if (routeInput && controlDatabase) {
      await markEmailProviderRouteUnknown(controlDatabase, routeInput).catch(() => undefined);
    }
    throw error;
  }

  if (routeInput && controlDatabase) {
    await attachProviderRouteResult(controlDatabase, routeInput, result.messageId);
  }
  return { failureDetail: "", providerMessageId: result.messageId, status: "sent" };
}
