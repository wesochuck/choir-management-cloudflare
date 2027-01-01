import {
  musicTrackImportAttachRequestSchema,
  organizationMusicBulkDeleteRequestSchema,
  organizationMusicBulkUpdateRequestSchema,
  organizationMusicCreditRenameRequestSchema,
  organizationMusicGenreBatchAddRequestSchema,
  organizationMusicGenreDeleteRequestSchema,
  organizationMusicGenreMergeRequestSchema,
  organizationMusicGenreRenameRequestSchema,
  organizationMusicImportModeSchema,
  organizationMusicLibrarySettingsRequestSchema,
  organizationMusicPieceRequestSchema,
  organizationMusicPieceSchema,
  type OrganizationMusicLibrarySettings,
  type OrganizationMusicPiece,
} from "@choir/contracts";
import { z } from "zod";

export const operationContextSchema = z.object({
  actorUserId: z.string().min(1).max(128),
  organizationId: z.string().min(1).max(128),
  requestId: z.uuid(),
});

// Durable Object SQLite limits each statement to 100 bound parameters; each piece uses 15.
// Keep each statement below that limit while still reducing a large import to a small number of writes.
export const MUSIC_IMPORT_BATCH_SIZE = 6;

export const musicOperationSchema = z.discriminatedUnion("action", [
  operationContextSchema.extend({
    action: z.literal("attach_tracks"),
    assignments: musicTrackImportAttachRequestSchema.shape.assignments,
    idempotencyKey: musicTrackImportAttachRequestSchema.shape.idempotencyKey,
  }),
  operationContextSchema.extend({
    action: z.literal("create"),
    piece: organizationMusicPieceRequestSchema,
    pieceId: z.uuid(),
  }),
  operationContextSchema.extend({
    action: z.literal("update"),
    piece: organizationMusicPieceRequestSchema,
    pieceId: z.uuid(),
  }),
  operationContextSchema.extend({
    action: z.literal("bulk_update"),
    changes: organizationMusicBulkUpdateRequestSchema.shape.changes,
    pieceIds: organizationMusicBulkUpdateRequestSchema.shape.pieceIds,
  }),
  operationContextSchema.extend({
    action: z.literal("bulk_delete"),
    pieceIds: organizationMusicBulkDeleteRequestSchema.shape.pieceIds,
    unlinkChildren: organizationMusicBulkDeleteRequestSchema.shape.unlinkChildren,
  }),
  operationContextSchema.extend({
    action: z.literal("rename_credit"),
    credit: organizationMusicCreditRenameRequestSchema,
  }),
  operationContextSchema.extend({
    action: z.literal("rename_genre"),
    genre: organizationMusicGenreRenameRequestSchema,
  }),
  operationContextSchema.extend({
    action: z.literal("delete_genre"),
    genre: organizationMusicGenreDeleteRequestSchema,
  }),
  operationContextSchema.extend({
    action: z.literal("batch_add_genres"),
    labels: organizationMusicGenreBatchAddRequestSchema.shape.labels,
  }),
  operationContextSchema.extend({
    action: z.literal("merge_genres"),
    genre: organizationMusicGenreMergeRequestSchema,
  }),
  operationContextSchema.extend({
    action: z.literal("delete"),
    pieceId: z.uuid(),
    unlinkChildren: z.boolean().default(false),
  }),
  operationContextSchema.extend({
    action: z.literal("import"),
    createNew: z.boolean().default(true),
    dryRun: z.boolean().default(false),
    mode: organizationMusicImportModeSchema.default("fill_blanks"),
    pieces: z
      .array(
        z.object({
          existingPieceId: z.uuid().optional(),
          piece: organizationMusicPieceRequestSchema,
          pieceId: z.uuid(),
          row: z.number().int().min(2),
        }),
      )
      .min(1)
      .max(500),
  }),
  operationContextSchema.extend({
    action: z.literal("update_settings"),
    settings: organizationMusicLibrarySettingsRequestSchema,
  }),
]);

export type MusicOperation = z.infer<typeof musicOperationSchema>;

export interface MusicPieceRow {
  readonly [column: string]: SqlStorageValue;
  readonly arranger: string;
  readonly catalogId: string;
  readonly composer: string;
  readonly copies: number | null;
  readonly createdAt: string;
  readonly durationSeconds: number | null;
  readonly genresJson: string;
  readonly id: string;
  readonly notes: string;
  readonly movementOrderJson: string;
  readonly parentId: string | null;
  readonly purchaseDate: string | null;
  readonly scoreFileIdsJson: string;
  readonly sectionBucketsJson: string;
  readonly title: string;
  readonly trackFileIdsJson: string;
  readonly updatedAt: string;
}

export interface OrganizationIdentityRow {
  readonly [column: string]: SqlStorageValue;
  readonly organizationId: string;
}

export interface PerformanceHistoryRow {
  readonly [column: string]: SqlStorageValue;
  readonly setListJson: string;
  readonly startsAt: string;
}

