import type {
  OrganizationMusicImportChange,
  OrganizationMusicImportMode,
  OrganizationMusicPiece,
  OrganizationMusicPieceRequest,
} from "@choir/contracts";
import type { z } from "zod";

import { parseStoredPiece } from "./crud.js";
import { MUSIC_IMPORT_BATCH_SIZE, musicColumns } from "./types.js";
import type { MusicPieceRow, musicOperationSchema } from "./types.js";
import { validatePiece } from "./validation.js";

interface ImportError {
  readonly reason: string;
  readonly row: number;
}

interface PendingCreate {
  readonly piece: OrganizationMusicPieceRequest;
  readonly pieceId: string;
  readonly row: number;
}

interface PendingUpdate {
  readonly changedFields: readonly string[];
  readonly piece: OrganizationMusicPieceRequest;
  readonly pieceId: string;
  readonly row: number;
}

function normalizeGenreLabel(value: string): string {
  return value.trim();
}

function canonicalGenresForPiece(
  rawGenres: readonly string[],
  registryLowerToCanonical: ReadonlyMap<string, string>,
  pendingLowerToCanonical: ReadonlyMap<string, string>,
): readonly string[] {
  const seenLower = new Set<string>();
  const normalized: string[] = [];
  for (const raw of rawGenres) {
    const trimmed = normalizeGenreLabel(raw);
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    if (seenLower.has(lower)) continue;
    seenLower.add(lower);
    const canonical =
      registryLowerToCanonical.get(lower) ?? pendingLowerToCanonical.get(lower) ?? trimmed;
    normalized.push(canonical);
  }
  return normalized;
}

function mergeString(
  existing: string,
  incoming: string,
  mode: OrganizationMusicImportMode,
): string {
  if (mode === "fill_blanks") return existing.trim() ? existing : incoming;
  if (mode === "overwrite_non_blank") return incoming.trim() ? incoming : existing;
  return incoming;
}

function mergeNullable<T>(
  existing: T | null,
  incoming: T | null,
  mode: OrganizationMusicImportMode,
): T | null {
  if (mode === "fill_blanks") return existing !== null ? existing : incoming;
  if (mode === "overwrite_non_blank") return incoming !== null ? incoming : existing;
  return incoming;
}

function mergeArray(
  existing: readonly string[],
  incoming: readonly string[],
  mode: OrganizationMusicImportMode,
): readonly string[] {
  if (mode === "fill_blanks") return existing.length > 0 ? existing : incoming;
  if (mode === "overwrite_non_blank") return incoming.length > 0 ? incoming : existing;
  return incoming;
}

function arraysEqual(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false;
  return left.every((value, index) => value === right[index]);
}

function mergeMetadata(
  existing: OrganizationMusicPiece,
  incoming: OrganizationMusicPieceRequest,
  mode: OrganizationMusicImportMode,
): { readonly changedFields: readonly string[]; readonly merged: OrganizationMusicPieceRequest } {
  const title =
    mode === "fill_blanks"
      ? existing.title.trim()
        ? existing.title
        : incoming.title
      : incoming.title.trim()
        ? incoming.title
        : existing.title;
  const composer = mergeString(existing.composer, incoming.composer, mode);
  const arranger = mergeString(existing.arranger, incoming.arranger, mode);
  const copies = mergeNullable(existing.copies, incoming.copies, mode);
  const catalogId = mergeString(existing.catalogId, incoming.catalogId, mode);
  const durationSeconds = mergeNullable(existing.durationSeconds, incoming.durationSeconds, mode);
  const sectionBuckets = mergeArray(existing.sectionBuckets, incoming.sectionBuckets, mode);
  const genres = mergeArray(existing.genres, incoming.genres, mode);
  const purchaseDate = mergeNullable(existing.purchaseDate, incoming.purchaseDate, mode);
  const notes = mergeString(existing.notes, incoming.notes, mode);

  const changedFields: string[] = [];
  if (title !== existing.title) changedFields.push("Title");
  if (composer !== existing.composer) changedFields.push("Composer");
  if (arranger !== existing.arranger) changedFields.push("Arranger");
  if (copies !== existing.copies) changedFields.push("Copies");
  if (catalogId !== existing.catalogId) changedFields.push("Catalog ID");
  if (durationSeconds !== existing.durationSeconds) changedFields.push("Duration");
  if (!arraysEqual(sectionBuckets, existing.sectionBuckets)) changedFields.push("Applies To");
  if (!arraysEqual(genres, existing.genres)) changedFields.push("Genres");
  if (purchaseDate !== existing.purchaseDate) changedFields.push("Purchase Date");
  if (notes !== existing.notes) changedFields.push("Notes");

  return {
    changedFields,
    merged: {
      arranger,
      catalogId,
      composer,
      copies,
      durationSeconds,
      genres: [...genres],
      notes,
      parentId: existing.parentId,
      purchaseDate,
      scoreFileIds: existing.scoreFileIds,
      sectionBuckets: [...sectionBuckets],
      title,
      trackFileIds: existing.trackFileIds,
    },
  };
}

