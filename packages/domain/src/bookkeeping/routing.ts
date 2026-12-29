import type { BookkeepingAccount } from "@choir/contracts";
import { datePartInTimeZone } from "../calendarTime";

/**
 * Maps a payment method recorded on tickets, donations, or dues to its cash-basis
 * Money Account. Returns `null` for `other` (in-kind / non-cash by default per ADR 0091).
 */
export function routePaymentMethodToAccount(
  paymentMethod: string | null | undefined,
): BookkeepingAccount | null {
  const normalized = (paymentMethod ?? "stripe").trim().toLowerCase();
  if (normalized === "stripe" || normalized === "online" || normalized === "fake") {
    return "stripe_balance";
  }
  if (normalized === "bank_transfer") {
    return "bank";
  }
  if (normalized === "check" || normalized === "cash" || normalized === "card_offline") {
    return "undeposited_funds";
  }
  if (normalized === "other") {
    return null;
  }
  return null;
}

/**
 * Converts an ISO timestamp (or date-only `YYYY-MM-DD` string) into a `YYYY-MM-DD`
 * date in the Organization's configured timezone.
 */
export function entryDateInOrganizationTimeZone(isoOrDate: string, timezone: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoOrDate)) {
    return isoOrDate;
  }
  const date = new Date(isoOrDate);
  if (Number.isNaN(date.getTime())) {
    throw new RangeError(`Invalid timestamp for bookkeeping entry date: ${isoOrDate}`);
  }
  return datePartInTimeZone(date, timezone || "UTC");
}
