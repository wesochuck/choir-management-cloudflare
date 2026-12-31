import { Fragment, useEffect, useState, type ReactNode } from "react";

import { OrganizationFeatureIcon } from "../account/organizationFeatures/OrganizationFeatureIcon";
import { areAuditionDatesPassed } from "@choir/domain";
import { AuthApiError } from "../api/client";
import {
  getPublicAuditionDetails,
  getPublicAuditionSettings,
  submitPublicAuditionInquiry,
  submitPublicAuditionUpdate,
  type NormalizedPublicAuditionSettings,
} from "../api/public";

interface AuditionSlot {
  readonly id: string;
  readonly startsAt: string;
  readonly endsAt: string;
}

interface AuditionDetails {
  readonly id: string;
  readonly createdAt: string;
  readonly name: string;
  readonly performerLabel?: string;
  readonly voicePart?: string;
  readonly availabilityNotes?: string;
  readonly requestedSlots?: readonly string[];
  readonly scheduledTimeSlot?: string | null;
  readonly status: string;
  readonly slots: AuditionSlot[];
  readonly timezone?: string | undefined;
}

export type PublicAuditionSettings = NormalizedPublicAuditionSettings;

const fallbackPublicAuditionSettings: PublicAuditionSettings = {
  confirmationMessage: "Thank you for your interest. We will be in touch soon.",
  defaultPerformanceId: null,
  enabled: true,
  mode: "audition",
  nextRehearsalAt: null,
  performerLabel: "Performer",
  performance: null,
  placementOptionSource: "sections",
  rehearsalNotes: "",
  rehearsalSchedule: [],
  sections: [],
  slots: [],
  startDate: null,
  timezone: "UTC",
  venue: null,
  voiceParts: [],
};

export type PageStatus =
  | { type: "loading" }
  | { type: "ready_form"; settings: PublicAuditionSettings }
  | { type: "closed"; message: string }
  | { type: "submitting_inquiry"; settings: PublicAuditionSettings }
  | {
      type: "inquiry_submitted";
      confirmationMessage: string;
      id: string;
      mode: "audition" | "open_inquiry";
    }
  | { type: "inquiry_error"; message: string; settings: PublicAuditionSettings }
  | { type: "settings_error"; message: string }
  | { type: "not_found" }
  | {
      type: "ready_details";
      details: AuditionDetails;
      placementOptionSource?: PublicAuditionSettings["placementOptionSource"];
      sections?: readonly { readonly code: string; readonly name: string }[];
      voiceParts?: PublicAuditionSettings["voiceParts"];
    }
  | { type: "updating"; details: AuditionDetails }
  | { type: "updated"; details: AuditionDetails }
  | { type: "update_error"; details: AuditionDetails };

function isAuditionDetails(value: unknown): value is AuditionDetails {
  return (
    typeof value === "object" &&
    value !== null &&
    "id" in value &&
    "name" in value &&
    "status" in value &&
    (!("performerLabel" in value) ||
      value.performerLabel === undefined ||
      typeof value.performerLabel === "string")
  );
}

function formatAuditionDate(value: string, timezone: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const options: Intl.DateTimeFormatOptions = {
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    month: "long",
    timeZone: timezone,
    timeZoneName: "short",
    weekday: "long",
    year: "numeric",
  };
  try {
    return new Intl.DateTimeFormat(undefined, options).format(date);
  } catch {
    return new Intl.DateTimeFormat(undefined, { ...options, timeZone: undefined }).format(date);
  }
}

function formatTime12h(timeStr: string): string {
  if (!timeStr) return "";
  const [hoursStr, minutesStr] = timeStr.split(":");
  const hours = parseInt(hoursStr ?? "0", 10);
  const minutes = parseInt(minutesStr ?? "0", 10);
  if (Number.isNaN(hours)) return timeStr;
  const period = hours >= 12 ? "PM" : "AM";
  const formattedHours = String(hours % 12 === 0 ? 12 : hours % 12);
  const formattedMinutes = minutes < 10 ? `0${String(minutes)}` : String(minutes);
  return `${formattedHours}:${formattedMinutes} ${period}`;
}

function capitalizeDay(day: string): string {
  if (!day) return "";
  return day.charAt(0).toUpperCase() + day.slice(1);
}