function readExistingGenres(storage: DurableObjectStorage): string[] {
  try {
    const row = storage.sql
      .exec<{ readonly genresJson: string }>(
        "SELECT music_genres_json AS genresJson FROM organization_metadata LIMIT 1",
      )
      .one();
    const parsed: unknown = JSON.parse(row.genresJson);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

function readExistingPiecesById(
  storage: DurableObjectStorage,
  ids: readonly string[],
): Map<string, OrganizationMusicPiece> {
  const existing = new Map<string, OrganizationMusicPiece>();
  if (ids.length === 0) return existing;
  for (let offset = 0; offset < ids.length; offset += 80) {
    const chunk = ids.slice(offset, offset + 80);
    const placeholders = chunk.map(() => "?").join(", ");
    const rows = storage.sql
      .exec<MusicPieceRow>(
        `SELECT ${musicColumns} FROM music_pieces WHERE id IN (${placeholders})`,
        ...chunk,
      )
      .toArray();
    for (const row of rows) {
      const piece = parseStoredPiece(row);
      existing.set(piece.id, piece);
    }
  }
  return existing;
}

function collectNewGenres(
  genres: readonly string[],
  registryLowerToCanonical: ReadonlyMap<string, string>,
  pendingLowerToCanonical: ReadonlyMap<string, string>,
): string[] {
  const added: string[] = [];
  for (const label of genres) {
    const lower = label.toLowerCase();
    if (!registryLowerToCanonical.has(lower) && !pendingLowerToCanonical.has(lower)) {
      added.push(label);
    }
  }
  return added;
}

function validateGenresForRow(
  normalizedGenres: readonly string[],
  registryLowerToCanonical: ReadonlyMap<string, string>,
  pendingLowerToCanonical: ReadonlyMap<string, string>,
  row: number,
): { readonly error?: ImportError; readonly newForPiece: readonly string[] } {
  if (normalizedGenres.length > 100) {
    return {
      error: { reason: "A piece may have at most 100 genres.", row },
      newForPiece: [],
    };
  }
  if (normalizedGenres.some((label) => label.length > 100)) {
    return {
      error: { reason: "Genre label must be 100 characters or less.", row },
      newForPiece: [],
    };
  }
  const newForPiece = collectNewGenres(
    normalizedGenres,
    registryLowerToCanonical,
    pendingLowerToCanonical,
  );
  if (registryLowerToCanonical.size + pendingLowerToCanonical.size + newForPiece.length > 100) {
    return {
      error: { reason: "The genre registry is full (100 genres).", row },
      newForPiece: [],
    };
  }
  return { newForPiece };
}

function commitImportTransaction(
  storage: DurableObjectStorage,
  operation: Extract<z.infer<typeof musicOperationSchema>, { readonly action: "import" }>,
  creates: readonly PendingCreate[],
  updates: readonly PendingUpdate[],
  existingGenres: readonly string[],
  newGenres: readonly string[],
  skippedCount: number,
  unchangedCount: number,
): void {
  const occurredAt = new Date().toISOString();
  const finalGenres = [...existingGenres, ...newGenres];
  storage.transactionSync(() => {
    for (let offset = 0; offset < creates.length; offset += MUSIC_IMPORT_BATCH_SIZE) {
      const importedBatch = creates.slice(offset, offset + MUSIC_IMPORT_BATCH_SIZE);
      const values = importedBatch.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
      const parameters = importedBatch.flatMap((imported) => {
        const piece = imported.piece;
        return [
          imported.pieceId,
          piece.title,
          piece.composer,
          piece.arranger,
          piece.purchaseDate,
          piece.copies,
          piece.catalogId,
          piece.durationSeconds,
          piece.notes,
          JSON.stringify(piece.sectionBuckets),
          JSON.stringify(piece.genres),
          piece.parentId,
          JSON.stringify(piece.trackFileIds),
          JSON.stringify(piece.scoreFileIds),
          occurredAt,
          occurredAt,
        ];
      });
      storage.sql.exec(
        `INSERT INTO music_pieces
          (id, title, composer, arranger, purchase_date, copies, catalog_id, duration_seconds,
           notes, section_buckets_json, genres_json, parent_id, track_file_ids_json,
           score_file_ids_json, created_at, updated_at)
         VALUES ${values.join(", ")}`,
        ...parameters,
      );
    }
    for (const updated of updates) {
      const piece = updated.piece;
      storage.sql.exec(
        `UPDATE music_pieces
            SET title = ?,
                composer = ?,
                arranger = ?,
                purchase_date = ?,
                copies = ?,
                catalog_id = ?,
                duration_seconds = ?,
                notes = ?,
                section_buckets_json = ?,
                genres_json = ?,
                updated_at = ?
          WHERE id = ?`,
        piece.title,
        piece.composer,
        piece.arranger,
        piece.purchaseDate,
        piece.copies,
        piece.catalogId,
        piece.durationSeconds,
        piece.notes,
        JSON.stringify(piece.sectionBuckets),
        JSON.stringify(piece.genres),
        occurredAt,
        updated.pieceId,
      );
    }
    if (newGenres.length > 0) {
      storage.sql.exec(
        "UPDATE organization_metadata SET music_genres_json = ?, updated_at = ?",
        JSON.stringify(finalGenres),
        occurredAt,
      );
    }
    storage.sql.exec(
      `INSERT INTO audit_events
        (id, actor_type, actor_id, action, target_type, target_id,
         request_id, change_summary, occurred_at)
       VALUES (?, 'organization_member', ?, 'music.catalog.imported', 'music_catalog',
         'catalog', ?, ?, ?)`,
      `music:import:${operation.requestId}`,
      operation.actorUserId,
      operation.requestId,
      JSON.stringify({
        created: creates.length,
        imported: creates.length + updates.length,
        mode: operation.mode,
        newGenres,
        skipped: skippedCount,
        unchanged: unchangedCount,
        updated: updates.length,
      }),
      occurredAt,
    );
  });
}

function classifyExistingRow(
  storage: DurableObjectStorage,
  existing: OrganizationMusicPiece | undefined,
  normalizedIncoming: OrganizationMusicPieceRequest,
  mode: OrganizationMusicImportMode,
  row: number,
  registryLowerToCanonical: ReadonlyMap<string, string>,
  pendingLowerToCanonical: Map<string, string>,
):
  | { readonly kind: "error"; readonly error: ImportError }
  | { readonly kind: "unchanged" }
  | { readonly kind: "update"; readonly update: PendingUpdate } {
  if (!existing) {
    return {
      error: { reason: "Music piece ID was not found in this Organization.", row },
      kind: "error",
    };
  }
  const { changedFields, merged } = mergeMetadata(existing, normalizedIncoming, mode);
  if (changedFields.length === 0) return { kind: "unchanged" };
  const genreCheck = validateGenresForRow(
    merged.genres,
    registryLowerToCanonical,
    pendingLowerToCanonical,
    row,
  );
  if (genreCheck.error) return { error: genreCheck.error, kind: "error" };
  if (validatePiece(storage, existing.id, merged)) {
    return { error: { reason: "The music piece is invalid.", row }, kind: "error" };
  }
  if (changedFields.includes("Genres")) {
    for (const label of genreCheck.newForPiece) {
      pendingLowerToCanonical.set(label.toLowerCase(), label);
    }
  }
  return {
    kind: "update",
    update: { changedFields, piece: merged, pieceId: existing.id, row },
  };
}

export function importPieces(
  storage: DurableObjectStorage,
  operation: Extract<z.infer<typeof musicOperationSchema>, { readonly action: "import" }>,
): Response {
  const existingGenres = readExistingGenres(storage);
  const registryLowerToCanonical = new Map<string, string>();
  for (const label of existingGenres) {
    const lower = label.trim().toLowerCase();
    if (!registryLowerToCanonical.has(lower)) registryLowerToCanonical.set(lower, label);
  }

  const requestedIds = [
    ...new Set(
      operation.pieces.flatMap((imported) =>
        imported.existingPieceId ? [imported.existingPieceId.toLowerCase()] : [],
      ),
    ),
  ];
  const existingById = readExistingPiecesById(storage, requestedIds);
  const seenExistingIds = new Set<string>();

  const pendingLowerToCanonical = new Map<string, string>();
  const creates: PendingCreate[] = [];
  const updates: PendingUpdate[] = [];
  const errors: ImportError[] = [];
  let unchanged = 0;
  let skippedWithoutId = 0;

  for (const imported of operation.pieces) {
    const normalizedGenres = canonicalGenresForPiece(
      imported.piece.genres,
      registryLowerToCanonical,
      pendingLowerToCanonical,
    );
    const normalizedIncoming: OrganizationMusicPieceRequest = {
      ...imported.piece,
      genres: [...normalizedGenres],
    };

    if (imported.existingPieceId) {
      const lookupId = imported.existingPieceId.toLowerCase();
      if (seenExistingIds.has(lookupId)) {
        errors.push({ reason: "Duplicate music piece ID in CSV.", row: imported.row });
        continue;
      }
      seenExistingIds.add(lookupId);
      const outcome = classifyExistingRow(
        storage,
        existingById.get(lookupId),
        normalizedIncoming,
        operation.mode,
        imported.row,
        registryLowerToCanonical,
        pendingLowerToCanonical,
      );
      if (outcome.kind === "error") errors.push(outcome.error);
      else if (outcome.kind === "unchanged") unchanged += 1;
      else updates.push(outcome.update);
      continue;
    }

    if (!operation.createNew) {
      skippedWithoutId += 1;
      continue;
    }

    const genreCheck = validateGenresForRow(
      normalizedGenres,
      registryLowerToCanonical,
      pendingLowerToCanonical,
      imported.row,
    );
    if (genreCheck.error) {
      errors.push(genreCheck.error);
      continue;
    }
    if (validatePiece(storage, imported.pieceId, normalizedIncoming)) {
      errors.push({ reason: "The music piece is invalid.", row: imported.row });
      continue;
    }
    for (const label of genreCheck.newForPiece) {
      pendingLowerToCanonical.set(label.toLowerCase(), label);
    }
    creates.push({ piece: normalizedIncoming, pieceId: imported.pieceId, row: imported.row });
  }

  const changes: OrganizationMusicImportChange[] = updates.map((item) => ({
    changedFields: [...item.changedFields],
    pieceId: item.pieceId,
    row: item.row,
    title: item.piece.title.slice(0, 200),
  }));

  if (!operation.dryRun) {
    commitImportTransaction(
      storage,
      operation,
      creates,
      updates,
      existingGenres,
      [...pendingLowerToCanonical.values()],
      errors.length + skippedWithoutId,
      unchanged,
    );
  }

  return Response.json({
    changes,
    created: creates.length,
    dryRun: operation.dryRun,
    errors,
    imported: creates.length + updates.length,
    mode: operation.mode,
    skipped: errors.length + skippedWithoutId,
    unchanged,
    updated: updates.length,
  });
}
