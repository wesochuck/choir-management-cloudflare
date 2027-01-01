import {
  musicTrackImportAttachResponseSchema,
  musicTrackImportMatchResponseSchema,
  organizationMusicBulkDeleteResponseSchema,
  organizationMusicGenreMutationResponseSchema,
  organizationMusicPiecesResponseSchema,
  organizationMusicLibrarySettingsResponseSchema,
  organizationMusicPieceDeleteResponseSchema,
  organizationMusicImportResponseSchema,
  organizationMusicPieceResponseSchema,
  singerLearningTrackPiecesResponseSchema,
  type MusicTrackImportAttachRequest,
  type MusicTrackImportAttachResponse,
  type MusicTrackImportMatchRequest,
  type MusicTrackImportMatchResponse,
  type OrganizationMusicPiece,
  type OrganizationMusicLibrarySettings,
  type OrganizationMusicBulkDeleteRequest,
  type OrganizationMusicBulkUpdateRequest,
  type OrganizationMusicCreditRenameRequest,
  type OrganizationMusicGenreBatchAddRequest,
  type OrganizationMusicGenreDeleteRequest,
  type OrganizationMusicGenreMergeRequest,
  type OrganizationMusicGenreRenameRequest,
  type OrganizationMusicImportMode,
  type OrganizationMusicImportResponse,
  type OrganizationMusicPieceRequest,
  type SingerLearningTrackPiece,
} from "@choir/contracts";

import { request } from "./client";

export async function listOrganizationMusic(
  signal?: AbortSignal,
): Promise<readonly OrganizationMusicPiece[]> {
  const response = await request("/api/organization/music", { signal: signal ?? null });
  return organizationMusicPiecesResponseSchema.parse(await response.json()).pieces;
}

export async function getOrganizationMusicLibrarySettings(
  signal?: AbortSignal,
): Promise<OrganizationMusicLibrarySettings> {
  const response = await request("/api/organization/music-library-settings", {
    signal: signal ?? null,
  });
  return organizationMusicLibrarySettingsResponseSchema.parse(await response.json());
}

export async function updateOrganizationMusicLibrarySettings(
  settings: OrganizationMusicLibrarySettings,
): Promise<OrganizationMusicLibrarySettings> {
  const response = await request("/api/organization/music-library-settings", {
    body: JSON.stringify(settings),
    method: "PUT",
  });
  return organizationMusicLibrarySettingsResponseSchema.parse(await response.json());
}

export async function listSingerLearningTracks(
  signal?: AbortSignal,
): Promise<readonly SingerLearningTrackPiece[]> {
  const response = await request("/api/singer/music", { signal: signal ?? null });
  return singerLearningTrackPiecesResponseSchema.parse(await response.json()).pieces;
}

export async function createOrganizationMusicPiece(
  piece: OrganizationMusicPieceRequest,
): Promise<OrganizationMusicPiece> {
  const response = await request("/api/organization/music", {
    body: JSON.stringify(piece),
    method: "POST",
  });
  return organizationMusicPieceResponseSchema.parse(await response.json());
}

export async function updateOrganizationMusicPiece(
  pieceId: string,
  piece: OrganizationMusicPieceRequest,
): Promise<OrganizationMusicPiece> {
  const response = await request(`/api/organization/music/${encodeURIComponent(pieceId)}`, {
    body: JSON.stringify(piece),
    method: "PUT",
  });
  return organizationMusicPieceResponseSchema.parse(await response.json());
}

export async function bulkUpdateOrganizationMusicPieces(
  changesRequest: OrganizationMusicBulkUpdateRequest,
): Promise<readonly OrganizationMusicPiece[]> {
  const response = await request("/api/organization/music/bulk-update", {
    body: JSON.stringify(changesRequest),
    method: "POST",
  });
  return organizationMusicPiecesResponseSchema.parse(await response.json()).pieces;
}

export async function bulkDeleteOrganizationMusicPieces(
  deleteRequest: OrganizationMusicBulkDeleteRequest,
): Promise<readonly string[]> {
  const response = await request("/api/organization/music/bulk-delete", {
    body: JSON.stringify(deleteRequest),
    method: "POST",
  });
  return organizationMusicBulkDeleteResponseSchema.parse(await response.json()).deletedIds;
}

