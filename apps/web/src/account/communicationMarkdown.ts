import type {
  CommunicationChannel,
  OrganizationBranding,
  OrganizationEvent,
  OrganizationVenue,
} from "@choir/contracts";
import {
  UPCOMING_PERFORMANCES_PLACEHOLDER,
  communicationRecipientNamePlaceholderKeys,
  filterUpcomingPerformances,
  formatClockTime12Hour,
  formatCommunicationEventDate,
  formatCommunicationEventLocation,
  formatCommunicationSetList,
  formatUpcomingPerformancesList,
  renderOrganizationLogoPlaceholder,
  replaceUpcomingPerformancesPlaceholder,
  resolveCommunicationSetList,
  shouldIncludeUnpublishedUpcomingPerformances,
  type CommunicationAudienceLike,
  type UpcomingPerformanceListItem,
} from "@choir/domain";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isSafeHttpUrl(value: string): boolean {
  if (value.startsWith("/") && !value.startsWith("//")) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

const MARKDOWN_ESCAPE_PATTERN = /\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/g;
const ESCAPE_PLACEHOLDER_PREFIX = "\uE000";
const ESCAPE_PLACEHOLDER_SUFFIX = "\uE001";
const ESCAPE_RESTORE_PATTERN = /\uE000([0-9a-f]+)\uE001/g;

function protectMarkdownEscapes(value: string): string {
  return value.replace(
    MARKDOWN_ESCAPE_PATTERN,
    (_, char: string) =>
      `${ESCAPE_PLACEHOLDER_PREFIX}${char.charCodeAt(0).toString(16)}${ESCAPE_PLACEHOLDER_SUFFIX}`,
  );
}

function restoreMarkdownEscapedHtml(value: string): string {
  return value.replace(ESCAPE_RESTORE_PATTERN, (_, hex: string) =>
    escapeHtml(String.fromCharCode(Number.parseInt(hex, 16))),
  );
}

function restoreMarkdownEscapedText(value: string): string {
  return value.replace(ESCAPE_RESTORE_PATTERN, (_, hex: string) =>
    String.fromCharCode(Number.parseInt(hex, 16)),
  );
}

function renderMarkdownEmphasis(value: string): string {
  return escapeHtml(value)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/__([^_]+)__/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>")
    .replace(/_([^_]+)_/g, "<em>$1</em>");
}

function renderMarkdownText(value: string): string {
  let cursor = 0;
  let rendered = "";
  for (const code of value.matchAll(/`([^`]+)`/g)) {
    rendered += renderMarkdownEmphasis(value.slice(cursor, code.index));
    rendered += `<code>${escapeHtml(code[1] ?? "")}</code>`;
    cursor = code.index + code[0].length;
  }
  return rendered + renderMarkdownEmphasis(value.slice(cursor));
}

const INLINE_TOKEN_PATTERN = /(\[([^\]]+)\]\(([^)]+)\))|(\{\{POLL_LINK:[0-9a-f-]{36}\}\})/gi;

function renderInline(value: string, preview = true): string {
  let cursor = 0;
  let rendered = "";
  for (const match of value.matchAll(INLINE_TOKEN_PATTERN)) {
    rendered += renderMarkdownText(value.slice(cursor, match.index));
    if (match[4]) {
      rendered += preview
        ? '<span class="communication-poll-link-placeholder">Respond Here (No login required)</span>'
        : escapeHtml(match[4]);
    } else {
      const rawLink = match[1] ?? "";
      const label = match[2] ?? "Open link";
      const url = match[3] ?? "";
      const effectiveUrl = restoreMarkdownEscapedText(url);
      if (isSafeHttpUrl(effectiveUrl)) {
        const target = effectiveUrl.startsWith("/")
          ? ""
          : ' target="_blank" rel="noopener noreferrer"';
        rendered += `<a href="${escapeHtml(effectiveUrl)}"${target}>${renderMarkdownText(label)}</a>`;
      } else {
        rendered += renderMarkdownText(rawLink);
      }
    }
    cursor = match.index + match[0].length;
  }
  return rendered + renderMarkdownText(value.slice(cursor));
}

export function renderCommunicationEditorInline(value: string): string {
  const source = value.replace(/\{\{[\w:-]+\}\}/g, (tag) => tag.replaceAll("_", "\\_"));
  return restoreMarkdownEscapedHtml(renderInline(protectMarkdownEscapes(source), false));
}

const SAMPLE_COMMUNICATION_EVENT_DATE = "Thursday, August 20, 2026 at 7:00 PM";

function formatPreviewDate(value: string, timezone: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? SAMPLE_COMMUNICATION_EVENT_DATE
    : formatCommunicationEventDate(value, timezone);
}

function formatPreviewTime(value: string): string {
  const formatted = formatClockTime12Hour(value);
  return formatted.length > 0 ? formatted : "6:30 PM";
}

function previewText(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim() ?? "";
  return trimmed.length > 0 ? trimmed : fallback;
}

function resolvePreviewEventLocation(
  event: OrganizationEvent | null,
  venues: readonly OrganizationVenue[] | undefined,
): string {
  if (!event) {
    return formatCommunicationEventLocation({
      venueAddress: "12 Main Street",
      venueName: "Main Hall",
    });
  }
  const venue =
    event.venueId && venues ? venues.find((item) => item.id === event.venueId) : undefined;
  const formatted = formatCommunicationEventLocation({
    location: event.location,
    venueAddress: venue?.address,
    venueName: venue?.name,
  });
  return (
    formatted ||
    formatCommunicationEventLocation({
      venueAddress: "12 Main Street",
      venueName: "Main Hall",
    })
  );
}

export const SAMPLE_COMMUNICATION_RECIPIENT_NAME = "Johann Sebastian Bach";

export interface CommunicationPreviewOptions {
  readonly audience?: CommunicationAudienceLike | undefined;
  readonly events?: readonly OrganizationEvent[] | undefined;
  readonly nowMs?: number | undefined;
  readonly venues?: readonly OrganizationVenue[] | undefined;
}

function previewUpcomingPerformancesValue(
  timezone: string | null,
  options?: CommunicationPreviewOptions,
): string {
  if (!options?.events) {
    const location = formatCommunicationEventLocation(
      { venueAddress: "12 Main Street", venueName: "Main Hall" },
      { includeMapLink: true },
    );
    return `### Example Performance\n- **Date and time:** ${SAMPLE_COMMUNICATION_EVENT_DATE}\n- **Location:** ${location}\n- **Tickets:** [Buy tickets](/tickets/example-performance)`;
  }
  const includeUnpublished = options.audience
    ? shouldIncludeUnpublishedUpcomingPerformances(options.audience.targetAudiences)
    : false;
  const nowMs = options.nowMs ?? Date.now();
  const venueById = new Map((options.venues ?? []).map((venue) => [venue.id, venue]));
  const items: UpcomingPerformanceListItem[] = options.events.map((eventItem) => {
    const venue = eventItem.venueId ? venueById.get(eventItem.venueId) : undefined;
    const approvedSetList = includeUnpublished && eventItem.setListApproved;
    const hasPracticeTracks =
      approvedSetList &&
      eventItem.setList.some(
        (item) => item.type !== "intermission" && item.title.trim().length > 0,
      );
    return {
      callTime: includeUnpublished ? eventItem.callTime : "",
      details: includeUnpublished ? eventItem.details : "",
      doorsOpenTime: eventItem.doorsOpenTime,
      hasPracticeTracks,
      id: eventItem.id,
      isArchived: false,
      isCanceled: eventItem.isCanceled,
      isTicketingEnabled: eventItem.isTicketingEnabled,
      location: eventItem.location,
      publicDetails: eventItem.publicDetails,
      publishOnWebsite: eventItem.publishOnWebsite,
      rsvpDeadlineDate: includeUnpublished ? eventItem.rsvpDeadlineDate : null,
      setList: approvedSetList ? eventItem.setList : [],
      setListApproved: approvedSetList,
      startsAt: eventItem.startsAt,
      ticketSlug: eventItem.ticketSlug,
      title: eventItem.title,
      type: eventItem.type,
      venueAddress: venue?.address ?? "",
      venueName: venue?.name ?? "",
    };
  });
  const upcoming = filterUpcomingPerformances(items, {
    includeUnpublished,
    nowMs,
  });
  return formatUpcomingPerformancesList(upcoming, {
    allowRelativeLinks: true,
    includeInternalNotes: includeUnpublished,
    nowMs,
    timezone: timezone ?? "UTC",
  });
}

