import { useImagePaste } from "../shared/useImagePaste";
import type { CheckoutRecoveryChoices } from "@choir/contracts";
import { AuthApiError } from "../api/client";
import { PublicationNotice } from "./PublicationNotice";
import type {
  DonationSettings,
  DonationTributeInput,
  TransactionFeeSettings,
} from "@choir/contracts";
import {
  formatTimezoneName,
  isProgramAcceptingAds,
  resolveProgramRecognitionWindow,
  rsvpDeadlineFromDate,
  transactionProcessingFeeCents,
} from "@choir/domain";
import { useEffect, useRef, useState, type SyntheticEvent } from "react";

import {
  checkoutPublicDonation,
  getPublicDonationSettings,
  getPublicTransactionFeeSettings,
  uploadPublicSponsorArtwork,
} from "../api/public";
import { shouldStartNewDonationCheckoutAttempt } from "./checkoutAttempt";
import { formatDonationMoney } from "./donationFormat";
import { PublicCopy } from "./PublicCopy";

const DEFAULT_SETTINGS: DonationSettings = {
  buttonText: "Support our Music",
  description:
    "Your contribution helps us keep the music playing and supports our mission in the community.",
  levels: [
    { amountCents: 2_500, benefit: "Mention in program", id: "level-1", label: "Friend" },
    { amountCents: 5_000, benefit: "Mention in program", id: "level-2", label: "Supporter" },
    { amountCents: 10_000, benefit: "Priority seating", id: "level-3", label: "Patron" },
    {
      amountCents: 25_000,
      benefit: "Invitation to VIP reception",
      id: "level-4",
      label: "Benefactor",
    },
  ],
  thankYouMessage:
    "Your support helps us continue our programs and share our music with the community.",
};

const DEFAULT_TRANSACTION_FEE_SETTINGS: TransactionFeeSettings = {
  fixedCents: 30,
  passFeeToDonor: false,
  percentage: 2.9,
};

const QUICK_AMOUNT_CENTS = [2_500, 5_000, 10_000, 25_000] as const;

const TRIBUTE_OPTIONS: readonly {
  readonly label: string;
  readonly value: DonationTributeInput;
}[] = [
  { label: "No tribute", value: "none" },
  { label: "In honor of", value: "honor" },
  { label: "In memory of", value: "memory" },
];

