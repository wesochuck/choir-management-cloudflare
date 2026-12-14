import { timingSafeEqual } from "node:crypto";
import {
  ticketDoorAccessStatusSchema,
  ticketScanResultSchema,
  type DoorAccessScanRequest,
  type TicketDoorAccessStatus,
  type TicketScanResult,
} from "@choir/contracts";
import {
  doorWillCallFilename,
  renderDoorWillCallCsv,
  timestampedExportFilename,
  withCsvExportTimestamp,
} from "@choir/domain";
import { z } from "zod";

import type { Env } from "../env";
import {
  deriveDoorAccessShareCode,
  digestDoorAccessShareCode,
  issueSignedLink,
  verifySignedLinkScope,
} from "../security/signedLinks";
import { organizationStoreStub } from "./rpc/client";
import type { DoorAccessLinkRow } from "./ticketDoorAccessStore";

interface ActorContext {
  readonly actorUserId: string;
  readonly organizationId: string;
  readonly requestId: string;
}

export class DoorAccessError extends Error {
  constructor(
    readonly code: string,
    readonly status: 400 | 401 | 404 | 409 | 503,
    message: string,
  ) {
    super(message);
    this.name = "DoorAccessError";
  }
}

function errorMessageForStoreCode(code: string): string {
  if (code === "door_access_window_closed") {
    return "Door access QR codes are only available until 24 hours after the performance starts.";
  }
  return "Ticketed performance not found.";
}

async function formatDoorAccessStatus(
  secret: string,
  organizationId: string,
  eventId: string,
  link: DoorAccessLinkRow | null,
  nowSeconds: number,
): Promise<TicketDoorAccessStatus> {
  if (!link) {
    return ticketDoorAccessStatusSchema.parse({
      active: false,
      eventId,
      expiresAt: null,
      issuedAt: null,
      revokedAt: null,
      sharePath: null,
      status: "none",
    });
  }
  const expiresAtIso = new Date(link.expiresAt * 1_000).toISOString();
  const issuedAtIso = new Date(link.issuedAt * 1_000).toISOString();
  if (link.revokedAt !== null) {
    return ticketDoorAccessStatusSchema.parse({
      active: false,
      eventId: link.eventId,
      expiresAt: expiresAtIso,
      issuedAt: issuedAtIso,
      revokedAt: link.revokedAt,
      sharePath: null,
      status: "revoked",
    });
  }
  if (link.expiresAt <= nowSeconds) {
    return ticketDoorAccessStatusSchema.parse({
      active: false,
      eventId: link.eventId,
      expiresAt: expiresAtIso,
      issuedAt: issuedAtIso,
      revokedAt: null,
      sharePath: null,
      status: "expired",
    });
  }
  const code = await deriveDoorAccessShareCode(secret, organizationId, link.eventId, link.nonce);
  return ticketDoorAccessStatusSchema.parse({
    active: true,
    eventId: link.eventId,
    expiresAt: expiresAtIso,
    issuedAt: issuedAtIso,
    revokedAt: null,
    sharePath: `/door/${link.shareSlug}#${code}`,
    status: "active",
  });
}

export async function getOrganizationTicketDoorAccessStatus(
  env: Pick<Env, "ORGANIZATION_STORE" | "SIGNED_LINK_SECRET">,
  organizationId: string,
  eventId: string,
): Promise<TicketDoorAccessStatus> {
  const result = await organizationStoreStub(env, organizationId).readDoorAccessLinkStatus({
    eventId,
    organizationId,
  });
  if (!result.ok) {
    throw new DoorAccessError(result.code, result.status, errorMessageForStoreCode(result.code));
  }
  return formatDoorAccessStatus(
    env.SIGNED_LINK_SECRET,
    organizationId,
    eventId,
    result.link,
    result.nowSeconds,
  );
}

export async function ensureOrganizationTicketDoorAccess(
  env: Pick<Env, "ORGANIZATION_STORE" | "SIGNED_LINK_SECRET">,
  actor: ActorContext,
  eventId: string,
  rotate: boolean,
): Promise<TicketDoorAccessStatus> {
  const nonce = crypto.randomUUID();
  const code = await deriveDoorAccessShareCode(
    env.SIGNED_LINK_SECRET,
    actor.organizationId,
    eventId,
    nonce,
  );
  const digest = await digestDoorAccessShareCode(code);
  const result = await organizationStoreStub(env, actor.organizationId).ensureDoorAccessLink({
    actorUserId: actor.actorUserId,
    digest,
    eventId,
    nonce,
    organizationId: actor.organizationId,
    requestId: actor.requestId,
    rotate,
  });
  if (!result.ok) {
    throw new DoorAccessError(result.code, result.status, errorMessageForStoreCode(result.code));
  }
  return formatDoorAccessStatus(
    env.SIGNED_LINK_SECRET,
    actor.organizationId,
    eventId,
    result.link,
    Math.floor(Date.now() / 1_000),
  );
}

export async function revokeOrganizationTicketDoorAccess(
  env: Pick<Env, "ORGANIZATION_STORE" | "SIGNED_LINK_SECRET">,
  actor: ActorContext,
  eventId: string,
): Promise<TicketDoorAccessStatus> {
  const result = await organizationStoreStub(env, actor.organizationId).revokeDoorAccessLink({
    actorUserId: actor.actorUserId,
    eventId,
    organizationId: actor.organizationId,
    requestId: actor.requestId,
  });
  if (!result.ok) {
    throw new DoorAccessError(result.code, result.status, errorMessageForStoreCode(result.code));
  }
  return formatDoorAccessStatus(
    env.SIGNED_LINK_SECRET,
    actor.organizationId,
    eventId,
    result.link,
    Math.floor(Date.now() / 1_000),
  );
}

