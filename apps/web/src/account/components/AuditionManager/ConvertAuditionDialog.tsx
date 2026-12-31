import { useMemo, useState } from "react";
import type { OrganizationAudition, OrganizationRosterConfiguration } from "@choir/contracts";
import { getAssignableVoiceParts } from "@choir/domain";
import { Dialog, DialogClose } from "@choir/ui";
import { AuthApiError } from "../../../api/client";
import { useOrganizationTerminology } from "../../organizationTerminologyContext";

function resolveInitialVoicePart(
  audition: OrganizationAudition,
  assignableParts: readonly { readonly label: string }[],
): string {
  const candidate = audition.voicePart?.trim() ?? "";
  if (!candidate) return "";
  const match = assignableParts.find(
    (part) => part.label.trim().toLowerCase() === candidate.toLowerCase(),
  );
  return match ? match.label : "";
}

function VoicePartPickerField({
  onChange,
  onRetryRosterConfig,
  partLabel,
  partLabelPlural,
  partsBySection,
  requiresPart,
  rosterConfigError,
  rosterConfigPending,
  rosterConfiguration,
  value,
}: {
  readonly onChange: (value: string) => void;
  readonly onRetryRosterConfig: () => void;
  readonly partLabel: string;
  readonly partLabelPlural: string;
  readonly partsBySection: Map<string, { fullName: string; label: string; sectionCode: string }[]>;
  readonly requiresPart: boolean;
  readonly rosterConfigError: boolean;
  readonly rosterConfigPending: boolean;
  readonly rosterConfiguration: OrganizationRosterConfiguration | null;
  readonly value: string;
}) {
  if (rosterConfigError) {
    return (
      <div className="notice notice--error" role="alert">
        <p>Could not load configured {partLabelPlural.toLowerCase()}.</p>
        <button
          className="button button--secondary button--small"
          onClick={onRetryRosterConfig}
          type="button"
        >
          Retry
        </button>
      </div>
    );
  }
  if (rosterConfigPending) {
    return (
      <p className="notice" role="status">
        Loading configured {partLabelPlural.toLowerCase()}…
      </p>
    );
  }
  if (!requiresPart || rosterConfiguration === null) {
    return (
      <p className="field-help">
        No {partLabelPlural.toLowerCase()} are configured yet. You can convert now and assign a{" "}
        {partLabel.toLowerCase()} later.
      </p>
    );
  }
  return (
    <label className="field">
      {partLabel}
      <select
        required
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      >
        <option value="">Select a {partLabel.toLowerCase()}…</option>
        {rosterConfiguration.sections
          .filter((section) => !section.trackOnly)
          .map((section) => {
            const parts = partsBySection.get(section.code) ?? [];
            if (parts.length === 0) return null;
            return (
              <optgroup key={section.code} label={section.name}>
                {parts.map((part) => (
                  <option key={part.label} value={part.label}>
                    {part.fullName} ({part.label})
                  </option>
                ))}
              </optgroup>
            );
          })}
      </select>
    </label>
  );
}