function resolvePreviewSetList(
  event: OrganizationEvent | null,
  events: readonly OrganizationEvent[] | undefined,
): string {
  const parentPerformance =
    event?.parentPerformanceId && events
      ? (events.find((item) => item.id === event.parentPerformanceId) ?? null)
      : null;
  return formatCommunicationSetList(resolveCommunicationSetList(event, parentPerformance));
}

export function communicationPreviewValues(
  event: OrganizationEvent | null,
  timezone: string | null,
  branding?: OrganizationBranding | null,
  sampleRecipientName: string = SAMPLE_COMMUNICATION_RECIPIENT_NAME,
  options?: CommunicationPreviewOptions,
): Readonly<Record<string, string>> {
  const organizationName = branding?.organizationName ?? "Example Choir";
  const eventTitle = event?.title ?? "Example Performance";
  const eventType = event?.type ?? "Performance";
  const eventDate = event
    ? timezone
      ? formatPreviewDate(event.startsAt, timezone)
      : "Loading Organization timezone…"
    : SAMPLE_COMMUNICATION_EVENT_DATE;
  const eventLocation = resolvePreviewEventLocation(event, options?.venues);
  const eventInternalDetails = previewText(event?.details, "Internal details will appear here.");
  const setlist = resolvePreviewSetList(event, options?.events);

  const recipientNameValues = communicationRecipientNamePlaceholderKeys.reduce<
    Record<string, string>
  >((values, key) => {
    values[`{${key}}`] = sampleRecipientName;
    return values;
  }, {});

  return {
    ...recipientNameValues,
    "{checkoutSummary}": "2 tickets for Example Performance",
    "{returnUrl}": "https://example.invalid/checkout/return",
    "{donationAmount}": "$50.00",
    "{donationDate}": "December 7, 2026",
    "{donationDetails}": "- **Giving level:** Supporter\n- **Tribute:** In honor of Alex Donor",
    "{donationLevel}": "Supporter",
    "{organizationEin}": "12-3456789",
    "{paymentMethod}": "Online (Stripe)",
    "{personalNote}": "Thank you for joining us at the concert!",
    "{taxAcknowledgment}":
      "**Tax-deductible acknowledgment**\n\n- **Organization:** Example Choir\n- **Tax ID (EIN):** 12-3456789\n\nNo goods or services were provided in exchange for this contribution.",
    "{taxAcknowledgmentStatement}":
      "No goods or services were provided in exchange for this contribution.",
    "{tributeDetails}": "In honor of Alex Donor",
    "{organizationName}": organizationName,
    "{organizationLogo}": organizationName,
    "{eventTitle}": eventTitle,
    "{eventType}": eventType,
    "{eventDate}": eventDate,
    "{eventLocation}": eventLocation,
    "{eventCallTime}": formatPreviewTime(event?.callTime ?? ""),
    "{eventInternalDetails}": eventInternalDetails,
    "{eventDetails}": eventInternalDetails,
    "{setlist}": setlist,
    "{ticketQuantity}": "2",
    "{ticketAmount}": "$25.00",
    "{ticketBundleName}": "Spring Concert Pass",
    "{refundAmount}": "$25.00",
    "{refundDate}": SAMPLE_COMMUNICATION_EVENT_DATE,
    "{{RSVP_LINKS}}": "View RSVP details",
    "{{PLAYER_LINK}}": "Open practice player",
    "{{TICKET_LINK}}": "View ticket order",
    "{{EVENT_TICKET_LINK}}": "View event details and buy tickets",
    "{{TICKET_ORDER_LINK}}": "View order details",
    "{{TICKET_EVENT_LIST}}": `- **Example Performance**\n  - **Date and time:** ${SAMPLE_COMMUNICATION_EVENT_DATE}\n  - **Location:** Main Hall, 12 Main Street`,
    [UPCOMING_PERFORMANCES_PLACEHOLDER]: previewUpcomingPerformancesValue(timezone, options),
    "{attendanceRate}": "85%",
    "{presentCount}": "17",
    "{totalCount}": "20",
    "{absenteesList}": "- Jordan Lee\n- Taylor Kim",
    "{thresholdWarningsSection}":
      "### Rehearsal follow-up warnings\n- Jordan Lee (3 missed Rehearsals)",
    "{auditionDate}": "Saturday, August 15, 2026",
    "{auditionTime}": "6:30 PM",
    "{auditionDateTime}": "Saturday, August 15, 2026 at 6:30 PM",
    "{auditionLocation}": "Main Hall",
    "{{AUDITION_LINK}}": "Review audition details",
  };
}

