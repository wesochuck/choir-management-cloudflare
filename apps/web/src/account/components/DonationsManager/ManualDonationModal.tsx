import type { DonationPublication } from "@choir/contracts";
import {
  donationPaymentMethodSchema,
  donationTributeInputSchema,
  type DonationPaymentMethod,
  type DonationTributeInput,
  type ManualDonationCreateRequest,
} from "@choir/contracts";
import { filterDonorSuggestions, type DonorSuggestion } from "@choir/domain";
import { Autocomplete, Dialog, DialogClose } from "@choir/ui";
import { useMemo, useState, type SyntheticEvent } from "react";

import { datePartInTimeZone, zonedLocalDateTimeToUtc } from "@choir/domain";
import { money } from "./types";

function buildManualDonationPayload(params: {
  readonly amount: string;
  readonly anonymous: boolean;
  readonly currentPublicationId: string | null | undefined;
  readonly donorEmail: string;
  readonly donorName: string;
  readonly paymentMethod: Exclude<DonationPaymentMethod, "stripe">;
  readonly paymentReference: string;
  readonly publicationId: string;
  readonly receivedDate: string;
  readonly recognitionOptIn: boolean;
  readonly sendThankYouEmail: boolean;
  readonly thankYouSent: boolean;
  readonly timezone: string;
  readonly tributeName: string;
  readonly tributeNotifyEmail: string;
  readonly tributeType: DonationTributeInput;
}): { readonly error: string } | { readonly payload: ManualDonationCreateRequest } {
  const amountCents = Math.round(Number(params.amount) * 100);
  if (!Number.isFinite(amountCents) || amountCents <= 0) {
    return { error: "Provide a valid positive donation amount." };
  }
  const trimmedName = params.donorName.trim();
  if (!trimmedName) {
    return { error: "Donor name is required." };
  }
  const trimmedEmail = params.donorEmail.trim();
  const shouldSendEmail = params.sendThankYouEmail && trimmedEmail.length > 0;
  const resolvedPublicationId =
    params.publicationId === "current" ? params.currentPublicationId : params.publicationId || null;
  return {
    payload: {
      publicationId: resolvedPublicationId,
      amountCents,
      anonymous: params.anonymous,
      buyerEmail: trimmedEmail,
      buyerName: trimmedName,
      marketingConsent: false,
      paymentMethod: params.paymentMethod,
      paymentReference: params.paymentReference.trim(),
      receivedAt: params.receivedDate
        ? (zonedLocalDateTimeToUtc(`${params.receivedDate}T12:00`, params.timezone) ?? undefined)
        : undefined,
      recognitionOptIn: !params.anonymous && params.recognitionOptIn,
      sendThankYouEmail: shouldSendEmail,
      thankYouSent: !shouldSendEmail && params.thankYouSent,
      tributeName: params.tributeType !== "none" ? params.tributeName.trim() : "",
      tributeNotifyEmail: params.tributeType !== "none" ? params.tributeNotifyEmail.trim() : "",
      tributeType: params.tributeType,
    },
  };
}

function TributeFields({
  busy,
  onTributeNameChange,
  onTributeNotifyEmailChange,
  tributeName,
  tributeNotifyEmail,
  tributeType,
}: {
  readonly busy: boolean;
  readonly onTributeNameChange: (value: string) => void;
  readonly onTributeNotifyEmailChange: (value: string) => void;
  readonly tributeName: string;
  readonly tributeNotifyEmail: string;
  readonly tributeType: DonationTributeInput;
}) {
  if (tributeType !== "honor" && tributeType !== "memory") return null;
  return (
    <div className="form-grid">
      <div className="field">
        <label htmlFor="manual-donation-tribute-name">Honoree / Memorial name</label>
        <input
          disabled={busy}
          id="manual-donation-tribute-name"
          maxLength={500}
          onChange={(event) => {
            onTributeNameChange(event.target.value);
          }}
          placeholder="Honoree name"
          type="text"
          value={tributeName}
        />
      </div>
      <div className="field">
        <label className="field__label-row" htmlFor="manual-donation-tribute-notify-email">
          <span>Notification email</span>
          <span className="field-help field-help--inline">(Optional)</span>
        </label>
        <input
          disabled={busy}
          id="manual-donation-tribute-notify-email"
          maxLength={320}
          onChange={(event) => {
            onTributeNotifyEmailChange(event.target.value);
          }}
          placeholder="family@example.com"
          type="email"
          value={tributeNotifyEmail}
        />
      </div>
    </div>
  );
}

