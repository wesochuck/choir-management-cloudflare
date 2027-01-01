import {
  organizationMusicBulkDeleteRequestSchema,
  organizationMusicBulkUpdateRequestSchema,
  organizationMusicCreditRenameRequestSchema,
  organizationMusicGenreBatchAddRequestSchema,
  organizationMusicGenreDeleteRequestSchema,
  organizationMusicGenreMergeRequestSchema,
  organizationMusicGenreRenameRequestSchema,
  organizationMusicImportModeSchema,
  organizationMusicPieceRequestSchema,
  type ProblemDetails,
} from "@choir/contracts";
import { z } from "zod";
import { MusicCsvError, parseMusicCsvWithRows } from "@choir/domain";
import {
  batchAddOrganizationMusicGenres,
  bulkDeleteOrganizationMusicPieces,
  createOrganizationMusicPiece,
  bulkUpdateOrganizationMusicPieces,
  deleteOrganizationMusicGenre,
  deleteOrganizationMusicPiece,
  importOrganizationMusicPieces,
  mergeOrganizationMusicGenres,
  MusicRepositoryError,
  renameOrganizationMusicCredit,
  renameOrganizationMusicGenre,
  updateOrganizationMusicPiece,
} from "../organization/organizationMusic";

import type { Context, Hono } from "hono";

import type { WorkerHonoEnvironment } from "./helpers";

import { authorizeCalendarRoute, musicImportProblem } from "./helpers";
import { readBoundedBody } from "./helpers/routeContracts";

async function readMusicImportCsv(
  context: Context<WorkerHonoEnvironment>,
): Promise<
  { readonly csv: string; readonly ok: true } | { readonly ok: false; readonly response: Response }
