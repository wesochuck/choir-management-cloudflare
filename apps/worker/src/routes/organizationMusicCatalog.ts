import {
  readOrganizationCalendarSettings,
  readOrganizationRosterConfiguration,
} from "../calendar/organizationCalendar";
import { registerAudioLoudnessRoutes } from "./organizationAudioLoudness";
import { type ProblemDetails } from "@choir/contracts";
import { withCsvExportTimestamp, timestampedExportFilename, renderMusicCsv } from "@choir/domain";
import { listOrganizationMusicPieces } from "../organization/organizationMusic";

import type { Hono } from "hono";

import type { WorkerHonoEnvironment } from "./helpers";

import { authorizeCalendarRoute } from "./helpers";

export function registerRoutes(router: Hono<WorkerHonoEnvironment>): void {
  registerAudioLoudnessRoutes(router);
  router.get("/api/organization/music", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    try {
      return context.json({
        pieces: await listOrganizationMusicPieces(context.env, authorization.organizationId),
        requestId: context.get("requestId"),
      });
    } catch {
      return context.json(
        {
          code: "service_unavailable",
          message: "The Organization music catalog is temporarily unavailable.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        503,
      );
    }
  });

  router.get("/api/organization/music/export", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    try {
      const [pieces, { timezone }, rosterConfiguration] = await Promise.all([
        listOrganizationMusicPieces(context.env, authorization.organizationId),
        readOrganizationCalendarSettings(context.env, authorization.organizationId),
        readOrganizationRosterConfiguration(context.env, authorization.organizationId),
      ]);
      const createdAt = new Date();
      return context.body(
        withCsvExportTimestamp(renderMusicCsv(pieces, rosterConfiguration), createdAt, timezone),
        200,
        {
          "cache-control": "private, no-store",
          "content-disposition": `attachment; filename="${timestampedExportFilename("music_library.csv", createdAt, timezone)}"`,
          "content-type": "text/csv; charset=utf-8",
        },
      );
    } catch {
      return context.json(
        {
          code: "service_unavailable",
          message: "The music catalog export is temporarily unavailable.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        503,
      );
    }
  });
}
