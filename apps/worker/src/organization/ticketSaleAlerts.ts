import { z } from "zod";

import type { OrganizationProfile } from "@choir/contracts";
import { formatCommunicationEventDate } from "@choir/domain";
import { readOrganizationCalendarSettings } from "../calendar/organizationCalendar";
import type { Env } from "../env";
import {
  queueAutomatedOrganizationCommunication,
  type AutomatedCommunicationRecipient,
} from "./organizationCommunications";
import { listOrganizationProfiles } from "./profiles";
import { readOrganizationStore } from "./rpc/repository";

const financialAlertMembershipRowSchema = z.object({
  email: z.email().max(320),
  name: z.string().nullable().optional(),
  profileId: z.uuid().nullable().optional(),
  role: z.string().optional(),
  treasurer: z.number().optional(),
  userId: z.string().min(1).max(128).optional(),
});

const purchaseResponseSchema = z.object({
  bundleTitle: z.string().nullable().optional(),
  eventStartsAt: z.string().nullable().optional(),
  eventTitle: z.string().nullable().optional(),
  timezone: z.string().nullable().optional(),
});

const markdownCharacters = ["\\", "`", "*", "_", "[", "]"] as const;

export interface TicketSaleAlertInput {
  readonly actorUserId?: string;
  readonly amountPaidCents: number;
  readonly buyerEmail: string;
  readonly buyerName: string;
  readonly currency: string;
  readonly eventId: string | null;
  readonly eventStartsAt?: string | null;
  readonly eventTitle?: string | null;
  readonly orderUrl: string;
  readonly organizationId: string;
  readonly organizationOrigin?: string;
  readonly purchaseId: string;
  readonly quantity: number;
  readonly requestId: string;
  readonly timezone?: string | null;
}

export interface FinancialAlertDatabase {
  readonly prepare: (query: string) => {
    readonly bind: (...values: readonly unknown[]) => {
      readonly all: () => Promise<{ readonly results: readonly unknown[] }>;
    };
  };
}

export type TicketSaleAlertEnv = Pick<Env, "ORGANIZATION_STORE" | "SIGNED_LINK_SECRET"> & {
  readonly CONTROL_DB?: FinancialAlertDatabase | undefined;
};

export function escapeMarkdown(value: string): string {
  let escaped = value;
  for (const character of markdownCharacters) {
    escaped = escaped.replaceAll(character, `\\${character}`);
  }
  return escaped;
}

export function formatMoney(cents: number, currency: string): string {
  if (cents === 0) return "$0.00";
  const effectiveCurrency = currency.length > 0 ? currency.toUpperCase() : "USD";
  return new Intl.NumberFormat("en-US", {
    currency: effectiveCurrency,
    style: "currency",
  }).format(cents / 100);
}

export function formatEventDate(value: string, timezone: string): string {
  return formatCommunicationEventDate(value, timezone);
}

function isEligibleFinancialAlertMember(
  isTreasurer: boolean,
  profile: OrganizationProfile | undefined,
): boolean {
  if (profile?.doNotEmail || profile?.providerEmailSuppressed) return false;
  if (isTreasurer) return true;
  return profile?.globalStatus === "Active" && profile.receiveFinancialAlerts;
}

function recipientDisplayName(
  profile: OrganizationProfile | undefined,
  fallbackName: string | null | undefined,
): string {
  if (profile) return profile.displayName;
  const trimmed = fallbackName?.trim() ?? "";
  return trimmed.length > 0 ? trimmed : "Treasurer";
}

export async function financialAlertRecipients(
  db: FinancialAlertDatabase,
  organizationId: string,
  profiles: readonly OrganizationProfile[],
): Promise<readonly AutomatedCommunicationRecipient[]> {
  const result = await db
    .prepare(
      `SELECT m.profileId AS profileId, m.role AS role, m.treasurer AS treasurer,
              m.userId AS userId, u.email AS email, u.name AS name
         FROM member m
         JOIN user u ON u.id = m.userId
         WHERE m.organizationId = ?
           AND (m.profileId IS NOT NULL OR m.role = 'treasurer' OR m.treasurer = 1)`,
    )
    .bind(organizationId)
    .all();
  const profilesById = new Map(profiles.map((profile) => [profile.id, profile]));
  const recipients = new Map<string, AutomatedCommunicationRecipient>();
  for (const row of result.results) {
    const membership = financialAlertMembershipRowSchema.safeParse(row);
    if (!membership.success) continue;
    const isTreasurer = membership.data.role === "treasurer" || membership.data.treasurer === 1;
    const profile = membership.data.profileId
      ? profilesById.get(membership.data.profileId)
      : undefined;
    if (!isEligibleFinancialAlertMember(isTreasurer, profile)) continue;
    const email = membership.data.email.toLowerCase();
    if (recipients.has(email)) continue;
    recipients.set(email, {
      email,
      name: recipientDisplayName(profile, membership.data.name),
      phone: profile?.phone ?? "",
      profileId: profile?.id ?? "",
      ...(membership.data.userId ? { userId: membership.data.userId } : {}),
    });
  }
  return [...recipients.values()];
}

