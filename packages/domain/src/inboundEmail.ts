import type { CommunicationAudienceRequest } from "@choir/contracts";

const CROCKFORD_ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";
const ROUTING_TAG_SLUG_MAX_LENGTH = 40;
const ROUTING_TAG_ORG_SLUG_MAX_LENGTH = 18;
export const INBOUND_ROUTING_CODE_LENGTH = 8;

/**
 * Generate a random 8-character Crockford-style lowercase alphanumeric code
 * (~40 bits of entropy) suitable for subaddress routing tags.
 */
export function generateInboundRoutingCode(randomBytes?: Uint8Array): string {
  const bytes = randomBytes ?? crypto.getRandomValues(new Uint8Array(INBOUND_ROUTING_CODE_LENGTH));
  let code = "";
  for (let index = 0; index < INBOUND_ROUTING_CODE_LENGTH; index += 1) {
    const value = bytes[index] ?? 0;
    code += CROCKFORD_ALPHABET[value % CROCKFORD_ALPHABET.length] ?? "0";
  }
  return code;
}

function normalizeRoutingSlug(value: string, maxLength: number): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLength)
    .replace(/-+$/g, "");
}

/**
 * Build a human-readable, lowercase `[a-z0-9-]` subaddress routing tag:
 * `[<org-slug>-]<slug>-<code>`, bounded to <= 49 chars so `groups+<tag>` stays
 * well under the 64-character RFC 5321 local-part limit.
 */
export function buildInboundRoutingTag(
  label: string,
  randomCode?: string,
  organizationSlug?: string | null,
): string {
  const orgSlug = organizationSlug
    ? normalizeRoutingSlug(organizationSlug, ROUTING_TAG_ORG_SLUG_MAX_LENGTH)
    : "";
  const labelBudget = orgSlug
    ? Math.max(8, ROUTING_TAG_SLUG_MAX_LENGTH - orgSlug.length - 1)
    : ROUTING_TAG_SLUG_MAX_LENGTH;
  const labelSlug = normalizeRoutingSlug(label, labelBudget) || "group";
  const prefix = orgSlug ? `${orgSlug}-${labelSlug}` : labelSlug;
  const code = (randomCode ?? generateInboundRoutingCode())
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, INBOUND_ROUTING_CODE_LENGTH);
  const safeCode = code.length >= 4 ? code : generateInboundRoutingCode();
  return `${prefix}-${safeCode}`;
}

/**
 * Format a full RFC 5233 subaddressed email address from the environment's
 * base address (e.g., `groups@musicsite.org`) and an alias `routingTag`.
 */
export function formatInboundEmailAddress(
  baseAddress: string | null | undefined,
  routingTag: string,
): string | null {
  const trimmedBase = baseAddress?.trim().toLowerCase();
  const trimmedTag = routingTag.trim().toLowerCase();
  if (!trimmedBase || !trimmedTag) return null;
  const atIndex = trimmedBase.indexOf("@");
  if (atIndex <= 0 || atIndex !== trimmedBase.lastIndexOf("@")) return null;
  const local = trimmedBase.slice(0, atIndex);
  const domain = trimmedBase.slice(atIndex + 1);
  if (!local || !domain || local.includes("+")) return null;
  return `${local}+${trimmedTag}@${domain}`;
}

/**
 * Extract and normalize the `+tag` from an inbound envelope recipient address
 * only when the base local-part and domain match `expectedBaseAddress`.
 */
