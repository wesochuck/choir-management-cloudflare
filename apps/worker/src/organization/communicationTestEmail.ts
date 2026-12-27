import type { CommunicationTestEmailRequest, OrganizationEvent } from "@choir/contracts";
import {
  DEFAULT_COMMUNICATION_RENDER_BODY_LIMIT,
  DEFAULT_COMMUNICATION_RENDER_SUBJECT_LIMIT,
  ORGANIZATION_LOGO_RENDER_TOKEN,
  extractCommunicationPlaceholders,
  formatClockTime12Hour,
  formatCommunicationEventDate,
  formatCommunicationEventLocation,
  formatCommunicationSetList,
  formatUpcomingPerformancesList,
  renderCommunicationTemplate,
  replaceUpcomingPerformancesPlaceholder,
  resolveCommunicationSetList,
  shouldIncludeUnpublishedUpcomingPerformances,
  ticketSalesPath,
  usesUpcomingPerformancesPlaceholder,
  type CommunicationRenderLimits,
} from "@choir/domain";

import {
  listOrganizationEvents,
  listOrganizationVenues,
  readOrganizationCalendarSettings,
} from "../calendar/organizationCalendar";
import { assertEmailProviderRecipientAvailable } from "../communications/emailFeedback";
import { dispatchOrganizationEmail } from "../communications/organizationEmailDispatch";
import type { Env } from "../env";
import {
  readOrganizationBrandingConfig,
  readOrganizationEmailSenderConfig,
  renderEventTicketLink,
} from "../jobs/deliveries/shared";
import { CommunicationRepositoryError } from "./communicationRepositoryError";
import { organizationStoreStub } from "./rpc/client";

interface TestEmailTemplateOptions {
  readonly baseDomain: string;
  readonly branding: { readonly logoFileId: string | null; readonly organizationName: string };
  readonly canonicalOrigin?: string | undefined;
  readonly contentMarkdown: string;
  readonly event: OrganizationEvent | null;
  readonly fromName: string | null;
  readonly parentPerformance?: OrganizationEvent | null | undefined;
  readonly renderLimits?: CommunicationRenderLimits | undefined;
  readonly subject: string;
  readonly timezone: string;
  readonly venueAddress?: string | null | undefined;
  readonly venueName?: string | null | undefined;
}

function resolveTestEmailEventContext(
  event: OrganizationEvent | null,
  timezone: string,
  venueName: string | null | undefined,
  venueAddress: string | null | undefined,
  parentPerformance?: OrganizationEvent | null,
): {
  readonly bodyContext: Record<string, string>;
  readonly subjectContext: Record<string, string>;
} {
  if (!event) return { bodyContext: {}, subjectContext: {} };
  const locationInput = {
    location: event.location,
    venueAddress,
    venueName,
  };
  const shared = {
    eventCallTime: formatClockTime12Hour(event.callTime),
    eventDate: formatCommunicationEventDate(event.startsAt, timezone),
    eventDetails: event.details,
    eventId: event.id,
    eventTitle: event.title,
    eventType: event.type,
    setlist: formatCommunicationSetList(resolveCommunicationSetList(event, parentPerformance)),
  };
  return {
    bodyContext: {
      ...shared,
      eventLocation: formatCommunicationEventLocation(locationInput),
    },
    subjectContext: {
      ...shared,
      eventLocation: formatCommunicationEventLocation(locationInput, { includeMapLink: false }),
    },
  };
}

