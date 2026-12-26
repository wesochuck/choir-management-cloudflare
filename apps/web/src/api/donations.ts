import { z } from "zod";
import type {
  donationPublicationCloseMutationSchema,
  donationPublicationMutationSchema,
  donationInclusionMutationSchema,
  recognitionListingsCombineMutationSchema,
  recognitionListingsIncludeMutationSchema,
  recognitionListingSplitMutationSchema,
  recognitionListingUpdateMutationSchema,
  RecognitionListingStatus,
} from "@choir/contracts";
import {
  donationPublicationsResponseSchema,
  donationPublicationReviewResponseSchema,
  recognitionListingsResponseSchema,
} from "@choir/contracts";
import {
  donationRecordSchema,
  donationRecordsResponseSchema,
  donationResponseSchema,
  donationSettingsResponseSchema,
  donationSponsorLinkResponseSchema,
  donationThankYouBulkSendResponseSchema,
  donationThankYouPreviewResponseSchema,
  patronRecordsResponseSchema,
  type DonationRecord,
  type DonationSettings,
  type DonationSponsorLinkResponse,
  type DonationThankYouBulkSendRequest,
  type DonationThankYouBulkSendResponse,
  type DonationThankYouEmailSendRequest,
  type DonationThankYouPreviewRequest,
  type DonationThankYouPreviewResponse,
  type DonationThankYouUpdateRequest,
  type ManualDonationCreateRequest,
  type PatronRecord,
} from "@choir/contracts";

import { requestJson } from "./client";

export async function refundOrganizationDonation(donationId: string): Promise<DonationRecord> {
  return requestJson(
    `/api/organization/donations/${encodeURIComponent(donationId)}/refund`,
    donationRecordSchema,
    { method: "POST" },
  );
}

export async function listOrganizationDonations(
  signal?: AbortSignal,
): Promise<readonly DonationRecord[]> {
  const result = await requestJson("/api/organization/donations", donationRecordsResponseSchema, {
    signal: signal ?? null,
  });
  return result.donations;
}

export async function listOrganizationPatrons(
  signal?: AbortSignal,
): Promise<readonly PatronRecord[]> {
  const result = await requestJson("/api/organization/patrons", patronRecordsResponseSchema, {
    signal: signal ?? null,
  });
  return result.patrons;
}

export async function createManualOrganizationDonation(
  donation: ManualDonationCreateRequest,
): Promise<DonationRecord> {
  const result = await requestJson("/api/organization/donations/manual", donationResponseSchema, {
    body: JSON.stringify(donation),
    method: "POST",
  });
  return result.donation;
}

export async function updateOrganizationDonationThankYou(
  payload: DonationThankYouUpdateRequest,
): Promise<DonationRecord> {
  const result = await requestJson(
    "/api/organization/donations/thank-you",
    donationResponseSchema,
    {
      body: JSON.stringify(payload),
      method: "POST",
    },
  );
  return result.donation;
}

export async function previewOrganizationDonationThankYouEmail(
  payload: DonationThankYouPreviewRequest,
  signal?: AbortSignal,
): Promise<DonationThankYouPreviewResponse> {
  return requestJson(
    "/api/organization/donations/thank-you/preview",
    donationThankYouPreviewResponseSchema,
    {
      body: JSON.stringify(payload),
      method: "POST",
      signal: signal ?? null,
    },
  );
}

export async function sendOrganizationDonationThankYouEmail(
  payload: DonationThankYouEmailSendRequest,
): Promise<DonationRecord> {
  const result = await requestJson(
    "/api/organization/donations/thank-you/email",
    donationResponseSchema,
    {
      body: JSON.stringify(payload),
      method: "POST",
    },
  );
  return result.donation;
}

export async function sendBulkOrganizationDonationThankYouEmails(
  payload: DonationThankYouBulkSendRequest,
): Promise<DonationThankYouBulkSendResponse> {
  return requestJson(
    "/api/organization/donations/thank-you/bulk-email",
    donationThankYouBulkSendResponseSchema,
    {
      body: JSON.stringify(payload),
      method: "POST",
    },
  );
}

export async function getOrganizationDonationSettings(
  signal?: AbortSignal,
): Promise<DonationSettings> {
  return requestJson("/api/organization/donation-settings", donationSettingsResponseSchema, {
    signal: signal ?? null,
  });
}

