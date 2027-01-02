import { COMMUNICATION_RECIPIENTS_MAX } from "@choir/contracts";
import { primaryRosterContactSql } from "../organizationStore/rosterContact";
import type {
  communicationAudienceRequestSchema,
  CommunicationRecipientSubject,
} from "@choir/contracts";
import { z } from "zod";

import {
  audienceOperationSchema,
  type CandidateRow,
  type CommunicationAudienceStorage,
} from "./contracts";
import { allowedVoiceParts, identityMatches, trackOnlyVoiceParts } from "./shared";

type Audience = z.infer<typeof communicationAudienceRequestSchema>;

type AudienceStorage = CommunicationAudienceStorage;

interface AudienceCandidate {
  readonly displayName: string;
  readonly doNotEmail: boolean;
  readonly email: string | null;
  readonly emailSuppressed: boolean;
  readonly emailUnsubscribed: boolean;
  readonly phone: string | null;
  readonly profileId: string;
  readonly providerBounced: boolean;
  readonly smsSuppressed: boolean;
  readonly smsUnsubscribed: boolean;
  readonly subject: CommunicationRecipientSubject;
  readonly voicePart: string;
}

const AUDIENCE_MEMBER_LIMIT = COMMUNICATION_RECIPIENTS_MAX + 1;
const AUDIENCE_CONTACT_LIMIT = COMMUNICATION_RECIPIENTS_MAX;
const AUDIENCE_COMMERCE_LIMIT = COMMUNICATION_RECIPIENTS_MAX;
const AUDIENCE_TICKET_SERVICE_LIMIT = COMMUNICATION_RECIPIENTS_MAX;
// SQLite-backed Durable Objects permit 100 bound parameters per query.
const COMMERCE_LOOKUP_BATCH_SIZE = 100;

function placeholders(count: number): string {
  return Array.from({ length: count }, () => "?").join(", ");
}

function ticketBuyerEventFilter(audience: Audience): {
  readonly params: readonly unknown[];
  readonly sql: string;
} {
  const sourceEventIds = audience.ticketBuyerSourceEventIds ?? [];
  if (sourceEventIds.length > 0) {
    const ids = "SELECT value FROM json_each(?)";
    const asOf = new Date().toISOString();
    const eligibleEvents = `SELECT id FROM events
      WHERE type = 'Performance' AND is_archived = 0 AND is_canceled = 0
        AND starts_at < ? AND id IN (${ids})`;
    return {
      params: [asOf, JSON.stringify(sourceEventIds), asOf, JSON.stringify(sourceEventIds)],
      sql: `AND (p.event_id IN (${eligibleEvents}) OR EXISTS (
        SELECT 1 FROM ticket_bundle_allocations a
        WHERE a.purchase_id = p.id AND a.event_id IN (${eligibleEvents})
      ))`,
    };
  }
  if (audience.ticketBuyerPastEventsOnly) {
    const asOf = new Date().toISOString();
    const previousPerformances = `SELECT id FROM events
      WHERE type = 'Performance' AND is_archived = 0 AND is_canceled = 0 AND starts_at < ?`;
    return {
      params: [asOf, asOf],
      sql: `AND (p.event_id IN (${previousPerformances}) OR EXISTS (
        SELECT 1 FROM ticket_bundle_allocations a
        WHERE a.purchase_id = p.id AND a.event_id IN (${previousPerformances})
      ))`,
    };
  }
  if (audience.eventId !== null) {
    return {
      params: [audience.eventId, audience.eventId],
      sql: `AND (p.event_id = ? OR EXISTS (
        SELECT 1 FROM ticket_bundle_allocations a
        WHERE a.purchase_id = p.id AND a.event_id = ?
      ))`,
    };
  }
  return { params: [], sql: "" };
}

function ticketBuyerExclusionFilter(
  audience: Audience,
  normalizedEmailExpression: string,
  contactIdExpression: string,
): { readonly params: readonly unknown[]; readonly sql: string } {
  const eventId = audience.excludeTicketBuyersForEventId;
  if (!eventId) return { params: [], sql: "" };
  return {
    params: [eventId, eventId],
    sql: `AND NOT EXISTS (
      SELECT 1 FROM ticket_purchases excluded
      WHERE excluded.event_id = ? AND excluded.status = 'paid'
        AND (excluded.contact_id = ${contactIdExpression}
          OR excluded.normalized_buyer_email = ${normalizedEmailExpression})
    ) AND NOT EXISTS (
      SELECT 1 FROM ticket_bundle_allocations excluded_allocation
      JOIN ticket_purchases excluded ON excluded.id = excluded_allocation.purchase_id
      WHERE excluded_allocation.event_id = ? AND excluded.status = 'paid'
        AND (excluded.contact_id = ${contactIdExpression}
          OR excluded.normalized_buyer_email = ${normalizedEmailExpression})
    )`,
  };
}

