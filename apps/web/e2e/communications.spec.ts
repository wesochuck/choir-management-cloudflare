import AxeBuilder from "@axe-core/playwright";
import {
  communicationDraftRequestSchema,
  communicationMessageSchema,
  communicationSendRequestSchema,
  type CommunicationMessage,
} from "@choir/contracts";
import { futureIsoDate } from "@choir/testkit";
import { expect, test, type Page, type Route } from "@playwright/test";
import { setAppTheme } from "./fixtures/session";

const requestId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const organizationId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const eventId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const firstTemplateId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const secondTemplateId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const auditionTemplateId = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const donationTemplateId = "11111111-1111-4111-8111-111111111111";
const smsTemplateId = "55555555-5555-4555-8555-555555555555";
const historyMessageId = "22222222-2222-4222-8222-222222222222";
const queuedMessageId = "33333333-3333-4333-8333-333333333333";
const secondQueuedMessageId = "44444444-4444-4444-8444-444444444444";

test("reviews and cancels a stale ticket notification through the interface", async ({
  page,
}, testInfo) => {
  let canceled = false;
  const notificationId = "99999999-9999-4999-8999-999999999999";
  const timestamp = "2026-09-22T05:18:00.000Z";
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/organization/communications/history") {
      await fulfillJson(route, {
        requestId,
        nextCursor: null,
        items: canceled
          ? []
          : [
              {
                kind: "automated",
                sortTimestamp: timestamp,
                scheduledMessage: {
                  id: notificationId,
                  eventId,
                  eventTitle: "Christmas Concert",
                  kind: "ticket_confirmation",
                  recipientCount: 1,
                  scheduledAt: timestamp,
                  status: "Queued",
                  subject: "Tickets confirmed: Christmas Concert",
                },
              },
            ],
      });
    } else if (path.endsWith(`/ticket-notifications/${notificationId}`)) {
      await fulfillJson(route, {
        id: notificationId,
        purchaseId: historyMessageId,
        buyerName: "Test Buyer",
        recipientEmail: "buyer@example.test",
        purchaseStatus: "refunded",
        refundedAt: timestamp,
        status: "processing",
        kind: "confirmation",
        scheduledAt: timestamp,
        updatedAt: timestamp,
        failureDetail: "Delivery job failed",
        providerStatus: null,
        providerMessageId: null,
        jobStatus: "failed",
        jobAttempts: 6,
        canCancel: true,
      });
    } else if (path.endsWith(`/ticket-notifications/${notificationId}/cancel`)) {
      expect(route.request().postDataJSON()).toEqual({ reason: "Refunded test order" });
      canceled = true;
      await fulfillJson(route, { canceled: true });
    } else await handleRoute(route, []);
  });
  await page.goto("/admin/communications?status=queued");
  await page.getByRole("button", { name: "View details", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Ticket notification details" });
  await expect(dialog.getByText("Test Buyer", { exact: true })).toBeVisible();
  await expect(dialog.getByText("refunded", { exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Cancel notification" })).toBeDisabled();
  await dialog.getByRole("button", { name: "Close", exact: true }).last().click();
  await page.addStyleTag({
    content: "*, *::before, *::after { transition: none !important; animation: none !important; }",
  });
  for (const theme of ["light", "dark"] as const) {
    await setAppTheme(page, theme);
    await page.getByRole("button", { name: "View details", exact: true }).click();
    await expect(dialog.getByText("Test Buyer", { exact: true })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    const accessibility = await new AxeBuilder({ page }).include('[role="dialog"]').analyze();
    expect(accessibility.violations).toEqual([]);
    await page.screenshot({
      path: `/tmp/ticket-notification-${testInfo.project.name}-${theme}.png`,
      fullPage: true,
    });
    if (theme === "light")
      await dialog.getByRole("button", { name: "Close", exact: true }).last().click();
  }
  await dialog.getByLabel("Cancellation reason").fill("Refunded test order");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(dialog.getByLabel("Cancellation reason")).toHaveValue("Refunded test order");
  await dialog.getByRole("button", { name: "Cancel notification" }).click();
  const confirmation = page.getByRole("dialog", {
    name: "Cancel ticket notification",
    exact: true,
  });
  await expect(confirmation.getByRole("button", { name: "Cancel", exact: true })).toBeVisible();
  await confirmation.getByRole("button", { name: "Cancel notification", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("No queued messages found.")).toBeVisible();
});

const session = {
  session: {
    activeOrganizationId: organizationId,
    createdAt: "2026-07-20T20:00:00.000Z",
    expiresAt: "2026-07-27T20:00:00.000Z",
    id: "session-communications",
    ipAddress: "192.0.2.40",
    token: "communications-token-not-displayed",
    updatedAt: "2026-07-20T20:00:00.000Z",
    userAgent: "Chromium browser",
    userId: "user-communications-admin",
  },
  user: {
    createdAt: "2026-07-20T19:00:00.000Z",
    email: "communications.admin@example.test",
    emailVerified: true,
    id: "user-communications-admin",
    image: null,
    name: "Communications Administrator",
    twoFactorEnabled: false,
    updatedAt: "2026-07-20T19:00:00.000Z",
  },
};

const queuedMessage = {
  audience: {
    eventId: null,
    globalStatuses: ["Active"],
    profileIds: [],
    rsvp: "All",
    targetAudiences: ["Members"],
    voiceParts: [],
  },
  channel: "Email",
  contentMarkdown: "Hello queued recipients.",
  createdAt: "2026-08-14T18:12:00.000Z",
  id: queuedMessageId,
  reach: { both: 0, email: 2, sms: 0, total: 2, unreachable: 0 },
  requestId,
  sentAt: null,
  status: "Queued",
  subject: "Queued announcement",
  updatedAt: "2026-08-14T18:12:00.000Z",
} as const;

async function fulfillJson(route: Route, body: unknown, status = 200): Promise<void> {
  await route.fulfill({ body: JSON.stringify(body), contentType: "application/json", status });
}

async function handleRoute(
  route: Route,
  previewBodies: unknown[],
  sendBodies: unknown[] = [],
): Promise<void> {
  const pathname = new URL(route.request().url()).pathname;
  if (pathname === "/api/public/projection") {
    await route.fulfill({ status: 404 });
    return;
  }
  if (pathname === "/api/organization/communications/reach-preview") {
    previewBodies.push(route.request().postDataJSON());
    await fulfillJson(route, {
      both: 0,
      email: 2,
      requestId,
      sms: 0,
      total: 2,
      unreachable: 0,
    });
    return;
  }
  if (pathname === "/api/organization/communications/send") {
    sendBodies.push(route.request().postDataJSON());
    await fulfillJson(route, queuedMessage, 202);
    return;
  }
  if (pathname === "/api/organization/communications/test-email") {
    await fulfillJson(route, { requestId, sent: true }, 202);
    return;
  }

  const responses: Record<string, unknown> = {
    "/api/account/organizations": {
      organizations: [
        {
          canonicalHostname: "communications.example.test",
          canonicalStatus: "active",
          lifecycleState: "active",
          name: "Communications Choir",
          organizationId,
          profileId: null,
          role: "administrator",
          slug: "communications",
        },
      ],
    },
    "/api/auth/get-session": session,
    "/api/health": {
      baseHostname: "localhost",
      environment: "local",
      requestId,
      service: "choir-management-cloudflare",
      status: "ok",
      version: "browser-test",
    },
    "/api/organization/auth-status": {
      mfaRequired: false,
      mfaVerifiedUntil: null,
      organizationId,
      requestId,
      role: "administrator",
      twoFactorEnabled: false,
      twoFactorVerified: false,
    },
    "/api/organization/communications/overview": {
      asOf: "2026-11-11T18:00:00.000Z",
      timezone: "America/New_York",
      drafts: [],
      recent: [],
      upcoming: [],
      attention: [],
      hasMore: { drafts: false, recent: false, upcoming: false, attention: false },
    },
    "/api/organization/communications": { messages: [], requestId },
    "/api/organization/communications/history": { items: [], nextCursor: null, requestId },
    "/api/organization/communications/scheduled": { messages: [], requestId },
    "/api/organization/communications/templates": {
      requestId,
      templates: [
        {
          channel: "Email",
          contentMarkdown: "Hello from the first template.",
          createdAt: "2026-07-20T20:00:00.000Z",
          id: firstTemplateId,
          isSystem: false,
          subject: "First template",
          title: "First template",
          updatedAt: "2026-07-20T20:00:00.000Z",
        },
        {
          channel: "Email",
          contentMarkdown: "Hello from the second template.",
          createdAt: "2026-07-20T20:00:00.000Z",
          id: secondTemplateId,
          isSystem: false,
          subject: "Second template",
          title: "Second template",
          updatedAt: "2026-07-20T20:00:00.000Z",
        },
        {
          channel: "Email",
          contentMarkdown: "Your audition is confirmed for {auditionDate}.",
          createdAt: "2026-07-20T20:00:00.000Z",
          id: auditionTemplateId,
          isSystem: true,
          subject: "Your audition is confirmed",
          title: "Audition Confirmed",
          updatedAt: "2026-07-20T20:00:00.000Z",
        },
        {
          channel: "Email",
          contentMarkdown: "Thank you for your donation to {organizationName}.",
          createdAt: "2026-07-20T20:00:00.000Z",
          id: donationTemplateId,
          isSystem: true,
          subject: "Donation receipt from {organizationName}",
          title: "Donation Payment Receipt",
          updatedAt: "2026-07-20T20:00:00.000Z",
        },
        {
          channel: "SMS",
          contentMarkdown: "Reminder: rehearsal starts at 7 PM.",
          createdAt: "2026-07-20T20:00:00.000Z",
          id: smsTemplateId,
          isSystem: false,
          subject: "",
          title: "Text reminder",
          updatedAt: "2026-07-20T20:00:00.000Z",
        },
      ],
    },
    "/api/organization/calendar-settings": { requestId, timezone: "America/New_York" },
    "/api/organization/events": {
      events: [
        {
          advancePriceCents: 0,
          callTime: "",
          createdAt: "2026-07-20T20:00:00.000Z",
          dayOfPriceCents: 0,
          details: "",
          doorsOpenTime: "",
          durationMinutes: null,
          id: eventId,
          isCanceled: false,
          isTicketingEnabled: false,
          location: "Main Hall",
          parentPerformanceId: null,
          publicDetails: "",
          publicGraphicFileId: null,
          publishOnWebsite: false,
          rsvpDeadlineAt: null,
          rsvpDeadlineDate: null,
          rsvpDeadlinePassed: false,
          rsvpFollowUpLeadHours: null,
          rsvpFollowUpMode: "inherit",
          rsvpSelfServiceOpen: true,
          setList: [],
          setListApproved: false,
          startsAt: "2026-08-20T23:00:00.000Z",
          ticketCapacity: null,
          title: "Browser Performance",
          type: "Performance",
          updatedAt: "2026-07-20T20:00:00.000Z",
          venueId: null,
        },
      ],
      requestId,
    },
    "/api/organization/module-state": {
      modules: [
        { enabled: true, id: "events" },
        { enabled: true, id: "people" },
        { enabled: true, id: "programs" },
      ],
    },
    "/api/organization/email-settings": {
      requestId,
      settings: {
        customDomain: null,
        customDomainStatus: "none",
        dnsRecords: [],
        fromName: null,
        lastCheckedAt: null,
        replyToEmail: null,
        verifiedAt: null,
      },
    },
    "/api/organization/provider-status": {
      brevo: { detail: "Sandbox provider", status: "ok" },
      emailSender: { fromEmail: null, fromName: null },
      environment: "local",
      externalEffectsMode: "fake",
      requestId,
      stripe: { detail: "Sandbox provider", status: "ok" },
    },
    "/api/organization/roster-configuration": {
      attendanceReportWarningThreshold: 3,
      onBreakTimeoutDays: 60,
      onBreakTimeoutEnabled: true,
      performerLabel: "Performer",
      requestId,
      rsvpExpiryEnabled: true,
      rsvpFollowUpEnabled: false,
      rsvpFollowUpLeadHours: 48,
      sections: [{ code: "S", color: "#1b4d3e", name: "Sopranos", trackOnly: false }],
      statusAutomationEnabled: false,
      statusAutomationMissThreshold: 3,
      statusAutomationRecoveryEnabled: true,
      voiceParts: [{ fullName: "Soprano 1", label: "S1", sectionCode: "S" }],
    },
    "/api/platform/mfa/status": {
      activePlatformAdministrator: false,
      enrollmentComplete: false,
      requestId,
      twoFactorEnabled: false,
    },
    "/api/setup/status": {
      allModulesConfigured: true,
      completedSteps: [],
      currentStep: null,
      launched: true,
      organizationId,
      organizationName: "Communications Choir",
    },
  };
  await fulfillJson(
    route,
    responses[pathname] ?? { code: "not_found", message: "Not found", requestId },
    responses[pathname] ? 200 : 404,
  );
}

async function editRecipients(page: Page): Promise<void> {
  const doneEditing = page.getByRole("button", { name: "Done editing", exact: true });
  const editButton = page.getByRole("button", { name: "Edit recipients", exact: true });
  await expect(doneEditing.or(editButton)).toBeVisible();
  if (!(await doneEditing.isVisible())) {
    await editButton.click();
  }
}

test("opens an attendee email with the event and Yes response selected", async ({
  page,
}, testInfo) => {
  const previewBodies: unknown[] = [];
  await page.route("**/api/**", (route) => handleRoute(route, previewBodies));
  await page.goto(`/admin/communications?tab=compose&attendeeEventId=${eventId}`);
  const recipients = page.locator(".communication-recipient-panel");
  const eventPicker = recipients.getByLabel("Event (optional)");
  const rsvpPicker = recipients.getByLabel("Member RSVP response");
  await expect(eventPicker).toHaveValue(eventId);
  await expect(recipients.getByLabel("Delivery channel")).toHaveValue("Email");
  await expect(recipients.getByRole("radio", { name: /^Members/i })).toBeChecked();
  await expect(recipients.getByRole("radio", { name: /Contacts & Lists/i })).not.toBeChecked();
  await expect(rsvpPicker).toBeVisible();
  await expect(rsvpPicker).toHaveValue("Yes");
  const eventBox = await eventPicker.boundingBox();
  const rsvpBox = await rsvpPicker.boundingBox();
  if (!eventBox || !rsvpBox) throw new Error("Event and RSVP controls must be visible");
  if (testInfo.project.use.isMobile) {
    expect(rsvpBox.y).toBeGreaterThan(eventBox.y + eventBox.height);
  } else {
    expect(rsvpBox.x).toBeGreaterThan(eventBox.x + eventBox.width);
    expect(Math.abs(rsvpBox.y - eventBox.y)).toBeLessThan(2);
  }
  await eventPicker.press("Tab");
  await expect(rsvpPicker).toBeFocused();
  await expect(page.getByLabel("Subject", { exact: true })).toHaveValue("");
  await expect(page.getByRole("textbox", { name: "Message body" })).toHaveText("");
  await expect
    .poll(() => previewBodies.at(-1))
    .toMatchObject({
      channel: "Email",
      audience: { eventId, rsvp: "Yes", targetAudiences: ["Members"] },
    });

  await rsvpPicker.selectOption("Pending");
  await expect
    .poll(() => previewBodies.at(-1))
    .toMatchObject({
      audience: { eventId, rsvp: "Pending" },
    });
  await eventPicker.selectOption({ label: "No event selected" });
  await expect(rsvpPicker).toBeHidden();
  const showPastEvents = recipients.getByRole("checkbox", { name: /Show past events/i });
  if (await showPastEvents.isVisible()) {
    await showPastEvents.check();
  }
  await eventPicker.selectOption(eventId);
  await expect(rsvpPicker).toHaveValue("Yes");
  await expect
    .poll(() => previewBodies.at(-1))
    .toMatchObject({ audience: { eventId, rsvp: "Yes" } });
});

test("preserves all selected audiences and automatically computes reach preview", async ({
  page,
}) => {
  const previewBodies: unknown[] = [];
  await page.route("**/api/**", (route) => handleRoute(route, previewBodies));

  await page.goto("/admin/communications?tab=compose");
  await expect(page.getByRole("button", { exact: true, name: "Messages" })).toHaveAttribute(
    "aria-current",
    "page",
  );

  await editRecipients(page);
  const recipientPanel = page.locator(".communication-recipient-panel");
  const membersRadio = recipientPanel.getByRole("radio", { name: /^Members/i });
  const contactsRadio = recipientPanel.getByRole("radio", { name: /Contacts & Lists/i });

  await expect(membersRadio).toBeChecked();
  const reachResponse = page.waitForResponse(
    (res) =>
      res.url().includes("/api/organization/communications/reach-preview") &&
      res.request().postData()?.includes('"Contacts"') === true,
  );
  await contactsRadio.check();
  await reachResponse;

  // Automatic reach calculation
  await expect(recipientPanel.getByRole("status")).toContainText("2 people can receive this email");
  await expect(contactsRadio).toBeChecked();
  await expect(membersRadio).not.toBeChecked();

  await expect
    .poll(() => previewBodies[previewBodies.length - 1])
    .toMatchObject({
      audience: { targetAudiences: ["Contacts"] },
    });
});

test("reviews and queues an event-specific ticket-holder service notice", async ({ page }) => {
  const previewBodies: unknown[] = [];
  const sendBodies: unknown[] = [];
  await page.route("**/api/**", (route) => handleRoute(route, previewBodies, sendBodies));

  await page.goto("/admin/communications?tab=compose");
  await editRecipients(page);
  const recipientPanel = page.locator(".communication-recipient-panel");
  const subject = page.getByLabel("Subject");
  const body = page.getByRole("textbox", { name: "Message body" });
  await subject.fill("Performance update");
  await body.fill("Your performance has been canceled.");

  await recipientPanel.getByRole("radio", { name: /Ticket-holder notice/i }).check();
  await expect(recipientPanel.getByLabel("Performance (required)")).toBeVisible();
  await expect(
    recipientPanel.getByText("Select the affected performance to contact its ticket holders."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Review & send" })).toBeDisabled();

  const serviceReach = page.waitForResponse(
    (response) =>
      response.url().includes("/api/organization/communications/reach-preview") &&
      response.request().postData()?.includes('"ticketBuyerMode":"ticket_service"') === true,
  );
  const showPastPerformances = recipientPanel.getByRole("checkbox", {
    name: /Show past performances/i,
  });
  if (await showPastPerformances.isVisible()) {
    await showPastPerformances.check();
  }
  await recipientPanel.getByLabel("Performance (required)").selectOption(eventId);
  await expect(recipientPanel.getByLabel("Member RSVP response")).toBeHidden();
  await serviceReach;
  await expect
    .poll(() => previewBodies[previewBodies.length - 1])
    .toMatchObject({
      audience: {
        eventId,
        rsvp: "All",
        targetAudiences: ["Ticket Buyers"],
        ticketBuyerMode: "ticket_service",
      },
      channel: "Email",
    });
  await expect(recipientPanel.getByRole("status")).toContainText(
    "2 ticket-holder recipients can receive this email",
  );

  await page.getByRole("button", { name: "Review & send" }).click();
  const review = page.getByRole("dialog", { name: "Review message" });
  await expect(review).toContainText("Important notice for current ticket holders");
  await expect(review).toContainText("paid ticket for the selected performance");
  await expect(review).toContainText("2 ticket-holder recipients can receive this email");
  await review.getByRole("button", { name: "Send to 2 recipients" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Message queued for 2 recipients." }),
  ).toBeVisible();
  expect(sendBodies).toHaveLength(1);
  expect(sendBodies[0]).toMatchObject({
    audience: {
      eventId,
      targetAudiences: ["Ticket Buyers"],
      ticketBuyerMode: "ticket_service",
    },
    channel: "Email",
  });
});

test("prepares an event promotion with past buyers and Contacts through shared Communications", async ({
  page,
}) => {
  const previewBodies: unknown[] = [];
  const draftBodies: ReturnType<typeof communicationDraftRequestSchema.parse>[] = [];
  const sendBodies: ReturnType<typeof communicationSendRequestSchema.parse>[] = [];
  const now = new Date().toISOString();
  const reach = {
    audienceOverLimit: false,
    both: 0,
    email: 2,
    requestId,
    sms: 0,
    ticketBuyerPurchasesOverLimit: 0,
    total: 2,
    undeliverableTicketBuyerPurchases: 0,
    unreachable: 0,
  };
  let promotionMessages: CommunicationMessage[] = [];

  function messageFromDraft(
    draft: ReturnType<typeof communicationDraftRequestSchema.parse>,
    status: CommunicationMessage["status"],
  ): CommunicationMessage {
    const draftId = draft.messageId;
    if (!draftId) throw new Error("Promotion draft request must include a stable message ID.");
    return {
      audience: draft.audience,
      channel: draft.channel,
      contentMarkdown: draft.contentMarkdown,
      createdAt: now,
      draftRevision: 1,
      eventPromotion: draft.eventPromotion ?? null,
      id: draftId,
      queuedByName: status === "Draft" ? null : "Communications Administrator",
      queuedByUserId: status === "Draft" ? null : session.user.id,
      reach,
      sentAt: null,
      status,
      subject: draft.subject,
      updatedAt: now,
    };
  }

  await page.route("**/api/**", async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname === "/api/organization/events") {
      await fulfillJson(route, {
        events: [
          {
            advancePriceCents: 0,
            callTime: "",
            createdAt: now,
            dayOfPriceCents: 0,
            details: "",
            doorsOpenTime: "",
            durationMinutes: null,
            id: eventId,
            isCanceled: false,
            isTicketingEnabled: true,
            location: "Main Hall",
            parentPerformanceId: null,
            publicDetails: "",
            publicGraphicFileId: null,
            publishOnWebsite: true,
            rsvpDeadlineAt: null,
            rsvpDeadlineDate: null,
            rsvpDeadlinePassed: false,
            rsvpFollowUpLeadHours: null,
            rsvpFollowUpMode: "inherit",
            rsvpSelfServiceOpen: true,
            setList: [],
            setListApproved: false,
            startsAt: new Date(Date.now() + 86_400_000).toISOString(),
            ticketCapacity: null,
            title: "Browser Performance",
            type: "Performance",
            updatedAt: now,
            venueId: null,
          },
        ],
        requestId,
      });
      return;
    }
    if (pathname === "/api/organization/venues") {
      await fulfillJson(route, { requestId, venues: [] });
      return;
    }
    if (pathname === "/api/organization/contact-lists") {
      await fulfillJson(route, { hasMore: false, lists: [], nextCursor: null, requestId });
      return;
    }
    if (pathname === `/api/organization/communications/events/${eventId}/promotions`) {
      await fulfillJson(route, { messages: promotionMessages, requestId });
      return;
    }
    if (pathname === "/api/organization/provider-status") {
      await fulfillJson(route, {
        brevo: { detail: "Sandbox provider", status: "ok" },
        emailSender: { fromEmail: "tickets@example.test", fromName: "Communications Choir" },
        environment: "local",
        externalEffectsMode: "fake",
        requestId,
        stripe: { detail: "Sandbox provider", status: "ok" },
      });
      return;
    }
    if (pathname === "/api/organization/communications/reach-preview") {
      previewBodies.push(route.request().postDataJSON());
      await fulfillJson(route, { ...reach, reviewSnapshot: "signed-review-snapshot" });
      return;
    }
    if (pathname === "/api/organization/communications/drafts") {
      const draft = communicationDraftRequestSchema.parse(route.request().postDataJSON());
      draftBodies.push(draft);
      const message = messageFromDraft(draft, "Draft");
      promotionMessages = [message];
      await fulfillJson(route, { ...message, requestId }, 201);
      return;
    }
    if (pathname === "/api/organization/communications/send") {
      const send = communicationSendRequestSchema.parse(route.request().postDataJSON());
      sendBodies.push(send);
      const message = messageFromDraft(send, "Queued");
      promotionMessages = [message];
      await fulfillJson(route, { ...message, requestId }, 202);
      return;
    }
    await handleRoute(route, previewBodies);
  });

  await page.goto(`/admin/events?eventId=${eventId}&section=promotion`);
  const editor = page.getByRole("dialog", { name: "Edit event" });
  await expect(editor).toBeVisible();
  await expect(editor.getByRole("button", { name: "Prepare announcement" })).toBeVisible();
  await expect(editor.getByText("No announcement has been sent for this event.")).toBeVisible();

  await editor.getByRole("button", { name: "Prepare announcement" }).click();
  const recipients = editor.getByRole("region", { name: "Recipient context" });
  await recipients.getByRole("button", { name: "Edit recipients" }).click();
  await expect(recipients.getByRole("checkbox", { name: "Ticket Buyers" })).toBeChecked();
  await expect(recipients.getByRole("checkbox", { name: "Ticket Buyers" })).toBeEnabled();
  // Verify unchecking Ticket Buyers switches to Contacts
  await recipients.getByRole("checkbox", { name: "Ticket Buyers" }).uncheck();
  await expect(recipients.getByRole("checkbox", { name: "Ticket Buyers" })).not.toBeChecked();
  await expect(recipients.getByRole("checkbox", { name: "Contacts" })).toBeChecked();
  // Unchecking Contacts switches back to Ticket Buyers
  await recipients.getByRole("checkbox", { name: "Contacts" }).uncheck();
  await expect(recipients.getByRole("checkbox", { name: "Ticket Buyers" })).toBeChecked();
  await expect(recipients.getByRole("checkbox", { name: "Contacts" })).not.toBeChecked();
  // Check Contacts so both are selected for the remainder of the promotion flow
  await recipients.getByRole("checkbox", { name: "Contacts" }).check();
  await expect(recipients.getByRole("checkbox", { name: "Ticket Buyers" })).toBeChecked();
  await expect(recipients.getByRole("checkbox", { name: "Contacts" })).toBeChecked();
  await expect(
    recipients.getByRole("checkbox", {
      name: "Exclude people who already bought tickets for this event",
    }),
  ).toBeChecked();
  await recipients.getByRole("button", { name: "Done editing" }).click();

  await editor.getByRole("button", { name: "Review & send" }).click();
  const review = page.getByRole("dialog", { name: "Review message" });
  await expect(review).toBeVisible();
  await expect(review).toContainText("Ticket Buyers + Contacts");
  await expect(review.getByRole("button", { name: "Send to 2 recipients" })).toBeVisible();
  await review.getByRole("button", { name: "Send to 2 recipients" }).click();

  await expect(editor.locator(".notice--success")).toContainText(
    "Announcement queued for 2 recipients.",
  );
  expect(previewBodies.length).toBeGreaterThan(0);
  expect(draftBodies).toHaveLength(1);
  expect(draftBodies[0]).toMatchObject({
    audience: {
      eventId: null,
      excludeTicketBuyersForEventId: eventId,
      targetAudiences: ["Ticket Buyers", "Contacts"],
      ticketBuyerMode: "marketing",
      ticketBuyerPastEventsOnly: true,
    },
    eventPromotion: { announcementKind: "initial", eventId, parentMessageId: null },
  });
  expect(sendBodies).toHaveLength(1);
  expect(sendBodies[0]).toMatchObject({
    eventPromotion: { announcementKind: "initial", eventId, parentMessageId: null },
    reviewSnapshot: "signed-review-snapshot",
  });
  expect(sendBodies[0]?.messageId).toBe(draftBodies[0]?.messageId);
  expect(draftBodies[0]?.messageId).toMatch(/^[0-9a-f-]{36}$/i);
});

test("formats a bulleted list visually and exposes its Markdown", async ({ page }) => {
  await page.route("**/api/**", (route) => handleRoute(route, []));
  await page.goto("/admin/communications?tab=compose");

  const message = page.getByRole("textbox", { name: "Message body" });
  await message.fill("one");
  await page.getByRole("button", { name: "Bulleted list" }).click();
  await message.press("End");
  await message.press("Enter");
  await page.keyboard.insertText("two");
  await expect(message.getByRole("listitem")).toHaveText(["one", "two"]);

  await page.getByRole("button", { name: "Show Markdown" }).click();
  await expect(message).toHaveValue("- one\n- two");
  await page.getByRole("button", { name: "Visual editor" }).click();
  await expect(message.getByRole("listitem")).toHaveText(["one", "two"]);
});

test("inserts and edits a link in the visual editor", async ({ page }) => {
  await page.route("**/api/**", (route) => handleRoute(route, []));
  await page.goto("/admin/communications?tab=compose");

  const message = page.getByRole("textbox", { name: "Message body" });
  await message.fill("Read concert details");
  await message.press("ControlOrMeta+a");
  await page.getByRole("button", { name: "Bold", exact: true }).click();
  await expect(message.locator("strong")).toHaveText("Read concert details");
  await page.getByRole("button", { name: "Link", exact: true }).click();

  const insert = page.getByRole("dialog", { name: "Insert link" });
  await expect(insert.getByLabel("Link text")).toHaveValue("Read concert details");
  await insert.getByLabel("Link address").fill("javascript:alert(1)");
  await insert.getByRole("button", { name: "Apply link" }).click();
  await expect(insert.getByRole("alert")).toContainText("valid website address");
  await insert.getByLabel("Link address").fill("https://example.test/concert");
  await insert.getByLabel("Link address").press("Enter");
  const linkedText = message.getByRole("link", { name: "Read concert details" });
  await expect(linkedText).toHaveAttribute("href", "https://example.test/concert");
  await expect(linkedText.locator("strong")).toHaveText("Read concert details");
  await expect(page.getByLabel("Live formatted message preview").getByRole("link")).toHaveAttribute(
    "href",
    "https://example.test/concert",
  );

  await page.getByRole("button", { name: "Link", exact: true }).click();
  const edit = page.getByRole("dialog", { name: "Edit link" });
  await expect(edit.getByLabel("Link address")).toHaveValue("https://example.test/concert");
  await edit.getByLabel("Link address").fill("example.org/rehearsal");
  await edit.getByRole("button", { name: "Apply link" }).click();
  await expect(linkedText).toHaveAttribute("href", "https://example.org/rehearsal");

  await page.getByRole("button", { name: "Show Markdown" }).click();
  await expect(message).toHaveValue("[**Read concert details**](https://example.org/rehearsal)");
  await page.getByRole("button", { name: "Visual editor" }).click();
  await expect(linkedText).toHaveAttribute("href", "https://example.org/rehearsal");
});

test.describe("Organization timezone previews", () => {
  test.use({ timezoneId: "Asia/Tokyo" });
  test("populates communication placeholders in the live message preview", async ({ page }) => {
    const previewBodies: unknown[] = [];
    await page.route("**/api/**", (route) => handleRoute(route, previewBodies));
    const logoFileId = "11111111-1111-4111-8111-111111111111";
    await page.route("**/api/organization/branding", (route) =>
      fulfillJson(route, {
        organizationId,
        organizationName: "Preview Choir",
        logoFileId,
        physicalAddress: null,
      }),
    );
    await page.route(`**/api/organization/files/${logoFileId}`, (route) =>
      route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="40"><rect width="100" height="40" fill="green"/></svg>',
      }),
    );

    await page.goto("/admin/communications?tab=compose");
    await editRecipients(page);
    const showPastEvents = page.getByRole("checkbox", { name: /Show past events/i });
    if (await showPastEvents.isVisible()) {
      await showPastEvents.check();
    }
    await page.getByLabel("Event (optional)").selectOption(eventId);

    const message = page.getByRole("textbox", { name: "Message body" });
    await message.fill(
      "Hi {singerName},\n{organizationLogo}\n{organizationName}\n{eventTitle} ({eventType}) on {eventDate} at {eventLocation}.",
    );

    // Check 2-column live preview panel
    const preview = page.locator(".communication-composer-preview-col .preview-body");
    await expect(preview).toContainText("Johann Sebastian Bach");
    await expect(preview).toContainText("Browser Performance");
    await expect(preview).toContainText("Performance");
    await expect(preview).toContainText("Main Hall");
    await expect(preview).toContainText("Thursday, August 20, 2026 at 7:00 PM");
    await expect(preview).not.toContainText("{singerName}");
    await expect(preview).not.toContainText("{eventTitle}");
    await expect(preview).not.toContainText("{eventDate}");
    await expect(preview).toContainText("Preview Choir");
    await expect(preview).not.toContainText("{organization");
    const logo = preview.getByRole("img", { name: "Preview Choir" });
    await expect(logo).toHaveAttribute("src", `/api/organization/files/${logoFileId}`);
    await expect(logo).toBeVisible();
    await expect
      .poll(() => logo.evaluate((image: HTMLImageElement) => image.naturalWidth))
      .toBe(100);
    await expect(message).toHaveText(/\{organizationLogo\}/);

    await page.getByLabel("Subject").fill("{organizationName}: Rehearsal update on {eventDate}");
    await expect(page.locator(".preview-subject")).toContainText("Preview Choir: Rehearsal update");
    await page.getByRole("button", { name: "Review & send" }).click();

    const finalPreview = page.getByRole("dialog", { name: "Review message" });
    await expect(finalPreview).toContainText("Johann Sebastian Bach");
    await expect(finalPreview.getByRole("img", { name: "Preview Choir" })).toBeVisible();
    await expect(finalPreview).not.toContainText("{organization");
    await expect(finalPreview).toContainText(
      "Rehearsal update on Thursday, August 20, 2026 at 7:00 PM",
    );
    await expect(finalPreview).toContainText("Browser Performance");
    await expect(finalPreview).not.toContainText("{singerName}");
    await expect(finalPreview).not.toContainText("{eventTitle}");
  });
});

test("uses the same recipient name placeholder for ticket buyers and mixed audiences", async ({
  page,
}) => {
  const previewBodies: unknown[] = [];
  await page.route("**/api/**", (route) => handleRoute(route, previewBodies));

  await page.goto("/admin/communications?tab=compose");
  await editRecipients(page);
  const recipientPanel = page.locator(".communication-recipient-panel");
  await page.getByText("Insert placeholder", { exact: true }).click();
  const personalize = page.getByRole("region", { name: "Personalize message" });
  const recipientButton = personalize.getByRole("button", {
    name: "{recipientName} Recipient name",
  });

  await expect(recipientButton).toBeVisible();
  await expect(
    personalize.getByRole("button", { name: /\{singerName\}|\{buyerName\}/ }),
  ).toHaveCount(0);

  await recipientPanel.getByRole("radio", { name: /Contacts & Lists/i }).check();
  await expect(recipientButton).toBeVisible();

  const message = page.getByRole("textbox", { name: "Message body" });
  await message.fill("");
  await recipientButton.click();
  await expect(message).toHaveText("{recipientName}");
  await expect(page.locator(".communication-composer-preview-col .preview-body")).toContainText(
    "Johann Sebastian Bach",
  );
});

test("shows the queued message in unified list and lets the user start another message", async ({
  page,
}) => {
  const previewBodies: unknown[] = [];
  await page.route("**/api/**", (route) => handleRoute(route, previewBodies));

  await page.goto("/admin/communications?tab=compose");
  await page.getByLabel("Subject").fill("Queued announcement");
  await page
    .getByRole("textbox", { name: "Message body" })
    .fill("Hello {singerName}, queued recipients.");
  await page.getByRole("button", { name: "Review & send" }).click();

  const reviewDialog = page.getByRole("dialog", { name: "Review message" });
  await expect(reviewDialog).toContainText("Johann Sebastian Bach");
  await expect(reviewDialog).not.toContainText("{singerName}");
  const overviewRefresh = page.waitForResponse((response) =>
    response.url().endsWith("/communications/overview"),
  );
  await reviewDialog.getByRole("button", { name: "Send to 2 recipients" }).click();

  expect((await overviewRefresh).ok()).toBe(true);
  await expect(page.getByText("Message queued for 2 recipients.")).toBeVisible();
  await expect(page.getByRole("button", { name: "New message" })).toBeVisible();
});

test("reuses the same idempotency key when queueing is retried", async ({ page }) => {
  const previewBodies: unknown[] = [];
  const idempotencyKeys: string[] = [];
  let sendAttempts = 0;
  await page.route("**/api/**", async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname === "/api/organization/communications/send") {
      idempotencyKeys.push(route.request().headers()["idempotency-key"] ?? "");
      sendAttempts += 1;
      if (sendAttempts === 1) {
        await fulfillJson(
          route,
          {
            code: "communication_temporarily_unavailable",
            message: "The communication could not be queued.",
            requestId,
          },
          503,
        );
        return;
      }
      await fulfillJson(route, queuedMessage, 202);
      return;
    }
    await handleRoute(route, previewBodies);
  });

  await page.goto("/admin/communications?tab=compose");
  await page.getByLabel("Subject").fill("Retry-safe announcement");
  await page.getByRole("textbox", { name: "Message body" }).fill("Hello queued recipients.");
  await page.getByRole("button", { name: "Review & send" }).click();

  const reviewDialog = page.getByRole("dialog", { name: "Review message" });
  await reviewDialog.getByRole("button", { name: "Send to 2 recipients" }).click();
  await expect(reviewDialog.getByRole("alert")).toContainText(
    "The communication could not be queued.",
  );
  await reviewDialog.getByRole("button", { name: "Send to 2 recipients" }).click();

  await expect(page.getByText("Message queued for 2 recipients.")).toBeVisible();
  expect(sendAttempts).toBe(2);
  expect(idempotencyKeys[0]).toBeTruthy();
  expect(idempotencyKeys[0]).toBe(idempotencyKeys[1]);
});

test("shows recipient names in message delivery details", async ({ page }) => {
  const previewBodies: unknown[] = [];
  await page.route("**/api/**", async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (
      pathname === "/api/organization/communications" ||
      pathname === "/api/organization/communications/history"
    ) {
      const historyMsg = {
        audience: {
          eventId: null,
          globalStatuses: ["Active"],
          profileIds: [],
          rsvp: "All",
          targetAudiences: ["Members"],
          voiceParts: [],
        },
        channel: "Email",
        contentMarkdown: "Hello {singerName}",
        createdAt: "2026-08-14T18:12:00.000Z",
        id: historyMessageId,
        reach: { both: 0, email: 2, sms: 0, total: 2, unreachable: 0 },
        sentAt: "2026-08-14T18:12:00.000Z",
        status: "Sent",
        subject: "Rehearsal update",
        updatedAt: "2026-08-14T18:12:00.000Z",
      };
      await fulfillJson(route, {
        items: [{ kind: "manual", message: historyMsg, sortTimestamp: historyMsg.sentAt }],
        messages: [historyMsg],
        nextCursor: null,
        requestId,
      });
      return;
    }
    if (pathname === "/api/organization/communications/" + historyMessageId + "/delivery-summary") {
      await fulfillJson(route, {
        email: { failed: 0, processing: 0, queued: 0, sent: 2, suppressed: 0, total: 2 },
        failures: [],
        hasMoreFailures: false,
        lastActivity: "2026-08-14T18:12:00.000Z",
        messageId: historyMessageId,
        provider: {
          accepted: 0,
          bounced: 0,
          complained: 0,
          deferred: 0,
          delivered: 2,
          failed: 0,
          rejected: 0,
          total: 2,
        },
        recipients: [
          {
            channel: "email",
            providerStatus: "delivered",
            recipientName: "Ada Alto",
            status: "sent",
          },
          {
            channel: "email",
            providerStatus: "delivered",
            recipientName: "Ben Bass",
            status: "sent",
          },
        ],
        sms: { failed: 0, processing: 0, queued: 0, sent: 0, suppressed: 0, total: 0 },
        state: "sent",
        total: { failed: 0, processing: 0, queued: 0, sent: 2, suppressed: 0, total: 2 },
        requestId,
      });
      return;
    }
    await handleRoute(route, previewBodies);
  });

  await page.goto("/admin/communications?tab=history");
  const messageCard = page
    .locator(".communication-message-card")
    .filter({ hasText: "Rehearsal update" });
  await messageCard.getByRole("button", { name: "View delivery details" }).click();

  const deliveryDetails = messageCard.getByRole("region", {
    name: "Delivery details for Rehearsal update",
  });
  await expect(deliveryDetails).toBeVisible();
  await expect(deliveryDetails.getByText("Message snapshot")).toBeVisible();
  await expect(deliveryDetails.getByText("Preview snapshot based on Ada Alto.")).toBeVisible();
  await expect(deliveryDetails.getByText("Hello Ada Alto")).toBeVisible();
  await expect(deliveryDetails.getByText("Recipients (2)", { exact: true })).toBeVisible();
  await expect(deliveryDetails.getByText("Ada Alto", { exact: true })).toBeVisible();
  await expect(deliveryDetails.getByText("Ben Bass", { exact: true })).toBeVisible();
  await expect(deliveryDetails.getByText("Delivered", { exact: true })).toHaveCount(2);
  await expect(
    deliveryDetails.locator(".status-pill").filter({ hasText: "Delivered" }),
  ).toHaveCount(0);
});

test("keeps message history rows compact across themes and widths", async ({ page }, testInfo) => {
  const desktop = testInfo.project.name === "chromium";
  if (desktop) await page.setViewportSize({ width: 951, height: 862 });

  const reminder = {
    id: "99999999-9999-4999-8999-999999999998",
    eventId: null,
    eventTitle: "",
    kind: "checkout_reminder",
    subject: "Incomplete checkout reminder",
    status: "Skipped",
    recipientCount: 0,
    recipientEmail: "recipient-with-a-long-mailbox-name@example.test",
    skipReason: "payment_completed",
    scheduledAt: queuedMessage.createdAt,
    timezone: "America/New_York",
  };
  await page.route("**/api/**", (route) => {
    if (!new URL(route.request().url()).pathname.endsWith("/communications/history")) {
      return handleRoute(route, []);
    }
    return fulfillJson(route, {
      items: [
        { kind: "automated", scheduledMessage: reminder, sortTimestamp: reminder.scheduledAt },
        { kind: "manual", message: queuedMessage, sortTimestamp: queuedMessage.createdAt },
      ],
      nextCursor: null,
      requestId,
    });
  });
  await page.goto("/admin/communications?tab=messages");
  await page.addStyleTag({
    content: "*, *::before, *::after { transition: none !important; animation: none !important; }",
  });

  const skipped = page.getByRole("article", { name: "Incomplete checkout reminder (Skipped)" });
  const heading = skipped.getByRole("heading", { name: reminder.subject });
  const settings = skipped.getByRole("link", { name: "View reminder settings" });
  const queued = page.getByRole("article", { name: "Queued announcement (Queued)" });
  await expect(skipped).toContainText(`Automated · ${reminder.recipientEmail} · payment completed`);
  await expect(skipped.getByText("Skipped", { exact: true })).toBeVisible();
  await expect(settings).toHaveAttribute("href", "/admin/settings?tab=payments");
  await settings.focus();
  await expect(settings).toBeFocused();

  for (const theme of ["light", "dark"] as const) {
    await setAppTheme(page, theme);
    const rowBox = await skipped.boundingBox();
    const headingBox = await heading.boundingBox();
    const settingsBox = await settings.boundingBox();
    if (!rowBox || !headingBox || !settingsBox) throw new Error("Message row must be visible");
    expect(settingsBox.height).toBeGreaterThanOrEqual(40);
    if (desktop) {
      expect(settingsBox.x).toBeGreaterThan(headingBox.x + headingBox.width);
      expect(rowBox.height).toBeLessThan(90);
      expect((await queued.boundingBox())?.height).toBeLessThan(72);
    }
    for (const row of [skipped, queued]) {
      expect(await row.evaluate((item) => item.scrollWidth <= item.clientWidth)).toBe(true);
    }
    for (const name of ["Edit & requeue", "Cancel message", "View delivery details"]) {
      await expect(queued.getByRole("button", { name, exact: true })).toBeVisible();
    }
    const accessibility = await new AxeBuilder({ page })
      .include(".communication-message-list")
      .analyze();
    expect(accessibility.violations).toEqual([]);
  }
});

test("allows queued messages to be edited or canceled", async ({ page }) => {
  const previewBodies: unknown[] = [];
  await page.route("**/api/**", async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (
      pathname === "/api/organization/communications" ||
      pathname === "/api/organization/communications/history"
    ) {
      const secondMessage = {
        ...queuedMessage,
        id: secondQueuedMessageId,
        subject: "Queued follow-up",
      };
      await fulfillJson(route, {
        items: [
          { kind: "manual", message: queuedMessage, sortTimestamp: queuedMessage.createdAt },
          { kind: "manual", message: secondMessage, sortTimestamp: secondMessage.createdAt },
        ],
        messages: [queuedMessage, secondMessage],
        nextCursor: null,
        requestId,
      });
      return;
    }
    if (pathname.endsWith("/cancel")) {
      const messageId = pathname.split("/").at(-2);
      const source =
        messageId === secondQueuedMessageId
          ? { ...queuedMessage, id: secondQueuedMessageId, subject: "Queued follow-up" }
          : queuedMessage;
      await fulfillJson(route, { ...source, requestId, status: "Canceled" });
      return;
    }
    await handleRoute(route, previewBodies);
  });

  await page.goto("/admin/communications?tab=history");
  const queuedRow = page
    .locator(".communication-message-card")
    .filter({ hasText: "Queued announcement" });
  await queuedRow.getByRole("button", { name: "Edit & requeue" }).click();

  await expect(page.getByLabel("Subject")).toHaveValue("Queued announcement");
  await expect(page.getByRole("textbox", { name: "Message body" })).toHaveText(
    "Hello queued recipients.",
  );

  await page.getByRole("button", { exact: true, name: "Messages" }).click();
  const followUpRow = page
    .locator(".communication-message-card")
    .filter({ hasText: "Queued follow-up" });
  await followUpRow.getByRole("button", { name: "Cancel message" }).click({ force: true });
  const cancelDialog = page.getByRole("dialog", { name: "Cancel queued communication" });
  await expect(cancelDialog).toBeVisible();
  await cancelDialog.getByRole("button", { name: "Cancel communication" }).click();
  await expect(page.getByText("Queued communication canceled.")).toBeVisible();
});

