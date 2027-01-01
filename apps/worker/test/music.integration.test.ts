import {
  organizationEventSchema,
  organizationMusicBulkDeleteResponseSchema,
  organizationMusicGenreMutationResponseSchema,
  organizationMusicImportResponseSchema,
  organizationMusicLibrarySettingsResponseSchema,
  organizationMusicPieceResponseSchema,
  organizationMusicPiecesResponseSchema,
  privateFileResponseSchema,
  singerLearningTrackPiecesResponseSchema,
} from "@choir/contracts";
import { reset, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import type { OrganizationStore } from "../src/organization/OrganizationStore";
import {
  api,
  createVenue,
  database,
  requestFrom,
  requireBinding,
  setupMusicTestEnvironment,
  signIn,
  stores,
  write,
} from "./helpers/musicTestHarness";

const organizationFiles = requireBinding(env.ORGANIZATION_FILES, "ORGANIZATION_FILES");

beforeEach(async () => {
  await setupMusicTestEnvironment();
});

afterEach(async () => {
  await reset();
});

describe("Organization music catalog", () => {
  it("authorizes version-bound loudness claims, preserves bytes and excludes foreign results", async () => {
    const cookie = await signIn();
    const fileId = crypto.randomUUID();
    const bytes = new TextEncoder().encode("unchanged-original-audio");
    const upload = await exports.default.fetch(
      api("alpha.localhost", `/api/organization/files/${fileId}`, cookie, {
        method: "PUT",
        body: bytes,
        headers: {
          "content-type": "audio/mpeg",
          "content-length": String(bytes.length),
          "x-file-name": "track.mp3",
        },
      }),
    );
    expect(upload.status).toBe(201);
    const piece = organizationMusicPieceResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/music", cookie, {
          title: "Measured piece",
          trackFileIds: { tutti: fileId },
        })
      ).json(),
    );
    const base = "/api/organization/music/loudness";
    expect((await write("alpha.localhost", `${base}/start`, cookie, {})).status).toBe(200);
    const claimResponse = z
      .object({
        claim: z.object({ fileId: z.string(), claimId: z.string(), contentVersion: z.string() }),
      })
      .parse(await (await write("alpha.localhost", `${base}/claim`, cookie, {})).json());
    expect(claimResponse.claim.fileId).toBe(fileId);
    const submission = {
      fileId,
      claimId: claimResponse.claim.claimId,
      result: {
        status: "ready",
        analysisVersion: 1,
        contentVersion: claimResponse.claim.contentVersion,
        integratedLufs: -26,
        truePeakDbtp: -3,
      },
    };
    expect((await write("bravo.localhost", `${base}/result`, cookie, submission)).status).toBe(409);
    expect((await write("alpha.localhost", `${base}/result`, cookie, submission)).status).toBe(200);
    const statusData = z
      .object({
        statuses: z.array(z.object({ status: z.string(), count: z.number() })),
        failures: z.array(z.unknown()),
      })
      .parse(await (await exports.default.fetch(api("alpha.localhost", base, cookie))).json());
    expect(statusData.statuses.find((row) => row.status === "ready")?.count).toBe(1);
    expect(statusData.failures).toEqual([]);
    const library = singerLearningTrackPiecesResponseSchema.parse(
      await (
        await exports.default.fetch(api("alpha.localhost", "/api/singer/music", cookie))
      ).json(),
    );
    expect(
      library.pieces.find((row) => row.id === piece.id)?.loudnessByFileId?.[fileId]?.integratedLufs,
    ).toBe(-26);
    const foreign = singerLearningTrackPiecesResponseSchema.parse(
      await (
        await exports.default.fetch(api("bravo.localhost", "/api/singer/music", cookie))
      ).json(),
    );
    expect(foreign.pieces).toEqual([]);
    const download = await exports.default.fetch(
      api("alpha.localhost", `/api/organization/files/${fileId}`, cookie),
    );
    expect(new Uint8Array(await download.arrayBuffer())).toEqual(bytes);
    await database
      .prepare("UPDATE member SET role = 'member' WHERE userId = 'music-manager'")
      .run();
    for (const path of ["start", "claim", "renew", "result"])
      expect(
        (
          await write(
            "alpha.localhost",
            `${base}/${path}`,
            cookie,
            path === "result" ? submission : {},
          )
        ).status,
      ).toBe(403);
    expect((await exports.default.fetch(api("alpha.localhost", base, cookie))).status).toBe(403);
  });

  it("persists default movement order, preserves legacy edits, and enforces Organization and parent relationships", async () => {
    const cookie = await signIn();
    async function create(title: string, parentId: string | null = null, host = "alpha.localhost") {
      return organizationMusicPieceResponseSchema.parse(
        await (await write(host, "/api/organization/music", cookie, { title, parentId })).json(),
      );
    }
    const parent = await create("Ordered work");
    expect(parent.movementOrder).toEqual([]);
    const first = await create("Alpha", parent.id);
    const second = await create("Beta", parent.id);
    const other = await create("Other work");
    const foreign = await create("Foreign work", null, "bravo.localhost");
    const path = `/api/organization/music/${parent.id}`;
    const ordered = organizationMusicPieceResponseSchema.parse(
      await (
        await write(
          "alpha.localhost",
          path,
          cookie,
          { ...requestFrom(parent), movementOrder: [second.id, first.id] },
          "PUT",
        )
      ).json(),
    );
    expect(ordered.movementOrder).toEqual([second.id, first.id]);
    const legacyEdit = organizationMusicPieceResponseSchema.parse(
      await (
        await write(
          "alpha.localhost",
          path,
          cookie,
          { ...requestFrom(ordered), notes: "Legacy metadata edit" },
          "PUT",
        )
      ).json(),
    );
    expect(legacyEdit.movementOrder).toEqual([second.id, first.id]);
    for (const id of [other.id, foreign.id]) {
      expect(
        (
          await write(
            "alpha.localhost",
            path,
            cookie,
            { ...requestFrom(parent), movementOrder: [id] },
            "PUT",
          )
        ).status,
      ).toBe(409);
    }
    expect(
      (
        await write(
          "alpha.localhost",
          path,
          cookie,
          { ...requestFrom(parent), movementOrder: [first.id, first.id] },
          "PUT",
        )
      ).status,
    ).toBe(400);
    await write(
      "alpha.localhost",
      `/api/organization/music/${second.id}`,
      cookie,
      { ...requestFrom(second), parentId: other.id },
      "PUT",
    );
    let catalog = organizationMusicPiecesResponseSchema.parse(
      await (
        await exports.default.fetch(api("alpha.localhost", "/api/organization/music", cookie))
      ).json(),
    );
    expect(catalog.pieces.find(({ id }) => id === parent.id)?.movementOrder).toEqual([first.id]);
    expect(
      (
        await exports.default.fetch(
          api("alpha.localhost", `/api/organization/music/${first.id}`, cookie, {
            method: "DELETE",
          }),
        )
      ).status,
    ).toBe(200);
    catalog = organizationMusicPiecesResponseSchema.parse(
      await (
        await exports.default.fetch(api("alpha.localhost", "/api/organization/music", cookie))
      ).json(),
    );
    expect(catalog.pieces.find(({ id }) => id === parent.id)?.movementOrder).toEqual([]);
  });

  it("renames exact composer and arranger credits atomically within one Organization", async () => {
    const cookie = await signIn();
    const first = organizationMusicPieceResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/music", cookie, {
          arranger: "Jane Doe",
          composer: "Jane Doe",
          title: "First credit",
        })
      ).json(),
    );
    const second = organizationMusicPieceResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/music", cookie, {
          arranger: "J. Doe",
          composer: "Jane Doe",
          title: "Second credit",
        })
      ).json(),
    );
    const third = organizationMusicPieceResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/music", cookie, {
          arranger: "Jane Doe",
          composer: "jane doe",
          title: "Case-sensitive credit",
        })
      ).json(),
    );
    const bravoPiece = organizationMusicPieceResponseSchema.parse(
      await (
        await write("bravo.localhost", "/api/organization/music", cookie, {
          arranger: "Jane Doe",
          composer: "Jane Doe",
          title: "Other Organization credit",
        })
      ).json(),
    );

    expect(
      await write("alpha.localhost", "/api/organization/music/credits/rename", cookie, {
        currentName: "Jane Doe",
        newName: " Jane Doe ",
      }),
    ).toMatchObject({ status: 400 });
    expect(
      await write("alpha.localhost", "/api/organization/music/credits/rename", cookie, {}),
    ).toMatchObject({ status: 400 });
    const missingCredit = await write(
      "alpha.localhost",
      "/api/organization/music/credits/rename",
      cookie,
      { currentName: "Missing Credit", newName: "Replacement Credit" },
    );
    expect(missingCredit).toMatchObject({ status: 404 });
    await expect(missingCredit.json()).resolves.toMatchObject({ code: "music_credit_not_found" });

    const renamed = organizationMusicPiecesResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/music/credits/rename", cookie, {
          currentName: "Jane Doe",
          newName: "J. Doe",
        })
      ).json(),
    );
    expect(renamed.pieces.map(({ id }) => id).toSorted()).toEqual(
      [first.id, second.id, third.id].toSorted(),
    );
    expect(renamed.pieces).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: first.id, arranger: "J. Doe", composer: "J. Doe" }),
        expect.objectContaining({ id: second.id, arranger: "J. Doe", composer: "J. Doe" }),
        expect.objectContaining({ id: third.id, arranger: "J. Doe", composer: "jane doe" }),
      ]),
    );
    const bravoCatalog = organizationMusicPiecesResponseSchema.parse(
      await (
        await exports.default.fetch(api("bravo.localhost", "/api/organization/music", cookie))
      ).json(),
    );
    expect(bravoCatalog.pieces).toEqual([
      expect.objectContaining({ id: bravoPiece.id, arranger: "Jane Doe", composer: "Jane Doe" }),
    ]);
    const auditRows = await runInDurableObject<
      OrganizationStore,
      readonly {
        readonly actorId: string;
        readonly requestId: string;
        readonly summary: string;
        readonly targetId: string;
      }[]
    >(stores.get(stores.idFromName("organization-alpha")), (_instance, state) =>
      state.storage.sql
        .exec<{
          readonly actorId: string;
          readonly requestId: string;
          readonly summary: string;
          readonly targetId: string;
        }>(
          `SELECT actor_id AS actorId, request_id AS requestId, change_summary AS summary,
             target_id AS targetId FROM audit_events WHERE action = 'music.credit.renamed'`,
        )
        .toArray(),
    );
    expect(auditRows).toHaveLength(3);
    expect(new Set(auditRows.map(({ requestId }) => requestId))).toHaveLength(1);
    expect(auditRows.map(({ actorId }) => actorId)).toEqual([
      "music-manager",
      "music-manager",
      "music-manager",
    ]);
    expect(auditRows.map(({ targetId }) => targetId).toSorted()).toEqual(
      [first.id, second.id, third.id].toSorted(),
    );
    expect(auditRows.map(({ summary }) => JSON.parse(summary) as unknown)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ currentName: "Jane Doe", newName: "J. Doe" }),
      ]),
    );

    await database
      .prepare(
        `UPDATE member SET role = 'member'
         WHERE userId = 'music-manager' AND organizationId = 'organization-alpha'`,
      )
      .run();
    expect(
      await write("alpha.localhost", "/api/organization/music/credits/rename", cookie, {
        currentName: "J. Doe",
        newName: "Jane Doe",
      }),
    ).toMatchObject({ status: 403 });
  });

  it("saves the Organization loudness target and preserves it for older clients", async () => {
    const cookie = await signIn();
    const path = "/api/organization/music-library-settings";
    const response = await write(
      "alpha.localhost",
      path,
      cookie,
      { practiceLoudnessTargetLufs: -14 },
      "PUT",
    );
    expect(response.status).toBe(200);
    expect(
      organizationMusicLibrarySettingsResponseSchema.parse(await response.json())
        .practiceLoudnessTargetLufs,
    ).toBe(-14);
    const legacyUpdate = await write(
      "alpha.localhost",
      path,
      cookie,
      { defaultPageSize: 50 },
      "PUT",
    );
    expect(
      organizationMusicLibrarySettingsResponseSchema.parse(await legacyUpdate.json())
        .practiceLoudnessTargetLufs,
    ).toBe(-14);
    const bravo = await exports.default.fetch(api("bravo.localhost", path, cookie));
    expect(
      organizationMusicLibrarySettingsResponseSchema.parse(await bravo.json())
        .practiceLoudnessTargetLufs,
    ).toBe(-18);
    for (const value of [-31, -9, null, "-18"]) {
      expect(
        (await write("alpha.localhost", path, cookie, { practiceLoudnessTargetLufs: value }, "PUT"))
          .status,
      ).toBe(400);
    }
    expect((await exports.default.fetch(api("alpha.localhost", path))).status).toBe(401);
  });

  it("stores publisher search templates per Organization and enforces HTTPS placeholders", async () => {
    const cookie = await signIn();
    const initial = organizationMusicLibrarySettingsResponseSchema.parse(
      await (
        await exports.default.fetch(
          api("alpha.localhost", "/api/organization/music-library-settings", cookie),
        )
      ).json(),
    );
    expect(initial.publisherSearchTemplate).toBe("");
    expect(initial.defaultPageSize).toBe(100);

    const saved = organizationMusicLibrarySettingsResponseSchema.parse(
      await (
        await write(
          "alpha.localhost",
          "/api/organization/music-library-settings",
          cookie,
          {
            defaultPageSize: 50,
            publisherSearchTemplate: "https://publisher.example/catalog/{catalogId}",
          },
          "PUT",
        )
      ).json(),
    );
    expect(saved.publisherSearchTemplate).toBe("https://publisher.example/catalog/{catalogId}");
    expect(saved.defaultPageSize).toBe(50);

    const bravo = organizationMusicLibrarySettingsResponseSchema.parse(
      await (
        await exports.default.fetch(
          api("bravo.localhost", "/api/organization/music-library-settings", cookie),
        )
      ).json(),
    );
    expect(bravo.publisherSearchTemplate).toBe("");
    expect(bravo.defaultPageSize).toBe(100);
    expect(
      await write(
        "alpha.localhost",
        "/api/organization/music-library-settings",
        cookie,
        { publisherSearchTemplate: "http://publisher.example/catalog/{catalogId}" },
        "PUT",
      ),
    ).toMatchObject({ status: 400 });
    expect(
      await exports.default.fetch(
        api("localhost", "/api/organization/music-library-settings", cookie),
      ),
    ).toMatchObject({ status: 404 });

    const auditActions = await runInDurableObject<OrganizationStore, readonly string[]>(
      stores.get(stores.idFromName("organization-alpha")),
      (_instance, state) =>
        state.storage.sql
          .exec<{ readonly action: string }>(
            "SELECT action FROM audit_events WHERE action = 'music.library_settings_updated'",
          )
          .toArray()
          .map(({ action }) => action),
    );
    expect(auditActions).toEqual(["music.library_settings_updated"]);
  });

  it("adds genres through settings and cascades renames and deletes across catalog pieces", async () => {
    const cookie = await signIn();
    const first = organizationMusicPieceResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/music", cookie, {
          arranger: "",
          composer: "Jane Doe",
          genres: ["Sacred", "Contemporary"],
          title: "First Work",
        })
      ).json(),
    );
    const second = organizationMusicPieceResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/music", cookie, {
          arranger: "",
          composer: "Jane Doe",
          genres: ["Sacred"],
          title: "Second Work",
        })
      ).json(),
    );
    const withRegistry = organizationMusicLibrarySettingsResponseSchema.parse(
      await (
        await write(
          "alpha.localhost",
          "/api/organization/music-library-settings",
          cookie,
          { genres: ["Sacred", "Contemporary", "Folk"] },
          "PUT",
        )
      ).json(),
    );
    expect(withRegistry.genres).toEqual(["Sacred", "Contemporary", "Folk"]);

    const renameRaw = await write(
      "alpha.localhost",
      "/api/organization/music/genres/rename",
      cookie,
      {
        currentLabel: "Contemporary",
        newLabel: "Modern",
      },
    );
    expect(renameRaw.status).toBe(200);
    const renamed = organizationMusicGenreMutationResponseSchema.parse(await renameRaw.json());
    expect(renamed.settings.genres).toEqual(["Sacred", "Modern", "Folk"]);
    expect(renamed.pieces.map(({ id, genres }) => ({ genres, id }))).toEqual([
      { genres: ["Sacred", "Modern"], id: first.id },
    ]);
    const afterRename = organizationMusicPiecesResponseSchema.parse(
      await (
        await exports.default.fetch(api("alpha.localhost", "/api/organization/music", cookie))
      ).json(),
    );
    expect(afterRename.pieces.find(({ id }) => id === second.id)?.genres).toEqual(["Sacred"]);

    expect(
      await write("alpha.localhost", "/api/organization/music/genres/rename", cookie, {
        currentLabel: "Sacred",
        newLabel: "Sacred",
      }),
    ).toMatchObject({ status: 400 });
    expect(
      await write("alpha.localhost", "/api/organization/music/genres/rename", cookie, {
        currentLabel: "Missing Genre",
        newLabel: "Anything",
      }),
    ).toMatchObject({ status: 404 });

    const deleted = organizationMusicGenreMutationResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/music/genres/delete", cookie, {
          label: "Sacred",
        })
      ).json(),
    );
    expect(deleted.settings.genres).toEqual(["Modern", "Folk"]);
    expect(deleted.pieces.map(({ genres }) => genres)).toEqual([["Modern"], []]);
    expect(
      await write("alpha.localhost", "/api/organization/music/genres/delete", cookie, {
        label: "Missing Genre",
      }),
    ).toMatchObject({ status: 404 });

    const bravoPieces = organizationMusicPiecesResponseSchema.parse(
      await (
        await exports.default.fetch(api("bravo.localhost", "/api/organization/music", cookie))
      ).json(),
    );
    expect(bravoPieces.pieces).toEqual([]);
    const bravoSettings = organizationMusicLibrarySettingsResponseSchema.parse(
      await (
        await exports.default.fetch(
          api("bravo.localhost", "/api/organization/music-library-settings", cookie),
        )
      ).json(),
    );
    expect(bravoSettings.genres).toEqual([]);
  });

  it("merges multiple genres atomically with deduplication and tenant isolation", async () => {
    const cookie = await signIn();
    await write("alpha.localhost", "/api/organization/music", cookie, {
      arranger: "",
      composer: "Jane Doe",
      genres: ["Americana", "Folk", "Sacred"],
      title: "Dual Tagged Piece",
    });
    await write("alpha.localhost", "/api/organization/music", cookie, {
      arranger: "",
      composer: "Jane Doe",
      genres: ["Folk"],
      title: "Folk Only Piece",
    });
    await write("alpha.localhost", "/api/organization/music", cookie, {
      arranger: "",
      composer: "Jane Doe",
      genres: ["Americana"],
      title: "Americana Only Piece",
    });
    await write("alpha.localhost", "/api/organization/music/genres/batch-add", cookie, {
      labels: ["Americana", "Folk", "Sacred"],
    });

    // Reject colliding with an unselected existing genre.
    const conflict = await write(
      "alpha.localhost",
      "/api/organization/music/genres/merge",
      cookie,
      {
        sourceLabels: ["Americana", "Folk"],
        targetLabel: "Sacred",
      },
    );
    expect(conflict.status).toBe(409);

    // Merge Americana + Folk into Americana (deduplicates Dual Tagged Piece).
    const mergeExistingRes = await write(
      "alpha.localhost",
      "/api/organization/music/genres/merge",
      cookie,
      {
        sourceLabels: ["Americana", "Folk"],
        targetLabel: "Americana",
      },
    );
    expect(mergeExistingRes.status).toBe(200);
    const mergedExisting = organizationMusicGenreMutationResponseSchema.parse(
      await mergeExistingRes.json(),
    );
    expect(mergedExisting.settings.genres).toEqual(["Americana", "Sacred"]);
    expect(mergedExisting.pieces.find((p) => p.title === "Dual Tagged Piece")?.genres).toEqual([
      "Americana",
      "Sacred",
    ]);
    expect(mergedExisting.pieces.find((p) => p.title === "Folk Only Piece")?.genres).toEqual([
      "Americana",
    ]);

    // Merge Americana + Sacred into a brand-new combined label.
    const mergeCustomRes = await write(
      "alpha.localhost",
      "/api/organization/music/genres/merge",
      cookie,
      {
        sourceLabels: ["Americana", "Sacred"],
        targetLabel: "Roots & Sacred",
      },
    );
    expect(mergeCustomRes.status).toBe(200);
    const mergedCustom = organizationMusicGenreMutationResponseSchema.parse(
      await mergeCustomRes.json(),
    );
    expect(mergedCustom.settings.genres).toEqual(["Roots & Sacred"]);
    expect(mergedCustom.pieces.find((p) => p.title === "Dual Tagged Piece")?.genres).toEqual([
      "Roots & Sacred",
    ]);

    // Bravo tenant remains isolated.
    const bravoSettings = organizationMusicLibrarySettingsResponseSchema.parse(
      await (
        await exports.default.fetch(
          api("bravo.localhost", "/api/organization/music-library-settings", cookie),
        )
      ).json(),
    );
    expect(bravoSettings.genres).toEqual([]);
  });

  it("batch-adds genres to organization settings with duplicate prevention and tenant isolation", async () => {
    const cookie = await signIn();
    const batchRes = await write(
      "alpha.localhost",
      "/api/organization/music/genres/batch-add",
      cookie,
      { labels: ["Classical", "Jazz", "Gospel"] },
    );
    expect(batchRes.status).toBe(201);
    const batchAdded = organizationMusicGenreMutationResponseSchema.parse(await batchRes.json());
    expect(batchAdded.settings.genres).toEqual(["Classical", "Gospel", "Jazz"]);

    // Duplicate against existing is rejected with 409 Conflict
    const dupRes = await write(
      "alpha.localhost",
      "/api/organization/music/genres/batch-add",
      cookie,
      { labels: ["classical"] },
    );
    expect(dupRes.status).toBe(409);

    // Duplicate within request is rejected with 400
    const dupWithinRes = await write(
      "alpha.localhost",
      "/api/organization/music/genres/batch-add",
      cookie,
      { labels: ["Pop", "pop"] },
    );
    expect(dupWithinRes.status).toBe(400);

    // Bravo organization remains unaffected
    const bravoSettings = organizationMusicLibrarySettingsResponseSchema.parse(
      await (
        await exports.default.fetch(
          api("bravo.localhost", "/api/organization/music-library-settings", cookie),
        )
      ).json(),
    );
    expect(bravoSettings.genres).toEqual([]);
  });

  it("uploads, attaches, plays, downloads, and removes a private learning track", async () => {
    const cookie = await signIn();
    const piece = organizationMusicPieceResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/music", cookie, {
          title: "Track Work",
        })
      ).json(),
    );
    const bytes = new TextEncoder().encode("audio-test-data");
    const fileId = "44444444-4444-4444-8444-444444444444";
    const storageKey = `organizations/organization-alpha/private/track-work-full-mix-${fileId}.mp3`;
    const uploadResponse = await exports.default.fetch(
      api("alpha.localhost", `/api/organization/files/${fileId}`, cookie, {
        body: bytes,
        headers: {
          "content-length": String(bytes.byteLength),
          "content-type": "audio/mpeg",
          "x-file-name": encodeURIComponent("Track Work - Full mix.mp3"),
        },
        method: "PUT",
      }),
    );
    expect(uploadResponse.status).toBe(201);
    expect(privateFileResponseSchema.parse(await uploadResponse.json())).toMatchObject({
      contentType: "audio/mpeg",
      fileName: "Track Work - Full mix.mp3",
      id: fileId,
    });
    expect(
      await runInDurableObject<OrganizationStore, string | null>(
        stores.get(stores.idFromName("organization-alpha")),
        (_instance, state) =>
          state.storage.sql
            .exec<{ readonly storageKey: string }>(
              "SELECT storage_key AS storageKey FROM private_files WHERE id = ?",
              fileId,
            )
            .toArray()
            .at(0)?.storageKey ?? null,
      ),
    ).toBe(storageKey);
    await expect(organizationFiles.head(storageKey)).resolves.not.toBeNull();

    const attached = organizationMusicPieceResponseSchema.parse(
      await (
        await write(
          "alpha.localhost",
          `/api/organization/music/${piece.id}`,
          cookie,
          { ...requestFrom(piece), trackFileIds: { tutti: fileId } },
          "PUT",
        )
      ).json(),
    );
    expect(attached.trackFileIds).toEqual({ tutti: fileId });
    expect(
      await exports.default.fetch(
        api("alpha.localhost", `/api/organization/files/${fileId}`, cookie, { method: "DELETE" }),
      ),
    ).toMatchObject({ status: 409 });

    const playback = await exports.default.fetch(
      api("alpha.localhost", `/api/organization/files/${fileId}`, cookie),
    );
    expect(playback.status).toBe(200);
    expect(playback.headers.get("content-type")).toBe("audio/mpeg");
    expect(new TextDecoder().decode(await playback.arrayBuffer())).toBe("audio-test-data");

    const rangePlayback = await exports.default.fetch(
      api("alpha.localhost", `/api/organization/files/${fileId}`, cookie, {
        headers: { range: "bytes=0-4" },
      }),
    );
    expect(rangePlayback.status).toBe(206);
    expect(rangePlayback.headers.get("accept-ranges")).toBe("bytes");
    expect(rangePlayback.headers.get("content-range")).toBe("bytes 0-4/15");
    expect(new TextDecoder().decode(await rangePlayback.arrayBuffer())).toBe("audio");
    const invalidRange = await exports.default.fetch(
      api("alpha.localhost", `/api/organization/files/${fileId}`, cookie, {
        headers: { range: "bytes=99-100" },
      }),
    );
    expect(invalidRange.status).toBe(416);
    expect(invalidRange.headers.get("content-range")).toBe("bytes */15");

    const removed = organizationMusicPieceResponseSchema.parse(
      await (
        await write(
          "alpha.localhost",
          `/api/organization/music/${piece.id}`,
          cookie,
          { ...requestFrom(attached), trackFileIds: {} },
          "PUT",
        )
      ).json(),
    );
    expect(removed.trackFileIds).toEqual({});
    const reclaimed = await exports.default.fetch(
      api("alpha.localhost", `/api/organization/files/${fileId}`, cookie, { method: "DELETE" }),
    );
    expect(reclaimed.status).toBe(200);
    expect(await organizationFiles.head(storageKey)).toBeNull();
    expect(
      await exports.default.fetch(
        api("alpha.localhost", `/api/organization/files/${fileId}`, cookie),
      ),
    ).toMatchObject({ status: 404 });
    const reclamationAudit = await runInDurableObject<OrganizationStore, number>(
      stores.get(stores.idFromName("organization-alpha")),
      (_instance, state) =>
        state.storage.sql
          .exec<{ readonly count: number }>(
            "SELECT COUNT(*) AS count FROM audit_events WHERE action = 'organization.file.reclaimed' AND target_id = ?",
            fileId,
          )
          .one().count,
    );
    expect(reclamationAudit).toBe(1);
  });

  it("imports a bounded CSV across Durable Object SQL parameter batches", async () => {
    const cookie = await signIn();
    const csv = [
      "Title,Composer,Arranger,Copies,Catalog ID,Duration,Voicing,Applies To,Genres,Purchase Date,Notes",
      '"=Safe title","Handel","Doe, Jane","24","CAT-1","4:05","SATB","S;A","Classical;Sacred","2026-05-01","Owned ""copies"""',
      '"Second work","","","","","","","All","","",""',
      ...Array.from({ length: 5 }, (_, index) => `"Batch work ${String(index + 1)}"`),
    ].join("\n");
    const importedResponse = await exports.default.fetch(
      api("alpha.localhost", "/api/organization/music/import", cookie, {
        body: csv,
        headers: { "content-type": "text/csv" },
        method: "POST",
      }),
    );
    expect(importedResponse.status).toBe(201);
    expect(
      organizationMusicImportResponseSchema.parse(await importedResponse.json()).imported,
    ).toBe(7);

    const exportResponse = await exports.default.fetch(
      api("alpha.localhost", "/api/organization/music/export", cookie),
    );
    expect(exportResponse.status).toBe(200);
    expect(exportResponse.headers.get("cache-control")).toBe("private, no-store");
    expect(exportResponse.headers.get("content-disposition")).toMatch(
      /^attachment; filename="music_library_[0-9]{4}-[A-Z][a-z]{2}-[0-9]{2}_[0-9]{2}-[0-9]{2}-[0-9]{2}-(AM|PM)-UTC\.csv"$/,
    );
    const exportText = await exportResponse.text();
    expect(exportText.trimEnd()).toMatch(
      /"Export created at \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} (?:AM|PM) UTC \(UTC\)"$/,
    );
    expect(exportText).toContain(
      '"\'=Safe title","Handel","Doe, Jane","24","CAT-1","4:05","","S;A","Classical;Sacred","2026-05-01","Owned ""copies""",""',
    );
    expect(
      exportText.startsWith(
        "Title,Composer,Arranger,Copies,Catalog ID,Duration,Voicing,Applies To,Genres,Purchase Date,Notes,Practice Tracks,ID\n",
      ),
    ).toBe(true);

    const invalid = await exports.default.fetch(
      api("alpha.localhost", "/api/organization/music/import", cookie, {
        body: "Title,Applies To\nValid,S\nInvalid,Unknown",
        headers: { "content-type": "text/csv" },
        method: "POST",
      }),
    );
    expect(invalid.status).toBe(201);
    const invalidResult = organizationMusicImportResponseSchema.parse(await invalid.json());
    expect(invalidResult.imported).toBe(1);
    expect(invalidResult.skipped).toBe(1);
    expect(invalidResult.errors).toEqual([{ reason: expect.stringContaining("invalid"), row: 3 }]);
    const pieces = organizationMusicPiecesResponseSchema.parse(
      await (
        await exports.default.fetch(api("alpha.localhost", "/api/organization/music", cookie))
      ).json(),
    ).pieces;
    expect(pieces.map(({ title }) => title)).toEqual([
      "=Safe title",
      "Batch work 1",
      "Batch work 2",
      "Batch work 3",
      "Batch work 4",
      "Batch work 5",
      "Second work",
      "Valid",
    ]);

    await database
      .prepare(
        `UPDATE member SET role = 'member'
         WHERE userId = 'music-manager' AND organizationId = 'organization-alpha'`,
      )
      .run();
    expect(
      await exports.default.fetch(api("alpha.localhost", "/api/organization/music/export", cookie)),
    ).toMatchObject({ status: 403 });
    expect(
      await exports.default.fetch(
        api("localhost", "/api/organization/music/import", cookie, {
          body: csv,
          headers: { "content-type": "text/csv" },
          method: "POST",
        }),
      ),
    ).toMatchObject({ status: 404 });
  });

  it("supports round-trip CSV preview and update modes by UUID without clobbering attachments", async () => {
    const cookie = await signIn();
    const created = organizationMusicPieceResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/music", cookie, {
          arranger: "",
          catalogId: "RT-1",
          composer: "Initial Composer",
          copies: null,
          durationSeconds: null,
          genres: ["Sacred"],
          notes: "",
          parentId: null,
          purchaseDate: null,
          sectionBuckets: [],
          title: "Round Trip Piece",
          trackFileIds: {},
        })
      ).json(),
    );

    const csv = [
      "Title,Composer,Arranger,Copies,Catalog ID,Duration,Voicing,Applies To,Genres,Purchase Date,Notes,Practice Tracks,ID",
      `"Round Trip Piece","New Composer","Jane Arranger","15","RT-1","3:30","","S;A","Sacred;Modern","2026-06-01","Updated note","","${created.id}"`,
      `"New Row No ID","Mozart","","","","","","","","","","",""`,
      `"Missing Piece","Unknown","","","","","","","","","","","11111111-2222-4333-8444-555555555555"`,
      `"Duplicate Row","Duplicate","","","","","","","","","","","${created.id}"`,
    ].join("\n");

    const previewResponse = await exports.default.fetch(
      api(
        "alpha.localhost",
        "/api/organization/music/import?mode=fill_blanks&createNew=true&dryRun=true",
        cookie,
        { body: csv, headers: { "content-type": "text/csv" }, method: "POST" },
      ),
    );
    expect(previewResponse.status).toBe(200);
    const preview = organizationMusicImportResponseSchema.parse(await previewResponse.json());
    expect(preview.dryRun).toBe(true);
    expect(preview.created).toBe(1);
    expect(preview.updated).toBe(1);
    expect(preview.errors).toHaveLength(2);
    expect(preview.changes).toEqual([
      {
        changedFields: expect.arrayContaining([
          "Arranger",
          "Copies",
          "Duration",
          "Applies To",
          "Purchase Date",
          "Notes",
        ]),
        pieceId: created.id,
        row: 2,
        title: "Round Trip Piece",
      },
    ]);

    // Verify dryRun made zero changes.
    const beforeCommit = organizationMusicPiecesResponseSchema.parse(
      await (
        await exports.default.fetch(api("alpha.localhost", "/api/organization/music", cookie))
      ).json(),
    ).pieces;
    expect(beforeCommit).toHaveLength(1);
    expect(beforeCommit[0]?.composer).toBe("Initial Composer");
    expect(beforeCommit[0]?.arranger).toBe("");

    // Commit fill_blanks with createNew=false so the new row without an ID is skipped.
    const fillResponse = await exports.default.fetch(
      api(
        "alpha.localhost",
        "/api/organization/music/import?mode=fill_blanks&createNew=false",
        cookie,
        { body: csv, headers: { "content-type": "text/csv" }, method: "POST" },
      ),
    );
    expect(fillResponse.status).toBe(201);
    const fillResult = organizationMusicImportResponseSchema.parse(await fillResponse.json());
    expect(fillResult.created).toBe(0);
    expect(fillResult.updated).toBe(1);
    expect(fillResult.skipped).toBe(3);

    const afterFill = organizationMusicPiecesResponseSchema.parse(
      await (
        await exports.default.fetch(api("alpha.localhost", "/api/organization/music", cookie))
      ).json(),
    ).pieces;
    expect(afterFill).toHaveLength(1);
    expect(afterFill[0]).toMatchObject({
      arranger: "Jane Arranger",
      composer: "Initial Composer", // Preserved by fill_blanks.
      copies: 15,
      durationSeconds: 210,
      genres: ["Sacred"], // Preserved by fill_blanks.
      notes: "Updated note",
      purchaseDate: "2026-06-01",
      sectionBuckets: ["S", "A"],
    });

    // Overwrite non-blank updates composer & genres while leaving blank cells untouched.
    const overwriteCsv = [
      "Title,Composer,Notes,ID",
      `"Round Trip Piece","New Composer","","${created.id}"`,
    ].join("\n");
    const overwriteResponse = await exports.default.fetch(
      api(
        "alpha.localhost",
        "/api/organization/music/import?mode=overwrite_non_blank&createNew=false",
        cookie,
        { body: overwriteCsv, headers: { "content-type": "text/csv" }, method: "POST" },
      ),
    );
    expect(overwriteResponse.status).toBe(201);
    const afterOverwrite = organizationMusicPiecesResponseSchema.parse(
      await (
        await exports.default.fetch(api("alpha.localhost", "/api/organization/music", cookie))
      ).json(),
    ).pieces[0];
    expect(afterOverwrite?.composer).toBe("New Composer");
    expect(afterOverwrite?.notes).toBe("Updated note");

    // Full sync clears blank metadata fields while preserving Title.
    const fullSyncResponse = await exports.default.fetch(
      api(
        "alpha.localhost",
        "/api/organization/music/import?mode=full_sync&createNew=false",
        cookie,
        { body: overwriteCsv, headers: { "content-type": "text/csv" }, method: "POST" },
      ),
    );
    expect(fullSyncResponse.status).toBe(201);
    const afterFullSync = organizationMusicPiecesResponseSchema.parse(
      await (
        await exports.default.fetch(api("alpha.localhost", "/api/organization/music", cookie))
      ).json(),
    ).pieces[0];
    expect(afterFullSync?.title).toBe("Round Trip Piece");
    expect(afterFullSync?.composer).toBe("New Composer");
    expect(afterFullSync?.notes).toBe("");
    expect(afterFullSync?.arranger).toBe("");
    expect(afterFullSync?.copies).toBeNull();
  });

  it("preserves catalog relationships, private tracks, references, and tenant authorization", async () => {
    const cookie = await signIn();
    const initial = organizationMusicPiecesResponseSchema.parse(
      await (
        await exports.default.fetch(api("alpha.localhost", "/api/organization/music", cookie))
      ).json(),
    );
    expect(initial.pieces).toEqual([]);

    const parent = organizationMusicPieceResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/music", cookie, {
          arranger: "Elaine Hagenberg",
          catalogId: "CAT-100",
          composer: "Traditional",
          copies: 80,
          durationSeconds: 245,
          genres: ["Sacred", "Contemporary"],
          notes: "Owned octavos",
          purchaseDate: "2026-07-01",
          sectionBuckets: ["S", "A"],
          title: "Catalog Work",
        })
      ).json(),
    );
    const movement = organizationMusicPieceResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/music", cookie, {
          durationSeconds: 95,
          parentId: parent.id,
          title: "Movement One",
        })
      ).json(),
    );
    expect(movement.parentId).toBe(parent.id);

    expect(
      await write("alpha.localhost", "/api/organization/music", cookie, {
        parentId: movement.id,
        title: "Nested Movement",
      }),
    ).toMatchObject({ status: 409 });
    expect(
      await write(
        "alpha.localhost",
        `/api/organization/music/${parent.id}`,
        cookie,
        { ...requestFrom(parent), parentId: movement.id },
        "PUT",
      ),
    ).toMatchObject({ status: 409 });
    expect(
      await write("alpha.localhost", "/api/organization/music", cookie, {
        sectionBuckets: ["Unconfigured"],
        title: "Bad Section",
      }),
    ).toMatchObject({ status: 400 });
    expect(
      await write(
        "alpha.localhost",
        `/api/organization/music/${parent.id}`,
        cookie,
        { ...requestFrom(parent), trackFileIds: { tutti: crypto.randomUUID() } },
        "PUT",
      ),
    ).toMatchObject({ status: 409 });

    const audioFileId = crypto.randomUUID();
    const documentFileId = crypto.randomUUID();
    await runInDurableObject<OrganizationStore, null>(
      stores.get(stores.idFromName("organization-alpha")),
      (_instance, state) => {
        const now = new Date().toISOString();
        const files: readonly (readonly [string, string])[] = [
          [audioFileId, "audio/mpeg"],
          [documentFileId, "application/pdf"],
        ];
        for (const [id, contentType] of files) {
          state.storage.sql.exec(
            `INSERT INTO private_files
              (id, storage_key, file_name, content_type, size_bytes, status, uploaded_by,
               request_id, created_at, ready_at)
             VALUES (?, ?, ?, ?, 10, 'ready', 'music-manager', ?, ?, ?)`,
            id,
            `organizations/organization-alpha/files/${id}`,
            `${id}.bin`,
            contentType,
            crypto.randomUUID(),
            now,
            now,
          );
        }
        return null;
      },
    );
    expect(
      await write(
        "alpha.localhost",
        `/api/organization/music/${parent.id}`,
        cookie,
        { ...requestFrom(parent), trackFileIds: { tutti: documentFileId } },
        "PUT",
      ),
    ).toMatchObject({ status: 409 });
    const withTrack = organizationMusicPieceResponseSchema.parse(
      await (
        await write(
          "alpha.localhost",
          `/api/organization/music/${parent.id}`,
          cookie,
          { ...requestFrom(parent), trackFileIds: { tutti: audioFileId } },
          "PUT",
        )
      ).json(),
    );
    expect(withTrack.trackFileIds).toEqual({ tutti: audioFileId });
    const trackedExport = await exports.default.fetch(
      api("alpha.localhost", "/api/organization/music/export", cookie),
    );
    expect(trackedExport.status).toBe(200);
    expect(await trackedExport.text()).toContain(
      '"Catalog Work","Traditional","Elaine Hagenberg","80","CAT-100","4:05","","S;A","Sacred;Contemporary","2026-07-01","Owned octavos","Tutti"',
    );

    expect(
      await exports.default.fetch(
        api("alpha.localhost", `/api/organization/music/${parent.id}`, cookie, {
          method: "DELETE",
        }),
      ),
    ).toMatchObject({ status: 409 });
    expect(
      await exports.default.fetch(
        api("alpha.localhost", `/api/organization/music/${parent.id}?unlinkChildren=true`, cookie, {
          method: "DELETE",
        }),
      ),
    ).toMatchObject({ status: 200 });
    const afterUnlink = organizationMusicPiecesResponseSchema.parse(
      await (
        await exports.default.fetch(api("alpha.localhost", "/api/organization/music", cookie))
      ).json(),
    );
    expect(afterUnlink.pieces).toEqual([
      expect.objectContaining({ id: movement.id, parentId: null }),
    ]);

    const referenced = organizationMusicPieceResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/music", cookie, {
          title: "Referenced Work",
        })
      ).json(),
    );
    const bravoPiece = organizationMusicPieceResponseSchema.parse(
      await (
        await write("bravo.localhost", "/api/organization/music", cookie, {
          title: "Another Organization's Work",
        })
      ).json(),
    );
    const venueId = await createVenue(cookie);
    const crossOrganizationReference = await write(
      "alpha.localhost",
      "/api/organization/events",
      cookie,
      {
        setList: [{ pieceId: bravoPiece.id, title: bravoPiece.title }],
        startsAt: new Date(Date.now() + 86_400_000).toISOString(),
        title: "Invalid Cross-Organization Set List",
        type: "Performance",
        rsvpDeadlineDate: "2030-01-01",
        venueId,
      },
    );
    expect(crossOrganizationReference.status).toBe(409);
    await expect(crossOrganizationReference.json()).resolves.toMatchObject({
      code: "music_piece_not_found",
    });
    const missingProfileReference = await write(
      "alpha.localhost",
      "/api/organization/events",
      cookie,
      {
        setList: [
          {
            performerCredits: [
              {
                displayName: "Unavailable Singer",
                kind: "profile",
                profileId: crypto.randomUUID(),
              },
            ],
            pieceId: referenced.id,
            title: referenced.title,
          },
        ],
        startsAt: new Date(Date.now() + 86_400_000).toISOString(),
        title: "Invalid Profile Credit",
        type: "Performance",
        rsvpDeadlineDate: "2030-01-01",
        venueId,
      },
    );
    expect(missingProfileReference.status).toBe(409);
    await expect(missingProfileReference.json()).resolves.toMatchObject({
      code: "performer_profile_not_found",
    });
    const event = organizationEventSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/events", cookie, {
          setList: [{ id: "set-item-1", pieceId: referenced.id, title: referenced.title }],
          startsAt: new Date(Date.now() + 86_400_000).toISOString(),
          title: "Music Concert",
          type: "Performance",
          rsvpDeadlineDate: "2030-01-01",
          venueId,
        })
      ).json(),
    );
    expect(event.setList[0]?.pieceId).toBe(referenced.id);
    const history = organizationMusicPiecesResponseSchema.parse(
      await (
        await exports.default.fetch(api("alpha.localhost", "/api/organization/music", cookie))
      ).json(),
    );
    expect(history.pieces.find(({ id }) => id === referenced.id)).toMatchObject({
      lastPerformedAt: event.startsAt,
      performanceCount: 1,
    });
    expect(
      await exports.default.fetch(
        api("alpha.localhost", `/api/organization/music/${referenced.id}`, cookie, {
          method: "DELETE",
        }),
      ),
    ).toMatchObject({ status: 409 });

    expect(
      await write(
        "bravo.localhost",
        `/api/organization/music/${referenced.id}`,
        cookie,
        requestFrom(referenced),
        "PUT",
      ),
    ).toMatchObject({ status: 404 });
    const practicePiece = organizationMusicPieceResponseSchema.parse(
      await (
        await write(
          "alpha.localhost",
          `/api/organization/music/${referenced.id}`,
          cookie,
          { ...requestFrom(referenced), trackFileIds: { tutti: audioFileId } },
          "PUT",
        )
      ).json(),
    );
    expect(practicePiece).toMatchObject({
      lastPerformedAt: event.startsAt,
      performanceCount: 1,
    });
    await database
      .prepare(
        `UPDATE member SET role = 'member'
         WHERE userId = 'music-manager' AND organizationId = 'organization-alpha'`,
      )
      .run();
    expect(
      await exports.default.fetch(api("alpha.localhost", "/api/organization/music", cookie)),
    ).toMatchObject({ status: 403 });
    const practiceLibrary = singerLearningTrackPiecesResponseSchema.parse(
      await (
        await exports.default.fetch(api("alpha.localhost", "/api/singer/music", cookie))
      ).json(),
    );
    expect(practiceLibrary.pieces).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: practicePiece.id, trackFileIds: { tutti: audioFileId } }),
      ]),
    );
    expect(practiceLibrary.pieces.some((piece) => "notes" in piece || "copies" in piece)).toBe(
      false,
    );
    const bravoPracticeLibrary = singerLearningTrackPiecesResponseSchema.parse(
      await (
        await exports.default.fetch(api("bravo.localhost", "/api/singer/music", cookie))
      ).json(),
    );
    expect(bravoPracticeLibrary.pieces.some(({ id }) => id === practicePiece.id)).toBe(false);
    expect(
      await exports.default.fetch(api("localhost", "/api/organization/music", cookie)),
    ).toMatchObject({ status: 404 });

    const auditActions = await runInDurableObject<OrganizationStore, readonly string[]>(
      stores.get(stores.idFromName("organization-alpha")),
      (_instance, state) =>
        state.storage.sql
          .exec<{ readonly action: string }>(
            "SELECT action FROM audit_events WHERE action LIKE 'music.%' ORDER BY occurred_at, action",
          )
          .toArray()
          .map(({ action }) => action),
    );
    expect(auditActions).toEqual([
      "music.piece.created",
      "music.piece.created",
      "music.piece.updated",
      "music.piece.deleted",
      "music.piece.created",
      "music.piece.updated",
    ]);
  });

  it("bulk deletes music pieces atomically with movement and set-list guards and audit", async () => {
    const cookie = await signIn();

    // Setup: parent with movement, two standalones, one referenced, one bravo-isolated
    const parent = organizationMusicPieceResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/music", cookie, {
          title: "Bulk Parent",
        })
      ).json(),
    );
    const movement = organizationMusicPieceResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/music", cookie, {
          parentId: parent.id,
          title: "Bulk Movement",
        })
      ).json(),
    );
    const standaloneA = organizationMusicPieceResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/music", cookie, {
          title: "Bulk Standalone A",
        })
      ).json(),
    );
    const standaloneB = organizationMusicPieceResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/music", cookie, {
          title: "Bulk Standalone B",
        })
      ).json(),
    );
    const referenced = organizationMusicPieceResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/music", cookie, {
          title: "Bulk Referenced",
        })
      ).json(),
    );
    const bravoPiece = organizationMusicPieceResponseSchema.parse(
      await (
        await write("bravo.localhost", "/api/organization/music", cookie, {
          title: "Bravo Isolated",
        })
      ).json(),
    );
    const venueId = await createVenue(cookie);
    const event = organizationEventSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/events", cookie, {
          setList: [{ id: "set-item-bulk", pieceId: referenced.id, title: referenced.title }],
          startsAt: new Date(Date.now() + 86_400_000).toISOString(),
          title: "Bulk Concert",
          type: "Performance",
          rsvpDeadlineDate: "2030-01-01",
          venueId,
        })
      ).json(),
    );
    expect(event.setList[0]?.pieceId).toBe(referenced.id);

    const countPieces = async (): Promise<number> =>
      organizationMusicPiecesResponseSchema.parse(
        await (
          await exports.default.fetch(api("alpha.localhost", "/api/organization/music", cookie))
        ).json(),
      ).pieces.length;

    // 400: validation - empty, duplicate, missing
    expect(
      await write("alpha.localhost", "/api/organization/music/bulk-delete", cookie, {
        pieceIds: [],
      }),
    ).toMatchObject({ status: 400 });
    expect(
      await write("alpha.localhost", "/api/organization/music/bulk-delete", cookie, {
        pieceIds: [standaloneA.id, standaloneA.id],
      }),
    ).toMatchObject({ status: 400 });
    expect(
      await write("alpha.localhost", "/api/organization/music/bulk-delete", cookie, {}),
    ).toMatchObject({ status: 400 });

    // 404: one id not found - atomic, none deleted
    const missingId = crypto.randomUUID();
    const notFound = await write("alpha.localhost", "/api/organization/music/bulk-delete", cookie, {
      pieceIds: [standaloneA.id, missingId],
    });
    expect(notFound).toMatchObject({ status: 404 });
    await expect(notFound.json()).resolves.toMatchObject({ code: "music_piece_not_found" });
    expect(await countPieces()).toBe(5);

    // 404: cross-tenant - bravo piece not found from alpha store
    const crossTenant = await write(
      "alpha.localhost",
      "/api/organization/music/bulk-delete",
      cookie,
      {
        pieceIds: [bravoPiece.id],
      },
    );
    expect(crossTenant).toMatchObject({ status: 404 });
    await expect(crossTenant.json()).resolves.toMatchObject({ code: "music_piece_not_found" });

    // 409: set-list guard - any piece referenced blocks whole batch
    const setListBlocked = await write(
      "alpha.localhost",
      "/api/organization/music/bulk-delete",
      cookie,
      { pieceIds: [standaloneA.id, referenced.id] },
    );
    expect(setListBlocked).toMatchObject({ status: 409 });
    await expect(setListBlocked.json()).resolves.toMatchObject({ code: "music_piece_in_set_list" });
    expect(await countPieces()).toBe(5);

    // 409: movements without unlinkChildren
    const movementBlocked = await write(
      "alpha.localhost",
      "/api/organization/music/bulk-delete",
      cookie,
      { pieceIds: [parent.id] },
    );
    expect(movementBlocked).toMatchObject({ status: 409 });
    await expect(movementBlocked.json()).resolves.toMatchObject({
      code: "music_piece_has_movements",
    });
    // Bulk with parent + unrelated standalone also blocked when parent has external child
    const bulkMovementBlocked = await write(
      "alpha.localhost",
      "/api/organization/music/bulk-delete",
      cookie,
      { pieceIds: [parent.id, standaloneA.id] },
    );
    expect(bulkMovementBlocked).toMatchObject({ status: 409 });
    await expect(bulkMovementBlocked.json()).resolves.toMatchObject({
      code: "music_piece_has_movements",
    });
    expect(await countPieces()).toBe(5);

    // Success: partial-batch - parent and its movement together without unlink (remainingChildren 0)
    const coDelete = await write("alpha.localhost", "/api/organization/music/bulk-delete", cookie, {
      pieceIds: [parent.id, movement.id],
    });
    expect(coDelete).toMatchObject({ status: 200 });
    const coDeleted = organizationMusicBulkDeleteResponseSchema.parse(await coDelete.json());
    expect(coDeleted.deletedIds.toSorted()).toEqual([parent.id, movement.id].toSorted());
    expect(coDeleted.requestId).toBeDefined();
    const afterCoDelete = organizationMusicPiecesResponseSchema.parse(
      await (
        await exports.default.fetch(api("alpha.localhost", "/api/organization/music", cookie))
      ).json(),
    );
    expect(afterCoDelete.pieces.map(({ id }) => id)).not.toEqual(
      expect.arrayContaining([parent.id, movement.id]),
    );
    expect(afterCoDelete.pieces.map(({ id }) => id).toSorted()).toEqual(
      [standaloneA.id, standaloneB.id, referenced.id].toSorted(),
    );

    // Recreate parent+movement for unlink test
    const parent2 = organizationMusicPieceResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/music", cookie, {
          title: "Bulk Parent 2",
        })
      ).json(),
    );
    const movement2 = organizationMusicPieceResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/music", cookie, {
          parentId: parent2.id,
          title: "Bulk Movement 2",
        })
      ).json(),
    );

    // Success: unlinkChildren true orphans movement
    const unlink = await write("alpha.localhost", "/api/organization/music/bulk-delete", cookie, {
      pieceIds: [parent2.id],
      unlinkChildren: true,
    });
    expect(unlink).toMatchObject({ status: 200 });
    const unlinkBody = organizationMusicBulkDeleteResponseSchema.parse(await unlink.json());
    expect(unlinkBody.deletedIds).toEqual([parent2.id]);
    const afterUnlink = organizationMusicPiecesResponseSchema.parse(
      await (
        await exports.default.fetch(api("alpha.localhost", "/api/organization/music", cookie))
      ).json(),
    );
    expect(afterUnlink.pieces.find(({ id }) => id === movement2.id)).toMatchObject({
      parentId: null,
    });

    // Success: bulk delete multiple standalones
    const bulkStandalone = await write(
      "alpha.localhost",
      "/api/organization/music/bulk-delete",
      cookie,
      { pieceIds: [standaloneA.id, standaloneB.id] },
    );
    expect(bulkStandalone).toMatchObject({ status: 200 });
    const bulkStandaloneBody = organizationMusicBulkDeleteResponseSchema.parse(
      await bulkStandalone.json(),
    );
    expect(bulkStandaloneBody.deletedIds.toSorted()).toEqual(
      [standaloneA.id, standaloneB.id].toSorted(),
    );
    const afterBulk = organizationMusicPiecesResponseSchema.parse(
      await (
        await exports.default.fetch(api("alpha.localhost", "/api/organization/music", cookie))
      ).json(),
    );
    expect(afterBulk.pieces.map(({ id }) => id).toSorted()).toEqual(
      [referenced.id, movement2.id].toSorted(),
    );

    // Audit: each deleted piece has music.piece.deleted with bulk summary
    const deletedAudits = await runInDurableObject<
      OrganizationStore,
      readonly { action: string; changeSummary: string; targetId: string }[]
    >(stores.get(stores.idFromName("organization-alpha")), (_instance, state) =>
      state.storage.sql
        .exec<{
          readonly action: string;
          readonly changeSummary: string;
          readonly targetId: string;
        }>(
          "SELECT action, change_summary AS changeSummary, target_id AS targetId FROM audit_events WHERE action = 'music.piece.deleted' ORDER BY target_id",
        )
        .toArray(),
    );
    const bulkDeletedIds = new Set([
      parent.id,
      movement.id,
      parent2.id,
      standaloneA.id,
      standaloneB.id,
    ]);
    for (const { targetId, changeSummary } of deletedAudits.filter(({ targetId }) =>
      bulkDeletedIds.has(targetId),
    )) {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- audit summary JSON shape is narrow and validated by expectations below
      const summary = JSON.parse(changeSummary) as { bulk?: boolean; title?: string };
      expect(summary.bulk).toBe(true);
      expect(typeof summary.title).toBe("string");
      expect(targetId).toBeDefined();
    }
    expect(deletedAudits.filter(({ targetId }) => bulkDeletedIds.has(targetId))).toHaveLength(5);

    // Tenant isolation: bravo piece still exists and alpha's referenced/movement2 remain
    const bravoAfter = organizationMusicPiecesResponseSchema.parse(
      await (
        await exports.default.fetch(api("bravo.localhost", "/api/organization/music", cookie))
      ).json(),
    );
    expect(bravoAfter.pieces.map(({ id }) => id)).toEqual([bravoPiece.id]);
    expect(afterBulk.pieces.find(({ id }) => id === referenced.id)).toBeDefined();
  });

  it("aggregates movement performance history onto parent pieces without leaking across siblings", async () => {
    const cookie = await signIn();
    const venueId = await createVenue(cookie);
    const parent = organizationMusicPieceResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/music", cookie, {
          title: "Requiem",
        })
      ).json(),
    );
    const movement1 = organizationMusicPieceResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/music", cookie, {
          parentId: parent.id,
          title: "Introit",
        })
      ).json(),
    );
    const movement2 = organizationMusicPieceResponseSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/music", cookie, {
          parentId: parent.id,
          title: "Kyrie",
        })
      ).json(),
    );
    const eventDate = new Date(Date.now() + 86_400_000).toISOString();
    const event = organizationEventSchema.parse(
      await (
        await write("alpha.localhost", "/api/organization/events", cookie, {
          setList: [{ id: "set-mvt-1", pieceId: movement1.id, title: movement1.title }],
          startsAt: eventDate,
          title: "Autumn Concert",
          type: "Performance",
          rsvpDeadlineDate: "2030-01-01",
          venueId,
        })
      ).json(),
    );

    const list = organizationMusicPiecesResponseSchema.parse(
      await (
        await exports.default.fetch(api("alpha.localhost", "/api/organization/music", cookie))
      ).json(),
    );
    expect(list.pieces.find(({ id }) => id === parent.id)).toMatchObject({
      lastPerformedAt: event.startsAt,
      performanceCount: 1,
    });
    expect(list.pieces.find(({ id }) => id === movement1.id)).toMatchObject({
      lastPerformedAt: event.startsAt,
      performanceCount: 1,
    });
    expect(list.pieces.find(({ id }) => id === movement2.id)).toMatchObject({
      lastPerformedAt: null,
      performanceCount: 0,
    });

    const updatedParent = organizationMusicPieceResponseSchema.parse(
      await (
        await write(
          "alpha.localhost",
          `/api/organization/music/${parent.id}`,
          cookie,
          { ...requestFrom(parent), notes: "Updated notes" },
          "PUT",
        )
      ).json(),
    );
    expect(updatedParent).toMatchObject({
      lastPerformedAt: event.startsAt,
      performanceCount: 1,
    });
  });
});
