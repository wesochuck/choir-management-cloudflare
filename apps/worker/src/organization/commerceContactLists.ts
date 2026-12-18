import { normalizeEmail } from "@choir/domain";
import type { SqlStorageValue } from "@cloudflare/workers-types";
import { z } from "zod";

import type { ContactStoreStorage } from "./contactStore/contracts";

/**
 * Automatic Contact List enrollment for paid ticket purchases and marketing
 * opt-ins, plus automatic removal from the Marketing Opt-In list when a
 * Contact unsubscribes.
 *
 * Tenancy: every SQL statement executes inside a single Organization Durable
 * Object, so lists and memberships never cross Organizations. No provider I/O
 * happens here; all operations are bounded, idempotent SQL writes.
 */

export const ALL_TICKET_PURCHASERS_SYSTEM_KEY = "all_ticket_purchasers";
export const ALL_DONORS_SYSTEM_KEY = "all_donors";
export const MARKETING_OPT_IN_SYSTEM_KEY = "marketing_opt_in";
export const EVENT_TICKET_PURCHASERS_SYSTEM_KEY_PREFIX = "event_ticket_purchasers:";
export const DONATION_PUBLICATION_DONORS_SYSTEM_KEY_PREFIX = "donation_publication_donors:";

const ALL_TICKET_PURCHASERS_NAME = "All Ticket Purchasers";
const ALL_TICKET_PURCHASERS_DESCRIPTION =
  "Automatically populated with contacts who have purchased tickets.";
const ALL_DONORS_NAME = "All Donors";
const ALL_DONORS_DESCRIPTION =
  "Automatically populated with contacts who have made a paid donation.";
const MARKETING_OPT_IN_NAME = "Marketing Opt-In";
const MARKETING_OPT_IN_DESCRIPTION =
  "Automatically populated with ticket buyers and donors who opted into marketing emails.";
const CONCERT_LIST_SUFFIX = " — Ticket Purchasers";
const PUBLICATION_DONOR_LIST_SUFFIX = " — Donors";
const MAX_LIST_NAME_LENGTH = 200;
const MAX_LIST_DESCRIPTION_LENGTH = 2_000;

const backfillEmailSchema = z.email().max(320);

export type ContactListSql = ContactStoreStorage["sql"];

export function eventTicketPurchasersSystemKey(eventId: string): string {
  return `${EVENT_TICKET_PURCHASERS_SYSTEM_KEY_PREFIX}${eventId}`;
}

export function donationPublicationDonorsSystemKey(publicationId: string): string {
  return `${DONATION_PUBLICATION_DONORS_SYSTEM_KEY_PREFIX}${publicationId}`;
}

export function formatPublicationDonorListName(publicationName: string): string {
  const trimmed = publicationName.trim();
  const base = trimmed.length > 0 ? trimmed : "Publication";
  const maxBaseLength = MAX_LIST_NAME_LENGTH - PUBLICATION_DONOR_LIST_SUFFIX.length;
  const bounded =
    base.length > maxBaseLength ? `${base.slice(0, maxBaseLength - 1).trimEnd()}…` : base;
  return `${bounded}${PUBLICATION_DONOR_LIST_SUFFIX}`;
}

export function formatPublicationDonorListDescription(publicationName: string): string {
  const trimmed = publicationName.trim();
  const label = trimmed.length > 0 ? trimmed : "this publication";
  return `Automatically populated with donors for ${label}.`.slice(0, MAX_LIST_DESCRIPTION_LENGTH);
}

export function formatConcertTicketListName(eventTitle: string): string {
  const trimmed = eventTitle.trim();
  const base = trimmed.length > 0 ? trimmed : "Concert";
  const maxBaseLength = MAX_LIST_NAME_LENGTH - CONCERT_LIST_SUFFIX.length;
  const bounded =
    base.length > maxBaseLength ? `${base.slice(0, maxBaseLength - 1).trimEnd()}…` : base;
  return `${bounded}${CONCERT_LIST_SUFFIX}`;
}

export function formatConcertTicketListDescription(eventTitle: string): string {
  const trimmed = eventTitle.trim();
  const label = trimmed.length > 0 ? trimmed : "this concert";
  return `Automatically populated with ticket buyers for ${label}.`.slice(
    0,
    MAX_LIST_DESCRIPTION_LENGTH,
  );
}

function findSystemListId(sql: ContactListSql, systemKey: string): string | undefined {
  return sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly id: string }>(
      "SELECT id FROM contact_lists WHERE system_key = ? LIMIT 1",
      systemKey,
    )
    .toArray()
    .at(0)?.id;
}

