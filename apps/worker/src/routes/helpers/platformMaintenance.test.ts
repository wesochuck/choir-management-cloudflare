import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { deliveryJobSchema } from "../../jobs/contracts";
import type * as HelpersModule from "../helpers";
import type { WorkerHonoEnvironment } from "../helpers";

const authorizeCalendarRouteMock = vi.fn();

vi.mock("../helpers", async () => {
  const actual = await vi.importActual<typeof HelpersModule>("../helpers");
  return {
    ...actual,
    authorizeCalendarRoute: authorizeCalendarRouteMock,
  };
});

const { registerRoutes } = await import("../platformMaintenance");

const fixtureResponseSchema = z.object({
  enqueuedAt: z.iso.datetime(),
  fixture: z.literal(true),
  idempotencyKey: z.string(),
  jobId: z.uuid(),
  jobKind: z.literal("audition_notification"),
  organizationId: z.string(),
  requestId: z.string(),
});

function createTestApp(envOverrides: {
  readonly APP_ENV: string;
  readonly STATUS_AUTOMATION_FIXTURE_MODE?: string;
  readonly send?: (message: unknown) => Promise<void>;
}) {
  const send =
    envOverrides.send ??
    vi.fn<(message: unknown) => Promise<void>>(() => Promise.resolve(undefined));
  const router = new Hono<WorkerHonoEnvironment>();
  router.use("*", async (context, next) => {
    context.set("requestId", "req-dlq-fixture-1");
    await next();
  });
  registerRoutes(router);

  return {
    router,
    send,
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- test-only partial Bindings stub containing only the fields read by queue-dead-letter-fixture
    env: {
      APP_ENV: envOverrides.APP_ENV,
      JOBS_QUEUE: { send },
      STATUS_AUTOMATION_FIXTURE_MODE: envOverrides.STATUS_AUTOMATION_FIXTURE_MODE,
    } as unknown as WorkerHonoEnvironment["Bindings"],
  };
}

describe("POST /api/platform/maintenance/queue-dead-letter-fixture", () => {
  it("returns 404 when APP_ENV is not staging", async () => {
    authorizeCalendarRouteMock.mockReset();
    const { env, router, send } = createTestApp({
      APP_ENV: "production",
      STATUS_AUTOMATION_FIXTURE_MODE: "enabled",
    });

    const response = await router.request(
      "https://alpha.musicsite.org/api/platform/maintenance/queue-dead-letter-fixture",
      { method: "POST" },
      env,
    );

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({ code: "not_found" });
    expect(authorizeCalendarRouteMock).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("returns 404 when STATUS_AUTOMATION_FIXTURE_MODE is not enabled", async () => {
    authorizeCalendarRouteMock.mockReset();
    const { env, router, send } = createTestApp({
      APP_ENV: "staging",
      STATUS_AUTOMATION_FIXTURE_MODE: "disabled",
    });

    const response = await router.request(
      "https://lcc.staging.musicsite.org/api/platform/maintenance/queue-dead-letter-fixture",
      { method: "POST" },
      env,
    );

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({ code: "not_found" });
    expect(authorizeCalendarRouteMock).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("returns 202 and enqueues a valid audition_notification delivery job when enabled and authorized", async () => {
    const organizationId = "00000000-0000-4000-8000-000000000123";
    authorizeCalendarRouteMock.mockReset();
    authorizeCalendarRouteMock.mockResolvedValue({
      ok: true,
      organizationId,
      userId: "platform-admin-user",
    });
    const send = vi.fn<(message: unknown) => Promise<void>>(() => Promise.resolve(undefined));
    const { env, router } = createTestApp({
      APP_ENV: "staging",
      STATUS_AUTOMATION_FIXTURE_MODE: "enabled",
      send,
    });

    const response = await router.request(
      "https://lcc.staging.musicsite.org/api/platform/maintenance/queue-dead-letter-fixture",
      { method: "POST" },
      env,
    );

    expect(response.status).toBe(202);
    const body = fixtureResponseSchema.parse(await response.json());
    expect(body.organizationId).toBe(organizationId);
    expect(body.idempotencyKey).toBe(`audition-notification:qual-dlq-${body.jobId}`);
    expect(body.requestId).toBe("req-dlq-fixture-1");
    expect(authorizeCalendarRouteMock).toHaveBeenCalledWith(expect.anything(), true);
    expect(send).toHaveBeenCalledTimes(1);

    const sentMessage = deliveryJobSchema.parse(send.mock.calls[0]?.[0]);
    expect(sentMessage).toEqual({
      attempt: 1,
      idempotencyKey: `audition-notification:qual-dlq-${body.jobId}`,
      jobId: body.jobId,
      kind: "audition_notification",
      organizationId,
      version: 1,
    });
  });

  it("returns 503 when enqueueing to JOBS_QUEUE fails", async () => {
    authorizeCalendarRouteMock.mockReset();
    authorizeCalendarRouteMock.mockResolvedValue({
      ok: true,
      organizationId: "00000000-0000-4000-8000-000000000123",
      userId: "platform-admin-user",
    });
    const send = vi.fn<(message: unknown) => Promise<void>>(() =>
      Promise.reject(new Error("queue unavailable")),
    );
    const { env, router } = createTestApp({
      APP_ENV: "staging",
      STATUS_AUTOMATION_FIXTURE_MODE: "enabled",
      send,
    });

    const response = await router.request(
      "https://lcc.staging.musicsite.org/api/platform/maintenance/queue-dead-letter-fixture",
      { method: "POST" },
      env,
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      code: "queue_dead_letter_fixture_unavailable",
      requestId: "req-dlq-fixture-1",
    });
  });
});
