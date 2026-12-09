import {
  organizationEventSchema,
  organizationInvitationActionResponseSchema,
  organizationInvitationDetailsSchema,
  organizationInvitationsResponseSchema,
  organizationInvitationResponseSchema,
  organizationProfileResponseSchema,
  organizationTicketOrdersResponseSchema,
  organizationVenueSchema,
  publicTicketPurchaseResponseSchema,
  publicWebsiteDocumentResponseSchema,
  publicWebsiteSettingsResponseSchema,
  ticketCheckoutResponseSchema,
} from "@choir/contracts";
import { runInDurableObject } from "cloudflare:test";
import { futureDateString, futureIsoDate, organizationRequest } from "@choir/testkit";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  setupAuthIntegration,
  teardownAuthIntegration,
  ALPHA_AUTH_ORIGIN,
  INVITED_EMAIL,
  testEnv,
  authRequest,
  fetchWorker,
  seedInvitedUser,
  seedOrganizations,
  seedOrganizationStores,
  signInEmail,
  signInInvitedUser,
  readCapturedPlatformEmailsForTest,
} from "./auth.integration.fixture";
import type { OrganizationStore } from "../src/organization/OrganizationStore";
beforeEach(async () => setupAuthIntegration());
afterEach(async () => teardownAuthIntegration());

async function seedInvitationOrganizations(): Promise<void> {
  await seedOrganizations();
  await seedOrganizationStores();
}