async function fetchPurchaseFromStore(
  env: TicketSaleAlertEnv,
  organizationId: string,
  purchaseId: string,
): Promise<z.infer<typeof purchaseResponseSchema> | null> {
  const response = await readOrganizationStore(
    env,
    organizationId,
    "/internal/ticketing/purchase",
    { purchaseId },
  );
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Ticket purchase details could not be loaded.");
  return purchaseResponseSchema.parse(await response.json());
}

function extractPurchaseTitle(purchase: z.infer<typeof purchaseResponseSchema> | null): string {
  if (!purchase) return "Tickets";
  const bundle = purchase.bundleTitle?.trim();
  if (bundle && bundle.length > 0) return bundle;
  const event = purchase.eventTitle?.trim();
  if (event && event.length > 0) return event;
  return "Tickets";
}

async function resolvePurchaseDetails(
  env: TicketSaleAlertEnv,
  input: TicketSaleAlertInput,
): Promise<{
  readonly effectiveTitle: string;
  readonly eventStartsAt: string | null;
  readonly timezone: string;
}> {
  const directTimezone = input.timezone;
  if (input.eventTitle && directTimezone) {
    return {
      effectiveTitle: input.eventTitle,
      eventStartsAt: input.eventStartsAt ?? null,
      timezone: directTimezone,
    };
  }

  const purchase = await fetchPurchaseFromStore(env, input.organizationId, input.purchaseId);
  // UTC is a valid snapshot, not evidence that the timezone is missing.
  const timezone =
    input.timezone ??
    purchase?.timezone ??
    (await readOrganizationCalendarSettings(env, input.organizationId)).timezone;

  return {
    effectiveTitle: input.eventTitle?.trim() ? input.eventTitle : extractPurchaseTitle(purchase),
    eventStartsAt: input.eventStartsAt ?? purchase?.eventStartsAt ?? null,
    timezone,
  };
}

export function buildAlertContent(
  input: TicketSaleAlertInput,
  effectiveTitle: string,
  eventStartsAt: string | null,
  timezone: string,
): { readonly contentMarkdown: string; readonly subject: string } {
  const formattedAmount = formatMoney(input.amountPaidCents, input.currency);
  const subject =
    `Ticket sale: ${effectiveTitle} — ${String(input.quantity)} × ${formattedAmount}`.slice(0, 300);

  const lines = [
    "## Ticket sale",
    "",
    "A ticket purchase was confirmed.",
    "",
    `- **Event:** ${escapeMarkdown(effectiveTitle)}`,
  ];
  if (eventStartsAt) {
    lines.push(`- **Date:** ${formatEventDate(eventStartsAt, timezone)}`);
  }
  lines.push(
    `- **Quantity:** ${String(input.quantity)}`,
    `- **Amount paid:** ${formattedAmount}`,
    `- **Buyer:** ${escapeMarkdown(input.buyerName)} (${input.buyerEmail})`,
    `- **Order link:** [${input.orderUrl}](${input.orderUrl})`,
    "",
    `[View ticket orders in admin](${input.orderUrl})`,
  );

  return {
    contentMarkdown: lines.join("\n"),
    subject,
  };
}

export async function queueTicketSaleAlert(
  env: TicketSaleAlertEnv,
  input: TicketSaleAlertInput,
): Promise<Awaited<ReturnType<typeof queueAutomatedOrganizationCommunication>> | null> {
  if (!env.CONTROL_DB) return null;

  const profiles = await listOrganizationProfiles(env, input.organizationId);
  const recipients = await financialAlertRecipients(env.CONTROL_DB, input.organizationId, profiles);
  if (recipients.length === 0) return null;

  const { effectiveTitle, eventStartsAt, timezone } = await resolvePurchaseDetails(env, input);
  const { contentMarkdown, subject } = buildAlertContent(
    input,
    effectiveTitle,
    eventStartsAt,
    timezone,
  );
  const organizationOrigin = input.organizationOrigin ?? new URL(input.orderUrl).origin;
  const now = new Date().toISOString();
  const formattedAmount = formatMoney(input.amountPaidCents, input.currency);
  const inboxNotification = {
    body: `${input.buyerName} purchased ${String(input.quantity)} ticket${input.quantity === 1 ? "" : "s"} (${formattedAmount}).`.slice(
      0,
      1_000,
    ),
    destinationPath: "/admin/tickets",
    kind: "ticket_sale" as const,
    originalOccurredAt: now,
    sourceKey: `ticket-sale-alert:${input.purchaseId}`,
    title: `Ticket sale: ${effectiveTitle}`.slice(0, 200),
  };

  return queueAutomatedOrganizationCommunication(
    env,
    {
      actorUserId: input.actorUserId ?? "public_guest",
      organizationId: input.organizationId,
      organizationOrigin,
      requestId: input.requestId,
    },
    {
      contentMarkdown,
      dedupeKey: `ticket-sale-alert:${input.purchaseId}`,
      eventId: input.eventId,
      inboxNotification,
      recipients,
      subject,
    },
  );
}

export {
  buildDonationAlertContent,
  formatDonationPaymentMethod,
  queueDonationAlert,
  type DonationAlertEnv,
  type DonationAlertInput,
} from "./donationAlerts";
