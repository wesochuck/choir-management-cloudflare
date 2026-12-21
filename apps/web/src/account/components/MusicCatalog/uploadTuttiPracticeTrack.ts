import type { OrganizationMusicPiece, OrganizationRosterConfiguration } from "@choir/contracts";
import { AuthApiError } from "../../../api/client";
import { deletePrivateOrganizationFile, uploadPrivateOrganizationFile } from "../../../api/files";
import { updateOrganizationMusicPiece } from "../../../api/music";
import { extractAudioDuration } from "../../audioDuration";
import { learningTrackFileName } from "../../learningTrackFilename";
import { analyzeUploadedTrack } from "../../loudness/client";
import { validateAudioFile } from "./tableUtils";
import { requestFrom } from "./utils";

const fallbackRosterConfiguration: OrganizationRosterConfiguration = {
  attendanceReportWarningThreshold: 1,
  onBreakTimeoutDays: 365,
  onBreakTimeoutEnabled: true,
  performerLabel: "Performer",
  rehearsalAttendanceReportsEnabled: true,
  rsvpEmergencyCancelEnabled: true,
  rsvpExpiryEnabled: true,
  rsvpFollowUpEnabled: true,
  rsvpFollowUpLeadHours: 48,
  sections: [{ code: "all", color: "#000000", name: "All", trackOnly: false }],
  statusAutomationEnabled: true,
  statusAutomationMissThreshold: 3,
  statusAutomationRecoveryEnabled: true,
  voiceParts: [{ fullName: "All", label: "all", sectionCode: "all" }],
};

export interface UploadTuttiPracticeTrackResult {
  readonly message: string;
  readonly piece: OrganizationMusicPiece;
}

export async function uploadTuttiPracticeTrack({
  configuration,
  file,
  piece,
}: {
  readonly configuration?: OrganizationRosterConfiguration | null | undefined;
  readonly file: File;
  readonly piece: OrganizationMusicPiece;
}): Promise<UploadTuttiPracticeTrackResult> {
  const validationError = validateAudioFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  let uploadedFileId: string | null = null;
  try {
    const activeConfig = configuration ?? fallbackRosterConfiguration;
    const uploaded = await uploadPrivateOrganizationFile(
      file,
      learningTrackFileName(piece.title, "tutti", activeConfig),
    );
    uploadedFileId = uploaded.id;

    let detectedDurationSeconds: number | null = null;
    try {
      detectedDurationSeconds = await Promise.race([
        extractAudioDuration(file),
        new Promise<null>((resolve) => {
          setTimeout(() => {
            resolve(null);
          }, 1500);
        }),
      ]);
    } catch {
      // Duration detection is best-effort.
    }

    const previousTuttiFileId = piece.trackFileIds.tutti;
    const saved = await updateOrganizationMusicPiece(piece.id, {
      ...requestFrom(piece),
      durationSeconds:
        piece.durationSeconds ??
        (detectedDurationSeconds ? Math.round(detectedDurationSeconds) : null),
      trackFileIds: {
        ...piece.trackFileIds,
        tutti: uploaded.id,
      },
    });

    if (previousTuttiFileId && previousTuttiFileId !== uploaded.id) {
      void deletePrivateOrganizationFile(previousTuttiFileId).catch(() => undefined);
    }

    analyzeUploadedTrack(uploaded.id, file);
    return {
      message: `Tutti practice track attached for “${piece.title}”.`,
      piece: saved,
    };
  } catch (caught: unknown) {
    if (uploadedFileId) {
      void deletePrivateOrganizationFile(uploadedFileId).catch(() => undefined);
    }
    const message =
      caught instanceof AuthApiError
        ? caught.message
        : caught instanceof Error
          ? caught.message
          : "The Tutti practice track could not be uploaded.";
    throw new Error(message, { cause: caught });
  }
}
