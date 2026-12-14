import { deleteInboundAttachments } from "../../communications/inboundAttachments";
import { organizationStoreStub } from "../../organization/rpc/client";
import type { DeliveryJob } from "../contracts";
import type { JobConsumerEnv } from "./shared";

export async function deliverInboundAttachmentCleanupJob(
  env: JobConsumerEnv,
  job: DeliveryJob,
): Promise<void> {
  const stub = organizationStoreStub(env, job.organizationId);
  const batch = await stub.claimInboundAttachmentCleanupBatch({
    organizationId: job.organizationId,
  });
  if (batch.length === 0) return;

  await deleteInboundAttachments(
    env.ORGANIZATION_FILES,
    job.organizationId,
    batch.map((item) => item.r2Key),
  );
  await stub.markInboundAttachmentsCleaned({
    attachmentIds: batch.map((item) => item.id),
    organizationId: job.organizationId,
  });
}
