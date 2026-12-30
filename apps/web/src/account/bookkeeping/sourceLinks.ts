import type { BookkeepingLedgerEntry } from "@choir/contracts";

export interface BookkeepingSourceLink {
  readonly href: string;
  readonly label: string;
}

export function bookkeepingSourceLink(
  entry: Pick<BookkeepingLedgerEntry, "sourceId" | "sourceType">,
): BookkeepingSourceLink | null {
  if (!entry.sourceId) return null;
  const encodedId = encodeURIComponent(entry.sourceId);
  if (entry.sourceType === "donation") {
    return { href: `/admin/donations?donationId=${encodedId}`, label: "Donations" };
  }
  if (entry.sourceType === "bundle") {
    return { href: `/admin/ticketing?tab=orders&orderId=${encodedId}`, label: "Bundle orders" };
  }
  if (entry.sourceType === "ticket") {
    return { href: `/admin/ticketing?orderId=${encodedId}`, label: "Ticketing" };
  }
  if (entry.sourceType === "dues") {
    return { href: `/admin/seasons?duesId=${encodedId}`, label: "Seasons & Dues" };
  }
  return null;
}
