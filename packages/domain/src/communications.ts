import { buildVenueMapsUrl } from "./venueMaps";
import {
  communicationEventInternalDetailsPlaceholderKeys,
  communicationRecipientNamePlaceholderKeys,
} from "./communicationPlaceholders";

export type CommunicationChannel = "Both" | "Email" | "SMS";
export type DeliveryChannel = "email" | "sms";
export type DeliveryStatus = "failed" | "processing" | "queued" | "sent" | "suppressed";
export type ProviderDeliveryStatus =
  "accepted" | "bounced" | "complained" | "deferred" | "delivered" | "failed" | "rejected";

export interface ReachableRecipient {
  readonly email: string;
  readonly phone: string;
}

export interface CommunicationReach {
  readonly audienceOverLimit: boolean;
  readonly both: number;
  readonly email: number;
  readonly sms: number;
  readonly ticketBuyerPurchasesOverLimit: number;
  readonly total: number;
  readonly undeliverableTicketBuyerPurchases: number;
  readonly unreachable: number;
}

export interface DeliveryRecord {
  readonly attempts: number;
  readonly channel: DeliveryChannel;
  readonly destination: string;
  readonly failureDetail: string;
  readonly providerStatus?: ProviderDeliveryStatus | null;
  readonly status: DeliveryStatus;
  readonly updatedAt: string;
}

interface ChannelCounts {
  failed: number;
  processing: number;
  queued: number;
  sent: number;
  suppressed: number;
  total: number;
}

interface ProviderCounts {
  accepted: number;
  bounced: number;
  complained: number;
  deferred: number;
  delivered: number;
  failed: number;
  rejected: number;
  total: number;
}

function available(recipient: ReachableRecipient, channel: CommunicationChannel): boolean {
  if (channel === "Email") return recipient.email.trim().length > 0;
  if (channel === "SMS") return recipient.phone.trim().length > 0;
  return recipient.email.trim().length > 0 || recipient.phone.trim().length > 0;
}

export function communicationReach(
  recipients: readonly ReachableRecipient[],
  channel: CommunicationChannel,
  undeliverableTicketBuyerPurchases = 0,
  ticketBuyerPurchasesOverLimit = 0,
  audienceOverLimit = false,
): CommunicationReach {
  let email = 0;
  let sms = 0;
  let both = 0;
  let unreachable = 0;
  for (const recipient of recipients) {
    const hasEmail = recipient.email.trim().length > 0;
    const hasSms = recipient.phone.trim().length > 0;
    if (hasEmail) email += 1;
    if (hasSms) sms += 1;
    if (hasEmail && hasSms) both += 1;
    if (!available(recipient, channel)) unreachable += 1;
  }
  return {
    audienceOverLimit,
    both,
    email,
    sms,
    ticketBuyerPurchasesOverLimit,
    total: recipients.length - unreachable,
    undeliverableTicketBuyerPurchases,
    unreachable,
  };
}

export interface CommunicationSetListItemLike {
  readonly title?: unknown;
  readonly type?: unknown;
}

export interface CommunicationSetListEventLike {
  readonly isCanceled?: boolean | undefined;
  readonly parentPerformanceId?: string | null | undefined;
  readonly setList: readonly CommunicationSetListItemLike[] | null | undefined;
  readonly setListApproved?: boolean | undefined;
  readonly type?: string | undefined;
}

function hasCommunicationSetListItems(
  items: readonly CommunicationSetListItemLike[] | null | undefined,
): boolean {
  return (items ?? []).some(
    (item) => typeof item.title === "string" && item.title.trim().length > 0,
  );
}

/**
 * Resolves the set list to render for `{setlist}` in communications.
 *
 * When the selected event is a Rehearsal linked to a parent Performance and
 * does not have its own published (`setListApproved`) non-empty set list,
 * falls back to the linked Performance's published set list (unless the
 * parent Performance is canceled).
 */
