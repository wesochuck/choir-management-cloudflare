import { ticketWalletResponseSchema } from "@choir/contracts";
import type { PublicTicketReceipt } from "@choir/contracts";
import { renderCommunicationText } from "../communications/provider";
import type { Env } from "../env";

const WALLET_API_URL = "https://api.walletwallet.dev/api/passes";
const MAX_LABEL_CHARS = 64;
const MAX_FIELD_VALUE_CHARS = 256;
const MAX_BACK_FIELD_VALUE_CHARS = 2048;
const EXPIRATION_BUFFER_MS = 24 * 60 * 60 * 1_000;
const PLACEHOLDER_VENUE_PATTERN =
  /^(tbd|tba|to be announced|location to be announced|to be determined)$/i;

export function walletApiKey(
  env: Pick<Env, "EXTERNAL_EFFECTS_MODE" | "WALLETWALLET_API_KEY"> & Partial<Pick<Env, "APP_ENV">>,
) {
  if (!env.APP_ENV || env.APP_ENV === "local" || env.EXTERNAL_EFFECTS_MODE !== "sandbox")
    return undefined;
  return env.WALLETWALLET_API_KEY?.trim();
}

function truncateField(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, maxLength - 1).trimEnd()}…`;
}

function formatDoorsOpenTime(doorsOpenTime: string): string {
  const trimmed = doorsOpenTime.trim();
  if (!trimmed) return "";
  const hour = Number(trimmed.slice(0, 2));
  const minutes = trimmed.slice(3, 5);
  if (!Number.isFinite(hour) || minutes.length !== 2) return trimmed;
  return `${String(hour % 12 || 12)}:${minutes} ${hour >= 12 ? "PM" : "AM"}`;
}

function buildVenueMapsUrl(venueName: string, venueAddress: string): string | null {
  const parts = [venueName, venueAddress]
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !PLACEHOLDER_VENUE_PATTERN.test(part));
  if (parts.length === 0) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(parts.join(", "))}`;
}

function walletPassExpirationDate(startsAt: string): string | undefined {
  const time = Date.parse(startsAt);
  if (!Number.isFinite(time)) return undefined;
  return new Date(time + EXPIRATION_BUFFER_MS).toISOString();
}

export function isWalletPassEventExpired(startsAt: string, nowMs = Date.now()): boolean {
  const time = Date.parse(startsAt);
  return Number.isFinite(time) && time + EXPIRATION_BUFFER_MS < nowMs;
}

type WalletOrder = Pick<
  PublicTicketReceipt,
  | "eventId"
  | "eventTitle"
  | "eventStartsAt"
  | "doorsOpenTime"
  | "location"
  | "venueAddress"
  | "venueName"
  | "timezone"
  | "bundleTitle"
  | "includedEvents"
  | "quantity"
>;

export type WalletEvent = PublicTicketReceipt["includedEvents"][number];

export function resolveWalletPassEvent(
  order: WalletOrder,
  requestedEventId?: string,
): WalletEvent | null {
  const events: readonly WalletEvent[] = order.includedEvents.length
    ? order.includedEvents
    : order.eventId
      ? [
          {
            doorsOpenTime: order.doorsOpenTime,
            id: order.eventId,
            location: order.location,
            startsAt: order.eventStartsAt,
            title: order.eventTitle,
            venueAddress: order.venueAddress,
            venueName: order.venueName,
          },
        ]
      : [];
  if (requestedEventId) {
    return events.find((event) => event.id === requestedEventId) ?? null;
  }
  return events.length === 1 ? (events[0] ?? null) : null;
}