function batches<T>(values: readonly T[]): T[][] {
  const result: T[][] = [];
  for (let offset = 0; offset < values.length; offset += COMMERCE_LOOKUP_BATCH_SIZE) {
    result.push(values.slice(offset, offset + COMMERCE_LOOKUP_BATCH_SIZE));
  }
  return result;
}

interface CommerceTransactionRow {
  readonly [column: string]: SqlStorageValue;
  readonly buyerEmail: string;
  readonly buyerName: string;
  readonly contactId: string | null;
  readonly id: string;
}

interface CommerceContactRow {
  readonly [column: string]: SqlStorageValue;
  readonly displayName: string | null;
  readonly email: string | null;
  readonly emailSource: string | null;
  readonly emailStatus: string | null;
  readonly id: string;
  readonly phone: string | null;
  readonly profileId: string | null;
  readonly smsStatus: string | null;
}

function normalizeCommerceEmail(value: string | null): string | null {
  if (value === null) return null;
  const normalized = value.trim().toLowerCase();
  return normalized.length === 0 ? null : normalized;
}

function readCommerceContactsByIds(
  storage: AudienceStorage,
  contactIds: readonly string[],
): ReadonlyMap<string, CommerceContactRow> {
  const rows = new Map<string, CommerceContactRow>();
  const unique = [...new Set(contactIds.filter((id) => id !== ""))];
  if (unique.length === 0) return rows;
  for (const batch of batches(unique)) {
    for (const row of storage.sql
      .exec<CommerceContactRow>(
        `SELECT c.id, c.display_name AS displayName, c.email, c.phone,
          c.profile_id AS profileId,
          email_pref.status AS emailStatus, email_pref.source AS emailSource,
          sms_pref.status AS smsStatus
         FROM contacts c
         LEFT JOIN contact_communication_preferences email_pref
           ON email_pref.contact_id = c.id AND email_pref.channel = 'email'
         LEFT JOIN contact_communication_preferences sms_pref
           ON sms_pref.contact_id = c.id AND sms_pref.channel = 'sms'
         WHERE c.id IN (${placeholders(batch.length)})`,
        ...batch,
      )
      .toArray()) {
      rows.set(row.id, row);
    }
  }
  return rows;
}

function readCommerceContactsByEmails(
  storage: AudienceStorage,
  normalizedEmails: readonly string[],
): ReadonlyMap<string, CommerceContactRow> {
  const rows = new Map<string, CommerceContactRow>();
  const unique = [...new Set(normalizedEmails.filter((email) => email !== ""))];
  if (unique.length === 0) return rows;
  for (const batch of batches(unique)) {
    for (const row of storage.sql
      .exec<CommerceContactRow & { readonly normalizedEmail: string | null }>(
        `SELECT c.id, c.display_name AS displayName, c.email, c.phone,
          c.profile_id AS profileId, c.normalized_email AS normalizedEmail,
          email_pref.status AS emailStatus, email_pref.source AS emailSource,
          sms_pref.status AS smsStatus
         FROM contacts c
         LEFT JOIN contact_communication_preferences email_pref
           ON email_pref.contact_id = c.id AND email_pref.channel = 'email'
         LEFT JOIN contact_communication_preferences sms_pref
           ON sms_pref.contact_id = c.id AND sms_pref.channel = 'sms'
         WHERE c.normalized_email IN (${placeholders(batch.length)})`,
        ...batch,
      )
      .toArray()) {
      const key = row.normalizedEmail?.trim().toLowerCase() ?? "";
      if (key !== "" && !rows.has(key)) rows.set(key, row);
    }
  }
  return rows;
}

/**
 * Phase 9 commerce → Contact resolution.
 *
 * Ticket Buyer and Donor audiences resolve through Contacts instead of
 * treating transaction IDs as profile IDs. Each paid transaction links via
 * its stored `contact_id` (written by checkout and the Section 8 backfill);
 * rows that predate the link fall back to an indexed normalized-email match
 * within this Organization. Transactions with no resolvable Contact are
 * skipped rather than minted as pseudo-profile recipients, so a purchase or
 * donation ID can never appear as a `profileId` carrier again.
 *
 * The emitted candidate carries a `{ kind: "contact" }` subject with the
 * Contact ID as carrier, the Contact's canonical email/phone, and the
 * Contact's preference plus linked-profile suppression flags. The audience
 * label ("Ticket Buyer"/"Donor") is preserved as `voicePart` for reach
 * previews; destination dedupe with suppression precedence still happens in
 * the caller merge step. Historical deliveries keep their stored
 * `ticket_purchase`/`donation` subjects readable via the legacy adapter.
 */
