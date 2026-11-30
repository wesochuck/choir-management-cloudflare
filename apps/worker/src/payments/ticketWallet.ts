import { ticketWalletResponseSchema } from "@choir/contracts";
import type { PublicTicketReceipt } from "@choir/contracts";
import { renderCommunicationText } from "../communications/provider";
import type { Env } from "../env";

const WALLET_API_URL = "https://api.walletwallet.dev/api/passes";
const MAX_LABEL_CHARS = 64;
const MAX_FIELD_VALUE_CHARS = 256;
const EXPIRATION_BUFFER_MS = 24 * 60 * 60 * 1_000;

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

function walletPassExpirationDate(startsAt: string): string | undefined {
  const time = Date.parse(startsAt);
  if (!Number.isFinite(time)) return undefined;
  return new Date(time + EXPIRATION_BUFFER_MS).toISOString();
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
  const doors = event.doorsOpenTime;
  const hour = Number(doors.slice(0, 2));
  const instructions = renderCommunicationText(publicDetails.slice(0, MAX_FIELD_VALUE_CHARS));
  const formattedStartsAt = dates.format(new Date(event.startsAt));
  const backValue = [
    formattedStartsAt,
    doors && `Doors open ${String(hour % 12 || 12)}:${doors.slice(3)} ${hour >= 12 ? "PM" : "AM"}`,
    event.venueName || event.location,
    event.venueAddress,
    instructions,
  ]
    .filter(Boolean)
    .join("\n");
  const safeOrgName = truncateField(organizationName, MAX_LABEL_CHARS);
  const expirationDate = walletPassExpirationDate(event.startsAt);
  const secondaryFields = [
    { label: "Starts", value: truncateField(formattedStartsAt, MAX_FIELD_VALUE_CHARS) },
    ...(order.bundleTitle.trim()
      ? [{ label: "Pass", value: truncateField(order.bundleTitle, MAX_FIELD_VALUE_CHARS) }]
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
    backFields: [
      {
        label: truncateField(event.title, MAX_LABEL_CHARS),
        value: truncateField(backValue, MAX_FIELD_VALUE_CHARS),
      },
    ],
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