function replacePreviewScalarTag(
  message: string,
  tag: string,
  replacement: string,
  indentListContinuations: boolean,
): string {
  const normalized = replacement.replace(/\r\n?/g, "\n");
  if (!indentListContinuations || !normalized.includes("\n")) {
    return message.split(tag).join(normalized);
  }
  const indented = normalized
    .split("\n")
    .map((line, index) => {
      if (index === 0) return line;
      const trimmed = line.trim();
      return trimmed.length > 0 ? `  ${trimmed}` : "";
    })
    .join("\n");
  const escapedTag = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return message.replace(new RegExp(escapedTag, "g"), (_match, offset: number) => {
    const lineStart = message.lastIndexOf("\n", offset) + 1;
    const linePrefix = message.slice(lineStart, offset);
    return /^[ \t]*[-*][ \t]+/.test(linePrefix) ? indented : normalized;
  });
}

export function populateCommunicationPreview(
  value: string,
  replacements: Readonly<Record<string, string>>,
): string {
  return Object.entries(replacements).reduce((message, [tag, replacement]) => {
    if (tag === UPCOMING_PERFORMANCES_PLACEHOLDER) {
      return replaceUpcomingPerformancesPlaceholder(message, replacement);
    }
    const scalarTag = /^\{([^{}]+)\}$/.exec(tag)?.[1];
    const isEventDetails = scalarTag === "eventInternalDetails" || scalarTag === "eventDetails";
    const withDoubleBraces = scalarTag
      ? replacePreviewScalarTag(message, `{{${scalarTag}}}`, replacement, isEventDetails)
      : message;
    return replacePreviewScalarTag(withDoubleBraces, tag, replacement, isEventDetails);
  }, value);
}