export function resolveCommunicationSetList(
  event: CommunicationSetListEventLike | null | undefined,
  parentPerformance?: CommunicationSetListEventLike | null,
): readonly CommunicationSetListItemLike[] {
  if (!event) return [];
  const eventItems = event.setList ?? [];
  const eventHasPublishedSetList =
    event.setListApproved === true && hasCommunicationSetListItems(eventItems);

  if (
    event.type === "Rehearsal" &&
    !eventHasPublishedSetList &&
    event.parentPerformanceId &&
    parentPerformance &&
    parentPerformance.isCanceled !== true &&
    parentPerformance.setListApproved === true &&
    hasCommunicationSetListItems(parentPerformance.setList)
  ) {
    return parentPerformance.setList ?? [];
  }

  return eventItems;
}

export function formatCommunicationSetList(
  items: readonly CommunicationSetListItemLike[] | null | undefined,
  emptyFallback = "Set list not published",
): string {
  let songNumber = 0;
  const lines: string[] = [];
  for (const item of items ?? []) {
    const title = typeof item.title === "string" ? item.title.trim() : "";
    if (!title) continue;
    if (item.type === "intermission") {
      lines.push(`— *${title}*`);
    } else {
      songNumber += 1;
      lines.push(`**${String(songNumber)}.** ${title}`);
    }
  }
  return lines.length > 0 ? lines.join("\n") : emptyFallback;
}

export const DEFAULT_COMMUNICATION_RENDER_BODY_LIMIT = 200_000;
export const DEFAULT_COMMUNICATION_RENDER_SUBJECT_LIMIT = 1_000;

export interface CommunicationRenderLimits {
  readonly body?: number | undefined;
  readonly subject?: number | undefined;
}

export interface RenderCommunicationTemplateOptions {
  readonly field?: "body" | "subject" | undefined;
  readonly maxLength?: number | undefined;
}

export class CommunicationRenderLimitError extends Error {
  readonly code = "communication_render_limit_exceeded" as const;
  readonly field: "body" | "subject";
  readonly limit: number;

  constructor(field: "body" | "subject", limit: number) {
    super(
      `Rendered communication ${field} exceeds the maximum length of ${String(limit)} characters.`,
    );
    this.name = "CommunicationRenderLimitError";
    this.field = field;
    this.limit = limit;
  }
}

