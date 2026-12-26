import { musicTrackImportMatchRequestSchema } from "@choir/contracts";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { createPartReviewBatches, parseDomainGroups } from "./batches";

const batchInputSchema = z.object({
  questions: z.record(z.string(), z.object({ instructions: z.string() })),
  state: z.object({
    groups: z.record(
      z.string(),
      z.object({
        file: z.object({
          clientFileId: z.string(),
          fileName: z.string(),
        }),
      }),
    ),
  }),
});

describe("createPartReviewBatches", () => {
  it("preserves per-file metadata under distinct group keys when multiple files in one group need review", () => {
    const request = musicTrackImportMatchRequestSchema.parse({
      candidates: [{ pieceId: "11111111-1111-4111-8111-111111111111", title: "O Shenandoah" }],
      configuredPartKeys: ["soprano1", "alto1"],
      groups: [
        {
          fileMetadata: [
            {
              clientFileId: "file-a",
              fileName: "Shenandoah_Mystery_1.mp3",
              inferredTitle: "O Shenandoah",
              title: "Mystery Track 1",
            },
            {
              clientFileId: "file-b",
              fileName: "Shenandoah_Mystery_2.mp3",
              inferredTitle: "O Shenandoah",
              title: "Mystery Track 2",
            },
          ],
          fileNames: ["Shenandoah_Mystery_1.mp3", "Shenandoah_Mystery_2.mp3"],
          groupId: "group-1",
          inferredTitle: "O Shenandoah",
        },
      ],
      stage: "part_review",
      useAi: true,
    });

    const domainGroups = parseDomainGroups(request.groups);
    const batches = createPartReviewBatches(
      request,
      { alto1: "Alto 1 (alto1)", none: "Uncertain", soprano1: "Soprano 1 (soprano1)" },
      domainGroups,
    );

    expect(batches).toHaveLength(1);
    const batch = batches[0];
    expect(batch).toBeDefined();
    const parsed = batchInputSchema.parse(batch?.input);

    expect(Object.keys(parsed.state.groups)).toEqual(["g0_f0", "g0_f1"]);
    expect(parsed.state.groups.g0_f0?.file).toMatchObject({
      clientFileId: "file-a",
      fileName: "Shenandoah_Mystery_1.mp3",
    });
    expect(parsed.state.groups.g0_f1?.file).toMatchObject({
      clientFileId: "file-b",
      fileName: "Shenandoah_Mystery_2.mp3",
    });
    expect(parsed.questions.f_0_0?.instructions).toContain("in g0_f0");
    expect(parsed.questions.f_0_1?.instructions).toContain("in g0_f1");
  });
});
