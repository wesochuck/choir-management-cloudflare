import { activeRosterInviteSummarySchema, loudnessByFileIdSchema } from "@choir/contracts";
import { practiceShareCodePattern, practiceSharePathSlug } from "@choir/domain";
import {
  communicationUnsubscribeRequestSchema,
  publicAuditionInquiryRequestSchema,
  publicAuditionSubmitRequestSchema,
  publicAuditionSettingsSchema,
  type ProblemDetails,
} from "@choir/contracts";
import { z } from "zod";
import { validateStartupConfig } from "../env";
import { findActiveRosterInvite } from "../control/rosterInviteEnrollmentService";
import {
  parseUnsubscribeSubject,
  unsubscribeOrganizationContact,
  unsubscribeOrganizationProfile,
} from "../organization/organizationCommunications";
import { verifySignedLinkScope } from "../security/signedLinks";
import { evaluateEdgeRateLimit } from "../security/edgeRateLimit";
import {
  PrivateFileStorageError,
  privateFileIdSchema,
  readPrivateOrganizationFile,
} from "../storage/privateFiles";
import { resolveOrganization } from "../tenancy/resolveOrganization";
import {
  redeemPracticeShare,
  resolvePlayerDetails,
  resolvePublicPlayerPlaylist,
} from "../organization/organizationPlayerLinks";
import {
  resolveAuditionDetails,
  submitAuditionUpdate,
} from "../organization/organizationAuditions";
import { invokeOrganizationRpc, organizationStoreStub } from "../organization/rpc/client";

import type { Hono } from "hono";

import type { WorkerHonoEnvironment } from "./helpers";

import {
  isErrorResponse,
  privateFileDownloadResponse,
  submitPublicAuditionInquiry,
} from "./helpers";

function isFileInPlayerScope(playerDetails: unknown, targetFileId: string): boolean {
  const mediaScope = z
    .object({
      eventArtworkFileId: z.uuid().nullable().optional(),
      items: z.array(
        z.object({
          trackFileIds: z.record(z.string(), z.string()),
        }),
      ),
    })
    .safeParse(playerDetails);
  if (!mediaScope.success) return false;
  if (mediaScope.data.eventArtworkFileId && targetFileId === mediaScope.data.eventArtworkFileId) {
    return true;
  }
  return mediaScope.data.items.some(({ trackFileIds }) =>
    Object.values(trackFileIds).includes(targetFileId),
  );
}

function rangeNotSatisfiableResponse(error: PrivateFileStorageError): Response {
  const totalSize = typeof error.sizeBytes === "number" ? String(error.sizeBytes) : "*";
  return new Response(null, {
    headers: {
      "accept-ranges": "bytes",
      "content-range": `bytes */${totalSize}`,
    },
    status: 416,
  });
}

