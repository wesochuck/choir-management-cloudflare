import type { Contact, ContactCommunicationPreference, ContactList } from "@choir/contracts";
import { Dialog } from "@choir/ui";
import { useEffect, useMemo, useState } from "react";

import { listAllOrganizationContacts } from "../../../api/contacts";
import { filterVisibleContactLists, isPastConcertContactList } from "../../contactListUtils";

interface ContactListPickerProps {
  readonly contactLists: readonly ContactList[];
  readonly idPrefix?: string | undefined;
  readonly nowMs?: number | undefined;
  readonly onChangeSelectedListIds: (nextIds: readonly string[]) => void;
  readonly selectedListIds: readonly string[];
  readonly showAutoEventContext?: boolean | undefined;
}

const EVERGREEN_ORDER: ReadonlyMap<string, number> = new Map([
  ["marketing_opt_in", 0],
  ["all_ticket_purchasers", 1],
  ["all_donors", 2],
]);

function compareAutoManagedLists(left: ContactList, right: ContactList): number {
  const leftRank = left.systemKeyKind ? (EVERGREEN_ORDER.get(left.systemKeyKind) ?? 10) : 20;
  const rightRank = right.systemKeyKind ? (EVERGREEN_ORDER.get(right.systemKeyKind) ?? 10) : 20;
  if (leftRank !== rightRank) return leftRank - rightRank;
  return left.name.localeCompare(right.name) || left.id.localeCompare(right.id);
}

function contactDisplayName(contact: Contact): string {
  const display = contact.displayName?.trim();
  if (display) return display;
  const joined = [contact.firstName, contact.lastName].filter(Boolean).join(" ").trim();
  if (joined) return joined;
  const email = contact.email?.trim();
  if (email) return email;
  const phone = contact.phone?.trim();
  return phone && phone.length > 0 ? phone : "Contact";
}

function listMetadataTag(list: ContactList, nowMs: number): string | null {
  if (list.publicationClosedAt) {
    return isPastConcertContactList(list, nowMs) ? "Closed publication" : null;
  }
  if (list.eventStartsAt) {
    return isPastConcertContactList(list, nowMs) ? "Past concert" : null;
  }
  return null;
}

const EMPTY_STATUS_MAP: ReadonlyMap<string, ContactCommunicationPreference["status"]> = new Map();

function emailStatusLabel(status: ContactCommunicationPreference["status"]): string {
  if (status === "unsubscribed") return "Unsubscribed";
  if (status === "subscribed") return "Subscribed";
  return "Not opted in";
}

function ListMembersPreviewBody({
  contacts,
  emailStatusByContact,
  error,
  loading,
  truncated,
}: {
  readonly contacts: readonly Contact[];
  readonly emailStatusByContact: ReadonlyMap<string, ContactCommunicationPreference["status"]>;
  readonly error: string | null;
  readonly loading: boolean;
  readonly truncated: boolean;
}) {
  if (loading) {
    return (
      <p className="field-hint" role="status">
        Loading list members…
      </p>
    );
  }
  if (error) {
    return (
      <p className="notice notice--error" role="alert">
        {error}
      </p>
    );
  }
  if (contacts.length === 0) {
    return <p className="field-hint">No contacts are currently in this list.</p>;
  }
  return (
    <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
      {contacts.map((contact) => {
        const emailStatus = emailStatusByContact.get(contact.id) ?? "unknown";
        return (
          <div
            className="flex items-center justify-between gap-2 rounded-md border border-[var(--border)] px-3 py-2 text-sm"
            key={contact.id}
          >
            <div className="min-w-0">
              <p className="truncate font-medium">{contactDisplayName(contact)}</p>
              <p className="truncate text-xs text-[var(--muted-foreground)]">
                {contact.email ?? contact.phone ?? "No email or phone"}
              </p>
            </div>
            <span className="status-pill status-pill--neutral shrink-0">
              {emailStatusLabel(emailStatus)}
            </span>
          </div>
        );
      })}
      {truncated ? (
        <p className="field-hint">Showing the first set of contacts in this list.</p>
      ) : null}
    </div>
  );
}

interface PreviewLoadState {
  readonly contacts: readonly Contact[];
  readonly emailStatusByContact: ReadonlyMap<string, ContactCommunicationPreference["status"]>;
  readonly error: string | null;
  readonly listId: string;
  readonly truncated: boolean;
}