function ConvertAuditionForm({
  audition,
  onConvert,
  onRetryRosterConfig,
  rosterConfigError,
  rosterConfigPending,
  rosterConfiguration,
}: {
  readonly audition: OrganizationAudition;
  readonly onConvert: (audition: OrganizationAudition, voicePart: string) => Promise<void>;
  readonly onRetryRosterConfig: () => void;
  readonly rosterConfigError: boolean;
  readonly rosterConfigPending: boolean;
  readonly rosterConfiguration: OrganizationRosterConfiguration | null;
}) {
  const { partLabel, partLabelPlural } = useOrganizationTerminology();
  const assignableParts = useMemo(
    () =>
      rosterConfiguration
        ? getAssignableVoiceParts(rosterConfiguration.sections, rosterConfiguration.voiceParts)
        : [],
    [rosterConfiguration],
  );
  const initialVoicePart = useMemo(
    () => resolveInitialVoicePart(audition, assignableParts),
    [assignableParts, audition],
  );
  const [selectedVoicePart, setSelectedVoicePart] = useState(initialVoicePart);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submittedValue = audition.voicePart?.trim() ?? "";
  const partsReady = !rosterConfigPending && !rosterConfigError && rosterConfiguration !== null;
  const requiresPart = partsReady && assignableParts.length > 0;
  const submittedMatchesPart =
    submittedValue.length > 0 &&
    assignableParts.some(
      (part) => part.label.trim().toLowerCase() === submittedValue.toLowerCase(),
    );

  const partsBySection = useMemo(() => {
    const map = new Map<string, (typeof assignableParts)[number][]>();
    for (const part of assignableParts) {
      const existing = map.get(part.sectionCode) ?? [];
      existing.push(part);
      map.set(part.sectionCode, existing);
    }
    return map;
  }, [assignableParts]);

  async function handleSubmit() {
    if (!partsReady) return;
    if (requiresPart && !selectedVoicePart) {
      setError(`Select a ${partLabel.toLowerCase()} before converting to a profile.`);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onConvert(audition, selectedVoicePart);
    } catch (caught: unknown) {
      setError(
        caught instanceof AuthApiError && caught.message.trim().length > 0
          ? caught.message
          : "That audition action could not be completed. Try again.",
      );
      setSubmitting(false);
    }
  }

  return (
    <form
      className="form-stack"
      onSubmit={(event) => {
        event.preventDefault();
        void handleSubmit();
      }}
    >
      <p>
        Create an Organization Profile for <strong>{audition.name}</strong> ({audition.email}) and
        mark this inquiry complete.
      </p>
      {submittedValue && !submittedMatchesPart ? (
        <p className="field-help">
          Submitted on inquiry: <strong>{submittedValue}</strong>. Choose the specific{" "}
          {partLabel.toLowerCase()} to assign to this profile.
        </p>
      ) : null}
      {error ? (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      ) : null}
      <VoicePartPickerField
        onChange={(nextValue) => {
          setSelectedVoicePart(nextValue);
          if (error) setError(null);
        }}
        onRetryRosterConfig={onRetryRosterConfig}
        partLabel={partLabel}
        partLabelPlural={partLabelPlural}
        partsBySection={partsBySection}
        requiresPart={requiresPart}
        rosterConfigError={rosterConfigError}
        rosterConfigPending={rosterConfigPending}
        rosterConfiguration={rosterConfiguration}
        value={selectedVoicePart}
      />
      <div className="dialog__actions">
        <DialogClose asChild>
          <button className="button button--secondary" disabled={submitting} type="button">
            Cancel
          </button>
        </DialogClose>
        <button
          className="button button--primary"
          disabled={submitting || !partsReady || (requiresPart && !selectedVoicePart)}
          type="submit"
        >
          {submitting ? "Converting…" : "Convert to Profile"}
        </button>
      </div>
    </form>
  );
}

export function ConvertAuditionDialog({
  audition,
  onCancel,
  onConvert,
  onRetryRosterConfig,
  rosterConfigError,
  rosterConfigPending,
  rosterConfiguration,
}: {
  readonly audition: OrganizationAudition | null;
  readonly onCancel: () => void;
  readonly onConvert: (audition: OrganizationAudition, voicePart: string) => Promise<void>;
  readonly onRetryRosterConfig: () => void;
  readonly rosterConfigError: boolean;
  readonly rosterConfigPending: boolean;
  readonly rosterConfiguration: OrganizationRosterConfiguration | null;
}) {
  const { partLabel } = useOrganizationTerminology();
  return (
    <Dialog
      description={`Assign a ${partLabel.toLowerCase()} and create an Organization Profile from this inquiry.`}
      onClose={onCancel}
      open={audition !== null}
      title="Convert to Organization Profile"
    >
      {audition ? (
        <ConvertAuditionForm
          key={`${audition.id}:${rosterConfiguration ? "ready" : "pending"}`}
          audition={audition}
          onConvert={onConvert}
          onRetryRosterConfig={onRetryRosterConfig}
          rosterConfigError={rosterConfigError}
          rosterConfigPending={rosterConfigPending}
          rosterConfiguration={rosterConfiguration}
        />
      ) : null}
    </Dialog>
  );
}
