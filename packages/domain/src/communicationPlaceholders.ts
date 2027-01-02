import {
  UPCOMING_PERFORMANCES_PLACEHOLDER,
  shouldIncludeUnpublishedUpcomingPerformances,
  usesUpcomingPerformancesPlaceholder,
} from "./upcomingPerformances";

export type CommunicationAudienceTarget = "Members" | "Contacts" | "Ticket Buyers" | "Donors";
export type CommunicationChannel = "Both" | "Email" | "SMS";

export type CommunicationPlaceholderContext =
  | "standard"
  | "poll"
  | "ticket"
  | "bundle"
  | "attendance"
  | "audition"
  | "checkout"
  | "donation_thank_you";

export type CommunicationPlaceholderCategory =
  | "Recipient"
  | "Organization"
  | "Event"
  | "Poll"
  | "RSVP"
  | "Ticket"
  | "Order"
  | "Bundle"
  | "Attendance"
  | "Audition";

export interface CommunicationPlaceholderDefinition {
  readonly audience?: readonly CommunicationAudienceTarget[];
  readonly category: CommunicationPlaceholderCategory;
  readonly channels?: readonly CommunicationChannel[];
  readonly contexts: readonly CommunicationPlaceholderContext[];
  readonly description: string;
  readonly label: string;
  readonly requiresEvent?: boolean;
  readonly tag: string;
  readonly aliases?: readonly string[];
}

const legacyRecipientNameAliases = ["singerName", "buyerName"] as const;

export const communicationRecipientNamePlaceholderKeys = [
  "recipientName",
  ...legacyRecipientNameAliases,
] as const;

export const communicationEventInternalDetailsPlaceholderKeys = [
  "eventInternalDetails",
  "eventDetails",
] as const;

export interface CommunicationAudienceLike {
  readonly eventId?: string | null;
  readonly targetAudiences: readonly string[];
  readonly ticketBuyerMode?: "marketing" | "ticket_service";
}

export function isCommunicationAudienceTarget(
  target: string,
): target is CommunicationAudienceTarget {
  return (
    target === "Members" ||
    target === "Contacts" ||
    target === "Ticket Buyers" ||
    target === "Donors"
  );
}

export interface CommunicationContextIssue {
  readonly code:
    | "event_required"
    | "incompatible_audience"
    | "incompatible_channel"
    | "incompatible_context"
    | "no_upcoming_performances";
  readonly message: string;
  readonly placeholder?: string;
}

export interface CommunicationTemplateLike {
  readonly channel: CommunicationChannel;
  readonly contentMarkdown: string;
  readonly isSystem?: boolean;
  readonly subject: string;
  readonly title: string;
}

export const RSVP_LINKS_PLACEHOLDER = "{{RSVP_LINKS}}";

const pollPlaceholderPattern = /\{\{POLL_LINK:[0-9a-f-]{36}\}\}/i;
const rsvpLinksPlaceholderPattern = /\{\{RSVP_LINKS\}\}|\{rsvpLinks\}/gi;