// eslint-disable-next-line complexity -- PublicDonationView coordinates donation levels, custom amount, tribute options, fees, and checkout.
export function PublicDonationView({
  heading,
  recovery,
}: {
  readonly heading?: string | undefined;
  readonly recovery?: CheckoutRecoveryChoices | undefined;
}) {
  const [settings, setSettings] = useState<DonationSettings>(DEFAULT_SETTINGS);
  const [transactionFeeSettings, setTransactionFeeSettings] = useState<TransactionFeeSettings>(
    DEFAULT_TRANSACTION_FEE_SETTINGS,
  );
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [buyerName, setBuyerName] = useState("");
  const [buyerEmail, setBuyerEmail] = useState(recovery?.email ?? "");
  const [confirmEmail, setConfirmEmail] = useState(recovery?.email ?? "");
  const [selectedLevelId, setSelectedLevelId] = useState("level-1");
  const [amountCents, setAmountCents] = useState(DEFAULT_SETTINGS.levels[0]?.amountCents ?? 2_500);
  const [customAmount, setCustomAmount] = useState("");
  const [useCustom, setUseCustom] = useState(false);
  const [customChipMode, setCustomChipMode] = useState(false);
  const customAmountInputRef = useRef<HTMLInputElement | null>(null);
  const [sponsorName, setSponsorName] = useState("");
  const [uploadedArtwork, setUploadedArtwork] = useState<{
    readonly fileId: string;
    readonly fileName: string;
    readonly sizeBytes: number;
  } | null>(null);
  const [artworkUploading, setArtworkUploading] = useState(false);
  const [artworkError, setArtworkError] = useState<string | null>(null);
  const [tributeType, setTributeType] = useState<DonationTributeInput>("none");
  const [tributeName, setTributeName] = useState("");
  const [tributeNotifyEmail, setTributeNotifyEmail] = useState("");
  const [recognitionOptIn, setRecognitionOptIn] = useState(false);
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const imagePaste = useImagePaste(busy || artworkUploading);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [checkoutRequestId, setCheckoutRequestId] = useState(() => crypto.randomUUID());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 30_000);
    return () => {
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([
      getPublicDonationSettings(controller.signal),
      getPublicTransactionFeeSettings(controller.signal),
    ])
      .then(([loaded, feeSettings]) => {
        const levels = [...loaded.levels].sort((a, b) => a.amountCents - b.amountCents);
        const adsOpen = isProgramAcceptingAds(loaded.publication, Date.now());
        const visible = levels.filter((level) => !level.includesProgramAd || adsOpen);
        setSettings({ ...loaded, levels });
        setTransactionFeeSettings(feeSettings);
        const restoredLevel = recovery?.levelId
          ? visible.find((level) => level.id === recovery.levelId)
          : null;
        if (recovery) {
          if (restoredLevel) {
            setSelectedLevelId(restoredLevel.id);
            setAmountCents(restoredLevel.amountCents);
          } else {
            setSelectedLevelId("custom");
            setUseCustom(true);
            setAmountCents(recovery.amountCents ?? 0);
            setCustomAmount(((recovery.amountCents ?? 0) / 100).toFixed(2));
          }
          return;
        }
        const first = visible[0];
        if (first) {
          setSelectedLevelId(first.id);
          setAmountCents(first.amountCents);
        } else {
          setSelectedLevelId("custom");
          setUseCustom(true);
          setAmountCents(0);
          setCustomAmount("");
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setLoadError("Donation options could not be loaded. Please try again later.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setSettingsLoading(false);
      });
    return () => {
      controller.abort();
    };
  }, [recovery]);

  const acceptsAds = isProgramAcceptingAds(settings.publication, now);
  const visibleLevels = settings.levels.filter((level) => !level.includesProgramAd || acceptsAds);
  const selectedLevel = !useCustom
    ? visibleLevels.find((level) => level.id === selectedLevelId)
    : undefined;
  const isAdLevel = Boolean(selectedLevel?.includesProgramAd && acceptsAds);
  const isRecognitionEligible = useCustom || selectedLevel?.eligibleForProgramRecognition !== false;
  const recognitionWindow = resolveProgramRecognitionWindow(settings.publication, now);
  const anonymous = !(isRecognitionEligible && recognitionOptIn);
  const recoveryChanged =
    recovery &&
    !settingsLoading &&
    (recovery.levelId
      ? !visibleLevels.some(
          (level) => level.id === recovery.levelId && level.amountCents === recovery.amountCents,
        )
      : false);

  function selectLevel(levelId: string, cents: number): void {
    setSelectedLevelId(levelId);
    setUseCustom(false);
    setCustomChipMode(false);
    setAmountCents(cents);
    const targetLevel = settings.levels.find((l) => l.id === levelId);
    if (!targetLevel?.includesProgramAd) {
      setUploadedArtwork(null);
      setArtworkError(null);
    }
  }

  function selectQuickAmount(cents: number): void {
    setSelectedLevelId("custom");
    setUseCustom(true);
    setCustomChipMode(false);
    setAmountCents(cents);
    setCustomAmount((cents / 100).toFixed(2));
    setUploadedArtwork(null);
    setArtworkError(null);
  }

  function selectOtherAmount(): void {
    setSelectedLevelId("custom");
    setUseCustom(true);
    setCustomChipMode(true);
    setUploadedArtwork(null);
    setArtworkError(null);
    customAmountInputRef.current?.focus();
    customAmountInputRef.current?.select();
  }

  const feeCents = transactionFeeSettings.passFeeToDonor
    ? transactionProcessingFeeCents(amountCents, transactionFeeSettings)
    : 0;
  const totalCents = amountCents + feeCents;
  const hasPresetLevels = visibleLevels.length > 0;
  const submitLabel = busy
    ? "Completing donation…"
    : amountCents >= 100
      ? `Donate ${formatDonationMoney(totalCents)}`
      : "Complete donation";

  function handleCustomChange(value: string) {
    setCustomAmount(value);
    setUseCustom(true);
    setUploadedArtwork(null);
    setArtworkError(null);
    const normalized = value
      .trim()
      .replace(/^\$\s*/, "")
      .replaceAll(",", "");
    if (/^\d+(?:\.\d{0,2})?$/.test(normalized)) {
      const parsed = Number(normalized);
      if (Number.isFinite(parsed) && parsed > 0) {
        const nextCents = Math.round(parsed * 100);
        setAmountCents(nextCents);
        setCustomChipMode(!QUICK_AMOUNT_CENTS.some((chipCents) => chipCents === nextCents));
        return;
      }
    }
    setAmountCents(0);
    setCustomChipMode(value.trim() !== "");
  }

  async function handleArtworkFileSelected(file: File): Promise<void> {
    if (!selectedLevel?.id) return;
    if (file.size > 20 * 1024 * 1024) {
      setArtworkError("Artwork file must be at most 20 MB.");
      return;
    }
    const lowerType = file.type.toLowerCase();
    if (
      lowerType !== "application/pdf" &&
      lowerType !== "image/png" &&
      lowerType !== "image/jpeg" &&
      lowerType !== "image/jpg"
    ) {
      setArtworkError("Artwork must be a PDF, PNG, or JPEG file.");
      return;
    }
    setArtworkError(null);
    setArtworkUploading(true);
    try {
      const uploaded = await uploadPublicSponsorArtwork(file, selectedLevel.id, checkoutRequestId);
      setUploadedArtwork({
        fileId: uploaded.fileId,
        fileName: uploaded.fileName,
        sizeBytes: uploaded.sizeBytes,
      });
    } catch (err: unknown) {
      setArtworkError(
        err instanceof Error
          ? err.message
          : "The artwork file could not be uploaded. Please try again or send later.",
      );
      setUploadedArtwork(null);
    } finally {
      setArtworkUploading(false);
    }
  }

  function validateDonationInput(): string | null {
    if (buyerEmail.trim().toLowerCase() !== confirmEmail.trim().toLowerCase()) {
      return "Email addresses must match.";
    }
    if (amountCents < 100) {
      return "The minimum donation is $1.00.";
    }
    if (!useCustom && !selectedLevel) {
      return "The selected donation level is no longer available. Please choose another option.";
    }
    return null;
  }

  async function submit(formEvent: SyntheticEvent<HTMLFormElement>) {
    formEvent.preventDefault();
    const validationError = validateDonationInput();
    if (validationError) {
      setError(validationError);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await checkoutPublicDonation({
        ...checkoutPublication(settings),
        amountCents,
        anonymous,
        artworkFileId: isAdLevel ? (uploadedArtwork?.fileId ?? null) : null,
        buyerEmail: buyerEmail.trim(),
        buyerName: buyerName.trim(),
        checkoutRequestId,
        levelId: selectedLevel?.id ?? null,
        marketingConsent,
        recognitionOptIn: isRecognitionEligible ? recognitionOptIn : false,
        sponsorName: isAdLevel ? sponsorName.trim() || buyerName.trim() : undefined,
        tributeName: tributeType === "none" ? "" : tributeName,
        tributeNotifyEmail: tributeType === "none" ? "" : tributeNotifyEmail,
        tributeType,
      });
      window.location.assign(result.url || "/donate/success");
    } catch (failure: unknown) {
      if (shouldStartNewDonationCheckoutAttempt(failure)) {
        setCheckoutRequestId(crypto.randomUUID());
        setUploadedArtwork(null);
      }
      await refreshPublicationAfterError(failure, setSettings);
      setError(donationFailureMessage(failure));
      setBusy(false);
    }
  }

  return (
    <section className="public-section public-donation-section">
      <h1>{heading ?? settings.buttonText}</h1>
      <PublicCopy text={settings.description} />
      <PublicationNotice
        publication={settings.publication}
        artwork={isAdLevel}
        anonymous={anonymous}
        recognitionOptIn={isRecognitionEligible ? recognitionOptIn : false}
      />
      {settingsLoading ? <p className="notice notice--info">Loading donation options…</p> : null}
      {loadError ? (
        <p className="notice notice--error" role="alert">
          {loadError}
        </p>
      ) : null}
      {recoveryChanged ? (
        <p className="notice notice--info" role="status">
          Donation options have changed since your earlier checkout. Review the current amount,
          benefits, and publication terms before continuing.
        </p>
      ) : null}
      <form className="public-donation-form" onSubmit={(formEvent) => void submit(formEvent)}>
        {error ? (
          <p className="notice notice--error" id="donation-form-error" role="alert">
            {error}
          </p>
        ) : null}

        <div className="public-donation-body">
          <div className="public-donation-main">
            <fieldset
              aria-labelledby="donation-gift-heading"
              className="field public-donation-card public-donation-level-fieldset"
            >
              <div className="public-donation-card__header">
                <h2 id="donation-gift-heading">
                  {hasPresetLevels ? "Select a donation level" : "Gift amount"}
                </h2>
                <span className="public-donation-card__meta">One-time contribution</span>
              </div>
              {hasPresetLevels ? (
                <div className="donation-level-grid">
                  {visibleLevels.map((level) => (
                    <button
                      className={`donation-level-option ${!useCustom && selectedLevelId === level.id ? "is-selected" : ""}`}
                      disabled={busy}
                      key={level.id}
                      onClick={() => {
                        selectLevel(level.id, level.amountCents);
                      }}
                      type="button"
                    >
                      <span>
                        <strong>{level.label}</strong>
                        {level.benefit ? <small>{level.benefit}</small> : null}
                      </span>
                      <strong className="donation-level-amount">
                        {formatDonationMoney(level.amountCents)}
                      </strong>
                    </button>
                  ))}
                  <button
                    className={`donation-level-option ${useCustom ? "is-selected" : ""}`}
                    disabled={busy}
                    onClick={() => {
                      setUseCustom(true);
                      setSelectedLevelId("custom");
                      setAmountCents(0);
                      setCustomAmount("");
                      setUploadedArtwork(null);
                      setArtworkError(null);
                    }}
                    type="button"
                  >
                    <strong>Custom amount</strong>
                  </button>
                </div>
              ) : (
                <div
                  aria-label="Suggested donation amounts"
                  className="public-donation-quick-amounts"
                  role="group"
                >
                  {QUICK_AMOUNT_CENTS.map((chipCents) => {
                    const selected = !customChipMode && amountCents === chipCents;
                    return (
                      <button
                        aria-pressed={selected}
                        className={`public-donation-amount-chip ${selected ? "is-selected" : ""}`}
                        disabled={busy}
                        key={chipCents}
                        onClick={() => {
                          selectQuickAmount(chipCents);
                        }}
                        type="button"
                      >
                        {formatDonationMoney(chipCents).replace(/\.00$/, "")}
                      </button>
                    );
                  })}
                  <button
                    aria-pressed={customChipMode}
                    className={`public-donation-amount-chip ${customChipMode ? "is-selected" : ""}`}
                    disabled={busy}
                    onClick={selectOtherAmount}
                    type="button"
                  >
                    Other
                  </button>
                </div>
              )}
              {useCustom || !hasPresetLevels ? (
                <div className="public-donation-custom-field">
                  <label className="sr-only" htmlFor="donation-custom-amount">
                    Custom amount
                  </label>
                  <div className="public-donation-currency-input">
                    <span aria-hidden="true" className="public-donation-currency-prefix">
                      $
                    </span>
                    <input
                      aria-describedby={error ? "donation-form-error" : "donation-amount-hint"}
                      aria-invalid={Boolean(error && amountCents < 100)}
                      disabled={busy}
                      id="donation-custom-amount"
                      inputMode="decimal"
                      maxLength={10}
                      min="0"
                      onChange={(e) => {
                        handleCustomChange(e.target.value);
                      }}
                      placeholder="0.00"
                      ref={customAmountInputRef}
                      step="0.01"
                      type="text"
                      value={customAmount}
                    />
                    <span aria-hidden="true" className="public-donation-currency-suffix">
                      USD
                    </span>
                  </div>
                  <p className="public-donation-amount-hint" id="donation-amount-hint">
                    Minimum donation $1.00
                  </p>
                </div>
              ) : null}
            </fieldset>

            {isAdLevel && selectedLevel ? (
              <fieldset
                aria-labelledby="donation-sponsor-heading"
                className="field public-donation-card public-donation-sponsor-fieldset"
                id="sponsor-section"
              >
                <div className="public-donation-card__header">
                  <h2 id="donation-sponsor-heading">Program advertisement</h2>
                </div>
                {selectedLevel.artworkInstructions ? (
                  <div className="public-donation-artwork-instructions notice notice--info">
                    <p className="public-donation-artwork-instructions-title">
                      Artwork specifications:
                    </p>
                    <p>{selectedLevel.artworkInstructions}</p>
                  </div>
                ) : null}
                <label className="field">
                  Sponsor or business name
                  <input
                    maxLength={200}
                    onChange={(e) => {
                      setSponsorName(e.target.value);
                    }}
                    placeholder="Defaults to donor name if blank"
                    value={sponsorName}
                  />
                </label>
                <div className="public-donation-artwork-field">
                  <span className="field-label">Print-ready ad artwork</span>
                  {uploadedArtwork ? (
                    <div className="public-donation-file-chip">
                      <div className="public-donation-file-chip__details">
                        <strong className="public-donation-file-chip__name">
                          {uploadedArtwork.fileName}
                        </strong>
                        <span className="public-donation-file-chip__size">
                          {Math.round(uploadedArtwork.sizeBytes / 1024)} KB
                        </span>
                      </div>
                      <div className="public-donation-file-chip__actions">
                        <label className="button button--secondary button--small public-donation-file-replace-btn">
                          Replace
                          <input
                            {...imagePaste.inputProps}
                            accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
                            className="sr-only"
                            disabled={busy || artworkUploading}
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = "";
                              if (file) void handleArtworkFileSelected(file);
                            }}
                            type="file"
                          />
                        </label>
                        <button
                          className="button button--subtle button--small"
                          disabled={busy || artworkUploading}
                          onClick={() => {
                            setUploadedArtwork(null);
                            setArtworkError(null);
                          }}
                          type="button"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="public-donation-artwork-picker">
                      <label className="public-donation-artwork-dropzone">
                        <input
                          {...imagePaste.inputProps}
                          accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
                          className="sr-only"
                          disabled={busy || artworkUploading}
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = "";
                            if (file) void handleArtworkFileSelected(file);
                          }}
                          type="file"
                        />
                        <span className="public-donation-artwork-dropzone__prompt">
                          {artworkUploading ? (
                            <span>Uploading artwork…</span>
                          ) : (
                            <>
                              <strong>Choose an artwork file</strong> or drag and drop
                              <small>PDF, PNG, or JPG up to 20 MB</small>
                            </>
                          )}
                        </span>
                      </label>
                      <p className="public-donation-artwork-later-hint">
                        <em>Optional:</em> Don’t have artwork ready? You can complete checkout now
                        and submit your artwork later using the link in your receipt.
                      </p>
                    </div>
                  )}
                  {imagePaste.button}
                  {artworkError ? (
                    <p className="notice notice--error" role="alert">
                      {artworkError}
                    </p>
                  ) : null}
                </div>
              </fieldset>
            ) : null}

            <fieldset
              aria-labelledby="donation-tribute-heading"
              className="field public-donation-card public-donation-tribute-fieldset"
            >
              <div className="public-donation-card__header">
                <h2 id="donation-tribute-heading">Tribute (optional)</h2>
              </div>
              <div
                aria-label="Tribute (optional)"
                className="donation-tribute-options"
                role="radiogroup"
              >
                {TRIBUTE_OPTIONS.map((option) => (
                  <label
                    className={`donation-tribute-option ${tributeType === option.value ? "is-selected" : ""}`}
                    key={option.value}
                  >
                    <input
                      checked={tributeType === option.value}
                      name="tributeType"
                      onChange={() => {
                        setTributeType(option.value);
                      }}
                      type="radio"
                      value={option.value}
                    />
                    <span>{option.label}</span>
                  </label>
                ))}
              </div>
              {tributeType === "honor" || tributeType === "memory" ? (
                <div className="public-donation-tribute-fields">
                  <label className="field">
                    {tributeType === "honor" ? "Honoree name" : "Person to memorialize"}
                    <input
                      maxLength={500}
                      onChange={(e) => {
                        setTributeName(e.target.value);
                      }}
                      required
                      value={tributeName}
                    />
                  </label>
                  <label className="field">
                    Notification email (optional)
                    <input
                      maxLength={320}
                      onChange={(e) => {
                        setTributeNotifyEmail(e.target.value);
                      }}
                      type="email"
                      value={tributeNotifyEmail}
                    />
                  </label>
                </div>
              ) : null}
            </fieldset>

            <fieldset
              aria-labelledby="donation-info-heading"
              className="field public-donation-card public-donation-info-fieldset"
            >
              <div className="public-donation-card__header">
                <h2 id="donation-info-heading">Your information</h2>
              </div>
              <div className="public-donation-contact-grid">
                <label className="field public-donation-contact-name">
                  Name
                  <input
                    aria-describedby={error ? "donation-form-error" : undefined}
                    maxLength={200}
                    onChange={(e) => {
                      setBuyerName(e.target.value);
                    }}
                    placeholder="Jordan Taylor"
                    required
                    value={buyerName}
                  />
                </label>
                <label className="field">
                  Email
                  <input
                    aria-describedby={error ? "donation-form-error" : undefined}
                    onChange={(e) => {
                      setBuyerEmail(e.target.value);
                    }}
                    placeholder="you@example.com"
                    required
                    type="email"
                    value={buyerEmail}
                  />
                </label>
                <label className="field">
                  Confirm email
                  <input
                    aria-describedby={error ? "donation-form-error" : undefined}
                    aria-invalid={Boolean(error?.toLowerCase().includes("email"))}
                    onChange={(e) => {
                      setConfirmEmail(e.target.value);
                    }}
                    placeholder="you@example.com"
                    required
                    type="email"
                    value={confirmEmail}
                  />
                </label>
              </div>
            </fieldset>

            <fieldset
              aria-labelledby="donation-preferences-heading"
              className="field public-donation-card public-donation-preferences-fieldset"
            >
              <div className="public-donation-card__header">
                <h2 id="donation-preferences-heading">Recognition &amp; updates</h2>
              </div>
              <div className="public-donation-preferences-list">
                {isRecognitionEligible ? (
                  <label className="choice-field choice-field--large public-donation-checkbox-label">
                    <input
                      checked={recognitionOptIn}
                      onChange={(e) => {
                        setRecognitionOptIn(e.target.checked);
                      }}
                      type="checkbox"
                    />
                    <span className="choice-field__content">
                      <strong>
                        {recognitionWindow.status === "open_before_cutoff" &&
                        recognitionWindow.publication
                          ? `List my name in the ${recognitionWindow.publication.name}`
                          : "List my name in the next available program"}
                      </strong>
                      <small>
                        {recognitionOptIn
                          ? `Listed as: ${buyerName.trim() || "Your name"}`
                          : (recognitionHelperCopy(recognitionWindow) ??
                            "Unchecked gifts remain anonymous in printed programs.")}
                      </small>
                    </span>
                  </label>
                ) : null}
                <label className="choice-field choice-field--large public-donation-checkbox-label">
                  <input
                    checked={marketingConsent}
                    onChange={(e) => {
                      setMarketingConsent(e.target.checked);
                    }}
                    type="checkbox"
                  />
                  <span className="choice-field__content">
                    I would like to receive updates about future events and programs
                  </span>
                </label>
              </div>
            </fieldset>
          </div>

          <aside aria-label="Donation summary" className="public-donation-summary">
            <div className="public-donation-summary-card">
              <h3>Donation summary</h3>
              <PublicationNotice
                publication={settings.publication}
                artwork={isAdLevel}
                anonymous={anonymous}
              />
              <div className="public-donation-summary-rows">
                <div className="public-donation-summary-row">
                  <span>{selectedLevel ? `Donation (${selectedLevel.label})` : "Donation"}</span>
                  <strong>{formatDonationMoney(amountCents)}</strong>
                </div>
                {isAdLevel ? (
                  <div className="public-donation-summary-row">
                    <span>Program ad</span>
                    <span>{uploadedArtwork ? "Artwork attached" : "Send artwork later"}</span>
                  </div>
                ) : null}
                <div className="public-donation-summary-row">
                  <span>Processing fee</span>
                  <span className="public-donation-summary-fee">
                    {transactionFeeSettings.passFeeToDonor
                      ? formatDonationMoney(feeCents)
                      : "Covered by the Organization"}
                  </span>
                </div>
                <hr className="public-donation-summary-divider" />
                <div className="public-donation-summary-row public-donation-summary-total">
                  <strong>Total</strong>
                  <strong>{formatDonationMoney(totalCents)}</strong>
                </div>
              </div>
              <div className="public-donation-summary-actions">
                <button
                  className="button button--primary public-donation-submit"
                  disabled={busy}
                  type="submit"
                >
                  {submitLabel}
                </button>
                <p className="public-donation-summary-trust">
                  <svg
                    aria-hidden="true"
                    fill="none"
                    height="14"
                    stroke="currentColor"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="2"
                    viewBox="0 0 24 24"
                    width="14"
                  >
                    <rect height="11" rx="2" ry="2" width="18" x="3" y="11" />
                    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                  </svg>
                  <span>Secure checkout · Receipt sent by email</span>
                </p>
              </div>
            </div>
          </aside>
        </div>
      </form>
    </section>
  );
}

