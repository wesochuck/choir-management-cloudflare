import {
  CONTACT_BULK_OPERATION_MAX,
  contactListCreateRequestSchema,
  contactListUpdateRequestSchema,
  type ContactList,
} from "@choir/contracts";

import {
  ContactStoreError,
  type BulkMembershipInput,
  type ContactStoreStorage,
  type CreateContactListInput,
  type UpdateContactListInput,
} from "./contracts";
import {
  actorUserIdSchema,
  assertOrganization,
  organizationIdSchema,
  parseListRow,
  placeholders,
  requireUuid,
  writeAudit,
  type ContactListRow,
} from "./shared";

const CONTACT_LIST_SELECT = `SELECT l.id, l.name, l.description, l.system_key AS systemKey,
  e.id AS eventId, e.starts_at AS eventStartsAt, dp.closed_at AS publicationClosedAt,
  l.created_at AS createdAt, l.updated_at AS updatedAt
  FROM contact_lists l
  LEFT JOIN events e
    ON l.system_key LIKE 'event_ticket_purchasers:%'
   AND e.id = SUBSTR(l.system_key, 25)
  LEFT JOIN donation_publications dp
    ON l.system_key LIKE 'donation_publication_donors:%'
   AND dp.id = SUBSTR(l.system_key, 29)`;

export function listContactListsFromStore(
  storage: ContactStoreStorage,
  organizationId: string | null,
): { readonly lists: readonly ContactList[] } {
  assertOrganization(storage, organizationId);
  const rows = storage.sql
    .exec<ContactListRow>(
      `${CONTACT_LIST_SELECT} ORDER BY l.name COLLATE NOCASE ASC, l.id ASC LIMIT 500`,
    )
    .toArray();
  return { lists: rows.map(parseListRow) };
}