export const communicationPlaceholderDefinitions: readonly CommunicationPlaceholderDefinition[] = [
  ...["checkoutSummary", "returnUrl"].map((key): CommunicationPlaceholderDefinition => ({
    category: "Order",
    contexts: ["checkout"],
    channels: ["Email"],
    description: "Available in incomplete checkout reminder templates.",
    label: key,
    tag: `{${key}}`,
  })),
  ...["donationAmount", "donationLevel"].map((key): CommunicationPlaceholderDefinition => ({
    category: "Order",
    contexts: ["checkout", "donation_thank_you"],
    channels: ["Email"],
    description: "Available in donation thank-you and checkout reminder templates.",
    label: key,
    tag: `{${key}}`,
  })),
  ...[
    { key: "donationDate", label: "Donation date", description: "The formatted date of the gift." },
    {
      key: "paymentMethod",
      label: "Payment method",
      description: "How the donation was received.",
    },
    {
      key: "tributeDetails",
      label: "Tribute details",
      description: "Tribute text when the gift was made in honor or memory of someone.",
    },
    {
      key: "donationDetails",
      label: "Additional gift details",
      description: "Optional bullet lines for giving level, sponsor recognition, and tribute.",
    },
    {
      key: "personalNote",
      label: "Personal note",
      description: "Optional custom note added by staff when sending a thank-you email.",
    },
    {
      key: "taxAcknowledgment",
      label: "Tax acknowledgment block",
      description:
        "Rendered nonprofit tax-deductible acknowledgment section when enabled in Donation Page settings.",
    },
    {
      key: "organizationEin",
      label: "Organization EIN",
      description: "Configured nonprofit Tax ID (EIN) when tax acknowledgment is enabled.",
    },
    {
      key: "taxAcknowledgmentStatement",
      label: "Tax acknowledgment statement",
      description:
        "Configured nonprofit tax-deductible statement when tax acknowledgment is enabled.",
    },
  ].map(({ description, key, label }): CommunicationPlaceholderDefinition => ({
    category: "Order",
    channels: ["Email"],
    contexts: ["donation_thank_you"],
    description,
    label,
    tag: `{${key}}`,
  })),
  {
    category: "Recipient",
    contexts: [
      "standard",
      "poll",
      "ticket",
      "bundle",
      "attendance",
      "audition",
      "checkout",
      "donation_thank_you",
    ],
    description: "The name of the person receiving this message.",
    label: "Recipient name",
    tag: "{recipientName}",
    aliases: [
      "{{recipientName}}",
      ...legacyRecipientNameAliases.flatMap((name) => [`{${name}}`, `{{${name}}}`]),
    ],
  },
  {
    category: "Organization",
    contexts: ["standard", "donation_thank_you"],
    description:
      "Renders the organization logo in email messages, falling back to styled organization name.",
    label: "Organization logo",
    tag: "{organizationLogo}",
  },
  {
    category: "Organization",
    contexts: ["standard", "checkout", "donation_thank_you"],
    description: "The organization name.",
    label: "Organization name",
    tag: "{organizationName}",
  },
  {
    audience: ["Members", "Ticket Buyers", "Contacts"],
    category: "Event",
    contexts: ["standard", "attendance", "ticket"],
    description: "The title of the selected event.",
    label: "Event title",
    requiresEvent: true,
    tag: "{eventTitle}",
  },
  {
    audience: ["Members"],
    category: "Event",
    contexts: ["standard", "attendance"],
    description: "The event type, such as Performance or Rehearsal.",
    label: "Event type",
    requiresEvent: true,
    tag: "{eventType}",
  },
  {
    audience: ["Members", "Ticket Buyers", "Contacts"],
    category: "Event",
    contexts: ["standard", "attendance", "ticket"],
    description: "The selected event's day of the week, date, and time.",
    label: "Event date",
    requiresEvent: true,
    tag: "{eventDate}",
  },
  {
    audience: ["Members", "Contacts"],
    category: "Event",
    contexts: ["standard", "attendance"],
    description: "The event's venue, address, and Google Maps link.",
    label: "Event location",
    requiresEvent: true,
    tag: "{eventLocation}",
  },
  {
    audience: ["Ticket Buyers", "Contacts"],
    category: "Ticket",
    channels: ["Email"],
    contexts: ["standard"],
    description: "A public link to the selected Performance's ticket purchase page.",
    label: "Event ticket page",
    requiresEvent: true,
    tag: "{{EVENT_TICKET_LINK}}",
  },
  {
    audience: ["Members"],
    category: "Event",
    contexts: ["standard"],
    description: "The call time entered for the selected event.",
    label: "Call time",
    requiresEvent: true,
    tag: "{eventCallTime}",
  },
  {
    audience: ["Members"],
    category: "Event",
    contexts: ["standard", "attendance"],
    description: "The event's internal details.",
    label: "Internal details",
    requiresEvent: true,
    tag: "{eventInternalDetails}",
    aliases: ["{{eventInternalDetails}}", "{eventDetails}", "{{eventDetails}}"],
  },
  {
    audience: ["Members"],
    category: "Event",
    contexts: ["standard"],
    description:
      "The approved set list for the selected event (or its linked performance when a rehearsal has no published set list).",
    label: "Set list",
    requiresEvent: true,
    tag: "{setlist}",
  },
  {
    category: "Event",
    channels: ["Email"],
    contexts: ["standard"],
    description:
      "A chronological list of upcoming performances with title, date and time, doors open time, venue or location with a Google Maps link, and a ticket link when ticketing is enabled. Shows published performances (with public descriptions) when external recipients are included, and all active upcoming performances (with call time, RSVP deadline, Practice Player links, approved set lists, and internal notes) for Members-only.",
    label: "Upcoming performances",
    tag: UPCOMING_PERFORMANCES_PLACEHOLDER,
  },
  {
    audience: ["Ticket Buyers"],
    category: "Order",
    channels: ["Email"],
    contexts: ["ticket", "bundle"],
    description: "The number of tickets or bundle passes in the order.",
    label: "Ticket quantity",
    tag: "{ticketQuantity}",
  },
  {
    audience: ["Ticket Buyers"],
    category: "Order",
    channels: ["Email"],
    contexts: ["ticket", "bundle"],
    description: "The total amount paid for the ticket order.",
    label: "Ticket total",
    tag: "{ticketAmount}",
  },
  {
    audience: ["Ticket Buyers"],
    category: "Bundle",
    channels: ["Email"],
    contexts: ["bundle"],
    description: "The bundle name, when the order is for a ticket bundle.",
    label: "Ticket bundle name",
    tag: "{ticketBundleName}",
  },
  {
    audience: ["Ticket Buyers"],
    category: "Bundle",
    channels: ["Email"],
    contexts: ["bundle"],
    description:
      "A chronological list of included concerts with each title, date and time, venue, and address or event-location fallback.",
    label: "Included concerts",
    tag: "{{TICKET_EVENT_LIST}}",
  },
  {
    audience: ["Ticket Buyers"],
    category: "Ticket",
    channels: ["Email"],
    contexts: ["ticket", "bundle"],
    description: "A no-login link to the buyer's ticket order and credential.",
    label: "Ticket order link (no login)",
    tag: "{{TICKET_LINK}}",
  },
  {
    audience: ["Ticket Buyers"],
    category: "Ticket",
    channels: ["Email"],
    contexts: ["ticket"],
    description: "A no-login link to the buyer's ticket order details or gift share page.",
    label: "Order details link (no login)",
    tag: "{{TICKET_ORDER_LINK}}",
  },
  {
    audience: ["Ticket Buyers"],
    category: "Ticket",
    channels: ["Email"],
    contexts: ["ticket"],
    description: "A no-login link for a gift recipient to open their concert tickets.",
    label: "Gift ticket link (no login)",
    tag: "{{GIFT_TICKET_LINK}}",
  },
  {
    audience: ["Ticket Buyers"],
    category: "Ticket",
    channels: ["Email"],
    contexts: ["ticket"],
    description: "A list of upcoming ticket orders and QR-code links for Find My Tickets lookups.",
    label: "Upcoming ticket lookup list",
    tag: "{{TICKET_LOOKUP_LIST}}",
  },
  {
    audience: ["Members"],
    category: "RSVP",
    channels: ["Email"],
    contexts: ["standard"],
    description: "A personalized RSVP page link. Members can respond without signing in.",
    label: "RSVP link (no login)",
    requiresEvent: true,
    tag: "{{RSVP_LINKS}}",
  },
  {
    audience: ["Members"],
    category: "Event",
    channels: ["Email"],
    contexts: ["standard"],
    description:
      "A personalized practice player link for the selected event. Members can listen without signing in.",
    label: "Practice player link (no login)",
    requiresEvent: true,
    tag: "{{PLAYER_LINK}}",
  },
  {
    audience: ["Members"],
    category: "Attendance",
    channels: ["Email"],
    contexts: ["attendance"],
    description: "The percentage of rostered people marked Present in an attendance report.",
    label: "Attendance rate",
    requiresEvent: true,
    tag: "{attendanceRate}",
  },
  {
    audience: ["Members"],
    category: "Attendance",
    channels: ["Email"],
    contexts: ["attendance"],
    description: "The number of people marked Present.",
    label: "Present count",
    requiresEvent: true,
    tag: "{presentCount}",
  },
  {
    audience: ["Members"],
    category: "Attendance",
    channels: ["Email"],
    contexts: ["attendance"],
    description: "The total number of rostered people in the report.",
    label: "Total count",
    requiresEvent: true,
    tag: "{totalCount}",
  },
  {
    audience: ["Members"],
    category: "Attendance",
    channels: ["Email"],
    contexts: ["attendance"],
    description: "A Markdown list of Profiles not marked Present.",
    label: "Absentee list",
    requiresEvent: true,
    tag: "{absenteesList}",
  },
  {
    audience: ["Members"],
    category: "Attendance",
    channels: ["Email"],
    contexts: ["attendance"],
    description: "A section naming Profiles over the linked-Rehearsal warning threshold.",
    label: "Warning section",
    requiresEvent: true,
    tag: "{thresholdWarningsSection}",
  },
  {
    category: "Audition",
    channels: ["Email"],
    contexts: ["audition"],
    description: "The scheduled audition date.",
    label: "Audition date",
    tag: "{auditionDate}",
  },
  {
    category: "Audition",
    channels: ["Email"],
    contexts: ["audition"],
    description: "The scheduled audition time.",
    label: "Audition time",
    tag: "{auditionTime}",
  },
  {
    category: "Audition",
    channels: ["Email"],
    contexts: ["audition"],
    description: "The scheduled audition date and time together.",
    label: "Audition date and time",
    tag: "{auditionDateTime}",
  },
  {
    category: "Audition",
    channels: ["Email"],
    contexts: ["audition"],
    description: "The audition venue and address.",
    label: "Audition location",
    tag: "{auditionLocation}",
  },
  {
    category: "Audition",
    channels: ["Email"],
    contexts: ["audition"],
    description: "A no-login link for the applicant to review or update their audition.",
    label: "Audition link (no login)",
    tag: "{{AUDITION_LINK}}",
  },
];