interface CommerceSelection {
  readonly row: CommerceTransactionRow;
  readonly ticketBuyerMode: Audience["ticketBuyerMode"];
  readonly voicePart: "Donor" | "Ticket Buyer";
}

interface CommerceSelections {
  readonly audienceOverLimit: boolean;
  readonly selections: CommerceSelection[];
  readonly ticketBuyerPurchasesOverLimit: number;
}

function ticketBuyerServiceOverflow(storage: AudienceStorage, audience: Audience): number {
  if (audience.ticketBuyerMode !== "ticket_service" || audience.eventId === null) return 0;
  const matchingPurchases = storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly count: number }>(
      `SELECT COUNT(*) AS count FROM ticket_purchases p
       WHERE p.status = 'paid' AND (p.event_id = ? OR EXISTS (
         SELECT 1 FROM ticket_bundle_allocations a
         WHERE a.purchase_id = p.id AND a.event_id = ?
       ))`,
      audience.eventId,
      audience.eventId,
    )
    .toArray()
    .at(0)?.count;
  return Math.max(0, (matchingPurchases ?? 0) - AUDIENCE_TICKET_SERVICE_LIMIT);
}

function readTicketBuyerSelections(
  storage: AudienceStorage,
  audience: Audience,
): CommerceSelections {
  if (!audience.targetAudiences.includes("Ticket Buyers")) {
    return { audienceOverLimit: false, selections: [], ticketBuyerPurchasesOverLimit: 0 };
  }
  const isTicketService = audience.ticketBuyerMode === "ticket_service";
  const eventFilter = ticketBuyerEventFilter(audience);
  const exclusionFilter = ticketBuyerExclusionFilter(
    audience,
    "p.normalized_buyer_email",
    "p.contact_id",
  );
  const ticketConsent = isTicketService ? "" : "AND p.marketing_opt_in = 1";
  let ticketBuyerPurchasesOverLimit = ticketBuyerServiceOverflow(storage, audience);
  const ticketRows = storage.sql
    .exec<CommerceTransactionRow>(
      `SELECT p.id, p.buyer_name AS buyerName, p.buyer_email AS buyerEmail,
        p.contact_id AS contactId
       FROM ticket_purchases p
       WHERE p.status = 'paid' ${ticketConsent} ${eventFilter.sql} ${exclusionFilter.sql}
       ORDER BY p.buyer_name COLLATE NOCASE, p.id LIMIT ${String(AUDIENCE_COMMERCE_LIMIT + 1)}`,
      ...eventFilter.params,
      ...exclusionFilter.params,
    )
    .toArray();
  const overLimit = ticketRows.length > AUDIENCE_COMMERCE_LIMIT;
  if (isTicketService && overLimit) {
    ticketBuyerPurchasesOverLimit = Math.max(ticketBuyerPurchasesOverLimit, 1);
  }
  const selectedRows = ticketRows.slice(0, AUDIENCE_COMMERCE_LIMIT);
  return {
    audienceOverLimit: !isTicketService && overLimit,
    selections: selectedRows.map((row) => ({
      row,
      ticketBuyerMode: audience.ticketBuyerMode,
      voicePart: "Ticket Buyer",
    })),
    ticketBuyerPurchasesOverLimit,
  };
}

function readCommerceSelections(storage: AudienceStorage, audience: Audience): CommerceSelections {
  const ticketBuyerSelections = readTicketBuyerSelections(storage, audience);
  const selections = [...ticketBuyerSelections.selections];
  let audienceOverLimit = ticketBuyerSelections.audienceOverLimit;
  if (audience.targetAudiences.includes("Donors")) {
    const donorRows = storage.sql
      .exec<CommerceTransactionRow>(
        `SELECT d.id, d.buyer_name AS buyerName, d.buyer_email AS buyerEmail,
          d.contact_id AS contactId
         FROM donations d
         WHERE d.status = 'paid' AND d.marketing_consent = 1
         ORDER BY d.buyer_name COLLATE NOCASE, d.id LIMIT ${String(AUDIENCE_COMMERCE_LIMIT + 1)}`,
      )
      .toArray();
    audienceOverLimit = audienceOverLimit || donorRows.length > AUDIENCE_COMMERCE_LIMIT;
    for (const row of donorRows.slice(0, AUDIENCE_COMMERCE_LIMIT)) {
      selections.push({ row, ticketBuyerMode: "marketing", voicePart: "Donor" });
    }
  }
  return {
    audienceOverLimit,
    selections,
    ticketBuyerPurchasesOverLimit: ticketBuyerSelections.ticketBuyerPurchasesOverLimit,
  };
}