export function ensureSystemContactList(
  sql: ContactListSql,
  input: {
    readonly defaultDescription: string;
    readonly defaultName: string;
    readonly now: string;
    readonly systemKey: string;
  },
): string {
  const existing = findSystemListId(sql, input.systemKey);
  if (existing !== undefined) return existing;

  const candidateId = crypto.randomUUID();
  sql.exec(
    `INSERT OR IGNORE INTO contact_lists
       (id, name, description, system_key, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    candidateId,
    input.defaultName.slice(0, MAX_LIST_NAME_LENGTH),
    input.defaultDescription.slice(0, MAX_LIST_DESCRIPTION_LENGTH),
    input.systemKey,
    input.now,
    input.now,
  );
  const resolvedId = findSystemListId(sql, input.systemKey) ?? candidateId;
  if (resolvedId === candidateId) {
    sql.exec(
      `INSERT INTO audit_events
        (id, actor_type, actor_id, action, target_type, target_id,
         request_id, change_summary, occurred_at)
       VALUES (?, 'system', 'commerce-contact-lists', 'contact_list.created_system',
        'contact_list', ?, ?, ?, ?)`,
      crypto.randomUUID(),
      resolvedId,
      crypto.randomUUID(),
      JSON.stringify({ name: input.defaultName, systemKey: input.systemKey }),
      input.now,
    );
  }
  return resolvedId;
}

function contactExistsSql(sql: ContactListSql, contactId: string): boolean {
  return sql.exec("SELECT 1 FROM contacts WHERE id = ? LIMIT 1", contactId).toArray().length > 0;
}

function isContactEmailUnsubscribedSql(sql: ContactListSql, contactId: string): boolean {
  const status = sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly status: string }>(
      `SELECT status FROM contact_communication_preferences
       WHERE contact_id = ? AND channel = 'email' LIMIT 1`,
      contactId,
    )
    .toArray()
    .at(0)?.status;
  return status === "unsubscribed";
}

function addContactToSystemList(
  sql: ContactListSql,
  input: {
    readonly contactId: string;
    readonly defaultDescription: string;
    readonly defaultName: string;
    readonly now: string;
    readonly systemKey: string;
  },
): void {
  const listId = ensureSystemContactList(sql, input);
  sql.exec(
    `INSERT OR IGNORE INTO contact_list_memberships (contact_id, list_id, created_at)
     VALUES (?, ?, ?)`,
    input.contactId,
    listId,
    input.now,
  );
}

interface CoveredConcert {
  readonly eventId: string;
  readonly title: string;
}

function resolveCoveredConcerts(
  sql: ContactListSql,
  purchaseId: string,
  eventId: string,
  bundleId: string | null,
  fallbackTitle: string,
): CoveredConcert[] {
  if (bundleId !== null && bundleId.length > 0) {
    const allocations = sql
      .exec<{
        readonly [column: string]: SqlStorageValue;
        readonly eventId: string;
        readonly title: string;
      }>(
        `SELECT a.event_id AS eventId, COALESCE(e.title, '') AS title
         FROM ticket_bundle_allocations a
         LEFT JOIN events e ON e.id = a.event_id
         WHERE a.purchase_id = ?`,
        purchaseId,
      )
      .toArray();
    if (allocations.length > 0) {
      return allocations.map((row) => ({
        eventId: row.eventId,
        title: row.title || fallbackTitle,
      }));
    }
  }
  const eventRow = sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly title: string }>(
      "SELECT title FROM events WHERE id = ? LIMIT 1",
      eventId,
    )
    .toArray()
    .at(0);
  return [{ eventId, title: eventRow?.title ?? fallbackTitle }];
}

export function syncPaidTicketPurchaseContactListsSql(
  sql: ContactListSql,
  input: {
    readonly bundleId: string | null;
    readonly contactId: string | null;
    readonly eventId: string;
    readonly eventTitle: string;
    readonly marketingOptIn: boolean;
    readonly occurredAt: string;
    readonly purchaseId: string;
  },
): void {
  if (!input.contactId || !contactExistsSql(sql, input.contactId)) return;
  const concerts = resolveCoveredConcerts(
    sql,
    input.purchaseId,
    input.eventId,
    input.bundleId,
    input.eventTitle,
  );
  for (const concert of concerts) {
    addContactToSystemList(sql, {
      contactId: input.contactId,
      defaultDescription: formatConcertTicketListDescription(concert.title),
      defaultName: formatConcertTicketListName(concert.title),
      now: input.occurredAt,
      systemKey: eventTicketPurchasersSystemKey(concert.eventId),
    });
  }
  addContactToSystemList(sql, {
    contactId: input.contactId,
    defaultDescription: ALL_TICKET_PURCHASERS_DESCRIPTION,
    defaultName: ALL_TICKET_PURCHASERS_NAME,
    now: input.occurredAt,
    systemKey: ALL_TICKET_PURCHASERS_SYSTEM_KEY,
  });
  if (input.marketingOptIn && !isContactEmailUnsubscribedSql(sql, input.contactId)) {
    addContactToSystemList(sql, {
      contactId: input.contactId,
      defaultDescription: MARKETING_OPT_IN_DESCRIPTION,
      defaultName: MARKETING_OPT_IN_NAME,
      now: input.occurredAt,
      systemKey: MARKETING_OPT_IN_SYSTEM_KEY,
    });
  }
}

function resolveDonationPublication(
  sql: ContactListSql,
  donationId: string | undefined,
): { readonly id: string; readonly name: string } | null {
  if (!donationId) return null;
  const row = sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly id: string;
      readonly name: string;
    }>(
      `SELECT p.id, p.name
       FROM donation_publication_facts f
       JOIN donation_publications p ON p.id = f.publication_id
       WHERE f.donation_id = ?
       LIMIT 1`,
      donationId,
    )
    .toArray()
    .at(0);
  return row ? { id: row.id, name: row.name } : null;
}

export function syncPaidDonationContactListsSql(
  sql: ContactListSql,
  input: {
    readonly contactId: string | null;
    readonly donationId?: string | undefined;
    readonly marketingConsent: boolean;
    readonly occurredAt: string;
  },
): void {
  if (!input.contactId) return;
  if (!contactExistsSql(sql, input.contactId)) return;
  const publication = resolveDonationPublication(sql, input.donationId);
  if (publication) {
    addContactToSystemList(sql, {
      contactId: input.contactId,
      defaultDescription: formatPublicationDonorListDescription(publication.name),
      defaultName: formatPublicationDonorListName(publication.name),
      now: input.occurredAt,
      systemKey: donationPublicationDonorsSystemKey(publication.id),
    });
  }
  addContactToSystemList(sql, {
    contactId: input.contactId,
    defaultDescription: ALL_DONORS_DESCRIPTION,
    defaultName: ALL_DONORS_NAME,
    now: input.occurredAt,
    systemKey: ALL_DONORS_SYSTEM_KEY,
  });
  if (input.marketingConsent && !isContactEmailUnsubscribedSql(sql, input.contactId)) {
    addContactToSystemList(sql, {
      contactId: input.contactId,
      defaultDescription: MARKETING_OPT_IN_DESCRIPTION,
      defaultName: MARKETING_OPT_IN_NAME,
      now: input.occurredAt,
      systemKey: MARKETING_OPT_IN_SYSTEM_KEY,
    });
  }
}

interface TicketPurchaseListRow {
  readonly [column: string]: SqlStorageValue;
  readonly bundleId: string | null;
  readonly contactId: string | null;
  readonly eventId: string;
  readonly eventTitle: string;
  readonly id: string;
  readonly marketingOptIn: number;
  readonly status: string;
}

export function syncPaidTicketPurchaseContactLists(
  storage: ContactStoreStorage,
  purchaseId: string,
  occurredAt = new Date().toISOString(),
): void {
  const row = storage.sql
    .exec<TicketPurchaseListRow>(
      `SELECT id, event_id AS eventId, bundle_id AS bundleId, event_title AS eventTitle,
         contact_id AS contactId, status, marketing_opt_in AS marketingOptIn
       FROM ticket_purchases WHERE id = ? LIMIT 1`,
      purchaseId,
    )
    .toArray()
    .at(0);
  if (row?.status !== "paid" || row.contactId === null) return;
  storage.transactionSync(() => {
    syncPaidTicketPurchaseContactListsSql(storage.sql, {
      bundleId: row.bundleId,
      contactId: row.contactId,
      eventId: row.eventId,
      eventTitle: row.eventTitle,
      marketingOptIn: row.marketingOptIn === 1,
      occurredAt,
      purchaseId: row.id,
    });
  });
}

interface DonationListRow {
  readonly [column: string]: SqlStorageValue;
  readonly contactId: string | null;
  readonly id: string;
  readonly marketingConsent: number;
  readonly status: string;
}

export function syncPaidDonationContactLists(
  storage: ContactStoreStorage,
  donationId: string,
  occurredAt = new Date().toISOString(),
): void {
  const row = storage.sql
    .exec<DonationListRow>(
      `SELECT id, contact_id AS contactId, status, marketing_consent AS marketingConsent
       FROM donations WHERE id = ? LIMIT 1`,
      donationId,
    )
    .toArray()
    .at(0);
  if (row?.status !== "paid" || row.contactId === null) return;
  storage.transactionSync(() => {
    syncPaidDonationContactListsSql(storage.sql, {
      contactId: row.contactId,
      donationId: row.id,
      marketingConsent: row.marketingConsent === 1,
      occurredAt,
    });
  });
}

export function removeContactFromMarketingOptInList(sql: ContactListSql, contactId: string): void {
  const listId = findSystemListId(sql, MARKETING_OPT_IN_SYSTEM_KEY);
  if (listId === undefined) return;
  sql.exec(
    "DELETE FROM contact_list_memberships WHERE list_id = ? AND contact_id = ?",
    listId,
    contactId,
  );
}

export function removeProfileContactsFromMarketingOptInList(
  sql: ContactListSql,
  profileId: string,
): void {
  const listId = findSystemListId(sql, MARKETING_OPT_IN_SYSTEM_KEY);
  if (listId === undefined) return;
  sql.exec(
    `DELETE FROM contact_list_memberships
     WHERE list_id = ? AND contact_id IN (SELECT id FROM contacts WHERE profile_id = ?)`,
    listId,
    profileId,
  );
}

function normalizeBackfillEmail(value: string | null | undefined): string | null {
  const normalized = normalizeEmail(value);
  if (normalized === null) return null;
  const trimmed = normalized.trim().toLowerCase();
  if (trimmed.length === 0 || trimmed.length > 320) return null;
  return backfillEmailSchema.safeParse(trimmed).success ? trimmed : null;
}

function resolveOrCreateContactInMigration(
  sql: ContactListSql,
  input: {
    readonly buyerEmail: string;
    readonly buyerName: string;
    readonly existingContactId: string | null;
    readonly marketingOptIn: boolean;
    readonly now: string;
    readonly source: "donation" | "ticket_purchase";
  },
): string | null {
  if (input.existingContactId !== null && contactExistsSql(sql, input.existingContactId)) {
    return input.existingContactId;
  }
  const normalizedEmail = normalizeBackfillEmail(input.buyerEmail);
  if (normalizedEmail === null) return null;
  const existing = sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly id: string }>(
      "SELECT id FROM contacts WHERE normalized_email = ? LIMIT 1",
      normalizedEmail,
    )
    .toArray()
    .at(0)?.id;
  if (existing !== undefined) return existing;

  const contactId = crypto.randomUUID();
  const displayName = input.buyerName.trim().slice(0, 200) || null;
  const email = input.buyerEmail.trim().slice(0, 320) || null;
  const emailStatus = input.marketingOptIn ? "subscribed" : "unknown";
  sql.exec(
    `INSERT INTO contacts
      (id, first_name, last_name, display_name, email, normalized_email,
       phone, normalized_phone, profile_id, source, created_at, updated_at)
     VALUES (?, NULL, NULL, ?, ?, ?, NULL, NULL, NULL, ?, ?, ?)`,
    contactId,
    displayName,
    email,
    normalizedEmail,
    input.source,
    input.now,
    input.now,
  );
  for (const [channel, status] of [
    ["email", emailStatus],
    ["sms", "unknown"],
  ] as const) {
    sql.exec(
      `INSERT INTO contact_communication_preferences
         (contact_id, channel, status, source, observed_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      contactId,
      channel,
      status,
      input.source,
      input.now,
      input.now,
    );
  }
  return contactId;
}

