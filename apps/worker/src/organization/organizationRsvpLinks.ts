import { issueSignedLink, verifySignedLinkScope } from "../security/signedLinks";
import {
  organizationRsvpSchema,
  type OrganizationRsvp,
  type PublicRsvpSeries,
  type PublicSeriesRsvpRequest,
} from "@choir/contracts";
import type { Env } from "../env";
import type { BatchSeriesRsvpResultItem } from "./calendarManagementStore/performanceSeries";
import { invokeOrganizationRpc, organizationStoreStub } from "./rpc/client";

const stub = (env: Pick<Env, "ORGANIZATION_STORE">, organizationId: string) =>
  organizationStoreStub(env, organizationId);

const RSVP_LINK_TTL_SECONDS = 30 * 24 * 60 * 60;

/** Issue the same scoped, no-login token used by the public RSVP page. */
export function issueRsvpToken(
  env: Pick<Env, "SIGNED_LINK_SECRET">,
  organizationId: string,
  eventId: string,
  profileId: string,
  issuedAt = Math.floor(Date.now() / 1000),
): Promise<string> {
  return issueSignedLink(env.SIGNED_LINK_SECRET, {
    algorithm: "HS256",
    expiresAt: issuedAt + RSVP_LINK_TTL_SECONDS,
    issuedAt,
    nonce: crypto.randomUUID(),
    organizationId,
    purpose: "rsvp",
    resourceId: eventId,
    subjectId: profileId,
    version: 1,
  });
}

interface EventRsvpDetails {
  readonly callTime: string;
  readonly canEmergencyCancel?: boolean;
  readonly details: string;
  readonly displayName: string;
  readonly durationMinutes: number | null;
  readonly id: string;
  readonly location: string;
  readonly profileId: string;
  readonly rsvp: string;
  readonly rsvpNote: string;
  readonly rsvpSelfServiceOpen: boolean;
  readonly startsAt: string;
  readonly timezone: string;
  readonly title: string;
  readonly type: string;
  readonly venueAddress: string;
  readonly venueName: string;
}

async function readEventRsvp(
  env: Pick<Env, "ORGANIZATION_STORE">,
  organizationId: string,
  eventId: string,
  profileId: string,
): Promise<EventRsvpDetails | null> {
  const url = new URL("https://organization.internal/internal/calendar/event-rsvp");
  url.searchParams.set("organizationId", organizationId);
  url.searchParams.set("eventId", eventId);
  url.searchParams.set("profileId", profileId);
  const response = await invokeOrganizationRpc(stub(env, organizationId), url);
  if (!response.ok) return null;
  return response.json();
}

export async function generateRsvpTokens(
  env: Pick<Env, "ORGANIZATION_STORE" | "SIGNED_LINK_SECRET">,
  organizationId: string,
  eventId: string,
  profileIds: readonly string[],
): Promise<{ readonly tokens: Record<string, string> }> {
  const issuedAt = Math.floor(Date.now() / 1000);
  const signedTokens = await Promise.all(
    profileIds.map(async (profileId) => {
      const token = await issueRsvpToken(env, organizationId, eventId, profileId, issuedAt);
      return [profileId, token] as const;
    }),
  );
  const tokens: Record<string, string> = {};
  for (const [profileId, token] of signedTokens) tokens[profileId] = token;
  return { tokens };
}

export async function resolveRsvpDetails(
  env: Pick<Env, "ORGANIZATION_STORE" | "SIGNED_LINK_SECRET">,
  organizationId: string,
  token: string,
): Promise<
  | {
      readonly canEmergencyCancel: boolean;
      readonly canSubmit: boolean;
      readonly event: {
        readonly callTime: string;
        readonly details: string;
        readonly durationMinutes: number | null;
        readonly id: string;
        readonly location: string;
        readonly startsAt: string;
        readonly timezone: string;
        readonly title: string;
        readonly type: string;
        readonly venueAddress: string;
        readonly venueName: string;
      };
      readonly profileId: string;
      readonly profileName: string;
      readonly rsvp: string;
      readonly rsvpNote: string;
      readonly rsvpSelfServiceOpen: boolean;
      readonly series: PublicRsvpSeries | null;
    }
  | { readonly code: string; readonly status: number }