export function renderTestEmailPayload(options: TestEmailTemplateOptions): {
  fromName: string | undefined;
  organizationLogoUrl: string | null;
  organizationName: string;
  templatedContent: string;
  templatedSubject: string;
} {
  const bodyLimit = options.renderLimits?.body ?? DEFAULT_COMMUNICATION_RENDER_BODY_LIMIT;
  const subjectLimit = options.renderLimits?.subject ?? DEFAULT_COMMUNICATION_RENDER_SUBJECT_LIMIT;
  const testRecipientName = "Test recipient";
  const trimmedOrgName = options.branding.organizationName.trim();
  const orgName =
    trimmedOrgName.length > 0 ? trimmedOrgName : (options.fromName ?? "Choir Management");
  const trimmedCanonicalOrigin = options.canonicalOrigin?.trim().replace(/\/+$/, "");
  const logoOrigin =
    trimmedCanonicalOrigin && trimmedCanonicalOrigin.length > 0
      ? trimmedCanonicalOrigin
      : `https://${options.baseDomain || "localhost"}`;
  const logoUrl = options.branding.logoFileId ? `${logoOrigin}/api/public/logo` : null;
  const { bodyContext, subjectContext } = resolveTestEmailEventContext(
    options.event,
    options.timezone,
    options.venueName,
    options.venueAddress,
    options.parentPerformance,
  );

  const testRsvpLink = `[Open RSVP page](${logoOrigin}/rsvp?sample=1) (No login required.)`;
  const testPlayerLink = `[Open practice player](${logoOrigin}/player?sample=1) (No login required.)`;
  const testPollLink = `[Respond Here (No login required)](${logoOrigin}/poll?sample=1)`;

  const contentWithPollLinks = options.contentMarkdown.replace(
    /\{\{POLL_LINK:[0-9a-f-]{36}\}\}/gi,
    () => testPollLink,
  );

  const templatedContent = renderCommunicationTemplate(
    contentWithPollLinks,
    testRecipientName,
    {
      PLAYER_LINK: testPlayerLink,
      RSVP_LINKS: testRsvpLink,
      organizationLogo: ORGANIZATION_LOGO_RENDER_TOKEN,
      organizationName: orgName,
      ...bodyContext,
    },
    { field: "body", maxLength: bodyLimit },
  );

  const templatedSubject = renderCommunicationTemplate(
    options.subject,
    testRecipientName,
    {
      organizationName: orgName,
      ...subjectContext,
    },
    { field: "subject", maxLength: subjectLimit },
  );

  return {
    fromName: options.fromName ?? undefined,
    organizationLogoUrl: logoUrl,
    organizationName: orgName,
    templatedContent,
    templatedSubject,
  };
}

export class TestEmailValidationError extends Error {
  constructor(
    readonly code: string,
    readonly safeMessage: string,
    readonly status: 400 = 400,
  ) {
    super(safeMessage);
    this.name = "TestEmailValidationError";
  }
}

function assertTestEmailPlaceholdersResolved(subject: string, content: string): void {
  const unresolvedSubjectPlaceholders = extractCommunicationPlaceholders(subject);
  const unresolvedContentPlaceholders = extractCommunicationPlaceholders(content);
  const unresolved = [
    ...new Set([...unresolvedSubjectPlaceholders, ...unresolvedContentPlaceholders]),
  ];
  if (unresolved.length > 0) {
    throw new TestEmailValidationError(
      "unresolved_placeholders",
      `Cannot send test email due to unresolvable placeholders: ${unresolved.join(", ")}`,
    );
  }
}

function finalizeTestEmailContent(input: {
  readonly bodyLimit: number;
  readonly canonicalOrigin: string;
  readonly selectedEvent: OrganizationEvent | null;
  readonly templatedContent: string;
  readonly upcomingContext: Awaited<
    ReturnType<ReturnType<typeof organizationStoreStub>["readUpcomingPerformancesContext"]>
  > | null;
}): string {
  const contentWithEventTicketLink = renderEventTicketLink(
    input.templatedContent,
    input.selectedEvent ? ticketSalesPath(input.selectedEvent) : null,
    input.canonicalOrigin,
    input.bodyLimit,
  );
  if (!input.upcomingContext) return contentWithEventTicketLink;
  const practiceLinksByEventId = input.upcomingContext.includeInternalNotes
    ? new Map(
        input.upcomingContext.performances
          .filter((event) => event.hasPracticeTracks)
          .map((event) => [event.id, `${input.canonicalOrigin}/player?sample=1`] as const),
      )
    : undefined;
  return replaceUpcomingPerformancesPlaceholder(
    contentWithEventTicketLink,
    formatUpcomingPerformancesList(input.upcomingContext.performances, {
      canonicalOrigin: input.canonicalOrigin,
      includeInternalNotes: input.upcomingContext.includeInternalNotes,
      nowMs: Date.now(),
      practiceLinkNoLoginNotice: true,
      practiceLinksByEventId,
      timezone: input.upcomingContext.timezone,
    }),
    input.bodyLimit,
  );
}