interface ResolvedCommerceContacts {
  readonly byEmail: ReadonlyMap<string, CommerceContactRow>;
  readonly byId: ReadonlyMap<string, CommerceContactRow>;
  readonly linkedFlags: ReadonlyMap<string, ProfileSuppressionFlags>;
}

function resolveCommerceContacts(
  storage: AudienceStorage,
  selections: readonly CommerceSelection[],
): ResolvedCommerceContacts {
  const directIds = selections
    .map(({ row }) => row.contactId)
    .filter((value): value is string => value !== null && value !== "");
  const fallbackEmails = selections
    .filter(({ row }) => row.contactId === null || row.contactId === "")
    .map(({ row }) => normalizeCommerceEmail(row.buyerEmail))
    .filter((value): value is string => value !== null);
  const byId = readCommerceContactsByIds(storage, directIds);
  const byEmail = readCommerceContactsByEmails(storage, fallbackEmails);
  const linkedProfileIds = [...byId.values(), ...byEmail.values()]
    .map((row) => row.profileId)
    .filter((value): value is string => value !== null && value !== "");
  return { byEmail, byId, linkedFlags: readLinkedProfileFlags(storage, linkedProfileIds) };
}

function resolveCommerceContact(
  selection: CommerceSelection,
  resolved: ResolvedCommerceContacts,
): CommerceContactRow | undefined {
  const { row } = selection;
  if (row.contactId !== null && row.contactId !== "") {
    const direct = resolved.byId.get(row.contactId);
    if (direct !== undefined) return direct;
  }
  const fallbackKey = normalizeCommerceEmail(row.buyerEmail);
  return fallbackKey === null ? undefined : resolved.byEmail.get(fallbackKey);
}

interface CommerceDestination {
  readonly email: string | null;
  readonly phone: string | null;
}

function commerceCandidateDestination(
  contact: CommerceContactRow,
  fallbackEmail: string,
): CommerceDestination | null {
  const email = contact.email ?? fallbackEmail;
  const normalized = normalizeCommerceEmail(email);
  const phone = contact.phone;
  if (normalized === null && (phone === null || phone === "")) return null;
  return { email, phone };
}

function isTicketServiceSelection(selection: CommerceSelection): boolean {
  return selection.voicePart === "Ticket Buyer" && selection.ticketBuyerMode === "ticket_service";
}

function canDeliverTicketServiceEmail(selection: CommerceSelection, email: string | null): boolean {
  return !isTicketServiceSelection(selection) || z.email().safeParse(email?.trim()).success;
}

function isProviderSuppressedContact(contact: CommerceContactRow): boolean {
  return (
    contact.emailStatus === "unsubscribed" &&
    (contact.emailSource === "provider_bounce" || contact.emailSource === "provider_complaint")
  );
}

function contactEmailUnsubscribed(isTicketService: boolean, contact: CommerceContactRow): boolean {
  return isTicketService ? false : contact.emailStatus === "unsubscribed";
}

function contactHasProviderBounce(
  linked: ProfileSuppressionFlags | undefined,
  contact: CommerceContactRow,
): boolean {
  return (linked?.providerBounced ?? false) || isProviderSuppressedContact(contact);
}

function toCommerceCandidate(
  selection: CommerceSelection,
  contact: CommerceContactRow,
  linkedFlags: ReadonlyMap<string, ProfileSuppressionFlags>,
): AudienceCandidate | null {
  const destination = commerceCandidateDestination(contact, selection.row.buyerEmail);
  if (!destination || !canDeliverTicketServiceEmail(selection, destination.email)) return null;
  const isTicketService = isTicketServiceSelection(selection);
  const linked = contact.profileId ? linkedFlags.get(contact.profileId) : undefined;
  return {
    displayName: contact.displayName ?? selection.row.buyerName,
    doNotEmail: linked?.doNotEmail ?? false,
    email: destination.email,
    emailSuppressed: linked?.emailSuppressed ?? false,
    emailUnsubscribed: contactEmailUnsubscribed(isTicketService, contact),
    phone: destination.phone,
    profileId: contact.id,
    providerBounced: contactHasProviderBounce(linked, contact),
    smsSuppressed: linked?.smsSuppressed ?? false,
    smsUnsubscribed: contact.smsStatus === "unsubscribed",
    subject: { kind: "contact", contactId: contact.id } as const,
    voicePart: selection.voicePart,
  };
}

