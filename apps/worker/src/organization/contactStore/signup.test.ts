import { describe, expect, it } from "vitest";

import {
  createFreshContactContext,
  DEFAULT_CONTACT_TEST_ACTOR_ID as ACTOR_ID,
  DEFAULT_CONTACT_TEST_ORG_ID as ORG_ID,
} from "../contactTestkit";
import { createContactListInStore } from "./lists";
import {
  getContactListSignupLinkFromStore,
  getContactSignupSettingsFromStore,
  getPublicContactSignupInfoFromStore,
  submitPublicContactSignupInStore,
  updateContactListSignupLinkInStore,
  updateContactSignupSettingsInStore,
} from "./signup";

const REQ_ID = "33333333-3333-4333-8333-333333333333";
const LIST_ID = "44444444-4444-4444-8444-444444444444";
const SYSTEM_LIST_ID = "55555555-5555-4555-8555-555555555555";

function createTestStorage() {
  return createFreshContactContext().storage;
}

describe("contact public signup store", () => {
  it("defaults org-wide signup to disabled and allows toggling on and off", () => {
    const storage = createTestStorage();
    expect(getContactSignupSettingsFromStore(storage, ORG_ID)).toEqual({
      enabled: false,
      updatedAt: null,
    });
    expect(getPublicContactSignupInfoFromStore(storage, ORG_ID)).toBeNull();
    expect(() =>
      submitPublicContactSignupInStore(storage, {
        email: "fan@example.com",
        organizationId: ORG_ID,
        requestId: REQ_ID,
      }),
    ).toThrow("contact_list_not_found");

    const enabled = updateContactSignupSettingsInStore(storage, {
      actorUserId: ACTOR_ID,
      enabled: true,
      organizationId: ORG_ID,
      requestId: REQ_ID,
    });
    expect(enabled.enabled).toBe(true);
    expect(getPublicContactSignupInfoFromStore(storage, ORG_ID)).toEqual({
      enabled: true,
      kind: "organization",
      listDescription: null,
      listName: null,
    });

    const submitted = submitPublicContactSignupInStore(storage, {
      email: "Fan@Example.com",
      firstName: "Taylor",
      lastName: "Swift",
      organizationId: ORG_ID,
      requestId: REQ_ID,
    });
    expect(submitted.outcome).toBe("created");

    const contactRow = storage.sql
      .exec<{
        readonly email: string;
        readonly first_name: string;
        readonly last_name: string;
        readonly source: string;
      }>(
        "SELECT email, first_name, last_name, source FROM contacts WHERE normalized_email = ?",
        "fan@example.com",
      )
      .toArray()
      .at(0);
    expect(contactRow).toEqual({
      email: "Fan@Example.com",
      first_name: "Taylor",
      last_name: "Swift",
      source: "public_signup",
    });

    const pref = storage.sql
      .exec<{ readonly source: string; readonly status: string }>(
        "SELECT status, source FROM contact_communication_preferences WHERE channel = 'email'",
      )
      .toArray()
      .at(0);
    expect(pref).toEqual({ source: "public_signup", status: "subscribed" });

    const marketingMembers = storage.sql
      .exec<{ readonly cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM contact_list_memberships m
         JOIN contact_lists l ON l.id = m.list_id
         WHERE l.system_key = 'marketing_opt_in'`,
      )
      .toArray()
      .at(0);
    expect(marketingMembers?.cnt).toBe(1);

    updateContactSignupSettingsInStore(storage, {
      actorUserId: ACTOR_ID,
      enabled: false,
      organizationId: ORG_ID,
      requestId: REQ_ID,
    });
    expect(getPublicContactSignupInfoFromStore(storage, ORG_ID)).toBeNull();
  });

  it("supports per-custom-list signup links, rotation, and blocks auto-managed lists", () => {
    const storage = createTestStorage();
    createContactListInStore(storage, {
      actorUserId: ACTOR_ID,
      description: "Updates for the spring concert.",
      listId: LIST_ID,
      name: "Spring Concert 2027",
      organizationId: ORG_ID,
      requestId: REQ_ID,
    });

    const now = new Date().toISOString();
    storage.sql.exec(
      `INSERT INTO contact_lists (id, name, system_key, created_at, updated_at)
       VALUES (?, 'All Ticket Purchasers', 'all_ticket_purchasers', ?, ?)`,
      SYSTEM_LIST_ID,
      now,
      now,
    );

    expect(() => getContactListSignupLinkFromStore(storage, ORG_ID, SYSTEM_LIST_ID)).toThrow(
      "contact_list_system_managed",
    );

    const enabled = updateContactListSignupLinkInStore(storage, {
      action: "enable",
      actorUserId: ACTOR_ID,
      listId: LIST_ID,
      organizationId: ORG_ID,
      requestId: REQ_ID,
    });
    expect(enabled.enabled).toBe(true);
    expect(enabled.token).toBeTruthy();
    if (!enabled.token) {
      throw new Error("Expected enabled signup link to return a token.");
    }

    const firstToken = enabled.token;
    expect(getPublicContactSignupInfoFromStore(storage, ORG_ID, firstToken)).toEqual({
      enabled: true,
      kind: "list",
      listDescription: "Updates for the spring concert.",
      listName: "Spring Concert 2027",
    });

    const signup = submitPublicContactSignupInStore(storage, {
      email: "listener@example.com",
      firstName: "Jordan",
      organizationId: ORG_ID,
      requestId: REQ_ID,
      token: firstToken,
    });
    expect(signup.outcome).toBe("created");

    const memberships = storage.sql
      .exec<{ readonly list_id: string }>(
        "SELECT list_id FROM contact_list_memberships ORDER BY list_id",
      )
      .toArray();
    expect(memberships.length).toBe(2);
    expect(memberships.some((row) => row.list_id === LIST_ID)).toBe(true);

    const rotated = updateContactListSignupLinkInStore(storage, {
      action: "rotate",
      actorUserId: ACTOR_ID,
      listId: LIST_ID,
      organizationId: ORG_ID,
      requestId: REQ_ID,
    });
    expect(rotated.token).toBeTruthy();
    expect(rotated.token).not.toBe(firstToken);
    expect(getPublicContactSignupInfoFromStore(storage, ORG_ID, firstToken)).toBeNull();
    expect(getPublicContactSignupInfoFromStore(storage, ORG_ID, rotated.token)).not.toBeNull();
  });

  it("never overwrites existing contact fields, resubscribes unsubscribed, and keeps bounces suppressed", () => {
    const storage = createTestStorage();
    updateContactSignupSettingsInStore(storage, {
      actorUserId: ACTOR_ID,
      enabled: true,
      organizationId: ORG_ID,
      requestId: REQ_ID,
    });

    const now = new Date().toISOString();
    const unsubId = "66666666-6666-4666-8666-666666666666";
    const bounceId = "77777777-7777-4777-8777-777777777777";

    storage.sql.exec(
      `INSERT INTO contacts (id, first_name, last_name, display_name, email, normalized_email, source, created_at, updated_at)
       VALUES (?, 'Original', 'Name', 'Original Name', 'unsub@example.com', 'unsub@example.com', 'roster', ?, ?)`,
      unsubId,
      now,
      now,
    );
    storage.sql.exec(
      `INSERT INTO contact_communication_preferences (contact_id, channel, status, source, observed_at, updated_at)
       VALUES (?, 'email', 'unsubscribed', 'user_unsubscribe', ?, ?)`,
      unsubId,
      now,
      now,
    );

    const resub = submitPublicContactSignupInStore(storage, {
      email: "unsub@example.com",
      firstName: "Family",
      lastName: "Member",
      organizationId: ORG_ID,
      requestId: REQ_ID,
    });
    expect(resub.outcome).toBe("resubscribed");

    const preserved = storage.sql
      .exec<{ readonly first_name: string; readonly last_name: string }>(
        "SELECT first_name, last_name FROM contacts WHERE id = ?",
        unsubId,
      )
      .toArray()
      .at(0);
    expect(preserved).toEqual({ first_name: "Original", last_name: "Name" });

    const updatedPref = storage.sql
      .exec<{ readonly status: string }>(
        "SELECT status FROM contact_communication_preferences WHERE contact_id = ? AND channel = 'email'",
        unsubId,
      )
      .toArray()
      .at(0);
    expect(updatedPref?.status).toBe("subscribed");

    storage.sql.exec(
      `INSERT INTO contacts (id, first_name, last_name, display_name, email, normalized_email, source, created_at, updated_at)
       VALUES (?, 'Bounced', 'User', 'Bounced User', 'bounce@example.com', 'bounce@example.com', 'import', ?, ?)`,
      bounceId,
      now,
      now,
    );
    storage.sql.exec(
      `INSERT INTO contact_communication_preferences (contact_id, channel, status, source, observed_at, updated_at)
       VALUES (?, 'email', 'unsubscribed', 'provider_bounce', ?, ?)`,
      bounceId,
      now,
      now,
    );

    const suppressed = submitPublicContactSignupInStore(storage, {
      email: "bounce@example.com",
      organizationId: ORG_ID,
      requestId: REQ_ID,
    });
    expect(suppressed.outcome).toBe("suppressed");

    const stillSuppressed = storage.sql
      .exec<{ readonly source: string; readonly status: string }>(
        "SELECT status, source FROM contact_communication_preferences WHERE contact_id = ? AND channel = 'email'",
        bounceId,
      )
      .toArray()
      .at(0);
    expect(stillSuppressed).toEqual({ source: "provider_bounce", status: "unsubscribed" });
  });

  it("clamps combined public signup display_name to 200 chars so contact reads never throw ZodError (BUG-030)", () => {
    const storage = createTestStorage();
    updateContactSignupSettingsInStore(storage, {
      actorUserId: ACTOR_ID,
      enabled: true,
      organizationId: ORG_ID,
      requestId: REQ_ID,
    });
    const longFirst = "A".repeat(150);
    const longLast = "B".repeat(150);
    const res = submitPublicContactSignupInStore(storage, {
      email: "longname@example.com",
      firstName: longFirst,
      lastName: longLast,
      organizationId: ORG_ID,
      requestId: REQ_ID,
    });
    expect(res.outcome).toBe("created");
    const row = storage.sql
      .exec<{ readonly display_name: string }>(
        "SELECT display_name FROM contacts WHERE email = 'longname@example.com'",
      )
      .toArray()
      .at(0);
    expect(row?.display_name.length).toBe(200);
  });
});