function containsAny(text: string, values: readonly string[]): boolean {
  return values.some((value) => text.includes(value));
}

export function determineCommunicationPlaceholderContext(
  text: string,
): CommunicationPlaceholderContext {
  const normalized = text.toLowerCase();
  if (
    containsAny(normalized, [
      "incomplete ticket checkout reminder",
      "incomplete donation checkout reminder",
      "{checkoutsummary}",
      "{returnurl}",
      "{donationamount}",
      "{donationlevel}",
    ])
  )
    return "checkout";

  if (pollPlaceholderPattern.test(text) || normalized.includes("poll:")) return "poll";
  if (
    containsAny(normalized, [
      "{ticketbundlename}",
      "{{ticket_event_list}}",
      "bundle ticket confirmation",
      "bundle ticket",
    ])
  ) {
    return "bundle";
  }
  if (
    containsAny(normalized, [
      "{ticketquantity}",
      "{ticketamount}",
      "{{ticket_link}}",
      "ticket confirmation",
      "ticket reminder",
    ])
  ) {
    return "ticket";
  }
  if (
    containsAny(normalized, [
      "{attendancerate}",
      "{presentcount}",
      "{totalcount}",
      "{absenteeslist}",
      "{thresholdwarningssection}",
      "attendance report",
    ])
  ) {
    return "attendance";
  }
  if (
    containsAny(normalized, [
      "{auditiondate}",
      "{auditiontime}",
      "{auditiondatetime}",
      "{auditionlocation}",
      "{{audition_link}}",
      "audition",
    ])
  ) {
    return "audition";
  }
  return "standard";
}