export function registerRoutes(router: Hono<WorkerHonoEnvironment>): void {
  router.post("/api/public/player/share", async (context) => {
    validateStartupConfig(context.env);
    const requestId = context.get("requestId");
    const resolved = await resolveOrganization(new URL(context.req.url), context.env);
    const invalidLink = {
      code: "invalid_link",
      message: "This player link is invalid or expired.",
      requestId,
    } satisfies ProblemDetails;
    if (!resolved.ok) return context.json(invalidLink, 404);

    const body = z
      .object({
        code: z.string().length(22).regex(practiceShareCodePattern),
        slug: z
          .string()
          .max(48)
          .refine((slug) => practiceSharePathSlug(`/practice/${slug}`) === slug),
      })
      .safeParse(await context.req.json<unknown>().catch(() => null));
    if (!body.success) {
      return context.json({ ...invalidLink, code: "validation_failed" }, 400);
    }

    const organizationId = resolved.value.organizationId;
    const limit = await evaluateEdgeRateLimit({
      clientIp: context.req.header("cf-connecting-ip"),
      env: context.env,
      limiterName: "PUBLIC_READ_RATE_LIMITER",
      operation: "practice_share",
      organizationId,
      requestId,
    });
    if (limit) return limit;

    const token = await redeemPracticeShare(
      context.env,
      organizationId,
      body.data.slug,
      body.data.code,
    );
    return token ? context.json({ token, requestId }) : context.json(invalidLink, 404);
  });

  router.post("/api/public/player-details", async (context) => {
    validateStartupConfig(context.env);
    const resolved = await resolveOrganization(new URL(context.req.url), context.env);
    if (!resolved.ok) {
      return context.json(
        {
          code: "not_found",
          message: "Player is not available for this hostname.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        404,
      );
    }
    const body = z
      .object({ token: z.string().min(1).max(4_096) })
      .safeParse(await context.req.json<unknown>().catch(() => null));
    if (!body.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid player link is required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    const [details, activeRosterInvite] = await Promise.all([
      resolvePlayerDetails(context.env, resolved.value.organizationId, body.data.token),
      findActiveRosterInvite(context.env, resolved.value.organizationId),
    ]);
    if (isErrorResponse(details)) {
      const status: number = typeof details.status === "number" ? details.status : 404;
      return context.json(
        {
          code: details.code,
          message:
            details.code === "invalid_link"
              ? "This player link is invalid or expired."
              : "Player details not found.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion
        status as Parameters<typeof context.json>[1],
      );
    }
    return context.json({
      ...details,
      activeRosterInvite: activeRosterInvite ?? undefined,
      requestId: context.get("requestId"),
    });
  });

  router.get("/api/public/player/media/:fileId", async (context) => {
    const requestIdValue = context.get("requestId");
    const token = context.req.query("token");
    if (!token) {
      return context.json(
        {
          code: "missing_token",
          message: "A player link is required.",
          requestId: requestIdValue,
        } satisfies ProblemDetails,
        400,
      );
    }
    const resolved = await resolveOrganization(new URL(context.req.url), context.env);
    if (!resolved.ok) {
      return context.json(
        {
          code: "not_found",
          message: "Player is not available for this hostname.",
          requestId: requestIdValue,
        } satisfies ProblemDetails,
        404,
      );
    }
    const fileId = privateFileIdSchema.safeParse(context.req.param("fileId"));
    if (!fileId.success) {
      return context.json(
        {
          code: "file_not_found",
          message: "The requested file was not found.",
          requestId: requestIdValue,
        } satisfies ProblemDetails,
        404,
      );
    }
    const envelope =
      (await verifySignedLinkScope(context.env.SIGNED_LINK_SECRET, token, {
        expectedOrganizationId: resolved.value.organizationId,
        expectedPurpose: "player",
      })) ??
      (await verifySignedLinkScope(context.env.SIGNED_LINK_SECRET, token, {
        expectedOrganizationId: resolved.value.organizationId,
        expectedPurpose: "player_public",
      }));
    if (!envelope?.resourceId) {
      return context.json(
        {
          code: "invalid_link",
          message: "This player link is invalid or expired.",
          requestId: requestIdValue,
        } satisfies ProblemDetails,
        404,
      );
    }
    const playerDetails =
      envelope.purpose === "player_public"
        ? await resolvePublicPlayerPlaylist(context.env, resolved.value.organizationId, token)
        : await resolvePlayerDetails(context.env, resolved.value.organizationId, token);
    if (!isFileInPlayerScope(playerDetails, fileId.data)) {
      return context.json(
        {
          code: "file_not_found",
          message: "The requested file was not found.",
          requestId: requestIdValue,
        } satisfies ProblemDetails,
        404,
      );
    }
    const rangeHeader = context.req.header("range") ?? null;
    try {
      const file = await readPrivateOrganizationFile(
        context.env,
        resolved.value.organizationId,
        fileId.data,
        rangeHeader,
      );
      if (!file) {
        return context.json(
          {
            code: "file_not_found",
            message: "The requested file was not found.",
            requestId: requestIdValue,
          } satisfies ProblemDetails,
          404,
        );
      }
      return privateFileDownloadResponse(file);
    } catch (error: unknown) {
      if (error instanceof PrivateFileStorageError && error.kind === "range_not_satisfiable") {
        return rangeNotSatisfiableResponse(error);
      }
      return context.json(
        {
          code: "file_not_found",
          message: "The requested file was not found.",
          requestId: requestIdValue,
        } satisfies ProblemDetails,
        404,
      );
    }
  });

  router.get("/api/public/audition-settings", async (context) => {
    const requestIdValue = context.get("requestId");
    const resolved = await resolveOrganization(new URL(context.req.url), context.env);
    if (!resolved.ok) {
      return context.json(
        {
          code: "not_found",
          message: "Auditions are not available for this hostname.",
          requestId: requestIdValue,
        } satisfies ProblemDetails,
        404,
      );
    }
    try {
      const url = new URL("https://organization.internal/internal/audition/public-settings");
      url.searchParams.set("organizationId", resolved.value.organizationId);
      const response = await invokeOrganizationRpc(
        organizationStoreStub(context.env, resolved.value.organizationId),
        url,
      );
      const settings = publicAuditionSettingsSchema.safeParse(await response.json());
      if (!response.ok || !settings.success) throw new Error("invalid_settings");
      return context.json({ ...settings.data, requestId: requestIdValue });
    } catch {
      return context.json(
        {
          code: "service_unavailable",
          message: "Audition settings are temporarily unavailable.",
          requestId: requestIdValue,
        } satisfies ProblemDetails,
        503,
      );
    }
  });

  router.post("/api/public/audition-inquiry", async (context) => {
    const requestIdValue = context.get("requestId");
    const resolved = await resolveOrganization(new URL(context.req.url), context.env);
    if (!resolved.ok) {
      return context.json(
        {
          code: "not_found",
          message: "Auditions are not available for this hostname.",
          requestId: requestIdValue,
        } satisfies ProblemDetails,
        404,
      );
    }
    const body = publicAuditionInquiryRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!body.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "Valid name and email are required.",
          requestId: requestIdValue,
        } satisfies ProblemDetails,
        400,
      );
    }
    return submitPublicAuditionInquiry(
      context.env,
      resolved.value.organizationId,
      body.data,
      requestIdValue,
      context.req.header("cf-connecting-ip") ?? "unknown",
    );
  });

  router.post("/api/public/audition-details", async (context) => {
    const requestIdValue = context.get("requestId");
    const resolved = await resolveOrganization(new URL(context.req.url), context.env);
    if (!resolved.ok) {
      return context.json(
        {
          code: "not_found",
          message: "Auditions are not available for this hostname.",
          requestId: requestIdValue,
        } satisfies ProblemDetails,
        404,
      );
    }
    const body = z
      .object({ token: z.string().min(1).max(4_096) })
      .safeParse(await context.req.json<unknown>().catch(() => null));
    if (!body.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid audition link is required.",
          requestId: requestIdValue,
        } satisfies ProblemDetails,
        400,
      );
    }
    const details = await resolveAuditionDetails(
      context.env,
      resolved.value.organizationId,
      body.data.token,
    );
    if (isErrorResponse(details)) {
      return context.json(
        {
          code: "not_found",
          message: "This audition link is invalid or expired.",
          requestId: requestIdValue,
        } satisfies ProblemDetails,
        404,
      );
    }
    return context.json(details);
  });

  router.post("/api/public/audition-submit", async (context) => {
    const requestIdValue = context.get("requestId");
    const resolved = await resolveOrganization(new URL(context.req.url), context.env);
    if (!resolved.ok) {
      return context.json(
        {
          code: "not_found",
          message: "Auditions are not available for this hostname.",
          requestId: requestIdValue,
        } satisfies ProblemDetails,
        404,
      );
    }
    const body = publicAuditionSubmitRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!body.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid audition link is required.",
          requestId: requestIdValue,
        } satisfies ProblemDetails,
        400,
      );
    }
    const result = await submitAuditionUpdate(
      context.env,
      resolved.value.organizationId,
      body.data.token,
      body.data.availabilityNotes,
      body.data.voicePart,
    );
    if (isErrorResponse(result)) {
      if (result.status === 409) {
        return context.json(
          {
            code: "audition_closed",
            message: "This audition can no longer be updated.",
            requestId: requestIdValue,
          } satisfies ProblemDetails,
          409,
        );
      }
      return context.json(
        {
          code: "not_found",
          message: "This audition link is invalid or expired.",
          requestId: requestIdValue,
        } satisfies ProblemDetails,
        404,
      );
    }
    return context.json(result);
  });

  router.post("/api/public/unsubscribe", async (context) => {
    const requestIdValue = context.get("requestId");
    const body = communicationUnsubscribeRequestSchema.safeParse(
      await context.req.json<unknown>().catch(() => null),
    );
    if (!body.success)
      return context.json(
        {
          code: "invalid_unsubscribe_link",
          message: "This unsubscribe link is invalid or expired.",
          requestId: requestIdValue,
        } satisfies ProblemDetails,
        400,
      );
    const resolved = await resolveOrganization(new URL(context.req.url), context.env);
    if (!resolved.ok)
      return context.json(
        {
          code: "not_found",
          message: "This unsubscribe link is invalid or expired.",
          requestId: requestIdValue,
        } satisfies ProblemDetails,
        404,
      );
    const envelope = await verifySignedLinkScope(context.env.SIGNED_LINK_SECRET, body.data.token, {
      expectedOrganizationId: resolved.value.organizationId,
      expectedPurpose: "unsubscribe",
    });
    if (envelope?.revocation !== "email-v1") {
      return context.json(
        {
          code: "invalid_unsubscribe_link",
          message: "This unsubscribe link is invalid or expired.",
          requestId: requestIdValue,
        } satisfies ProblemDetails,
        400,
      );
    }
    const subject = parseUnsubscribeSubject(envelope);
    const subjectId =
      subject?.kind === "profile"
        ? z.uuid().safeParse(subject.profileId)
        : subject?.kind === "contact"
          ? z.uuid().safeParse(subject.contactId)
          : null;
    if (!subject || !subjectId?.success) {
      return context.json(
        {
          code: "invalid_unsubscribe_link",
          message: "This unsubscribe link is invalid or expired.",
          requestId: requestIdValue,
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      if (subject.kind === "contact") {
        await unsubscribeOrganizationContact(
          context.env,
          resolved.value.organizationId,
          subjectId.data,
          requestIdValue,
        );
      } else {
        await unsubscribeOrganizationProfile(
          context.env,
          resolved.value.organizationId,
          subjectId.data,
          requestIdValue,
        );
      }
      return context.json({ requestId: requestIdValue, success: true as const });
    } catch {
      return context.json(
        {
          code: "not_found",
          message: "This unsubscribe link is invalid or expired.",
          requestId: requestIdValue,
        } satisfies ProblemDetails,
        404,
      );
    }
  });

  router.get("/api/public/player/playlist", async (context) => {
    validateStartupConfig(context.env);
    const resolved = await resolveOrganization(new URL(context.req.url), context.env);
    const token = context.req.query("token") ?? "";
    if (!resolved.ok || token.length === 0 || token.length > 4_096) {
      return context.json(
        {
          code: "invalid_link",
          message: "This player link is invalid or expired.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        404,
      );
    }
    const [details, activeRosterInvite] = await Promise.all([
      resolvePublicPlayerPlaylist(context.env, resolved.value.organizationId, token),
      findActiveRosterInvite(context.env, resolved.value.organizationId),
    ]);
    if (isErrorResponse(details)) {
      return context.json(
        {
          code: details.code,
          message: "This player link is invalid or expired.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        404,
      );
    }
    const playlist = z
      .object({
        loudnessByFileId: loudnessByFileIdSchema.optional(),
        eventArtworkFileId: z.uuid().nullable().optional(),
        eventId: z.uuid(),
        eventStartsAt: z.string().min(1),
        eventTitle: z.string().min(1).max(500),
        items: z.array(z.record(z.string(), z.unknown())).max(500),
        organizationName: z.string().trim().min(1).max(120),
        performerLabel: z.string().trim().min(1).max(50).default("Performer"),
        timezone: z.string().min(1).max(100).optional(),
        trackLabels: z.record(z.string().min(1).max(100), z.string().min(1).max(100)).optional(),
        activeRosterInvite: activeRosterInviteSummarySchema.nullable().optional(),
      })
      .safeParse({ ...details, activeRosterInvite });
    if (!playlist.success) {
      return context.json(
        {
          code: "player_playlist_unavailable",
          message: "Practice tracks are temporarily unavailable.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        503,
      );
    }
    return context.json({
      activeRosterInvite: playlist.data.activeRosterInvite ?? undefined,
      loudnessByFileId: playlist.data.loudnessByFileId,
      allPieces: playlist.data.items,
      event: {
        artworkFileId: playlist.data.eventArtworkFileId ?? null,
        date: playlist.data.eventStartsAt,
        id: playlist.data.eventId,
        title: playlist.data.eventTitle,
      },
      organizationName: playlist.data.organizationName,
      pieces: playlist.data.items,
      performerLabel: playlist.data.performerLabel,
      requestId: context.get("requestId"),
      setList: playlist.data.items,
      timezone: playlist.data.timezone,
      trackLabels: playlist.data.trackLabels ?? {},
      voiceParts: [],
    });
  });
}
