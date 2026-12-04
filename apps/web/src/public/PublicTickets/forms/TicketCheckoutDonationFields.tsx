import type { PublicCheckoutDonationConfig } from "@choir/contracts";
import { resolveProgramRecognitionWindow } from "@choir/domain";
import { useId, useState } from "react";
import { money } from "../shared";
import { EMPTY_CHECKOUT_DONATION, type CheckoutDonationSelection } from "./checkoutDonationState";

function formatPresetChip(cents: number): string {
  return cents % 100 === 0 ? `$${String(cents / 100)}` : money(cents);
}

function parseCustomDollarCents(raw: string): number {
  const parsed = Math.round(Number(raw) * 100);
  return Number.isFinite(parsed) && parsed >= 100 ? parsed : 0;
}

function CheckoutDonationRecognition({
  config,
  nowMs,
  onChange,
  value,
}: {
  readonly config: PublicCheckoutDonationConfig;
  readonly nowMs: number;
  readonly onChange: (next: CheckoutDonationSelection) => void;
  readonly value: CheckoutDonationSelection;
}) {
  const displayNameId = useId();
  if (value.amountCents < 100) return null;

  const recognitionWindow = resolveProgramRecognitionWindow(config.publication ?? null, nowMs);
  const recognitionLabel =
    recognitionWindow.acceptsImmediateRecognition && config.publication?.name
      ? `List my name in the ${config.publication.name}`
      : "List my name in the next available program";

  return (
    <div className="form-stack">
      <label className="checkbox-row">
        <input
          checked={value.recognitionOptIn}
          onChange={(event) => {
            onChange({ ...value, recognitionOptIn: event.target.checked });
          }}
          type="checkbox"
        />
        <span>{recognitionLabel}</span>
      </label>
      {value.recognitionOptIn ? (
        <div className="field">
          <label htmlFor={displayNameId}>Name as it should appear (optional)</label>
          <input
            id={displayNameId}
            maxLength={200}
            onChange={(event) => {
              onChange({ ...value, recognitionDisplayName: event.target.value });
            }}
            placeholder="Leave blank to use your name on order"
            type="text"
            value={value.recognitionDisplayName}
          />
        </div>
      ) : null}
    </div>
  );
}

export function TicketCheckoutDonationFields({
  config,
  nowMs,
  onChange,
  value,
}: {
  readonly config: PublicCheckoutDonationConfig | undefined;
  readonly nowMs: number;
  readonly onChange: (next: CheckoutDonationSelection) => void;
  readonly value: CheckoutDonationSelection;
}) {
  const customInputId = useId();
  const [mode, setMode] = useState<"none" | "preset" | "custom">("none");
  const [customInput, setCustomInput] = useState("");

  if (!config?.enabled) return null;

  const customTooSmall =
    mode === "custom" && customInput.trim().length > 0 && parseCustomDollarCents(customInput) < 100;

  return (
    <fieldset className="surface-card form-stack checkout-donation-fieldset">
      <legend>{config.heading}</legend>
      {config.description ? <p className="field-help">{config.description}</p> : null}
      <div aria-label="Optional donation amount" className="flex flex-wrap gap-2" role="group">
        <button
          aria-pressed={mode === "none"}
          className={`button button--control-height ${mode === "none" ? "button--primary" : "button--secondary"}`}
          onClick={() => {
            setMode("none");
            setCustomInput("");
            onChange(EMPTY_CHECKOUT_DONATION);
          }}
          type="button"
        >
          No thanks
        </button>
        {config.suggestedAmountsCents.map((cents) => {
          const active = mode === "preset" && value.amountCents === cents;
          return (
            <button
              aria-pressed={active}
              className={`button button--control-height ${active ? "button--primary" : "button--secondary"}`}
              key={cents}
              onClick={() => {
                setMode("preset");
                setCustomInput("");
                onChange({ ...value, amountCents: cents });
              }}
              type="button"
            >
              +{formatPresetChip(cents)}
            </button>
          );
        })}
        <button
          aria-pressed={mode === "custom"}
          className={`button button--control-height ${mode === "custom" ? "button--primary" : "button--secondary"}`}
          onClick={() => {
            setMode("custom");
            onChange({ ...value, amountCents: parseCustomDollarCents(customInput) });
          }}
          type="button"
        >
          Custom
        </button>
      </div>
      {mode === "custom" ? (
        <div className="field">
          <label htmlFor={customInputId}>Custom donation amount (USD)</label>
          <input
            aria-invalid={customTooSmall}
            id={customInputId}
            inputMode="decimal"
            min="1"
            onChange={(event) => {
              const raw = event.target.value;
              setCustomInput(raw);
              onChange({ ...value, amountCents: parseCustomDollarCents(raw) });
            }}
            placeholder="15.00"
            step="0.01"
            type="number"
            value={customInput}
          />
          {customTooSmall ? (
            <p className="notice notice--error" role="alert">
              Donations must be at least $1.00.
            </p>
          ) : null}
        </div>
      ) : null}
      <CheckoutDonationRecognition
        config={config}
        nowMs={nowMs}
        onChange={onChange}
        value={value}
      />
    </fieldset>
  );
}