> {
  const declaredLength = Number(context.req.header("content-length") ?? "0");
  if (Number.isFinite(declaredLength) && declaredLength > 2_000_000) {
    return {
      ok: false,
      response: context.json(
        {
          code: "validation_failed",
          message: "Music CSV files may not exceed 2 MB.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        413,
      ),
    };
  }
  if (!context.req.raw.body) {
    return {
      ok: false,
      response: context.json(
        {
          code: "validation_failed",
          message: "A music CSV upload body is required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      ),
    };
  }
  const bodyBuffer = await readBoundedBody(
    context.req.raw.body,
    2_000_000,
    "music_import_body_too_large",
  );
  if (!bodyBuffer) {
    return {
      ok: false,
      response: context.json(
        {
          code: "validation_failed",
          message: "Music CSV files may not exceed 2 MB.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        413,
      ),
    };
  }
  try {
    return { csv: new TextDecoder("utf-8", { fatal: true }).decode(bodyBuffer), ok: true };
  } catch {
    return {
      ok: false,
      response: context.json(
        {
          code: "validation_failed",
          message: "Music CSV files must be valid UTF-8.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      ),
    };
  }
}

function parseMusicImportRows(csv: string): {
  readonly allParseErrors: readonly { readonly reason: string; readonly row: number }[];
  readonly goodForImport: readonly {
    readonly existingPieceId?: string;
    readonly piece: z.infer<typeof organizationMusicPieceRequestSchema>;
    readonly row: number;
  }[];
} {
  const { errors: parseErrors, pieces: csvPieces } = parseMusicCsvWithRows(csv);
  const zodErrors: { readonly reason: string; readonly row: number }[] = [];
  const goodForImport: {
    readonly existingPieceId?: string;
    readonly piece: z.infer<typeof organizationMusicPieceRequestSchema>;
    readonly row: number;
  }[] = [];
  for (const { piece, row } of csvPieces) {
    try {
      const { id: existingPieceId, ...pieceFields } = piece;
      if (existingPieceId && !z.uuid().safeParse(existingPieceId).success) {
        zodErrors.push({ reason: "ID must be a valid UUID.", row });
        continue;
      }
      const parsed = organizationMusicPieceRequestSchema.parse({
        ...pieceFields,
        parentId: null,
        trackFileIds: {},
      });
      goodForImport.push({
        ...(existingPieceId ? { existingPieceId } : {}),
        piece: parsed,
        row,
      });
    } catch (error: unknown) {
      const reason =
        error instanceof z.ZodError
          ? (error.issues[0]?.message ?? "The music CSV contains invalid values.")
          : "The music CSV contains invalid values.";
      zodErrors.push({ reason, row });
    }
  }
  return { allParseErrors: [...parseErrors, ...zodErrors], goodForImport };
}

export function registerRoutes(router: Hono<WorkerHonoEnvironment>): void {
  router.post("/api/organization/music/import", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const modeParam = context.req.query("mode") ?? "fill_blanks";
    const parsedMode = organizationMusicImportModeSchema.safeParse(modeParam);
    if (!parsedMode.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "Import mode must be fill_blanks, overwrite_non_blank, or full_sync.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    const mode = parsedMode.data;
    const createNew = context.req.query("createNew") !== "false";
    const dryRun = context.req.query("dryRun") === "true";

    const csvResult = await readMusicImportCsv(context);
    if (!csvResult.ok) return csvResult.response;
    try {
      const { allParseErrors, goodForImport } = parseMusicImportRows(csvResult.csv);
      if (goodForImport.length === 0) {
        if (allParseErrors.length === 0) {
          throw new MusicCsvError("The CSV contains no music pieces.");
        }
        return context.json(
          {
            changes: [],
            created: 0,
            dryRun,
            errors: [...allParseErrors].sort((a, b) => a.row - b.row),
            imported: 0,
            mode,
            requestId: context.get("requestId"),
            skipped: allParseErrors.length,
            unchanged: 0,
            updated: 0,
          },
          dryRun ? 200 : 201,
        );
      }
      const result = await importOrganizationMusicPieces(
        context.env,
        {
          actorUserId: authorization.userId,
          organizationId: authorization.organizationId,
          requestId: context.get("requestId"),
        },
        goodForImport,
        { createNew, dryRun, mode },
      );
      const combinedErrors = [...allParseErrors, ...result.errors].sort((a, b) => a.row - b.row);
      return context.json(
        {
          ...result,
          errors: combinedErrors,
          requestId: context.get("requestId"),
          skipped: result.skipped + allParseErrors.length,
        },
        dryRun ? 200 : 201,
      );
    } catch (error: unknown) {
      const failure = musicImportProblem(error, context.get("requestId"));
      return context.json(failure.problem, failure.status);
    }
  });

  router.post("/api/organization/music", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const body = organizationMusicPieceRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!body.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "Valid music-piece details are required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const piece = await createOrganizationMusicPiece(
        context.env,
        {
          actorUserId: authorization.userId,
          organizationId: authorization.organizationId,
          requestId: context.get("requestId"),
        },
        body.data,
      );
      return context.json({ ...piece, requestId: context.get("requestId") }, 201);
    } catch (error: unknown) {
      const status = error instanceof MusicRepositoryError ? error.status : 503;
      return context.json(
        {
          code: error instanceof MusicRepositoryError ? error.code : "service_unavailable",
          message: "The music piece could not be created.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        status,
      );
    }
  });

  router.post("/api/organization/music/bulk-update", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const body = organizationMusicBulkUpdateRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!body.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "Select at least one music field and one or more pieces.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const pieces = await bulkUpdateOrganizationMusicPieces(
        context.env,
        {
          actorUserId: authorization.userId,
          organizationId: authorization.organizationId,
          requestId: context.get("requestId"),
        },
        body.data,
      );
      return context.json({ pieces, requestId: context.get("requestId") });
    } catch (error: unknown) {
      const status = error instanceof MusicRepositoryError ? error.status : 503;
      return context.json(
        {
          code: error instanceof MusicRepositoryError ? error.code : "service_unavailable",
          message: "The music pieces could not be updated.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        status,
      );
    }
  });

  router.post("/api/organization/music/bulk-delete", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const body = organizationMusicBulkDeleteRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!body.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "Select one or more music pieces to delete.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const deletedIds = await bulkDeleteOrganizationMusicPieces(
        context.env,
        {
          actorUserId: authorization.userId,
          organizationId: authorization.organizationId,
          requestId: context.get("requestId"),
        },
        body.data,
      );
      return context.json({ deletedIds, requestId: context.get("requestId") });
    } catch (error: unknown) {
      const status = error instanceof MusicRepositoryError ? error.status : 503;
      return context.json(
        {
          code: error instanceof MusicRepositoryError ? error.code : "service_unavailable",
          message: "The music pieces could not be deleted.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        status,
      );
    }
  });

  router.post("/api/organization/music/credits/rename", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const body = organizationMusicCreditRenameRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!body.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "Provide different current and new credit names.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const pieces = await renameOrganizationMusicCredit(
        context.env,
        {
          actorUserId: authorization.userId,
          organizationId: authorization.organizationId,
          requestId: context.get("requestId"),
        },
        body.data,
      );
      return context.json({ pieces, requestId: context.get("requestId") });
    } catch (error: unknown) {
      const status = error instanceof MusicRepositoryError ? error.status : 503;
      return context.json(
        {
          code: error instanceof MusicRepositoryError ? error.code : "service_unavailable",
          message: "The music credit could not be renamed.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        status,
      );
    }
  });

  router.post("/api/organization/music/genres/rename", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const body = organizationMusicGenreRenameRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!body.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "Provide different current and new genre labels.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const result = await renameOrganizationMusicGenre(
        context.env,
        {
          actorUserId: authorization.userId,
          organizationId: authorization.organizationId,
          requestId: context.get("requestId"),
        },
        body.data,
      );
      return context.json({ ...result, requestId: context.get("requestId") });
    } catch (error: unknown) {
      const status = error instanceof MusicRepositoryError ? error.status : 503;
      return context.json(
        {
          code: error instanceof MusicRepositoryError ? error.code : "service_unavailable",
          message: "The music genre could not be renamed.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        status,
      );
    }
  });

  router.post("/api/organization/music/genres/delete", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const body = organizationMusicGenreDeleteRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!body.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "Provide the genre label to remove.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const result = await deleteOrganizationMusicGenre(
        context.env,
        {
          actorUserId: authorization.userId,
          organizationId: authorization.organizationId,
          requestId: context.get("requestId"),
        },
        body.data,
      );
      return context.json({ ...result, requestId: context.get("requestId") });
    } catch (error: unknown) {
      const status = error instanceof MusicRepositoryError ? error.status : 503;
      return context.json(
        {
          code: error instanceof MusicRepositoryError ? error.code : "service_unavailable",
          message: "The music genre could not be removed.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        status,
      );
    }
  });

  router.post("/api/organization/music/genres/merge", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const body = organizationMusicGenreMergeRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!body.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "Select at least two genres to merge and provide a target label.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const result = await mergeOrganizationMusicGenres(
        context.env,
        {
          actorUserId: authorization.userId,
          organizationId: authorization.organizationId,
          requestId: context.get("requestId"),
        },
        body.data,
      );
      return context.json({ ...result, requestId: context.get("requestId") });
    } catch (error: unknown) {
      const status = error instanceof MusicRepositoryError ? error.status : 503;
      return context.json(
        {
          code: error instanceof MusicRepositoryError ? error.code : "service_unavailable",
          message: "The music genres could not be merged.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        status,
      );
    }
  });

  router.post("/api/organization/music/genres/batch-add", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const body = organizationMusicGenreBatchAddRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!body.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "Provide a valid list of unique genre labels to add.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const result = await batchAddOrganizationMusicGenres(
        context.env,
        {
          actorUserId: authorization.userId,
          organizationId: authorization.organizationId,
          requestId: context.get("requestId"),
        },
        body.data,
      );
      return context.json({ ...result, requestId: context.get("requestId") }, 201);
    } catch (error: unknown) {
      const status = error instanceof MusicRepositoryError ? error.status : 503;
      return context.json(
        {
          code: error instanceof MusicRepositoryError ? error.code : "service_unavailable",
          message:
            error instanceof MusicRepositoryError && error.code === "music_genre_already_exists"
              ? "One or more genre labels already exist in your catalog."
              : error instanceof MusicRepositoryError && error.code === "music_genre_limit_exceeded"
                ? "A maximum of 100 genres is allowed in your catalog."
                : "The music genres could not be added.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        status,
      );
    }
  });

  router.put("/api/organization/music/:pieceId", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const pieceId = z.uuid().safeParse(context.req.param("pieceId"));
    const body = organizationMusicPieceRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!pieceId.success || !body.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid music piece and details are required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const piece = await updateOrganizationMusicPiece(
        context.env,
        {
          actorUserId: authorization.userId,
          organizationId: authorization.organizationId,
          requestId: context.get("requestId"),
        },
        pieceId.data,
        body.data,
      );
      return context.json({ ...piece, requestId: context.get("requestId") });
    } catch (error: unknown) {
      const status = error instanceof MusicRepositoryError ? error.status : 503;
      return context.json(
        {
          code: error instanceof MusicRepositoryError ? error.code : "service_unavailable",
          message: "The music piece could not be updated.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        status,
      );
    }
  });

  router.delete("/api/organization/music/:pieceId", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const pieceId = z.uuid().safeParse(context.req.param("pieceId"));
    if (!pieceId.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid music piece is required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      await deleteOrganizationMusicPiece(
        context.env,
        {
          actorUserId: authorization.userId,
          organizationId: authorization.organizationId,
          requestId: context.get("requestId"),
        },
        pieceId.data,
        context.req.query("unlinkChildren") === "true",
      );
      return context.json({
        pieceId: pieceId.data,
        requestId: context.get("requestId"),
        status: "deleted" as const,
      });
    } catch (error: unknown) {
      const status = error instanceof MusicRepositoryError ? error.status : 503;
      return context.json(
        {
          code: error instanceof MusicRepositoryError ? error.code : "service_unavailable",
          message: "The music piece could not be deleted.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        status,
      );
    }
  });
}
