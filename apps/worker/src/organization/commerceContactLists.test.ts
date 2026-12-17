import type { SqlStorageValue } from "@cloudflare/workers-types";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";

import {
  ALL_TICKET_PURCHASERS_SYSTEM_KEY,
  eventTicketPurchasersSystemKey,
  MARKETING_OPT_IN_SYSTEM_KEY,
} from "./commerceContactLists";
import { unsubscribeCommunicationContactInStore } from "./communicationStore/unsubscribe";
import {
  ContactStoreError,
  createContactListInStore,
  deleteContactListInStore,
  listContactListsFromStore,
  updateContactInStore,
  updateContactListInStore,
  type ContactStoreStorage,
} from "./contactStore";
import { createDonationCheckout } from "./donation/checkout";
import { createManualDonation } from "./donation/manual";
import { completeStripeDonation } from "./donation/stripeLifecycle";
import { applyOrganizationMigration, migrateOrganization } from "./migrations";
import { organizationSchemaMigrations } from "./schema/migrations";
import { createFakeCheckout } from "./ticketingStore/checkout";
import { completeStripeTicketPurchase } from "./ticketingStore/payments";

const ORG_ID = "org-commerce-contact-lists-test";
const ACTOR_ID = "user-tester-001";
const NOW = "2026-03-01T12:00:00.000Z";
const CONCERT_A_ID = "11111111-1111-4111-8111-111111111111";
const CONCERT_B_ID = "22222222-2222-4222-8222-222222222222";
const BUNDLE_ID = "33333333-3333-4333-8333-333333333333";

function toSupportedValue(value: unknown): null | number | bigint | string | Uint8Array {
  if (
    value === null ||
    typeof value === "number" ||
    typeof value === "bigint" ||
    typeof value === "string" ||
    value instanceof Uint8Array
  ) {
    return value;
  }
  if (typeof value === "boolean") return value ? 1 : 0;
  throw new Error(`Unsupported SQLite binding type: ${typeof value}`);
}

function isReadQuery(query: string): boolean {
  const normalized = query.trim().toUpperCase();
  return (
    normalized.startsWith("SELECT") ||
    normalized.startsWith("PRAGMA") ||
    normalized.startsWith("EXPLAIN") ||
    normalized.startsWith("WITH")
  );
}

function isRowArray<T>(value: unknown, fallback: readonly T[]): value is T[] {
  return Array.isArray(value) && fallback.length >= 0;
}

function asDurable(storage: ContactStoreStorage): DurableObjectStorage {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- test-only structural adapter for the sql/transactionSync surface; call-site compatibility is verified by typecheck.
  return storage as unknown as DurableObjectStorage;
}

function createDurableStorage(db: DatabaseSync): ContactStoreStorage {
  let depth = 0;
  const sql = {
    exec<T extends Record<string, SqlStorageValue> = Record<string, SqlStorageValue>>(
      query: string,
      ...bindings: readonly unknown[]
    ) {
      const statement = db.prepare(query);
      const params = bindings.map(toSupportedValue);
      const fallback: readonly T[] = [];
      let rows: T[] = [];
      let rowsWritten = 0;
      if (isReadQuery(query) || /\bRETURNING\b/i.test(query)) {
        const raw: unknown = statement.all(...params);
        rows = isRowArray(raw, fallback) ? raw : [];
      } else {
        const info = statement.run(...params);
        rowsWritten = Number(info.changes);
      }
      return {
        [Symbol.iterator](): Iterator<T> {
          return rows[Symbol.iterator]();
        },
        one(): T {
          const first = rows[0];
          if (first === undefined) throw new Error(`Expected one row for: ${query}`);
          return first;
        },
        rowsRead: rows.length,
        rowsWritten,
        toArray(): T[] {
          return rows;
        },
      };
    },
  };
  return {
    sql,
    transactionSync<T>(fn: () => T): T {
      const savepoint = `sp_${String(depth)}`;
      depth += 1;
      db.exec(depth === 1 ? "BEGIN" : `SAVEPOINT ${savepoint}`);
      try {
        const result = fn();
        db.exec(depth === 1 ? "COMMIT" : `RELEASE SAVEPOINT ${savepoint}`);
        return result;
      } catch (error: unknown) {
        db.exec(depth === 1 ? "ROLLBACK" : `ROLLBACK TO SAVEPOINT ${savepoint}`);
        if (depth > 1) db.exec(`RELEASE SAVEPOINT ${savepoint}`);
        throw error;
      } finally {
        depth -= 1;
      }
    },
  };
}