> {
  const envelope = await verifySignedLinkScope(env.SIGNED_LINK_SECRET, token, {
    expectedOrganizationId: organizationId,
    expectedPurpose: "rsvp",
  });
  if (!envelope?.resourceId || !envelope.subjectId) {
    return { code: "invalid_link", status: 404 };
  }
  const [details, series] = await Promise.all([
    readEventRsvp(env, organizationId, envelope.resourceId, envelope.subjectId),
    stub(env, organizationId).readPublicSeriesRsvpDetails({
      eventId: envelope.resourceId,
      organizationId,
      profileId: envelope.subjectId,
      readAt: new Date().toISOString(),
    }),
  ]);
  if (!details) {
    return { code: "profile_event_rsvp_not_found", status: 404 };
  }
  return {
    canEmergencyCancel: details.canEmergencyCancel ?? false,
    canSubmit: details.rsvpSelfServiceOpen,
    event: {
      callTime: details.callTime,
      details: details.details,
      durationMinutes: details.durationMinutes,
      id: details.id,
      location: details.location,
      startsAt: details.startsAt,
      timezone: details.timezone,
      title: details.title,
      type: details.type,
      venueAddress: details.venueAddress,
      venueName: details.venueName,
    },
    profileId: details.profileId,
    profileName: details.displayName,
    rsvp: details.rsvp,
    rsvpNote: details.rsvpNote,
    rsvpSelfServiceOpen: details.rsvpSelfServiceOpen,
    series,
  };
}

export async function submitQuickRsvp(
  env: Pick<Env, "ORGANIZATION_STORE" | "SIGNED_LINK_SECRET">,
  organizationId: string,
  token: string,
  rsvp: "Yes" | "No" | "Pending",
  rsvpNote: string,
  emergencyCancel = false,
): Promise<
  | { readonly rsvp: OrganizationRsvp; readonly status: number }
  | { readonly code: string; readonly status: number }
> {
  const envelope = await verifySignedLinkScope(env.SIGNED_LINK_SECRET, token, {
    expectedOrganizationId: organizationId,
    expectedPurpose: "rsvp",
  });
  if (!envelope?.resourceId || !envelope.subjectId) {
    return { code: "invalid_link", status: 404 };
  }
  const objectStub = stub(env, organizationId);
  const response = await invokeOrganizationRpc(
    objectStub,
    "https://organization.internal/internal/calendar/manage",
    {
      body: JSON.stringify({
        action: "set_rsvp",
        actorUserId: `public:${envelope.subjectId}`,
        eventId: envelope.resourceId,
        organizationId,
        requestId: crypto.randomUUID(),
        rsvp: { emergencyCancel, profileId: envelope.subjectId, rsvp, rsvpNote },
        selfService: true,
      }),
      headers: { "content-type": "application/json" },
      method: "POST",
    },
  );
  if (!response.ok) {
    const errorBody: unknown = await response.json().catch(() => null);
    const code =
      typeof errorBody === "object" &&
      errorBody !== null &&
      "code" in errorBody &&
      typeof errorBody.code === "string"
        ? errorBody.code
        : "rsvp_update_failed";
    return { code, status: response.status };
  }
  const updated = organizationRsvpSchema.safeParse(await response.json().catch(() => null));
  if (!updated.success) return { code: "rsvp_update_failed", status: 502 };
  return { rsvp: updated.data, status: response.status };
}

export async function submitSeriesRsvp(
  env: Pick<Env, "ORGANIZATION_STORE" | "SIGNED_LINK_SECRET">,
  organizationId: string,
  requestId: string,
  token: string,
  updates: PublicSeriesRsvpRequest["updates"],
): Promise<
  | {
      readonly ok: true;
      readonly profileId: string;
      readonly results: readonly BatchSeriesRsvpResultItem[];
      readonly seriesId: string;
    }
  | { readonly code: string; readonly status: number }
> {
  const envelope = await verifySignedLinkScope(env.SIGNED_LINK_SECRET, token, {
    expectedOrganizationId: organizationId,
    expectedPurpose: "rsvp",
  });
  if (!envelope?.resourceId || !envelope.subjectId) {
    return { code: "invalid_link", status: 404 };
  }
  const result = await stub(env, organizationId).batchUpdateSeriesRsvp(
    {
      actorUserId: `public:${envelope.subjectId}`,
      organizationId,
      requestId,
    },
    {
      originEventId: envelope.resourceId,
      profileId: envelope.subjectId,
      updates,
    },
  );
  if (!result.ok) {
    return { code: result.code, status: result.status };
  }
  return {
    ok: true,
    profileId: envelope.subjectId,
    results: result.results,
    seriesId: result.seriesId,
  };
}
