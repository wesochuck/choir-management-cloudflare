import {
  commerceReportFirstSaleResponseSchema,
  commerceReportPageResponseSchema,
} from "@choir/contracts";
import { organizationRequest, readEmailOneTimeCode, signInWithOtp } from "@choir/testkit";
import { runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readCapturedPlatformEmailsForTest } from "../src/auth/platformEmail";
import type { OrganizationStore } from "../src/organization/OrganizationStore";
import {
  requireIntegrationBinding,
  setupOrganizationIntegration,
  teardownOrganizationIntegration,
} from "./organization.integration.fixture";

const database = requireIntegrationBinding(env.CONTROL_DB, "CONTROL_DB");
const stores = requireIntegrationBinding(env.ORGANIZATION_STORE, "ORGANIZATION_STORE");
const email = "commerce-report@example.test";
const path = "/api/organization/reports/commerce";
const from = "2026-10-01T04:00:00.000Z";
const before = "2026-10-02T04:00:00.000Z";
const eventId = "205b3de6-deca-4ca7-aa57-b8f1031032dc";
const bundleId = "127dfbc6-1f13-455e-87f7-d0139653806d";
const earliestSale = "2026-09-08T16:00:00.000Z";
const earliestBundleSale = "2026-09-02T15:00:00.000Z";

beforeEach(async () => {
  await setupOrganizationIntegration(database, stores, {
    displayName: "Commerce Report Admin",
    email,
    organizations: [
      { id: "organization-alpha", role: "admin", slug: "alpha" },
      { id: "organization-bravo", role: "member", slug: "bravo" },
    ],
    userId: "commerce-report-admin",
  });
});

afterEach(teardownOrganizationIntegration);

async function signIn(host: string) {
  return signInWithOtp(exports.default, host, email, (address) =>
    readEmailOneTimeCode(readCapturedPlatformEmailsForTest().toReversed(), address),
  );
}

function request(host: string, cookie: string, target: string) {
  return exports.default.fetch(organizationRequest(host, target, cookie));
}