function uuidFor(seed: number): string {
  return `00000000-0000-4000-8000-${String(seed).padStart(12, "0")}`;
}

function createMigratedContext(upToVersion?: number) {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const storage = createDurableStorage(db);
  const durable = asDurable(storage);
  if (upToVersion === undefined) {
    migrateOrganization(durable);
  } else {
    storage.sql.exec(`CREATE TABLE IF NOT EXISTS organization_schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL
    ) STRICT`);
    const superseded = new Set(
      organizationSchemaMigrations.flatMap((migration) => migration.supersedes ?? []),
    );
    for (const migration of organizationSchemaMigrations) {
      if (migration.version > upToVersion || superseded.has(migration.version)) continue;
      applyOrganizationMigration(durable, migration, NOW);
    }
  }
  db.prepare(
    `INSERT INTO organization_metadata
      (organization_id, name, slug, lifecycle_state, created_at, updated_at)
     VALUES (?, 'Test Choir', 'test-choir', 'active', ?, ?)`,
  ).run(ORG_ID, NOW, NOW);
  return { db, durable, storage };
}

function seedPerformance(db: DatabaseSync, id: string, title: string): void {
  const futureStartsAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
  db.prepare(
    `INSERT INTO events
      (id, title, type, starts_at, created_at, updated_at,
       is_ticketing_enabled, advance_price_cents, day_of_price_cents)
     VALUES (?, ?, 'Performance', ?, ?, ?, 1, 2000, 2500)`,
  ).run(id, title, futureStartsAt, NOW, NOW);
}

function seedBundle(db: DatabaseSync, bundleId: string, eventIds: readonly string[]): void {
  const futureSaleEnd = new Date(Date.now() + 13 * 24 * 60 * 60 * 1000).toISOString();
  db.prepare(
    `INSERT INTO ticket_bundles
      (id, title, price_cents, capacity, sale_end_at, is_active, created_at, updated_at)
     VALUES (?, 'Season Pass', 4000, 100, ?, 1, ?, ?)`,
  ).run(bundleId, futureSaleEnd, NOW, NOW);
  eventIds.forEach((eventId, index) => {
    db.prepare(
      `INSERT INTO ticket_bundle_events (bundle_id, event_id, sort_order) VALUES (?, ?, ?)`,
    ).run(bundleId, eventId, index);
  });
}

function readStringProp(row: unknown, key: string): string | undefined {
  if (typeof row !== "object" || row === null || !(key in row)) return undefined;
  const value: unknown = Object.getOwnPropertyDescriptor(row, key)?.value;
  return typeof value === "string" ? value : undefined;
}

function readNumberProp(row: unknown, key: string): number | undefined {
  if (typeof row !== "object" || row === null || !(key in row)) return undefined;
  const value: unknown = Object.getOwnPropertyDescriptor(row, key)?.value;
  return typeof value === "number" ? value : undefined;
}

function listMemberEmailsBySystemKey(db: DatabaseSync, systemKey: string): string[] {
  const raw: unknown = db
    .prepare(
      `SELECT c.normalized_email AS email
       FROM contact_lists l
       JOIN contact_list_memberships m ON m.list_id = l.id
       JOIN contacts c ON c.id = m.contact_id
       WHERE l.system_key = ?
       ORDER BY c.normalized_email ASC`,
    )
    .all(systemKey);
  if (!Array.isArray(raw)) return [];
  return raw
    .map((row) => readStringProp(row, "email"))
    .filter((email): email is string => email !== undefined);
}