interface MigrationTicketRow {
  readonly [column: string]: SqlStorageValue;
  readonly bundleId: string | null;
  readonly buyerEmail: string;
  readonly buyerName: string;
  readonly contactId: string | null;
  readonly createdAt: string;
  readonly eventId: string;
  readonly eventTitle: string;
  readonly id: string;
  readonly marketingOptIn: number;
}

interface MigrationDonationRow {
  readonly [column: string]: SqlStorageValue;
  readonly buyerEmail: string;
  readonly buyerName: string;
  readonly contactId: string | null;
  readonly createdAt: string;
  readonly id: string;
}

/**
 * One-time migration backfill (v171): links any unlinked paid ticket purchases
 * and marketing-opted-in paid donations to Contacts and enrolls all historical
 * paid buyers/opted-in donors into their system-managed Contact Lists.
 * Unsubscribed Contacts are never added to the Marketing Opt-In list.
 */
export function backfillCommerceContactListsInMigration(
  sql: ContactListSql,
  now = new Date().toISOString(),
): void {
  const paidTickets = sql
    .exec<MigrationTicketRow>(
      `SELECT id, event_id AS eventId, bundle_id AS bundleId, event_title AS eventTitle,
         buyer_name AS buyerName, buyer_email AS buyerEmail, contact_id AS contactId,
         marketing_opt_in AS marketingOptIn, created_at AS createdAt
       FROM ticket_purchases
       WHERE status = 'paid'
       ORDER BY created_at ASC, id ASC`,
    )
    .toArray();
  for (const ticket of paidTickets) {
    const contactId = resolveOrCreateContactInMigration(sql, {
      buyerEmail: ticket.buyerEmail,
      buyerName: ticket.buyerName,
      existingContactId: ticket.contactId,
      marketingOptIn: ticket.marketingOptIn === 1,
      now: ticket.createdAt || now,
      source: "ticket_purchase",
    });
    if (contactId === null) continue;
    if (ticket.contactId === null) {
      sql.exec(
        "UPDATE ticket_purchases SET contact_id = ? WHERE id = ? AND contact_id IS NULL",
        contactId,
        ticket.id,
      );
    }
    syncPaidTicketPurchaseContactListsSql(sql, {
      bundleId: ticket.bundleId,
      contactId,
      eventId: ticket.eventId,
      eventTitle: ticket.eventTitle,
      marketingOptIn: ticket.marketingOptIn === 1,
      occurredAt: ticket.createdAt || now,
      purchaseId: ticket.id,
    });
  }

  const marketingDonations = sql
    .exec<MigrationDonationRow>(
      `SELECT id, buyer_name AS buyerName, buyer_email AS buyerEmail,
         contact_id AS contactId, created_at AS createdAt
       FROM donations
       WHERE status = 'paid' AND marketing_consent = 1
       ORDER BY created_at ASC, id ASC`,
    )
    .toArray();
  for (const donation of marketingDonations) {
    const contactId = resolveOrCreateContactInMigration(sql, {
      buyerEmail: donation.buyerEmail,
      buyerName: donation.buyerName,
      existingContactId: donation.contactId,
      marketingOptIn: true,
      now: donation.createdAt || now,
      source: "donation",
    });
    if (contactId === null) continue;
    if (donation.contactId === null) {
      sql.exec(
        "UPDATE donations SET contact_id = ? WHERE id = ? AND contact_id IS NULL",
        contactId,
        donation.id,
      );
    }
    syncPaidDonationContactListsSql(sql, {
      contactId,
      donationId: donation.id,
      marketingConsent: true,
      occurredAt: donation.createdAt || now,
    });
  }
}