interface CommerceRecipientResolution {
  readonly audienceOverLimit: boolean;
  readonly recipients: AudienceCandidate[];
  readonly ticketBuyerPurchasesOverLimit: number;
  readonly undeliverableTicketBuyerPurchases: number;
}

function commerceRecipients(
  storage: AudienceStorage,
  audience: Audience,
): CommerceRecipientResolution {
  const selectionResult = readCommerceSelections(storage, audience);
  const selections = selectionResult.selections;
  if (selections.length === 0) {
    return {
      audienceOverLimit: selectionResult.audienceOverLimit,
      recipients: [],
      ticketBuyerPurchasesOverLimit: selectionResult.ticketBuyerPurchasesOverLimit,
      undeliverableTicketBuyerPurchases: 0,
    };
  }
  // Keep duplicate candidates through this boundary so the caller's
  // normalized-destination Map merges suppression flags from every Contact.
  const resolved = resolveCommerceContacts(storage, selections);
  const recipients: AudienceCandidate[] = [];
  let undeliverableTicketBuyerPurchases = 0;
  for (const selection of selections) {
    const contact = resolveCommerceContact(selection, resolved);
    const candidate = contact
      ? toCommerceCandidate(selection, contact, resolved.linkedFlags)
      : null;
    if (!candidate) {
      if (
        selection.voicePart === "Ticket Buyer" &&
        selection.ticketBuyerMode === "ticket_service"
      ) {
        undeliverableTicketBuyerPurchases += 1;
      }
      continue;
    }
    recipients.push(candidate);
  }
  return {
    audienceOverLimit: selectionResult.audienceOverLimit,
    recipients,
    ticketBuyerPurchasesOverLimit: selectionResult.ticketBuyerPurchasesOverLimit,
    undeliverableTicketBuyerPurchases,
  };
}

interface ContactCandidateRow {
  readonly [column: string]: SqlStorageValue;
  readonly displayName: string | null;
  readonly email: string | null;
  readonly emailStatus: string | null;
  readonly id: string;
  readonly phone: string | null;
  readonly profileId: string | null;
  readonly smsStatus: string | null;
  readonly source: string | null;
}

function contactSelectionSql(audience: Audience): {
  readonly params: unknown[];
  readonly sql: string;
} {
  const { contactIds, contactListIds } = audience;
  // Bind bounded selections as JSON so large lists stay within SQLite's parameter limit.
  if (contactListIds.length > 0 && contactIds.length > 0) {
    return {
      params: [JSON.stringify(contactListIds), JSON.stringify(contactIds)],
      sql: `(EXISTS (SELECT 1 FROM contact_list_memberships m WHERE m.contact_id = c.id AND m.list_id IN (SELECT value FROM json_each(?))) OR c.id IN (SELECT value FROM json_each(?)))`,
    };
  }
  if (contactListIds.length > 0) {
    return {
      params: [JSON.stringify(contactListIds)],
      sql: `EXISTS (SELECT 1 FROM contact_list_memberships m WHERE m.contact_id = c.id AND m.list_id IN (SELECT value FROM json_each(?)))`,
    };
  }
  if (contactIds.length > 0) {
    return {
      params: [JSON.stringify(contactIds)],
      sql: `c.id IN (SELECT value FROM json_each(?))`,
    };
  }
  return { params: [], sql: "1 = 1" };
}

interface ProfileSuppressionFlags {
  readonly doNotEmail: boolean;
  readonly emailSuppressed: boolean;
  readonly providerBounced: boolean;
  readonly smsSuppressed: boolean;
}

/**
 * Resolves suppression/unsubscribe state for contacts linked to profiles.
 * Bounded IN-query batches avoid per-contact N+1 reads; unknown IDs yield no
 * flags. Contact preference state is read from the candidate row itself.
 */
