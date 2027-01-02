import type {
  CommunicationAudienceRequest,
  CommunicationChannel,
  CommunicationReach,
  CommunicationScheduledMessage,
  OrganizationEvent,
  OrganizationRosterConfiguration,
} from "@choir/contracts";
import { AuthApiError } from "../../../api/client";
import type {
  CommunicationAudienceTarget,
  CommunicationSection,
  MessageOriginFilter,
  MessageStatusFilter,
  MessageWorkspaceMode,
  UnifiedCommunicationItem,
} from "./types";

export const defaultAudience: CommunicationAudienceRequest = {
  contactEmailStatus: null,
  contactIds: [],
  contactListIds: [],
  contactSmsStatus: null,
  contactSource: null,
  eventId: null,
  globalStatuses: ["Active"],
  profileIds: [],
  rsvp: "All",
  targetAudiences: ["Members"],
  ticketBuyerMode: "marketing",
  voiceParts: [],
};

export const audienceOptions: readonly CommunicationAudienceTarget[] = [
  "Members",
  "Contacts",
  "Ticket Buyers",
  "Donors",
];

export function failureMessage(error: unknown): string {
  return error instanceof AuthApiError
    ? error.message
    : "Organization communications are temporarily unavailable.";
}

export function displayDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(value),
  );
}

export function eventLabel(event: OrganizationEvent, timezone?: string | null): string {
  return `${event.title} · ${new Intl.DateTimeFormat(undefined, { dateStyle: "medium", ...(timezone ? { timeZone: timezone } : {}) }).format(new Date(event.startsAt))}`;
}

export function partitionCommunicationSelectorEvents(
  events: readonly OrganizationEvent[],
  nowMs?: number,
): {
  readonly past: readonly OrganizationEvent[];
  readonly upcoming: readonly OrganizationEvent[];
} {
  const cutoffMs = nowMs ?? 0;
  const upcomingEntries: { readonly event: OrganizationEvent; readonly startsAtMs: number }[] = [];
  const pastEntries: { readonly event: OrganizationEvent; readonly startsAtMs: number }[] = [];

  for (const event of events) {
    const startsAtMs = Date.parse(event.startsAt);
    if (nowMs !== undefined && Number.isFinite(startsAtMs) && startsAtMs < cutoffMs) {
      pastEntries.push({ event, startsAtMs });
    } else {
      upcomingEntries.push({ event, startsAtMs });
    }
  }

  upcomingEntries.sort(
    (left, right) =>
      left.startsAtMs - right.startsAtMs ||
      left.event.title.localeCompare(right.event.title) ||
      left.event.id.localeCompare(right.event.id),
  );
  pastEntries.sort(
    (left, right) =>
      right.startsAtMs - left.startsAtMs ||
      left.event.title.localeCompare(right.event.title) ||
      left.event.id.localeCompare(right.event.id),
  );

  return {
    past: pastEntries.map((entry) => entry.event),
    upcoming: upcomingEntries.map((entry) => entry.event),
  };
}

export function channelFromValue(value: string): CommunicationChannel {
  if (value === "SMS" || value === "Both") return value;
  return "Email";
}

export function getEmptyStateText(
  status: MessageStatusFilter,
  origin: MessageOriginFilter,
): string {
  if (status === "all") {
    if (origin === "manual") return "No manual messages found.";
    if (origin === "automated") return "No automated messages found.";
    return "No messages found.";
  }

  if (status === "draft") {
    if (origin === "automated") return "No automated drafts found.";
    if (origin === "manual") return "No manual drafts found.";
    return "No drafts found.";
  }

  const originAdjective = origin === "all" ? "" : origin === "manual" ? " manual" : " automated";

  switch (status) {
    case "scheduled":
      return `No scheduled${originAdjective} messages found.`;
    case "queued":
      return `No queued${originAdjective} messages found.`;
    case "sent":
      return `No sent${originAdjective} messages found.`;
    case "failed":
      return `No failed${originAdjective} messages found.`;
    default:
      return "No messages found matching the selected filter.";
  }
}

export interface InitialNavigationState {
  readonly attendeeEventId?: string;
  readonly attendeeRsvp?: "All" | "Yes" | "No" | "Pending";
  readonly contactListId?: string;
  readonly rsvpRequest?: {
    readonly eventId: string;
    readonly voiceParts: readonly string[];
    readonly globalStatuses: readonly ("Active" | "Idle" | "Inactive")[];
  };
  readonly searchQuery: string;
  readonly draftId: string | null;
  readonly messageMode: MessageWorkspaceMode;
  readonly originFilter: MessageOriginFilter;
  readonly section: CommunicationSection;
  readonly statusFilter: MessageStatusFilter;
}