function ListMembersPreviewDialog({
  list,
  onClose,
}: {
  readonly list: ContactList | null;
  readonly onClose: () => void;
}) {
  const [loaded, setLoaded] = useState<PreviewLoadState | null>(null);

  useEffect(() => {
    if (!list) return;
    const controller = new AbortController();

    listAllOrganizationContacts({ listId: list.id }, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        const statuses = new Map<string, ContactCommunicationPreference["status"]>();
        for (const pref of result.preferences) {
          if (pref.channel === "email") statuses.set(pref.contactId, pref.status);
        }
        setLoaded({
          contacts: result.contacts,
          emailStatusByContact: statuses,
          error: null,
          listId: list.id,
          truncated: Boolean(result.truncated),
        });
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return;
        setLoaded({
          contacts: [],
          emailStatusByContact: EMPTY_STATUS_MAP,
          error: caught instanceof Error ? caught.message : "Could not load contacts in this list.",
          listId: list.id,
          truncated: false,
        });
      });

    return () => {
      controller.abort();
    };
  }, [list]);

  if (!list) return null;

  const active = loaded?.listId === list.id ? loaded : null;

  return (
    <Dialog onClose={onClose} open={Boolean(list)} title={list.name}>
      <div className="space-y-3">
        <p className="field-hint">
          {list.systemManaged
            ? "Auto-managed list — updated automatically by purchases, donations, and unsubscribes."
            : "Custom list — manage members in Contacts."}
        </p>

        <ListMembersPreviewBody
          contacts={active?.contacts ?? []}
          emailStatusByContact={active?.emailStatusByContact ?? EMPTY_STATUS_MAP}
          error={active?.error ?? null}
          loading={active === null}
          truncated={active?.truncated ?? false}
        />

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
          {!list.systemManaged ? (
            <a className="button button--secondary button--sm" href="/admin/contacts">
              Edit list in Contacts
            </a>
          ) : (
            <span className="field-hint">Membership is managed automatically.</span>
          )}
          <button className="button button--primary button--sm" onClick={onClose} type="button">
            Done
          </button>
        </div>
      </div>
    </Dialog>
  );
}

