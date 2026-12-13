import { datePartInTimeZone } from "./calendarTime";
import { rsvpDeadlineFromDate } from "./statusAutomation";

export interface RecognitionPublicationLike {
  readonly id: string;
  readonly name: string;
  readonly recognitionDate: string | null;
  readonly artworkDate: string | null;
  readonly timezone: string;
  readonly closedAt?: string | null | undefined;
}

export interface RecognitionLevelLike {
  readonly amountCents: number;
  readonly label: string;
  readonly eligibleForProgramRecognition?: boolean | undefined;
}

export interface RecognitionListingGiftLike {
  readonly tributeType: string;
  readonly tributeName: string;
}

export interface RecognitionListingExportLike {
  readonly displayName: string;
  readonly givingLevelName: string | null;
  readonly giftCount: number;
  readonly status: "awaiting_next_program" | "in_review" | "included";
  readonly publicationName?: string | null | undefined;
  readonly gifts: readonly RecognitionListingGiftLike[];
}

export type ProgramRecognitionWindowStatus =
  "open_before_cutoff" | "after_cutoff" | "closed" | "no_program";

export interface ProgramRecognitionWindow<
  T extends RecognitionPublicationLike = RecognitionPublicationLike,
> {
  readonly status: ProgramRecognitionWindowStatus;
  readonly publication: T | null;
  readonly acceptsImmediateRecognition: boolean;
}

function isDateDeadlinePassed(date: string | null, timezone: string, nowMs: number): boolean {
  if (!date) return false;
  const deadline = rsvpDeadlineFromDate(date, timezone);
  if (!deadline) return false;
  return nowMs > Date.parse(deadline.deadlineAt);
}

/**
 * Determine whether gifts received at `nowMs` qualify for immediate review in `publication`
 * or should wait in the "Awaiting next program" queue.
 */
export function resolveProgramRecognitionWindow<T extends RecognitionPublicationLike>(
  publication: T | null | undefined,
  nowMs: number = Date.now(),
): ProgramRecognitionWindow<T> {
  if (!publication) {
    return { status: "no_program", publication: null, acceptsImmediateRecognition: false };
  }
  if (publication.closedAt) {
    return { status: "closed", publication, acceptsImmediateRecognition: false };
  }
  if (isDateDeadlinePassed(publication.recognitionDate, publication.timezone, nowMs)) {
    return { status: "after_cutoff", publication, acceptsImmediateRecognition: false };
  }
  return { status: "open_before_cutoff", publication, acceptsImmediateRecognition: true };
}

/**
 * Program-ad giving levels are offered only when there is an open named program
 * whose artwork deadline has not passed (or has no artwork deadline configured).
 */
export function isProgramAcceptingAds(
  publication: RecognitionPublicationLike | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (!publication) return false;
  if (publication.closedAt) return false;
  if (isDateDeadlinePassed(publication.artworkDate, publication.timezone, nowMs)) return false;
  return true;
}

/**
 * Resolve the giving level label for a recognition listing based on the summed
 * gift total across all linked paid gifts. Picks the highest eligible level
 * whose threshold is <= totalCents; falls back to the provided fallback label
 * (e.g. from the gift's original level) or null if none qualifies.
 */
export function resolveCombinedGivingLevel(
  totalCents: number,
  levels: readonly RecognitionLevelLike[],
  fallbackLevelName: string | null = null,
): string | null {
  const eligible = levels
    .filter((level) => level.eligibleForProgramRecognition !== false)
    .sort((a, b) => b.amountCents - a.amountCents);
  for (const level of eligible) {
    if (totalCents >= level.amountCents) {
      return level.label;
    }
  }
  return fallbackLevelName;
}

const dangerousFormulaPrefix = /^[=+\-@\t\r]/;

function csvField(value: string | number): string {
  const text = String(value);
  const safe = dangerousFormulaPrefix.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

function formatRecognitionStatus(
  status: RecognitionListingExportLike["status"],
  programName: string | null,
): string {
  if (status === "awaiting_next_program") return "Awaiting next program";
  if (status === "in_review") return programName ? `In review (${programName})` : "In review";
  return programName ? `Included (${programName})` : "Included";
}

function formatTributeSummary(listing: RecognitionListingExportLike): string {
  const parts: string[] = [];
  for (const gift of listing.gifts) {
    if (gift.tributeType === "honor" && gift.tributeName) {
      parts.push(`In honor of ${gift.tributeName}`);
    } else if (gift.tributeType === "memory" && gift.tributeName) {
      parts.push(`In memory of ${gift.tributeName}`);
    }
  }
  return [...new Set(parts)].join("; ");
}

export function recognitionExportFilename(
  programName: string | null,
  date: Date,
  timezone = "UTC",
): string {
  const localDate = datePartInTimeZone(date, timezone);
  const slug = (programName ?? "awaiting-next-program")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `program_recognition_${slug || "names"}_${localDate}.csv`;
}

/**
 * Render recognition listings as a clean CSV for program layout.
 * Exporting never mutates inclusion state.
 */
export function renderRecognitionCsv(listings: readonly RecognitionListingExportLike[]): string {
  const header = ["Display Name", "Giving Level", "Gift Count", "Tribute", "Status"]
    .map(csvField)
    .join(",");
  if (listings.length === 0) {
    return `${header}\r\n`;
  }
  const rows = listings.map((listing) =>
    [
      listing.displayName,
      listing.givingLevelName ?? "",
      listing.giftCount,
      formatTributeSummary(listing),
      formatRecognitionStatus(listing.status, listing.publicationName ?? null),
    ]
      .map(csvField)
      .join(","),
  );
  return `${[header, ...rows].join("\r\n")}\r\n`;
}