test("uses a contextual template picker and warns before replacing content", async ({ page }) => {
  const previewBodies: unknown[] = [];
  await page.route("**/api/**", (route) => handleRoute(route, previewBodies));

  await page.goto("/admin/communications?tab=compose");

  const templatePicker = page.getByLabel("Template");
  await expect(templatePicker).toHaveValue("");
  await expect(templatePicker).toContainText("First template");
  await expect(templatePicker).not.toContainText("Audition Confirmed");
  await expect(templatePicker).not.toContainText("Donation Payment Receipt");

  await templatePicker.selectOption(firstTemplateId);
  await expect(templatePicker).toHaveValue(firstTemplateId);
  await expect(page.getByLabel("Subject")).toHaveValue("First template");

  await templatePicker.selectOption(secondTemplateId);
  const replaceDialog = page.getByRole("dialog", { name: "Replace message content?" });
  await expect(replaceDialog).toBeVisible();
  await expect(replaceDialog).toContainText(
    "Applying this template will replace the current subject",
  );
  await replaceDialog.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByLabel("Subject")).toHaveValue("First template");

  await templatePicker.selectOption(secondTemplateId);
  await expect(replaceDialog).toBeVisible();
  await replaceDialog.getByRole("button", { name: "Apply template" }).click();
  await expect(page.getByLabel("Subject")).toHaveValue("Second template");
});

