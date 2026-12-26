import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";

import type { Env } from "../../env";
import { toSupportedValue } from "../../organization/contactTestkit";
import type { WorkerHonoEnvironment } from "../helpers";
import { retryPlatformJobDeadLetter } from "../platformAdministration/shared";

function createMigratedControlDb() {
  const raw = new DatabaseSync(":memory:");
  const directory = new URL("../../control/migrations/", import.meta.url);
  for (const file of readdirSync(directory)
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    raw.exec(readFileSync(new URL(file, directory), "utf8"));
  }

  function makePrepared(query: string, bound: readonly SQLInputValue[] = []) {
    return {
      bind(...values: readonly unknown[]) {
        return makePrepared(query, values.map(toSupportedValue));
      },
      first<T>() {
        const row = raw.prepare(query).get(...bound);
        // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Node SQLite test adapter mirrors D1's caller-declared row shape.
        return Promise.resolve((row ?? null) as T | null);
      },
      all() {
        const results = raw.prepare(query).all(...bound);
        return Promise.resolve({
          meta: {
            changed_db: false,
            changes: 0,
            duration: 0,
            last_row_id: 0,
            rows_read: results.length,
            rows_written: 0,
            size_after: 0,
          },
          results,
          success: true,
        });
      },
      run() {
        const info = raw.prepare(query).run(...bound);
        return Promise.resolve({
          meta: {
            changed_db: info.changes > 0,
            changes: Number(info.changes),
            duration: 0,
            last_row_id: Number(info.lastInsertRowid),
            rows_read: 0,
            rows_written: Number(info.changes),
            size_after: 0,
          },
          results: [],
          success: true,
        });
      },
    };
  }

  const db = {
    prepare(query: string) {
      return makePrepared(query);
    },
    async batch(statements: readonly ReturnType<typeof makePrepared>[]) {
      const results = [];
      for (const stmt of statements) {
        results.push(await stmt.run());
      }
      return results;
    },
  };

  return {
    close: () => {
      raw.close();
    },
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- test-only SQLite-backed D1 adapter
    db: db as unknown as D1Database,
    raw,
  };
}

describe("retryPlatformJobDeadLetter concurrency guard (R2 #12)", () => {
  it("claims retry_failed dead letter atomically so concurrent retries only requeue once", async () => {
    const harness = createMigratedControlDb();
    try {
      const now = "2026-06-01T00:00:00.000Z";
      harness.raw
        .prepare(
          `INSERT INTO organizations (id, slug, name, lifecycle_state, durable_object_key, created_at, updated_at)
           VALUES ('org-1', 'alpha', 'Alpha Choir', 'active', 'org-1', ?, ?)`,
        )
        .run(now, now);
      harness.raw
        .prepare(
          `INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt)
           VALUES ('admin-1', 'Platform Admin', 'admin@example.test', 1, 1, 1)`,
        )
        .run();
      harness.raw
        .prepare(
          `INSERT INTO job_dead_letters
            (id, queue_name, message_id, message_valid, observed_attempt, organization_id,
             job_id, job_kind, idempotency_key, first_seen_at, last_seen_at, observation_count)
           VALUES ('dl-1', 'choir-jobs-dlq', 'msg-1', 1, 2, 'org-1', 'job-1', 'communication_delivery', 'idem-1', ?, ?, 1)`,
        )
        .run(now, now);
      harness.raw
        .prepare(
          `INSERT INTO job_dead_letter_actions
            (dead_letter_id, status, reason, error_detail, actor_user_id, action_at)
           VALUES ('dl-1', 'retry_failed', 'prior failure', 'oops', 'admin-1', ?)`,
        )
        .run(now);

      const requeueCalls: string[] = [];
      const queueSend = vi.fn().mockResolvedValue(undefined);
      const requeueRpc = vi.fn(() => {
        requeueCalls.push("requeue");
        return Promise.resolve({
          headers: [],
          ok: true,
          status: 200,
          value: { requeued: true },
        });
      });
      const stub = {
        jobRpc: requeueRpc,
        operationsRpc: requeueRpc,
      };

      // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- test-only partial Env
      const fakeEnv = {
        CONTROL_DB: harness.db,
        JOBS_DLQ_NAME: "choir-jobs-dlq",
        JOBS_QUEUE: { send: queueSend },
        ORGANIZATION_STORE: {
          getByName: () => stub,
        },
      } as unknown as Env;

      const app = new Hono<WorkerHonoEnvironment>();
      app.post("/retry", async (context) => {
        context.set("requestId", crypto.randomUUID());
        return retryPlatformJobDeadLetter(
          context,
          { userId: "admin-1" },
          "dl-1",
          "Retry failed job",
        );
      });

      const [res1, res2] = await Promise.all([
        app.request("https://example.test/retry", { method: "POST" }, fakeEnv),
        app.request("https://example.test/retry", { method: "POST" }, fakeEnv),
      ]);

      const statuses = [res1.status, res2.status];
      expect(statuses).toEqual([202, 202]);
      expect(requeueCalls).toHaveLength(1);
      expect(queueSend).toHaveBeenCalledTimes(1);
    } finally {
      harness.close();
    }
  });
});
