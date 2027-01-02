import {
  contactListSignupLinkActionSchema,
  publicContactSignupSubmitRequestSchema,
  type ContactListSignupLink,
  type ContactListSignupLinkAction,
  type ContactSignupSettings,
  type PublicContactSignupInfo,
} from "@choir/contracts";
import { deriveDisplayName, normalizeEmail } from "@choir/domain";
import type { SqlStorageValue } from "@cloudflare/workers-types";

import { ensureSystemContactList, MARKETING_OPT_IN_SYSTEM_KEY } from "../commerceContactLists";
import { ContactStoreError, type ContactStoreStorage } from "./contracts";
import { actorUserIdSchema, assertOrganization, organizationIdSchema, requireUuid } from "./shared";

const MARKETING_OPT_IN_NAME = "Marketing Opt-In";
const MARKETING_OPT_IN_DESCRIPTION =
  "Automatically populated with contacts who opted into marketing emails.";

export interface UpdateContactSignupSettingsInput {
  readonly actorUserId: string;
  readonly enabled: boolean;
  readonly organizationId: string;
  readonly requestId: string;
}

export interface UpdateContactListSignupLinkInput {
  readonly action: ContactListSignupLinkAction;
  readonly actorUserId: string;
  readonly listId: string;
  readonly organizationId: string;
  readonly requestId: string;
}

export interface SubmitPublicContactSignupInput {
  readonly email: string;
  readonly firstName?: string | undefined;
  readonly lastName?: string | undefined;
  readonly organizationId: string;
  readonly requestId: string;
  readonly token?: string | undefined;
}

function generateSignupToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function writePublicSignupAudit(
  storage: ContactStoreStorage,
  input: {
    readonly action: string;
    readonly actorId: string;
    readonly actorType: "public_link" | "user";
    readonly occurredAt: string;
    readonly requestId: string;
    readonly summary: Readonly<Record<string, boolean | number | string | null>>;
    readonly targetId: string;
    readonly targetType: "contact" | "contact_list" | "organization";
  },
): void {
  storage.sql.exec(
    `INSERT INTO audit_events
       (id, actor_type, actor_id, action, target_type, target_id,
        request_id, change_summary, occurred_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    crypto.randomUUID(),
    input.actorType,
    input.actorId,
    input.action,
    input.targetType,
    input.targetId,
    input.requestId,
    JSON.stringify(input.summary),
    input.occurredAt,
  );
}

export function getContactSignupSettingsFromStore(
  storage: ContactStoreStorage,
  organizationId: string | null,
): ContactSignupSettings {
  assertOrganization(storage, organizationId);
  const row = storage.sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly enabled: number;
      readonly updatedAt: string;
    }>(
      `SELECT enabled, updated_at AS updatedAt
       FROM contact_signup_settings
       WHERE id = 'default'
       LIMIT 1`,
    )
    .toArray()
    .at(0);
  if (!row) {
    return { enabled: false, updatedAt: null };
  }
  return {
    enabled: row.enabled === 1,
    updatedAt: row.updatedAt,
  };
}

export function updateContactSignupSettingsInStore(
  storage: ContactStoreStorage,
  input: UpdateContactSignupSettingsInput,
): ContactSignupSettings {
  if (!organizationIdSchema.safeParse(input.organizationId).success) {
    throw new ContactStoreError("validation_failed", "Invalid organizationId.");
  }
  if (!actorUserIdSchema.safeParse(input.actorUserId).success) {
    throw new ContactStoreError("validation_failed", "Invalid actorUserId.");
  }
  requireUuid(input.requestId);
  assertOrganization(storage, input.organizationId);

  const now = new Date().toISOString();
  storage.transactionSync(() => {
    storage.sql.exec(
      `INSERT INTO contact_signup_settings (id, enabled, updated_by, updated_at)
       VALUES ('default', ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         enabled = excluded.enabled,
         updated_by = excluded.updated_by,
         updated_at = excluded.updated_at`,
      input.enabled ? 1 : 0,
      input.actorUserId,
      now,
    );
    writePublicSignupAudit(storage, {
      action: input.enabled ? "contact_signup.enabled" : "contact_signup.disabled",
      actorId: input.actorUserId,
      actorType: "user",
      occurredAt: now,
      requestId: input.requestId,
      summary: { enabled: input.enabled },
      targetId: input.organizationId,
      targetType: "organization",
    });
  });

  return { enabled: input.enabled, updatedAt: now };
}

function assertCustomContactList(storage: ContactStoreStorage, listId: string): void {
  const row = storage.sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly id: string;
      readonly systemKey: string | null;
    }>(
      `SELECT id, system_key AS systemKey
       FROM contact_lists
       WHERE id = ?
       LIMIT 1`,
      listId,
    )
    .toArray()
    .at(0);
  if (!row) {
    throw new ContactStoreError("contact_list_not_found", "Contact list not found.");
  }
  if (row.systemKey !== null) {
    throw new ContactStoreError(
      "contact_list_system_managed",
      "Auto-managed contact lists cannot have public signup links.",
    );
  }
}

export function getContactListSignupLinkFromStore(
  storage: ContactStoreStorage,
  organizationId: string | null,
  listId: string,
): ContactListSignupLink {
  assertOrganization(storage, organizationId);
  requireUuid(listId);
  assertCustomContactList(storage, listId);

  const row = storage.sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly enabled: number;
      readonly token: string;
      readonly updatedAt: string;
    }>(
      `SELECT token, enabled, updated_at AS updatedAt
       FROM contact_list_signup_links
       WHERE list_id = ?
       LIMIT 1`,
      listId,
    )
    .toArray()
    .at(0);

  if (!row) {
    return {
      enabled: false,
      listId,
      token: null,
      updatedAt: null,
    };
  }
  return {
    enabled: row.enabled === 1,
    listId,
    token: row.token,
    updatedAt: row.updatedAt,
  };
}

export function updateContactListSignupLinkInStore(
  storage: ContactStoreStorage,
  input: UpdateContactListSignupLinkInput,
): ContactListSignupLink {
  if (!organizationIdSchema.safeParse(input.organizationId).success) {
    throw new ContactStoreError("validation_failed", "Invalid organizationId.");
  }
  if (!actorUserIdSchema.safeParse(input.actorUserId).success) {
    throw new ContactStoreError("validation_failed", "Invalid actorUserId.");
  }
  if (!contactListSignupLinkActionSchema.safeParse(input.action).success) {
    throw new ContactStoreError("validation_failed", "Invalid signup link action.");
  }
  requireUuid(input.listId);
  requireUuid(input.requestId);
  assertOrganization(storage, input.organizationId);
  assertCustomContactList(storage, input.listId);

  const now = new Date().toISOString();
  let result: ContactListSignupLink = {
    enabled: false,
    listId: input.listId,
    token: null,
    updatedAt: now,
  };

  storage.transactionSync(() => {
    const existing = storage.sql
      .exec<{
        readonly [column: string]: SqlStorageValue;
        readonly enabled: number;
        readonly token: string;
      }>(
        `SELECT token, enabled
         FROM contact_list_signup_links
         WHERE list_id = ?
         LIMIT 1`,
        input.listId,
      )
      .toArray()
      .at(0);

    if (input.action === "disable") {
      if (existing) {
        storage.sql.exec(
          `UPDATE contact_list_signup_links
           SET enabled = 0, updated_at = ?
           WHERE list_id = ?`,
          now,
          input.listId,
        );
        result = {
          enabled: false,
          listId: input.listId,
          token: existing.token,
          updatedAt: now,
        };
      } else {
        result = {
          enabled: false,
          listId: input.listId,
          token: null,
          updatedAt: null,
        };
      }
      writePublicSignupAudit(storage, {
        action: "contact_list.signup_link_disabled",
        actorId: input.actorUserId,
        actorType: "user",
        occurredAt: now,
        requestId: input.requestId,
        summary: { enabled: false },
        targetId: input.listId,
        targetType: "contact_list",
      });
      return;
    }

    const token = input.action === "rotate" || !existing ? generateSignupToken() : existing.token;
    if (!existing) {
      storage.sql.exec(
        `INSERT INTO contact_list_signup_links
           (list_id, token, enabled, created_by, created_at, updated_at)
         VALUES (?, ?, 1, ?, ?, ?)`,
        input.listId,
        token,
        input.actorUserId,
        now,
        now,
      );
    } else {
      storage.sql.exec(
        `UPDATE contact_list_signup_links
         SET token = ?, enabled = 1, updated_at = ?
         WHERE list_id = ?`,
        token,
        now,
        input.listId,
      );
    }

    result = {
      enabled: true,
      listId: input.listId,
      token,
      updatedAt: now,
    };
    writePublicSignupAudit(storage, {
      action:
        input.action === "rotate"
          ? "contact_list.signup_link_rotated"
          : "contact_list.signup_link_enabled",
      actorId: input.actorUserId,
      actorType: "user",
      occurredAt: now,
      requestId: input.requestId,
      summary: { enabled: true, rotated: input.action === "rotate" },
      targetId: input.listId,
      targetType: "contact_list",
    });
  });

  return result;
}

export function getPublicContactSignupInfoFromStore(
  storage: ContactStoreStorage,
  organizationId: string | null,
  token?: string | null,
): Omit<PublicContactSignupInfo, "organizationName"> | null {
  assertOrganization(storage, organizationId);
  const trimmedToken = token?.trim() ?? "";
  if (trimmedToken.length > 0) {
    const row = storage.sql
      .exec<{
        readonly [column: string]: SqlStorageValue;
        readonly description: string | null;
        readonly name: string;
      }>(
        `SELECT l.name, l.description
         FROM contact_list_signup_links sl
         JOIN contact_lists l ON l.id = sl.list_id
         WHERE sl.token = ?
           AND sl.enabled = 1
           AND l.system_key IS NULL
         LIMIT 1`,
        trimmedToken,
      )
      .toArray()
      .at(0);
    if (!row) return null;
    return {
      enabled: true,
      kind: "list",
      listDescription: row.description,
      listName: row.name,
    };
  }

  const settings = getContactSignupSettingsFromStore(storage, organizationId);
  if (!settings.enabled) return null;
  return {
    enabled: true,
    kind: "organization",
    listDescription: null,
    listName: null,
  };
}

function isHardEmailSuppressed(
  storage: ContactStoreStorage,
  contactId: string,
  profileId: string | null,
): boolean {
  const contactBounce = storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly found: number }>(
      `SELECT 1 AS found
       FROM contact_communication_preferences
       WHERE contact_id = ?
         AND channel = 'email'
         AND status = 'unsubscribed'
         AND source IN ('provider_bounce', 'provider_complaint')
       LIMIT 1`,
      contactId,
    )
    .toArray()
    .at(0);
  if (contactBounce) return true;

  if (!profileId) return false;
  const profileBounce = storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly found: number }>(
      `SELECT 1 AS found
       FROM profiles
       WHERE id = ?
         AND (provider_email_suppressed = 1 OR last_bounce_at <> '')
       LIMIT 1`,
      profileId,
    )
    .toArray()
    .at(0);
  if (profileBounce) return true;

  const hardSuppression = storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly found: number }>(
      `SELECT 1 AS found
       FROM communication_suppressions
       WHERE profile_id = ?
         AND channel = 'email'
         AND active = 1
         AND reason <> 'user_unsubscribe'
       LIMIT 1`,
      profileId,
    )
    .toArray()
    .at(0);
  return Boolean(hardSuppression);
}

function nonEmptyOrNull(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : null;
}

function resolvePublicSignupTargetListId(
  storage: ContactStoreStorage,
  organizationId: string,
  isListSignup: boolean,
  trimmedToken: string,
): string | null {
  if (!isListSignup) {
    const settings = getContactSignupSettingsFromStore(storage, organizationId);
    if (!settings.enabled) {
      throw new ContactStoreError("contact_list_not_found", "Public signup is not enabled.");
    }
    return null;
  }
  const listRow = storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly listId: string }>(
      `SELECT sl.list_id AS listId
       FROM contact_list_signup_links sl
       JOIN contact_lists l ON l.id = sl.list_id
       WHERE sl.token = ?
         AND sl.enabled = 1
         AND l.system_key IS NULL
       LIMIT 1`,
      trimmedToken,
    )
    .toArray()
    .at(0);
  if (!listRow) {
    throw new ContactStoreError(
      "contact_list_not_found",
      "This signup link is invalid or disabled.",
    );
  }
  return listRow.listId;
}

function upsertPublicSignupContact(
  storage: ContactStoreStorage,
  input: {
    readonly email: string;
    readonly firstName: string | undefined;
    readonly lastName: string | undefined;
    readonly normalized: string;
    readonly now: string;
    readonly signupSource: string;
  },
): {
  readonly contactId: string;
  readonly existing: boolean;
  readonly outcome: "created" | "updated";
  readonly profileId: string | null;
} {
  const existing = storage.sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly id: string;
      readonly profileId: string | null;
    }>(
      `SELECT id, profile_id AS profileId
       FROM contacts
       WHERE normalized_email = ?
       LIMIT 1`,
      input.normalized,
    )
    .toArray()
    .at(0);

  if (existing) {
    // Never overwrite admin-stored fields on existing contacts.
    return {
      contactId: existing.id,
      existing: true,
      outcome: "updated",
      profileId: existing.profileId,
    };
  }

  const contactId = crypto.randomUUID();
  const firstName = nonEmptyOrNull(input.firstName);
  const lastName = nonEmptyOrNull(input.lastName);
  const displayName = deriveDisplayName({ email: input.email, firstName, lastName })
    .trim()
    .slice(0, 200);
  storage.sql.exec(
    `INSERT INTO contacts
       (id, first_name, last_name, display_name, email, normalized_email,
        source, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    contactId,
    firstName,
    lastName,
    displayName.length > 0 ? displayName : null,
    input.email,
    input.normalized,
    input.signupSource,
    input.now,
    input.now,
  );
  return { contactId, existing: false, outcome: "created", profileId: null };
}

function applyEmailOptIn(
  storage: ContactStoreStorage,
  input: {
    readonly contactId: string;
    readonly existing: boolean;
    readonly initialOutcome: "created" | "updated";
    readonly now: string;
    readonly profileId: string | null;
    readonly signupSource: string;
  },
): "created" | "resubscribed" | "suppressed" | "updated" {
  if (input.existing && isHardEmailSuppressed(storage, input.contactId, input.profileId)) {
    return "suppressed";
  }

  let outcome: "created" | "resubscribed" | "updated" = input.initialOutcome;
  if (input.existing) {
    const currentPref = storage.sql
      .exec<{ readonly [column: string]: SqlStorageValue; readonly status: string }>(
        `SELECT status
         FROM contact_communication_preferences
         WHERE contact_id = ? AND channel = 'email'
         LIMIT 1`,
        input.contactId,
      )
      .toArray()
      .at(0);
    if (currentPref?.status === "unsubscribed") {
      outcome = "resubscribed";
    }
  }

  storage.sql.exec(
    `INSERT INTO contact_communication_preferences
       (contact_id, channel, status, source, observed_at, updated_at)
     VALUES (?, 'email', 'subscribed', ?, ?, ?)
     ON CONFLICT(contact_id, channel) DO UPDATE SET
       status = 'subscribed',
       source = excluded.source,
       observed_at = excluded.observed_at,
       updated_at = excluded.updated_at`,
    input.contactId,
    input.signupSource,
    input.now,
    input.now,
  );

  if (input.profileId) {
    const cleared = storage.sql
      .exec<{ readonly [column: string]: SqlStorageValue; readonly doNotEmail: number }>(
        `SELECT do_not_email AS doNotEmail FROM profiles WHERE id = ? LIMIT 1`,
        input.profileId,
      )
      .toArray()
      .at(0);
    if (cleared?.doNotEmail === 1) {
      storage.sql.exec(
        `UPDATE profiles SET do_not_email = 0, updated_at = ? WHERE id = ?`,
        input.now,
        input.profileId,
      );
      if (outcome === "updated") outcome = "resubscribed";
    }
    storage.sql.exec(
      `UPDATE communication_suppressions
       SET active = 0, updated_at = ?
       WHERE profile_id = ?
         AND channel = 'email'
         AND active = 1
         AND reason = 'user_unsubscribe'`,
      input.now,
      input.profileId,
    );
  }

  const marketingOptInListId = ensureSystemContactList(storage.sql, {
    defaultDescription: MARKETING_OPT_IN_DESCRIPTION,
    defaultName: MARKETING_OPT_IN_NAME,
    now: input.now,
    systemKey: MARKETING_OPT_IN_SYSTEM_KEY,
  });
  storage.sql.exec(
    `INSERT OR IGNORE INTO contact_list_memberships (contact_id, list_id, created_at)
     VALUES (?, ?, ?)`,
    input.contactId,
    marketingOptInListId,
    input.now,
  );

  return outcome;
}

export function submitPublicContactSignupInStore(
  storage: ContactStoreStorage,
  input: SubmitPublicContactSignupInput,
): { readonly outcome: "created" | "resubscribed" | "suppressed" | "updated" } {
  if (!organizationIdSchema.safeParse(input.organizationId).success) {
    throw new ContactStoreError("validation_failed", "Invalid organizationId.");
  }
  requireUuid(input.requestId);
  assertOrganization(storage, input.organizationId);

  const parsed = publicContactSignupSubmitRequestSchema.safeParse({
    email: input.email,
    firstName: input.firstName,
    lastName: input.lastName,
    token: input.token,
  });
  if (!parsed.success) {
    throw new ContactStoreError("validation_failed", "A valid email address is required.");
  }

  const normalized = normalizeEmail(parsed.data.email);
  if (!normalized) {
    throw new ContactStoreError("validation_failed", "A valid email address is required.");
  }

  const trimmedToken = parsed.data.token?.trim() ?? "";
  const isListSignup = trimmedToken.length > 0;
  const signupSource = isListSignup ? "public_list_signup" : "public_signup";
  const now = new Date().toISOString();

  let outcome: "created" | "resubscribed" | "suppressed" | "updated" = "created";

  storage.transactionSync(() => {
    const targetListId = resolvePublicSignupTargetListId(
      storage,
      input.organizationId,
      isListSignup,
      trimmedToken,
    );
    const contact = upsertPublicSignupContact(storage, {
      email: parsed.data.email,
      firstName: parsed.data.firstName,
      lastName: parsed.data.lastName,
      normalized,
      now,
      signupSource,
    });

    if (targetListId) {
      storage.sql.exec(
        `INSERT OR IGNORE INTO contact_list_memberships (contact_id, list_id, created_at)
         VALUES (?, ?, ?)`,
        contact.contactId,
        targetListId,
        now,
      );
    }

    outcome = applyEmailOptIn(storage, {
      contactId: contact.contactId,
      existing: contact.existing,
      initialOutcome: contact.outcome,
      now,
      profileId: contact.profileId,
      signupSource,
    });

    writePublicSignupAudit(storage, {
      action:
        outcome === "resubscribed" ? "contact.public_signup_resubscribed" : "contact.public_signup",
      actorId: contact.contactId,
      actorType: "public_link",
      occurredAt: now,
      requestId: input.requestId,
      summary: {
        kind: isListSignup ? "list" : "organization",
        outcome,
        targetListId,
      },
      targetId: contact.contactId,
      targetType: "contact",
    });
  });

  return { outcome };
}