test("shows conflict warning when audience becomes incompatible with placeholders", async ({
  page,
}) => {
  const previewBodies: unknown[] = [];
  await page.route("**/api/**", (route) => handleRoute(route, previewBodies));

  await page.goto("/admin/communications?tab=compose");
  await editRecipients(page);
  const showPastEvents = page.getByRole("checkbox", { name: /Show past events/i });
  if (await showPastEvents.isVisible()) {
    await showPastEvents.check();
  }
  await page.getByLabel("Event (optional)").selectOption(eventId);

  const message = page.getByRole("textbox", { name: "Message body" });
  await message.fill("Please RSVP here: {{RSVP_LINKS}}");

  // No conflict yet because audience is Members only
  await expect(page.locator(".communication-conflict-banner")).toHaveCount(0);

  // Switch to Contacts & Lists
  await editRecipients(page);
  const recipientPanel = page.locator(".communication-recipient-panel");
  await recipientPanel.getByRole("radio", { name: /Contacts & Lists/i }).check();

  // Conflict banner appears
  const conflictBanner = page.locator(".communication-conflict-banner");
  await expect(conflictBanner).toBeVisible();
  await expect(conflictBanner).toContainText("This message needs an update");
  await expect(conflictBanner).toContainText(
    "can only be used when all selected recipients are Members",
  );

  // Send button should be disabled
  await expect(page.getByRole("button", { name: "Review & send" })).toBeDisabled();

  // Click Remove placeholder action in the banner
  await conflictBanner.getByRole("button", { name: "Remove {{RSVP_LINKS}}" }).click();
  await expect(conflictBanner).toHaveCount(0);
  await expect(message).toHaveText("Please RSVP here:");
});