function parseSearchOrigin(
  rawType: string | null,
  rawStatus: string | null,
  tab: string | null,
): MessageOriginFilter {
  if (rawType === "manual") return "manual";
  if (rawType === "automated" || rawStatus === "automated" || tab === "automated") {
    return "automated";
  }
  return "all";
}

function parseSearchStatus(rawStatus: string | null, tab: string | null): MessageStatusFilter {
  if (rawStatus === "draft" || rawStatus === "drafts") return "draft";
  if (rawStatus === "scheduled" || rawStatus === "upcoming") return "scheduled";
  if (rawStatus === "queued") return "queued";
  if (rawStatus === "sent") return "sent";
  if (rawStatus === "skipped") return "skipped";
  if (rawStatus === "failed") return "failed";
  if (!rawStatus) {
    if (tab === "drafts") return "draft";
    if (tab === "upcoming") return "scheduled";
  }
  return "all";
}

function parseNavigationMode(tab: string | null): {
  readonly messageMode: MessageWorkspaceMode;
  readonly section: CommunicationSection;
} {
  if (tab === "overview") return { messageMode: "list", section: "overview" };
  if (tab === "email-in") return { messageMode: "list", section: "email-in" };
  if (tab === "automations") return { messageMode: "list", section: "automations" };
  if (tab === "compose") return { messageMode: "compose", section: "messages" };
  if (tab === "templates") return { messageMode: "list", section: "templates" };
  if (tab === "settings") return { messageMode: "list", section: "settings" };
  return { messageMode: "list", section: "messages" };
}

function parseRsvpRequest(
  params: URLSearchParams,
  mode: MessageWorkspaceMode,
): InitialNavigationState["rsvpRequest"] {
  const eventId = params.get("rsvpEventId");
  const voiceParts = [...new Set(params.getAll("rsvpPart"))].filter(
    (part) => part.trim() !== "" && part.length <= 100,
  );
  const rawStatuses = params.getAll("rsvpStatus");
  const globalStatuses =
    rawStatuses.length === 0
      ? ["Active" as const]
      : [...new Set(rawStatuses)].filter(
          (status): status is "Active" | "Idle" | "Inactive" =>
            status === "Active" || status === "Idle" || status === "Inactive",
        );
  return mode === "compose" &&
    eventId &&
    voiceParts.length > 0 &&
    voiceParts.length <= 100 &&
    globalStatuses.length > 0
    ? { eventId, voiceParts, globalStatuses }
    : undefined;
}

function parseAttendeeRsvp(rawRsvp: string | null): InitialNavigationState["attendeeRsvp"] {
  if (rawRsvp === "All" || rawRsvp === "Yes" || rawRsvp === "No" || rawRsvp === "Pending") {
    return rawRsvp;
  }
  return undefined;
}

function composeSearchContext(params: URLSearchParams, messageMode: MessageWorkspaceMode) {
  const contactListId = params.get("contactListId");
  const attendeeEventId = params.get("attendeeEventId");
  const attendeeRsvp =
    messageMode === "compose" && attendeeEventId
      ? parseAttendeeRsvp(params.get("attendeeRsvp"))
      : undefined;
  const rsvpRequest = parseRsvpRequest(params, messageMode);
  return {
    ...(messageMode === "compose" && attendeeEventId ? { attendeeEventId } : {}),
    ...(attendeeRsvp ? { attendeeRsvp } : {}),
    ...(messageMode === "compose" && contactListId !== null ? { contactListId } : {}),
    ...(rsvpRequest ? { rsvpRequest } : {}),
  };
}

function searchTabParam(params: URLSearchParams): string | null {
  return (params.get("tab") ?? params.get("section"))?.toLowerCase() ?? null;
}