function ContactListRow({
  checked,
  list,
  nowMs,
  onPreview,
  onToggle,
}: {
  readonly checked: boolean;
  readonly list: ContactList;
  readonly nowMs: number;
  readonly onPreview: (list: ContactList) => void;
  readonly onToggle: (listId: string, checked: boolean) => void;
}) {
  const archivedTag = listMetadataTag(list, nowMs);
  return (
    <div
      className={`flex items-start justify-between gap-2 rounded-lg border px-3 py-2.5 transition-colors ${
        checked
          ? "border-[var(--color-primary)] bg-[var(--color-surface-raised)]"
          : "border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-raised)]"
      }`}
    >
      <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5 text-sm">
        <input
          checked={checked}
          className="mt-0.5 h-4 w-4 shrink-0"
          onChange={(event) => {
            onToggle(list.id, event.target.checked);
          }}
          type="checkbox"
        />
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium break-words text-[var(--color-text)]">{list.name}</span>
            {list.systemManaged ? (
              <span className="status-pill status-pill--neutral">Auto-managed</span>
            ) : null}
          </span>
          {archivedTag ? (
            <span className="block text-xs text-[var(--color-text-muted)]">{archivedTag}</span>
          ) : null}
        </span>
      </label>
      <div className="flex shrink-0 flex-col items-end gap-1 pt-0.5 text-xs">
        <button
          aria-label={`Preview contacts in ${list.name}`}
          className="font-medium text-[var(--color-primary)] hover:underline"
          onClick={() => {
            onPreview(list);
          }}
          type="button"
        >
          Preview
        </button>
        {!list.systemManaged ? (
          <a
            aria-label={`Edit ${list.name} in Contacts`}
            className="text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:underline"
            href="/admin/contacts"
          >
            Edit
          </a>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Grouped Contact List picker for Communications: separates auto-managed
 * lists (evergreen commerce + upcoming concert/publication lists) from custom
 * lists, hides past concerts and closed publications by default, supports
 * search, selected-list chips, member previews, and edit links.
 */
export function ContactListPicker({
  contactLists,
  idPrefix = "communication",
  nowMs: nowMsProp,
  onChangeSelectedListIds,
  selectedListIds,
  showAutoEventContext = false,
}: ContactListPickerProps) {
  const [defaultNowMs] = useState(() => Date.now());
  const nowMs = nowMsProp ?? defaultNowMs;
  const [searchQuery, setSearchQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [previewList, setPreviewList] = useState<ContactList | null>(null);

  const selectedSet = useMemo(() => new Set(selectedListIds), [selectedListIds]);
  const listById = useMemo(
    () => new Map(contactLists.map((list) => [list.id, list])),
    [contactLists],
  );

  const { archivedCount, autoManagedVisible, customVisible, selectedConcertLists } = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const matches = (list: ContactList) => !query || list.name.toLowerCase().includes(query);
    const autoAll = contactLists.filter((list) => list.systemManaged);
    const archived = autoAll.filter((list) => isPastConcertContactList(list, nowMs)).length;
    const autoFiltered = filterVisibleContactLists(autoAll, showArchived, nowMs)
      .filter(matches)
      .sort(compareAutoManagedLists);
    const customFiltered = contactLists
      .filter((list) => !list.systemManaged)
      .filter(matches)
      .sort(
        (left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id),
      );
    const concertSelections = selectedListIds
      .map((id) => listById.get(id))
      .filter((list): list is ContactList => Boolean(list?.eventId));
    return {
      archivedCount: archived,
      autoManagedVisible: autoFiltered,
      customVisible: customFiltered,
      selectedConcertLists: concertSelections,
    };
  }, [contactLists, listById, nowMs, searchQuery, selectedListIds, showArchived]);

  function toggleList(listId: string, checked: boolean) {
    if (checked) {
      onChangeSelectedListIds([...new Set([...selectedListIds, listId])]);
      return;
    }
    onChangeSelectedListIds(selectedListIds.filter((id) => id !== listId));
  }

  return (
    <fieldset className="field space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <legend className="field-label">Contact lists</legend>
        <a
          className="text-xs font-medium text-[var(--color-primary)] hover:underline"
          href="/admin/contacts"
        >
          Manage lists
        </a>
      </div>

      {contactLists.length === 0 ? (
        <p className="field-hint" role="note">
          No contact lists yet. The message will reach all eligible contacts.{" "}
          <a
            className="font-medium text-[var(--color-primary)] hover:underline"
            href="/admin/contacts"
          >
            Create a list in Contacts
          </a>
          .
        </p>
      ) : (
        <>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <label className="sr-only" htmlFor={`${idPrefix}-contact-list-search`}>
                Search contact lists
              </label>
              <input
                id={`${idPrefix}-contact-list-search`}
                onChange={(event) => {
                  setSearchQuery(event.target.value);
                }}
                placeholder="Search contact lists…"
                type="search"
                value={searchQuery}
              />
            </div>
            {archivedCount > 0 ? (
              <label className="checkbox-row shrink-0 text-xs">
                <input
                  checked={showArchived}
                  onChange={(event) => {
                    setShowArchived(event.target.checked);
                  }}
                  type="checkbox"
                />
                {`Show past & closed lists (${String(archivedCount)})`}
              </label>
            ) : null}
          </div>

          {selectedListIds.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-xs">
              <span className="font-medium text-[var(--color-text-muted)]">
                {`${String(selectedListIds.length)} selected:`}
              </span>
              <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
                {selectedListIds.map((id) => {
                  const list = listById.get(id);
                  const label = list?.name ?? "Selected list";
                  return (
                    <span
                      className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-raised)] px-2.5 py-0.5 font-medium text-[var(--color-text)]"
                      key={id}
                    >
                      <span className="max-w-[200px] truncate">{label}</span>
                      <button
                        aria-label={`Remove ${label}`}
                        className="text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
                        onClick={() => {
                          toggleList(id, false);
                        }}
                        type="button"
                      >
                        ×
                      </button>
                    </span>
                  );
                })}
              </div>
              <button
                className="shrink-0 font-medium text-[var(--color-primary)] hover:underline"
                onClick={() => {
                  onChangeSelectedListIds([]);
                }}
                type="button"
              >
                Clear selected
              </button>
            </div>
          ) : null}

          {autoManagedVisible.length === 0 && customVisible.length === 0 ? (
            <p className="field-hint" role="note">
              No contact lists match &ldquo;{searchQuery.trim()}&rdquo;.
            </p>
          ) : (
            <div className="space-y-4">
              {autoManagedVisible.length > 0 ? (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[var(--muted-foreground)]">
                    Auto-managed lists
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {autoManagedVisible.map((list) => (
                      <ContactListRow
                        checked={selectedSet.has(list.id)}
                        key={list.id}
                        list={list}
                        nowMs={nowMs}
                        onPreview={setPreviewList}
                        onToggle={toggleList}
                      />
                    ))}
                  </div>
                </div>
              ) : null}

              {customVisible.length > 0 ? (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[var(--muted-foreground)]">
                    Custom lists
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {customVisible.map((list) => (
                      <ContactListRow
                        checked={selectedSet.has(list.id)}
                        key={list.id}
                        list={list}
                        nowMs={nowMs}
                        onPreview={setPreviewList}
                        onToggle={toggleList}
                      />
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </>
      )}

      {contactLists.length > 0 ? (
        <p className="field-hint">
          {selectedListIds.length === 0
            ? "All eligible contacts are included. Select lists to narrow the audience."
            : "Only contacts in the selected lists are included. A contact in several selected lists still receives one copy."}
        </p>
      ) : null}

      {showAutoEventContext && selectedConcertLists.length >= 2 ? (
        <p className="field-hint" role="note">
          {
            "Multiple concert lists are selected, so single-event placeholders are unavailable. Use {{UPCOMING_PERFORMANCES}} instead."
          }
        </p>
      ) : null}

      <ListMembersPreviewDialog
        list={previewList}
        onClose={() => {
          setPreviewList(null);
        }}
      />
    </fieldset>
  );
}