export function replaceBoundedPattern(
  input: string,
  pattern: RegExp,
  replacer: (match: RegExpExecArray) => string,
  options: {
    readonly field?: "body" | "subject" | undefined;
    readonly limit: number;
  },
): string {
  const field = options.field ?? "body";
  const limit = options.limit;
  if (!Number.isFinite(limit) || limit < 0) {
    throw new CommunicationRenderLimitError(field, limit);
  }
  const flags = pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`;
  const regex = new RegExp(pattern.source, flags);
  const parts: string[] = [];
  let length = 0;
  let lastIndex = 0;

  const append = (part: string): void => {
    if (part.length > limit - length) {
      throw new CommunicationRenderLimitError(field, limit);
    }
    length += part.length;
    parts.push(part);
  };

  for (let match = regex.exec(input); match !== null; match = regex.exec(input)) {
    if (match.index > lastIndex) {
      append(input.slice(lastIndex, match.index));
    }
    append(replacer(match));
    lastIndex = match.index + match[0].length;
    if (match[0].length === 0) {
      regex.lastIndex += 1;
    }
  }

  if (lastIndex < input.length) {
    append(input.slice(lastIndex));
  }

  return parts.join("");
}

export interface CommunicationEventLocationInput {
  readonly location?: string | null | undefined;
  readonly venueAddress?: string | null | undefined;
  readonly venueName?: string | null | undefined;
}

export interface FormatCommunicationEventLocationOptions {
  readonly includeMapLink?: boolean | undefined;
}

function normalizeLocationSegment(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

function resolveLocationParts(
  venueName: string,
  venueAddress: string,
  location: string,
): { readonly displayName: string; readonly resolvedAddress: string } {
  if (!venueName) {
    if (!venueAddress) {
      return { displayName: location, resolvedAddress: "" };
    }
    return {
      displayName: location !== venueAddress ? location : "",
      resolvedAddress: venueAddress,
    };
  }
  return {
    displayName: venueName,
    resolvedAddress: venueAddress || (location && location !== venueName ? location : ""),
  };
}

export function formatCommunicationEventLocation(
  input: CommunicationEventLocationInput,
  options: FormatCommunicationEventLocationOptions = {},
): string {
  const venueName = normalizeLocationSegment(input.venueName);
  const venueAddress = normalizeLocationSegment(input.venueAddress);
  const location = normalizeLocationSegment(input.location);
  const { displayName, resolvedAddress } = resolveLocationParts(venueName, venueAddress, location);

  const locationText = [displayName, resolvedAddress].filter(Boolean).join(", ");
  if (!locationText) return "";

  const includeMapLink = options.includeMapLink ?? true;
  if (!includeMapLink) return locationText;

  const googleMapsUrl = buildVenueMapsUrl(displayName, resolvedAddress);
  if (!googleMapsUrl) return locationText;
  return `${locationText} ([Google Maps](${googleMapsUrl}))`;
}

/** Formats an event or refund timestamp with the weekday, full date, and short time in the Organization timezone. */
export function formatCommunicationEventDate(value: string, timezone: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "full",
    timeStyle: "short",
    timeZone: timezone,
  }).format(date);
}

/** Formats an ISO calendar date (`YYYY-MM-DD`) with the weekday and full date without timezone drift. */
export function formatCommunicationCalendarDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return value;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (
    !Number.isFinite(date.getTime()) ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() + 1 !== month ||
    date.getUTCDate() !== day
  ) {
    return value;
  }
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "full",
    timeZone: "UTC",
  }).format(date);
}

function stripEmptyEventDetailsSection(template: string): string {
  const replaced = template.replace(
    /(?:^|\n)#{1,6}[ \t]+(?:Event|Internal) details[ \t]*\n+[ \t]*\{\{?(?:eventInternalDetails|eventDetails)\}?\}[ \t]*(?=\n|$)/gi,
    "\n",
  );
  if (replaced === template) return template;
  return replaced.replace(/\n{3,}/g, "\n\n").trim();
}

function formatInlineListReplacement(value: string): string {
  const lines = value.split("\n");
  return lines
    .map((line, index) => {
      if (index === 0) return line;
      const trimmed = line.trim();
      return trimmed.length > 0 ? `  ${trimmed}` : "";
    })
    .join("\n");
}

export function renderCommunicationTemplate(
  template: string,
  recipientName: string,
  values: Readonly<Record<string, string>> = {},
  options: RenderCommunicationTemplateOptions = {},
): string {
  const field = options.field ?? "body";
  const limit =
    options.maxLength ??
    (field === "subject"
      ? DEFAULT_COMMUNICATION_RENDER_SUBJECT_LIMIT
      : DEFAULT_COMMUNICATION_RENDER_BODY_LIMIT);
  const replacements: Record<string, string> = { ...values };
  for (const key of communicationRecipientNamePlaceholderKeys) {
    replacements[key] = recipientName;
  }
  const hasEventInternalDetails = communicationEventInternalDetailsPlaceholderKeys.some((key) =>
    Object.prototype.hasOwnProperty.call(values, key),
  );
  let eventInternalDetailsValue = "";
  if (hasEventInternalDetails) {
    eventInternalDetailsValue = (values.eventInternalDetails ?? values.eventDetails ?? "").replace(
      /\r\n?/g,
      "\n",
    );
    for (const key of communicationEventInternalDetailsPlaceholderKeys) {
      replacements[key] = eventInternalDetailsValue;
    }
  }
  const sourceTemplate =
    hasEventInternalDetails && eventInternalDetailsValue.trim() === ""
      ? stripEmptyEventDetailsSection(template)
      : template;
  return replaceBoundedPattern(
    sourceTemplate,
    /\{\{([^{}]+)\}\}|\{([^{}]+)\}/g,
    (match) => {
      const name = match[1] ?? match[2];
      if (name === undefined) return match[0];
      const replacement = replacements[name];
      if (replacement === undefined) return match[0];
      if (
        field === "body" &&
        (name === "eventInternalDetails" || name === "eventDetails") &&
        replacement.includes("\n")
      ) {
        const lineStart = sourceTemplate.lastIndexOf("\n", match.index) + 1;
        const linePrefix = sourceTemplate.slice(lineStart, match.index);
        if (/^[ \t]*[-*][ \t]+/.test(linePrefix)) {
          return formatInlineListReplacement(replacement);
        }
      }
      return replacement;
    },
    { field, limit },
  );
}

export const ORGANIZATION_LOGO_RENDER_TOKEN = "\uE002ORGANIZATION_LOGO\uE003";

function escapeLogoHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function isSafeLogoUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0 || trimmed.startsWith("//") || /[\\\p{Cc}]/u.test(trimmed)) {
    return false;
  }
  if (trimmed.startsWith("/api/")) {
    try {
      const resolved = new URL(trimmed, "https://example.invalid");
      return resolved.origin === "https://example.invalid" && resolved.pathname.startsWith("/api/");
    } catch {
      return false;
    }
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function renderOrganizationLogoPlaceholder({
  channel,
  logoUrl,
  organizationName,
}: {
  readonly channel: DeliveryChannel;
  readonly logoUrl?: string | null;
  readonly organizationName: string;
}): string {
  if (channel === "sms") {
    return organizationName;
  }
  const escapedName = escapeLogoHtml(organizationName);
  const trimmedUrl = logoUrl?.trim() ?? "";
  if (trimmedUrl.length > 0 && isSafeLogoUrl(trimmedUrl)) {
    return `<img src="${escapeLogoHtml(trimmedUrl)}" alt="${escapedName}" style="max-width:200px;height:auto;display:block;" />`;
  }
  return `<span style="font-size:18px;font-weight:bold;color:#1b4d3e;">${escapedName}</span>`;
}

export function maskCommunicationDestination(
  destination: string,
  channel: DeliveryChannel,
): string {
  if (channel === "sms") {
    const digits = destination.replace(/\D/g, "");
    return `***${digits.slice(-4) || "****"}`;
  }
  const at = destination.indexOf("@");
  return at > 0 ? `${destination.slice(0, 1)}***${destination.slice(at)}` : "***";
}

export type CommunicationFailureCategory =
  | "authentication"
  | "invalid-destination"
  | "provider-rejected"
  | "rate-limit"
  | "timeout"
  | "unknown";

export type CommunicationDeliveryIssueKind =
  "bounced" | "complained" | "failed" | "provider_failed" | "rejected";

export function communicationDeliveryIssueKind(
  status: DeliveryStatus,
  providerStatus: ProviderDeliveryStatus | null | undefined,
): CommunicationDeliveryIssueKind | null {
  if (providerStatus === "bounced") return "bounced";
  if (providerStatus === "complained") return "complained";
  if (providerStatus === "rejected") return "rejected";
  if (providerStatus === "failed") return "provider_failed";
  if (status === "failed") return "failed";
  return null;
}

export function communicationDeliveryIssueLabel(kind: CommunicationDeliveryIssueKind): string {
  switch (kind) {
    case "bounced":
      return "Bounced";
    case "complained":
      return "Complained";
    case "rejected":
      return "Rejected";
    case "provider_failed":
      return "Provider failed";
    case "failed":
      return "Failed";
  }
}

export function communicationDeliveryIssueGuidance(input: {
  readonly category: CommunicationFailureCategory;
  readonly issueKind: CommunicationDeliveryIssueKind;
}): string {
  switch (input.issueKind) {
    case "bounced":
      return "Email bounced — check the address for typos or ask the recipient for an updated email.";
    case "complained":
      return "Recipient marked this as spam. Future emails are automatically suppressed.";
    case "rejected":
      return "Rejected by the email provider — verify the address or update it if needed.";
    case "provider_failed":
      return "The email provider could not deliver this message.";
    case "failed":
      switch (input.category) {
        case "rate-limit":
        case "timeout":
          return "Temporary delivery error — safe to retry failed deliveries.";
        case "invalid-destination":
          return "Destination could not be reached — check the email address or phone number.";
        case "authentication":
          return "Provider authentication failed — check email delivery settings before retrying.";
        case "provider-rejected":
          return "Rejected during sending — check the recipient address or email settings.";
        case "unknown":
          return "Delivery failed during sending — you can retry failed deliveries.";
      }
  }
}

export function communicationFailureCategory(detail: string): CommunicationFailureCategory {
  const normalized = detail.toLowerCase();
  if (/429|rate[- ]?limit|too many/.test(normalized)) return "rate-limit";
  if (/auth|credential|token|unauthorized/.test(normalized)) return "authentication";
  if (/timeout|timed out/.test(normalized)) return "timeout";
  if (/invalid|unsubscribe|bounce|undeliverable/.test(normalized)) return "invalid-destination";
  if (/reject|block|spam|provider/.test(normalized)) return "provider-rejected";
  return "unknown";
}

function emptyCounts(): ChannelCounts {
  return { failed: 0, processing: 0, queued: 0, sent: 0, suppressed: 0, total: 0 };
}

function emptyProviderCounts(): ProviderCounts {
  return {
    accepted: 0,
    bounced: 0,
    complained: 0,
    deferred: 0,
    delivered: 0,
    failed: 0,
    rejected: 0,
    total: 0,
  };
}

function increment(counts: ChannelCounts, status: DeliveryStatus): void {
  counts[status] += 1;
  counts.total += 1;
}

function incrementProvider(counts: ProviderCounts, status: ProviderDeliveryStatus): void {
  counts[status] += 1;
  counts.total += 1;
}

function deliveryState(counts: ChannelCounts) {
  if (counts.total === 0) return "tracking-unavailable" as const;
  if (counts.queued === counts.total) return "queued" as const;
  if (counts.queued > 0 || counts.processing > 0) return "sending" as const;
  if (counts.failed > 0 && counts.sent > 0) return "partial" as const;
  if (counts.failed > 0) return "failed" as const;
  return "sent" as const;
}

export function summarizeCommunicationDeliveries(
  messageId: string,
  records: readonly DeliveryRecord[],
) {
  const email = emptyCounts();
  const sms = emptyCounts();
  const provider = emptyProviderCounts();
  const failures = [];
  let hasMoreFailures = false;
  let lastActivity: string | null = null;
  for (const record of records) {
    increment(record.channel === "email" ? email : sms, record.status);
    if (record.providerStatus) incrementProvider(provider, record.providerStatus);
    if (!lastActivity || record.updatedAt > lastActivity) lastActivity = record.updatedAt;
    if (record.status === "failed") {
      if (failures.length < 20) {
        failures.push({
          attempts: record.attempts,
          category: communicationFailureCategory(record.failureDetail),
          channel: record.channel,
          lastSeen: record.updatedAt,
          maskedDestination: maskCommunicationDestination(record.destination, record.channel),
        });
      } else {
        hasMoreFailures = true;
      }
    }
  }
  const total = emptyCounts();
  for (const status of ["failed", "processing", "queued", "sent", "suppressed"] as const) {
    total[status] = email[status] + sms[status];
  }
  total.total = email.total + sms.total;
  return {
    email,
    failures,
    hasMoreFailures,
    lastActivity,
    messageId,
    provider,
    sms,
    state: deliveryState(total),
    total,
  };
}