export function parseCommunicationSearch(search: string): InitialNavigationState {
  const params = new URLSearchParams(search);
  const draftId = params.get("draftId");
  const tab = searchTabParam(params);
  const rawStatus = (params.get("status") ?? params.get("filter"))?.toLowerCase() ?? null;
  const rawType = (params.get("type") ?? params.get("origin"))?.toLowerCase() ?? null;

  if (draftId) {
    return {
      searchQuery: "",
      draftId,
      messageMode: "compose",
      originFilter: "all",
      section: "messages",
      statusFilter: "all",
    };
  }

  const { messageMode, section } =
    tab === null && !rawStatus && !rawType && !params.has("q")
      ? { messageMode: "list" as const, section: "overview" as const }
      : parseNavigationMode(tab);
  return {
    ...composeSearchContext(params, messageMode),
    searchQuery: (params.get("q") ?? "").trim(),
    draftId: null,
    messageMode,
    originFilter: parseSearchOrigin(rawType, rawStatus, tab),
    section,
    statusFilter: parseSearchStatus(rawStatus, tab),
  };
}

export function recipientTypeSummary(audience: CommunicationAudienceRequest): string {
  if (audience.targetAudiences.length === 0) return "No recipient type selected";
  const targets = audience.targetAudiences.join(" + ");
  return audience.ticketBuyerMode === "ticket_service"
    ? `${targets} · Important notice for current ticket holders`
    : targets;
}

export function memberFiltersSummary(
  audience: CommunicationAudienceRequest,
  rosterConfiguration: OrganizationRosterConfiguration | null,
): string {
  if (audience.profileIds.length > 0) {
    return `${String(audience.profileIds.length)} selected member${audience.profileIds.length === 1 ? "" : "s"}`;
  }
  const parts: string[] = [];

  // Global statuses
  if (audience.globalStatuses.length === 1 && audience.globalStatuses[0] === "Active") {
    parts.push("Active");
  } else if (audience.globalStatuses.length > 0) {
    parts.push(audience.globalStatuses.map((s) => (s === "Idle" ? "On Break" : s)).join(", "));
  }

  // Voice parts / sections
  if (audience.voiceParts.length > 0) {
    if (rosterConfiguration) {
      const sectionNames = audience.voiceParts.map((code) => {
        const sec = rosterConfiguration.sections.find((s) => s.code === code);
        return sec?.name ?? code;
      });
      parts.push(sectionNames.join(" + "));
    } else {
      parts.push(audience.voiceParts.join(" + "));
    }
  } else {
    parts.push("All sections");
  }

  // RSVP response
  if (audience.eventId && audience.rsvp !== "All") {
    parts.push(`RSVP: ${audience.rsvp}`);
  }

  return parts.join(" · ");
}

export function contactFiltersSummary(
  audience: CommunicationAudienceRequest,
  listNames: ReadonlyMap<string, string>,
): string {
  const parts: string[] = [];
  if (audience.contactListIds.length === 0 && audience.contactIds.length === 0) {
    parts.push("All eligible contacts");
  } else {
    if (audience.contactListIds.length > 0) {
      const names = audience.contactListIds.map((id) => listNames.get(id) ?? "Selected list");
      parts.push(names.join(" + "));
    }
    if (audience.contactIds.length > 0) {
      parts.push(
        `${String(audience.contactIds.length)} selected contact${audience.contactIds.length === 1 ? "" : "s"}`,
      );
    }
  }
  if (audience.contactSource) parts.push(`Source: ${audience.contactSource}`);
  if (audience.contactEmailStatus) parts.push(`Email: ${audience.contactEmailStatus}`);
  if (audience.contactSmsStatus) parts.push(`SMS: ${audience.contactSmsStatus}`);
  return parts.join(" · ");
}

function eventPromotionOverflowText(reach: CommunicationReach): string {
  const issues: string[] = [];
  if (reach.ticketBuyerPurchasesOverLimit > 0) {
    issues.push(
      `${String(reach.ticketBuyerPurchasesOverLimit)} paid past ticket orders exceed the 10,000-recipient event-promotion limit; sending is blocked`,
    );
  }
  if (reach.audienceOverLimit) {
    issues.push(
      "this audience exceeds the 10,000-recipient event-promotion limit; sending is blocked",
    );
  }
  return issues.length > 0 ? ` · ${issues.join(" · ")}` : "";
}