export function parseInboundRecipientTag(
  recipientAddress: string,
  expectedBaseAddress: string,
): string | null {
  const recipient = recipientAddress.trim().toLowerCase();
  const base = expectedBaseAddress.trim().toLowerCase();
  const recipientAt = recipient.indexOf("@");
  const baseAt = base.indexOf("@");
  if (
    recipientAt <= 0 ||
    recipientAt !== recipient.lastIndexOf("@") ||
    baseAt <= 0 ||
    baseAt !== base.lastIndexOf("@")
  ) {
    return null;
  }
  const recipientDomain = recipient.slice(recipientAt + 1);
  const baseDomain = base.slice(baseAt + 1);
  if (recipientDomain !== baseDomain) return null;

  const recipientLocal = recipient.slice(0, recipientAt);
  const baseLocal = base.slice(0, baseAt);
  const expectedPrefix = `${baseLocal}+`;
  if (!recipientLocal.startsWith(expectedPrefix)) return null;

  const tag = recipientLocal.slice(expectedPrefix.length);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(tag) || tag.length < 3 || tag.length > 64) {
    return null;
  }
  return tag;
}

export interface InboundEmailAliasTargetLike {
  readonly contactListId?: string | null | undefined;
  readonly contactListName?: string | null | undefined;
  readonly contactListUnavailable?: boolean | undefined;
  readonly eventId: string | null;
  readonly eventTitle?: string | null | undefined;
  readonly globalStatuses: readonly ("Active" | "Idle" | "Inactive")[];
  readonly kind: "event_rsvp" | "roster_group" | "contact_list";
  readonly rsvpFilter: "All" | "Yes" | "No" | "Pending";
  readonly voiceParts: readonly string[];
}

/**
 * Convert an Email-In Group Alias into the canonical CommunicationAudienceRequest
 * used by audience resolution and preview.
 */
export function audienceFromInboundEmailAlias(
  alias: InboundEmailAliasTargetLike,
): CommunicationAudienceRequest {
  if (alias.kind === "contact_list") {
    return {
      contactEmailStatus: null,
      contactIds: [],
      contactListIds: alias.contactListId ? [alias.contactListId] : [],
      contactSmsStatus: null,
      contactSource: null,
      eventId: null,
      globalStatuses: ["Active"],
      profileIds: [],
      rsvp: "All",
      targetAudiences: ["Contacts"],
      ticketBuyerMode: "marketing",
      voiceParts: [],
    };
  }
  return {
    contactEmailStatus: null,
    contactIds: [],
    contactListIds: [],
    contactSmsStatus: null,
    contactSource: null,
    eventId: alias.kind === "event_rsvp" ? alias.eventId : null,
    globalStatuses: [...alias.globalStatuses],
    profileIds: [],
    rsvp: alias.kind === "event_rsvp" ? alias.rsvpFilter : "All",
    targetAudiences: ["Members"],
    ticketBuyerMode: "marketing",
    voiceParts: [...alias.voiceParts],
  };
}

export function formatInboundRsvpFilterLabel(filter: "All" | "Yes" | "No" | "Pending"): string {
  switch (filter) {
    case "Yes":
      return "Attending (Yes)";
    case "No":
      return "Declined (No)";
    case "Pending":
      return "Pending";
    case "All":
      return "All RSVPs";
  }
}

export function summarizeInboundAliasTarget(
  alias: InboundEmailAliasTargetLike,
  formatVoiceParts?: (parts: readonly string[]) => string,
): string {
  if (alias.kind === "contact_list") {
    if (alias.contactListUnavailable) return "Contact list unavailable";
    const name = alias.contactListName?.trim();
    return name && name.length > 0 ? `Contact list: ${name}` : "Contact list";
  }
  const parts: string[] = [];
  if (alias.kind === "event_rsvp") {
    const title = alias.eventTitle?.trim();
    parts.push(title && title.length > 0 ? title : "Linked event");
    parts.push(formatInboundRsvpFilterLabel(alias.rsvpFilter));
  } else {
    const statuses = alias.globalStatuses
      .map((status) => (status === "Idle" ? "On Break" : status))
      .join(", ");
    parts.push(`${statuses.length > 0 ? statuses : "Active"} roster`);
  }
  if (alias.voiceParts.length > 0) {
    parts.push(formatVoiceParts ? formatVoiceParts(alias.voiceParts) : alias.voiceParts.join(", "));
  }
  return parts.join(" • ");
}