function pollPlaceholder(contentMarkdown: string): CommunicationPlaceholderDefinition | null {
  const match = pollPlaceholderPattern.exec(contentMarkdown);
  if (!match) return null;
  return {
    audience: ["Members"],
    category: "Poll",
    channels: ["Email"],
    contexts: ["poll"],
    description: "A private, reusable response link for this poll and each member.",
    label: "Poll response link",
    tag: match[0],
  };
}

export function isPlaceholderCompatibleWithAudience(
  placeholder: CommunicationPlaceholderDefinition,
  targetAudiences: readonly string[],
): boolean {
  const allowed = placeholder.audience;
  if (!allowed || targetAudiences.length === 0) return true;
  return targetAudiences.every((target) =>
    isCommunicationAudienceTarget(target) ? allowed.includes(target) : false,
  );
}

export function isPlaceholderCompatibleWithChannel(
  placeholder: CommunicationPlaceholderDefinition,
  channel: CommunicationChannel,
): boolean {
  if (!placeholder.channels) return true;
  if (channel === "Both") {
    return placeholder.channels.includes("Email") && placeholder.channels.includes("SMS");
  }
  return placeholder.channels.includes(channel);
}

export function findCommunicationPlaceholderDefinition(
  tag: string,
): CommunicationPlaceholderDefinition | null {
  if (pollPlaceholderPattern.test(tag)) {
    return {
      audience: ["Members"],
      category: "Poll",
      channels: ["Email"],
      contexts: ["poll"],
      description: "A private, reusable response link for this poll and each member.",
      label: "Poll response link",
      tag,
    };
  }
  return (
    communicationPlaceholderDefinitions.find(
      (placeholder) =>
        placeholder.tag.toLowerCase() === tag.toLowerCase() ||
        placeholder.aliases?.some((alias) => alias.toLowerCase() === tag.toLowerCase()),
    ) ?? null
  );
}

