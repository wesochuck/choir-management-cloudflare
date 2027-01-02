import type { Contact, OrganizationProfile } from "@choir/contracts";
import { useEffect, useMemo, useState } from "react";

import { listAllOrganizationContacts } from "../../../api/contacts";
import { listOrganizationProfiles } from "../../../api/profiles";

export interface SpecificPersonOption {
  readonly email: string;
  readonly id: string;
  readonly label: string;
  readonly secondary: string;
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

function profileToOption(profile: OrganizationProfile): SpecificPersonOption {
  return {
    email: profile.email,
    id: profile.id,
    label: profile.displayName,
    secondary: [profile.voicePart.trim() || "No voice part", profile.globalStatus]
      .filter(Boolean)
      .join(" · "),
  };
}

function contactToOption(contact: Contact): SpecificPersonOption {
  return {
    email: contact.email ?? "",
    id: contact.id,
    label: contactDisplayName(contact),
    secondary: contact.phone?.trim() ?? "",
  };
}

export function SpecificPeoplePicker({
  emptyMessage,
  error,
  idPrefix,
  label,
  loading,
  onChangeSelectedIds,
  options,
  placeholder,
  selectedIds,
}: {
  readonly emptyMessage: string;
  readonly error: string | null;
  readonly idPrefix: string;
  readonly label: string;
  readonly loading: boolean;
  readonly onChangeSelectedIds: (nextIds: readonly string[]) => void;
  readonly options: readonly SpecificPersonOption[];
  readonly placeholder: string;
  readonly selectedIds: readonly string[];
}) {
  const [query, setQuery] = useState("");
  const optionById = useMemo(
    () => new Map(options.map((option) => [option.id, option])),
    [options],
  );
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return options;
    return options.filter((option) =>
      `${option.label} ${option.email} ${option.secondary}`.toLowerCase().includes(normalized),
    );
  }, [options, query]);

  function toggleId(id: string, checked: boolean): void {
    const next = checked
      ? [...new Set([...selectedIds, id])]
      : selectedIds.filter((item) => item !== id);
    onChangeSelectedIds(next);
  }

  return (
    <div className="space-y-3">
      {selectedIds.length > 0 ? (
        <div aria-label={`Selected ${label.toLowerCase()}`} className="flex flex-wrap gap-2">
          {selectedIds.map((id) => {
            const option = optionById.get(id);
            const displayLabel = option ? option.label : "Selected person";
            return (
              <span
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-primary)] bg-[var(--color-surface-raised)] px-2.5 py-1 text-xs font-medium text-[var(--color-text)]"
                key={id}
              >
                <span>{displayLabel}</span>
                <button
                  aria-label={`Remove ${displayLabel}`}
                  className="text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
                  onClick={() => {
                    toggleId(id, false);
                  }}
                  type="button"
                >
                  ×
                </button>
              </span>
            );
          })}
        </div>
      ) : null}

      <div className="field">
        <label htmlFor={`${idPrefix}-search`}>Search {label.toLowerCase()}</label>
        <input
          className="input"
          id={`${idPrefix}-search`}
          onChange={(event) => {
            setQuery(event.target.value);
          }}
          placeholder={placeholder}
          type="search"
          value={query}
        />
      </div>

      {loading ? (
        <p className="field-hint" role="status">
          Loading {label.toLowerCase()}…
        </p>
      ) : error ? (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      ) : filtered.length === 0 ? (
        <p className="field-hint">{emptyMessage}</p>
      ) : (
        <div
          aria-label={label}
          className="max-h-60 space-y-1.5 overflow-y-auto rounded-md border border-[var(--color-border)] bg-[var(--color-background)] p-2"
          role="group"
        >
          {filtered.map((option) => {
            const checked = selectedSet.has(option.id);
            const detail = [option.email, option.secondary].filter(Boolean).join(" · ");
            return (
              <label
                className={`flex cursor-pointer items-start gap-2.5 rounded-md px-2.5 py-2 text-sm transition-colors ${
                  checked
                    ? "bg-[var(--color-surface-raised)] text-[var(--color-text)]"
                    : "hover:bg-[var(--color-surface-raised)]"
                }`}
                key={option.id}
              >
                <input
                  checked={checked}
                  className="mt-0.5 h-4 w-4 shrink-0"
                  onChange={(event) => {
                    toggleId(option.id, event.target.checked);
                  }}
                  type="checkbox"
                />
                <span className="min-w-0">
                  <span className="block truncate font-medium">{option.label}</span>
                  {detail ? (
                    <span className="block truncate text-xs text-[var(--color-text-muted)]">
                      {detail}
                    </span>
                  ) : null}
                </span>
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function MemberSpecificPeoplePicker({
  idPrefix,
  onChangeSelectedIds,
  selectedIds,
}: {
  readonly idPrefix: string;
  readonly onChangeSelectedIds: (nextIds: readonly string[]) => void;
  readonly selectedIds: readonly string[];
}) {
  const [options, setOptions] = useState<readonly SpecificPersonOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    listOrganizationProfiles(controller.signal)
      .then((profiles) => {
        if (controller.signal.aborted) return;
        const sorted = [...profiles]
          .sort(
            (left, right) =>
              left.displayName.localeCompare(right.displayName, undefined, {
                sensitivity: "base",
              }) || left.id.localeCompare(right.id),
          )
          .map(profileToOption);
        setOptions(sorted);
        setError(null);
        setLoading(false);
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return;
        setError(caught instanceof Error ? caught.message : "Could not load roster members.");
        setLoading(false);
      });
    return () => {
      controller.abort();
    };
  }, []);

  return (
    <SpecificPeoplePicker
      emptyMessage="No matching roster members found."
      error={error}
      idPrefix={`${idPrefix}-members`}
      label="Members"
      loading={loading}
      onChangeSelectedIds={onChangeSelectedIds}
      options={options}
      placeholder="Search by name, email, or voice part…"
      selectedIds={selectedIds}
    />
  );
}

export function ContactSpecificPeoplePicker({
  idPrefix,
  onChangeSelectedIds,
  selectedIds,
}: {
  readonly idPrefix: string;
  readonly onChangeSelectedIds: (nextIds: readonly string[]) => void;
  readonly selectedIds: readonly string[];
}) {
  const [options, setOptions] = useState<readonly SpecificPersonOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    listAllOrganizationContacts({}, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        const sorted = result.contacts
          .map(contactToOption)
          .sort(
            (left, right) =>
              left.label.localeCompare(right.label, undefined, { sensitivity: "base" }) ||
              left.id.localeCompare(right.id),
          );
        setOptions(sorted);
        setError(null);
        setLoading(false);
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return;
        setError(caught instanceof Error ? caught.message : "Could not load contacts.");
        setLoading(false);
      });
    return () => {
      controller.abort();
    };
  }, []);

  return (
    <SpecificPeoplePicker
      emptyMessage="No matching contacts found."
      error={error}
      idPrefix={`${idPrefix}-contacts`}
      label="Contacts"
      loading={loading}
      onChangeSelectedIds={onChangeSelectedIds}
      options={options}
      placeholder="Search by name, email, or phone…"
      selectedIds={selectedIds}
    />
  );
}