export async function renameOrganizationMusicCredit(
  renameRequest: OrganizationMusicCreditRenameRequest,
): Promise<readonly OrganizationMusicPiece[]> {
  const response = await request("/api/organization/music/credits/rename", {
    body: JSON.stringify(renameRequest),
    method: "POST",
  });
  return organizationMusicPiecesResponseSchema.parse(await response.json()).pieces;
}

export async function renameOrganizationMusicGenre(
  renameRequest: OrganizationMusicGenreRenameRequest,
): Promise<{
  readonly pieces: readonly OrganizationMusicPiece[];
  readonly settings: OrganizationMusicLibrarySettings;
}> {
  const response = await request("/api/organization/music/genres/rename", {
    body: JSON.stringify(renameRequest),
    method: "POST",
  });
  return parseGenreMutationResponse(await response.json());
}

export async function deleteOrganizationMusicGenre(
  deleteRequest: OrganizationMusicGenreDeleteRequest,
): Promise<{
  readonly pieces: readonly OrganizationMusicPiece[];
  readonly settings: OrganizationMusicLibrarySettings;
}> {
  const response = await request("/api/organization/music/genres/delete", {
    body: JSON.stringify(deleteRequest),
    method: "POST",
  });
  return parseGenreMutationResponse(await response.json());
}

export async function mergeOrganizationMusicGenres(
  mergeRequest: OrganizationMusicGenreMergeRequest,
): Promise<{
  readonly pieces: readonly OrganizationMusicPiece[];
  readonly settings: OrganizationMusicLibrarySettings;
}> {
  const response = await request("/api/organization/music/genres/merge", {
    body: JSON.stringify(mergeRequest),
    method: "POST",
  });
  return parseGenreMutationResponse(await response.json());
}

export async function batchAddOrganizationMusicGenres(
  batchRequest: OrganizationMusicGenreBatchAddRequest,
): Promise<{
  readonly pieces: readonly OrganizationMusicPiece[];
  readonly settings: OrganizationMusicLibrarySettings;
}> {
  const response = await request("/api/organization/music/genres/batch-add", {
    body: JSON.stringify(batchRequest),
    method: "POST",
  });
  return parseGenreMutationResponse(await response.json());
}

function parseGenreMutationResponse(body: unknown): {
  readonly pieces: readonly OrganizationMusicPiece[];
  readonly settings: OrganizationMusicLibrarySettings;
} {
  const parsed = organizationMusicGenreMutationResponseSchema.parse(body);
  return { pieces: parsed.pieces, settings: parsed.settings };
}

export async function deleteOrganizationMusicPiece(
  pieceId: string,
  unlinkChildren: boolean,
): Promise<void> {
  const query = unlinkChildren ? "?unlinkChildren=true" : "";
  const response = await request(`/api/organization/music/${encodeURIComponent(pieceId)}${query}`, {
    method: "DELETE",
  });
  organizationMusicPieceDeleteResponseSchema.parse(await response.json());
}

export async function importOrganizationMusicCsv(
  csv: string,
  options: {
    readonly createNew?: boolean;
    readonly dryRun?: boolean;
    readonly mode?: OrganizationMusicImportMode;
  } = {},
): Promise<Omit<OrganizationMusicImportResponse, "requestId">> {
  const params = new URLSearchParams();
  if (options.mode) params.set("mode", options.mode);
  if (options.createNew !== undefined) params.set("createNew", String(options.createNew));
  if (options.dryRun) params.set("dryRun", "true");
  const query = params.toString();
  const response = await request(`/api/organization/music/import${query ? `?${query}` : ""}`, {
    body: csv,
    headers: { "content-type": "text/csv; charset=utf-8" },
    method: "POST",
  });
  return organizationMusicImportResponseSchema
    .omit({ requestId: true })
    .parse(await response.json());
}

export async function attachBulkPracticeTracks(
  requestData: MusicTrackImportAttachRequest,
): Promise<MusicTrackImportAttachResponse> {
  const response = await request("/api/organization/music/track-import/attach", {
    body: JSON.stringify(requestData),
    method: "POST",
  });
  return musicTrackImportAttachResponseSchema.parse(await response.json());
}

export async function matchBulkPracticeTracks(
  matchData: MusicTrackImportMatchRequest,
  signal?: AbortSignal,
): Promise<MusicTrackImportMatchResponse> {
  const response = await request("/api/organization/music/track-import/match", {
    signal: signal ?? null,
    body: JSON.stringify(matchData),
    method: "POST",
  });
  return musicTrackImportMatchResponseSchema.parse(await response.json());
}