function readLinkedProfileFlags(
  storage: AudienceStorage,
  profileIds: readonly string[],
): ReadonlyMap<string, ProfileSuppressionFlags> {
  const flags = new Map<string, ProfileSuppressionFlags>();
  if (profileIds.length === 0) return flags;
  const unique = [...new Set(profileIds)];
  for (const batch of batches(unique)) {
    const profileRows = storage.sql
      .exec<{
        readonly [column: string]: SqlStorageValue;
        readonly doNotEmail: number;
        readonly id: string;
        readonly lastBounceAt: string;
        readonly providerSuppressed: number;
      }>(
        `SELECT id, do_not_email AS doNotEmail,
          provider_email_suppressed AS providerSuppressed,
          last_bounce_at AS lastBounceAt
         FROM profiles WHERE id IN (${placeholders(batch.length)})`,
        ...batch,
      )
      .toArray();
    for (const row of profileRows) {
      flags.set(row.id, {
        doNotEmail: row.doNotEmail === 1,
        emailSuppressed: false,
        providerBounced: row.providerSuppressed === 1 || row.lastBounceAt !== "",
        smsSuppressed: false,
      });
    }
    const suppressionRows = storage.sql
      .exec<{
        readonly [column: string]: SqlStorageValue;
        readonly channel: string;
        readonly profileId: string;
      }>(
        `SELECT profile_id AS profileId, channel FROM communication_suppressions
         WHERE active = 1 AND profile_id IN (${placeholders(batch.length)})`,
        ...batch,
      )
      .toArray();
    for (const row of suppressionRows) {
      const current = flags.get(row.profileId) ?? {
        doNotEmail: false,
        emailSuppressed: false,
        providerBounced: false,
        smsSuppressed: false,
      };
      flags.set(row.profileId, {
        ...current,
        emailSuppressed: current.emailSuppressed || row.channel === "email",
        smsSuppressed: current.smsSuppressed || row.channel === "sms",
      });
    }
  }
  return flags;
}

interface ContactRecipientResolution {
  readonly overLimit: boolean;
  readonly recipients: AudienceCandidate[];
}

function contactRecipients(
  storage: AudienceStorage,
  audience: Audience,
): ContactRecipientResolution {
  if (!audience.targetAudiences.includes("Contacts")) return { overLimit: false, recipients: [] };
  const selection = contactSelectionSql(audience);
  const where: string[] = [selection.sql];
  const params: unknown[] = [...selection.params];
  const purchaserExclusion = ticketBuyerExclusionFilter(audience, "c.normalized_email", "c.id");
  if (purchaserExclusion.sql) {
    where.push(purchaserExclusion.sql.replace(/^AND /, ""));
    params.push(...purchaserExclusion.params);
  }
  if (audience.contactSource !== null) {
    where.push("c.source = ?");
    params.push(audience.contactSource);
  }
  if (audience.contactEmailStatus !== null) {
    where.push(
      `EXISTS (SELECT 1 FROM contact_communication_preferences p WHERE p.contact_id = c.id AND p.channel = 'email' AND p.status = ?)`,
    );
    params.push(audience.contactEmailStatus);
  }
  if (audience.contactSmsStatus !== null) {
    where.push(
      `EXISTS (SELECT 1 FROM contact_communication_preferences p WHERE p.contact_id = c.id AND p.channel = 'sms' AND p.status = ?)`,
    );
    params.push(audience.contactSmsStatus);
  }
  const rows = storage.sql
    .exec<ContactCandidateRow>(
      `SELECT c.id, c.display_name AS displayName, c.email, c.phone,
        c.profile_id AS profileId, c.source,
        email_pref.status AS emailStatus, sms_pref.status AS smsStatus
       FROM contacts c
       LEFT JOIN contact_communication_preferences email_pref
         ON email_pref.contact_id = c.id AND email_pref.channel = 'email'
       LEFT JOIN contact_communication_preferences sms_pref
         ON sms_pref.contact_id = c.id AND sms_pref.channel = 'sms'
       WHERE ${where.join(" AND ")}
       ORDER BY c.display_name COLLATE NOCASE, c.id LIMIT ${String(AUDIENCE_CONTACT_LIMIT + 1)}`,
      ...params,
    )
    .toArray();
  const overLimit = rows.length > AUDIENCE_CONTACT_LIMIT;
  const selectedRows = rows.slice(0, AUDIENCE_CONTACT_LIMIT);
  // Foreign list/contact IDs from another Organization simply match nothing:
  // storage is Organization-scoped, so cross-tenant audience IDs stay empty.
  const linkedProfileIds = selectedRows
    .map((row) => row.profileId)
    .filter((value): value is string => value !== null && value !== "");
  const linkedFlags = readLinkedProfileFlags(storage, linkedProfileIds);
  const recipients = selectedRows.map((row) => {
    const linked = row.profileId ? linkedFlags.get(row.profileId) : undefined;
    return {
      displayName: row.displayName ?? row.email ?? row.phone ?? "Contact",
      doNotEmail: linked?.doNotEmail ?? false,
      email: row.email,
      emailSuppressed: linked?.emailSuppressed ?? false,
      emailUnsubscribed: row.emailStatus === "unsubscribed",
      phone: row.phone,
      profileId: row.id,
      providerBounced: linked?.providerBounced ?? false,
      smsSuppressed: linked?.smsSuppressed ?? false,
      smsUnsubscribed: row.smsStatus === "unsubscribed",
      subject: { kind: "contact", contactId: row.id } as const,
      voicePart: "Contacts",
    };
  });
  return { overLimit, recipients };
}

