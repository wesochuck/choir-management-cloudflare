import { POLL_ARCHIVE_DELAY_DAYS } from "@choir/domain";
import { z } from "zod";
import { issueSignedLink, verifySignedLinkScope } from "../security/signedLinks";
import type { Env } from "../env";
import { invokeOrganizationRpc, organizationStoreStub } from "./rpc/client";
import { mutateOrganizationStore, readOrganizationStore } from "./rpc/repository";

const DEFAULT_POLL_LINK_TTL_SECONDS = 30 * 24 * 60 * 60;

export function pollTokenExpiresAt(issuedAt: number, pollExpiresAt?: string | null): number {
  if (!pollExpiresAt) return issuedAt + DEFAULT_POLL_LINK_TTL_SECONDS;
  const parsedMs = Date.parse(pollExpiresAt);
  if (!Number.isFinite(parsedMs)) return issuedAt + DEFAULT_POLL_LINK_TTL_SECONDS;
  const boundedSeconds = Math.floor(parsedMs / 1000) + POLL_ARCHIVE_DELAY_DAYS * 24 * 60 * 60;
  return Math.max(issuedAt + 60, boundedSeconds);
}

export async function readPollTokenExpiry(
  env: Partial<Pick<Env, "ORGANIZATION_STORE">>,
  organizationId: string,
  pollId: string,
  issuedAt: number,
): Promise<number> {
  const store = env.ORGANIZATION_STORE;
  if (!store) return issuedAt + DEFAULT_POLL_LINK_TTL_SECONDS;
  try {
    const response = await readOrganizationStore(
      { ORGANIZATION_STORE: store },
      organizationId,
      "/internal/polls/poll",
      {
        pollId,
      },
    );
    if (!response.ok) return issuedAt + DEFAULT_POLL_LINK_TTL_SECONDS;
    const parsed = z
      .object({ expiresAt: z.string().optional() })
      .safeParse(await readJsonSafe(response));
    return pollTokenExpiresAt(issuedAt, parsed.success ? parsed.data.expiresAt : null);
  } catch {
    return issuedAt + DEFAULT_POLL_LINK_TTL_SECONDS;
  }
}

function readJsonSafe(response: Response): Promise<unknown> {
  return response.json();
}

interface PollDetailsResponse {
  readonly canSubmit: boolean;
  readonly description: string;
  readonly expiresAt: string;
  readonly multipleChoice: boolean;
  readonly options: readonly {
    readonly id: string;
    readonly label: string;
    readonly sortOrder: number;
  }[];
  readonly pollId: string;
  readonly profileId: string;
  readonly profileName: string;
  readonly responseOptionIds: readonly string[];
  readonly title: string;
}

async function readProfilePoll(
  env: Pick<Env, "ORGANIZATION_STORE">,
  organizationId: string,
  pollId: string,
  profileId: string,
): Promise<PollDetailsResponse | null> {
  const response = await readOrganizationStore(
    env,
    organizationId,
    "/internal/polls/profile-poll",
    {
      pollId,
      profileId,
    },
  );
  if (!response.ok) return null;
  return response.json();
}

export async function generatePollTokens(
  env: Pick<Env, "ORGANIZATION_STORE" | "SIGNED_LINK_SECRET">,
  organizationId: string,
  pollId: string,
  profileIds: readonly string[],
): Promise<{ readonly tokens: Record<string, string> }> {
  const issuedAt = Math.floor(Date.now() / 1000);
  const expiresAt = await readPollTokenExpiry(env, organizationId, pollId, issuedAt);
  const signedTokens = await Promise.all(
    profileIds.map(async (profileId) => {
      const token = await issueSignedLink(env.SIGNED_LINK_SECRET, {
        algorithm: "HS256",
        expiresAt,
        issuedAt,
        nonce: crypto.randomUUID(),
        organizationId,
        purpose: "poll",
        resourceId: pollId,
        subjectId: profileId,
        version: 1,
      });
      return [profileId, token] as const;
    }),
  );
  const tokens: Record<string, string> = {};
  for (const [profileId, token] of signedTokens) tokens[profileId] = token;
  return { tokens };
}

export async function resolvePollDetails(
  env: Pick<Env, "ORGANIZATION_STORE" | "SIGNED_LINK_SECRET">,
  organizationId: string,
  token: string,
): Promise<PollDetailsResponse | { readonly code: string; readonly status: number }> {
  const envelope = await verifySignedLinkScope(env.SIGNED_LINK_SECRET, token, {
    expectedOrganizationId: organizationId,
    expectedPurpose: "poll",
  });
  if (!envelope?.resourceId || !envelope.subjectId) {
    return { code: "invalid_link", status: 404 };
  }
  const details = await readProfilePoll(
    env,
    organizationId,
    envelope.resourceId,
    envelope.subjectId,
  );
  if (!details) {
    return { code: "profile_poll_not_found", status: 404 };
  }
  return details;
}

export async function submitPollResponse(
  env: Pick<Env, "ORGANIZATION_STORE" | "SIGNED_LINK_SECRET">,
  organizationId: string,
  token: string,
  optionIds: readonly string[],
): Promise<{ readonly status: number } | { readonly code: string; readonly status: number }> {
  const envelope = await verifySignedLinkScope(env.SIGNED_LINK_SECRET, token, {
    expectedOrganizationId: organizationId,
    expectedPurpose: "poll",
  });
  if (!envelope?.resourceId || !envelope.subjectId) {
    return { code: "invalid_link", status: 404 };
  }
  const profileRow = await invokeOrganizationRpc(
    organizationStoreStub(env, organizationId),
    `https://organization.internal/internal/profiles/member?profileId=${encodeURIComponent(envelope.subjectId)}`,
  );
  if (!profileRow.ok) {
    return { code: "profile_not_found", status: 404 };
  }
  const raw: unknown = await readJsonSafe(profileRow);
  const profile =
    raw !== null && typeof raw === "object"
      ? (z.object({ displayName: z.string().optional() }).safeParse(raw).data ?? null)
      : null;

  const response = await mutateOrganizationStore(env, organizationId, "/internal/polls/manage", {
    action: "submit_poll_response",
    actorUserId: `public:${envelope.subjectId}`,
    organizationId,
    pollId: envelope.resourceId,
    requestId: crypto.randomUUID(),
    response: {
      optionIds,
      profileId: envelope.subjectId,
      profileName: profile?.displayName ?? "",
    },
  });
  if (!response.ok) {
    const body = z
      .object({ code: z.string().min(1).max(100) })
      .safeParse(await readJsonSafe(response));
    return {
      code: body.success ? body.data.code : "poll_response_failed",
      status: response.status,
    };
  }
  return { status: response.status };
}
