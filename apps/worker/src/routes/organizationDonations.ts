import {
  donationPublicationCloseMutationSchema,
  donationPublicationMutationSchema,
  donationInclusionMutationSchema,
  recognitionListingsCombineMutationSchema,
  recognitionListingsIncludeMutationSchema,
  recognitionListingSplitMutationSchema,
  recognitionListingStatusSchema,
  recognitionListingUpdateMutationSchema,
} from "@choir/contracts";
import { organizationStoreStub } from "../organization/rpc/client";
import {
  donationAttachArtworkRequestSchema,
  donationThankYouBulkSendRequestSchema,
  donationThankYouEmailSendRequestSchema,
  donationThankYouPreviewRequestSchema,
  donationThankYouUpdateRequestSchema,
  manualDonationCreateRequestSchema,
  type ProblemDetails,
} from "@choir/contracts";
import { z } from "zod";
import { resolveActiveCustomPublicOrigin } from "../tenancy/resolveOrganization";
import {
  attachOrganizationDonationArtwork,
  DonationError,
  listOrganizationDonations,
  readOrganizationDonationById,
  readOrganizationDonationCsv,
  recordManualOrganizationDonation,
  updateOrganizationDonationThankYou,
} from "../organization/organizationDonations";
import { issueSignedLink } from "../security/signedLinks";

import type { Hono } from "hono";

import type { WorkerHonoEnvironment } from "./helpers";

import { authorizeCalendarRoute } from "./helpers";
import { isActiveFinancialAlertRecipient } from "./helpers/financialAlertAccess";