export function extractCommunicationPlaceholders(text: string): readonly string[] {
  const found = new Set<string>();
  const tokenMatches = text.matchAll(/\{\{[^{}]+\}\}|\{[^{}]+\}/g);
  for (const [match] of tokenMatches) {
    if (findCommunicationPlaceholderDefinition(match)) found.add(match);
  }
  return Array.from(found);
}

export function visibleCommunicationPlaceholders(
  audience: CommunicationAudienceLike,
  channel: CommunicationChannel,
  context: CommunicationPlaceholderContext = "standard",
  contentMarkdown = "",
  eventContextId?: string | null,
): readonly CommunicationPlaceholderDefinition[] {
  const placeholders = [
    ...communicationPlaceholderDefinitions.filter((placeholder) =>
      placeholder.contexts.includes(context),
    ),
    ...(context === "poll" ? [pollPlaceholder(contentMarkdown)] : []),
  ].filter((placeholder): placeholder is CommunicationPlaceholderDefinition =>
    Boolean(placeholder),
  );

  return placeholders.filter((placeholder) => {
    const audienceMatches = isPlaceholderCompatibleWithAudience(
      placeholder,
      audience.targetAudiences,
    );
    const channelMatches = isPlaceholderCompatibleWithChannel(placeholder, channel);
    const orderContext = context === "ticket" || context === "bundle";
    const eventMatches =
      !placeholder.requiresEvent || orderContext || Boolean(eventContextId ?? audience.eventId);
    return audienceMatches && channelMatches && eventMatches;
  });
}