export async function updateOrganizationDonationSettings(
  settings: DonationSettings,
): Promise<DonationSettings> {
  return requestJson("/api/organization/donation-settings", donationSettingsResponseSchema, {
    body: JSON.stringify(settings),
    method: "PUT",
  });
}

export async function getDonationSponsorLink(
  donationId: string,
): Promise<DonationSponsorLinkResponse> {
  return requestJson(
    `/api/organization/donations/${encodeURIComponent(donationId)}/sponsor-link`,
    donationSponsorLinkResponseSchema,
    { method: "POST" },
  );
}

export async function attachDonationArtwork(
  donationId: string,
  artworkFileId: string,
): Promise<DonationRecord> {
  const result = await requestJson(
    `/api/organization/donations/${encodeURIComponent(donationId)}/artwork`,
    donationResponseSchema,
    {
      body: JSON.stringify({ artworkFileId }),
      method: "POST",
    },
  );
  return result.donation;
}

export async function listDonationPublications(cursor?: string) {
  return requestJson(
    "/api/organization/donation-publications" +
      (cursor ? "?cursor=" + encodeURIComponent(cursor) : ""),
    donationPublicationsResponseSchema,
  );
}
export async function saveDonationPublication(
  mutation: z.infer<typeof donationPublicationMutationSchema>,
) {
  return requestJson(
    "/api/organization/donation-publications",
    donationPublicationsResponseSchema,
    { method: "PUT", body: JSON.stringify(mutation) },
  );
}
export async function reviewDonationPublications(parameters: {
  cursor?: string;
  publicationId?: string;
  filter?: string;
}) {
  const query = new URLSearchParams();
  if (parameters.cursor) query.set("cursor", parameters.cursor);
  if (parameters.publicationId) query.set("publicationId", parameters.publicationId);
  if (parameters.filter) query.set("filter", parameters.filter);
  const qs = query.toString();
  return requestJson(
    `/api/organization/donation-publication-review${qs ? `?${qs}` : ""}`,
    donationPublicationReviewResponseSchema,
  );
}
export async function setDonationInclusion(
  mutation: z.infer<typeof donationInclusionMutationSchema>,
) {
  return requestJson(
    "/api/organization/donation-publication-inclusion",
    z.object({ success: z.boolean() }),
    { method: "POST", body: JSON.stringify(mutation) },
  );
}

export async function closeDonationPublication(
  mutation: z.infer<typeof donationPublicationCloseMutationSchema>,
) {
  return requestJson(
    "/api/organization/donation-publications/close",
    z.object({ success: z.boolean() }),
    { method: "POST", body: JSON.stringify(mutation) },
  );
}

export async function listRecognitionListings(parameters: {
  status?: RecognitionListingStatus;
  publicationId?: string;
}) {
  const query = new URLSearchParams();
  if (parameters.status) query.set("status", parameters.status);
  if (parameters.publicationId) query.set("publicationId", parameters.publicationId);
  const qs = query.toString();
  return requestJson(
    `/api/organization/donation-recognition${qs ? `?${qs}` : ""}`,
    recognitionListingsResponseSchema,
  );
}

export async function updateRecognitionListing(
  mutation: z.infer<typeof recognitionListingUpdateMutationSchema>,
) {
  return requestJson(
    "/api/organization/donation-recognition/update",
    z.object({ success: z.boolean() }),
    { method: "POST", body: JSON.stringify(mutation) },
  );
}

export async function combineRecognitionListings(
  mutation: z.infer<typeof recognitionListingsCombineMutationSchema>,
) {
  return requestJson(
    "/api/organization/donation-recognition/combine",
    z.object({ success: z.boolean(), listingId: z.uuid().optional() }),
    { method: "POST", body: JSON.stringify(mutation) },
  );
}

export async function splitRecognitionListing(
  mutation: z.infer<typeof recognitionListingSplitMutationSchema>,
) {
  return requestJson(
    "/api/organization/donation-recognition/split",
    z.object({ success: z.boolean(), newListingId: z.uuid().optional() }),
    { method: "POST", body: JSON.stringify(mutation) },
  );
}

export async function markRecognitionListingsIncluded(
  mutation: z.infer<typeof recognitionListingsIncludeMutationSchema>,
) {
  return requestJson(
    "/api/organization/donation-recognition/include",
    z.object({ success: z.boolean(), includedCount: z.number().int().nonnegative().optional() }),
    { method: "POST", body: JSON.stringify(mutation) },
  );
}