interface MemberCandidateRow extends CandidateRow {
  readonly contactId: string | null;
  readonly emailStatus: string | null;
  readonly smsStatus: string | null;
  readonly lastBounceAt: string;
  readonly providerSuppressed: number;
  readonly smsSuppressed: number;
}

function memberRecipients(storage: AudienceStorage, audience: Audience): AudienceCandidate[] {
  if (!audience.targetAudiences.includes("Members")) return [];
  const requestedVoiceParts = allowedVoiceParts(storage, audience.voiceParts);
  const excludedVoiceParts = trackOnlyVoiceParts(storage);
  const rows = storage.sql
    .exec<MemberCandidateRow>(
      `SELECT p.id, p.display_name AS displayName, c.email, c.id AS contactId,
          email_pref.status AS emailStatus, sms_pref.status AS smsStatus, p.phone,
          p.voice_part AS voicePart, p.global_status AS globalStatus, p.do_not_email AS doNotEmail,
          p.provider_email_suppressed AS providerSuppressed, p.last_bounce_at AS lastBounceAt,
          EXISTS (
            SELECT 1 FROM communication_suppressions s
            WHERE s.profile_id = p.id AND s.channel = 'email' AND s.active = 1
          ) AS emailSuppressed,
          EXISTS (
            SELECT 1 FROM communication_suppressions s
            WHERE s.profile_id = p.id AND s.channel = 'sms' AND s.active = 1
          ) AS smsSuppressed,
          COALESCE(r.rsvp, 'Pending') AS rsvp
         FROM profiles p
         LEFT JOIN contacts c ON c.id = ${primaryRosterContactSql}
         LEFT JOIN contact_communication_preferences email_pref ON email_pref.contact_id = c.id AND email_pref.channel = 'email'
         LEFT JOIN contact_communication_preferences sms_pref ON sms_pref.contact_id = c.id AND sms_pref.channel = 'sms'
         LEFT JOIN event_rosters r ON r.profile_id = p.id AND r.event_id = ?
         WHERE (? = '[]' OR p.id IN (SELECT value FROM json_each(?)))
           AND p.global_status IN (SELECT value FROM json_each(?))
           AND p.voice_part NOT IN (SELECT value FROM json_each(?))
           AND (? IS NULL OR p.voice_part IN (SELECT value FROM json_each(?)))
           AND (? = 1 OR COALESCE(r.rsvp, 'Pending') = ?)
         ORDER BY p.display_name COLLATE NOCASE, p.id LIMIT ${String(AUDIENCE_MEMBER_LIMIT)}`,
      audience.eventId ?? "",
      JSON.stringify(audience.profileIds),
      JSON.stringify(audience.profileIds),
      JSON.stringify(audience.globalStatuses),
      JSON.stringify([...excludedVoiceParts]),
      requestedVoiceParts ? JSON.stringify([...requestedVoiceParts]) : null,
      JSON.stringify(requestedVoiceParts ? [...requestedVoiceParts] : []),
      !audience.eventId || audience.rsvp === "All" ? 1 : 0,
      audience.rsvp,
    )
    .toArray();
  const requestedProfiles = audience.profileIds.length > 0 ? new Set(audience.profileIds) : null;
  const statuses = new Set(audience.globalStatuses);
  return rows
    .filter(({ id }) => !requestedProfiles || requestedProfiles.has(id))
    .filter(({ globalStatus }) => statuses.has(globalStatus))
    .filter(({ voicePart }) => !excludedVoiceParts.has(voicePart))
    .filter(({ voicePart }) => !requestedVoiceParts || requestedVoiceParts.has(voicePart))
    .filter(({ rsvp }) => !audience.eventId || audience.rsvp === "All" || audience.rsvp === rsvp)
    .map(
      ({
        displayName,
        doNotEmail,
        email,
        emailSuppressed,
        emailStatus,
        smsStatus,
        contactId,
        id,
        phone,
        smsSuppressed,
        voicePart,
        lastBounceAt,
        providerSuppressed,
      }) => ({
        displayName,
        doNotEmail: doNotEmail === 1,
        email,
        emailSuppressed: emailSuppressed === 1,
        emailUnsubscribed: emailStatus === "unsubscribed",
        phone,
        profileId: id,
        providerBounced: providerSuppressed === 1 || lastBounceAt !== "",
        smsSuppressed: smsSuppressed === 1,
        smsUnsubscribed: contactId !== null && smsStatus !== "subscribed",
        subject: { kind: "profile", profileId: id } as const,
        voicePart,
      }),
    );
}