export function registerRoutes(router: Hono<WorkerHonoEnvironment>): void {
  router.get("/api/organization/donation-publications", async (context) => {
    const auth = await authorizeCalendarRoute(context, true);
    if (!auth.ok)
      return context.json({ ...auth, requestId: context.get("requestId") }, auth.status);
    const cursor = z.uuid().optional().safeParse(context.req.query("cursor"));
    if (!cursor.success)
      return context.json(
        {
          code: "validation_failed",
          message: "Invalid publication request.",
          requestId: context.get("requestId"),
        },
        400,
      );
    return publicationResponse(
      organizationStoreStub(context.env, auth.organizationId).listDonationPublications({
        organizationId: auth.organizationId,
        before: cursor.data,
      }),
      context.get("requestId"),
    );
  });
  router.put("/api/organization/donation-publications", async (context) => {
    const auth = await authorizeCalendarRoute(context, true);
    if (!auth.ok)
      return context.json({ ...auth, requestId: context.get("requestId") }, auth.status);
    const parsed = donationPublicationMutationSchema.safeParse(
      await context.req.json().catch(() => null),
    );
    if (!parsed.success)
      return context.json(
        {
          code: "validation_failed",
          message: "Invalid publication request.",
          requestId: context.get("requestId"),
        },
        400,
      );
    return publicationResponse(
      organizationStoreStub(context.env, auth.organizationId).saveDonationPublication({
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        mutation: parsed.data,
      }),
      context.get("requestId"),
    );
  });
  router.get("/api/organization/donation-publication-review", async (context) => {
    const auth = await authorizeCalendarRoute(context, true);
    if (!auth.ok)
      return context.json({ ...auth, requestId: context.get("requestId") }, auth.status);
    const parsed = z
      .object({
        cursor: z.uuid().optional(),
        publicationId: z.uuid().optional(),
        filter: z.enum(["all", "review", "late_gift", "late_artwork"]).optional(),
      })
      .safeParse(context.req.query());
    if (!parsed.success)
      return context.json(
        {
          code: "validation_failed",
          message: "Invalid publication request.",
          requestId: context.get("requestId"),
        },
        400,
      );
    return publicationResponse(
      organizationStoreStub(context.env, auth.organizationId).reviewDonationPublications({
        organizationId: auth.organizationId,
        ...parsed.data,
      }),
      context.get("requestId"),
    );
  });
  router.post("/api/organization/donation-publication-inclusion", async (context) => {
    const auth = await authorizeCalendarRoute(context, true);
    if (!auth.ok)
      return context.json({ ...auth, requestId: context.get("requestId") }, auth.status);
    const parsed = donationInclusionMutationSchema.safeParse(
      await context.req.json().catch(() => null),
    );
    if (!parsed.success)
      return context.json(
        {
          code: "validation_failed",
          message: "Invalid publication request.",
          requestId: context.get("requestId"),
        },
        400,
      );
    return publicationResponse(
      organizationStoreStub(context.env, auth.organizationId).setDonationInclusion({
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        mutation: parsed.data,
      }),
      context.get("requestId"),
    );
  });
  router.post("/api/organization/donation-publications/close", async (context) => {
    const auth = await authorizeCalendarRoute(context, true);
    if (!auth.ok)
      return context.json({ ...auth, requestId: context.get("requestId") }, auth.status);
    const parsed = donationPublicationCloseMutationSchema.safeParse(
      await context.req.json().catch(() => null),
    );
    if (!parsed.success)
      return context.json(
        {
          code: "validation_failed",
          message: "Invalid publication close request.",
          requestId: context.get("requestId"),
        },
        400,
      );
    return publicationResponse(
      organizationStoreStub(context.env, auth.organizationId).closeDonationPublication({
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        mutation: parsed.data,
      }),
      context.get("requestId"),
    );
  });
  router.get("/api/organization/donation-recognition", async (context) => {
    const auth = await authorizeCalendarRoute(context, true);
    if (!auth.ok)
      return context.json({ ...auth, requestId: context.get("requestId") }, auth.status);
    const parsed = z
      .object({
        status: recognitionListingStatusSchema.optional(),
        publicationId: z.uuid().optional(),
      })
      .safeParse(context.req.query());
    if (!parsed.success)
      return context.json(
        {
          code: "validation_failed",
          message: "Invalid recognition filter.",
          requestId: context.get("requestId"),
        },
        400,
      );
    return publicationResponse(
      organizationStoreStub(context.env, auth.organizationId).listRecognitionListings({
        organizationId: auth.organizationId,
        ...parsed.data,
      }),
      context.get("requestId"),
    );
  });
  router.post("/api/organization/donation-recognition/update", async (context) => {
    const auth = await authorizeCalendarRoute(context, true);
    if (!auth.ok)
      return context.json({ ...auth, requestId: context.get("requestId") }, auth.status);
    const parsed = recognitionListingUpdateMutationSchema.safeParse(
      await context.req.json().catch(() => null),
    );
    if (!parsed.success)
      return context.json(
        {
          code: "validation_failed",
          message: "Invalid recognition update request.",
          requestId: context.get("requestId"),
        },
        400,
      );
    return publicationResponse(
      organizationStoreStub(context.env, auth.organizationId).updateRecognitionListing({
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        mutation: parsed.data,
      }),
      context.get("requestId"),
    );
  });
  router.post("/api/organization/donation-recognition/combine", async (context) => {
    const auth = await authorizeCalendarRoute(context, true);
    if (!auth.ok)
      return context.json({ ...auth, requestId: context.get("requestId") }, auth.status);
    const parsed = recognitionListingsCombineMutationSchema.safeParse(
      await context.req.json().catch(() => null),
    );
    if (!parsed.success)
      return context.json(
        {
          code: "validation_failed",
          message: "Invalid recognition combine request.",
          requestId: context.get("requestId"),
        },
        400,
      );
    return publicationResponse(
      organizationStoreStub(context.env, auth.organizationId).combineRecognitionListings({
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        mutation: parsed.data,
      }),
      context.get("requestId"),
    );
  });
  router.post("/api/organization/donation-recognition/split", async (context) => {
    const auth = await authorizeCalendarRoute(context, true);
    if (!auth.ok)
      return context.json({ ...auth, requestId: context.get("requestId") }, auth.status);
    const parsed = recognitionListingSplitMutationSchema.safeParse(
      await context.req.json().catch(() => null),
    );
    if (!parsed.success)
      return context.json(
        {
          code: "validation_failed",
          message: "Invalid recognition split request.",
          requestId: context.get("requestId"),
        },
        400,
      );
    return publicationResponse(
      organizationStoreStub(context.env, auth.organizationId).splitRecognitionListing({
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        mutation: parsed.data,
      }),
      context.get("requestId"),
    );
  });
  router.post("/api/organization/donation-recognition/include", async (context) => {
    const auth = await authorizeCalendarRoute(context, true);
    if (!auth.ok)
      return context.json({ ...auth, requestId: context.get("requestId") }, auth.status);
    const parsed = recognitionListingsIncludeMutationSchema.safeParse(
      await context.req.json().catch(() => null),
    );
    if (!parsed.success)
      return context.json(
        {
          code: "validation_failed",
          message: "Invalid recognition inclusion request.",
          requestId: context.get("requestId"),
        },
        400,
      );
    return publicationResponse(
      organizationStoreStub(context.env, auth.organizationId).markRecognitionListingsIncluded({
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        mutation: parsed.data,
      }),
      context.get("requestId"),
    );
  });

  router.get("/api/organization/donations", async (context) => {
    const authorization = await authorizeCalendarRoute(context, false, "treasurer");
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    try {
      const donations = await listOrganizationDonations(context.env, authorization.organizationId);
      return context.json({ donations, requestId: context.get("requestId") });
    } catch {
      return context.json(
        {
          code: "service_unavailable",
          message: "Donations are temporarily unavailable.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        503,
      );
    }
  });

  router.get("/api/organization/donations/export.csv", async (context) => {
    const authorization = await authorizeCalendarRoute(context, false, "member_or_treasurer");
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    if (authorization.role === "member" && !authorization.treasurer) {
      try {
        if (!(await isActiveFinancialAlertRecipient(context, authorization))) {
          return context.json(
            {
              code: "forbidden",
              message:
                "Only donation managers and active financial alert recipients may download donation lists.",
              requestId: context.get("requestId"),
            } satisfies ProblemDetails,
            403,
          );
        }
      } catch {
        return context.json(
          {
            code: "donation_export_unavailable",
            message: "The donation list is temporarily unavailable.",
            requestId: context.get("requestId"),
          } satisfies ProblemDetails,
          503,
        );
      }
    }
    try {
      const csv = await readOrganizationDonationCsv(context.env, authorization.organizationId);
      context.header("content-disposition", `attachment; filename="${csv.filename}"`);
      context.header("content-type", "text/csv; charset=utf-8");
      return context.body(csv.content);
    } catch (error: unknown) {
      return context.json(
        {
          code: error instanceof DonationError ? error.code : "donation_export_unavailable",
          message:
            error instanceof DonationError
              ? error.message
              : "The donation list is temporarily unavailable.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        error instanceof DonationError && error.status === 404 ? 404 : 503,
      );
    }
  });

  router.post("/api/organization/donations/manual", async (context) => {
    const authorization = await authorizeCalendarRoute(context, false, "treasurer");
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const body: unknown = await context.req.json().catch(() => null);
    const parsed = manualDonationCreateRequestSchema.safeParse(body);
    if (!parsed.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "Invalid manual donation payload.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const donation = await recordManualOrganizationDonation(
        context.env,
        {
          actorUserId: authorization.userId,
          organizationId: authorization.organizationId,
          organizationOrigin: new URL(context.req.url).origin,
          requestId: context.get("requestId"),
        },
        parsed.data,
      );
      return context.json({ donation, requestId: context.get("requestId") }, 201);
    } catch (error: unknown) {
      return context.json(
        {
          code: error instanceof DonationError ? error.code : "manual_donation_failed",
          message:
            error instanceof DonationError
              ? error.message
              : "The manual donation could not be recorded.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        error instanceof DonationError && error.status === 400
          ? 400
          : error instanceof DonationError && error.status === 404
            ? 404
            : error instanceof DonationError && error.status === 409
              ? 409
              : 503,
      );
    }
  });

  router.post("/api/organization/donations/thank-you", async (context) => {
    const authorization = await authorizeCalendarRoute(context, false, "treasurer");
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const body: unknown = await context.req.json().catch(() => null);
    const parsed = donationThankYouUpdateRequestSchema.safeParse(body);
    if (!parsed.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "Invalid thank-you update payload.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const donation = await updateOrganizationDonationThankYou(
        context.env,
        {
          actorUserId: authorization.userId,
          organizationId: authorization.organizationId,
          requestId: context.get("requestId"),
        },
        parsed.data,
      );
      return context.json({ donation, requestId: context.get("requestId") });
    } catch (error: unknown) {
      return context.json(
        {
          code: error instanceof DonationError ? error.code : "thank_you_update_failed",
          message:
            error instanceof DonationError
              ? error.message
              : "The thank-you letter status could not be updated.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        error instanceof DonationError && error.status === 404
          ? 404
          : error instanceof DonationError && error.status === 409
            ? 409
            : 503,
      );
    }
  });

  router.post("/api/organization/donations/thank-you/preview", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const parsed = donationThankYouPreviewRequestSchema.safeParse(
      await context.req.json().catch(() => null),
    );
    if (!parsed.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "Invalid thank-you email preview request.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    return thankYouEmailResponse(
      organizationStoreStub(context.env, authorization.organizationId).previewDonationThankYouEmail(
        {
          organizationId: authorization.organizationId,
          payload: parsed.data,
          requestId: context.get("requestId"),
        },
      ),
      context.get("requestId"),
    );
  });

  router.post("/api/organization/donations/thank-you/email", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const parsed = donationThankYouEmailSendRequestSchema.safeParse(
      await context.req.json().catch(() => null),
    );
    if (!parsed.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "Invalid thank-you email send request.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    return thankYouEmailResponse(
      organizationStoreStub(context.env, authorization.organizationId).sendDonationThankYouEmail({
        actorUserId: authorization.userId,
        organizationId: authorization.organizationId,
        payload: parsed.data,
        requestId: context.get("requestId"),
      }),
      context.get("requestId"),
    );
  });

  router.post("/api/organization/donations/thank-you/bulk-email", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const parsed = donationThankYouBulkSendRequestSchema.safeParse(
      await context.req.json().catch(() => null),
    );
    if (!parsed.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "Select between 1 and 200 donations to send thank-you emails.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    return thankYouEmailResponse(
      organizationStoreStub(
        context.env,
        authorization.organizationId,
      ).sendBulkDonationThankYouEmails({
        actorUserId: authorization.userId,
        organizationId: authorization.organizationId,
        payload: parsed.data,
        requestId: context.get("requestId"),
      }),
      context.get("requestId"),
    );
  });

  router.post("/api/organization/donations/:donationId/sponsor-link", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const donationId = context.req.param("donationId");
    if (!donationId || !z.uuid().safeParse(donationId).success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid donation ID is required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    let donation;
    try {
      donation = await readOrganizationDonationById(
        context.env,
        authorization.organizationId,
        donationId,
      );
    } catch (error: unknown) {
      if (error instanceof DonationError) {
        const status =
          error.status === 400 || error.status === 404 || error.status === 409 ? error.status : 503;
        return context.json(
          {
            code: error.code,
            message: error.message,
            requestId: context.get("requestId"),
          } satisfies ProblemDetails,
          status,
        );
      }
      return context.json(
        {
          code: "service_unavailable",
          message: "Donation information is temporarily unavailable.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        503,
      );
    }
    if (!donation) {
      return context.json(
        {
          code: "donation_not_found",
          message: "Donation not found.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        404,
      );
    }
    if (!donation.includesProgramAd) {
      return context.json(
        {
          code: "donation_not_eligible_for_ad",
          message: "This donation does not include a program advertisement.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    const issuedAt = Math.floor(Date.now() / 1000);
    const token = await issueSignedLink(context.env.SIGNED_LINK_SECRET, {
      algorithm: "HS256",
      expiresAt: issuedAt + 30 * 24 * 60 * 60,
      issuedAt,
      nonce: crypto.randomUUID(),
      organizationId: authorization.organizationId,
      purpose: "donation_sponsor_artwork",
      resourceId: donation.id,
      version: 1,
    });
    const requestUrl = new URL(context.req.url);
    const publicOrigin = await resolveActiveCustomPublicOrigin(
      context.env.CONTROL_DB,
      authorization.organizationId,
    );
    const link = `${publicOrigin ?? requestUrl.origin}/donate/sponsor?token=${encodeURIComponent(token)}`;
    return context.json({
      link,
      requestId: context.get("requestId"),
      token,
    });
  });

  router.post("/api/organization/donations/:donationId/artwork", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const donationId = context.req.param("donationId");
    if (!donationId || !z.uuid().safeParse(donationId).success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid donation ID is required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    const body: unknown = await context.req.json().catch(() => null);
    const parsed = donationAttachArtworkRequestSchema.safeParse(body);
    if (!parsed.success) {
      return context.json(
        {
          code: "validation_failed",
          message: "A valid artworkFileId is required.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        400,
      );
    }
    try {
      const donation = await attachOrganizationDonationArtwork(context.env, {
        actorType: "organization_member",
        actorUserId: authorization.userId,
        donationId,
        fileId: parsed.data.artworkFileId,
        organizationId: authorization.organizationId,
        requestId: context.get("requestId"),
      });
      return context.json({ donation, requestId: context.get("requestId") });
    } catch (error: unknown) {
      return context.json(
        {
          code: error instanceof DonationError ? error.code : "artwork_attach_failed",
          message:
            error instanceof DonationError
              ? error.message
              : "The artwork could not be attached to the donation.",
          requestId: context.get("requestId"),
        } satisfies ProblemDetails,
        error instanceof DonationError && error.status === 404
          ? 404
          : error instanceof DonationError && error.status === 400
            ? 400
            : 503,
      );
    }
  });
}

async function publicationResponse(pending: Promise<Response>, requestId: string) {
  const response = await pending;
  if (response.ok) return response;
  const parsed = z.object({ code: z.string() }).safeParse(await response.json().catch(() => null));
  const code = parsed.success ? parsed.data.code : "publication_operation_failed";
  const messages: Readonly<Record<string, string>> = {
    publication_revision_conflict:
      "Publication details changed. Refresh the saved publication before retrying; your draft has been kept.",
    inclusion_revision_conflict:
      "This inclusion decision changed. Refresh the review list before trying again.",
    paid_donation_required: "Only paid donations can be marked as included in a publication.",
    publication_not_found: "The selected publication could not be found.",
    organization_not_found: "The Organization could not be found.",
  };
  return Response.json(
    {
      code,
      message: messages[code] ?? "The publication operation could not be completed.",
      requestId,
    },
    { status: response.status },
  );
}

async function thankYouEmailResponse(pending: Promise<Response>, requestId: string) {
  const response = await pending;
  if (response.ok) return response;
  const parsed = z.object({ code: z.string() }).safeParse(await response.json().catch(() => null));
  const code = parsed.success ? parsed.data.code : "thank_you_email_failed";
  const messages: Readonly<Record<string, string>> = {
    donation_not_found: "Donation not found.",
    donation_not_paid: "Thank-you emails can only be sent for paid donations.",
    donor_email_missing: "This donor does not have an email address on file.",
    organization_identity_conflict: "The Organization could not be verified.",
  };
  return Response.json(
    {
      code,
      message: messages[code] ?? "The donation thank-you email could not be processed.",
      requestId,
    } satisfies ProblemDetails,
    { status: response.status },
  );
}