describe("Financial Summary report", () => {
  it("reports settled dues by payment date and assigns a shared Stripe fee once", async () => {
    const primary = crypto.randomUUID();
    await runInDurableObject<OrganizationStore, null>(
      stores.get(stores.idFromName("organization-alpha")),
      (_instance, state) => {
        const sql = state.storage.sql;
        sql.exec(
          `INSERT INTO seasons (id,name,starts_at,ends_at,dues_amount_cents,created_at,updated_at)
          VALUES ('season','Fall','2026-09-01','2026-12-31',5000,?,?)`,
          from,
          from,
        );
        for (const [id, method, status, paidAt] of [
          [primary, "online", "refunded", from],
          [crypto.randomUUID(), "online", "refunded", from],
          [crypto.randomUUID(), "cash", "paid", from],
          [crypto.randomUUID(), "cash", "paid", before],
          [crypto.randomUUID(), "online", "pending", null],
        ] as const) {
          sql.exec(
            `INSERT INTO dues (id,season_id,profile_id,amount_cents,status,paid_at,created_at,updated_at,
            payment_method,provider_session_id,payer_email)
            VALUES (?, 'season', ?, 5000, ?, ?, ?, ?, ?, ?, 'payer@example.test')`,
            id,
            id,
            status,
            paidAt,
            earliestSale,
            from,
            method,
            method === "online" ? "shared" : "",
          );
        }
        sql.exec(
          `INSERT INTO payment_attempts (id,payment_type,resource_id,checkout_request_id,provider_session_id,
          status,amount_cents,processor_fee_cents,created_at,updated_at)
          VALUES ('attempt','dues',?,'checkout','shared','refunded',10000,320,?,?)`,
          primary,
          from,
          from,
        );
        return null;
      },
    );
    const target = path + "?" + new URLSearchParams({ source: "dues", from, before }).toString();
    const response = await request("alpha.localhost", await signIn("alpha.localhost"), target);
    expect(response.status).toBe(200);
    const page = commerceReportPageResponseSchema.parse(await response.json());
    if (page.source !== "dues") throw new Error("Expected dues");
    expect(page.rows).toHaveLength(3);
    expect(page.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: primary,
          seasonName: "Fall",
          paymentMethod: "stripe",
          processorFeeCents: 320,
          status: "refunded",
        }),
        expect.objectContaining({
          paymentMethod: "stripe",
          processorFeeCents: 0,
          buyerEmail: "payer@example.test",
        }),
        expect.objectContaining({ paymentMethod: "cash", buyerEmail: "", createdAt: from }),
      ]),
    );
    expect((await request("bravo.localhost", await signIn("bravo.localhost"), target)).status).toBe(
      403,
    );
  });

  it("paginates by date and ID, includes the start, and excludes the following day", async () => {
    await runInDurableObject<OrganizationStore, null>(
      stores.get(stores.idFromName("organization-alpha")),
      (_instance, state) => {
        for (const createdAt of [
          "2026-10-01T03:59:59.999Z",
          ...Array.from({ length: 101 }, () => from),
          before,
        ]) {
          state.storage.sql.exec(
            `INSERT INTO donations (id, checkout_request_id, status, amount_cents, anonymous, buyer_name, buyer_email,
               provider_session_id, created_at, updated_at)
             VALUES (?, ?, 'paid', 2500, 1, 'Anonymous Donor', 'donor@example.test', ?, ?, ?)`,
            crypto.randomUUID(),
            crypto.randomUUID(),
            crypto.randomUUID(),
            createdAt,
            createdAt,
          );
        }
        return null;
      },
    );
    const cookie = await signIn("alpha.localhost");
    const params = new URLSearchParams({ source: "donations", from, before });
    const first = await request("alpha.localhost", cookie, `${path}?${params}`);
    expect(first.status).toBe(200);
    const page = commerceReportPageResponseSchema.parse(await first.json());
    expect(page.source).toBe("donations");
    expect(page.rows).toHaveLength(100);
    expect(page.rows[0]).toMatchObject({ buyerName: "Anonymous", buyerEmail: "", createdAt: from });
    if (!page.nextCursor) throw new Error("Expected a continuation cursor.");
    params.set("cursorDate", page.nextCursor.createdAt);
    params.set("cursorId", page.nextCursor.id);
    const next = await request("alpha.localhost", cookie, `${path}?${params}`);
    expect(next.status).toBe(200);
    const lastPage = commerceReportPageResponseSchema.parse(await next.json());
    expect(lastPage.rows).toHaveLength(1);
    expect(lastPage.rows[0]?.createdAt).toBe(from);
    expect(new Set([...page.rows, ...lastPage.rows].map(({ id }) => id)).size).toBe(101);
    expect(lastPage.nextCursor).toBeNull();
    params.delete("cursorId");
    expect((await request("alpha.localhost", cookie, `${path}?${params}`)).status).toBe(400);
    const memberCookie = await signIn("bravo.localhost");
    const otherTenant = await request(
      "bravo.localhost",
      memberCookie,
      `${path}?source=donations&from=${from}&before=${before}`,
    );
    expect(otherTenant.status).toBe(403);
  });

  it("finds the first completed order for a concert or bundle without using expired or pending orders", async () => {
    await runInDurableObject<OrganizationStore, null>(
      stores.get(stores.idFromName("organization-alpha")),
      (_instance, state) => {
        for (const [status, createdAt, bundle] of [
          ["expired", "2026-08-01T20:00:00.000Z", null],
          ["pending", "2026-08-03T20:00:00.000Z", null],
          ["expired", "2026-08-04T20:00:00.000Z", bundleId],
          ["refunded", earliestSale, null],
          ["paid", earliestBundleSale, bundleId],
          ["paid", from, null],
        ] as const) {
          state.storage.sql.exec(
            `INSERT INTO ticket_purchases (id, checkout_request_id, event_id, event_title, event_starts_at,
               event_timezone, buyer_name, buyer_email, quantity, unit_price_cents, fee_cents, amount_paid_cents,
               provider_session_id, status, created_at, updated_at, bundle_id)
             VALUES (?, ?, ?, 'Fall Concert', ?, 'America/New_York', 'Ticket Buyer', 'buyer@example.test',
               1, 2500, 0, 2500, ?, ?, ?, ?, ?)`,
            crypto.randomUUID(),
            crypto.randomUUID(),
            eventId,
            before,
            `fake_session_${crypto.randomUUID()}`,
            status,
            createdAt,
            createdAt,
            bundle,
          );
        }
        return null;
      },
    );
    const cookie = await signIn("alpha.localhost");
    for (const [kind, id, expected] of [
      ["concert", eventId, earliestSale],
      ["bundle", bundleId, earliestBundleSale],
      ["concert", crypto.randomUUID(), null],
    ] as const) {
      const response = await request(
        "alpha.localhost",
        cookie,
        `${path}/first-sale?kind=${kind}&id=${id}`,
      );
      expect(response.status).toBe(200);
      expect(commerceReportFirstSaleResponseSchema.parse(await response.json()).firstSaleAt).toBe(
        expected,
      );
    }
    const response = await request(
      "alpha.localhost",
      cookie,
      `${path}?source=tickets&from=${from}&before=${before}`,
    );
    expect(response.status).toBe(200);
    const page = commerceReportPageResponseSchema.parse(await response.json());
    expect(page.rows).toEqual([expect.objectContaining({ checkoutMode: "fake", createdAt: from })]);
  });
});
