import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Env } from "../env";
import type * as customDomainProviderModule from "../tenancy/customDomainProvider";

vi.mock("cloudflare:workers", () => ({
  WorkflowEntrypoint: class WorkflowEntrypoint<TEnv = unknown> {
    protected readonly env: TEnv;
    constructor(_ctx: unknown, env: TEnv) {
      this.env = env;
    }
  },
}));

vi.mock("cloudflare:workflows", () => ({
  NonRetryableError: class NonRetryableError extends Error {
    constructor(message: string) {
      super(message);
      this.name = "NonRetryableError";
    }
  },
}));

const readPublicDomainMock = vi.fn<(...args: readonly unknown[]) => Promise<unknown>>();
const recordCustomDomainProviderErrorMock = vi.fn<(...args: readonly unknown[]) => Promise<void>>();
const recordCustomDomainProviderStateMock =
  vi.fn<(...args: readonly unknown[]) => Promise<unknown>>();
const ensureCustomHostnameMock = vi.fn<(...args: readonly unknown[]) => Promise<unknown>>();

vi.mock("../tenancy/registerPublicDomain", () => ({
  readPublicDomain: (...args: readonly unknown[]) => readPublicDomainMock(...args),
  recordCustomDomainProviderError: (...args: readonly unknown[]) =>
    recordCustomDomainProviderErrorMock(...args),
  recordCustomDomainProviderState: (...args: readonly unknown[]) =>
    recordCustomDomainProviderStateMock(...args),
}));

vi.mock("../tenancy/customDomainProvider", async (importOriginal) => {
  const actual = await importOriginal<typeof customDomainProviderModule>();
  return {
    ...actual,
    ensureCustomHostname: (...args: readonly unknown[]) => ensureCustomHostnameMock(...args),
  };
});

import { CustomDomainWorkflow, type CustomDomainParams } from "./CustomDomainWorkflow";

type RunEvent = Parameters<CustomDomainWorkflow["run"]>[0];
type RunStep = Parameters<CustomDomainWorkflow["run"]>[1];

const BASE_PARAMS: CustomDomainParams = {
  actorUserId: "user-1",
  attempt: 1,
  domainId: "11111111-1111-4111-8111-111111111111",
  organizationId: "org-1",
  requestId: "22222222-2222-4222-8222-222222222222",
};

// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- test-only ExecutionContext
const fakeCtx = {
  passThroughOnException: () => undefined,
  props: {},
  waitUntil: () => undefined,
} as unknown as ExecutionContext;

// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- test-only partial Env
const fakeEnv = { CONTROL_DB: {} } as unknown as Env;

const fakeEvent: RunEvent = {
  instanceId: "instance-1",
  payload: BASE_PARAMS,
  timestamp: new Date("2026-06-01T00:00:00.000Z"),
  workflowName: "custom-domain",
};

function makeStep(
  doImpl: <T>(name: string, fn: () => Promise<T>) => Promise<T>,
  sleepSpy: (...args: readonly unknown[]) => Promise<void>,
): RunStep {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- test-only WorkflowStep adapter
  return {
    do<T>(
      name: string,
      configOrCallback: Record<string, unknown> | (() => Promise<T>),
      maybeCallback?: () => Promise<T>,
    ) {
      const fn = typeof configOrCallback === "function" ? configOrCallback : maybeCallback;
      if (!fn) throw new Error("Missing step callback");
      return doImpl(name, fn);
    },
    sleep: sleepSpy,
    sleepUntil: () => Promise.resolve(),
    waitForEvent: () => Promise.reject(new Error("unused")),
  } as unknown as RunStep;
}

describe("CustomDomainWorkflow structural error & NonRetryableError handling (R3 #15)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    readPublicDomainMock.mockResolvedValue({
      hostname: "choir.example.org",
      providerHostnameId: "cf-host-1",
      status: "pending",
    });
    recordCustomDomainProviderErrorMock.mockResolvedValue(undefined);
  });

  it("retries via step.sleep when step.do throws a serialized CustomDomainProviderError-like object with retryable=true", async () => {
    ensureCustomHostnameMock
      .mockRejectedValueOnce({
        message: "Cloudflare 429 rate limit",
        name: "CustomDomainProviderError",
        retryable: true,
      })
      .mockResolvedValueOnce({
        providerHostnameId: "cf-host-1",
        providerSslStatus: "active",
        providerStatus: "active",
        validationRecords: [],
      });
    recordCustomDomainProviderStateMock.mockResolvedValueOnce({ status: "active" });

    const sleepSpy = vi
      .fn<(...args: readonly unknown[]) => Promise<void>>()
      .mockResolvedValue(undefined);
    const step = makeStep((_name, fn) => fn(), sleepSpy);

    const workflow = new CustomDomainWorkflow(fakeCtx, fakeEnv);
    await workflow.run(fakeEvent, step);

    expect(recordCustomDomainProviderErrorMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ message: "Cloudflare 429 rate limit" }),
    );
    expect(sleepSpy).toHaveBeenCalledTimes(1);
    expect(recordCustomDomainProviderStateMock).toHaveBeenCalledTimes(1);
  });

  it("throws NonRetryableError inside step.do and stops immediately when retryable=false", async () => {
    ensureCustomHostnameMock.mockRejectedValueOnce({
      message: "Invalid domain label",
      name: "CustomDomainProviderError",
      retryable: false,
    });

    const thrownInsideStep: unknown[] = [];
    const sleepSpy = vi.fn<(...args: readonly unknown[]) => Promise<void>>();
    const step = makeStep(async (_name, fn) => {
      try {
        return await fn();
      } catch (err: unknown) {
        thrownInsideStep.push(err);
        throw err;
      }
    }, sleepSpy);

    const workflow = new CustomDomainWorkflow(fakeCtx, fakeEnv);
    await workflow.run(fakeEvent, step);

    const captured = thrownInsideStep[0];
    expect(captured).toBeInstanceOf(Error);
    if (captured instanceof Error) {
      expect(captured.name).toBe("NonRetryableError");
      expect(captured.message).toBe("Invalid domain label");
    }
    expect(recordCustomDomainProviderErrorMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ message: "Invalid domain label" }),
    );
    expect(sleepSpy).not.toHaveBeenCalled();
  });
});
