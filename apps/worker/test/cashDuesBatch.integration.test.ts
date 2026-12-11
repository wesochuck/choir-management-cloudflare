import { runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { OrganizationStore } from "../src/organization/OrganizationStore";
import {
  setupTicketingIntegration,
  teardownTicketingIntegration,
  signIn,
  stores,
  jsonWrite,
} from "./ticketing.integration.fixture";
beforeEach(setupTicketingIntegration);
afterEach(teardownTicketingIntegration);

it("rechecks dues and records, replays and corrects only the selected member's batch entry", async () => {
  const cookie = await signIn();
  const stub = stores.getByName("organization-alpha");
  const profileId = crypto.randomUUID(),
    online = crypto.randomUUID(),
    seasonId = crypto.randomUUID(),
    pending = crypto.randomUUID();
  const now = new Date().toISOString();
  await runInDurableObject<OrganizationStore, undefined>(stub, (_instance, state) => {
    for (const id of [profileId, online, pending])
      state.storage.sql.exec(
        "INSERT INTO profiles (id,display_name,created_at,updated_at) VALUES (?,'Fictional singer',?,?)",
        id,
        now,
        now,
      );
    state.storage.sql.exec(
      "INSERT INTO seasons (id,name,starts_at,ends_at,dues_amount_cents,created_at,updated_at) VALUES (?,'Test season',?,?,2000,?,?)",
      seasonId,
      now,
      now,
      now,
      now,
    );
    for (const [id, status] of [
      [online, "paid"],
      [pending, "pending"],
    ] as const)
      state.storage.sql.exec(
        "INSERT INTO dues (id,season_id,profile_id,amount_cents,status,payment_method,provider_session_id,created_at,updated_at) VALUES (?,?,?,2000,?,'online','cs_fixture',?,?)",
        crypto.randomUUID(),
        seasonId,
        id,
        status,
        now,
        now,
      );
  });
  const write = (body: object, host = "alpha.localhost") =>
    jsonWrite(host, "/api/organization/dues/cash-batch", "POST", body, cookie);
  const record = {
    action: "record",
    entryId: crypto.randomUUID(),
    batchId: crypto.randomUUID(),
    seasonId,
    profileId,
    amountCents: 2000,
  };
  expect((await write(record, "bravo.localhost")).status).toBe(403);
  expect((await write({ ...record, entryId: "invalid" })).status).toBe(400);
  expect((await write({ ...record, amountCents: 2100 })).status).toBe(409);
  expect((await write({ ...record, profileId: online })).status).toBe(409);
  expect((await write({ ...record, profileId: pending })).status).toBe(409);
  const result = await write(record);
  expect(result.status).toBe(200);
  expect(await result.json()).toMatchObject({
    rows: [{ id: record.entryId, correctable: true, paymentMethod: "cash", status: "paid" }],
  });
  expect((await write(record)).status).toBe(200);
  expect((await write({ ...record, entryId: crypto.randomUUID() })).status).toBe(409);
  const correct = {
    action: "correct",
    entryId: record.entryId,
    profileId,
    seasonId,
    reason: "Selected wrong singer",
  };
  expect((await write({ ...correct, profileId: online })).status).toBe(409);
  expect((await write(correct)).status).toBe(200);
  expect((await write(correct)).status).toBe(200);
  expect((await write(record)).status).toBe(409);
  const lookup = await write({
    action: "lookup",
    seasonId,
    profileIds: [profileId, online, pending],
  });
  expect(await lookup.json()).toMatchObject({
    rows: expect.arrayContaining([
      {
        id: expect.any(String),
        profileId: online,
        amountCents: 2000,
        status: "paid",
        paymentMethod: "online",
        correctable: false,
      },
      {
        id: expect.any(String),
        profileId: pending,
        amountCents: 2000,
        status: "pending",
        paymentMethod: "online",
        correctable: false,
      },
    ]),
  });
  await runInDurableObject<OrganizationStore, undefined>(stub, (_instance, state) => {
    expect(
      state.storage.sql
        .exec("SELECT action FROM audit_events WHERE target_id=? ORDER BY rowid", record.entryId)
        .toArray(),
    ).toEqual([{ action: "dues.cash_paid" }, { action: "dues.cash_entry_corrected" }]);
  });
});