describe("Organization invitations", () => {
  it("invites a website-only editor and confines uploads, edits, and publication to the website", async () => {
    await seedInvitedUser();
    await seedInvitationOrganizations();
    const adminCookie = await signInInvitedUser(ALPHA_AUTH_ORIGIN);
    const email = "external.website.editor@example.test";
    const call = (
      path: string,
      cookie: string,
      method = "GET",
      body?: unknown,
      origin = ALPHA_AUTH_ORIGIN,
    ) =>
      fetchWorker(
        authRequest(
          path,
          {
            headers: { cookie },
            method,
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          },
          origin,
        ),
      );
    const invited = await call("/api/organization/invitations", adminCookie, "POST", {
      email,
      role: "website_editor",
    });
    expect(invited.status).toBe(201);
    const { id } = organizationInvitationResponseSchema.parse(await invited.json());
    const cookie = await signInEmail(email, ALPHA_AUTH_ORIGIN);
    expect((await call(`/api/organization/invitations/${id}/accept`, cookie, "POST")).status).toBe(
      200,
    );
    const membership = await testEnv.CONTROL_DB.prepare(
      "SELECT m.id, m.role, m.profileId FROM member m JOIN user u ON u.id = m.userId WHERE u.email = ?",
    )
      .bind(email)
      .first<{ id: string; role: string; profileId: string | null }>();
    expect(membership).toMatchObject({ role: "website_editor", profileId: null });
    if (!membership) throw new Error("Website Editor Membership was not created");
    const status = await call("/api/organization/auth-status", cookie);
    expect(await status.json()).toMatchObject({ websiteEditor: true, websiteOnly: true });
    const setMfa = (required: boolean) =>
      testEnv.CONTROL_DB.prepare("UPDATE organizations SET mfa_required = ? WHERE id = ?")
        .bind(required ? 1 : 0, "organization-alpha")
        .run();
    await setMfa(true);
    expect((await call("/api/organization/website", cookie)).status).toBe(401);
    await setMfa(false);
    for (const path of [
      "/api/organization/events",
      "/api/organization/invitations",
      "/api/organization/members",
    ]) {
      expect((await call(path, cookie)).status, path).toBe(403);
    }
    expect(
      (await call("/api/organization/website", cookie, "GET", undefined, "http://bravo.localhost"))
        .status,
    ).toBe(403);
    const website = await call("/api/organization/website", cookie);
    expect(website.status).toBe(200);
    const settings = publicWebsiteSettingsResponseSchema.parse(await website.json());
    const draft = {
      ...settings,
      expectedDraftRevision: settings.draftRevision,
      heroHeadline: "Updated website",
    };
    expect(
      (
        await call("/api/organization/website", cookie, "PUT", {
          ...draft,
          googleAdsTagId: "AW-123456789",
        })
      ).status,
    ).toBe(403);
    expect((await call("/api/organization/website", cookie, "PUT", draft)).status).toBe(200);
    expect((await call("/api/organization/website/publish", cookie, "POST")).status).toBe(200);

    const upload = (fileId: string, session: string, scope = "") => {
      const bytes = new TextEncoder().encode("%PDF-1.4 website editor test");
      return fetchWorker(
        organizationRequest(
          "alpha.localhost",
          `/api/organization/files/${fileId}${scope}`,
          session,
          {
            body: bytes,
            headers: {
              "content-length": String(bytes.length),
              "content-type": "application/pdf",
              "x-file-name": "program.pdf",
            },
            method: "PUT",
          },
        ),
      );
    };
    const privateFileId = crypto.randomUUID();
    const websiteFileId = crypto.randomUUID();
    expect((await upload(privateFileId, adminCookie)).status).toBe(201);
    expect((await upload(websiteFileId, cookie)).status).toBe(403);
    expect((await call(`/api/organization/files/${privateFileId}`, cookie)).status).toBe(404);
    expect(
      (
        await call("/api/organization/website/documents", cookie, "POST", {
          fileId: privateFileId,
          title: "Private file",
        })
      ).status,
    ).toBe(404);
    expect((await upload(websiteFileId, cookie, "?scope=website")).status).toBe(201);
    const document = await call("/api/organization/website/documents", cookie, "POST", {
      fileId: websiteFileId,
      title: "Concert program",
    });
    expect(document.status).toBe(201);
    const { id: documentId } = publicWebsiteDocumentResponseSchema.parse(await document.json());
    const documentPath = `/api/organization/website/documents/${documentId}`;
    const replacementFile = crypto.randomUUID();
    expect((await upload(replacementFile, cookie, "?scope=website")).status).toBe(201);
    const update = await call(documentPath, cookie, "PUT", {
      fileId: replacementFile,
      title: "Updated program",
    });
    expect(update.status).toBe(200);
    expect(publicWebsiteDocumentResponseSchema.parse(await update.json())).toMatchObject({
      fileId: replacementFile,
      title: "Updated program",
    });
    expect((await call(documentPath, cookie, "DELETE")).status).toBe(200);
    const accessPath = `/api/organization/members/${membership.id}/website-access`;
    expect((await call(accessPath, cookie, "PUT", { enabled: true })).status).toBe(403);
    expect((await call(accessPath, adminCookie, "PUT", { enabled: false })).status).toBe(200);
    expect((await call("/api/organization/website", cookie)).status).toBe(403);
    expect((await call(`/api/organization/invitations/${id}/accept`, cookie, "POST")).status).toBe(
      404,
    );
  });

  it("invites a box-office-only volunteer and confines access to will-call, CSV, resend, and scanning", async () => {
    await seedInvitedUser();
    await seedInvitationOrganizations();
    const adminCookie = await signInInvitedUser(ALPHA_AUTH_ORIGIN);
    const boxOfficeEmail = "external.box.office@example.test";
    const call = (
      path: string,
      cookie: string,
      method = "GET",
      body?: unknown,
      origin = ALPHA_AUTH_ORIGIN,
    ) =>
      fetchWorker(
        authRequest(
          path,
          {
            headers: { cookie },
            method,
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          },
          origin,
        ),
      );

    // Seed a venue, an event artwork file, an unrelated private file, a ticketed performance,
    // a private rehearsal, and a paid ticket order.
    const venueRes = await call("/api/organization/venues", adminCookie, "POST", {
      address: "1 Stage Road",
      name: "Main Hall",
    });
    expect(venueRes.status).toBe(201);
    const venue = organizationVenueSchema.parse(await venueRes.json());

    const uploadAdminFile = (fileId: string, contentType: string, fileName: string) => {
      const bytes = new TextEncoder().encode("synthetic-file-bytes");
      return fetchWorker(
        organizationRequest("alpha.localhost", `/api/organization/files/${fileId}`, adminCookie, {
          body: bytes,
          headers: {
            "content-length": String(bytes.length),
            "content-type": contentType,
            "x-file-name": fileName,
          },
          method: "PUT",
        }),
      );
    };
    const eventGraphicFileId = crypto.randomUUID();
    const privateFileId = crypto.randomUUID();
    expect((await uploadAdminFile(eventGraphicFileId, "image/png", "poster.png")).status).toBe(201);
    expect((await uploadAdminFile(privateFileId, "application/pdf", "secret.pdf")).status).toBe(
      201,
    );

    const perfRes = await call("/api/organization/events", adminCookie, "POST", {
      advancePriceCents: 2_000,
      callTime: "18:00",
      dayOfPriceCents: 2_500,
      details: "Concert details",
      doorsOpenTime: "18:30",
      durationMinutes: 90,
      isTicketingEnabled: true,
      location: "Downtown",
      parentPerformanceId: null,
      publicDetails: "Public concert",
      publicGraphicFileId: eventGraphicFileId,
      publishOnWebsite: true,
      rsvpDeadlineDate: futureDateString({ days: 10 }),
      setList: [],
      setListApproved: false,
      startsAt: futureIsoDate({ days: 14 }),
      ticketCapacity: 50,
      title: "Show Day Concert",
      type: "Performance",
      venueId: venue.id,
    });
    expect(perfRes.status).toBe(201);
    const performance = organizationEventSchema.parse(await perfRes.json());

    const rehearsalRes = await call("/api/organization/events", adminCookie, "POST", {
      callTime: "18:00",
      details: "Private rehearsal",
      durationMinutes: 90,
      isTicketingEnabled: false,
      location: "Rehearsal Room",
      parentPerformanceId: performance.id,
      publicDetails: "",
      publicGraphicFileId: null,
      publishOnWebsite: false,
      setList: [],
      setListApproved: false,
      startsAt: futureIsoDate({ days: 7 }),
      title: "Private Dress Rehearsal",
      type: "Rehearsal",
      venueId: venue.id,
    });
    expect(rehearsalRes.status).toBe(201);

    const checkoutRes = await fetchWorker(
      authRequest(
        "/api/public/tickets/checkout",
        {
          body: JSON.stringify({
            buyerEmail: "patron@example.test",
            buyerName: "Pat Patron",
            checkoutRequestId: crypto.randomUUID(),
            eventId: performance.id,
            marketingOptIn: false,
            quantity: 2,
          }),
          method: "POST",
        },
        ALPHA_AUTH_ORIGIN,
      ),
    );
    expect(checkoutRes.status).toBe(201);
    const checkout = ticketCheckoutResponseSchema.parse(await checkoutRes.json());
    const purchaseId = checkout.purchase.id;
    const receiptRes = await fetchWorker(
      authRequest(
        `/api/public/tickets/order?token=${encodeURIComponent(checkout.successToken)}`,
        { method: "GET" },
        ALPHA_AUTH_ORIGIN,
      ),
    );
    expect(receiptRes.status).toBe(200);
    const receipt = publicTicketPurchaseResponseSchema.parse(await receiptRes.json());
    if (!receipt.scanToken) throw new Error("Expected paid ticket order scan token.");

    // Invite standalone Box Office account and accept.
    const invited = await call("/api/organization/invitations", adminCookie, "POST", {
      email: boxOfficeEmail,
      role: "box_office",
    });
    expect(invited.status).toBe(201);
    const { id: inviteId } = organizationInvitationResponseSchema.parse(await invited.json());
    const boxOfficeCookie = await signInEmail(boxOfficeEmail, ALPHA_AUTH_ORIGIN);
    expect(
      (await call(`/api/organization/invitations/${inviteId}/accept`, boxOfficeCookie, "POST"))
        .status,
    ).toBe(200);

    const membership = await testEnv.CONTROL_DB.prepare(
      "SELECT m.id, m.role, m.profileId FROM member m JOIN user u ON u.id = m.userId WHERE u.email = ?",
    )
      .bind(boxOfficeEmail)
      .first<{ id: string; role: string; profileId: string | null }>();
    expect(membership).toMatchObject({ profileId: null, role: "box_office" });
    if (!membership) throw new Error("Box Office Membership was not created");

    // Auth status & module state reflect boxOfficeOnly.
    const statusRes = await call("/api/organization/auth-status", boxOfficeCookie);
    expect(statusRes.status).toBe(200);
    expect(await statusRes.json()).toMatchObject({ boxOffice: true, boxOfficeOnly: true });

    const moduleStateRes = await call("/api/organization/module-state", boxOfficeCookie);
    expect(moduleStateRes.status).toBe(200);
    expect(await moduleStateRes.json()).toMatchObject({
      modules: [{ id: "ticketing" }],
    });

    // MFA enforcement applies to Box Office operations.
    const setMfa = (required: boolean) =>
      testEnv.CONTROL_DB.prepare("UPDATE organizations SET mfa_required = ? WHERE id = ?")
        .bind(required ? 1 : 0, "organization-alpha")
        .run();
    await setMfa(true);
    expect((await call("/api/organization/tickets/orders", boxOfficeCookie)).status).toBe(401);
    await setMfa(false);

    // Cross-tenant isolation holds.
    expect(
      (
        await call(
          "/api/organization/tickets/orders",
          boxOfficeCookie,
          "GET",
          undefined,
          "http://bravo.localhost",
        )
      ).status,
    ).toBe(403);

    // Box Office reads timezone, filtered ticketed events, orders, will-call CSV, event artwork,
    // resends confirmation, and validates scans.
    expect((await call("/api/organization/calendar-settings", boxOfficeCookie)).status).toBe(200);

    const eventsRes = await call("/api/organization/events", boxOfficeCookie);
    expect(eventsRes.status).toBe(200);
    const eventsPayload = await eventsRes.json<{
      events: readonly { readonly id: string; readonly title: string }[];
    }>();
    expect(eventsPayload.events.map((item) => item.id)).toEqual([performance.id]);

    const ordersRes = await call("/api/organization/tickets/orders", boxOfficeCookie);
    expect(ordersRes.status).toBe(200);
    const ordersPayload = organizationTicketOrdersResponseSchema.parse(await ordersRes.json());
    expect(ordersPayload.orders.some((order) => order.id === purchaseId)).toBe(true);

    const willCallRes = await call(
      `/api/organization/tickets/will-call?eventId=${encodeURIComponent(performance.id)}`,
      boxOfficeCookie,
    );
    expect(willCallRes.status).toBe(200);
    expect(await willCallRes.text()).toContain("Pat Patron");

    expect(
      (
        await call(
          `/api/organization/tickets/${purchaseId}/confirmation`,
          boxOfficeCookie,
          "POST",
          {},
        )
      ).status,
    ).toBe(200);

    const scanRes = await call("/api/organization/tickets/scan", boxOfficeCookie, "POST", {
      eventId: performance.id,
      token: receipt.scanToken,
    });
    expect(scanRes.status).toBe(200);
    expect(await scanRes.json()).toMatchObject({ buyerName: "Pat Patron", valid: true });

    expect(
      (await call(`/api/organization/files/${eventGraphicFileId}`, boxOfficeCookie)).status,
    ).toBe(200);
    expect((await call(`/api/organization/files/${privateFileId}`, boxOfficeCookie)).status).toBe(
      404,
    );

    // Refunds, bundles, discount codes, confirmation wording, website, and admin/member routes are denied.
    for (const [method, path, body] of [
      ["POST", `/api/organization/tickets/${purchaseId}/refund`, undefined],
      ["GET", "/api/organization/tickets/bundles", undefined],
      ["GET", "/api/organization/tickets/discount-codes", undefined],
      ["GET", "/api/organization/ticket-confirmation-settings", undefined],
      ["GET", "/api/organization/website", undefined],
      ["GET", "/api/organization/invitations", undefined],
      ["GET", "/api/organization/members", undefined],
      ["PUT", `/api/organization/members/${membership.id}/box-office-access`, { enabled: true }],
    ] as const) {
      expect((await call(path, boxOfficeCookie, method, body)).status, `${method} ${path}`).toBe(
        403,
      );
    }

    // Granting Box Office to an existing regular member preserves their Member role on grant and revoke.
    const memberEmail = "regular.singer.boxoffice@example.test";
    const memberInviteRes = await call("/api/organization/invitations", adminCookie, "POST", {
      email: memberEmail,
      role: "member",
    });
    const { id: memberInviteId } = organizationInvitationResponseSchema.parse(
      await memberInviteRes.json(),
    );
    const memberCookie = await signInEmail(memberEmail, ALPHA_AUTH_ORIGIN);
    expect(
      (await call(`/api/organization/invitations/${memberInviteId}/accept`, memberCookie, "POST"))
        .status,
    ).toBe(200);
    const memberRow = await testEnv.CONTROL_DB.prepare(
      "SELECT m.id FROM member m JOIN user u ON u.id = m.userId WHERE u.email = ?",
    )
      .bind(memberEmail)
      .first<{ id: string }>();
    if (!memberRow) throw new Error("Member row was not created");

    expect((await call("/api/organization/tickets/orders", memberCookie)).status).toBe(403);
    expect(
      (
        await call(
          `/api/organization/members/${memberRow.id}/box-office-access`,
          adminCookie,
          "PUT",
          { enabled: true },
        )
      ).status,
    ).toBe(200);
    expect((await call("/api/organization/tickets/orders", memberCookie)).status).toBe(200);
    expect(
      (await call(`/api/organization/tickets/${purchaseId}/refund`, memberCookie, "POST")).status,
    ).toBe(403);
    expect(
      (
        await call(
          `/api/organization/members/${memberRow.id}/box-office-access`,
          adminCookie,
          "PUT",
          { enabled: false },
        )
      ).status,
    ).toBe(200);
    expect((await call("/api/organization/tickets/orders", memberCookie)).status).toBe(403);
    expect((await call("/api/organization/auth-status", memberCookie)).status).toBe(200);

    // Revoking standalone Box Office removes the Membership.
    expect(
      (
        await call(
          `/api/organization/members/${membership.id}/box-office-access`,
          adminCookie,
          "PUT",
          { enabled: false },
        )
      ).status,
    ).toBe(200);
    expect((await call("/api/organization/tickets/orders", boxOfficeCookie)).status).toBe(403);
    expect(
      (await call(`/api/organization/invitations/${inviteId}/accept`, boxOfficeCookie, "POST"))
        .status,
    ).toBe(404);
  });

  it("excludes expired invitations before pagination for ISO and numeric dates", async () => {
    await seedInvitedUser();
    await seedInvitationOrganizations();
    const sessionCookie = await signInInvitedUser(ALPHA_AUTH_ORIGIN);
    const now = Date.now();
    const expiredAt = now - 60_000;
    const activeAt = now + 60_000;
    const rows = [
      ...Array.from({ length: 51 }, (_, index) => ({
        id: `expired-iso-${String(index)}`,
        expiresAt: new Date(expiredAt).toISOString(),
      })),
      { id: "expired-numeric", expiresAt: expiredAt },
      { id: "cutoff-iso", expiresAt: new Date(now).toISOString() },
      { id: "cutoff-numeric", expiresAt: now },
      { id: "active-iso", expiresAt: new Date(activeAt).toISOString() },
      { id: "active-numeric", expiresAt: activeAt },
    ];
    await testEnv.CONTROL_DB.batch(
      rows.map(({ id, expiresAt }) =>
        testEnv.CONTROL_DB.prepare(
          `INSERT INTO invitation
            (id, organizationId, email, role, status, expiresAt, createdAt, inviterId)
           VALUES (?, ?, ?, 'member', 'pending', ?, ?, ?)`,
        ).bind(id, "organization-alpha", INVITED_EMAIL, expiresAt, now, "user-invited-member"),
      ),
    );
    const response = await fetchWorker(
      authRequest(
        "/api/organization/invitations",
        { headers: { cookie: sessionCookie } },
        ALPHA_AUTH_ORIGIN,
      ),
    );
    expect(response.status).toBe(200);
    const result = organizationInvitationsResponseSchema.parse(await response.json());
    expect(result.invitations.map(({ id }) => id).sort()).toEqual(["active-iso", "active-numeric"]);
    expect(result.invitations.map(({ expiresAt }) => expiresAt)).toEqual([
      new Date(activeAt).toISOString(),
      new Date(activeAt).toISOString(),
    ]);
    expect(result.truncated).toBe(false);
  });

  it("explains application-wide suppression before creating an invitation", async () => {
    await seedInvitedUser();
    await seedInvitationOrganizations();
    const inviterCookie = await signInInvitedUser(ALPHA_AUTH_ORIGIN);
    await testEnv.CONTROL_DB.prepare(
      `INSERT INTO email_recipient_suppressions
          (email_normalized, reason, source_event_id, provider_message_id, detail, active, created_at, updated_at)
         VALUES (?, 'bounce', ?, ?, ?, 1, ?, ?)`,
    )
      .bind(
        "suppressed@example.test",
        "event-invitation-guard",
        "provider-invitation-guard",
        "Mailbox unavailable",
        "2026-08-06T12:00:00.000Z",
        "2026-08-06T12:00:00.000Z",
      )
      .run();

    const response = await fetchWorker(
      authRequest(
        "/api/organization/invitations",
        {
          body: JSON.stringify({ email: "SUPPRESSED@example.test", role: "member" }),
          headers: { cookie: inviterCookie },
          method: "POST",
        },
        ALPHA_AUTH_ORIGIN,
      ),
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: "email_recipient_suppressed",
      message: expect.stringContaining("Platform Administrator"),
    });
    await expect(
      testEnv.CONTROL_DB.prepare("SELECT COUNT(*) AS count FROM invitation WHERE email = ?")
        .bind("suppressed@example.test")
        .first(),
    ).resolves.toEqual({ count: 0 });
  });

  it("creates a pending identity that can sign in and accept its invitation", async () => {
    await seedInvitedUser();
    await seedInvitationOrganizations();
    const inviterCookie = await signInInvitedUser(ALPHA_AUTH_ORIGIN);
    const invitedEmail = "new.member@example.test";

    const invitationResponse = await fetchWorker(
      authRequest(
        "/api/organization/invitations",
        {
          body: JSON.stringify({ email: invitedEmail, role: "member" }),
          headers: { cookie: inviterCookie },
          method: "POST",
        },
        ALPHA_AUTH_ORIGIN,
      ),
    );
    expect(invitationResponse.status).toBe(201);
    const invitation = organizationInvitationResponseSchema.parse(await invitationResponse.json());
    expect(invitation.status).toBe("pending");
    const invitationEmail = readCapturedPlatformEmailsForTest().find(
      (message) => message.kind === "organization-invitation" && message.recipient === invitedEmail,
    );
    expect(invitationEmail?.text).toContain(
      `http://alpha.localhost/accept-invitation?id=${invitation.id}`,
    );
    expect(invitationEmail?.fromName).toBe("Organization Alpha");

    const wrongRecipientDetailsResponse = await fetchWorker(
      authRequest(
        `/api/organization/invitations/${encodeURIComponent(invitation.id)}`,
        { headers: { cookie: inviterCookie } },
        ALPHA_AUTH_ORIGIN,
      ),
    );
    expect(wrongRecipientDetailsResponse.status).toBe(404);

    const pendingUser = await testEnv.CONTROL_DB.prepare(
      "SELECT id, emailVerified FROM user WHERE email = ?",
    )
      .bind(invitedEmail)
      .first<{ emailVerified: number; id: string }>();
    expect(pendingUser).toMatchObject({ emailVerified: 0 });

    const invitedCookie = await signInEmail(invitedEmail, ALPHA_AUTH_ORIGIN);
    const crossOrganizationResponse = await fetchWorker(
      authRequest(
        `/api/organization/invitations/${encodeURIComponent(invitation.id)}`,
        { headers: { cookie: invitedCookie } },
        "http://bravo.localhost",
      ),
    );
    expect(crossOrganizationResponse.status).toBe(404);

    const invitationDetailsResponse = await fetchWorker(
      authRequest(
        `/api/organization/invitations/${encodeURIComponent(invitation.id)}`,
        { headers: { cookie: invitedCookie } },
        ALPHA_AUTH_ORIGIN,
      ),
    );
    expect(invitationDetailsResponse.status).toBe(200);
    expect(
      organizationInvitationDetailsSchema.parse(await invitationDetailsResponse.json()),
    ).toMatchObject({
      email: invitedEmail,
      id: invitation.id,
      organizationId: "organization-alpha",
      organizationName: "Organization Alpha",
      profileMatchStatus: "no_match",
      role: "member",
    });
    const acceptResponse = await fetchWorker(
      authRequest(
        `/api/organization/invitations/${encodeURIComponent(invitation.id)}/accept`,
        {
          headers: { cookie: invitedCookie },
          method: "POST",
        },
        ALPHA_AUTH_ORIGIN,
      ),
    );
    expect(acceptResponse.status).toBe(200);
    expect(
      organizationInvitationActionResponseSchema.parse(await acceptResponse.json()),
    ).toMatchObject({
      id: invitation.id,
      profileLinkStatus: "no_match",
      status: "accepted",
    });
    await expect(
      testEnv.CONTROL_DB.prepare("SELECT role FROM member WHERE organizationId = ? AND userId = ?")
        .bind("organization-alpha", pendingUser?.id)
        .first(),
    ).resolves.toEqual({ role: "member" });
    const membership = await testEnv.CONTROL_DB.prepare(
      "SELECT id FROM member WHERE organizationId = ? AND userId = ?",
    )
      .bind("organization-alpha", pendingUser?.id)
      .first<{ id: string }>();
    if (!membership) throw new Error("Member Membership was not created");
    const get = (path: string) =>
      fetchWorker(authRequest(path, { headers: { cookie: invitedCookie } }, ALPHA_AUTH_ORIGIN));
    const grant = (enabled: boolean) =>
      fetchWorker(
        authRequest(
          `/api/organization/members/${membership.id}/website-access`,
          { body: JSON.stringify({ enabled }), headers: { cookie: inviterCookie }, method: "PUT" },
          ALPHA_AUTH_ORIGIN,
        ),
      );
    expect((await get("/api/organization/website")).status).toBe(403);
    expect((await grant(true)).status).toBe(200);
    expect((await get("/api/organization/website")).status).toBe(200);
    expect((await get("/api/organization/events")).status).toBe(200);
    expect((await get("/api/organization/members")).status).toBe(403);
    expect(await (await get("/api/organization/auth-status")).json()).toMatchObject({
      role: "member",
      websiteEditor: true,
    });
    expect((await grant(false)).status).toBe(200);
    expect((await get("/api/organization/events")).status).toBe(200);
    expect((await get("/api/organization/website")).status).toBe(403);
    await expect(
      testEnv.CONTROL_DB.prepare(
        `SELECT action FROM platform_audit_events
         WHERE target_id = ? ORDER BY occurred_at`,
      )
        .bind(invitation.id)
        .all(),
    ).resolves.toMatchObject({
      results: [
        { action: "organization.invitation.created" },
        { action: "organization.invitation.accepted" },
      ],
    });
  });

  it("links a first-time account to one existing Profile after invite verification", async () => {
    await seedInvitedUser();
    await seedInvitationOrganizations();
    const inviterCookie = await signInInvitedUser(ALPHA_AUTH_ORIGIN);
    const invitedEmail = "first.time.singer@example.test";
    const profileResponse = await fetchWorker(
      authRequest(
        "/api/organization/profiles",
        {
          body: JSON.stringify({
            displayName: "First Time Singer",
            email: invitedEmail,
            voicePart: "Soprano 1",
          }),
          headers: { cookie: inviterCookie },
          method: "POST",
        },
        ALPHA_AUTH_ORIGIN,
      ),
    );
    expect(profileResponse.status).toBe(201);
    const profile = organizationProfileResponseSchema.parse(await profileResponse.json());
    const invitationResponse = await fetchWorker(
      authRequest(
        "/api/organization/invitations",
        {
          body: JSON.stringify({ email: invitedEmail, role: "member" }),
          headers: { cookie: inviterCookie },
          method: "POST",
        },
        ALPHA_AUTH_ORIGIN,
      ),
    );
    expect(invitationResponse.status).toBe(201);
    const invitation = organizationInvitationResponseSchema.parse(await invitationResponse.json());
    const invitedCookie = await signInEmail(invitedEmail, ALPHA_AUTH_ORIGIN);

    const acceptResponse = await fetchWorker(
      authRequest(
        `/api/organization/invitations/${encodeURIComponent(invitation.id)}/accept`,
        { headers: { cookie: invitedCookie }, method: "POST" },
        ALPHA_AUTH_ORIGIN,
      ),
    );
    expect(
      organizationInvitationActionResponseSchema.parse(await acceptResponse.json()),
    ).toMatchObject({
      profileLinkStatus: "linked",
      status: "accepted",
    });
    await expect(
      testEnv.CONTROL_DB.prepare(
        `SELECT member.profileId FROM member
         JOIN user ON user.id = member.userId
         WHERE member.organizationId = 'organization-alpha' AND user.email = ? LIMIT 1`,
      )
        .bind(invitedEmail)
        .first(),
    ).resolves.toEqual({ profileId: profile.id });
  });

  it("automatically creates and links a Profile when an administrator accepts an invitation without a matching roster contact", async () => {
    await seedInvitedUser();
    await seedInvitationOrganizations();
    const inviterCookie = await signInInvitedUser(ALPHA_AUTH_ORIGIN);
    const newAdminEmail = "brand.new.admin@example.test";
    const invitationResponse = await fetchWorker(
      authRequest(
        "/api/organization/invitations",
        {
          body: JSON.stringify({ email: newAdminEmail, role: "administrator" }),
          headers: { cookie: inviterCookie },
          method: "POST",
        },
        ALPHA_AUTH_ORIGIN,
      ),
    );
    expect(invitationResponse.status).toBe(201);
    const invitation = organizationInvitationResponseSchema.parse(await invitationResponse.json());
    const invitedCookie = await signInEmail(newAdminEmail, ALPHA_AUTH_ORIGIN);

    const acceptResponse = await fetchWorker(
      authRequest(
        `/api/organization/invitations/${encodeURIComponent(invitation.id)}/accept`,
        { headers: { cookie: invitedCookie }, method: "POST" },
        ALPHA_AUTH_ORIGIN,
      ),
    );
    expect(acceptResponse.status).toBe(200);
    expect(
      organizationInvitationActionResponseSchema.parse(await acceptResponse.json()),
    ).toMatchObject({
      id: invitation.id,
      profileLinkStatus: "linked",
      status: "accepted",
    });

    const memberRow = await testEnv.CONTROL_DB.prepare(
      `SELECT member.id, member.role, member.profileId, user.name
       FROM member
       JOIN user ON user.id = member.userId
       WHERE member.organizationId = 'organization-alpha' AND user.email = ? LIMIT 1`,
    )
      .bind(newAdminEmail)
      .first<{ id: string; role: string; profileId: string; name: string }>();

    expect(memberRow).toBeDefined();
    expect(memberRow?.role).toBe("admin");
    expect(memberRow?.profileId).toBeTruthy();

    await runInDurableObject<OrganizationStore, undefined>(
      testEnv.ORGANIZATION_STORE.get(testEnv.ORGANIZATION_STORE.idFromName("organization-alpha")),
      (_instance, state) => {
        const rows = state.storage.sql
          .exec(
            `SELECT id, display_name AS displayName, receive_admin_notifications AS receiveAdminNotifications,
                    receive_rsvp_decline_notices AS receiveRsvpDeclineNotices
             FROM profiles WHERE id = ?`,
            memberRow?.profileId,
          )
          .toArray();
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({
          id: memberRow?.profileId,
          receiveAdminNotifications: 1,
          receiveRsvpDeclineNotices: 1,
        });
      },
    );
  });

  it("accepts an invitation without linking an archived Profile", async () => {
    await seedInvitedUser();
    await seedInvitationOrganizations();
    const inviterCookie = await signInInvitedUser(ALPHA_AUTH_ORIGIN);
    const invitedEmail = "archived.singer@example.test";
    const profileResponse = await fetchWorker(
      authRequest(
        "/api/organization/profiles",
        {
          body: JSON.stringify({ displayName: "Archived Singer", email: invitedEmail }),
          headers: { cookie: inviterCookie },
          method: "POST",
        },
        ALPHA_AUTH_ORIGIN,
      ),
    );
    expect(profileResponse.status).toBe(201);
    const profile = organizationProfileResponseSchema.parse(await profileResponse.json());
    await runInDurableObject<OrganizationStore, undefined>(
      testEnv.ORGANIZATION_STORE.get(testEnv.ORGANIZATION_STORE.idFromName("organization-alpha")),
      (_instance, state) => {
        state.storage.sql.exec(
          "UPDATE profiles SET global_status = 'Inactive', hidden = 1 WHERE id = ?",
          profile.id,
        );
      },
    );
    const invitationResponse = await fetchWorker(
      authRequest(
        "/api/organization/invitations",
        {
          body: JSON.stringify({ email: invitedEmail, role: "member" }),
          headers: { cookie: inviterCookie },
          method: "POST",
        },
        ALPHA_AUTH_ORIGIN,
      ),
    );
    const invitation = organizationInvitationResponseSchema.parse(await invitationResponse.json());
    const invitedCookie = await signInEmail(invitedEmail, ALPHA_AUTH_ORIGIN);
    const detailsResponse = await fetchWorker(
      authRequest(
        `/api/organization/invitations/${encodeURIComponent(invitation.id)}`,
        { headers: { cookie: invitedCookie } },
        ALPHA_AUTH_ORIGIN,
      ),
    );
    expect(
      organizationInvitationDetailsSchema.parse(await detailsResponse.json()).profileMatchStatus,
    ).toBe("review_required");

    const acceptResponse = await fetchWorker(
      authRequest(
        `/api/organization/invitations/${encodeURIComponent(invitation.id)}/accept`,
        { headers: { cookie: invitedCookie }, method: "POST" },
        ALPHA_AUTH_ORIGIN,
      ),
    );
    expect(
      organizationInvitationActionResponseSchema.parse(await acceptResponse.json()),
    ).toMatchObject({
      profileLinkStatus: "review_required",
      status: "accepted",
    });
    await expect(
      testEnv.CONTROL_DB.prepare(
        `SELECT member.profileId FROM member
         JOIN user ON user.id = member.userId
         WHERE member.organizationId = 'organization-alpha' AND user.email = ? LIMIT 1`,
      )
        .bind(invitedEmail)
        .first(),
    ).resolves.toEqual({ profileId: null });
    await expect(
      runInDurableObject<OrganizationStore, number>(
        testEnv.ORGANIZATION_STORE.get(testEnv.ORGANIZATION_STORE.idFromName("organization-alpha")),
        (_instance, state) =>
          state.storage.sql
            .exec<{ readonly count: number }>("SELECT COUNT(*) AS count FROM profiles")
            .one().count,
      ),
    ).resolves.toBe(1);
  });

  it("links a verified multi-Organization account to the exact existing Alpha Profile", async () => {
    await seedInvitedUser();
    await seedInvitationOrganizations();
    const invitedEmail = "existing.singer@example.test";
    const now = Date.now();
    await testEnv.CONTROL_DB.batch([
      testEnv.CONTROL_DB.prepare(
        `INSERT INTO user
          (id, name, email, emailVerified, createdAt, updatedAt, twoFactorEnabled)
         VALUES (?, ?, ?, 1, ?, ?, 0)`,
      ).bind("user-existing-singer", "Existing Singer", invitedEmail, now, now),
      testEnv.CONTROL_DB.prepare(
        `INSERT INTO member (id, organizationId, userId, role, createdAt)
         VALUES (?, ?, ?, 'member', ?)`,
      ).bind("member-bravo-existing-singer", "organization-bravo", "user-existing-singer", now),
    ]);

    const inviterCookie = await signInInvitedUser(ALPHA_AUTH_ORIGIN);
    const profileResponse = await fetchWorker(
      authRequest(
        "/api/organization/profiles",
        {
          body: JSON.stringify({
            displayName: "Saved Singer Name",
            email: invitedEmail.toUpperCase(),
            phone: "555-0182",
            voicePart: "Alto 1",
          }),
          headers: { cookie: inviterCookie },
          method: "POST",
        },
        ALPHA_AUTH_ORIGIN,
      ),
    );
    expect(profileResponse.status).toBe(201);
    const profile = organizationProfileResponseSchema.parse(await profileResponse.json());
    const organizationStub = testEnv.ORGANIZATION_STORE.get(
      testEnv.ORGANIZATION_STORE.idFromName("organization-alpha"),
    );
    await runInDurableObject<OrganizationStore, undefined>(organizationStub, (_instance, state) => {
      const at = "2026-01-02T12:00:00.000Z";
      state.storage.sql.exec(
        `UPDATE profiles
         SET global_status = 'Inactive', hidden = 0, show_in_directory = 0,
             notes = 'Saved note', do_not_email = 1
         WHERE id = ?`,
        profile.id,
      );
      state.storage.sql.exec(
        `INSERT INTO events (id, title, type, starts_at, created_at, updated_at)
         VALUES ('existing-profile-history', 'History Event', 'Performance', ?, ?, ?)`,
        at,
        at,
        at,
      );
      state.storage.sql.exec(
        `INSERT INTO event_rosters
          (event_id, profile_id, rsvp, attendance, created_at, updated_at)
         VALUES ('existing-profile-history', ?, 'Yes', 'Present', ?, ?)`,
        profile.id,
        at,
        at,
      );
    });

    const beforeProfile = await runInDurableObject<OrganizationStore, unknown>(
      organizationStub,
      (_instance, state) =>
        state.storage.sql
          .exec(
            `SELECT display_name, phone, voice_part, global_status, hidden, show_in_directory,
                    notes, do_not_email,
                    (SELECT normalized_email FROM contacts c WHERE c.profile_id = profiles.id
                     ORDER BY c.created_at, c.id LIMIT 1) AS normalized_email,
                    (SELECT COUNT(*) FROM event_rosters r WHERE r.profile_id = profiles.id) AS history_rows
             FROM profiles WHERE id = ?`,
            profile.id,
          )
          .one(),
    );

    const invitationResponse = await fetchWorker(
      authRequest(
        "/api/organization/invitations",
        {
          body: JSON.stringify({ email: invitedEmail, role: "member" }),
          headers: { cookie: inviterCookie },
          method: "POST",
        },
        ALPHA_AUTH_ORIGIN,
      ),
    );
    expect(invitationResponse.status).toBe(201);
    const invitation = organizationInvitationResponseSchema.parse(await invitationResponse.json());
    const invitedCookie = await signInEmail(invitedEmail, ALPHA_AUTH_ORIGIN);

    const detailsResponse = await fetchWorker(
      authRequest(
        `/api/organization/invitations/${encodeURIComponent(invitation.id)}`,
        { headers: { cookie: invitedCookie } },
        ALPHA_AUTH_ORIGIN,
      ),
    );
    expect(organizationInvitationDetailsSchema.parse(await detailsResponse.json())).toMatchObject({
      profileMatchStatus: "will_link",
      status: "pending",
    });

    const acceptResponse = await fetchWorker(
      authRequest(
        `/api/organization/invitations/${encodeURIComponent(invitation.id)}/accept`,
        { headers: { cookie: invitedCookie }, method: "POST" },
        ALPHA_AUTH_ORIGIN,
      ),
    );
    expect(
      organizationInvitationActionResponseSchema.parse(await acceptResponse.json()),
    ).toMatchObject({
      id: invitation.id,
      profileLinkStatus: "linked",
      status: "accepted",
    });
    await expect(
      testEnv.CONTROL_DB.prepare(
        `SELECT profileId FROM member
         WHERE organizationId = 'organization-alpha' AND userId = ?`,
      )
        .bind("user-existing-singer")
        .first(),
    ).resolves.toEqual({ profileId: profile.id });
    await expect(
      testEnv.CONTROL_DB.prepare("SELECT role FROM member WHERE id = ?")
        .bind("member-bravo-existing-singer")
        .first(),
    ).resolves.toEqual({ role: "member" });
    await expect(
      testEnv.CONTROL_DB.prepare(
        `SELECT action FROM platform_audit_events
         WHERE organization_id = ? AND actor_user_id = ?
           AND action = 'organization.membership.profile_auto_linked' LIMIT 1`,
      )
        .bind("organization-alpha", "user-existing-singer")
        .first<{ action: string }>(),
    ).resolves.toEqual({ action: "organization.membership.profile_auto_linked" });

    const afterProfile = await runInDurableObject<OrganizationStore, unknown>(
      organizationStub,
      (_instance, state) =>
        state.storage.sql
          .exec(
            `SELECT display_name, phone, voice_part, global_status, hidden, show_in_directory,
                    notes, do_not_email,
                    (SELECT normalized_email FROM contacts c WHERE c.profile_id = profiles.id
                     ORDER BY c.created_at, c.id LIMIT 1) AS normalized_email,
                    (SELECT COUNT(*) FROM event_rosters r WHERE r.profile_id = profiles.id) AS history_rows
             FROM profiles WHERE id = ?`,
            profile.id,
          )
          .one(),
    );
    expect(afterProfile).toEqual(beforeProfile);
  });

  it("blocks native Organization HTTP mutations and lists and cancels only host-bound invitations", async () => {
    await seedInvitedUser();
    await seedInvitationOrganizations();
    const sessionCookie = await signInInvitedUser(ALPHA_AUTH_ORIGIN);

    const nativeBypassResponse = await fetchWorker(
      authRequest(
        "/api/auth/organization/invite-member",
        {
          body: JSON.stringify({
            email: "native-bypass@example.test",
            organizationId: "organization-bravo",
            role: "admin",
          }),
          headers: { cookie: sessionCookie },
          method: "POST",
        },
        ALPHA_AUTH_ORIGIN,
      ),
    );
    expect(nativeBypassResponse.status).toBe(404);

    const firstInvitationResponse = await fetchWorker(
      authRequest(
        "/api/organization/invitations",
        {
          body: JSON.stringify({ email: "cancel.me@example.test", role: "administrator" }),
          headers: { cookie: sessionCookie },
          method: "POST",
        },
        ALPHA_AUTH_ORIGIN,
      ),
    );
    const firstInvitation = organizationInvitationResponseSchema.parse(
      await firstInvitationResponse.json(),
    );
    await testEnv.CONTROL_DB.prepare(
      `INSERT INTO invitation
        (id, organizationId, email, role, status, expiresAt, createdAt, inviterId)
       VALUES (?, ?, ?, ?, 'pending', ?, ?, ?)`,
    )
      .bind(
        "invitation-bravo-hidden",
        "organization-bravo",
        "hidden@example.test",
        "member",
        Date.now() + 60_000,
        Date.now(),
        "user-invited-member",
      )
      .run();

    const listResponse = await fetchWorker(
      authRequest(
        "/api/organization/invitations",
        { headers: { cookie: sessionCookie } },
        ALPHA_AUTH_ORIGIN,
      ),
    );
    expect(listResponse.status).toBe(200);
    expect(organizationInvitationsResponseSchema.parse(await listResponse.json())).toMatchObject({
      invitations: [
        {
          email: "cancel.me@example.test",
          id: firstInvitation.id,
          role: "administrator",
          status: "pending",
        },
      ],
      truncated: false,
    });

    const crossOrganizationCancelResponse = await fetchWorker(
      authRequest(
        `/api/organization/invitations/${encodeURIComponent(firstInvitation.id)}`,
        { headers: { cookie: sessionCookie }, method: "DELETE" },
        "http://bravo.localhost",
      ),
    );
    expect(crossOrganizationCancelResponse.status).toBe(403);

    const cancelResponse = await fetchWorker(
      authRequest(
        `/api/organization/invitations/${encodeURIComponent(firstInvitation.id)}`,
        { headers: { cookie: sessionCookie }, method: "DELETE" },
        ALPHA_AUTH_ORIGIN,
      ),
    );
    expect(cancelResponse.status).toBe(200);
    expect(
      organizationInvitationActionResponseSchema.parse(await cancelResponse.json()),
    ).toMatchObject({ id: firstInvitation.id, status: "canceled" });
    await expect(
      testEnv.CONTROL_DB.prepare("SELECT status FROM invitation WHERE id = ?")
        .bind(firstInvitation.id)
        .first(),
    ).resolves.toEqual({ status: "canceled" });
    await expect(
      testEnv.CONTROL_DB.prepare("SELECT COUNT(*) AS count FROM invitation WHERE email = ?")
        .bind("native-bypass@example.test")
        .first(),
    ).resolves.toEqual({ count: 0 });
  });

  it("lets the verified recipient decline without creating a membership", async () => {
    await seedInvitedUser();
    await seedInvitationOrganizations();
    const inviterCookie = await signInInvitedUser(ALPHA_AUTH_ORIGIN);
    const invitedEmail = "declining.member@example.test";
    const invitationResponse = await fetchWorker(
      authRequest(
        "/api/organization/invitations",
        {
          body: JSON.stringify({ email: invitedEmail, role: "member" }),
          headers: { cookie: inviterCookie },
          method: "POST",
        },
        ALPHA_AUTH_ORIGIN,
      ),
    );
    const invitation = organizationInvitationResponseSchema.parse(await invitationResponse.json());
    const recipientCookie = await signInEmail(invitedEmail, ALPHA_AUTH_ORIGIN);

    const rejectResponse = await fetchWorker(
      authRequest(
        `/api/organization/invitations/${encodeURIComponent(invitation.id)}/reject`,
        { headers: { cookie: recipientCookie }, method: "POST" },
        ALPHA_AUTH_ORIGIN,
      ),
    );
    expect(rejectResponse.status).toBe(200);
    expect(
      organizationInvitationActionResponseSchema.parse(await rejectResponse.json()),
    ).toMatchObject({ id: invitation.id, status: "rejected" });
    await expect(
      testEnv.CONTROL_DB.prepare("SELECT status FROM invitation WHERE id = ?")
        .bind(invitation.id)
        .first(),
    ).resolves.toEqual({ status: "rejected" });
    await expect(
      testEnv.CONTROL_DB.prepare(
        `SELECT COUNT(*) AS count FROM member m
         INNER JOIN user u ON u.id = m.userId
         WHERE m.organizationId = ? AND u.email = ?`,
      )
        .bind("organization-alpha", invitedEmail)
        .first(),
    ).resolves.toEqual({ count: 0 });
  });

  it.each(["ISO", "numeric"] as const)(
    "rejects an expired %s invitation without creating a membership",
    async (dateFormat) => {
      await seedInvitedUser();
      await seedInvitationOrganizations();
      await testEnv.CONTROL_DB.prepare("DELETE FROM member WHERE userId = ?")
        .bind("user-invited-member")
        .run();
      const sessionCookie = await signInInvitedUser(ALPHA_AUTH_ORIGIN);
      await testEnv.CONTROL_DB.prepare(
        `INSERT INTO invitation
        (id, organizationId, email, role, status, expiresAt, createdAt, inviterId)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          "invitation-expired",
          "organization-alpha",
          INVITED_EMAIL,
          "member",
          "pending",
          dateFormat === "ISO" ? new Date(Date.now() - 60_000).toISOString() : Date.now() - 60_000,
          Date.now() - 120_000,
          "user-invited-member",
        )
        .run();

      const response = await fetchWorker(
        authRequest(
          "/api/organization/invitations/invitation-expired/accept",
          {
            headers: { cookie: sessionCookie },
            method: "POST",
          },
          ALPHA_AUTH_ORIGIN,
        ),
      );

      expect(response.status).toBeGreaterThanOrEqual(400);
      await expect(
        testEnv.CONTROL_DB.prepare(
          "SELECT COUNT(*) AS count FROM member WHERE organizationId = ? AND userId = ?",
        )
          .bind("organization-alpha", "user-invited-member")
          .first(),
      ).resolves.toEqual({ count: 0 });
    },
  );

  it("keeps accept and reject host-bound against cross-organization replay", async () => {
    await seedInvitedUser();
    await seedInvitationOrganizations();
    const recipientCookie = await signInInvitedUser(ALPHA_AUTH_ORIGIN);
    await testEnv.CONTROL_DB.prepare(
      `INSERT INTO invitation
        (id, organizationId, email, role, status, expiresAt, createdAt, inviterId)
       VALUES (?, ?, ?, 'member', 'pending', ?, ?, ?)`,
    )
      .bind(
        "invitation-alpha-replay",
        "organization-alpha",
        INVITED_EMAIL,
        Date.now() + 60_000,
        Date.now(),
        "user-invited-member",
      )
      .run();

    for (const action of ["accept", "reject"] as const) {
      const replayResponse = await fetchWorker(
        authRequest(
          `/api/organization/invitations/invitation-alpha-replay/${action}`,
          {
            headers: { cookie: recipientCookie },
            method: "POST",
          },
          "http://unknown.localhost",
        ),
      );
      expect(replayResponse.status).toBe(404);
      await expect(replayResponse.json()).resolves.toMatchObject({
        code: "not_found",
        message: "The pending Organization invitation was not found.",
      });
    }

    const crossHostRejectResponse = await fetchWorker(
      authRequest(
        "/api/organization/invitations/invitation-alpha-replay/reject",
        { headers: { cookie: recipientCookie }, method: "POST" },
        "http://bravo.localhost",
      ),
    );
    expect(crossHostRejectResponse.status).toBe(404);

    await expect(
      testEnv.CONTROL_DB.prepare("SELECT status FROM invitation WHERE id = ?")
        .bind("invitation-alpha-replay")
        .first(),
    ).resolves.toEqual({ status: "pending" });

    const rejectResponse = await fetchWorker(
      authRequest(
        "/api/organization/invitations/invitation-alpha-replay/reject",
        { headers: { cookie: recipientCookie }, method: "POST" },
        ALPHA_AUTH_ORIGIN,
      ),
    );
    expect(rejectResponse.status).toBe(200);
    expect(
      organizationInvitationActionResponseSchema.parse(await rejectResponse.json()),
    ).toMatchObject({ id: "invitation-alpha-replay", status: "rejected" });
  });
});