async function refreshPublicationAfterError(
  failure: unknown,
  update: (settings: DonationSettings) => void,
) {
  if (
    !(failure instanceof AuthApiError) ||
    (failure.code !== "publication_changed" && failure.code !== "program_ads_closed")
  )
    return;
  const updated = await getPublicDonationSettings().catch(() => null);
  if (updated) update(updated);
}
function donationFailureMessage(failure: unknown) {
  if (failure instanceof AuthApiError && failure.code === "publication_changed")
    return "Publication details changed. Review the updated deadlines and complete your donation again.";
  if (failure instanceof AuthApiError && failure.code === "program_ads_closed")
    return "Program advertisements are no longer open for this program. Choose another giving level to continue.";
  return failure instanceof Error ? failure.message : "The donation could not be completed.";
}

function recognitionHelperCopy(
  window: ReturnType<typeof resolveProgramRecognitionWindow>,
): string | null {
  if (window.status === "after_cutoff" || window.status === "closed") {
    return window.publication
      ? `The ${window.publication.name} cutoff has passed. We’ll hold your name for the next program.`
      : "We’ll hold your name for the next available program.";
  }
  if (window.status === "no_program") {
    return "Unchecked gifts remain anonymous in printed programs.";
  }
  if (window.publication?.recognitionDate) {
    const deadlineAt = rsvpDeadlineFromDate(
      window.publication.recognitionDate,
      window.publication.timezone,
    )?.deadlineAt;
    const tzName = formatTimezoneName(
      window.publication.timezone,
      deadlineAt ?? window.publication.recognitionDate,
    );
    return `Complete your donation by ${window.publication.recognitionDate} at 11:59 p.m. (${tzName}).`;
  }
  return null;
}

function checkoutPublication(settings: DonationSettings) {
  return {
    publicationId: settings.publication?.id ?? null,
    publicationRevision: settings.publication?.revision ?? null,
  };
}
