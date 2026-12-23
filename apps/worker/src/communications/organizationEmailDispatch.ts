import type { Env } from "../env";
import {
  deliveryOrigin,
  readOrganizationBrandingConfig,
  readOrganizationEmailSenderConfig,
  resolveCanonicalOrigin,
} from "../jobs/deliveries/shared";
import { organizationStoreStub } from "../organization/rpc/client";
import type { EmailProviderSourceKind } from "./emailFeedback";
import {
  deliverOrganizationCommunication,
  type CommunicationProviderConfig,
  type CommunicationProviderResult,
} from "./provider";

export type EmailActivityCategory =
  "alert" | "audition" | "campaign" | "commerce" | "portal" | "reminder" | "system" | "test";

export type OrganizationEmailContextEnv = Pick<Env, "ORGANIZATION_STORE" | "PRODUCT_BASE_DOMAIN"> &
  Partial<Pick<Env, "CONTROL_DB">>;

export interface OrganizationEmailContext {
  readonly branding: Awaited<ReturnType<typeof readOrganizationBrandingConfig>>;
  readonly canonicalOrigin: string | null;
  readonly logoUrl: string | null;
  readonly orgName: string;
  readonly origin: string;
  readonly senderConfig: Awaited<ReturnType<typeof readOrganizationEmailSenderConfig>>;
}

export async function loadOrganizationEmailContext(
  env: OrganizationEmailContextEnv,
  organizationId: string,
  options?: { readonly fallbackOrigin?: string | null | undefined },
): Promise<OrganizationEmailContext> {
  const [senderConfig, branding, canonicalOrigin] = await Promise.all([
    readOrganizationEmailSenderConfig(env, organizationId),
    readOrganizationBrandingConfig(env, organizationId),
    resolveCanonicalOrigin(env, organizationId),
  ]);
  const origin = await deliveryOrigin(
    env,
    organizationId,
    { unsubscribeUrl: null },
    canonicalOrigin ?? options?.fallbackOrigin ?? null,
  );
  const trimmedOrgName = branding.organizationName.trim();
  const orgName =
    trimmedOrgName.length > 0 ? trimmedOrgName : (senderConfig.fromName ?? "Choir Management");
  const logoUrl = branding.logoFileId ? `${origin}/api/public/logo` : null;
  return { branding, canonicalOrigin, logoUrl, orgName, origin, senderConfig };
}

export type OrganizationEmailDispatchEnv = CommunicationProviderConfig &
  OrganizationEmailContextEnv;

export interface DispatchOrganizationEmailInput {
  readonly actorId?: string | undefined;
  readonly actorType?: "administrator" | "member" | "system" | undefined;
  readonly attachments?:
    | readonly {
        readonly content: Uint8Array<ArrayBuffer>;
        readonly disposition: "attachment";
        readonly filename: string;
        readonly type: string;
      }[]
    | undefined;
  readonly automatic?: boolean | undefined;
  readonly category: EmailActivityCategory;
  readonly contactId?: string | null | undefined;
  readonly contentMarkdown: string;
  readonly context?: OrganizationEmailContext | undefined;
  readonly deliveryId?: string | undefined;
  readonly destination: string;
  readonly headers?: Readonly<Record<string, string>> | undefined;
  readonly href?: string | undefined;
  readonly messageId?: string | undefined;
  readonly organizationId: string;
  readonly organizationLogoUrl?: string | null | undefined;
  readonly organizationName?: string | undefined;
  readonly preRenderedBodyHtml?: string | null | undefined;
  readonly profileId?: string | null | undefined;
  readonly recipientName: string;
  readonly recordActivity: "caller_atomic" | "rpc";
  readonly replyTo?: string | undefined;
  readonly replyToName?: string | undefined;
  readonly senderAttribution?: string | undefined;
  readonly sourceId: string;
  readonly sourceKind: Exclude<EmailProviderSourceKind, "platform_auth">;
  readonly subject: string;
  readonly ticketServiceNotice?: boolean | undefined;
  readonly unsubscribeUrl?: string | null | undefined;
}