test("searches and filters the template list in the dedicated Templates panel", async ({
  page,
}) => {
  const previewBodies: unknown[] = [];
  await page.route("**/api/**", (route) => handleRoute(route, previewBodies));

  await page.goto("/admin/communications?tab=templates");
  const templateList = page.locator(".communication-templates-list");
  const search = page.getByLabel("Search templates");

  await search.fill("first");
  await expect(templateList.getByText("First template", { exact: true })).toBeVisible();
  await expect(
    templateList
      .getByRole("article", { name: "First template" })
      .locator(".communication-template-card__meta"),
  ).toContainText("Custom");
  await expect(templateList.getByText("Second template", { exact: true })).toHaveCount(0);

  await search.fill("");
  await page.getByLabel("Type").selectOption("system");
  await expect(templateList.getByText("Audition Confirmed", { exact: true })).toBeVisible();
  await expect(
    templateList
      .getByRole("article", { name: "Audition Confirmed" })
      .locator(".communication-template-card__meta"),
  ).toContainText("System");
  await expect(templateList.getByText("First template", { exact: true })).toHaveCount(0);

  await page.getByLabel("Type").selectOption("all");
  await page.getByLabel("Channel").selectOption("SMS");
  await expect(templateList.getByText("Text reminder", { exact: true })).toBeVisible();
  await expect(templateList.getByText("First template", { exact: true })).toHaveCount(0);
});

