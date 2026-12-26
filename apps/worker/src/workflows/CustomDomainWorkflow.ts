import { organizationIdSchema, requestIdSchema } from "@choir/contracts";
import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from "cloudflare:workers";
import { NonRetryableError } from "cloudflare:workflows";
import { z } from "zod";

import type { Env } from "../env";
import { CustomDomainProviderError, ensureCustomHostname } from "../tenancy/customDomainProvider";
import {
  readPublicDomain,
  recordCustomDomainProviderError,
  recordCustomDomainProviderState,
} from "../tenancy/registerPublicDomain";

const MAX_RECONCILIATION_ATTEMPTS = 12;
const RECONCILIATION_DELAY = "5 minutes";

const customDomainParamsSchema = z.object({
  actorUserId: z.string().min(1).max(128),
  attempt: z.number().int().nonnegative().max(MAX_RECONCILIATION_ATTEMPTS),
  domainId: z.uuid(),
  organizationId: organizationIdSchema,
  requestId: requestIdSchema,
});

export type CustomDomainParams = z.infer<typeof customDomainParamsSchema>;

function isCustomDomainProviderErrorLike(
  error: unknown,
): { readonly message: string; readonly retryable: boolean } | null {
  if (error instanceof CustomDomainProviderError) {
    return { message: error.message, retryable: error.retryable };
  }
  if (typeof error !== "object" || error === null) return null;
  const nameDesc = Object.getOwnPropertyDescriptor(error, "name");
  if (nameDesc?.value !== "CustomDomainProviderError") return null;
  const messageDesc = Object.getOwnPropertyDescriptor(error, "message");
  const retryableDesc = Object.getOwnPropertyDescriptor(error, "retryable");
  return {
    message:
      typeof messageDesc?.value === "string" && messageDesc.value.length > 0
        ? messageDesc.value
        : "Custom-hostname reconciliation failed.",
    retryable: typeof retryableDesc?.value === "boolean" ? retryableDesc.value : false,
  };
}

function isNonRetryableWorkflowError(error: unknown): error is Error {
  if (error instanceof NonRetryableError) return true;
  if (typeof error !== "object" || error === null) return false;
  return Object.getOwnPropertyDescriptor(error, "name")?.value === "NonRetryableError";
}

export class CustomDomainWorkflow extends WorkflowEntrypoint<Env, CustomDomainParams> {
  override async run(event: WorkflowEvent<CustomDomainParams>, step: WorkflowStep): Promise<void> {
    const params = customDomainParamsSchema.parse(event.payload);
    for (let attempt = params.attempt; attempt <= MAX_RECONCILIATION_ATTEMPTS; attempt += 1) {
      const domain = await step.do(`load custom domain ${String(attempt)}`, async () =>
        readPublicDomain(this.env.CONTROL_DB, params),
      );
      if (!domain || domain.status === "disabled") return;

      try {
        const providerState = await step.do(
          `reconcile custom hostname ${String(attempt)}`,
          async () => {
            try {
              const state = await ensureCustomHostname(this.env, {
                hostname: domain.hostname,
                providerHostnameId: domain.providerHostnameId,
              });
              if (state.providerStatus === "error") {
                throw new NonRetryableError(
                  "Cloudflare reported an error for this custom hostname.",
                );
              }
              return state;
            } catch (error: unknown) {
              const providerError = isCustomDomainProviderErrorLike(error);
              if (providerError && !providerError.retryable) {
                throw new NonRetryableError(providerError.message);
              }
              throw error;
            }
          },
        );
        const updated = await step.do(`record custom hostname ${String(attempt)}`, () =>
          recordCustomDomainProviderState(this.env, {
            actorUserId: params.actorUserId,
            domainId: params.domainId,
            now: new Date(),
            organizationId: params.organizationId,
            providerState,
            requestId: params.requestId,
          }),
        );
        if (!updated || updated.status === "active" || attempt === MAX_RECONCILIATION_ATTEMPTS) {
          return;
        }
      } catch (error: unknown) {
        const providerError = isCustomDomainProviderErrorLike(error);
        const nonRetryable = isNonRetryableWorkflowError(error);
        const message = providerError
          ? providerError.message
          : nonRetryable && error.message
            ? error.message
            : "Custom-hostname reconciliation failed.";
        await step.do(`record custom hostname error ${String(attempt)}`, () =>
          recordCustomDomainProviderError(this.env, {
            actorUserId: params.actorUserId,
            domainId: params.domainId,
            message,
            now: new Date(),
            organizationId: params.organizationId,
            requestId: params.requestId,
          }),
        );
        if (!providerError?.retryable) return;
      }

      if (attempt < MAX_RECONCILIATION_ATTEMPTS) {
        await step.sleep(`wait for custom hostname ${String(attempt)}`, RECONCILIATION_DELAY);
      }
    }
  }
}