export const musicColumns = `id, title, composer, arranger, purchase_date AS purchaseDate, copies,
  catalog_id AS catalogId, duration_seconds AS durationSeconds, notes,
  section_buckets_json AS sectionBucketsJson, genres_json AS genresJson,
  parent_id AS parentId, movement_order_json AS movementOrderJson, track_file_ids_json AS trackFileIdsJson,
  score_file_ids_json AS scoreFileIdsJson,
  created_at AS createdAt, updated_at AS updatedAt`;

export function isUnknownRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function identityMatches(storage: DurableObjectStorage, organizationId: string): boolean {
  return (
    storage.sql
      .exec<OrganizationIdentityRow>(
        "SELECT organization_id AS organizationId FROM organization_metadata LIMIT 1",
      )
      .toArray()
      .at(0)?.organizationId === organizationId
  );
}

export const defaultMusicLibrarySettings: OrganizationMusicLibrarySettings = {
  defaultPageSize: 100,
  genres: [],
  practicePlayerLinkLifetimeDays: 180,
  practiceLoudnessTargetLufs: -18,
  publisherSearchTemplate: "",
};

function mergeHistoryEntries(
  own: { count: number; lastPerformedAt: string | null } | undefined,
  extra: { count: number; lastPerformedAt: string | null } | undefined,
): { count: number; lastPerformedAt: string | null } {
  const ownDate = own?.lastPerformedAt ?? null;
  const extraDate = extra?.lastPerformedAt ?? null;
  const lastPerformedAt =
    ownDate && extraDate ? (ownDate >= extraDate ? ownDate : extraDate) : (ownDate ?? extraDate);
  return { count: (own?.count ?? 0) + (extra?.count ?? 0), lastPerformedAt };
}

function decoratePieceWithHistory(
  piece: OrganizationMusicPiece,
  history: ReadonlyMap<string, { count: number; lastPerformedAt: string | null }>,
  childOnlyHistory: ReadonlyMap<string, { count: number; lastPerformedAt: string | null }>,
): OrganizationMusicPiece {
  const own = history.get(piece.id);
  if (piece.parentId) {
    const parent = history.get(piece.parentId);
    return organizationMusicPieceSchema.parse({
      ...piece,
      lastPerformedAt: own?.lastPerformedAt ?? parent?.lastPerformedAt ?? null,
      performanceCount: own?.count ?? parent?.count ?? 0,
    });
  }
  const merged = mergeHistoryEntries(own, childOnlyHistory.get(piece.id));
  return organizationMusicPieceSchema.parse({
    ...piece,
    lastPerformedAt: merged.lastPerformedAt,
    performanceCount: merged.count,
  });
}

function recordHistoryEntry(
  target: Map<string, { count: number; lastPerformedAt: string | null }>,
  key: string,
  startsAt: string,
): void {
  const current = target.get(key) ?? { count: 0, lastPerformedAt: null };
  current.count += 1;
  if (current.lastPerformedAt === null || startsAt > current.lastPerformedAt) {
    current.lastPerformedAt = startsAt;
  }
  target.set(key, current);
}

export function addPerformanceHistory(
  storage: DurableObjectStorage,
  pieces: readonly OrganizationMusicPiece[],
): OrganizationMusicPiece[] {
  const history = new Map<string, { count: number; lastPerformedAt: string | null }>();
  const childOnlyHistory = new Map<string, { count: number; lastPerformedAt: string | null }>();
  const events = storage.sql
    .exec<PerformanceHistoryRow>(
      `SELECT starts_at AS startsAt, set_list_json AS setListJson
       FROM events WHERE type = 'Performance' AND is_archived = 0 AND is_canceled = 0
       ORDER BY starts_at ASC LIMIT 500`,
    )
    .toArray();
  const parentIdByChildId = new Map<string, string>();
  if (events.length > 0 && pieces.some((piece) => !piece.parentId)) {
    const relations = storage.sql
      .exec<{
        readonly [column: string]: SqlStorageValue;
        readonly id: string;
        readonly parentId: string;
      }>("SELECT id, parent_id AS parentId FROM music_pieces WHERE parent_id IS NOT NULL")
      .toArray();
    for (const row of relations) {
      parentIdByChildId.set(row.id, row.parentId);
    }
  }
  for (const event of events) {
    let setList: unknown;
    try {
      setList = JSON.parse(event.setListJson) as unknown;
    } catch {
      continue;
    }
    if (!Array.isArray(setList)) continue;
    const directIdsInEvent = new Set<string>();
    const linkedParentIdsInEvent = new Set<string>();
    for (const item of setList) {
      if (!isUnknownRecord(item)) continue;
      const pieceId = item.pieceId;
      if (typeof pieceId !== "string") continue;
      directIdsInEvent.add(pieceId);
      recordHistoryEntry(history, pieceId, event.startsAt);
      const parentId = parentIdByChildId.get(pieceId);
      if (parentId) linkedParentIdsInEvent.add(parentId);
    }
    for (const parentId of linkedParentIdsInEvent) {
      if (directIdsInEvent.has(parentId)) continue;
      recordHistoryEntry(childOnlyHistory, parentId, event.startsAt);
    }
  }
  return pieces.map((piece) => decoratePieceWithHistory(piece, history, childOnlyHistory));
}