function isIndentedPreviewListContinuation(line: string | undefined): boolean {
  if (line === undefined || !/^ {2,}\S/.test(line)) return false;
  const trimmed = line.trim();
  return !trimmed.startsWith("- ") && !trimmed.startsWith("* ");
}

function appendToLastPreviewListItem(blocks: string[], fragment: string): boolean {
  const lastIndex = blocks.length - 1;
  const last = blocks[lastIndex];
  if (!last?.endsWith("</li>")) return false;
  blocks[lastIndex] = `${last.slice(0, -5)}${fragment}</li>`;
  return true;
}

function renderPreviewBlock(trimmed: string): string {
  if (trimmed.startsWith("### ")) return `<h5>${renderInline(trimmed.slice(4))}</h5>`;
  if (trimmed.startsWith("## ")) return `<h4>${renderInline(trimmed.slice(3))}</h4>`;
  if (trimmed.startsWith("# ")) return `<h3>${renderInline(trimmed.slice(2))}</h3>`;
  return trimmed ? `<p>${renderInline(trimmed)}</p>` : "<br />";
}

function renderPreviewLines(markdown: string): string {
  const lines = protectMarkdownEscapes(markdown.replace(/\r\n?/g, "\n")).split("\n");
  const blocks: string[] = [];
  let inList = false;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const trimmed = line.trim();
    if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
      inList = true;
      blocks.push(`<li>${renderInline(trimmed.slice(2))}</li>`);
      continue;
    }
    if (
      inList &&
      isIndentedPreviewListContinuation(line) &&
      appendToLastPreviewListItem(blocks, `<br />${renderInline(trimmed)}`)
    ) {
      continue;
    }
    if (
      inList &&
      trimmed === "" &&
      isIndentedPreviewListContinuation(lines[index + 1]) &&
      appendToLastPreviewListItem(blocks, "<br />")
    ) {
      continue;
    }
    inList = false;
    blocks.push(renderPreviewBlock(trimmed));
  }

  return blocks.join("").replace(/(<li>.*?<\/li>)+/g, (list) => `<ul>${list}</ul>`);
}

export function renderCommunicationMarkdownPreview(
  value: string,
  replacements: Readonly<Record<string, string>> = {},
  options: {
    readonly branding?: OrganizationBranding | null | undefined;
    readonly channel?: CommunicationChannel;
  } = {},
): string {
  // Only this known placeholder may inject generated markup; all authored content is escaped.
  const logoMarker = "@@ORGANIZATIONLOGOPREVIEW@@";
  const hasLogo = Object.hasOwn(replacements, "{organizationLogo}");
  const organizationName = replacements["{organizationName}"] ?? "Example Choir";
  const logoHtml = renderOrganizationLogoPlaceholder({
    channel: options.channel === "SMS" ? "sms" : "email",
    logoUrl: options.branding?.logoFileId
      ? `/api/organization/files/${encodeURIComponent(options.branding.logoFileId)}`
      : null,
    organizationName,
  });
  const safeLogoHtml = options.channel === "SMS" ? escapeHtml(logoHtml) : logoHtml;
  const source = hasLogo
    ? value.replace(/\{\{organizationLogo\}\}|\{organizationLogo\}/g, logoMarker)
    : value;
  const rendered = renderPreviewLines(populateCommunicationPreview(source, replacements));
  const finalHtml = hasLogo ? rendered.replaceAll(logoMarker, safeLogoHtml) : rendered;
  return restoreMarkdownEscapedHtml(finalHtml);
}