export function reachSummaryText(
  reach: CommunicationReach,
  channel: CommunicationChannel,
  ticketBuyerMode: CommunicationAudienceRequest["ticketBuyerMode"] = "marketing",
): string {
  if (ticketBuyerMode === "ticket_service" && channel === "Email") {
    const reachableCount = reach.email;
    const unreachable =
      reach.unreachable > 0
        ? `${String(reach.unreachable)} are suppressed or undeliverable`
        : "0 are suppressed or undeliverable";
    const undeliverablePurchases =
      reach.undeliverableTicketBuyerPurchases > 0
        ? ` · ${String(reach.undeliverableTicketBuyerPurchases)} paid ticket orders have no matching Contact or usable email`
        : "";
    const purchasesOverLimit =
      reach.ticketBuyerPurchasesOverLimit > 0
        ? ` · ${String(reach.ticketBuyerPurchasesOverLimit)} paid ticket orders exceed the 10,000-order message limit; sending is blocked`
        : "";
    return `${String(reachableCount)} ticket-holder recipients can receive this email · ${unreachable}${undeliverablePurchases}${purchasesOverLimit}${eventPromotionOverflowText(reach)}`;
  }
  if (channel === "Email") {
    const reachableCount = reach.email;
    const reachable = `${String(reachableCount)} ${reachableCount === 1 ? "person can" : "people can"} receive this email`;
    const unreachable = reach.unreachable > 0 ? `${String(reach.unreachable)} cannot` : "0 cannot";
    return `${reachable} · ${unreachable}${eventPromotionOverflowText(reach)}`;
  }

  if (channel === "SMS") {
    const reachableCount = reach.sms;
    const reachable = `${String(reachableCount)} ${reachableCount === 1 ? "person can" : "people can"} receive this text`;
    const unreachable = reach.unreachable > 0 ? `${String(reach.unreachable)} cannot` : "0 cannot";
    return `${reachable} · ${unreachable}`;
  }

  return `${String(reach.total)} reachable · ${String(reach.email)} have email · ${String(reach.sms)} have SMS · ${String(reach.unreachable)} unreachable`;
}

export function scheduledMessageKindLabel(kind: CommunicationScheduledMessage["kind"]): string {
  switch (kind) {
    case "attendance_report":
      return "Attendance Report";
    case "event_reminder":
      return "Event Reminder";
    case "rsvp_follow_up":
      return "RSVP Follow-up";
    case "ticket_confirmation":
      return "Ticket Confirmation";
    case "checkout_reminder":
      return "Incomplete checkout reminder";
    case "ticket_closeout":
      return "Ticket Closeout";
    case "ticket_will_call":
      return "Will-call List";
    case "donor_list_reminder":
      return "Donor List";
    case "ticket_reminder":
      return "Ticket Reminder";
    case "ticket_refund":
      return "Ticket Refund Confirmation";
    case "audition_confirmation":
      return "Audition Confirmation";
    case "audition_reminder":
      return "Audition Reminder";
    default:
      return kind;
  }
}

export interface ScheduledMessageActionLink {
  readonly href: string;
  readonly label: string;
}

const STATIC_SCHEDULED_MESSAGE_LINKS: Partial<
  Record<CommunicationScheduledMessage["kind"], ScheduledMessageActionLink>
> = {
  attendance_report: { href: "/admin/attendance", label: "View attendance" },
  audition_confirmation: { href: "/admin/auditions", label: "View auditions" },
  audition_reminder: { href: "/admin/auditions", label: "View auditions" },
  checkout_reminder: { href: "/admin/settings?tab=payments", label: "View reminder settings" },
  donor_list_reminder: { href: "/admin/donations", label: "View donations" },
};

const TICKETING_SCHEDULED_MESSAGE_KINDS = new Set<CommunicationScheduledMessage["kind"]>([
  "ticket_confirmation",
  "ticket_closeout",
  "ticket_will_call",
  "ticket_reminder",
  "ticket_refund",
]);

export function scheduledMessageActionLink(
  scheduledMessage: CommunicationScheduledMessage,
): ScheduledMessageActionLink | null {
  const { eventId, kind } = scheduledMessage;
  const staticLink = STATIC_SCHEDULED_MESSAGE_LINKS[kind];
  if (staticLink) return staticLink;
  if (TICKETING_SCHEDULED_MESSAGE_KINDS.has(kind)) {
    return {
      href: eventId ? `/admin/tickets?eventId=${encodeURIComponent(eventId)}` : "/admin/tickets",
      label: "View ticketing",
    };
  }
  if (kind === "event_reminder" || kind === "rsvp_follow_up" || eventId) {
    return {
      href: eventId ? `/admin/rsvp?eventId=${encodeURIComponent(eventId)}` : "/admin/rsvp",
      label: "View event",
    };
  }
  return null;
}

export function unifiedItemSortTimestamp(item: UnifiedCommunicationItem): number {
  return new Date(item.timestamp).getTime() || 0;
}