interface MigrationAllDonationRow {
  readonly [column: string]: SqlStorageValue;
  readonly buyerEmail: string;
  readonly buyerName: string;
  readonly contactId: string | null;
  readonly createdAt: string;
  readonly id: string;
  readonly marketingConsent: number;
}

/**
 * One-time migration backfill (v173): enrolls all historical paid donations
 * (including non-marketing donors) into the global All Donors list and their
 * linked Donation Publication donor list while keeping Marketing Opt-In
 * strictly limited to opted-in, non-unsubscribed Contacts.
 */
export function backfillDonorContactListsInMigration(
  sql: ContactListSql,
  now = new Date().toISOString(),
): void {
  const paidDonations = sql
    .exec<MigrationAllDonationRow>(
      `SELECT id, buyer_name AS buyerName, buyer_email AS buyerEmail,
         contact_id AS contactId, marketing_consent AS marketingConsent,
         created_at AS createdAt
       FROM donations
       WHERE status = 'paid'
       ORDER BY created_at ASC, id ASC`,
    )
    .toArray();
  for (const donation of paidDonations) {
    const contactId = resolveOrCreateContactInMigration(sql, {
      buyerEmail: donation.buyerEmail,
      buyerName: donation.buyerName,
      existingContactId: donation.contactId,
      marketingOptIn: donation.marketingConsent === 1,
      now: donation.createdAt || now,
      source: "donation",
    });
    if (contactId === null) continue;
    if (donation.contactId === null) {
      sql.exec(
        "UPDATE donations SET contact_id = ? WHERE id = ? AND contact_id IS NULL",
        contactId,
        donation.id,
      );
    }
    syncPaidDonationContactListsSql(sql, {
      contactId,
      donationId: donation.id,
      marketingConsent: donation.marketingConsent === 1,
      occurredAt: donation.createdAt || now,
    });
  }
}
