import { organizationStoreStub } from "../../organization/rpc/client";
import type { DeliveryJob } from "../contracts";
import type { JobConsumerEnv } from "./shared";

export async function deliverBookkeepingBackfillJob(
  env: JobConsumerEnv,
  job: DeliveryJob,
): Promise<void> {
  const stub = organizationStoreStub(env, job.organizationId);
  await stub.runBookkeepingBackfillBatch({
    organizationId: job.organizationId,
  });
}