function optionalProviderFields(input: DispatchOrganizationEmailInput) {
  return {
    ...(input.attachments?.length ? { attachments: [...input.attachments] } : {}),
    ...(input.headers ? { headers: { ...input.headers } } : {}),
    ...(input.preRenderedBodyHtml !== undefined
      ? { preRenderedBodyHtml: input.preRenderedBodyHtml }
      : {}),
    ...(input.replyToName ? { replyToName: input.replyToName } : {}),
    ...(input.senderAttribution ? { senderAttribution: input.senderAttribution } : {}),
  };
}

function buildProviderPayload(
  input: DispatchOrganizationEmailInput,
  emailContext: OrganizationEmailContext,
) {
  const deliveryId = input.deliveryId ?? crypto.randomUUID();
  const messageId = input.messageId ?? deliveryId;
  const organizationName = input.organizationName ?? emailContext.orgName;
  const organizationLogoUrl =
    input.organizationLogoUrl !== undefined ? input.organizationLogoUrl : emailContext.logoUrl;

  return {
    ...optionalProviderFields(input),
    channel: "email" as const,
    contentMarkdown: input.contentMarkdown,
    deliveryId,
    destination: input.destination,
    fromName: emailContext.senderConfig.fromName ?? undefined,
    messageId,
    organizationId: input.organizationId,
    organizationLogoUrl,
    organizationName: organizationName || undefined,
    physicalAddress: emailContext.branding.physicalAddress,
    recipientName: input.recipientName,
    replyTo: input.replyTo ?? emailContext.senderConfig.replyTo ?? undefined,
    sendingDomain: emailContext.senderConfig.sendingDomain ?? undefined,
    sourceId: input.sourceId,
    sourceKind: input.sourceKind,
    subject: input.subject,
    ticketServiceNotice: input.ticketServiceNotice ?? false,
    unsubscribeUrl: input.unsubscribeUrl ?? null,
  };
}

async function recordDispatchedActivity(
  env: OrganizationEmailDispatchEnv,
  input: DispatchOrganizationEmailInput,
  result: CommunicationProviderResult,
): Promise<void> {
  const automatic = input.automatic ?? true;
  await organizationStoreStub(env, input.organizationId).recordEmailActivity({
    actorId: input.actorId ?? "",
    actorType: input.actorType ?? (automatic ? "system" : "administrator"),
    automatic,
    category: input.category,
    contactId: input.contactId ?? null,
    failureDetail: result.failureDetail,
    href: input.href ?? "",
    occurredAt: new Date().toISOString(),
    organizationId: input.organizationId,
    profileId: input.profileId ?? null,
    providerMessageId: result.providerMessageId,
    recipientEmail: input.destination,
    recipientName: input.recipientName,
    sourceId: input.sourceId,
    sourceKind: input.sourceKind,
    status: result.status,
    subject: input.subject,
  });
}

/**
 * Single Organization email dispatch boundary (ADR 0089).
 *
 * Preloads Organization sender/branding/origin once (or reuses a preloaded batch context),
 * guarantees `sourceKind` and `sourceId` are present for D1 provider routes, delegates to
 * `deliverOrganizationCommunication`, and records into `email_activity` via typed RPC for
 * stateless sends (`recordActivity: "rpc"`).
 */
export async function dispatchOrganizationEmail(
  env: OrganizationEmailDispatchEnv,
  input: DispatchOrganizationEmailInput,
): Promise<CommunicationProviderResult> {
  const emailContext =
    input.context ?? (await loadOrganizationEmailContext(env, input.organizationId));
  const result = await deliverOrganizationCommunication(
    env,
    buildProviderPayload(input, emailContext),
  );
  if (input.recordActivity === "rpc") {
    await recordDispatchedActivity(env, input, result);
  }
  return result;
}
