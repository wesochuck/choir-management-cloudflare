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
  renderPlayerLinks,
  renderPollLinks,
  renderRsvpLinks,
} from "../jobs/deliveries/shared";
import { CommunicationRepositoryError } from "./communicationRepositoryError";
import { issuePlayerToken } from "./organizationPlayerLinks";
import { listOrganizationProfileEmails, readOrganizationMemberProfile } from "./profiles";
import { organizationStoreStub } from "./rpc/client";

interface TestEmailTemplateOptions {
  readonly baseDomain: string;
  readonly branding: { readonly logoFileId: string | null; readonly organizationName: string };
  readonly canonicalOrigin?: string | undefined;
  readonly contentMarkdown: string;
  readonly event: OrganizationEvent | null;
  readonly fromName: string | null;
  readonly liveLinks?: boolean | undefined;
  readonly parentPerformance?: OrganizationEvent | null | undefined;
  readonly recipientName?: string | undefined;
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

function renderTestEmailBody(input: {
  readonly bodyContext: Record<string, string>;
  readonly bodyLimit: number;
  readonly contentMarkdown: string;
  readonly liveLinks: boolean;
  readonly logoOrigin: string;
  readonly orgName: string;
  readonly recipientName: string;
}): string {
  const testRsvpLink = `[Open RSVP page](${input.logoOrigin}/rsvp?sample=1) (No login required.)`;
  const testPlayerLink = `[Open practice player](${input.logoOrigin}/player?sample=1) (No login required.)`;
  const testPollLink = `[Respond Here (No login required)](${input.logoOrigin}/poll?sample=1)`;
  const contentWithPollLinks = input.liveLinks
    ? input.contentMarkdown
    : input.contentMarkdown.replace(/\{\{POLL_LINK:[0-9a-f-]{36}\}\}/gi, () => testPollLink);

  return renderCommunicationTemplate(
    contentWithPollLinks,
    input.recipientName,
    {
      ...(input.liveLinks ? {} : { PLAYER_LINK: testPlayerLink, RSVP_LINKS: testRsvpLink }),
      organizationLogo: ORGANIZATION_LOGO_RENDER_TOKEN,
      organizationName: input.orgName,
      ...input.bodyContext,
    },
    { field: "body", maxLength: input.bodyLimit },
  );
}

function resolveTestEmailOrgAndOrigin(options: TestEmailTemplateOptions): {
  readonly logoOrigin: string;
  readonly logoUrl: string | null;
  readonly orgName: string;
} {
  const trimmedOrgName = options.branding.organizationName.trim();
  const orgName =
    trimmedOrgName.length > 0 ? trimmedOrgName : (options.fromName ?? "Choir Management");
  const trimmedCanonicalOrigin = options.canonicalOrigin?.trim().replace(/\/+$/, "");
  const logoOrigin =
    trimmedCanonicalOrigin && trimmedCanonicalOrigin.length > 0
      ? trimmedCanonicalOrigin
      : `https://${options.baseDomain || "localhost"}`;
  const logoUrl = options.branding.logoFileId ? `${logoOrigin}/api/public/logo` : null;
  return { logoOrigin, logoUrl, orgName };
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
  const trimmedRecipient = options.recipientName?.trim() ?? "";
  const testRecipientName = trimmedRecipient.length > 0 ? trimmedRecipient : "Test recipient";
  const { logoOrigin, logoUrl, orgName } = resolveTestEmailOrgAndOrigin(options);
  const { bodyContext, subjectContext } = resolveTestEmailEventContext(
    options.event,
    options.timezone,
    options.venueName,
    options.venueAddress,
    options.parentPerformance,
  );

  const templatedContent = renderTestEmailBody({
    bodyContext,
    bodyLimit,
    contentMarkdown: options.contentMarkdown,
    liveLinks: options.liveLinks === true,
    logoOrigin,
    orgName,
    recipientName: testRecipientName,
  });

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
    readonly status: 400 | 404 = 400,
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

async function resolveTestEmailRecipient(
  env: Env,
  organizationId: string,
  data: CommunicationTestEmailRequest,
): Promise<{
  readonly destination: string;
  readonly liveProfileId: string | null;
  readonly recipientName: string;
}> {
  if (!data.profileId) {
    const email = data.email?.trim() ?? "";
    if (!email) {
      throw new TestEmailValidationError(
        "test_email_recipient_required",
        "A recipient email or member profile is required.",
      );
    }
    return { destination: email, liveProfileId: null, recipientName: "Test recipient" };
  }
  let profile;
  try {
    profile = await readOrganizationMemberProfile(env, organizationId, data.profileId);
  } catch {
    throw new TestEmailValidationError(
      "test_email_profile_not_found",
      "The selected member profile could not be found.",
      404,
    );
  }
  let destination = profile.email.trim();
  if (!destination) {
    const emails = await listOrganizationProfileEmails(env.CONTROL_DB, organizationId);
    destination = emails.get(data.profileId)?.trim() ?? "";
  }
  if (!destination) {
    throw new TestEmailValidationError(
      "test_email_profile_missing_email",
      "The selected member does not have an email address on file.",
      400,
    );
  }
  return {
    destination,
    liveProfileId: data.profileId,
    recipientName: profile.displayName.trim() || "Member",
  };
}

async function renderLiveTestActionLinks(input: {
  readonly bodyLimit: number;
  readonly canonicalOrigin: string;
  readonly env: Env;
  readonly eventId: string | null;
  readonly organizationId: string;
  readonly profileId: string;
  readonly templatedContent: string;
}): Promise<string> {
  const delivery = { profileId: input.profileId, unsubscribeUrl: null };
  const withPollLinks = await renderPollLinks(
    input.env,
    input.organizationId,
    input.templatedContent,
    delivery,
    input.canonicalOrigin,
    input.bodyLimit,
  );
  const withRsvpLinks = await renderRsvpLinks(
    input.env,
    input.organizationId,
    withPollLinks,
    input.eventId,
    delivery,
    input.canonicalOrigin,
    input.bodyLimit,
  );
  return renderPlayerLinks(
    input.env,
    input.organizationId,
    withRsvpLinks,
    input.eventId,
    delivery,
    input.canonicalOrigin,
    input.bodyLimit,
  );
}

async function finalizeTestEmailContent(input: {
  readonly bodyLimit: number;
  readonly canonicalOrigin: string;
  readonly env: Env;
  readonly liveProfileId: string | null;
  readonly organizationId: string;
  readonly selectedEvent: OrganizationEvent | null;
  readonly templatedContent: string;
  readonly upcomingContext: Awaited<
    ReturnType<ReturnType<typeof organizationStoreStub>["readUpcomingPerformancesContext"]>
  > | null;
}): Promise<string> {
  const contentWithEventTicketLink = renderEventTicketLink(
    input.templatedContent,
    input.selectedEvent ? ticketSalesPath(input.selectedEvent) : null,
    input.canonicalOrigin,
    input.bodyLimit,
  );
  if (!input.upcomingContext) return contentWithEventTicketLink;
  let practiceLinksByEventId: ReadonlyMap<string, string> | undefined;
  if (input.upcomingContext.includeInternalNotes) {
    const withTracks = input.upcomingContext.performances.filter(
      (event) => event.hasPracticeTracks,
    );
    if (input.liveProfileId) {
      const liveProfileId = input.liveProfileId;
      practiceLinksByEventId = new Map(
        await Promise.all(
          withTracks.map(async (event) => {
            const token = await issuePlayerToken(
              input.env,
              input.organizationId,
              event.id,
              liveProfileId,
            );
            return [
              event.id,
              `${input.canonicalOrigin}/player?token=${encodeURIComponent(token)}`,
            ] as const;
          }),
        ),
      );
    } else {
      practiceLinksByEventId = new Map(
        withTracks.map((event) => [event.id, `${input.canonicalOrigin}/player?sample=1`] as const),
      );
    }
  }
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

function assertTestEmailDeliveryAllowed(delivery: {
  readonly failureDetail: string;
  readonly status: string;
}): void {
  if (delivery.status !== "suppressed") return;
  if (delivery.failureDetail === "sandbox recipient is not allowlisted") {
    throw new CommunicationRepositoryError("test_email_sandbox_recipient_not_allowlisted", 400);
  }
  if (delivery.failureDetail === "recipient is suppressed by provider feedback") {
    throw new CommunicationRepositoryError("test_email_recipient_suppressed", 409);
  }
  throw new CommunicationRepositoryError("test_email_delivery_disabled", 503);
}

export async function handleTestEmailDelivery(
  env: Env,
  organizationId: string,
  data: CommunicationTestEmailRequest,
  canonicalOrigin: string,
  idempotencyKey?: string,
  renderLimits?: CommunicationRenderLimits,
): Promise<{ readonly destination: string }> {
  const bodyLimit = renderLimits?.body ?? DEFAULT_COMMUNICATION_RENDER_BODY_LIMIT;
  const { destination, liveProfileId, recipientName } = await resolveTestEmailRecipient(
    env,
    organizationId,
    data,
  );
  await assertEmailProviderRecipientAvailable(env.CONTROL_DB, destination);
  const eventId = data.eventId ?? data.audience?.eventId ?? null;
  const {
    branding,
    loadedEvent: { event: selectedEvent, parentPerformance },
    senderConfig,
    timezone,
    upcomingContext,
    venues,
  } = await loadTestEmailContext(env, organizationId, data, eventId);
  const { address: venueAddress, name: venueName } = resolveTestEmailVenue(selectedEvent, venues);
  const rendered = renderTestEmailPayload({
    baseDomain: env.PRODUCT_BASE_DOMAIN || "localhost",
    branding,
    canonicalOrigin,
    contentMarkdown: data.contentMarkdown,
    event: selectedEvent,
    fromName: senderConfig.fromName,
    liveLinks: liveProfileId !== null,
    parentPerformance,
    recipientName,
    renderLimits,
    subject: data.subject,
    timezone,
    venueAddress,
    venueName,
  });
  const contentWithActionLinks = liveProfileId
    ? await renderLiveTestActionLinks({
        bodyLimit,
        canonicalOrigin,
        env,
        eventId: selectedEvent?.id ?? null,
        organizationId,
        profileId: liveProfileId,
        templatedContent: rendered.templatedContent,
      })
    : rendered.templatedContent;
  const contentWithUpcomingPerformances = await finalizeTestEmailContent({
    bodyLimit,
    canonicalOrigin,
    env,
    liveProfileId,
    organizationId,
    selectedEvent,
    templatedContent: contentWithActionLinks,
    upcomingContext,
  });

  assertTestEmailPlaceholdersResolved(rendered.templatedSubject, contentWithUpcomingPerformances);

  const delivery = await dispatchOrganizationEmail(env, {
    actorType: "administrator",
    automatic: false,
    category: "test",
    contentMarkdown: contentWithUpcomingPerformances,
    context: {
      branding,
      canonicalOrigin,
      logoUrl: rendered.organizationLogoUrl,
      orgName: rendered.organizationName,
      origin: canonicalOrigin,
      senderConfig,
    },
    destination,
    href: "/admin/communications",
    organizationId,
    organizationLogoUrl: rendered.organizationLogoUrl,
    organizationName: rendered.organizationName,
    recipientName,
    recordActivity: "rpc",
    sourceId: idempotencyKey ?? crypto.randomUUID(),
    sourceKind: "test_email",
    subject: `Test: ${rendered.templatedSubject}`,
  });
  assertTestEmailDeliveryAllowed(delivery);
  return { destination };
}

async function loadTestEmailContext(
  env: Env,
  organizationId: string,
  data: CommunicationTestEmailRequest,
  eventId: string | null,
) {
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
  return { branding, loadedEvent, senderConfig, timezone, upcomingContext, venues };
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