export function ManualDonationModal({
  busy,
  onClose,
  onSave,
  open,
  suggestions,
  timezone = "UTC",
  publications = [],
  currentPublicationId,
}: {
  readonly publications?: readonly DonationPublication[];
  readonly currentPublicationId?: string | null | undefined;
  readonly timezone?: string;
  readonly busy: boolean;
  readonly onClose: () => void;
  readonly onSave: (donation: ManualDonationCreateRequest) => Promise<void>;
  readonly open: boolean;
  readonly suggestions: readonly DonorSuggestion[];
}) {
  const [publicationId, setPublicationId] = useState("current");
  const [amount, setAmount] = useState("");
  const [donorName, setDonorName] = useState("");
  const [donorEmail, setDonorEmail] = useState("");
  const [paymentMethod, setPaymentMethod] =
    useState<Exclude<DonationPaymentMethod, "stripe">>("check");
  const [paymentReference, setPaymentReference] = useState("");
  const [receivedDate, setReceivedDate] = useState(() => datePartInTimeZone(new Date(), timezone));
  const [prevOpen, setPrevOpen] = useState(open);
  const [prevTimezone, setPrevTimezone] = useState(timezone);
  if (open !== prevOpen || timezone !== prevTimezone) {
    setPrevOpen(open);
    setPrevTimezone(timezone);
    if (open) {
      setReceivedDate(datePartInTimeZone(new Date(), timezone));
    }
  }
  const [tributeType, setTributeType] = useState<DonationTributeInput>("none");
  const [tributeName, setTributeName] = useState("");
  const [tributeNotifyEmail, setTributeNotifyEmail] = useState("");
  const [anonymous, setAnonymous] = useState(false);
  const [recognitionOptIn, setRecognitionOptIn] = useState(false);
  const [sendThankYouEmail, setSendThankYouEmail] = useState(false);
  const [thankYouSent, setThankYouSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filteredSuggestions = useMemo(
    () => filterDonorSuggestions(suggestions, donorName),
    [donorName, suggestions],
  );
  const suggestionById = useMemo(
    () => new Map(filteredSuggestions.map((suggestion) => [suggestion.key, suggestion])),
    [filteredSuggestions],
  );
  const donorOptions = useMemo(
    () => filteredSuggestions.map((suggestion) => ({ id: suggestion.key, label: suggestion.name })),
    [filteredSuggestions],
  );

  function reset(): void {
    setPublicationId("current");
    setAmount("");
    setDonorName("");
    setDonorEmail("");
    setPaymentMethod("check");
    setPaymentReference("");
    setReceivedDate(datePartInTimeZone(new Date(), timezone));
    setTributeType("none");
    setTributeName("");
    setTributeNotifyEmail("");
    setAnonymous(false);
    setRecognitionOptIn(false);
    setSendThankYouEmail(false);
    setThankYouSent(false);
    setError(null);
  }

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    const built = buildManualDonationPayload({
      amount,
      anonymous,
      currentPublicationId,
      donorEmail,
      donorName,
      paymentMethod,
      paymentReference,
      publicationId,
      receivedDate,
      recognitionOptIn,
      sendThankYouEmail,
      thankYouSent,
      timezone,
      tributeName,
      tributeNotifyEmail,
      tributeType,
    });
    if ("error" in built) {
      setError(built.error);
      return;
    }

    try {
      await onSave(built.payload);
      reset();
      onClose();
    } catch (saveError: unknown) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "The manual donation could not be recorded.",
      );
    }
  }

  return (
    <Dialog
      description="Record an offline gift received via check, cash, bank transfer, or other offline method."
      onClose={() => {
        reset();
        onClose();
      }}
      open={open}
      title="Record donation"
    >
      {error ? (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      ) : null}
      <form className="form-stack" onSubmit={(event) => void handleSubmit(event)}>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="manual-donation-amount">Amount (USD)</label>
            <input
              autoFocus
              disabled={busy}
              id="manual-donation-amount"
              min="0.01"
              onChange={(event) => {
                setAmount(event.target.value);
              }}
              placeholder="0.00"
              required
              step="0.01"
              type="number"
              value={amount}
            />
          </div>
          <div className="field">
            <label htmlFor="manual-donation-date">Date received</label>
            <input
              disabled={busy}
              id="manual-donation-date"
              onChange={(event) => {
                setReceivedDate(event.target.value);
              }}
              type="date"
              value={receivedDate}
            />
          </div>
        </div>

        <label className="field">
          Publication
          <select
            value={publicationId}
            onChange={(e) => {
              setPublicationId(e.target.value);
            }}
          >
            <option value="current">Current publication</option>
            <option value="">Unassigned</option>
            {publications.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <div className="field">
          <label htmlFor="manual-donation-donor-name">Donor name</label>
          <Autocomplete
            ariaLabel="Donor name"
            disabled={busy}
            id="manual-donation-donor-name"
            onSelect={(option) => {
              setDonorName(option.label);
              const suggestion = suggestionById.get(option.id);
              if (suggestion?.email) setDonorEmail(suggestion.email);
            }}
            onValueChange={(next) => {
              setDonorName(next);
            }}
            options={donorOptions}
            placeholder="Jane Doe or Acme Foundation"
            renderOption={(option) => {
              const suggestion = suggestionById.get(option.id);
              if (!suggestion) return option.label;
              return (
                <>
                  <span>{suggestion.name}</span>
                  {suggestion.email ? (
                    <span className="autocomplete__option-meta">{suggestion.email}</span>
                  ) : null}
                  {suggestion.sources.includes("donor") ? (
                    <span className="autocomplete__badge">
                      Donor
                      {suggestion.totalDonatedCents !== null
                        ? ` · ${money(suggestion.totalDonatedCents)}`
                        : ""}
                    </span>
                  ) : null}
                  {suggestion.sources.includes("buyer") ? (
                    <span className="autocomplete__badge">Ticket buyer</span>
                  ) : null}
                  {suggestion.sources.includes("member") ? (
                    <span className="autocomplete__badge">Member</span>
                  ) : null}
                </>
              );
            }}
            required
            value={donorName}
          />
        </div>

        <div className="field">
          <label className="field__label-row" htmlFor="manual-donation-donor-email">
            <span>Donor email</span>
            <span className="field-help field-help--inline">(Optional)</span>
          </label>
          <input
            aria-describedby="manual-donation-donor-email-help"
            disabled={busy}
            id="manual-donation-donor-email"
            maxLength={320}
            onChange={(event) => {
              setDonorEmail(event.target.value);
            }}
            placeholder="donor@example.com"
            type="email"
            value={donorEmail}
          />
          <p className="field-help" id="manual-donation-donor-email-help">
            Links to patron giving history.
          </p>
        </div>

        <div className="form-grid">
          <div className="field">
            <label htmlFor="manual-donation-payment-method">Payment method</label>
            <select
              disabled={busy}
              id="manual-donation-payment-method"
              onChange={(event) => {
                const parsed = donationPaymentMethodSchema
                  .exclude(["stripe"])
                  .safeParse(event.target.value);
                if (parsed.success) setPaymentMethod(parsed.data);
              }}
              value={paymentMethod}
            >
              <option value="check">Check</option>
              <option value="cash">Cash</option>
              <option value="bank_transfer">Bank transfer / ACH</option>
              <option value="card_offline">Credit / Debit Card (Offline)</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div className="field">
            <label className="field__label-row" htmlFor="manual-donation-payment-reference">
              <span>Check # / Reference note</span>
              <span className="field-help field-help--inline">(Optional)</span>
            </label>
            <input
              disabled={busy}
              id="manual-donation-payment-reference"
              maxLength={500}
              onChange={(event) => {
                setPaymentReference(event.target.value);
              }}
              placeholder="e.g. Check #1042"
              type="text"
              value={paymentReference}
            />
          </div>
        </div>

        <div className="field">
          <label htmlFor="manual-donation-tribute">Tribute</label>
          <select
            disabled={busy}
            id="manual-donation-tribute"
            onChange={(event) => {
              const parsed = donationTributeInputSchema.safeParse(event.target.value);
              if (parsed.success) setTributeType(parsed.data);
            }}
            value={tributeType}
          >
            <option value="none">None</option>
            <option value="honor">In Honor Of</option>
            <option value="memory">In Memory Of</option>
          </select>
        </div>

        <TributeFields
          busy={busy}
          onTributeNameChange={setTributeName}
          onTributeNotifyEmailChange={setTributeNotifyEmail}
          tributeName={tributeName}
          tributeNotifyEmail={tributeNotifyEmail}
          tributeType={tributeType}
        />

        <label className="choice-field">
          <input
            checked={recognitionOptIn}
            disabled={busy || anonymous}
            onChange={(event) => {
              setRecognitionOptIn(event.target.checked);
            }}
            type="checkbox"
          />
          <span className="choice-field__content">
            List donor name in program recognition (uses date received for program timing)
          </span>
        </label>

        <label className="choice-field">
          <input
            checked={anonymous}
            disabled={busy}
            onChange={(event) => {
              const checked = event.target.checked;
              setAnonymous(checked);
              if (checked) setRecognitionOptIn(false);
            }}
            type="checkbox"
          />
          <span className="choice-field__content">
            Mark as anonymous (hide donor name from public recognition)
          </span>
        </label>

        <label className="choice-field">
          <input
            checked={sendThankYouEmail && donorEmail.trim().length > 0}
            disabled={busy || donorEmail.trim().length === 0}
            onChange={(event) => {
              const checked = event.target.checked;
              setSendThankYouEmail(checked);
              if (checked) setThankYouSent(false);
            }}
            type="checkbox"
          />
          <span className="choice-field__content">
            Send a thank-you email now using the Donation Thank-You template
            {donorEmail.trim().length === 0 ? (
              <small>Enter a donor email address above to enable email delivery.</small>
            ) : null}
          </span>
        </label>

        <label className="choice-field">
          <input
            checked={thankYouSent}
            disabled={busy || (sendThankYouEmail && donorEmail.trim().length > 0)}
            onChange={(event) => {
              const checked = event.target.checked;
              setThankYouSent(checked);
              if (checked) setSendThankYouEmail(false);
            }}
            type="checkbox"
          />
          <span className="choice-field__content">
            Thank-you letter or acknowledgment has already been sent
          </span>
        </label>

        <div className="dialog__actions">
          <button className="button button--primary" disabled={busy} type="submit">
            {busy ? "Recording…" : "Record donation"}
          </button>
          <DialogClose asChild>
            <button className="button button--secondary" disabled={busy} type="button">
              Cancel
            </button>
          </DialogClose>
        </div>
      </form>
    </Dialog>
  );
}