async function fetchAuditionDetails(token: string): Promise<AuditionDetails> {
  try {
    const data = await getPublicAuditionDetails(token);
    if (isAuditionDetails(data)) return data;
    throw new Error("invalid_response");
  } catch (error) {
    if (error instanceof Error && error.message === "invalid_response") throw error;
    throw new Error("not_found", { cause: error });
  }
}

async function fetchAuditionSettings(): Promise<PublicAuditionSettings> {
  try {
    return await getPublicAuditionSettings();
  } catch {
    throw new Error("settings_failed");
  }
}

function formatStartDate(dateStr: string): string {
  const date = new Date(dateStr.includes("T") ? dateStr : `${dateStr}T12:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return dateStr;
  const options: Intl.DateTimeFormatOptions = {
    day: "numeric",
    month: "long",
    weekday: "long",
    year: "numeric",
  };
  try {
    return new Intl.DateTimeFormat(undefined, options).format(date);
  } catch {
    return dateStr;
  }
}

function InquiryIntroduction({
  heading,
  isOpenInquiry,
}: {
  readonly heading: string | undefined;
  readonly isOpenInquiry: boolean;
}) {
  return (
    <>
      <h1 id="audition-title">
        <span className="max-w-full">
          {heading ?? (isOpenInquiry ? "Come sing with us!" : "Audition Inquiry")}
        </span>
        {isOpenInquiry && (
          <span aria-hidden="true" className="join-card__staff">
            <svg viewBox="0 0 240 90">
              <g fill="none" stroke="currentColor">
                {[0, 8, 16, 24, 32].map((offset) => (
                  <path
                    key={offset}
                    transform={`translate(0 ${String(offset)})`}
                    d="M0 28C95 84 150 -12 250 22"
                  />
                ))}
              </g>
              <g fill="currentColor">
                <path d="M97 55V25l39-13v29h-2V18l-35 12v25zM185 40V9h2v31z" />
                <ellipse cx="93" cy="55" rx="6" ry="4" transform="rotate(-22 93 55)" />
                <ellipse cx="130" cy="41" rx="6" ry="4" transform="rotate(-22 130 41)" />
                <ellipse cx="181" cy="40" rx="6" ry="4" transform="rotate(-22 181 40)" />
              </g>
            </svg>
          </span>
        )}
      </h1>
      <p className="auth-card__intro">
        {isOpenInquiry
          ? `${heading === "Join" ? "Come sing with us! " : ""}Fill out the form below and we’ll be in touch with rehearsal details.`
          : "Interested in joining? Fill out the form below and select your preferred audition times."}
      </p>
    </>
  );
}

function ScheduleRow({
  icon,
  label,
  children,
}: {
  readonly icon: "events" | "clock" | "venues" | "music";
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="join-schedule__row">
      <dt>
        {icon === "clock" ? (
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
          >
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3 2" />
          </svg>
        ) : (
          <OrganizationFeatureIcon iconId={icon} />
        )}
        {label}
      </dt>
      <dd>{children}</dd>
    </div>
  );
}

function RehearsalScheduleCard({ settings }: { readonly settings: PublicAuditionSettings }) {
  const hasLeadDate = Boolean(settings.nextRehearsalAt ?? settings.startDate);
  if (settings.rehearsalSchedule.length === 0 && !settings.rehearsalNotes && !hasLeadDate) {
    return null;
  }
  return (
    <section aria-label="Regular rehearsal schedule" className="join-schedule">
      <dl>
        {settings.nextRehearsalAt ? (
          <ScheduleRow icon="events" label="Next rehearsal">
            {formatAuditionDate(settings.nextRehearsalAt, settings.timezone)}
          </ScheduleRow>
        ) : settings.startDate ? (
          <ScheduleRow icon="events" label="First rehearsal">
            {formatStartDate(settings.startDate)}
          </ScheduleRow>
        ) : null}
        {settings.rehearsalSchedule.map((session, index) => {
          const location = session.venue?.name ?? session.locationName;
          return (
            <Fragment key={index}>
              <ScheduleRow icon="clock" label="Regular rehearsals">
                {capitalizeDay(session.dayOfWeek)}s, {formatTime12h(session.startTime)}–
                {formatTime12h(session.endTime)}
              </ScheduleRow>
              {(location || session.venue?.address) && (
                <ScheduleRow icon="venues" label="Location">
                  {location}
                  {session.venue?.address && <span className="block">{session.venue.address}</span>}
                </ScheduleRow>
              )}
            </Fragment>
          );
        })}
        {settings.rehearsalNotes && (
          <ScheduleRow icon="music" label="Schedule notes">
            {settings.rehearsalNotes}
          </ScheduleRow>
        )}
      </dl>
    </section>
  );
}

function AuditionEventDetails({ settings }: { readonly settings: PublicAuditionSettings }) {
  if (!settings.performance && !settings.venue) return null;
  return (
    <section aria-label="Audition details" className="audition-event-details">
      {settings.venue ? (
        <div className="audition-event-details__item">
          <span className="audition-event-details__label">Audition location</span>
          <strong className="audition-event-details__value">{settings.venue.name}</strong>
          {settings.venue.address ? (
            <span className="audition-event-details__secondary">{settings.venue.address}</span>
          ) : null}
        </div>
      ) : null}
      {settings.performance ? (
        <div className="audition-event-details__item">
          <span className="audition-event-details__label">Concert</span>
          <strong className="audition-event-details__value">{settings.performance.title}</strong>
          <span className="audition-event-details__secondary">
            {formatAuditionDate(settings.performance.startsAt, settings.timezone)}
          </span>
        </div>
      ) : null}
    </section>
  );
}

function submitInquiry(
  name: string,
  email: string,
  phone: string,
  voicePart: string,
  experience: string,
  availabilityNotes: string,
  requestedSlots: readonly string[],
): Promise<string> {
  return submitPublicAuditionInquiry({
    availabilityNotes,
    email,
    experience,
    name,
    phone,
    requestedSlots,
    voicePart,
  });
}

export function AuditionForm({
  busy,
  errorMessage,
  onSubmit,
  settings,
}: {
  readonly busy: boolean;
  readonly errorMessage?: string | null | undefined;
  readonly settings: PublicAuditionSettings;
  readonly onSubmit: (data: {
    availabilityNotes: string;
    email: string;
    experience: string;
    name: string;
    phone: string;
    requestedSlots: readonly string[];
    voicePart: string;
  }) => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [voicePart, setVoicePart] = useState("");
  const [experience, setExperience] = useState("");
  const [availabilityNotes, setAvailabilityNotes] = useState("");
  const [requestedSlots, setRequestedSlots] = useState<readonly string[]>([]);

  const isAuditionMode = settings.mode === "audition";

  return (
    <form
      className="form-stack audition-form"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit({
          availabilityNotes,
          email,
          experience,
          name,
          phone,
          requestedSlots,
          voicePart,
        });
      }}
    >
      {errorMessage ? (
        <p className="notice notice--error" role="alert">
          {errorMessage}
        </p>
      ) : null}
      <label className="field" htmlFor="audition-name">
        Name *
        <input
          id="audition-name"
          onChange={(e) => {
            setName(e.target.value);
          }}
          required
          type="text"
          value={name}
        />
      </label>
      <label className="field" htmlFor="audition-email">
        Email *
        <input
          id="audition-email"
          onChange={(e) => {
            setEmail(e.target.value);
          }}
          required
          type="email"
          value={email}
        />
      </label>
      <label className="field" htmlFor="audition-phone">
        Phone
        <input
          id="audition-phone"
          onChange={(e) => {
            setPhone(e.target.value);
          }}
          type="tel"
          value={phone}
        />
      </label>
      {(() => {
        const placement = resolvePlacementOptions(
          settings.placementOptionSource,
          settings.sections,
          settings.voiceParts,
        );
        return (
          <label className="field" htmlFor="audition-voice-part">
            {placement.label}
            <select
              id="audition-voice-part"
              onChange={(e) => {
                setVoicePart(e.target.value);
              }}
              value={voicePart}
            >
              <option value="">Unsure</option>
              {placement.options.map((option) => (
                <option key={option.key} value={option.name}>
                  {option.name}
                </option>
              ))}
            </select>
            <span className="field-help">{placement.helpText}</span>
          </label>
        );
      })()}
      <label className="field" htmlFor="audition-experience">
        Musical experience
        <textarea
          id="audition-experience"
          maxLength={5000}
          onChange={(e) => {
            setExperience(e.target.value);
          }}
          placeholder="Tell us about your singing or musical background..."
          rows={4}
          value={experience}
        />
      </label>
      <label className="field" htmlFor="audition-availability-notes">
        Availability notes (optional)
        <textarea
          id="audition-availability-notes"
          maxLength={5000}
          onChange={(e) => {
            setAvailabilityNotes(e.target.value);
          }}
          placeholder="Any scheduling constraints or dates you cannot attend..."
          rows={3}
          value={availabilityNotes}
        />
      </label>
      {isAuditionMode && settings.slots.length > 0 && (
        <fieldset className="audition-slot-picker">
          <legend>Preferred audition times</legend>
          <p className="audition-slot-picker__hint">Select any times that work for you.</p>
          <div className="audition-slot-options">
            {settings.slots.map((slot) => {
              const selected = requestedSlots.includes(slot.startsAt);
              return (
                <label className="audition-slot-option" key={slot.id}>
                  <input
                    checked={selected}
                    onChange={() => {
                      setRequestedSlots((current) =>
                        selected
                          ? current.filter((value) => value !== slot.startsAt)
                          : [...current, slot.startsAt],
                      );
                    }}
                    type="checkbox"
                  />
                  <span>{formatAuditionDate(slot.startsAt, settings.timezone)}</span>
                </label>
              );
            })}
          </div>
        </fieldset>
      )}
      <button
        className={`button button--primary audition-form__submit ${busy || !name || !email ? "button--disabled" : ""}`}
        disabled={busy || !name || !email}
        type="submit"
      >
        {busy ? "Submitting..." : isAuditionMode ? "Submit Audition Request" : "Submit Inquiry"}
      </button>
    </form>
  );
}

const AUDITION_STATUS_LABEL: Readonly<Record<string, string>> = {
  cancelled: "Cancelled",
  completed: "Completed",
  contacted: "Contacted",
  no_show: "No Show",
  pending: "Pending Review",
  scheduled: "Scheduled",
};

function AuditionDetailSummary({ details }: { readonly details: AuditionDetails }) {
  return (
    <div className="surface-card form-stack">
      <p>
        Status: <strong>{AUDITION_STATUS_LABEL[details.status] ?? details.status}</strong>
      </p>
      <p>
        Submitted:{" "}
        {new Date(details.createdAt).toLocaleDateString(undefined, {
          ...(details.timezone ? { timeZone: details.timezone } : {}),
        })}
      </p>
      {details.scheduledTimeSlot && (
        <p>
          Scheduled audition:{" "}
          {details.timezone
            ? formatAuditionDate(details.scheduledTimeSlot, details.timezone)
            : new Date(details.scheduledTimeSlot).toLocaleString()}
        </p>
      )}
      {details.requestedSlots && details.requestedSlots.length > 0 && (
        <p>
          Preferred times:{" "}
          {details.requestedSlots
            .map((slot) =>
              details.timezone
                ? formatAuditionDate(slot, details.timezone)
                : new Date(slot).toLocaleString(),
            )
            .join(", ")}
        </p>
      )}
    </div>
  );
}

function resolvePlacementOptions(
  source: PublicAuditionSettings["placementOptionSource"],
  sections: readonly { readonly code: string; readonly name: string }[],
  voiceParts: PublicAuditionSettings["voiceParts"],
): {
  readonly helpText: string;
  readonly label: string;
  readonly options: readonly { readonly key: string; readonly name: string }[];
} {
  if (source === "parts" && voiceParts.length > 0) {
    return {
      helpText: "Select your preferred part, or choose Unsure if you need placement help.",
      label: "Part",
      options: voiceParts.map((part) => ({ key: part.label, name: part.fullName })),
    };
  }
  return {
    helpText: "Select your preferred section, or choose Unsure if you need placement help.",
    label: "Section",
    options: sections.map((section) => ({ key: section.code, name: section.name })),
  };
}

function AuditionSectionField({
  onChange,
  placementOptionSource = "sections",
  sections,
  value,
  voiceParts = [],
}: {
  readonly onChange: (value: string) => void;
  readonly placementOptionSource?: PublicAuditionSettings["placementOptionSource"] | undefined;
  readonly sections: readonly { readonly code: string; readonly name: string }[];
  readonly value: string;
  readonly voiceParts?: PublicAuditionSettings["voiceParts"] | undefined;
}) {
  const placement = resolvePlacementOptions(placementOptionSource, sections, voiceParts);
  const hasCustomVoicePart =
    value.length > 0 && !placement.options.some((option) => option.name === value);
  return (
    <label className="field" htmlFor="update-voice-part">
      {placement.label}
      {placement.options.length > 0 ? (
        <select
          id="update-voice-part"
          onChange={(e) => {
            onChange(e.target.value);
          }}
          value={value}
        >
          <option value="">Unsure</option>
          {hasCustomVoicePart ? <option value={value}>{value}</option> : null}
          {placement.options.map((option) => (
            <option key={option.key} value={option.name}>
              {option.name}
            </option>
          ))}
        </select>
      ) : (
        <input
          id="update-voice-part"
          onChange={(e) => {
            onChange(e.target.value);
          }}
          type="text"
          value={value}
        />
      )}
    </label>
  );
}

function AuditionDetailView({
  details,
  placementOptionSource = "sections",
  sections = [],
  token,
  voiceParts = [],
}: {
  readonly details: AuditionDetails;
  readonly placementOptionSource?: PublicAuditionSettings["placementOptionSource"] | undefined;
  readonly sections?: readonly { readonly code: string; readonly name: string }[] | undefined;
  readonly token: string;
  readonly voiceParts?: PublicAuditionSettings["voiceParts"] | undefined;
}) {
  const [voicePart, setVoicePart] = useState(details.voicePart ?? "");
  const [availabilityNotes, setAvailabilityNotes] = useState(details.availabilityNotes ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);

  const isTerminal =
    details.status === "cancelled" ||
    details.status === "completed" ||
    details.status === "no_show";

  function handleUpdate() {
    setSubmitting(true);
    setUpdateError(null);
    submitPublicAuditionUpdate(token, voicePart, availabilityNotes)
      .then(() => {
        setSubmitted(true);
        setSubmitting(false);
      })
      .catch((caught: unknown) => {
        setUpdateError(
          caught instanceof AuthApiError
            ? caught.message
            : "Your changes could not be saved. Please try again.",
        );
        setSubmitting(false);
      });
  }

  if (submitted) {
    return (
      <div className="form-stack">
        <p className="notice notice--success" role="status">
          Your information has been updated. Thank you!
        </p>
        <button
          className="button button--secondary"
          onClick={() => {
            setSubmitted(false);
          }}
          type="button"
        >
          Back to audition details
        </button>
      </div>
    );
  }

  return (
    <div className="form-stack">
      {updateError ? (
        <p className="notice notice--error" role="alert">
          {updateError}
        </p>
      ) : null}
      <AuditionDetailSummary details={details} />
      {isTerminal ? (
        <p className="notice">
          This audition is {AUDITION_STATUS_LABEL[details.status]?.toLowerCase() ?? details.status}{" "}
          and can no longer be updated online. Contact the organization if you have questions.
        </p>
      ) : (
        <>
          <AuditionSectionField
            onChange={setVoicePart}
            placementOptionSource={placementOptionSource}
            sections={sections}
            value={voicePart}
            voiceParts={voiceParts}
          />
          <label className="field" htmlFor="update-availability">
            Availability Notes
            <textarea
              id="update-availability"
              maxLength={5000}
              onChange={(e) => {
                setAvailabilityNotes(e.target.value);
              }}
              rows={4}
              value={availabilityNotes}
            />
          </label>
          <button
            className={`button button--primary ${submitting ? "button--disabled" : ""}`}
            disabled={submitting}
            onClick={handleUpdate}
            type="button"
          >
            {submitting ? "Saving..." : "Update Information"}
          </button>
        </>
      )}
    </div>
  );
}

function AuditionContainer({
  children,
  embedded,
}: {
  readonly children: ReactNode;
  readonly embedded: boolean | undefined;
}) {
  return embedded ? (
    <div className="auth-layout">{children}</div>
  ) : (
    <main className="auth-layout">{children}</main>
  );
}

export function PublicAuditionStatusCard({
  embedded,
  onRetry,
  pageStatus,
}: {
  readonly embedded?: boolean | undefined;
  readonly onRetry: () => void;
  readonly pageStatus: PageStatus;
}) {
  if (pageStatus.type === "loading") {
    return (
      <AuditionContainer embedded={embedded}>
        <section aria-labelledby="audition-title" className="auth-card">
          <h1 id="audition-title">Loading...</h1>
          <p className="notice notice--info" role="status">
            Loading audition details…
          </p>
        </section>
      </AuditionContainer>
    );
  }

  if (pageStatus.type === "not_found") {
    return (
      <AuditionContainer embedded={embedded}>
        <section aria-labelledby="audition-title" className="auth-card">
          <h1 id="audition-title">Link Not Found</h1>
          <p className="notice notice--error" role="alert">
            This audition link is invalid or expired. Contact the organization for a new link.
          </p>
          <div className="mt-4 flex flex-col gap-2">
            <button className="button button--primary" onClick={onRetry} type="button">
              Retry
            </button>
            <a className="button button--secondary" href="/">
              Return to the Organization site
            </a>
          </div>
        </section>
      </AuditionContainer>
    );
  }

  if (pageStatus.type === "settings_error") {
    return (
      <AuditionContainer embedded={embedded}>
        <section aria-labelledby="audition-title" className="auth-card">
          <h1 id="audition-title">Audition Settings Unavailable</h1>
          <p className="notice notice--error" role="alert">
            {pageStatus.message}
          </p>
          <div className="mt-4 flex flex-col gap-2">
            <button className="button button--primary" onClick={onRetry} type="button">
              Retry
            </button>
            <a className="button button--secondary" href="/">
              Return to the Organization site
            </a>
          </div>
        </section>
      </AuditionContainer>
    );
  }

  if (pageStatus.type === "closed") {
    return (
      <AuditionContainer embedded={embedded}>
        <section aria-labelledby="audition-title" className="auth-card">
          <h1 id="audition-title">Inquiries are currently closed</h1>
          <p className="notice">{pageStatus.message}</p>
          <a className="button button--secondary" href="/">
            Return to the Organization site
          </a>
        </section>
      </AuditionContainer>
    );
  }

  if (pageStatus.type === "inquiry_submitted") {
    const isOpenInquiry = pageStatus.mode === "open_inquiry";
    return (
      <AuditionContainer embedded={embedded}>
        <section aria-labelledby="audition-title" className="auth-card">
          <h1 id="audition-title">Inquiry Received</h1>
          <p className="notice notice--success" role="status">
            {pageStatus.confirmationMessage ||
              (isOpenInquiry
                ? "Thank you for your interest! Your inquiry has been received. The organization will be in touch with rehearsal details."
                : "Thank you for your interest! Your audition inquiry has been received. The organization will reach out to you with next steps.")}
          </p>
          <a className="button button--secondary" href="/">
            Return to the Organization site
          </a>
        </section>
      </AuditionContainer>
    );
  }

  if (pageStatus.type === "inquiry_error") {
    return (
      <AuditionContainer embedded={embedded}>
        <section aria-labelledby="audition-title" className="auth-card">
          <h1 id="audition-title">Submission Error</h1>
          <p className="notice notice--error" role="alert">
            {pageStatus.message}
          </p>
          <button className="button button--secondary" onClick={onRetry} type="button">
            Try again
          </button>
        </section>
      </AuditionContainer>
    );
  }

  return null;
}

export function PublicAuditionView({
  embedded,
  heading,
}: {
  readonly embedded?: boolean | undefined;
  readonly heading?: string | undefined;
}) {
  const [token] = useState(() => new URLSearchParams(window.location.search).get("token"));
  const [pageStatus, setPageStatus] = useState<PageStatus>({
    type: "loading",
  });
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    if (!token) {
      fetchAuditionSettings()
        .then((settings) => {
          if (cancelled) return;
          const isClosed =
            !settings.enabled ||
            (settings.mode === "audition" &&
              (settings.slots.length === 0 || areAuditionDatesPassed(settings)));

          if (isClosed) {
            setPageStatus({
              type: "closed",
              message:
                settings.mode === "open_inquiry"
                  ? "Join inquiries are not currently open. Please check back later."
                  : "Audition requests are not currently open. Please check back later.",
            });
            return;
          }
          setPageStatus({ settings, type: "ready_form" });
        })
        .catch(() => {
          if (cancelled) return;
          setPageStatus({
            message: "Audition settings could not be loaded. Please try again later.",
            type: "settings_error",
          });
        });
      return () => {
        cancelled = true;
      };
    }

    Promise.all([fetchAuditionDetails(token), fetchAuditionSettings().catch(() => null)])
      .then(([details, settings]) => {
        if (cancelled) return;
        setPageStatus({
          details,
          placementOptionSource: settings?.placementOptionSource ?? "sections",
          sections: settings?.sections ?? [],
          type: "ready_details",
          voiceParts: settings?.voiceParts ?? [],
        });
      })
      .catch(() => {
        if (cancelled) return;
        setPageStatus({ type: "not_found" });
      });
    return () => {
      cancelled = true;
    };
  }, [token, retryCount]);

  function handleInquirySubmit(data: {
    availabilityNotes: string;
    email: string;
    experience: string;
    name: string;
    phone: string;
    requestedSlots: readonly string[];
    voicePart: string;
  }) {
    const settings =
      pageStatus.type === "ready_form" ||
      pageStatus.type === "submitting_inquiry" ||
      pageStatus.type === "inquiry_error"
        ? pageStatus.settings
        : fallbackPublicAuditionSettings;
    setPageStatus({ settings, type: "submitting_inquiry" });
    submitInquiry(
      data.name,
      data.email,
      data.phone,
      data.voicePart,
      data.experience,
      data.availabilityNotes,
      data.requestedSlots,
    )
      .then((id) => {
        setPageStatus({
          confirmationMessage: settings.confirmationMessage,
          id,
          mode: settings.mode,
          type: "inquiry_submitted",
        });
      })
      .catch((caught: unknown) => {
        setPageStatus({
          message:
            caught instanceof AuthApiError
              ? caught.message
              : "Unable to submit inquiry. Please check your information and try again.",
          settings,
          type: "inquiry_error",
        });
      });
  }

  const formSettings =
    pageStatus.type === "ready_form" ||
    pageStatus.type === "submitting_inquiry" ||
    pageStatus.type === "inquiry_error"
      ? pageStatus.settings
      : fallbackPublicAuditionSettings;

  if (
    pageStatus.type === "loading" ||
    pageStatus.type === "not_found" ||
    pageStatus.type === "settings_error" ||
    pageStatus.type === "closed" ||
    pageStatus.type === "inquiry_submitted"
  ) {
    return (
      <PublicAuditionStatusCard
        embedded={embedded}
        onRetry={() => {
          setPageStatus({ type: "loading" });
          setRetryCount((current) => current + 1);
        }}
        pageStatus={pageStatus}
      />
    );
  }

  if (pageStatus.type === "ready_details") {
    return (
      <AuditionContainer embedded={embedded}>
        <section className="auth-card" aria-labelledby="audition-title">
          <h1 id="audition-title">Your Audition</h1>
          <p>
            Welcome, <strong>{pageStatus.details.name}</strong>.
          </p>
          <hr className="my-4" />
          <AuditionDetailView
            details={pageStatus.details}
            placementOptionSource={pageStatus.placementOptionSource}
            sections={pageStatus.sections}
            token={token ?? ""}
            voiceParts={pageStatus.voiceParts}
          />
        </section>
      </AuditionContainer>
    );
  }

  const isOpenInquiry = formSettings.mode === "open_inquiry";

  return (
    <AuditionContainer embedded={embedded}>
      <section
        className={
          isOpenInquiry
            ? "auth-card public-audition-card join-card"
            : "auth-card public-audition-card"
        }
        aria-labelledby="audition-title"
      >
        <InquiryIntroduction heading={heading} isOpenInquiry={isOpenInquiry} />
        {isOpenInquiry ? (
          <RehearsalScheduleCard settings={formSettings} />
        ) : (
          <AuditionEventDetails settings={formSettings} />
        )}
        <AuditionForm
          busy={pageStatus.type === "submitting_inquiry"}
          errorMessage={pageStatus.type === "inquiry_error" ? pageStatus.message : null}
          onSubmit={handleInquirySubmit}
          settings={formSettings}
        />
      </section>
    </AuditionContainer>
  );
}
