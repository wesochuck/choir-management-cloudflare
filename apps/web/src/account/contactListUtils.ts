import type { ContactList } from "@choir/contracts";

export interface ContactListFormValues {
  readonly description: string;
  readonly name: string;
}

export const EMPTY_CONTACT_LIST_VALUES: ContactListFormValues = { description: "", name: "" };

export function validateContactListValues(values: ContactListFormValues): string | null {
  if (!values.name.trim()) return "Enter a list name.";
  if (values.name.trim().length > 200) return "List names must be 200 characters or fewer.";
  if (values.description.length > 2000) return "Descriptions must be 2,000 characters or fewer.";
  return null;
}

export function isPastConcertContactList(
  list: Pick<ContactList, "eventStartsAt" | "publicationClosedAt">,
  nowMs = Date.now(),
): boolean {
  if (list.eventStartsAt) {
    const startsAtMs = Date.parse(list.eventStartsAt);
    if (Number.isFinite(startsAtMs) && startsAtMs < nowMs) return true;
  }
  if (list.publicationClosedAt) {
    const closedAtMs = Date.parse(list.publicationClosedAt);
    if (Number.isFinite(closedAtMs) && closedAtMs <= nowMs) return true;
  }
  return false;
}

export function filterVisibleContactLists<
  T extends Pick<ContactList, "eventStartsAt" | "publicationClosedAt">,
>(lists: readonly T[], showPastConcerts: boolean, nowMs = Date.now()): readonly T[] {
  if (showPastConcerts) return lists;
  return lists.filter((list) => !isPastConcertContactList(list, nowMs));
}