function systemListByKey(
  db: DatabaseSync,
  systemKey: string,
): { readonly id: string; readonly name: string } | undefined {
  const row: unknown = db
    .prepare("SELECT id, name FROM contact_lists WHERE system_key = ? LIMIT 1")
    .get(systemKey);
  const id = readStringProp(row, "id");
  const name = readStringProp(row, "name");
  if (id === undefined || name === undefined) return undefined;
  return { id, name };
}

const IDENTITY = {
  name: "Test Choir",
  organizationId: ORG_ID,
  slug: "test-choir",
  timezone: "America/New_York",
};

describe("auto-managed commerce contact lists", () => {
  it("enrolls single-concert paid buyers into concert, all-purchasers, and optional marketing lists", () => {
    const { db, durable, storage } = createMigratedContext();
    seedPerformance(db, CONCERT_A_ID, "Spring Gala");

    const optedIn = createFakeCheckout(
      durable,
      {
        action: "create_fake_checkout",
        checkout: {
          buyerEmail: "alice@example.com",
          buyerName: "Alice Singer",
          checkoutRequestId: uuidFor(1),
          eventId: CONCERT_A_ID,
          marketingOptIn: true,
          quantity: 2,
        },
        organizationId: ORG_ID,
        providerSessionId: "fake_session_1",
        purchaseId: uuidFor(2),
      },
      IDENTITY,
    );
    expect(optedIn.status).toBe(201);

    const noMarketing = createFakeCheckout(
      durable,
      {
        action: "create_fake_checkout",
        checkout: {
          buyerEmail: "bob@example.com",
          buyerName: "Bob Patron",
          checkoutRequestId: uuidFor(3),
          eventId: CONCERT_A_ID,
          marketingOptIn: false,
          quantity: 1,
        },
        organizationId: ORG_ID,
        providerSessionId: "fake_session_2",
        purchaseId: uuidFor(4),
      },
      IDENTITY,
    );
    expect(noMarketing.status).toBe(201);

    const concertList = systemListByKey(db, eventTicketPurchasersSystemKey(CONCERT_A_ID));
    expect(concertList?.name).toBe("Spring Gala — Ticket Purchasers");
    expect(listMemberEmailsBySystemKey(db, eventTicketPurchasersSystemKey(CONCERT_A_ID))).toEqual([
      "alice@example.com",
      "bob@example.com",
    ]);
    expect(listMemberEmailsBySystemKey(db, ALL_TICKET_PURCHASERS_SYSTEM_KEY)).toEqual([
      "alice@example.com",
      "bob@example.com",
    ]);
    expect(listMemberEmailsBySystemKey(db, MARKETING_OPT_IN_SYSTEM_KEY)).toEqual([
      "alice@example.com",
    ]);

    const listed = listContactListsFromStore(storage, ORG_ID).lists;
    const listedConcert = listed.find((list) => list.id === concertList?.id);
    const listedAll = listed.find((list) => list.name === "All Ticket Purchasers");
    const listedMarketing = listed.find((list) => list.name === "Marketing Opt-In");
    expect(listedConcert?.eventStartsAt).toBeTruthy();
    expect(listedAll?.eventStartsAt).toBeNull();
    expect(listedMarketing?.eventStartsAt).toBeNull();
  });

  it("enrolls bundle buyers into every included concert list plus All Ticket Purchasers", () => {
    const { db, durable } = createMigratedContext();
    seedPerformance(db, CONCERT_A_ID, "Autumn Concert");
    seedPerformance(db, CONCERT_B_ID, "Winter Holiday");
    seedBundle(db, BUNDLE_ID, [CONCERT_A_ID, CONCERT_B_ID]);

    const res = createFakeCheckout(
      durable,
      {
        action: "create_fake_checkout",
        checkout: {
          bundleId: BUNDLE_ID,
          buyerEmail: "bundle@example.com",
          buyerName: "Bundle Buyer",
          checkoutRequestId: uuidFor(10),
          marketingOptIn: true,
          quantity: 1,
        },
        organizationId: ORG_ID,
        providerSessionId: "fake_bundle_1",
        purchaseId: uuidFor(11),
      },
      IDENTITY,
    );
    expect(res.status).toBe(201);

    expect(listMemberEmailsBySystemKey(db, eventTicketPurchasersSystemKey(CONCERT_A_ID))).toEqual([
      "bundle@example.com",
    ]);
    expect(listMemberEmailsBySystemKey(db, eventTicketPurchasersSystemKey(CONCERT_B_ID))).toEqual([
      "bundle@example.com",
    ]);
    expect(listMemberEmailsBySystemKey(db, ALL_TICKET_PURCHASERS_SYSTEM_KEY)).toEqual([
      "bundle@example.com",
    ]);
    expect(listMemberEmailsBySystemKey(db, MARKETING_OPT_IN_SYSTEM_KEY)).toEqual([
      "bundle@example.com",
    ]);
  });

  it("waits until Stripe fulfillment to enroll pending ticket purchases", () => {
    const { db, durable, storage } = createMigratedContext();
    seedPerformance(db, CONCERT_A_ID, "Spring Gala");

    const pending = createFakeCheckout(
      durable,
      {
        action: "create_stripe_pending",
        checkout: {
          buyerEmail: "pending@example.com",
          buyerName: "Pending Buyer",
          checkoutRequestId: uuidFor(20),
          eventId: CONCERT_A_ID,
          marketingOptIn: true,
          quantity: 1,
        },
        organizationId: ORG_ID,
        providerSessionId: "cs_pending_1",
        purchaseId: uuidFor(21),
      },
      IDENTITY,
    );
    expect(pending.status).toBe(201);
    expect(listContactListsFromStore(storage, ORG_ID).lists).toHaveLength(0);

    const pendingAmount = readNumberProp(
      db
        .prepare("SELECT amount_paid_cents AS amount FROM ticket_purchases WHERE id = ?")
        .get(uuidFor(21)),
      "amount",
    );
    expect(pendingAmount).toBeTypeOf("number");
    const fulfilled = completeStripeTicketPurchase(durable, {
      action: "stripe_ticket_completed",
      amountTotalCents: pendingAmount ?? 0,
      currency: "usd",
      organizationId: ORG_ID,
      providerPaymentId: "pi_paid_1",
      providerSessionId: "cs_pending_1",
      stripeEventId: "evt_ticket_1",
    });
    expect(fulfilled.response.status).toBe(200);
    expect(listMemberEmailsBySystemKey(db, eventTicketPurchasersSystemKey(CONCERT_A_ID))).toEqual([
      "pending@example.com",
    ]);
    expect(listMemberEmailsBySystemKey(db, ALL_TICKET_PURCHASERS_SYSTEM_KEY)).toEqual([
      "pending@example.com",
    ]);
    expect(listMemberEmailsBySystemKey(db, MARKETING_OPT_IN_SYSTEM_KEY)).toEqual([
      "pending@example.com",
    ]);
  });

  it("enrolls donors who opt into marketing across fake, Stripe, and manual donations", () => {
    const { db, durable } = createMigratedContext();

    const fakeDonor = createDonationCheckout(durable, {
      action: "create_donation_checkout",
      checkout: {
        amountCents: 2500,
        anonymous: false,
        buyerEmail: "donor1@example.com",
        buyerName: "Donor One",
        checkoutRequestId: uuidFor(30),
        marketingConsent: true,
        tributeName: "",
        tributeNotifyEmail: "",
        tributeType: "none",
      },
      donationId: uuidFor(31),
      organizationId: ORG_ID,
      providerSessionId: "fake_don_1",
    });
    expect(fakeDonor.status).toBe(201);

    const noConsentDonor = createDonationCheckout(durable, {
      action: "create_donation_checkout",
      checkout: {
        amountCents: 1500,
        anonymous: false,
        buyerEmail: "donor-no@example.com",
        buyerName: "Donor No",
        checkoutRequestId: uuidFor(32),
        marketingConsent: false,
        tributeName: "",
        tributeNotifyEmail: "",
        tributeType: "none",
      },
      donationId: uuidFor(33),
      organizationId: ORG_ID,
      providerSessionId: "fake_don_2",
    });
    expect(noConsentDonor.status).toBe(201);

    const pendingStripe = createDonationCheckout(durable, {
      action: "create_stripe_pending_donation",
      checkout: {
        amountCents: 3000,
        anonymous: false,
        buyerEmail: "donor-stripe@example.com",
        buyerName: "Stripe Donor",
        checkoutRequestId: uuidFor(34),
        marketingConsent: true,
        tributeName: "",
        tributeNotifyEmail: "",
        tributeType: "none",
      },
      donationId: uuidFor(35),
      organizationId: ORG_ID,
      providerSessionId: "cs_don_1",
    });
    expect(pendingStripe.status).toBe(201);
    expect(listMemberEmailsBySystemKey(db, MARKETING_OPT_IN_SYSTEM_KEY)).toEqual([
      "donor1@example.com",
    ]);

    const completedStripe = completeStripeDonation(durable, {
      action: "stripe_donation_completed",
      amountTotalCents: 3000,
      currency: "usd",
      organizationId: ORG_ID,
      providerPaymentId: "pi_don_1",
      providerSessionId: "cs_don_1",
      stripeEventId: "evt_don_1",
    });
    expect(completedStripe.status).toBe(200);

    const manual = createManualDonation(durable, {
      action: "create_manual_donation",
      actorUserId: ACTOR_ID,
      donation: {
        amountCents: 5000,
        anonymous: false,
        buyerEmail: "donor-manual@example.com",
        buyerName: "Manual Donor",
        marketingConsent: true,
        paymentMethod: "check",
        paymentReference: "CHK-101",
        thankYouSent: false,
        tributeName: "",
        tributeNotifyEmail: "",
        tributeType: "none",
      },
      donationId: uuidFor(36),
      organizationId: ORG_ID,
      requestId: uuidFor(37),
    });
    expect(manual.status).toBe(201);

    expect(listMemberEmailsBySystemKey(db, MARKETING_OPT_IN_SYSTEM_KEY)).toEqual([
      "donor-manual@example.com",
      "donor-stripe@example.com",
      "donor1@example.com",
    ]);
    expect(systemListByKey(db, ALL_TICKET_PURCHASERS_SYSTEM_KEY)).toBeUndefined();
  });

  it("allows renaming system lists without duplicating on later purchases and blocks deletion", () => {
    const { db, durable, storage } = createMigratedContext();
    seedPerformance(db, CONCERT_A_ID, "Spring Gala");

    createFakeCheckout(
      durable,
      {
        action: "create_fake_checkout",
        checkout: {
          buyerEmail: "first@example.com",
          buyerName: "First Buyer",
          checkoutRequestId: uuidFor(40),
          eventId: CONCERT_A_ID,
          marketingOptIn: false,
          quantity: 1,
        },
        organizationId: ORG_ID,
        providerSessionId: "fake_r_1",
        purchaseId: uuidFor(41),
      },
      IDENTITY,
    );

    const allList = systemListByKey(db, ALL_TICKET_PURCHASERS_SYSTEM_KEY);
    expect(allList).toBeDefined();
    if (!allList) throw new Error("Expected All Ticket Purchasers list to exist");
    const updated = updateContactListInStore(storage, {
      actorUserId: ACTOR_ID,
      listId: allList.id,
      name: "Concert Patrons",
      organizationId: ORG_ID,
      requestId: uuidFor(42),
    });
    expect(updated.list.name).toBe("Concert Patrons");
    expect(updated.list.systemManaged).toBe(true);

    // Second purchase reuses the renamed list instead of creating a duplicate.
    createFakeCheckout(
      durable,
      {
        action: "create_fake_checkout",
        checkout: {
          buyerEmail: "second@example.com",
          buyerName: "Second Buyer",
          checkoutRequestId: uuidFor(43),
          eventId: CONCERT_A_ID,
          marketingOptIn: false,
          quantity: 1,
        },
        organizationId: ORG_ID,
        providerSessionId: "fake_r_2",
        purchaseId: uuidFor(44),
      },
      IDENTITY,
    );
    expect(listMemberEmailsBySystemKey(db, ALL_TICKET_PURCHASERS_SYSTEM_KEY)).toEqual([
      "first@example.com",
      "second@example.com",
    ]);
    expect(listContactListsFromStore(storage, ORG_ID).lists).toHaveLength(2);

    // Deleting a system-managed list is rejected.
    expect(() =>
      deleteContactListInStore(storage, {
        actorUserId: ACTOR_ID,
        listId: allList.id,
        organizationId: ORG_ID,
        requestId: uuidFor(45),
      }),
    ).toThrow(ContactStoreError);
    let caughtError: unknown;
    try {
      deleteContactListInStore(storage, {
        actorUserId: ACTOR_ID,
        listId: allList.id,
        organizationId: ORG_ID,
        requestId: uuidFor(46),
      });
    } catch (error: unknown) {
      caughtError = error;
    }
    expect(caughtError).toBeInstanceOf(ContactStoreError);
    if (caughtError instanceof ContactStoreError) {
      expect(caughtError.code).toBe("contact_list_system_managed");
    }

    // Regular user-created lists still delete normally.
    const manualList = createContactListInStore(storage, {
      actorUserId: ACTOR_ID,
      listId: uuidFor(47),
      name: "Board Members",
      organizationId: ORG_ID,
      requestId: uuidFor(48),
    });
    expect(manualList.list.systemManaged).toBe(false);
    expect(
      deleteContactListInStore(storage, {
        actorUserId: ACTOR_ID,
        listId: manualList.list.id,
        organizationId: ORG_ID,
        requestId: uuidFor(49),
      }).deleted,
    ).toBe(true);
  });

  it("removes contacts from Marketing Opt-In on unsubscribe and does not re-add them later", async () => {
    const { db, durable, storage } = createMigratedContext();
    seedPerformance(db, CONCERT_A_ID, "Spring Gala");
    seedPerformance(db, CONCERT_B_ID, "Fall Gala");

    createFakeCheckout(
      durable,
      {
        action: "create_fake_checkout",
        checkout: {
          buyerEmail: "unsub@example.com",
          buyerName: "Unsub Buyer",
          checkoutRequestId: uuidFor(50),
          eventId: CONCERT_A_ID,
          marketingOptIn: true,
          quantity: 1,
        },
        organizationId: ORG_ID,
        providerSessionId: "fake_u_1",
        purchaseId: uuidFor(51),
      },
      IDENTITY,
    );
    createFakeCheckout(
      durable,
      {
        action: "create_fake_checkout",
        checkout: {
          buyerEmail: "admin-unsub@example.com",
          buyerName: "Admin Unsub",
          checkoutRequestId: uuidFor(52),
          eventId: CONCERT_A_ID,
          marketingOptIn: true,
          quantity: 1,
        },
        organizationId: ORG_ID,
        providerSessionId: "fake_u_2",
        purchaseId: uuidFor(53),
      },
      IDENTITY,
    );

    const contactId = readStringProp(
      db.prepare("SELECT id FROM contacts WHERE normalized_email = 'unsub@example.com'").get(),
      "id",
    );
    const adminUnsubContactId = readStringProp(
      db
        .prepare("SELECT id FROM contacts WHERE normalized_email = 'admin-unsub@example.com'")
        .get(),
      "id",
    );
    if (!contactId || !adminUnsubContactId) throw new Error("Expected seeded contacts");

    // Public unsubscribe link removes from Marketing Opt-In only.
    const unsubRes = await unsubscribeCommunicationContactInStore(
      durable,
      new Request("https://internal/unsubscribe-contact", {
        body: JSON.stringify({
          contactId,
          organizationId: ORG_ID,
          requestId: uuidFor(54),
        }),
        method: "POST",
      }),
    );
    expect(unsubRes.status).toBe(200);

    // Admin setting emailStatus = unsubscribed also removes from Marketing Opt-In.
    updateContactInStore(storage, {
      actorUserId: ACTOR_ID,
      contactId: adminUnsubContactId,
      emailStatus: "unsubscribed",
      organizationId: ORG_ID,
      requestId: uuidFor(55),
    });

    expect(listMemberEmailsBySystemKey(db, MARKETING_OPT_IN_SYSTEM_KEY)).toEqual([]);
    expect(listMemberEmailsBySystemKey(db, ALL_TICKET_PURCHASERS_SYSTEM_KEY)).toEqual([
      "admin-unsub@example.com",
      "unsub@example.com",
    ]);

    // A later purchase with marketingOptIn checked must not re-add an unsubscribed contact.
    createFakeCheckout(
      durable,
      {
        action: "create_fake_checkout",
        checkout: {
          buyerEmail: "unsub@example.com",
          buyerName: "Unsub Buyer",
          checkoutRequestId: uuidFor(56),
          eventId: CONCERT_B_ID,
          marketingOptIn: true,
          quantity: 1,
        },
        organizationId: ORG_ID,
        providerSessionId: "fake_u_3",
        purchaseId: uuidFor(57),
      },
      IDENTITY,
    );
    expect(listMemberEmailsBySystemKey(db, MARKETING_OPT_IN_SYSTEM_KEY)).toEqual([]);
    expect(listMemberEmailsBySystemKey(db, eventTicketPurchasersSystemKey(CONCERT_B_ID))).toEqual([
      "unsub@example.com",
    ]);
  });

  it("backfills historical paid purchases and opted-in donations on v170 -> v172 migration", () => {
    const { db, durable } = createMigratedContext(170);
    seedPerformance(db, CONCERT_A_ID, "Legacy Spring");
    seedPerformance(db, CONCERT_B_ID, "Legacy Winter");
    seedBundle(db, BUNDLE_ID, [CONCERT_A_ID, CONCERT_B_ID]);

    // Seed an existing unsubscribed contact.
    const unsubContactId = uuidFor(70);
    db.prepare(
      `INSERT INTO contacts
        (id, display_name, email, normalized_email, source, created_at, updated_at)
       VALUES (?, 'Opted Out', 'optedout@example.com', 'optedout@example.com', 'ticket_purchase', ?, ?)`,
    ).run(unsubContactId, NOW, NOW);
    db.prepare(
      `INSERT INTO contact_communication_preferences
        (contact_id, channel, status, source, observed_at, updated_at)
       VALUES (?, 'email', 'unsubscribed', 'user_unsubscribe', ?, ?)`,
    ).run(unsubContactId, NOW, NOW);

    // Historical paid single-concert purchase (unlinked contact_id = NULL).
    db.prepare(
      `INSERT INTO ticket_purchases
        (id, checkout_request_id, event_id, event_title, event_starts_at, event_timezone,
         buyer_name, buyer_email, quantity, unit_price_cents, fee_cents, amount_paid_cents,
         provider_session_id, provider_payment_id, status, marketing_opt_in,
         created_at, updated_at, contact_id)
       VALUES (?, ?, ?, 'Legacy Spring', ?, 'UTC', 'Past Buyer', 'past@example.com', 2, 2500, 0, 5000,
               'cs_old_1', 'pi_old_1', 'paid', 1, ?, ?, NULL)`,
    ).run(uuidFor(71), uuidFor(72), CONCERT_A_ID, NOW, NOW, NOW);

    // Historical paid bundle purchase covering both concerts.
    const bundlePurchaseId = uuidFor(73);
    db.prepare(
      `INSERT INTO ticket_purchases
        (id, checkout_request_id, event_id, bundle_id, bundle_title, event_title, event_starts_at, event_timezone,
         buyer_name, buyer_email, quantity, unit_price_cents, fee_cents, amount_paid_cents,
         provider_session_id, provider_payment_id, status, marketing_opt_in,
         created_at, updated_at, contact_id)
       VALUES (?, ?, ?, ?, 'Season Pass', 'Legacy Spring', ?, 'UTC', 'Bundle Past', 'bundlepast@example.com',
               1, 4000, 0, 4000, 'cs_old_2', 'pi_old_2', 'paid', 0, ?, ?, NULL)`,
    ).run(bundlePurchaseId, uuidFor(74), CONCERT_A_ID, BUNDLE_ID, NOW, NOW, NOW);
    db.prepare(
      "INSERT INTO ticket_bundle_allocations (purchase_id, event_id, quantity) VALUES (?, ?, 1)",
    ).run(bundlePurchaseId, CONCERT_A_ID);
    db.prepare(
      "INSERT INTO ticket_bundle_allocations (purchase_id, event_id, quantity) VALUES (?, ?, 1)",
    ).run(bundlePurchaseId, CONCERT_B_ID);

    // Historical paid purchase by already-unsubscribed contact with marketing_opt_in = 1.
    db.prepare(
      `INSERT INTO ticket_purchases
        (id, checkout_request_id, event_id, event_title, event_starts_at, event_timezone,
         buyer_name, buyer_email, quantity, unit_price_cents, fee_cents, amount_paid_cents,
         provider_session_id, provider_payment_id, status, marketing_opt_in,
         created_at, updated_at, contact_id)
       VALUES (?, ?, ?, 'Legacy Spring', ?, 'UTC', 'Opted Out', 'optedout@example.com', 1, 2500, 0, 2500,
               'cs_old_3', 'pi_old_3', 'paid', 1, ?, ?, ?)`,
    ).run(uuidFor(75), uuidFor(76), CONCERT_A_ID, NOW, NOW, NOW, unsubContactId);

    // Historical pending purchase (must NOT be backfilled).
    db.prepare(
      `INSERT INTO ticket_purchases
        (id, checkout_request_id, event_id, event_title, event_starts_at, event_timezone,
         buyer_name, buyer_email, quantity, unit_price_cents, fee_cents, amount_paid_cents,
         provider_session_id, provider_payment_id, status, marketing_opt_in,
         created_at, updated_at, contact_id)
       VALUES (?, ?, ?, 'Legacy Spring', ?, 'UTC', 'Still Pending', 'stillpending@example.com', 1, 2500, 0, 2500,
               'cs_old_4', '', 'pending', 1, ?, ?, NULL)`,
    ).run(uuidFor(77), uuidFor(78), CONCERT_A_ID, NOW, NOW, NOW);

    // Historical paid donation with marketing_consent = 1.
    db.prepare(
      `INSERT INTO donations
        (id, checkout_request_id, status, amount_cents, fee_cents, tribute_type,
         tribute_name, tribute_notify_email, anonymous, marketing_consent,
         buyer_name, buyer_email, provider_session_id, provider_payment_id,
         created_at, updated_at, contact_id)
       VALUES (?, ?, 'paid', 3000, 0, 'none', '', '', 0, 1, 'Past Donor',
               'pastdonor@example.com', 'cs_don_old', 'pi_don_old', ?, ?, NULL)`,
    ).run(uuidFor(79), uuidFor(80), NOW, NOW);

    // Apply v171 + v172.
    migrateOrganization(durable);

    expect(listMemberEmailsBySystemKey(db, eventTicketPurchasersSystemKey(CONCERT_A_ID))).toEqual([
      "bundlepast@example.com",
      "optedout@example.com",
      "past@example.com",
    ]);
    expect(listMemberEmailsBySystemKey(db, eventTicketPurchasersSystemKey(CONCERT_B_ID))).toEqual([
      "bundlepast@example.com",
    ]);
    expect(listMemberEmailsBySystemKey(db, ALL_TICKET_PURCHASERS_SYSTEM_KEY)).toEqual([
      "bundlepast@example.com",
      "optedout@example.com",
      "past@example.com",
    ]);
    expect(listMemberEmailsBySystemKey(db, MARKETING_OPT_IN_SYSTEM_KEY)).toEqual([
      "past@example.com",
      "pastdonor@example.com",
    ]);
  });
});
