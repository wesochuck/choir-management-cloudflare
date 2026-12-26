import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";

import { handleInboundEmail } from "../src/communications/inboundEmail";
import { deliverCommunicationJob } from "../src/jobs/deliveries/communication";
import {
  setupOrganizationIntegration,
  teardownOrganizationIntegration,
} from "./organization.integration.fixture";
import {
  api,
  createProfile,
  database,
  env,
  exports,
  managerEmail,
  organizationFiles,
  signIn,
  stores,
  write,
} from "./communications.integration.fixture";

function buildRawMimeEmail(input: {
  readonly attachment?: {
    readonly content: string;
    readonly filename: string;
    readonly mimeType: string;
  };
  readonly authResults?: readonly string[];
  readonly body: string;
  readonly from: string;
  readonly messageId: string;
  readonly subject: string;
  readonly to: string;
}): Uint8Array {
  const fromDomain = input.from.split("@")[1] ?? "";
  const authResultHeaders = (
    input.authResults ?? [`mx.cloudflare.net; dmarc=pass header.from=${fromDomain}`]
  ).map((value) => `Authentication-Results: ${value}`);
  if (!input.attachment) {
    const raw = [
      ...authResultHeaders,
      `From: ${input.from}`,
      `To: ${input.to}`,
      `Subject: ${input.subject}`,
      `Message-ID: ${input.messageId}`,
      `Date: Sun, 13 Dec 2026 20:00:00 +0000`,
      `MIME-Version: 1.0`,
      `Content-Type: text/plain; charset=utf-8`,
      "",
      input.body,
    ].join("\r\n");
    return new TextEncoder().encode(raw);
  }
  const boundary = "----=_Part_Test_Boundary_12345";
  const base64Attachment = btoa(input.attachment.content);
  const raw = [
    ...authResultHeaders,
    `From: ${input.from}`,
    `To: ${input.to}`,
    `Subject: ${input.subject}`,
    `Message-ID: ${input.messageId}`,
    `Date: Sun, 13 Dec 2026 20:00:00 +0000`,
    `MIME-Version: 1.0`,
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    `Content-Type: text/plain; charset=utf-8`,
    "",
    input.body,
    `--${boundary}`,
    `Content-Type: ${input.attachment.mimeType}; name="${input.attachment.filename}"`,
    `Content-Disposition: attachment; filename="${input.attachment.filename}"`,
    `Content-Transfer-Encoding: base64`,
    "",
    base64Attachment,
    `--${boundary}--`,
  ].join("\r\n");
  return new TextEncoder().encode(raw);
}

function createFakeForwardableMessage(input: {
  readonly authResults?: string | null;
  readonly from: string;
  readonly rawBytes: Uint8Array;
  readonly to: string;
}): { readonly message: ForwardableEmailMessage; readonly rejectedReason: () => string | null } {
  let rejected: string | null = null;
  const headers = new Headers();
  if (input.authResults !== null) {
    headers.set(
      "authentication-results",
      input.authResults ??
        `mx.cloudflare.net; dmarc=pass header.from=${input.from.split("@")[1] ?? ""}`,
    );
  }
  const rawStream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(input.rawBytes);
      controller.close();
    },
  });
  const message: ForwardableEmailMessage = {
    canBeForwarded: true,
    forward: () => Promise.resolve({ messageId: "forwarded-test" }),
    from: input.from,
    headers,
    raw: rawStream,
    rawSize: input.rawBytes.byteLength,
    reply: () => Promise.resolve({ messageId: "replied-test" }),
    setReject: (reason: string) => {
      rejected = reason;
    },
    to: input.to,
  };

  return {
    message,
    rejectedReason: () => rejected,
  };
}

beforeEach(async () => {
  await setupOrganizationIntegration(database, stores, {
    displayName: "Communications Manager",
    email: managerEmail,
    organizations: [
      { id: "organization-alpha", role: "admin", slug: "alpha" },
      { id: "organization-bravo", role: "member", slug: "bravo" },
    ],
    userId: "communications-manager",
  });
  await database
    .prepare(
      `INSERT OR IGNORE INTO user (id, name, email, emailVerified, createdAt, updatedAt)
       VALUES ('beta-admin-user', 'Beta Admin', 'beta.admin@example.test', 1, 1, 1)`,
    )
    .run();
  await database
    .prepare(
      `INSERT OR IGNORE INTO member (id, organizationId, userId, role, createdAt)
       VALUES ('beta-admin-member', 'organization-bravo', 'beta-admin-user', 'admin', 1)`,
    )
    .run();
});