export function walletPassBody(
  order: Pick<WalletOrder, "bundleTitle" | "quantity" | "timezone">,
  event: WalletEvent,
  scanToken: string,
  organizationName: string,
  publicDetails: string,
) {
  const dates = new Intl.DateTimeFormat("en-US", {
    timeZone: order.timezone,
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
  const doorsFormatted = formatDoorsOpenTime(event.doorsOpenTime);
  const formattedStartsAt = dates.format(new Date(event.startsAt));
  const venueName = (event.venueName || event.location).trim();
  const venueAddress = event.venueAddress.trim();
  const mapsUrl = buildVenueMapsUrl(venueName, venueAddress);
  const instructions = renderCommunicationText(
    publicDetails.slice(0, MAX_BACK_FIELD_VALUE_CHARS),
  ).trim();
  const safeOrgName = truncateField(organizationName, MAX_LABEL_CHARS);
  const expirationDate = walletPassExpirationDate(event.startsAt);
  const secondaryFields = [
    { label: "Starts", value: truncateField(formattedStartsAt, MAX_FIELD_VALUE_CHARS) },
    ...(doorsFormatted
      ? [{ label: "Doors", value: truncateField(doorsFormatted, MAX_FIELD_VALUE_CHARS) }]
      : []),
  ];
  const auxiliaryFields = [
    ...(venueName
      ? [{ label: "Venue", value: truncateField(venueName, MAX_FIELD_VALUE_CHARS) }]
      : []),
    ...(order.bundleTitle.trim()
      ? [{ label: "Pass", value: truncateField(order.bundleTitle, MAX_FIELD_VALUE_CHARS) }]
      : []),
  ];
  const scheduleValue = [formattedStartsAt, doorsFormatted && `Doors open ${doorsFormatted}`]
    .filter(Boolean)
    .join("\n");
  const venueValue = [venueName, venueAddress, mapsUrl].filter(Boolean).join("\n");
  const backFields = [
    {
      label: truncateField(event.title, MAX_LABEL_CHARS),
      value: truncateField(scheduleValue, MAX_BACK_FIELD_VALUE_CHARS),
    },
    ...(venueValue
      ? [
          {
            label: "Venue & directions",
            value: truncateField(venueValue, MAX_BACK_FIELD_VALUE_CHARS),
          },
        ]
      : []),
    ...(instructions
      ? [
          {
            label: "Event instructions",
            value: truncateField(instructions, MAX_BACK_FIELD_VALUE_CHARS),
          },
        ]
      : []),
  ];
  return {
    barcodeFormat: "QR",
    barcodeValue: scanToken,
    barcodeAltText: "",
    ...(expirationDate ? { expirationDate } : {}),
    logoText: safeOrgName,
    organizationName: safeOrgName,
    primaryFields: [
      {
        label: "Admission",
        value: truncateField(event.title, MAX_FIELD_VALUE_CHARS),
      },
    ],
    headerFields: [{ label: "Admits", value: String(order.quantity) }],
    secondaryFields,
    ...(auxiliaryFields.length > 0 ? { auxiliaryFields } : {}),
    backFields,
  };
}

async function readSafeProviderError(response: Response): Promise<string | undefined> {
  try {
    const text = (await response.text()).slice(0, 512);
    if (!text) return undefined;
    try {
      const parsed: unknown = JSON.parse(text);
      if (
        typeof parsed === "object" &&
        parsed !== null &&
        "error" in parsed &&
        typeof parsed.error === "string"
      ) {
        return parsed.error.slice(0, 200);
      }
    } catch {
      // Fall back to bounded plain text when provider response is non-JSON.
    }
    return text.slice(0, 200);
  } catch {
    return undefined;
  }
}

export async function issueWalletPass(key: string, body: ReturnType<typeof walletPassBody>) {
  const response = await fetch(WALLET_API_URL, {
    method: "POST",
    redirect: "manual",
    signal: AbortSignal.timeout(12000),
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify(body),
  });
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel();
    return {
      providerError: "Unexpected provider redirect",
      rejected: true,
      status: response.status,
    } as const;
  }
  if ([400, 401, 403, 429].includes(response.status)) {
    const providerError = await readSafeProviderError(response);
    return { providerError, rejected: true, status: response.status } as const;
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Unknown wallet issuance outcome (HTTP ${String(response.status)})`);
  }
  const headerShareUrl = response.headers.get("X-Pass-Url");
  if (headerShareUrl) {
    await response.body?.cancel();
    return ticketWalletResponseSchema.parse({ shareUrl: headerShareUrl });
  }
  const payload: unknown = await response.json();
  const shareUrl =
    typeof payload === "object" &&
    payload !== null &&
    "shareUrl" in payload &&
    typeof payload.shareUrl === "string"
      ? payload.shareUrl
      : null;
  return ticketWalletResponseSchema.parse({ shareUrl });
}