function alwaysIncludedEmailRecipients(
  storage: AudienceStorage,
  existingMembers: readonly AudienceCandidate[],
): AudienceCandidate[] {
  const existingIds = new Set(existingMembers.map(({ profileId }) => profileId));
  const rows = storage.sql
    .exec<MemberCandidateRow>(
      `SELECT p.id, p.display_name AS displayName, c.email, c.id AS contactId,
          email_pref.status AS emailStatus, sms_pref.status AS smsStatus, '' AS phone,
          p.voice_part AS voicePart, p.global_status AS globalStatus, p.do_not_email AS doNotEmail,
          p.provider_email_suppressed AS providerSuppressed, p.last_bounce_at AS lastBounceAt,
          EXISTS (
            SELECT 1 FROM communication_suppressions s
            WHERE s.profile_id = p.id AND s.channel = 'email' AND s.active = 1
          ) AS emailSuppressed,
          0 AS smsSuppressed,
          'Pending' AS rsvp
         FROM profiles p
         LEFT JOIN contacts c ON c.id = ${primaryRosterContactSql}
         LEFT JOIN contact_communication_preferences email_pref ON email_pref.contact_id = c.id AND email_pref.channel = 'email'
         LEFT JOIN contact_communication_preferences sms_pref ON sms_pref.contact_id = c.id AND sms_pref.channel = 'sms'
         WHERE p.receive_all_communications = 1
           AND p.global_status = 'Active'
           AND p.do_not_email = 0
         ORDER BY p.display_name COLLATE NOCASE, p.id LIMIT ${String(AUDIENCE_MEMBER_LIMIT)}`,
    )
    .toArray();
  return rows
    .filter(({ id }) => !existingIds.has(id))
    .map(
      ({
        displayName,
        doNotEmail,
        email,
        emailSuppressed,
        emailStatus,
        id,
        voicePart,
        lastBounceAt,
        providerSuppressed,
      }) => ({
        displayName,
        doNotEmail: doNotEmail === 1,
        email,
        emailSuppressed: emailSuppressed === 1,
        emailUnsubscribed: emailStatus === "unsubscribed",
        phone: "",
        profileId: id,
        providerBounced: providerSuppressed === 1 || lastBounceAt !== "",
        smsSuppressed: false,
        smsUnsubscribed: true,
        subject: { kind: "profile", profileId: id } as const,
        voicePart,
      }),
    );
}

export async function resolveCommunicationAudienceFromStore(
  storage: AudienceStorage,
  request: Request,
): Promise<Response> {
  const parsed = audienceOperationSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return Response.json({ code: "invalid_communication_audience" }, { status: 400 });
  const { audience, includeEmailCopies, organizationId } = parsed.data;
  if (!identityMatches(storage, organizationId))
    return Response.json({ code: "organization_not_found" }, { status: 404 });
  // Each selected audience is built independently; destination dedupe with
  // suppression precedence happens in the caller merge step (Map-keyed, no
  // .find scans over the growing recipient list).
  const commerce = commerceRecipients(storage, audience);
  const contacts = contactRecipients(storage, audience);
  const members = memberRecipients(storage, audience);
  const primaryCount = members.length + contacts.recipients.length + commerce.recipients.length;
  const isTargetedIndividuals = audience.profileIds.length > 0 || audience.contactIds.length > 0;
  const emailCopies =
    includeEmailCopies && primaryCount > 0 && !isTargetedIndividuals
      ? alwaysIncludedEmailRecipients(storage, members)
      : [];
  const recipients: AudienceCandidate[] = [
    ...members,
    ...contacts.recipients,
    ...commerce.recipients,
    ...emailCopies,
  ];
  return Response.json({
    recipients,
    contactsOverLimit: contacts.overLimit,
    audienceOverLimit:
      contacts.overLimit ||
      commerce.audienceOverLimit ||
      members.length > COMMUNICATION_RECIPIENTS_MAX,
    ticketBuyerPurchasesOverLimit: commerce.ticketBuyerPurchasesOverLimit,
    undeliverableTicketBuyerPurchases: commerce.undeliverableTicketBuyerPurchases,
  });
}