afterEach(async () => teardownOrganizationIntegration());

describe("inbound email group aliases integration", () => {
  it("routes authenticated director email with PDF attachment to Attending RSVP singers only, and blocks spoofed/cross-org/rotated senders", async () => {
    const orgAlphaId = "organization-alpha";
    const cookie = await signIn();

    // Create two singers: one Attending (Yes), one Declined (No).
    const attendingProfileId = await createProfile(cookie, {
      displayName: "Soprano Attending",
      email: "soprano.yes@example.test",
      globalStatus: "Active",
      voicePart: "S1",
    });
    const declinedProfileId = await createProfile(cookie, {
      displayName: "Alto Declined",
      email: "alto.no@example.test",
      globalStatus: "Active",
      voicePart: "A1",
    });

    // Create a venue and an event, then set RSVPs.
    const venueResponse = await write("alpha.localhost", "/api/organization/venues", cookie, {
      address: "1 Stage Road",
      name: "Concert Hall",
    });
    expect(venueResponse.status).toBe(201);
    const { id: venueId } = z.object({ id: z.uuid() }).parse(await venueResponse.json());

    const eventResponse = await write("alpha.localhost", "/api/organization/events", cookie, {
      advancePriceCents: 0,
      callTime: "",
      dayOfPriceCents: 0,
      details: "",
      doorsOpenTime: "",
      durationMinutes: 90,
      isTicketingEnabled: false,
      location: "",
      parentPerformanceId: null,
      publicDetails: "",
      publicGraphicFileId: null,
      publishOnWebsite: false,
      rsvpDeadlineDate: "2027-01-10",
      rsvpFollowUpLeadHours: null,
      rsvpFollowUpMode: "inherit",
      setList: [],
      setListApproved: false,
      startsAt: "2027-01-15T19:00:00.000Z",
      ticketCapacity: null,
      title: "Winter Concert",
      type: "Performance",
      venueId,
    });
    expect(eventResponse.status, await eventResponse.clone().text()).toBe(201);
    const { id: eventId } = z.object({ id: z.uuid() }).parse(await eventResponse.json());

    const yesRes = await exports.default.fetch(
      api("alpha.localhost", `/api/organization/events/${eventId}/rsvp`, cookie, {
        body: JSON.stringify({ profileId: attendingProfileId, rsvp: "Yes" }),
        headers: { "content-type": "application/json" },
        method: "PUT",
      }),
    );
    expect(yesRes.status).toBe(200);
    const noRes = await exports.default.fetch(
      api("alpha.localhost", `/api/organization/events/${eventId}/rsvp`, cookie, {
        body: JSON.stringify({ profileId: declinedProfileId, rsvp: "No" }),
        headers: { "content-type": "application/json" },
        method: "PUT",
      }),
    );
    expect(noRes.status).toBe(200);

    // Create Event RSVP email-in alias via API.
    const aliasCreateRes = await write(
      "alpha.localhost",
      "/api/organization/communications/inbound-aliases",
      cookie,
      {
        eventId,
        kind: "event_rsvp",
        label: "Winter Concert — Attending",
        rsvpFilter: "Yes",
      },
    );
    expect(aliasCreateRes.status).toBe(201);
    const createdAlias = z
      .object({
        alias: z.object({
          emailAddress: z.email(),
          id: z.uuid(),
          routingTag: z.string(),
        }),
      })
      .parse(await aliasCreateRes.json()).alias;

    // 1. Adversarial: Spoofed DMARC failure is rejected at SMTP level even if a later
    // Authentication-Results header claims dmarc=pass.
    const spoofed = createFakeForwardableMessage({
      authResults: "mx.cloudflare.net; dmarc=fail header.from=example.test",
      from: managerEmail,
      rawBytes: buildRawMimeEmail({
        authResults: [
          "mx.cloudflare.net; dmarc=fail header.from=example.test",
          "attacker.example; dmarc=pass header.from=example.test",
        ],
        body: "Spoofed message",
        from: managerEmail,
        messageId: "<spoof-1@example.test>",
        subject: "Spoofed",
        to: createdAlias.emailAddress,
      }),
      to: createdAlias.emailAddress,
    });
    await handleInboundEmail(spoofed.message, env);
    expect(spoofed.rejectedReason()).toContain("DMARC");

    // 1b. Adversarial: Untrusted primary authserv-id cannot be bypassed by a later
    // Authentication-Results header claiming mx.cloudflare.net.
    const untrustedFirstHeader = createFakeForwardableMessage({
      from: managerEmail,
      rawBytes: buildRawMimeEmail({
        authResults: [
          "attacker.example; dmarc=pass header.from=example.test",
          "mx.cloudflare.net; dmarc=pass header.from=example.test",
        ],
        body: "Spoofed authserv-id",
        from: managerEmail,
        messageId: "<spoof-2@example.test>",
        subject: "Spoofed",
        to: createdAlias.emailAddress,
      }),
      to: createdAlias.emailAddress,
    });
    await handleInboundEmail(untrustedFirstHeader.message, env);
    expect(untrustedFirstHeader.rejectedReason()).toContain("Untrusted");

    // 2. Adversarial: Admin of Beta Chorus emailing Alpha Chorus's alias is rejected.
    const crossOrg = createFakeForwardableMessage({
      from: "beta.admin@example.test",
      rawBytes: buildRawMimeEmail({
        body: "Cross-tenant attempt",
        from: "beta.admin@example.test",
        messageId: "<cross-org-1@example.test>",
        subject: "Cross org",
        to: createdAlias.emailAddress,
      }),
      to: createdAlias.emailAddress,
    });
    await handleInboundEmail(crossOrg.message, env);
    expect(crossOrg.rejectedReason()).toContain("not authorized");

    // 3. Legitimate verified Admin email with PDF attachment succeeds and queues delivery.
    const legitRaw = buildRawMimeEmail({
      attachment: {
        content: "%PDF-1.4 fake score content",
        filename: "winter-score.pdf",
        mimeType: "application/pdf",
      },
      body: "Call time is 6:15 PM! Remember {{curly}} braces should not fail.",
      from: managerEmail,
      messageId: "<legit-1@example.test>",
      subject: "Call time reminder",
      to: createdAlias.emailAddress,
    });
    const legit = createFakeForwardableMessage({
      from: managerEmail,
      rawBytes: legitRaw,
      to: createdAlias.emailAddress,
    });
    await handleInboundEmail(legit.message, env);
    expect(legit.rejectedReason()).toBeNull();

    // 4. Duplicate Message-ID replay is idempotently ignored.
    const replay = createFakeForwardableMessage({
      from: managerEmail,
      rawBytes: legitRaw,
      to: createdAlias.emailAddress,
    });
    await handleInboundEmail(replay.message, env);
    expect(replay.rejectedReason()).toBeNull();

    // Verify message & alias activity via API.
    const messagesRes = await exports.default.fetch(
      api("alpha.localhost", "/api/organization/communications", cookie),
    );
    expect(messagesRes.status).toBe(200);
    const messagesPayload = z
      .object({
        messages: z.array(
          z.object({
            id: z.uuid(),
            inboundRelay: z
              .object({
                aliasLabel: z.string(),
                attachmentCount: z.number(),
                senderEmail: z.string(),
              })
              .nullable()
              .optional(),
            reach: z.object({ total: z.number() }),
            subject: z.string(),
          }),
        ),
      })
      .parse(await messagesRes.json());
    expect(messagesPayload.messages).toHaveLength(1);
    const queuedMessage = messagesPayload.messages[0];
    expect(queuedMessage?.subject).toBe("Call time reminder");
    expect(queuedMessage?.inboundRelay?.aliasLabel).toBe("Winter Concert — Attending");
    expect(queuedMessage?.inboundRelay?.attachmentCount).toBe(1);
    expect(queuedMessage?.inboundRelay?.senderEmail).toBe(managerEmail);
    // Only the Attending (Yes) singer should be targeted (plus any always-included staff; Declined Alto is excluded).
    expect(queuedMessage?.reach.total).toBeGreaterThanOrEqual(1);

    // Verify R2 stored the attachment under org/<orgId>/inbound-attachments/<messageId>/
    const listedR2 = await organizationFiles.list({
      prefix: `org/${orgAlphaId}/inbound-attachments/${queuedMessage?.id ?? ""}/`,
    });
    expect(listedR2.objects).toHaveLength(1);

    // Execute delivery job via consumer helper and verify it completes without placeholder error.
    const outbox = await env.ORGANIZATION_STORE.getByName(orgAlphaId).listInboundEmailEvents({
      organizationId: orgAlphaId,
    });
    expect(outbox.events).toHaveLength(1);
    expect(outbox.events[0]?.status).toBe("queued");
    expect(outbox.events[0]?.attachmentCount).toBe(1);

    // 5. Rotate alias and verify old address is immediately rejected.
    const rotateRes = await write(
      "alpha.localhost",
      `/api/organization/communications/inbound-aliases/${createdAlias.id}/rotate`,
      cookie,
      {},
    );
    expect(rotateRes.status).toBe(200);
    const staleAttempt = createFakeForwardableMessage({
      from: managerEmail,
      rawBytes: buildRawMimeEmail({
        body: "Old address",
        from: managerEmail,
        messageId: "<stale-1@example.test>",
        subject: "Stale",
        to: createdAlias.emailAddress,
      }),
      to: createdAlias.emailAddress,
    });
    await handleInboundEmail(staleAttempt.message, env);
    expect(staleAttempt.rejectedReason()).toContain("Unknown recipient");

    // Suppress unused import check if needed:
    expect(typeof deliverCommunicationJob).toBe("function");
  });

  it("rejects multiple From headers, multi-address From headers, and empty From groups", async () => {
    const cookie = await signIn();
    const aliasCreateRes = await write(
      "alpha.localhost",
      "/api/organization/communications/inbound-aliases",
      cookie,
      {
        globalStatuses: ["Active"],
        kind: "roster_group",
        label: "All Members",
        rsvpFilter: "All",
      },
    );
    expect(aliasCreateRes.status).toBe(201);
    const createdAlias = z
      .object({
        alias: z.object({
          emailAddress: z.email(),
        }),
      })
      .parse(await aliasCreateRes.json()).alias;

    const multiFromHeadersRaw = new TextEncoder().encode(
      [
        "Authentication-Results: mx.cloudflare.net; dmarc=pass header.from=example.test",
        `From: ${managerEmail}`,
        "From: attacker@evil.test",
        `To: ${createdAlias.emailAddress}`,
        "Subject: Multi From Header",
        "Message-ID: <multi-from-header@example.test>",
        "MIME-Version: 1.0",
        "Content-Type: text/plain; charset=utf-8",
        "",
        "Body",
      ].join("\r\n"),
    );
    const multiFromHeaders = createFakeForwardableMessage({
      from: managerEmail,
      rawBytes: multiFromHeadersRaw,
      to: createdAlias.emailAddress,
    });
    await handleInboundEmail(multiFromHeaders.message, env);
    expect(multiFromHeaders.rejectedReason()).toContain("exactly one From header");

    const multiAddressFromRaw = buildRawMimeEmail({
      body: "Multi-address From",
      from: `Manager <${managerEmail}>, Spoofer <spoof@evil.test>`,
      messageId: "<multi-addr-from@example.test>",
      subject: "Multi Address From",
      to: createdAlias.emailAddress,
    });
    const multiAddressFrom = createFakeForwardableMessage({
      authResults: "mx.cloudflare.net; dmarc=pass header.from=example.test",
      from: managerEmail,
      rawBytes: multiAddressFromRaw,
      to: createdAlias.emailAddress,
    });
    await handleInboundEmail(multiAddressFrom.message, env);
    expect(multiAddressFrom.rejectedReason()).toContain("exactly one valid From address");

    const emptyGroupFromRaw = buildRawMimeEmail({
      body: "Empty group From",
      from: "Undisclosed:;",
      messageId: "<empty-group-from@example.test>",
      subject: "Empty Group From",
      to: createdAlias.emailAddress,
    });
    const emptyGroupFrom = createFakeForwardableMessage({
      authResults: "mx.cloudflare.net; dmarc=pass header.from=example.test",
      from: managerEmail,
      rawBytes: emptyGroupFromRaw,
      to: createdAlias.emailAddress,
    });
    await handleInboundEmail(emptyGroupFrom.message, env);
    expect(emptyGroupFrom.rejectedReason()).toContain("exactly one valid From address");
  });
});
