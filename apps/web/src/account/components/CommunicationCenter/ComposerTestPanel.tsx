import type { OrganizationEvent, OrganizationProfile } from "@choir/contracts";
import { isPerformer } from "@choir/domain";
import { useEffect, useMemo, useRef, useState } from "react";

import { getMemberProfile, listOrganizationProfiles } from "../../../api/profiles";
import type { CommunicationTestEmailTarget } from "./types";

const rsvpPlaceholderPattern = /\{\{RSVP_LINKS\}\}|\{rsvpLinks\}/i;

function getStoredTestEmail(): string {
  try {
    if (typeof window !== "undefined" && typeof window.localStorage !== "undefined") {
      return window.localStorage.getItem("communication_test_recipient_email") ?? "";
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
  return "";
}

function setStoredTestEmail(email: string): void {
  try {
    if (typeof window !== "undefined" && typeof window.localStorage !== "undefined") {
      window.localStorage.setItem("communication_test_recipient_email", email);
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

function formatProfileOptionLabel(
  profile: OrganizationProfile,
  currentProfileId: string | null,
): string {
  const youSuffix = profile.id === currentProfileId ? " (You)" : "";
  const partSuffix = profile.voicePart.trim() ? ` · ${profile.voicePart.trim()}` : "";
  return `${profile.displayName}${youSuffix} — ${profile.email}${partSuffix}`;
}

function LiveTestMemberFields({
  busy,
  currentProfileId,
  filteredProfiles,
  idPrefix,
  loadError,
  loading,
  missingVoicePartForRsvp,
  searchQuery,
  selectedProfileId,
  onSearchChange,
  onSelectProfileId,
}: {
  readonly busy: boolean;
  readonly currentProfileId: string | null;
  readonly filteredProfiles: readonly OrganizationProfile[];
  readonly idPrefix: string;
  readonly loadError: string | null;
  readonly loading: boolean;
  readonly missingVoicePartForRsvp: boolean;
  readonly searchQuery: string;
  readonly selectedProfileId: string;
  readonly onSearchChange: (value: string) => void;
  readonly onSelectProfileId: (value: string) => void;
}) {
  if (loading) {
    return (
      <p className="field-help" role="status">
        Loading roster members…
      </p>
    );
  }
  if (loadError) {
    return (
      <p className="notice notice--error" role="alert">
        {loadError}
      </p>
    );
  }
  if (filteredProfiles.length === 0 && searchQuery.trim() === "") {
    return (
      <p className="field-help">
        No roster members with an email address were found. Switch to Sample preview to send to any
        email address.
      </p>
    );
  }
  return (
    <div className="space-y-2.5">
      <div className="field">
        <label htmlFor={`${idPrefix}-test-member-search`}>Filter members</label>
        <input
          className="input"
          disabled={busy}
          id={`${idPrefix}-test-member-search`}
          onChange={(event) => {
            onSearchChange(event.target.value);
          }}
          placeholder="Search by name, email, or voice part…"
          type="search"
          value={searchQuery}
        />
      </div>
      <div className="field">
        <label htmlFor={`${idPrefix}-test-member-select`}>Member recipient</label>
        <select
          disabled={busy || filteredProfiles.length === 0}
          id={`${idPrefix}-test-member-select`}
          onChange={(event) => {
            onSelectProfileId(event.target.value);
          }}
          value={selectedProfileId}
        >
          {filteredProfiles.length === 0 ? (
            <option value="">No matching members with email</option>
          ) : (
            filteredProfiles.map((profile) => (
              <option key={profile.id} value={profile.id}>
                {formatProfileOptionLabel(profile, currentProfileId)}
              </option>
            ))
          )}
        </select>
      </div>
      <p className="field-help">
        Sends real signed RSVP, practice player, and poll links for this member. Submitting the RSVP
        form will update their real RSVP.
      </p>
      {missingVoicePartForRsvp ? (
        <p className="notice notice--warning m-0" role="status">
          This member has no voice part assigned, so submitting an RSVP link for this event will be
          blocked until a voice part is assigned.
        </p>
      ) : null}
    </div>
  );
}

function validateSampleEmail(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return "Enter a test recipient email.";
  if (!trimmed.includes("@") || !trimmed.includes(".")) return "Enter a valid email address.";
  return null;
}

function isMissingVoicePartForRsvp(
  selectedProfile: OrganizationProfile | null,
  selectedEvent: OrganizationEvent | null,
  subject: string,
  contentMarkdown: string,
): boolean {
  if (!selectedProfile || !selectedEvent || selectedEvent.type === "Other") return false;
  if (!rsvpPlaceholderPattern.test(`${subject}\n${contentMarkdown}`)) return false;
  return !isPerformer({ voicePart: selectedProfile.voicePart });
}

function useLiveTestProfiles(onAutoSelectLive: () => void) {
  const [profiles, setProfiles] = useState<readonly OrganizationProfile[]>([]);
  const [currentProfileId, setCurrentProfileId] = useState<string | null>(null);
  const [selectedProfileId, setSelectedProfileId] = useState("");
  const [loadingProfiles, setLoadingProfiles] = useState(true);
  const [profileLoadError, setProfileLoadError] = useState<string | null>(null);
  const onAutoSelectRef = useRef(onAutoSelectLive);

  useEffect(() => {
    onAutoSelectRef.current = onAutoSelectLive;
  });

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      listOrganizationProfiles(controller.signal),
      getMemberProfile(controller.signal).catch(() => null),
    ])
      .then(([loadedProfiles, currentProfile]) => {
        if (controller.signal.aborted) return;
        const withEmail = loadedProfiles
          .filter((profile) => profile.email.trim().length > 0)
          .sort(
            (left, right) =>
              left.displayName.localeCompare(right.displayName, undefined, {
                sensitivity: "base",
              }) || left.id.localeCompare(right.id),
          );
        const linkedId = currentProfile?.id ?? null;
        const linkedMatch = linkedId ? withEmail.find((profile) => profile.id === linkedId) : null;
        setProfiles(withEmail);
        setCurrentProfileId(linkedId);
        setSelectedProfileId(linkedMatch?.id ?? withEmail[0]?.id ?? "");
        setProfileLoadError(null);
        setLoadingProfiles(false);
        if (linkedMatch) onAutoSelectRef.current();
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return;
        setProfileLoadError(
          caught instanceof Error ? caught.message : "Could not load roster members.",
        );
        setLoadingProfiles(false);
      });
    return () => {
      controller.abort();
    };
  }, []);

  return {
    currentProfileId,
    loadingProfiles,
    profileLoadError,
    profiles,
    selectedProfileId,
    setSelectedProfileId,
  };
}

function canSubmitTestEmail(
  mode: "live" | "sample",
  busy: boolean,
  loadingProfiles: boolean,
  selectedProfile: OrganizationProfile | null,
  email: string,
): boolean {
  if (busy) return false;
  return mode === "live" ? !loadingProfiles && selectedProfile !== null : email.trim().length > 0;
}

function SampleEmailInputField({
  busy,
  canSubmit,
  email,
  idPrefix,
  onChange,
  onClose,
  onSubmit,
}: {
  readonly busy: boolean;
  readonly canSubmit: boolean;
  readonly email: string;
  readonly idPrefix: string;
  readonly onChange: (value: string) => void;
  readonly onClose: () => void;
  readonly onSubmit: () => void;
}) {
  return (
    <div className="field">
      <label htmlFor={`${idPrefix}-test-email`}>Test recipient email</label>
      <div className="communication-test-panel__input-row">
        <input
          autoFocus
          className="input"
          disabled={busy}
          id={`${idPrefix}-test-email`}
          maxLength={320}
          onChange={(e) => {
            onChange(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              onSubmit();
            } else if (e.key === "Escape") {
              e.preventDefault();
              onClose();
            }
          }}
          placeholder="you@example.test"
          required
          type="email"
          value={email}
        />
        <button
          className="button button--primary button--control-height"
          disabled={!canSubmit}
          onClick={onSubmit}
          type="button"
        >
          {busy ? "Sending…" : "Send test email"}
        </button>
        <button
          className="button button--secondary button--control-height"
          disabled={busy}
          onClick={onClose}
          type="button"
        >
          Cancel
        </button>
      </div>
      <p className="field-help">
        The test email will resolve sample recipient and event data matching the live preview.
      </p>
    </div>
  );
}

export function ComposerTestPanel({
  busy,
  contentMarkdown = "",
  error,
  idPrefix,
  onClose,
  onSend,
  selectedEvent = null,
  subject = "",
}: {
  readonly busy: boolean;
  readonly contentMarkdown?: string | undefined;
  readonly error?: string | null | undefined;
  readonly idPrefix: string;
  readonly onClose: () => void;
  readonly onSend: (target: CommunicationTestEmailTarget) => Promise<void>;
  readonly selectedEvent?: OrganizationEvent | null | undefined;
  readonly subject?: string | undefined;
}) {
  const [mode, setMode] = useState<"live" | "sample">("sample");
  const modeChosenByUserRef = useRef(false);
  const [email, setEmail] = useState(() => getStoredTestEmail());
  const [validationError, setValidationError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const panelRef = useRef<HTMLDivElement | null>(null);

  const {
    currentProfileId,
    loadingProfiles,
    profileLoadError,
    profiles,
    selectedProfileId,
    setSelectedProfileId,
  } = useLiveTestProfiles(() => {
    if (!modeChosenByUserRef.current) setMode("live");
  });

  useEffect(() => {
    const panel = panelRef.current;
    if (panel && typeof panel.scrollIntoView === "function") {
      panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, []);

  const filteredProfiles = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return profiles;
    return profiles.filter((profile) =>
      `${profile.displayName} ${profile.email} ${profile.voicePart}`.toLowerCase().includes(query),
    );
  }, [profiles, searchQuery]);

  const effectiveProfileId = filteredProfiles.some((profile) => profile.id === selectedProfileId)
    ? selectedProfileId
    : (filteredProfiles[0]?.id ?? "");

  const selectedProfile = profiles.find((profile) => profile.id === effectiveProfileId) ?? null;
  const missingVoicePartForRsvp = isMissingVoicePartForRsvp(
    selectedProfile,
    selectedEvent,
    subject,
    contentMarkdown,
  );
  const canSubmit = canSubmitTestEmail(mode, busy, loadingProfiles, selectedProfile, email);

  async function sendTarget(target: CommunicationTestEmailTarget): Promise<void> {
    setValidationError(null);
    try {
      await onSend(target);
      onClose();
    } catch {
      // Keep panel open so user can retry or correct inputs
    }
  }

  function handleSend(): void {
    if (mode === "live") {
      if (!selectedProfile) {
        setValidationError("Select a member profile with an email address.");
        return;
      }
      void sendTarget({
        profileId: selectedProfile.id,
        recipientLabel: `${selectedProfile.displayName} (${selectedProfile.email})`,
      });
      return;
    }
    const emailError = validateSampleEmail(email);
    if (emailError) {
      setValidationError(emailError);
      return;
    }
    const trimmed = email.trim();
    setStoredTestEmail(trimmed);
    void sendTarget({ email: trimmed });
  }

  return (
    <div
      aria-label="Send test email"
      className="communication-test-panel"
      ref={panelRef}
      role="region"
    >
      <div className="communication-test-panel__header">
        <h5 className="communication-test-panel__title">Send test email</h5>
        <p className="communication-test-panel__description">
          Send a live test with real signed links to a roster member, or send a sample preview to
          any email address.
        </p>
      </div>

      {validationError || error ? (
        <p className="notice notice--error" role="alert">
          {validationError ?? error}
        </p>
      ) : null}

      <fieldset className="field">
        <legend className="field-label">Test mode</legend>
        <div className="flex flex-wrap gap-3">
          {(
            [
              ["live", "Live test as a member (real links)"],
              ["sample", "Sample preview (any email)"],
            ] as const
          ).map(([value, label]) => (
            <label className="checkbox-row" key={value}>
              <input
                checked={mode === value}
                name={`${idPrefix}-test-mode`}
                onChange={() => {
                  modeChosenByUserRef.current = true;
                  setValidationError(null);
                  setMode(value);
                }}
                type="radio"
                value={value}
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="communication-test-panel__controls">
        {mode === "live" ? (
          <>
            <LiveTestMemberFields
              busy={busy}
              currentProfileId={currentProfileId}
              filteredProfiles={filteredProfiles}
              idPrefix={idPrefix}
              loadError={profileLoadError}
              loading={loadingProfiles}
              missingVoicePartForRsvp={missingVoicePartForRsvp}
              onSearchChange={setSearchQuery}
              onSelectProfileId={(id) => {
                setSelectedProfileId(id);
                if (validationError) setValidationError(null);
              }}
              searchQuery={searchQuery}
              selectedProfileId={effectiveProfileId}
            />
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                className="button button--primary button--control-height"
                disabled={!canSubmit}
                onClick={handleSend}
                type="button"
              >
                {busy ? "Sending…" : "Send test email"}
              </button>
              <button
                className="button button--secondary button--control-height"
                disabled={busy}
                onClick={onClose}
                type="button"
              >
                Cancel
              </button>
            </div>
          </>
        ) : (
          <SampleEmailInputField
            busy={busy}
            canSubmit={canSubmit}
            email={email}
            idPrefix={idPrefix}
            onChange={(value) => {
              setEmail(value);
              if (validationError) setValidationError(null);
            }}
            onClose={onClose}
            onSubmit={handleSend}
          />
        )}
      </div>
    </div>
  );
}