export function hasEventDependentCommunicationPlaceholders(
  audience: CommunicationAudienceLike,
  channel: CommunicationChannel,
  context: CommunicationPlaceholderContext,
): boolean {
  if (context === "ticket" || context === "bundle") return false;
  return communicationPlaceholderDefinitions.some(
    (placeholder) =>
      placeholder.requiresEvent &&
      placeholder.contexts.includes(context) &&
      isPlaceholderCompatibleWithAudience(placeholder, audience.targetAudiences) &&
      isPlaceholderCompatibleWithChannel(placeholder, channel),
  );
}

function ticketServiceAudienceIssues(
  audience: CommunicationAudienceLike,
  channel: CommunicationChannel,
): readonly CommunicationContextIssue[] {
  if (audience.ticketBuyerMode !== "ticket_service") return [];

  const issues: CommunicationContextIssue[] = [];
  if (channel !== "Email") {
    issues.push({
      code: "incompatible_channel",
      message:
        "Important ticket-holder notices can only be sent by email. Switch to Email delivery.",
    });
  }
  if (!audience.eventId) {
    issues.push({
      code: "event_required",
      message: "Select the affected performance to contact its ticket holders.",
    });
  }
  if (audience.targetAudiences.length !== 1 || audience.targetAudiences[0] !== "Ticket Buyers") {
    issues.push({
      code: "incompatible_audience",
      message: "Important ticket-holder notices can only target Ticket Buyers.",
    });
  }
  return issues;
}

export interface CommunicationEventPromotionLike {
  readonly eventId: string;
  readonly [key: string]: unknown;
}

function hasCommunicationEventContext(
  requestedEventId: string | null | undefined,
  audienceEventId: string | null | undefined,
  promotionEventId?: string | null,
): boolean {
  return Boolean(requestedEventId ?? promotionEventId ?? audienceEventId);
}

function validatePlaceholderDefinition(
  def: CommunicationPlaceholderDefinition,
  tag: string,
  audience: CommunicationAudienceLike,
  channel: CommunicationChannel,
  context: CommunicationPlaceholderContext,
  hasEventContext: boolean,
): CommunicationContextIssue | null {
  const isOrderContext = context === "ticket" || context === "bundle";

  // 1. Check audience compatibility (every selected audience must be supported)
  if (!isPlaceholderCompatibleWithAudience(def, audience.targetAudiences)) {
    const supported = def.audience?.join(" or ") ?? "all audiences";
    const incompatibleSelected = audience.targetAudiences.filter((target) => {
      if (!isCommunicationAudienceTarget(target)) return true;
      return !def.audience?.includes(target);
    });
    return {
      code: "incompatible_audience",
      message: `${def.label} can only be used when all selected recipients are ${supported}. ${incompatibleSelected.join(" and ")} ${incompatibleSelected.length === 1 ? "is" : "are"} currently included.`,
      placeholder: tag,
    };
  }

  // 2. Check channel compatibility
  if (!isPlaceholderCompatibleWithChannel(def, channel)) {
    return {
      code: "incompatible_channel",
      message: `${def.label} is only available for ${def.channels?.join(" or ") ?? "specific"} delivery.`,
      placeholder: tag,
    };
  }

  // 3. Check event requirement
  if (def.requiresEvent && !isOrderContext && !hasEventContext) {
    return {
      code: "event_required",
      message: `${def.label} requires an event to be selected.`,
      placeholder: tag,
    };
  }

  // 4. Check context requirement
  if (!def.contexts.includes(context)) {
    return {
      code: "incompatible_context",
      message: `${def.label} cannot be used in this message context.`,
      placeholder: tag,
    };
  }

  return null;
}