export async function handleTestEmailDelivery(
  env: Env,
  organizationId: string,
  data: CommunicationTestEmailRequest,
  canonicalOrigin: string,
  idempotencyKey?: string,
  renderLimits?: CommunicationRenderLimits,
): Promise<void> {
  const bodyLimit = renderLimits?.body ?? DEFAULT_COMMUNICATION_RENDER_BODY_LIMIT;
  await assertEmailProviderRecipientAvailable(env.CONTROL_DB, data.email);
  const eventId = data.eventId ?? data.audience?.eventId ?? null;
  const includeUpcoming = usesUpcomingPerformancesPlaceholder(data.contentMarkdown);
  const [senderConfig, branding, loadedEvent, venues, timezone, upcomingContext] =
    await Promise.all([
      readOrganizationEmailSenderConfig(env, organizationId),
      readOrganizationBrandingConfig(env, organizationId),
      loadTestEmailEvent(env, organizationId, eventId),
      loadTestEmailVenues(env, organizationId, eventId),
      loadTestEmailTimezone(env, organizationId),
      includeUpcoming
        ? organizationStoreStub(env, organizationId).readUpcomingPerformancesContext({
            includeUnpublished: data.audience
              ? shouldIncludeUnpublishedUpcomingPerformances(data.audience.targetAudiences)
              : false,
            organizationId,
          })
        : Promise.resolve(null),
    ]);

  const { event: selectedEvent, parentPerformance } = loadedEvent;
  const { address: venueAddress, name: venueName } = resolveTestEmailVenue(selectedEvent, venues);
  const { organizationLogoUrl, organizationName, templatedContent, templatedSubject } =
    renderTestEmailPayload({
      baseDomain: env.PRODUCT_BASE_DOMAIN || "localhost",
      branding,
      canonicalOrigin,
      contentMarkdown: data.contentMarkdown,
      event: selectedEvent,
      fromName: senderConfig.fromName,
      parentPerformance,
      renderLimits,
      subject: data.subject,
      timezone,
      venueAddress,
      venueName,
    });
  const contentWithUpcomingPerformances = finalizeTestEmailContent({
    bodyLimit,
    canonicalOrigin,
    selectedEvent,
    templatedContent,
    upcomingContext,
  });

  assertTestEmailPlaceholdersResolved(templatedSubject, contentWithUpcomingPerformances);

  const delivery = await dispatchOrganizationEmail(env, {
    actorType: "administrator",
    automatic: false,
    category: "test",
    contentMarkdown: contentWithUpcomingPerformances,
    context: {
      branding,
      canonicalOrigin,
      logoUrl: organizationLogoUrl,
      orgName: organizationName,
      origin: canonicalOrigin,
      senderConfig,
    },
    destination: data.email,
    href: "/admin/communications",
    organizationId,
    organizationLogoUrl,
    organizationName,
    recipientName: "Test recipient",
    recordActivity: "rpc",
    sourceId: idempotencyKey ?? crypto.randomUUID(),
    sourceKind: "test_email",
    subject: `Test: ${templatedSubject}`,
  });
  if (delivery.status === "suppressed") {
    if (delivery.failureDetail === "sandbox recipient is not allowlisted") {
      throw new CommunicationRepositoryError("test_email_sandbox_recipient_not_allowlisted", 400);
    }
    if (delivery.failureDetail === "recipient is suppressed by provider feedback") {
      throw new CommunicationRepositoryError("test_email_recipient_suppressed", 409);
    }
    throw new CommunicationRepositoryError("test_email_delivery_disabled", 503);
  }
}

async function loadTestEmailEvent(env: Env, organizationId: string, eventId: string | null) {
  if (!eventId) return { event: null, parentPerformance: null };
  const events = await listOrganizationEvents(env, organizationId).catch(() => []);
  const event = events.find((item) => item.id === eventId) ?? null;
  const parentPerformance = event?.parentPerformanceId
    ? (events.find((item) => item.id === event.parentPerformanceId) ?? null)
    : null;
  return { event, parentPerformance };
}

async function loadTestEmailVenues(env: Env, organizationId: string, eventId: string | null) {
  if (!eventId) return [];
  return listOrganizationVenues(env, organizationId).catch(() => []);
}

function resolveTestEmailVenue(
  event: OrganizationEvent | null,
  venues: readonly { readonly address: string; readonly id: string; readonly name: string }[],
): { readonly address: string | null; readonly name: string | null } {
  if (!event?.venueId) return { address: null, name: null };
  const venue = venues.find((item) => item.id === event.venueId);
  return { address: venue?.address ?? null, name: venue?.name ?? null };
}

async function loadTestEmailTimezone(env: Env, organizationId: string): Promise<string> {
  try {
    const settings = await readOrganizationCalendarSettings(env, organizationId);
    return settings.timezone;
  } catch (cause) {
    throw new CommunicationRepositoryError("organization_timezone_unavailable", 503, { cause });
  }
}