test("opens an automation template directly from its settings link", async ({ page }) => {
  await page.route("**/api/**", (route) => handleRoute(route, []));
  const templateId = "5f0ca4a5-7e4c-4e1a-9a1c-000000000016";
  await page.route("**/api/organization/communications/templates*", async (route) => {
    await fulfillJson(route, {
      requestId,
      nextCursor: null,
      templates: [
        {
          id: templateId,
          title: "Attendance Report",
          channel: "Email",
          isSystem: true,
          subject: "Attendance report: {eventTitle}",
          contentMarkdown: "{thresholdWarningsSection}",
          createdAt: "2026-01-01T00:00:00Z",
          updatedAt: "2026-01-01T00:00:00Z",
        },
      ],
    });
  });
  await page.goto(`/admin/communications?tab=templates&templateId=${templateId}`);
  const dialog = page.getByRole("dialog", { name: "Edit template wording" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Subject")).toHaveValue("Attendance report: {eventTitle}");
  await expect(dialog.getByRole("button", { name: "Reset to system default" })).toBeVisible();
});

test("opens the sender editor from Communications settings", async ({ page }) => {
  await page.route("**/api/**", (route) => handleRoute(route, []));

  await page.goto("/admin/communications?tab=settings");
  const senderDetails = page.getByRole("group", { name: "Sender details" });
  await expect(
    page.getByRole("heading", { name: "Configuring sender & reply-to details" }),
  ).toHaveCount(0);
  const editSender = senderDetails.getByRole("link", { name: "Edit sender settings" });
  await editSender.focus();
  await editSender.press("Enter");

  await expect(page).toHaveURL("/admin/settings?tab=email");
  await expect(page.getByRole("tab", { name: "Email", selected: true })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Sender Display Name" })).toBeEditable();
});

test("hides delivery mode notice banner in production", async ({ page }) => {
  const previewBodies: unknown[] = [];
  await page.route("**/api/**", (route) => handleRoute(route, previewBodies));

  await page.route("**/api/organization/provider-status", async (route) => {
    await fulfillJson(route, {
      brevo: { detail: "Email sends live", status: "ok" },
      emailSender: { fromEmail: null, fromName: null },
      environment: "production",
      externalEffectsMode: "sandbox",
      requestId,
      stripe: { detail: "Stripe live", status: "ok" },
    });
  });

  await page.goto("/admin/communications");
  await expect(page.getByText(/Delivery mode:/i)).toHaveCount(0);
});

test("paginates communication history across pages", async ({ page }) => {
  const previewBodies: unknown[] = [];
  const msg1 = {
    audience: {
      eventId: null,
      globalStatuses: ["Active"],
      profileIds: [],
      rsvp: "All",
      targetAudiences: ["Members"],
      voiceParts: [],
    },
    channel: "Email",
    contentMarkdown: "Content 1",
    createdAt: "2026-08-14T18:12:00.000Z",
    id: "66666666-6666-4666-8666-666666666661",
    reach: { both: 0, email: 2, sms: 0, total: 2, unreachable: 0 },
    sentAt: "2026-08-14T18:12:00.000Z",
    status: "Sent",
    subject: "Page One Announcement",
    updatedAt: "2026-08-14T18:12:00.000Z",
  };
  const msg2 = {
    ...msg1,
    id: "66666666-6666-4666-8666-666666666662",
    subject: "Page Two Announcement",
  };

  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/organization/communications/history") {
      const cursor = url.searchParams.get("cursor");
      if (!cursor) {
        await fulfillJson(route, {
          items: [{ kind: "manual", message: msg1, sortTimestamp: msg1.sentAt }],
          nextCursor: "cursor-to-page-2",
          requestId,
        });
        return;
      }
      await fulfillJson(route, {
        items: [{ kind: "manual", message: msg2, sortTimestamp: msg2.sentAt }],
        nextCursor: null,
        requestId,
      });
      return;
    }
    await handleRoute(route, previewBodies);
  });

  await page.goto("/admin/communications?tab=history");
  await expect(page.getByText("Page One Announcement")).toBeVisible();
  const nextBtn = page.getByRole("button", { name: "Next page" });
  const prevBtn = page.getByRole("button", { name: "Previous page" });

  await expect(nextBtn).toBeEnabled();
  await expect(prevBtn).toBeDisabled();

  await nextBtn.click();
  await expect(page.getByText("Page Two Announcement")).toBeVisible();
  await expect(nextBtn).toBeDisabled();
  await expect(prevBtn).toBeEnabled();

  await prevBtn.click();
  await expect(page.getByText("Page One Announcement")).toBeVisible();
});

test("filters communication messages by separate Status and Type controls", async ({ page }) => {
  const previewBodies: unknown[] = [];
  const manualDraft = {
    audience: {
      eventId: null,
      globalStatuses: ["Active"],
      profileIds: [],
      rsvp: "All",
      targetAudiences: ["Members"],
      voiceParts: [],
    },
    channel: "Email",
    contentMarkdown: "Draft text",
    createdAt: "2026-08-01T10:00:00.000Z",
    id: "77777777-7777-4777-8777-777777777771",
    reach: { both: 0, email: 1, sms: 0, total: 1, unreachable: 0 },
    sentAt: null,
    status: "Draft",
    subject: "Gala Draft Notice",
    updatedAt: "2026-08-01T10:00:00.000Z",
  };
  const manualSent = {
    ...manualDraft,
    id: "77777777-7777-4777-8777-777777777772",
    sentAt: "2026-08-02T10:00:00.000Z",
    status: "Sent",
    subject: "Sent Rehearsal Update",
  };
  const manualFailed = {
    ...manualDraft,
    id: "77777777-7777-4777-8777-777777777773",
    sentAt: "2026-08-03T10:00:00.000Z",
    status: "Failed",
    subject: "Failed Member Blast",
  };
  const autoScheduled = {
    channel: "Email" as const,
    createdAt: "2026-08-01T00:00:00.000Z",
    eventId: null,
    eventTitle: "Concert",
    id: "88888888-8888-4888-8888-888888888881",
    kind: "ticket_reminder" as const,
    recipientCount: 20,
    scheduledAt: "2026-08-10T12:00:00.000Z",
    status: "Scheduled" as const,
    subject: "Scheduled Ticket Reminder",
    updatedAt: "2026-08-01T00:00:00.000Z",
  };
  const autoSent = {
    ...autoScheduled,
    id: "88888888-8888-4888-8888-888888888882",
    status: "Sent" as const,
    subject: "Sent Audition Notice",
  };
  const autoFailed = {
    ...autoScheduled,
    id: "88888888-8888-4888-8888-888888888883",
    status: "Failed" as const,
    subject: "Failed Attendance Report",
  };

  interface MockManualMessage {
    audience: typeof manualDraft.audience;
    channel: string;
    contentMarkdown: string;
    createdAt: string;
    id: string;
    reach: typeof manualDraft.reach;
    sentAt: string | null;
    status: string;
    subject: string;
    updatedAt: string;
  }

  interface MockScheduledMessage {
    eventId: string | null;
    eventTitle: string;
    id: string;
    kind: string;
    recipientCount: number;
    scheduledAt: string;
    status: string;
    subject: string;
  }

  type MockHistoryItem =
    | { kind: "manual"; message: MockManualMessage; sortTimestamp: string }
    | { kind: "automated"; scheduledMessage: MockScheduledMessage; sortTimestamp: string };

  const allItems: readonly MockHistoryItem[] = [
    { kind: "manual", message: manualDraft, sortTimestamp: manualDraft.createdAt },
    { kind: "manual", message: manualSent, sortTimestamp: manualSent.sentAt },
    { kind: "manual", message: manualFailed, sortTimestamp: manualFailed.sentAt },
    {
      kind: "automated",
      scheduledMessage: autoScheduled,
      sortTimestamp: autoScheduled.scheduledAt,
    },
    { kind: "automated", scheduledMessage: autoSent, sortTimestamp: autoSent.scheduledAt },
    { kind: "automated", scheduledMessage: autoFailed, sortTimestamp: autoFailed.scheduledAt },
  ];

  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/organization/communications/history") {
      const origin = url.searchParams.get("origin");
      const status = url.searchParams.get("status");

      let filtered = allItems;
      if (origin === "manual") {
        filtered = filtered.filter((i) => i.kind === "manual");
      } else if (origin === "automated") {
        filtered = filtered.filter((i) => i.kind === "automated");
      }
      if (status === "draft") {
        filtered = filtered.filter((i) => i.kind === "manual" && i.message.status === "Draft");
      } else if (status === "scheduled") {
        filtered = filtered.filter(
          (i) => i.kind === "automated" && i.scheduledMessage.status === "Scheduled",
        );
      } else if (status === "sent") {
        filtered = filtered.filter((i) => {
          if (i.kind === "manual") return i.message.status === "Sent";
          return i.scheduledMessage.status === "Sent";
        });
      } else if (status === "failed") {
        filtered = filtered.filter((i) => {
          if (i.kind === "manual") return i.message.status === "Failed";
          return i.scheduledMessage.status === "Failed";
        });
      }

      await fulfillJson(route, {
        items: filtered,
        nextCursor: null,
        requestId,
      });
      return;
    }
    await handleRoute(route, previewBodies);
  });

  await page.goto("/admin/communications?tab=history");

  const statusSelect = page.getByRole("combobox", { name: "Status", exact: true });
  const typeSelect = page.getByRole("combobox", { name: "Type", exact: true });
  await expect(statusSelect).toHaveValue("all");
  await expect(typeSelect).toHaveValue("all");
  // Initial: all visible
  await expect(page.getByText("Gala Draft Notice")).toBeVisible();
  await expect(page.getByText("Sent Rehearsal Update")).toBeVisible();
  await expect(page.getByText("Failed Member Blast")).toBeVisible();
  await expect(page.getByText("Scheduled Ticket Reminder")).toBeVisible();
  await expect(page.getByText("Sent Audition Notice")).toBeVisible();
  await expect(page.getByText("Failed Attendance Report")).toBeVisible();

  // Filter: Sent + All messages
  await statusSelect.selectOption("sent");
  await expect(statusSelect).toHaveValue("sent");
  await expect(page.getByText("Sent Rehearsal Update")).toBeVisible();
  await expect(page.getByText("Sent Audition Notice")).toBeVisible();
  await expect(page.getByText("Gala Draft Notice")).toHaveCount(0);
  await expect(page.getByText("Failed Member Blast")).toHaveCount(0);

  // Filter: Sent + Automated
  await typeSelect.selectOption("automated");
  await expect(statusSelect).toHaveValue("sent");
  await expect(typeSelect).toHaveValue("automated");
  await expect(page.getByText("Sent Audition Notice")).toBeVisible();
  await expect(page.getByText("Sent Rehearsal Update")).toHaveCount(0);

  // Filter: Sent + Manual
  await typeSelect.selectOption("manual");
  await expect(statusSelect).toHaveValue("sent");
  await expect(typeSelect).toHaveValue("manual");
  await expect(page.getByText("Sent Rehearsal Update")).toBeVisible();
  await expect(page.getByText("Sent Audition Notice")).toHaveCount(0);

  // Filter: Failed + Manual
  await statusSelect.selectOption("failed");
  await expect(page.getByText("Failed Member Blast")).toBeVisible();
  await expect(page.getByText("Sent Rehearsal Update")).toHaveCount(0);
});

test("keeps automatic message settings links beside desktop rows and below mobile descriptions", async ({
  page,
}, testInfo) => {
  const mobile = testInfo.project.use.isMobile;
  if (!mobile) await page.setViewportSize({ width: 951, height: 862 });
  await page.route("**/api/**", (route) => handleRoute(route, []));
  await page.goto("/admin/communications?tab=automations");

  const directory = page.getByRole("region", { name: "Automatic messages" });
  const rows = directory.getByRole("listitem");
  await expect(rows).toHaveCount(4);
  await expect(directory.getByText(/These messages run from settings/)).toHaveCount(0);
  await page.addStyleTag({
    content: "*, *::before, *::after { transition: none !important; animation: none !important; }",
  });

  for (const theme of ["light", "dark"] as const) {
    await setAppTheme(page, theme);
    for (const row of await rows.all()) {
      const description = await row.locator("p").boundingBox();
      const link = await row.getByRole("link").boundingBox();
      if (!description || !link) throw new Error("Automation description and link must be visible");
      expect(link.height).toBeGreaterThanOrEqual(40);
      if (mobile) {
        expect(link.y).toBeGreaterThanOrEqual(description.y + description.height);
      } else {
        expect(link.x).toBeGreaterThanOrEqual(description.x + description.width);
        expect(link.y).toBeLessThan(description.y + description.height);
      }
    }
    expect(
      (await new AxeBuilder({ page }).include(".communication-automation-directory").analyze())
        .violations,
    ).toEqual([]);
  }
});