export function validateCommunicationContext(request: {
  readonly audience: CommunicationAudienceLike;
  readonly channel: CommunicationChannel;
  readonly contentMarkdown: string;
  readonly eventId?: string | null | undefined;
  readonly eventPromotion?: CommunicationEventPromotionLike | null | undefined;
  readonly subject: string;
  readonly upcomingPerformanceCount?: number | undefined;
}): readonly CommunicationContextIssue[] {
  const { audience, channel, contentMarkdown, subject } = request;
  const fullText = `${subject}\n${contentMarkdown}`;
  const usedTags = extractCommunicationPlaceholders(fullText);
  const context = determineCommunicationPlaceholderContext(fullText);
  const issues: CommunicationContextIssue[] = [...ticketServiceAudienceIssues(audience, channel)];
  const hasEventContext = hasCommunicationEventContext(
    request.eventId,
    audience.eventId,
    request.eventPromotion?.eventId,
  );

  for (const tag of usedTags) {
    const def = findCommunicationPlaceholderDefinition(tag);
    if (!def) continue;

    const issue = validatePlaceholderDefinition(
      def,
      tag,
      audience,
      channel,
      context,
      hasEventContext,
    );
    if (issue) {
      issues.push(issue);
      continue;
    }

    if (def.tag === UPCOMING_PERFORMANCES_PLACEHOLDER) {
      if (usesUpcomingPerformancesPlaceholder(subject)) {
        issues.push({
          code: "incompatible_context",
          message:
            "Upcoming performances can only be used in the message body, not the subject line.",
          placeholder: tag,
        });
      } else if (request.upcomingPerformanceCount === 0) {
        const includeUnpublished = shouldIncludeUnpublishedUpcomingPerformances(
          audience.targetAudiences,
        );
        issues.push({
          code: "no_upcoming_performances",
          message: includeUnpublished
            ? `There are no upcoming non-canceled performances scheduled to insert. Add a performance or remove ${tag}.`
            : `There are no upcoming published performances scheduled to insert. Publish a performance, target Members only, or remove ${tag}.`,
          placeholder: tag,
        });
      }
    }
  }

  return issues;
}

export function templateMatchesCommunicationContext(
  template: CommunicationTemplateLike,
  audience: CommunicationAudienceLike,
  channel: CommunicationChannel,
  eventContextId?: string | null,
): boolean {
  if (template.channel !== channel && template.channel !== "Both" && channel !== "Both") {
    return false;
  }
  const text = `${template.title}\n${template.subject}\n${template.contentMarkdown}`;
  const context = determineCommunicationPlaceholderContext(text);
  const visible = visibleCommunicationPlaceholders(
    audience,
    channel,
    context,
    template.contentMarkdown,
    eventContextId,
  );
  const usedTags = extractCommunicationPlaceholders(text);
  return usedTags.every((tag) => {
    const definition = findCommunicationPlaceholderDefinition(tag);
    return definition !== null && visible.some((placeholder) => placeholder.tag === definition.tag);
  });
}