export async function redeemDoorAccessShare(
  env: Pick<Env, "ORGANIZATION_STORE" | "SIGNED_LINK_SECRET">,
  organizationId: string,
  slug: string,
  code: string,
): Promise<{ readonly expiresAt: string; readonly token: string } | null> {
  const digest = await digestDoorAccessShareCode(code);
  const link = await organizationStoreStub(env, organizationId).redeemDoorAccessShare({
    digest,
    organizationId,
    slug,
  });
  if (!link) return null;
  const expected = await deriveDoorAccessShareCode(
    env.SIGNED_LINK_SECRET,
    organizationId,
    link.eventId,
    link.nonce,
  );
  const encoder = new TextEncoder();
  const expectedBytes = encoder.encode(expected);
  const actualBytes = encoder.encode(code);
  if (
    expectedBytes.byteLength !== actualBytes.byteLength ||
    !timingSafeEqual(expectedBytes, actualBytes)
  ) {
    return null;
  }
  const token = await issueSignedLink(env.SIGNED_LINK_SECRET, {
    algorithm: "HS256",
    expiresAt: link.expiresAt,
    issuedAt: link.issuedAt,
    nonce: link.nonce,
    organizationId,
    purpose: "ticket_door_access",
    resourceId: link.eventId,
    version: 1,
  });
  return {
    expiresAt: new Date(link.expiresAt * 1_000).toISOString(),
    token,
  };
}

async function verifyDoorTokenEnvelope(
  env: Pick<Env, "SIGNED_LINK_SECRET">,
  organizationId: string,
  token: string,
): Promise<{ readonly eventId: string; readonly nonce: string } | null> {
  const envelope = await verifySignedLinkScope(env.SIGNED_LINK_SECRET, token, {
    expectedOrganizationId: organizationId,
    expectedPurpose: "ticket_door_access",
  });
  if (
    !envelope?.resourceId ||
    !envelope.nonce ||
    !z.uuid().safeParse(envelope.resourceId).success
  ) {
    return null;
  }
  return { eventId: envelope.resourceId, nonce: envelope.nonce };
}

export async function readDoorAccessSnapshot(
  env: Pick<Env, "ORGANIZATION_STORE" | "SIGNED_LINK_SECRET">,
  organizationId: string,
  token: string,
) {
  const verified = await verifyDoorTokenEnvelope(env, organizationId, token);
  if (!verified) return null;
  return organizationStoreStub(env, organizationId).readDoorAccessSnapshot({
    eventId: verified.eventId,
    nonce: verified.nonce,
    organizationId,
  });
}

export async function readDoorAccessWillCallCsv(
  env: Pick<Env, "ORGANIZATION_STORE" | "SIGNED_LINK_SECRET">,
  organizationId: string,
  token: string,
): Promise<{ readonly content: string; readonly filename: string } | null> {
  const verified = await verifyDoorTokenEnvelope(env, organizationId, token);
  if (!verified) return null;
  const data = await organizationStoreStub(env, organizationId).readDoorAccessWillCall({
    eventId: verified.eventId,
    nonce: verified.nonce,
    organizationId,
  });
  if (!data) return null;
  const createdAt = new Date();
  return {
    content: withCsvExportTimestamp(
      renderDoorWillCallCsv(
        data.rows.map((row) => ({
          ...row,
          type: row.bundleId !== null ? "Bundle" : "Single",
        })),
      ),
      createdAt,
      data.timezone,
    ),
    filename: timestampedExportFilename(
      doorWillCallFilename(data.eventTitle, data.eventId),
      createdAt,
      data.timezone,
    ),
  };
}

export async function validateDoorAccessTicketScan(
  env: Pick<Env, "ORGANIZATION_STORE" | "SIGNED_LINK_SECRET">,
  organizationId: string,
  requestId: string,
  scan: DoorAccessScanRequest,
): Promise<
  | { readonly ok: false; readonly code: "invalid_link" }
  | { readonly ok: true; readonly result: TicketScanResult }
> {
  const verified = await verifyDoorTokenEnvelope(env, organizationId, scan.doorToken);
  if (!verified) {
    return { code: "invalid_link", ok: false };
  }
  const stub = organizationStoreStub(env, organizationId);
  if ("ticketNumber" in scan) {
    const response = await stub.validateDoorAccessTicketScan({
      eventId: verified.eventId,
      nonce: verified.nonce,
      organizationId,
      requestId,
      ticketNumber: scan.ticketNumber,
    });
    if (!response.ok) return response;
    return { ok: true, result: ticketScanResultSchema.parse(response.result) };
  }
  const ticketEnvelope = await verifySignedLinkScope(env.SIGNED_LINK_SECRET, scan.token, {
    expectedOrganizationId: organizationId,
    expectedPurpose: "ticket_scan",
  });
  if (
    !ticketEnvelope?.resourceId ||
    !ticketEnvelope.nonce ||
    !z.uuid().safeParse(ticketEnvelope.resourceId).success
  ) {
    // Recheck whether the door link itself is still active so revoked door devices lose access immediately.
    const snapshot = await stub.readDoorAccessSnapshot({
      eventId: verified.eventId,
      nonce: verified.nonce,
      organizationId,
    });
    if (!snapshot) {
      return { code: "invalid_link", ok: false };
    }
    return { ok: true, result: { reason: "not_found", valid: false } };
  }
  const response = await stub.validateDoorAccessTicketScan({
    eventId: verified.eventId,
    nonce: verified.nonce,
    organizationId,
    purchaseId: ticketEnvelope.resourceId,
    requestId,
    scanNonce: ticketEnvelope.nonce,
  });
  if (!response.ok) return response;
  return { ok: true, result: ticketScanResultSchema.parse(response.result) };
}
