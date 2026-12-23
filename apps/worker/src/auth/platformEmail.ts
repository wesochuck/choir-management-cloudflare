import type { Env } from "../env";
import { sendViaCloudflareEmail } from "../communications/cloudflareTransport";
import { organizationStoreStub } from "../organization/rpc/client";

type PlatformEmailKind =
  | "communication-test"
  | "email-change-confirmation"
  | "email-change-notice"
  | "email-one-time-code"
  | "organization-invitation"
  | "password-reset"
  | "platform-inquiry";

export interface PlatformEmailMessage {
  readonly kind: PlatformEmailKind;
  readonly fromName?: string | undefined;
  readonly html?: string | undefined;
  readonly organizationId?: string | undefined;
  readonly recipient: string;
  readonly replyTo?: string | undefined;
  readonly sendingDomain?: string | undefined;
  readonly sourceId?: string | undefined;
  readonly subject: string;
  readonly text: string;
}

const MAX_CAPTURED_MESSAGES = 50;
const capturedMessages: PlatformEmailMessage[] = [];

function captureMessage(message: PlatformEmailMessage): void {
  capturedMessages.push({ ...message });
  if (capturedMessages.length > MAX_CAPTURED_MESSAGES) {
    capturedMessages.splice(0, capturedMessages.length - MAX_CAPTURED_MESSAGES);
  }
}

async function stablePlatformSourceId(message: PlatformEmailMessage): Promise<string> {
  const input = new TextEncoder().encode(
    [message.kind, message.recipient.trim().toLowerCase(), message.subject, message.text].join(
      "\n",
    ),
  );
  const digest = await crypto.subtle.digest("SHA-256", input);
  const bytes = new Uint8Array(digest);
  return `platform:${message.kind}:${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

function resolvePlatformSourceKind(kind: PlatformEmailKind) {
  if (kind === "communication-test") return "test_email" as const;
  if (kind === "organization-invitation") return "organization_invitation" as const;
  return "platform_auth" as const;
}

async function maybeRecordInvitationActivity(
  env: Partial<Pick<Env, "ORGANIZATION_STORE">>,
  message: PlatformEmailMessage,
  input: {
    readonly failureDetail: string;
    readonly providerMessageId: string | null;
    readonly sourceId: string;
    readonly status: "failed" | "sent" | "suppressed";
  },
): Promise<void> {
  if (
    message.kind !== "organization-invitation" ||
    !message.organizationId ||
    !env.ORGANIZATION_STORE
  ) {
    return;
  }
  await recordInvitationEmailActivity(env.ORGANIZATION_STORE, {
    failureDetail: input.failureDetail,
    organizationId: message.organizationId,
    providerMessageId: input.providerMessageId,
    recipientEmail: message.recipient,
    sourceId: input.sourceId,
    status: input.status,
    subject: message.subject,
  });
}

export async function sendPlatformEmail(
  env: Pick<
    Env,
    | "PLATFORM_EMAIL"
    | "PLATFORM_EMAIL_ALLOWED_RECIPIENTS"
    | "PLATFORM_EMAIL_FROM"
    | "PLATFORM_EMAIL_MODE"
  > &
    Partial<Pick<Env, "CONTROL_DB" | "ORGANIZATION_STORE">>,
  message: PlatformEmailMessage,
): Promise<void> {
  if (env.PLATFORM_EMAIL_MODE === "disabled") return;

  if (env.PLATFORM_EMAIL_MODE === "capture") {
    captureMessage(message);
    const sourceId = message.sourceId ?? (await stablePlatformSourceId(message));
    await maybeRecordInvitationActivity(env, message, {
      failureDetail: "",
      providerMessageId: null,
      sourceId,
      status: "sent",
    });
    return;
  }

  const computedSourceId =
    message.sourceId ?? (env.CONTROL_DB ? await stablePlatformSourceId(message) : undefined);
  const sourceId = computedSourceId ?? crypto.randomUUID();
  const senderEmail = message.sendingDomain
    ? `announcements@${message.sendingDomain}`
    : env.PLATFORM_EMAIL_FROM;
  const senderName = message.fromName ?? "Choir Management";

  const result = await sendViaCloudflareEmail(
    env,
    {
      from: { email: senderEmail, name: senderName },
      html: message.html,
      organizationId: message.organizationId ?? null,
      replyTo: message.replyTo ? { email: message.replyTo, name: senderName } : undefined,
      sourceId,
      sourceKind: resolvePlatformSourceKind(message.kind),
      subject: message.subject,
      text: message.text,
      to: message.recipient,
    },
    {
      allowlistBehavior: "reject",
      missingTransportMessage: "The platform email sandbox transport is not configured.",
      suppressedBehavior: "silent",
    },
  );

  await maybeRecordInvitationActivity(env, message, {
    failureDetail: result.failureDetail,
    providerMessageId: result.providerMessageId,
    sourceId,
    status: result.status,
  });
}

async function recordInvitationEmailActivity(
  organizationStore: Env["ORGANIZATION_STORE"],
  input: {
    readonly failureDetail: string;
    readonly organizationId: string;
    readonly providerMessageId: string | null;
    readonly recipientEmail: string;
    readonly sourceId: string;
    readonly status: "failed" | "sent" | "suppressed";
    readonly subject: string;
  },
): Promise<void> {
  try {
    await organizationStoreStub(
      { ORGANIZATION_STORE: organizationStore },
      input.organizationId,
    ).recordEmailActivity({
      actorId: "",
      actorType: "administrator",
      automatic: false,
      category: "portal",
      contactId: null,
      failureDetail: input.failureDetail,
      href: "/admin/settings?tab=invitations",
      occurredAt: new Date().toISOString(),
      organizationId: input.organizationId,
      profileId: null,
      providerMessageId: input.providerMessageId,
      recipientEmail: input.recipientEmail,
      recipientName: "",
      sourceId: input.sourceId,
      sourceKind: "organization_invitation",
      status: input.status,
      subject: input.subject,
    });
  } catch (error: unknown) {
    console.warn(
      JSON.stringify({
        errorType: error instanceof Error ? error.name : "UnknownError",
        event: "organization_invitation_activity_record_failed",
        organizationId: input.organizationId,
      }),
    );
  }
}

export function clearCapturedPlatformEmailsForTest(): void {
  capturedMessages.length = 0;
}

export function readCapturedPlatformEmailsForTest(): readonly PlatformEmailMessage[] {
  return capturedMessages.map((message) => ({ ...message }));
}