export function removeCommunicationPlaceholder(text: string, tag: string): string {
  return text
    .split(tag)
    .join("")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export interface RsvpClosedCommunicationWarning {
  readonly message: string;
  readonly placeholders: readonly string[];
}

export interface RsvpIneligibleRecipientsWarning {
  readonly message: string;
  readonly missingVoicePartCount: number;
  readonly placeholders: readonly string[];
  readonly recipients: readonly {
    readonly displayName: string;
    readonly profileId: string;
    readonly reason: "missing_voice_part";
  }[];
}

function unblockedRsvpPlaceholders(
  subject: string,
  contentMarkdown: string,
  contextIssues: readonly CommunicationContextIssue[],
): readonly string[] {
  const fullText = `${subject}\n${contentMarkdown}`;
  const blockedPlaceholders = new Set(
    contextIssues
      .map((issue) => issue.placeholder?.toLowerCase())
      .filter((placeholder): placeholder is string => Boolean(placeholder)),
  );
  return Array.from(
    new Set(Array.from(fullText.matchAll(rsvpLinksPlaceholderPattern), (match) => match[0])),
  ).filter((tag) => !blockedPlaceholders.has(tag.toLowerCase()));
}

export function getRsvpClosedCommunicationWarning(input: {
  readonly contentMarkdown: string;
  readonly contextIssues?: readonly CommunicationContextIssue[] | undefined;
  readonly selectedEvent: {
    readonly isCanceled?: boolean | undefined;
    readonly otherEventRsvpMode?: "off" | "optional" | "response_requested" | null | undefined;
    readonly rsvpDeadlineDate?: string | null | undefined;
    readonly rsvpDeadlinePassed?: boolean | undefined;
    readonly rsvpSelfServiceOpen?: boolean | undefined;
    readonly title: string;
    readonly type?: "Performance" | "Rehearsal" | "Other" | undefined;
  } | null;
  readonly subject: string;
}): RsvpClosedCommunicationWarning | null {
  const { contentMarkdown, contextIssues = [], selectedEvent, subject } = input;
  if (!selectedEvent) return null;
  const isCanceled = selectedEvent.isCanceled === true;
  const isOtherRsvpOff =
    selectedEvent.type === "Other" && selectedEvent.otherEventRsvpMode === "off";
  const rsvpClosed =
    isCanceled ||
    isOtherRsvpOff ||
    selectedEvent.rsvpSelfServiceOpen === false ||
    selectedEvent.rsvpDeadlinePassed === true;
  if (!rsvpClosed) return null;

  const placeholders = unblockedRsvpPlaceholders(subject, contentMarkdown, contextIssues);
  if (placeholders.length === 0) return null;

  if (isCanceled) {
    return {
      message: `${selectedEvent.title} has been canceled, so RSVP responses are closed. Recipients who open this link will see a closed-RSVP notice instead of the form.`,
      placeholders,
    };
  }
  if (isOtherRsvpOff) {
    return {
      message: `RSVPs are turned off for ${selectedEvent.title}. Recipients who open this link will see a closed-RSVP notice instead of the form.`,
      placeholders,
    };
  }

  const deadlineDetail =
    selectedEvent.rsvpDeadlinePassed && selectedEvent.rsvpDeadlineDate
      ? ` (deadline was ${selectedEvent.rsvpDeadlineDate})`
      : "";
  return {
    message: `Self-service RSVP is closed for ${selectedEvent.title}${deadlineDetail}. Recipients who open this link will see their recorded response and a closed-RSVP notice instead of the form.`,
    placeholders,
  };
}

export function getRsvpIneligibleRecipientsWarning(input: {
  readonly contentMarkdown: string;
  readonly contextIssues?: readonly CommunicationContextIssue[] | undefined;
  readonly rsvpIneligible?:
    | {
        readonly missingVoicePartCount: number;
        readonly recipients: readonly {
          readonly displayName: string;
          readonly profileId: string;
          readonly reason: "missing_voice_part";
        }[];
      }
    | null
    | undefined;
  readonly selectedEvent: {
    readonly title: string;
    readonly type?: "Performance" | "Rehearsal" | "Other" | undefined;
  } | null;
  readonly subject: string;
}): RsvpIneligibleRecipientsWarning | null {
  const { contentMarkdown, contextIssues = [], rsvpIneligible, selectedEvent, subject } = input;
  if (!selectedEvent) return null;
  if (selectedEvent.type === "Other") return null;
  if (!rsvpIneligible || rsvpIneligible.missingVoicePartCount === 0) return null;

  const placeholders = unblockedRsvpPlaceholders(subject, contentMarkdown, contextIssues);
  if (placeholders.length === 0) return null;

  const count = rsvpIneligible.missingVoicePartCount;
  const message =
    count === 1
      ? `1 email recipient in this audience has no voice part assigned and will be blocked from submitting an RSVP for ${selectedEvent.title}. Assign a voice part to their profile or remove them from this message.`
      : `${String(count)} email recipients in this audience have no voice part assigned and will be blocked from submitting an RSVP for ${selectedEvent.title}. Assign a voice part to their profiles or remove them from this message.`;

  return {
    message,
    missingVoicePartCount: count,
    placeholders,
    recipients: rsvpIneligible.recipients,
  };
}
