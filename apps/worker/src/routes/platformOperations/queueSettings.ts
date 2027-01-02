import type { Hono } from "hono";

import type { WorkerHonoEnvironment } from "../helpers";
import { authorizePlatformAdministration } from "../platformAdministration/shared";

export function registerPlatformQueueSettingRoutes(router: Hono<WorkerHonoEnvironment>): void {
  router.get("/api/platform/queue-settings", async (context) => {
    const authorization = await authorizePlatformAdministration(context, new URL(context.req.url));
    if (authorization instanceof Response) return authorization;
    return context.json({
      queue: context.env.JOBS_QUEUE_NAME,
      deadLetterQueue: context.env.JOBS_DLQ_NAME,
      mode: context.env.EXTERNAL_EFFECTS_MODE,
      requestId: context.get("requestId"),
    });
  });

  router.post("/api/platform/queue-settings/generate", async (context) => {
    const authorization = await authorizePlatformAdministration(context, new URL(context.req.url));
    if (authorization instanceof Response) return authorization;
    return context.json({ generated: true, requestId: context.get("requestId") });
  });
}