export function createContactListInStore(
  storage: ContactStoreStorage,
  input: CreateContactListInput,
): { readonly list: ContactList } {
  if (!organizationIdSchema.safeParse(input.organizationId).success) {
    throw new ContactStoreError("validation_failed", "Invalid organizationId.");
  }
  if (!actorUserIdSchema.safeParse(input.actorUserId).success) {
    throw new ContactStoreError("validation_failed", "Invalid actorUserId.");
  }
  requireUuid(input.listId);
  requireUuid(input.requestId);
  assertOrganization(storage, input.organizationId);
  const parsed = contactListCreateRequestSchema.safeParse({
    description: input.description ?? null,
    name: input.name,
  });
  if (!parsed.success)
    throw new ContactStoreError("validation_failed", "Invalid contact list fields.");

  const now = new Date().toISOString();
  storage.transactionSync(() => {
    storage.sql.exec(
      `INSERT INTO contact_lists (id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
      input.listId,
      parsed.data.name,
      parsed.data.description ?? null,
      now,
      now,
    );
    writeAudit(storage, {
      action: "contact_list.created",
      actorUserId: input.actorUserId,
      occurredAt: now,
      requestId: input.requestId,
      summary: { name: parsed.data.name },
      targetId: input.listId,
      targetType: "contact_list",
    });
  });
  const row = storage.sql
    .exec<ContactListRow>(`${CONTACT_LIST_SELECT} WHERE l.id = ? LIMIT 1`, input.listId)
    .toArray()
    .at(0);
  if (!row) throw new ContactStoreError("contact_list_not_found", "Contact list was not created.");
  return { list: parseListRow(row) };
}

export function updateContactListInStore(
  storage: ContactStoreStorage,
  input: UpdateContactListInput,
): { readonly list: ContactList } {
  if (!organizationIdSchema.safeParse(input.organizationId).success) {
    throw new ContactStoreError("validation_failed", "Invalid organizationId.");
  }
  if (!actorUserIdSchema.safeParse(input.actorUserId).success) {
    throw new ContactStoreError("validation_failed", "Invalid actorUserId.");
  }
  requireUuid(input.listId, "contact_list_not_found");
  requireUuid(input.requestId);
  assertOrganization(storage, input.organizationId);
  if (input.name === undefined && input.description === undefined) {
    throw new ContactStoreError(
      "validation_failed",
      "At least one Contact List field must be updated.",
    );
  }
  const parsed = contactListUpdateRequestSchema.safeParse({
    ...(input.name === undefined ? {} : { name: input.name }),
    ...(input.description === undefined ? {} : { description: input.description }),
  });
  if (!parsed.success)
    throw new ContactStoreError("validation_failed", "Invalid contact list fields.");

  const existing = storage.sql
    .exec<ContactListRow>(
      `SELECT id, name, description, system_key AS systemKey, created_at AS createdAt, updated_at AS updatedAt FROM contact_lists WHERE id = ? LIMIT 1`,
      input.listId,
    )
    .toArray()
    .at(0);
  if (!existing) throw new ContactStoreError("contact_list_not_found", "Contact list not found.");

  const now = new Date().toISOString();
  const nextName = parsed.data.name ?? existing.name;
  const nextDescription =
    input.description === undefined ? existing.description : (parsed.data.description ?? null);
  storage.transactionSync(() => {
    storage.sql.exec(
      `UPDATE contact_lists SET name = ?, description = ?, updated_at = ? WHERE id = ?`,
      nextName,
      nextDescription,
      now,
      input.listId,
    );
    writeAudit(storage, {
      action: "contact_list.updated",
      actorUserId: input.actorUserId,
      occurredAt: now,
      requestId: input.requestId,
      summary: { name: nextName },
      targetId: input.listId,
      targetType: "contact_list",
    });
  });
  const row = storage.sql
    .exec<ContactListRow>(`${CONTACT_LIST_SELECT} WHERE l.id = ? LIMIT 1`, input.listId)
    .toArray()
    .at(0);
  if (!row) throw new ContactStoreError("contact_list_not_found", "Contact list not found.");
  return { list: parseListRow(row) };
}

export function deleteContactListInStore(
  storage: ContactStoreStorage,
  input: {
    readonly actorUserId: string;
    readonly listId: string;
    readonly organizationId: string;
    readonly requestId: string;
  },
): { readonly deleted: true; readonly listId: string } {
  if (!organizationIdSchema.safeParse(input.organizationId).success) {
    throw new ContactStoreError("validation_failed", "Invalid organizationId.");
  }
  if (!actorUserIdSchema.safeParse(input.actorUserId).success) {
    throw new ContactStoreError("validation_failed", "Invalid actorUserId.");
  }
  requireUuid(input.listId, "contact_list_not_found");
  requireUuid(input.requestId);
  assertOrganization(storage, input.organizationId);
  const existing = storage.sql
    .exec<{ readonly systemKey: string | null }>(
      "SELECT system_key AS systemKey FROM contact_lists WHERE id = ? LIMIT 1",
      input.listId,
    )
    .toArray()
    .at(0);
  if (!existing) throw new ContactStoreError("contact_list_not_found", "Contact list not found.");
  if (existing.systemKey !== null && existing.systemKey !== "") {
    throw new ContactStoreError(
      "contact_list_system_managed",
      "Auto-managed contact lists cannot be deleted.",
    );
  }
  const membershipCount =
    storage.sql
      .exec<{ readonly count: number }>(
        "SELECT COUNT(*) AS count FROM contact_list_memberships WHERE list_id = ?",
        input.listId,
      )
      .toArray()
      .at(0)?.count ?? 0;
  const now = new Date().toISOString();
  storage.transactionSync(() => {
    storage.sql.exec("DELETE FROM contact_list_memberships WHERE list_id = ?", input.listId);
    storage.sql.exec("DELETE FROM contact_lists WHERE id = ?", input.listId);
    writeAudit(storage, {
      action: "contact_list.deleted",
      actorUserId: input.actorUserId,
      occurredAt: now,
      requestId: input.requestId,
      summary: { membershipsRemoved: membershipCount },
      targetId: input.listId,
      targetType: "contact_list",
    });
  });
  return { deleted: true as const, listId: input.listId };
}

function validateBulkMembershipInput(input: BulkMembershipInput): string[] {
  if (!organizationIdSchema.safeParse(input.organizationId).success) {
    throw new ContactStoreError("validation_failed", "Invalid organizationId.");
  }
  if (!actorUserIdSchema.safeParse(input.actorUserId).success) {
    throw new ContactStoreError("validation_failed", "Invalid actorUserId.");
  }
  requireUuid(input.listId, "contact_list_not_found");
  requireUuid(input.requestId);
  if (input.contactIds.length === 0 || input.contactIds.length > CONTACT_BULK_OPERATION_MAX) {
    throw new ContactStoreError(
      "validation_failed",
      `Contact IDs must contain 1-${String(CONTACT_BULK_OPERATION_MAX)} items.`,
    );
  }
  for (const contactId of input.contactIds) {
    requireUuid(contactId, "contact_not_found");
  }
  return [...new Set(input.contactIds)];
}

function readListMemberships(
  storage: ContactStoreStorage,
  listId: string,
  contactIds: readonly string[],
): Set<string> {
  const members = new Set<string>();
  // Reserve one of the 100 SQL bindings for listId.
  for (let offset = 0; offset < contactIds.length; offset += 99) {
    const chunk = contactIds.slice(offset, offset + 99);
    for (const row of storage.sql
      .exec<{ readonly contactId: string }>(
        `SELECT contact_id AS contactId FROM contact_list_memberships WHERE list_id = ? AND contact_id IN (${placeholders(chunk.length)})`,
        listId,
        ...chunk,
      )
      .toArray()) {
      members.add(row.contactId);
    }
  }
  return members;
}

export function addContactsToListInStore(
  storage: ContactStoreStorage,
  input: BulkMembershipInput,
): { readonly added: number; readonly listId: string } {
  const contactIds = validateBulkMembershipInput(input);
  assertOrganization(storage, input.organizationId);
  const listExists =
    storage.sql.exec("SELECT 1 FROM contact_lists WHERE id = ? LIMIT 1", input.listId).toArray()
      .length > 0;
  if (!listExists) throw new ContactStoreError("contact_list_not_found", "Contact list not found.");

  const found = new Set<string>();
  for (let offset = 0; offset < contactIds.length; offset += 100) {
    const chunk = contactIds.slice(offset, offset + 100);
    for (const row of storage.sql
      .exec<{ readonly id: string }>(
        `SELECT id FROM contacts WHERE id IN (${placeholders(chunk.length)})`,
        ...chunk,
      )
      .toArray()) {
      found.add(row.id);
    }
  }
  if (found.size !== contactIds.length) {
    throw new ContactStoreError("contact_not_found", "One or more contacts were not found.");
  }
  const alreadyMember = readListMemberships(storage, input.listId, contactIds);
  const toInsert = contactIds.filter((contactId) => !alreadyMember.has(contactId));
  if (toInsert.length === 0) return { added: 0, listId: input.listId };

  const now = new Date().toISOString();
  storage.transactionSync(() => {
    // Three bindings per membership fit at most 33 rows per statement.
    for (let offset = 0; offset < toInsert.length; offset += 33) {
      const chunk = toInsert.slice(offset, offset + 33);
      const valuesSql = chunk.map(() => "(?, ?, ?)").join(", ");
      const bindings = chunk.flatMap((contactId) => [contactId, input.listId, now]);
      storage.sql.exec(
        `INSERT OR IGNORE INTO contact_list_memberships (contact_id, list_id, created_at) VALUES ${valuesSql}`,
        ...bindings,
      );
    }
    writeAudit(storage, {
      action: "contact_list.membership_added",
      actorUserId: input.actorUserId,
      occurredAt: now,
      requestId: input.requestId,
      summary: { added: toInsert.length, listId: input.listId },
      targetId: input.listId,
      targetType: "contact_list",
    });
  });
  return { added: toInsert.length, listId: input.listId };
}

export function removeContactsFromListInStore(
  storage: ContactStoreStorage,
  input: BulkMembershipInput,
): { readonly listId: string; readonly removed: number } {
  const contactIds = validateBulkMembershipInput(input);
  assertOrganization(storage, input.organizationId);
  const listExists =
    storage.sql.exec("SELECT 1 FROM contact_lists WHERE id = ? LIMIT 1", input.listId).toArray()
      .length > 0;
  if (!listExists) throw new ContactStoreError("contact_list_not_found", "Contact list not found.");

  const existing = readListMemberships(storage, input.listId, contactIds);
  const toRemove = contactIds.filter((contactId) => existing.has(contactId));
  if (toRemove.length === 0) return { listId: input.listId, removed: 0 };

  const now = new Date().toISOString();
  storage.transactionSync(() => {
    for (let offset = 0; offset < toRemove.length; offset += 99) {
      const chunk = toRemove.slice(offset, offset + 99);
      storage.sql.exec(
        `DELETE FROM contact_list_memberships WHERE list_id = ? AND contact_id IN (${placeholders(chunk.length)})`,
        input.listId,
        ...chunk,
      );
    }
    writeAudit(storage, {
      action: "contact_list.membership_removed",
      actorUserId: input.actorUserId,
      occurredAt: now,
      requestId: input.requestId,
      summary: { listId: input.listId, removed: toRemove.length },
      targetId: input.listId,
      targetType: "contact_list",
    });
  });
  return { listId: input.listId, removed: toRemove.length };
}