test("shows upcoming automation previews in both themes without viewport overflow", async ({
  page,
}, testInfo) => {
  const scheduledAt = futureIsoDate({ days: 10 });
  await page.route("**/api/**", async (route) => {
    if (new URL(route.request().url()).pathname === "/api/organization/communications/history") {
      await fulfillJson(route, {
        items: [
          {
            kind: "automated",
            sortTimestamp: scheduledAt,
            scheduledMessage: {
              id: `planned:event-reminder:${eventId}`,
              eventId,
              eventTitle: "Upcoming concert",
              kind: "event_reminder",
              recipientCount: 0,
              scheduledAt,
              status: "Scheduled",
              subject: "Event reminder: Upcoming concert",
              projected: true,
              timezone: "America/New_York",
            },
          },
        ],
        nextCursor: null,
        requestId,
      });
      return;
    }
    await handleRoute(route, []);
  });
  await page.goto("/admin/communications?status=scheduled");
  await expect(page.getByText(/Scheduled for.*Eastern (Standard|Daylight) Time/)).toBeVisible();
  await expect(page.getByText(/Automation preview. Recipients/)).toBeVisible();
  await expect(page.getByRole("link", { name: "View event" })).toHaveAttribute(
    "href",
    `/admin/rsvp?eventId=${eventId}`,
  );
  for (const theme of ["light", "dark"]) {
    await page.evaluate((value) => {
      document.documentElement.setAttribute("data-theme", value);
    }, theme);
    await expect(page.locator(".communication-message-card")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.screenshot({
      path: `/tmp/upcoming-communications-${testInfo.project.name}-${theme}.png`,
      fullPage: true,
    });
  }
});

test("wide composer keeps recipient summary, writing, and preview together", async ({
  page,
}, testInfo) => {
  if (!testInfo.project.name.includes("mobile")) {
    await page.setViewportSize({ width: 1920, height: 1248 });
  }
  const previewBodies: unknown[] = [];
  await page.route("**/api/**", (route) => handleRoute(route, previewBodies));
  await page.goto("/admin/communications?tab=compose");
  await page.getByRole("button", { name: "Done editing", exact: true }).click();
  await expect(page.getByRole("button", { name: "Edit recipients", exact: true })).toBeVisible();
  await expect(page.getByLabel("Delivery channel", { exact: true })).toHaveCount(0);
  const message = page.getByRole("textbox", { name: "Message body" });
  await page.getByLabel("Subject", { exact: true }).fill("A few notes before our next rehearsal");
  await page.getByRole("button", { name: "Show Markdown" }).click();
  await message.fill(
    "Hi {recipientName},\n\nJust a few notes before our next rehearsal:\n\n- Please arrive 10 minutes early to settle in.\n- Bring your music folder and a pencil.\n- We’ll be working on **Gloria** and **Sure on This Shining Night**.\n\nLooking forward to seeing you there!\n\n— The Choir Team",
  );
  await page.getByRole("button", { name: "Visual editor" }).click();
  const placeholderToggle = page.getByText("Insert placeholder", { exact: true });
  await placeholderToggle.focus();
  await placeholderToggle.press("Enter");
  await expect(page.getByRole("region", { name: "Personalize message" })).toBeVisible();
  await placeholderToggle.press("Escape");
  await expect(page.getByRole("region", { name: "Personalize message" })).toHaveCount(0);
  await expect(placeholderToggle).toBeFocused();
  const preview = page.getByLabel("Live formatted message preview");
  await expect(preview).toContainText("Hi Johann Sebastian Bach,");
  await expect(preview.locator("strong").first()).toHaveText("Gloria");
  const canvas = page.locator(".communication-preview-canvas");
  await page.getByRole("button", { name: "Mobile", exact: true }).click();
  await expect(canvas).toHaveAttribute("data-preview-size", "mobile");
  await page.getByRole("button", { name: "Desktop", exact: true }).click();
  await expect(canvas).toHaveAttribute("data-preview-size", "desktop");

  for (const theme of ["light", "dark"] as const) {
    await setAppTheme(page, theme);
    await expect(page.locator("body")).toHaveJSProperty(
      "scrollWidth",
      await page.locator("body").evaluate((node) => node.clientWidth),
    );
    if (!testInfo.project.name.includes("mobile")) {
      const editorBox = await page.locator(".communication-composer-editor-col").boundingBox();
      const previewBox = await page.locator(".communication-composer-preview-col").boundingBox();
      expect(editorBox).not.toBeNull();
      expect(previewBox).not.toBeNull();
      if (!editorBox || !previewBox) throw new Error("Composer columns are missing");
      expect(Math.abs(editorBox.y - previewBox.y)).toBeLessThan(2);
      expect(previewBox.x).toBeGreaterThan(editorBox.x + editorBox.width);
      expect(previewBox.y).toBeLessThan(650);
      const mainWidth = await page
        .locator(".communication-main-content")
        .evaluate((node) => node.clientWidth);
      const centerWidth = await page
        .locator(".communication-center")
        .evaluate((node) => node.clientWidth);
      expect(mainWidth).toBeGreaterThan(centerWidth - 2);
    }
    await page.evaluate(() => {
      window.scrollTo(0, 0);
    });
    // Re-query the current subtree on every poll. A detached or paused
    // animation can leave its original finished promise pending forever.
    const workspace = page.locator(".communication-workspace");
    await expect(workspace).toBeVisible();
    await expect
      .poll(() =>
        workspace.evaluate(
          (node) =>
            node
              .getAnimations({ subtree: true })
              .filter(
                (animation) =>
                  (animation.pending || animation.playState === "running") &&
                  animation.playbackRate !== 0 &&
                  Number.isFinite(animation.effect?.getComputedTiming().endTime),
              ).length,
        ),
      )
      .toBe(0);
    const results = await new AxeBuilder({ page })
      .include(".communication-workspace")
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    expect(
      results.violations.filter(
        (violation) => violation.impact === "serious" || violation.impact === "critical",
      ),
    ).toEqual([]);
    const screenshotPath = testInfo.outputPath(`wide-composer-${theme}.png`);
    if (testInfo.project.name.includes("mobile")) {
      await page.screenshot({ path: screenshotPath, fullPage: true });
    } else {
      await page.locator(".signed-in-main").screenshot({ path: screenshotPath });
    }
  }
  await editRecipients(page);
  await page.getByLabel("Delivery channel", { exact: true }).selectOption("SMS");
  await page.getByRole("button", { name: "Done editing", exact: true }).click();
  await expect(page.getByLabel("Subject", { exact: true })).toHaveCount(0);
  await expect(message).toHaveText(/Hi \{recipientName\}/);
  await expect(page.locator(".communication-recipient-summary")).toContainText("SMS");
  await editRecipients(page);
  await page.getByLabel("Delivery channel", { exact: true }).selectOption("Email");
  await page.getByRole("button", { name: "Done editing", exact: true }).click();
  await page.getByRole("button", { name: "Review & send", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Review message" })).toBeVisible();
});

for (const entryPoint of ["table", "members"] as const) {
  test(`launches existing composer from contact list ${entryPoint} with only that list selected`, async ({
    page,
  }) => {
    const previewBodies: unknown[] = [];
    const sendBodies: unknown[] = [];
    const listId = "33333333-3333-4333-8333-333333333333";
    await page.route("**/api/**", (route) => handleRoute(route, previewBodies, sendBodies));
    await page.route("**/api/organization/contact-lists", (route) =>
      fulfillJson(route, {
        lists: [
          {
            id: listId,
            name: "Concert friends",
            description: null,
            createdAt: "2026-08-01T00:00:00.000Z",
            updatedAt: "2026-08-01T00:00:00.000Z",
          },
        ],
        requestId,
      }),
    );
    await page.route("**/api/organization/contacts?*", (route) =>
      fulfillJson(route, {
        contacts: [],
        preferences: [],
        memberships: [],
        hasMore: false,
        nextCursor: null,
        requestId,
      }),
    );
    await page.goto("/admin/contacts");
    await page.getByRole("tab", { name: "Contact lists", exact: true }).click();
    if (entryPoint === "members") {
      await page.locator('button[aria-label="View members of Concert friends"]:visible').click();
      await page
        .getByRole("dialog")
        .getByRole("link", { name: "New message to Concert friends" })
        .click();
    } else {
      await page.getByRole("link", { name: "New message to Concert friends" }).click();
    }
    await expect(page).toHaveURL(`/admin/communications?tab=compose&contactListId=${listId}`);
    await editRecipients(page);
    const recipients = page.locator(".communication-recipient-panel");
    await expect(recipients.getByRole("radio", { name: /Contacts & Lists/i })).toBeChecked();
    await expect(recipients.getByRole("radio", { name: /^Members/i })).not.toBeChecked();
    await expect(
      recipients.getByRole("checkbox", { name: "Concert friends", exact: true }),
    ).toBeChecked();
    await expect
      .poll(() => previewBodies)
      .toContainEqual(
        expect.objectContaining({
          audience: expect.objectContaining({
            targetAudiences: ["Contacts"],
            contactListIds: [listId],
          }),
        }),
      );
    expect(sendBodies).toEqual([]);
  });
}

test("inserts upcoming performances placeholder, filters by audience, and previews in composer and review dialog", async ({
  page,
}) => {
  const venueId = "66666666-6666-4666-8666-666666666666";
  const internalEventId = "77777777-7777-4777-8777-777777777771";
  const publicEventId = "77777777-7777-4777-8777-777777777772";
  const previewBodies: unknown[] = [];
  const sendBodies: unknown[] = [];
  await page.route("**/api/**", (route) => handleRoute(route, previewBodies, sendBodies));
  await page.route("**/api/organization/venues", (route) =>
    fulfillJson(route, {
      requestId,
      venues: [
        {
          address: "42 Harmony Ave",
          createdAt: "2026-07-01T00:00:00.000Z",
          id: venueId,
          name: "Lyric Theater",
          updatedAt: "2026-07-01T00:00:00.000Z",
        },
      ],
    }),
  );
  await page.route("**/api/organization/events", (route) =>
    fulfillJson(route, {
      events: [
        {
          advancePriceCents: 0,
          callTime: "",
          createdAt: "2026-07-20T20:00:00.000Z",
          dayOfPriceCents: 0,
          details: "",
          doorsOpenTime: "",
          durationMinutes: 90,
          id: internalEventId,
          isCanceled: false,
          isTicketingEnabled: false,
          location: "Rehearsal Studio",
          parentPerformanceId: null,
          publicDetails: "",
          publicGraphicFileId: null,
          publishOnWebsite: false,
          rsvpDeadlineAt: null,
          rsvpDeadlineDate: null,
          rsvpDeadlinePassed: false,
          rsvpFollowUpLeadHours: null,
          rsvpFollowUpMode: "inherit",
          rsvpSelfServiceOpen: true,
          setList: [],
          setListApproved: false,
          startsAt: futureIsoDate({ days: 5 }),
          ticketCapacity: null,
          ticketSlug: null,
          title: "Private School Outreach",
          type: "Performance",
          updatedAt: "2026-07-20T20:00:00.000Z",
          venueId: null,
        },
        {
          advancePriceCents: 2000,
          callTime: "",
          createdAt: "2026-07-20T20:00:00.000Z",
          dayOfPriceCents: 2500,
          details: "",
          doorsOpenTime: "",
          durationMinutes: 120,
          id: publicEventId,
          isCanceled: false,
          isTicketingEnabled: true,
          location: "",
          parentPerformanceId: null,
          publicDetails: "",
          publicGraphicFileId: null,
          publishOnWebsite: true,
          rsvpDeadlineAt: null,
          rsvpDeadlineDate: null,
          rsvpDeadlinePassed: false,
          rsvpFollowUpLeadHours: null,
          rsvpFollowUpMode: "inherit",
          rsvpSelfServiceOpen: true,
          setList: [],
          setListApproved: false,
          startsAt: futureIsoDate({ days: 12 }),
          ticketCapacity: 250,
          ticketSlug: "season-gala",
          title: "Season Gala Concert",
          type: "Performance",
          updatedAt: "2026-07-20T20:00:00.000Z",
          venueId,
        },
      ],
      requestId,
    }),
  );

  await page.goto("/admin/communications?tab=compose");
  await page.getByLabel("Subject", { exact: true }).fill("What is coming up this season");
  await page.getByText("Insert placeholder", { exact: true }).click();
  const personalize = page.getByRole("region", { name: "Personalize message" });
  await personalize.getByRole("button", { name: /Upcoming performances/i }).click();

  await expect(page.getByRole("textbox", { name: "Message body" })).toHaveText(
    "{{UPCOMING_PERFORMANCES}}",
  );
  const preview = page.getByLabel("Live formatted message preview");
  await expect(preview).toContainText("Private School Outreach");
  await expect(preview).toContainText("Season Gala Concert");
  await expect(preview).toContainText("Lyric Theater, 42 Harmony Ave");
  await expect(preview.getByRole("link", { name: "Buy tickets" })).toHaveAttribute(
    "href",
    "/tickets/season-gala",
  );

  // Switching to Contacts & Lists hides the unpublished Private School Outreach performance
  await editRecipients(page);
  await page
    .locator(".communication-recipient-panel")
    .getByRole("radio", { name: /Contacts & Lists/i })
    .check();
  await expect(preview).not.toContainText("Private School Outreach");
  await expect(preview).toContainText("Season Gala Concert");
  await page.getByRole("button", { name: "Done editing", exact: true }).click();

  await page.getByRole("button", { name: "Review & send", exact: true }).click();
  const reviewDialog = page.getByRole("dialog", { name: "Review message" });
  await expect(reviewDialog).toBeVisible();
  await expect(reviewDialog).not.toContainText("Private School Outreach");
  await expect(reviewDialog).toContainText("Season Gala Concert");
  await expect(reviewDialog).toContainText("Lyric Theater, 42 Harmony Ave");
});

test("communications overview supports bookmarkable navigation, drafts, and responsive themes", async ({
  page,
}, testInfo) => {
  if (testInfo.project.name === "chromium")
    await page.setViewportSize({ width: 1807, height: 1058 });
  const draft = {
    ...queuedMessage,
    id: historyMessageId,
    status: "Draft",
    subject: "Christmas concert announcement",
    draftRevision: 1,
  };
  const row = {
    id: draft.id,
    source: "message",
    subject: draft.subject,
    timestamp: draft.updatedAt,
    channel: "Email",
    automatic: false,
    status: "Draft",
    projected: false,
    recipientCount: 2,
    href: `/admin/communications?draftId=${draft.id}`,
    message: draft,
  };
  const longTicketSubject =
    "Tickets confirmed: A night of seasonal music with Lancaster Men's Chorus and special guests";
  let overviewReads = 0;
  const histories: string[] = [];
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/communications/overview")) {
      overviewReads++;
      await fulfillJson(route, {
        asOf: "2026-11-11T18:00:00.000Z",
        timezone: "America/New_York",
        drafts: [row],
        recent: [
          {
            ...row,
            id: queuedMessageId,
            subject: "Rehearsal update",
            status: "Sent",
            automatic: true,
            message: {
              ...draft,
              id: queuedMessageId,
              status: "Sent",
              subject: "Rehearsal update",
              sentAt: row.timestamp,
            },
          },
          {
            ...row,
            id: secondQueuedMessageId,
            source: "ticket",
            subject: longTicketSubject,
            automatic: true,
            status: "Sent with issues",
            issueCount: 1,
            message: null,
          },
        ],
        upcoming: [
          {
            ...row,
            id: "planned:report",
            source: "scheduler",
            subject: "Attendance report: Christmas Concert",
            automatic: true,
            projected: true,
            status: "Scheduled",
            timestamp: "2026-11-14T06:00:00.000Z",
            recipientCount: null,
            href: "/admin/attendance",
            message: null,
          },
        ],
        attention: [],
        hasMore: { drafts: false, recent: false, upcoming: false, attention: false },
      });
    } else if (url.pathname.endsWith(`/${queuedMessageId}/retry-failed`)) {
      await fulfillJson(route, { requestId, messageId: queuedMessageId, retried: 1 });
    } else if (url.pathname.endsWith(`/${queuedMessageId}/delivery-summary`)) {
      const counts = { failed: 1, processing: 0, queued: 0, sent: 1, suppressed: 0, total: 2 };
      await fulfillJson(route, {
        requestId,
        messageId: queuedMessageId,
        email: counts,
        sms: { failed: 0, processing: 0, queued: 0, sent: 0, suppressed: 0, total: 0 },
        total: counts,
        state: "partial",
        failures: [],
        hasMoreFailures: false,
        lastActivity: row.timestamp,
        recipients: [],
        provider: {
          accepted: 0,
          bounced: 0,
          complained: 0,
          deferred: 0,
          delivered: 0,
          failed: 0,
          rejected: 0,
          total: 0,
        },
      });
    } else if (url.pathname.endsWith("/communications/history")) {
      histories.push(url.search);
      await fulfillJson(route, { items: [], nextCursor: null, requestId });
    } else if (
      url.pathname === "/api/organization/communications" &&
      route.request().method() === "GET"
    )
      await fulfillJson(route, { messages: [draft], requestId });
    else await handleRoute(route, []);
  });
  await page.goto("/admin/communications");
  const navigation = page.getByRole("navigation", { name: "Communications navigation" });
  await expect(navigation.getByRole("button", { name: "Overview", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.getByRole("heading", { name: "Drafts" })).toBeVisible();
  await expect(page.getByText("Sent", { exact: true })).toBeVisible();
  await expect(page.getByText("Automatic preview", { exact: true })).toBeVisible();
  await expect(page.getByText(/Nov 14, 1:00 AM EST/)).toBeVisible();
  await page.addStyleTag({
    content: "*, *::before, *::after { transition: none !important; animation: none !important; }",
  });
  for (const theme of ["dark", "light"] as const) {
    await setAppTheme(page, theme);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    const accessibility = await new AxeBuilder({ page }).include(".communication-center").analyze();
    expect(accessibility.violations).toEqual([]);
    await page.screenshot({
      path: `/tmp/communications-overview-${testInfo.project.name}-${theme}.png`,
      fullPage: true,
    });
    await page.locator(".communication-center").screenshot({
      path: `/tmp/communications-overview-content-${testInfo.project.name}-${theme}.png`,
    });
  }
  if (testInfo.project.name === "chromium") {
    await page.setViewportSize({ width: 951, height: 862 });
  }
  const recent = page.getByRole("region", { name: "Recent messages", exact: true });
  for (const subject of ["Rehearsal update", longTicketSubject]) {
    const heading = recent.getByRole("heading", { name: subject, exact: true });
    const item = recent.getByRole("listitem").filter({
      has: page.getByRole("heading", { name: subject, exact: true }),
    });
    const action = item.getByRole("button", { name: "View details", exact: true });
    const titleBox = await heading.boundingBox();
    const actionBox = await action.boundingBox();
    if (!titleBox || !actionBox)
      throw new Error("Recent message subject and action must be visible");
    expect(actionBox.x).toBeGreaterThan(titleBox.x + titleBox.width);
    expect(actionBox.height).toBeGreaterThanOrEqual(40);
    expect(titleBox.width).toBeGreaterThan(actionBox.width);
  }
  const recentMessage = recent.getByRole("listitem").filter({ hasText: "Rehearsal update" });
  if (testInfo.project.name === "chromium") {
    expect((await recentMessage.boundingBox())?.height).toBeLessThan(80);
  }
  await recentMessage.getByRole("button", { name: "View details", exact: true }).press("Enter");
  const delivery = page.getByRole("dialog", { name: "Rehearsal update", exact: true });
  await expect(delivery.getByText(/1 sent · 1 failed/)).toBeVisible();
  const retryRefresh = page.waitForResponse((response) =>
    response.url().endsWith("/communications/overview"),
  );
  await delivery.getByRole("button", { name: "Retry failed deliveries" }).click();
  expect((await retryRefresh).ok()).toBe(true);
  await delivery.getByRole("button", { name: "Close", exact: true }).last().click();
  if (testInfo.project.name === "mobile-chromium") {
    await page
      .getByRole("heading", { name: "Recent messages", exact: true })
      .scrollIntoViewIfNeeded();
    await page.screenshot({ path: "/tmp/communications-overview-mobile-middle.png" });
    await page
      .getByRole("heading", { name: "Automatic messages", exact: true })
      .scrollIntoViewIfNeeded();
    await page.screenshot({ path: "/tmp/communications-overview-mobile-bottom.png" });
  }
  const readsBeforeFocus = overviewReads;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.getByRole("button", { name: "View all drafts", exact: true }).click();
  await expect(page).toHaveURL(/status=draft/);
  await expect
    .poll(() =>
      histories.some(
        (query) => query.includes("status=draft") && query.includes("includePreviews=false"),
      ),
    )
    .toBe(true);
  await page.goBack();
  await expect(navigation.getByRole("button", { name: "Overview", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.getByText("No delivery problems to review")).toBeVisible();
  expect(overviewReads).toBe(readsBeforeFocus);
  await page.goForward();
  await expect(navigation.getByRole("button", { name: "Messages", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await page.goBack();
  await page.getByRole("button", { name: "View upcoming messages", exact: true }).click();
  await expect(page).toHaveURL(/status=scheduled/);
  await expect
    .poll(() =>
      histories.some(
        (query) => query.includes("status=scheduled") && query.includes("includePreviews=true"),
      ),
    )
    .toBe(true);
  await navigation.getByRole("button", { name: "Overview", exact: true }).click();
  await page.getByRole("button", { name: "Continue writing", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`draftId=${historyMessageId}`));
  await expect(page.getByRole("textbox", { name: "Subject", exact: true })).toHaveValue(
    draft.subject,
  );
  await page.getByRole("textbox", { name: "Subject", exact: true }).fill("Unsaved concert edits");
  await navigation.getByRole("button", { name: "Overview", exact: true }).click();
  const guard = page.getByRole("dialog", { name: "Leave with unsaved changes?" });
  await expect(guard).toBeVisible();
  await guard.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Subject", exact: true })).toHaveValue(
    "Unsaved concert edits",
  );
  await navigation.getByRole("button", { name: "Overview", exact: true }).click();
  await guard.getByRole("button", { name: "Discard changes", exact: true }).click();
  await expect(navigation.getByRole("button", { name: "Overview", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await page.getByRole("link", { name: "View all automations", exact: true }).click();
  await expect(page).toHaveURL(/tab=automations/);
  await expect(page.getByRole("link", { name: "Ticket settings", exact: true })).toHaveAttribute(
    "href",
    "/admin/tickets?tab=confirmation",
  );
  await expect(page.getByRole("link", { name: "Reminder settings", exact: true })).toHaveAttribute(
    "href",
    "/admin/settings?tab=payments",
  );
  for (const section of ["Templates", "Settings", "Overview"]) {
    await navigation.getByRole("button", { name: section, exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(navigation.getByRole("button", { name: section, exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
  }
});

test("overview errors remain retryable and never show healthy or fabricated empty sections", async ({
  page,
}) => {
  const start = Date.now();
  await page.clock.setFixedTime(start);
  let fail = true;
  let showAttention = false;
  const backgroundFailure = Promise.withResolvers<undefined>();
  await page.route("**/api/**", async (route) => {
    if (new URL(route.request().url()).pathname.endsWith("/communications/overview") && fail) {
      if (showAttention) await backgroundFailure.promise;
      await fulfillJson(
        route,
        { code: "temporarily_unavailable", message: "Overview unavailable", requestId },
        503,
      );
    } else if (
      new URL(route.request().url()).pathname.endsWith("/communications/overview") &&
      showAttention
    )
      await fulfillJson(route, {
        asOf: "2026-11-11T18:00:00.000Z",
        timezone: "America/New_York",
        drafts: [],
        recent: [],
        upcoming: [],
        attention: (["Failed", "Delayed", "Sent with issues"] as const).map((status, index) => ({
          id: `99999999-9999-4999-8999-99999999999${String(index)}`,
          source: "ticket",
          subject: `Ticket notification: ${status}`,
          timestamp: "2026-11-11T17:00:00.000Z",
          channel: "Email",
          automatic: true,
          status,
          projected: false,
          recipientCount: 1,
          href: "/admin/tickets",
          message: null,
        })),
        hasMore: { drafts: false, recent: false, upcoming: false, attention: false },
      });
    else await handleRoute(route, []);
  });
  await page.goto("/admin/communications");
  await expect(page.getByRole("button", { name: "Try again", exact: true })).toBeVisible();
  await expect(page.getByText("No delivery problems to review")).toHaveCount(0);
  await expect(page.getByText("No messages have been sent yet.")).toHaveCount(0);
  fail = false;
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(page.getByText("No delivery problems to review")).toBeVisible();
  await expect(page.getByText("No messages have been sent yet.")).toBeVisible();
  showAttention = true;
  await page.clock.setFixedTime(start + 60_000);
  await page.bringToFront();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  const deliveryStatus = page.getByRole("region", { name: "Delivery status", exact: true });
  await expect(deliveryStatus.getByText("Delivery needs attention", { exact: true })).toBeVisible();
  await expect(deliveryStatus.getByText("Delayed", { exact: true })).toBeVisible();
  await expect(deliveryStatus.getByText("Sent with issues", { exact: true })).toBeVisible();
  await expect(page.getByText("No delivery problems to review", { exact: true })).toHaveCount(0);
  fail = true;
  await page.clock.setFixedTime(start + 120_000);
  const drafts = page.getByRole("heading", { name: "Drafts" });
  const draftsBefore = await drafts.boundingBox();
  const pendingRefresh = page.waitForRequest((request) =>
    request.url().endsWith("/communications/overview"),
  );
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await pendingRefresh;
  try {
    await expect(deliveryStatus.getByText("Sent with issues", { exact: true })).toBeVisible();
    expect((await drafts.boundingBox())?.y).toBe(draftsBefore?.y);
  } finally {
    backgroundFailure.resolve(undefined);
  }
  await expect(deliveryStatus.getByText("Couldn’t refresh")).toBeVisible();
  await expect(deliveryStatus.getByText("Sent with issues", { exact: true })).toBeVisible();
  fail = false;
  await deliveryStatus.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(deliveryStatus.getByText("Couldn’t refresh")).toHaveCount(0);
});

test("overview creates, saves, and resumes a composer draft without losing its content", async ({
  page,
}) => {
  let saved: CommunicationMessage | null = null;
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/communications/drafts") && route.request().method() === "POST") {
      const body = communicationDraftRequestSchema.parse(route.request().postDataJSON());
      saved = communicationMessageSchema.parse({
        queuedByUserId: null,
        queuedByName: null,
        ...queuedMessage,
        ...body,
        id: historyMessageId,
        status: "Draft",
        draftRevision: 1,
      });
      await fulfillJson(route, { ...saved, requestId });
    } else if (url.pathname.endsWith("/communications/overview")) {
      await fulfillJson(route, {
        asOf: "2026-11-11T18:00:00.000Z",
        timezone: "America/New_York",
        drafts: saved
          ? [
              {
                id: saved.id,
                source: "message",
                subject: saved.subject,
                timestamp: saved.updatedAt,
                channel: saved.channel,
                automatic: false,
                status: "Draft",
                projected: false,
                recipientCount: 2,
                href: `/admin/communications?draftId=${saved.id}`,
                message: saved,
              },
            ]
          : [],
        recent: [],
        upcoming: [],
        attention: [],
        hasMore: { drafts: false, recent: false, upcoming: false, attention: false },
      });
    } else await handleRoute(route, []);
  });
  await page.goto("/admin/communications");
  await page.getByRole("button", { name: "New message", exact: true }).click();
  await page.getByRole("textbox", { name: "Subject", exact: true }).fill("Saved from Overview");
  await page
    .getByRole("textbox", { name: "Message body", exact: true })
    .fill("Keep these concert details.");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.getByText("Draft saved successfully.", { exact: true })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`draftId=${historyMessageId}`));
  await page
    .getByRole("navigation", { name: "Communications navigation" })
    .getByRole("button", { name: "Overview", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Saved from Overview", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Leave with unsaved changes?" })).toHaveCount(0);
  await page.getByRole("button", { name: "Continue writing", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Subject", exact: true })).toHaveValue(
    "Saved from Overview",
  );
  await expect(page.getByRole("textbox", { name: "Message body", exact: true })).toHaveText(
    "Keep these concert details.",
  );
});

test("search and dropdown filters keep server pagination, reset the page, and restore with Back", async ({
  page,
}, testInfo) => {
  if (testInfo.project.name === "chromium")
    await page.setViewportSize({ width: 1671, height: 1164 });
  const rows = Array.from({ length: 70 }, (_, index) => ({
    ...communicationMessageSchema.parse({
      ...queuedMessage,
      id: `70000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
      status: "Sent",
      subject: `Christmas concert update ${String(index)}`,
      sentAt: queuedMessage.createdAt,
    }),
    automatic: index >= 60,
  }));
  rows.push({
    ...communicationMessageSchema.parse({
      ...queuedMessage,
      id: "70000000-0000-4000-8000-000000000070",
      status: "Draft",
      subject: "Christmas announcement draft",
    }),
    automatic: false,
  });
  const queries: URLSearchParams[] = [];
  let fail = false;
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/communications/history")) {
      const query = url.searchParams;
      queries.push(query);
      if (fail && query.get("q")) {
        await fulfillJson(
          route,
          { requestId, code: "temporarily_unavailable", message: "History unavailable" },
          503,
        );
        return;
      }
      const search = (query.get("q") ?? "").toLowerCase();
      const matches = rows.filter((row) => {
        if (query.get("status") && query.get("status") !== row.status.toLowerCase()) return false;
        if (query.get("origin") === "manual" && row.automatic) return false;
        if (query.get("origin") === "automated" && !row.automatic) return false;
        return search
          .split(/\s+/)
          .every((term) =>
            `${row.subject} Sent ${row.automatic ? "automated" : "manual"}`
              .toLowerCase()
              .includes(term),
          );
      });
      const offset = Number(query.get("cursor") ?? 0);
      const limit = Number(query.get("limit") ?? 50);
      const items = matches.slice(offset, offset + limit).map((row) => ({
        kind: "manual",
        message: row,
        automatic: row.automatic,
        sortTimestamp: row.createdAt,
      }));
      await fulfillJson(route, {
        requestId,
        items,
        nextCursor: matches.length > offset + limit ? String(offset + limit) : null,
      });
    } else await handleRoute(route, []);
  });
  await page.goto("/admin/communications?tab=messages");
  const search = page.getByRole("searchbox", { name: "Search messages", exact: true });
  const status = page.getByRole("combobox", { name: "Status", exact: true });
  const type = page.getByRole("combobox", { name: "Type", exact: true });
  const paging = page.getByRole("navigation", { name: "Messages history pagination", exact: true });
  await search.fill("Christmas");
  await search.press("Enter");
  await expect(page).toHaveURL(/q=Christmas/);
  await expect(
    page.getByRole("heading", { name: "Christmas concert update 0", exact: true }),
  ).toBeVisible();
  await paging.getByRole("button", { name: "Next page" }).click();
  await expect(paging.getByText("Page 2", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Christmas concert update 50", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Christmas concert update 0", exact: true }),
  ).toHaveCount(0);
  await expect
    .poll(() =>
      queries.some((query) => query.get("q") === "Christmas" && query.get("cursor") === "50"),
    )
    .toBe(true);
  const pageTwoReads = () =>
    queries.filter((query) => query.get("q") === "Christmas" && query.get("cursor") === "50")
      .length;
  const beforeFocus = pageTwoReads();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect.poll(pageTwoReads).toBeGreaterThan(beforeFocus);
  await expect(paging.getByText("Page 2", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Christmas concert update 50", exact: true }),
  ).toBeVisible();
  await paging.getByRole("button", { name: "Previous page" }).click();
  await expect(paging.getByText("Page 1", { exact: true })).toBeVisible();
  await paging.getByRole("button", { name: "Next page" }).click();
  await type.selectOption("automated");
  await expect(paging.getByText("Page 1", { exact: true })).toBeVisible();
  await expect(paging.getByRole("button", { name: "Next page" })).toBeDisabled();
  await expect(
    page.getByRole("heading", { name: "Christmas concert update 60", exact: true }),
  ).toBeVisible();
  await expect(search).toHaveValue("Christmas");
  await status.selectOption("failed");
  await expect(page.getByText("No messages match this search.", { exact: true })).toBeVisible();
  await status.selectOption("sent");
  await expect(
    page.getByRole("heading", { name: "Christmas concert update 60", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Clear filters", exact: true }).click();
  await expect(search).toHaveValue("");
  await expect(status).toHaveValue("all");
  await expect(type).toHaveValue("all");
  await expect(paging.getByRole("button", { name: "Next page" })).toBeEnabled();
  await page.goBack();
  await expect(search).toHaveValue("Christmas");
  await expect(status).toHaveValue("sent");
  await expect(type).toHaveValue("automated");
  await expect(
    page.getByRole("heading", { name: "Christmas concert update 60", exact: true }),
  ).toBeVisible();
  await page.addStyleTag({
    content: "*, *::before, *::after { transition: none !important; animation: none !important; }",
  });
  for (const theme of ["dark", "light"] as const) {
    await setAppTheme(page, theme);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    const heights = await Promise.all(
      [search, status, type].map(async (control) => (await control.boundingBox())?.height),
    );
    expect(new Set(heights).size).toBe(1);
    const accessibility = await new AxeBuilder({ page })
      .include(".communication-messages-panel")
      .analyze();
    expect(accessibility.violations).toEqual([]);
    await page.locator(".communication-history-filters").evaluate((element) => {
      element.scrollIntoView({ block: "center", behavior: "instant" });
    });
    await page.screenshot({
      path: `/tmp/communications-search-${testInfo.project.name}-${theme}.png`,
    });
    await page.locator(".communication-history-filters").screenshot({
      path: `/tmp/communications-search-controls-${testInfo.project.name}-${theme}.png`,
    });
  }
  fail = true;
  await search.fill("offline");
  await expect(page.getByRole("button", { name: "Try again", exact: true })).toBeVisible();
  await expect(paging.getByRole("button", { name: "Next page" })).toBeDisabled();
  await expect(page.getByText("No messages match this search.", { exact: true })).toHaveCount(0);
  fail = false;
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(page.getByText("No messages match this search.", { exact: true })).toBeVisible();
});

test("clicking Send test docks the test email input above the sticky action bar without scrolling", async ({
  page,
}, testInfo) => {
  if (!testInfo.project.name.includes("mobile")) {
    await page.setViewportSize({ width: 1280, height: 720 });
  }
  const previewBodies: unknown[] = [];
  await page.route("**/api/**", (route) => handleRoute(route, previewBodies));
  await page.goto("/admin/communications?tab=compose");
  await page.getByRole("button", { name: "Done editing", exact: true }).click();
  await expect(page.getByRole("button", { name: "Edit recipients", exact: true })).toBeVisible();

  await page.getByLabel("Subject", { exact: true }).fill("Concert logistics");
  await page
    .getByRole("textbox", { name: "Message body" })
    .fill(
      Array.from(
        { length: 16 },
        (_, index) => `- Rehearsal detail ${String(index + 1)} for Saturday evening`,
      ).join("\n"),
    );

  if (!testInfo.project.name.includes("mobile")) {
    await page.evaluate(() => {
      window.scrollTo(0, 0);
    });
  }

  await page.getByRole("button", { name: "Send test", exact: true }).click();

  const testRegion = page.getByRole("region", { name: "Send test email" });
  const emailInput = testRegion.getByLabel("Test recipient email", { exact: true });
  const sendButton = testRegion.getByRole("button", { name: "Send test email", exact: true });
  const cancelButton = testRegion.getByRole("button", { name: "Cancel", exact: true });

  await expect(testRegion).toBeVisible();
  await expect(emailInput).toBeVisible();
  await expect(emailInput).toBeFocused();

  const viewport = page.viewportSize();
  if (!viewport) throw new Error("Viewport size unavailable");

  const emailBox = await emailInput.boundingBox();
  const sendBox = await sendButton.boundingBox();
  const cancelBox = await cancelButton.boundingBox();
  const actionBarBox = await page.locator(".communication-composer-action-bar").boundingBox();

  expect(emailBox).not.toBeNull();
  expect(sendBox).not.toBeNull();
  expect(cancelBox).not.toBeNull();
  expect(actionBarBox).not.toBeNull();
  if (!emailBox || !sendBox || !cancelBox || !actionBarBox) {
    throw new Error("Expected test panel controls and action bar bounding boxes");
  }

  expect(emailBox.y).toBeGreaterThanOrEqual(0);
  expect(emailBox.y + emailBox.height).toBeLessThanOrEqual(viewport.height);
  expect(emailBox.y + emailBox.height).toBeLessThanOrEqual(actionBarBox.y + 1);
  expect(sendBox.y + sendBox.height).toBeLessThanOrEqual(actionBarBox.y + 1);
  expect(cancelBox.y + cancelBox.height).toBeLessThanOrEqual(actionBarBox.y + 1);

  if (!testInfo.project.name.includes("mobile")) {
    expect(Math.abs(sendBox.height - emailBox.height)).toBeLessThanOrEqual(1);
    expect(Math.abs(cancelBox.height - emailBox.height)).toBeLessThanOrEqual(1);
  }

  await emailInput.press("Escape");
  await expect(testRegion).toHaveCount(0);
});
