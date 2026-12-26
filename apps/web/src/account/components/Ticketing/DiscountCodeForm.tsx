import type { OrganizationEvent, TicketBundle } from "@choir/contracts";
import { Dialog, DialogClose, NumberInput } from "@choir/ui";
import { useState, type Dispatch, type SetStateAction, type SyntheticEvent } from "react";

import type { DiscountDraft } from "./shared";

function getEligibleItem(draft: DiscountDraft): string {
  if (draft.eventId) return "event:" + draft.eventId;
  if (draft.bundleId) return "bundle:" + draft.bundleId;
  return "";
}

function toInitialRawValue(draft: DiscountDraft): string {
  if (!draft.discountValue) return "";
  if (draft.discountType === "fixed") {
    const cents = Number(draft.discountValue);
    return Number.isFinite(cents) ? (cents / 100).toFixed(2) : "";
  }
  return draft.discountValue;
}

function parseDiscountRawValue(
  discountType: DiscountDraft["discountType"],
  rawValue: string,
): { readonly draftValue: string; readonly validForSubmit: boolean } {
  const trimmed = rawValue.trim();
  if (!trimmed) {
    return { draftValue: "", validForSubmit: false };
  }
  const numeric = Number(trimmed);
  if (!Number.isFinite(numeric)) {
    return { draftValue: "", validForSubmit: false };
  }
  if (discountType === "percentage") {
    const valid = /^\d+$/.test(trimmed) && numeric >= 1 && numeric <= 100;
    return { draftValue: valid ? trimmed : "", validForSubmit: valid };
  }
  const matchesPartial = /^\d+(?:\.\d{0,2})?$/.test(trimmed) && numeric >= 0;
  const matchesComplete = /^\d+(?:\.\d{1,2})?$/.test(trimmed) && numeric >= 0;
  return {
    draftValue: matchesPartial ? String(Math.round(numeric * 100)) : "",
    validForSubmit: matchesComplete,
  };
}

function DiscountCodeFormFields({
  bundles,
  busy,
  discountDraft,
  discountError,
  editingDiscountCodeId,
  saveDiscountCode,
  setDiscountDraft,
  ticketEvents,
}: {
  readonly bundles: readonly TicketBundle[];
  readonly busy: boolean;
  readonly discountDraft: DiscountDraft;
  readonly discountError?: string | null | undefined;
  readonly editingDiscountCodeId: string | null;
  readonly saveDiscountCode: (event: SyntheticEvent<HTMLFormElement>) => Promise<void>;
  readonly setDiscountDraft: Dispatch<SetStateAction<DiscountDraft>>;
  readonly ticketEvents: readonly OrganizationEvent[];
}) {
  const [rawValue, setRawValue] = useState<string>(() => toInitialRawValue(discountDraft));
  const eligibleItem = getEligibleItem(discountDraft);
  const parsedValue = parseDiscountRawValue(discountDraft.discountType, rawValue);
  const canSubmit =
    !busy && Boolean(discountDraft.eventId ?? discountDraft.bundleId) && parsedValue.validForSubmit;

  return (
    <>
      {discountError ? (
        <p className="notice notice--error" role="alert">
          {discountError}
        </p>
      ) : null}
      <form
        className="form-stack"
        onSubmit={(event) => {
          if (!parsedValue.validForSubmit) {
            event.preventDefault();
            return;
          }
          void saveDiscountCode(event);
        }}
      >
        <div className="field">
          <label htmlFor="discount-code">Code</label>
          <input
            id="discount-code"
            required
            maxLength={64}
            value={discountDraft.code}
            onChange={(event) => {
              setDiscountDraft((current) => ({ ...current, code: event.target.value }));
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="discount-eligible-item">Eligible item</label>
          <select
            id="discount-eligible-item"
            required
            value={eligibleItem}
            onChange={(event) => {
              const [kind, id] = event.target.value.split(":");
              setDiscountDraft((current) => ({
                ...current,
                bundleId: kind === "bundle" ? (id ?? null) : null,
                eventId: kind === "event" ? (id ?? null) : null,
              }));
            }}
          >
            <option value="">Choose a performance or bundle</option>
            <optgroup label="Performances">
              {ticketEvents.map((event) => (
                <option key={event.id} value={"event:" + event.id}>
                  {event.title}
                </option>
              ))}
            </optgroup>
            <optgroup label="Ticket bundles">
              {bundles.map((bundle) => (
                <option key={bundle.id} value={"bundle:" + bundle.id}>
                  {bundle.title}
                </option>
              ))}
            </optgroup>
          </select>
        </div>
        <fieldset className="fieldset-container">
          <legend>Discount amount</legend>
          <div className="form-grid form-grid--two">
            <div className="field">
              <label htmlFor="discount-type">Discount type</label>
              <select
                id="discount-type"
                value={discountDraft.discountType}
                onChange={(event) => {
                  const type = event.target.value === "fixed" ? "fixed" : "percentage";
                  setRawValue("");
                  setDiscountDraft((current) => ({
                    ...current,
                    discountType: type,
                    discountValue: "",
                  }));
                }}
              >
                <option value="percentage">Percentage</option>
                <option value="fixed">Fixed amount per unit</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="discount-value">
                {discountDraft.discountType === "percentage"
                  ? "Percentage (1–100)"
                  : "Amount per unit (USD)"}
              </label>
              <NumberInput
                id="discount-value"
                required
                min={discountDraft.discountType === "percentage" ? 1 : 0}
                max={discountDraft.discountType === "percentage" ? 100 : undefined}
                step={discountDraft.discountType === "percentage" ? 1 : 0.01}
                value={rawValue}
                onChange={(event) => {
                  const nextRaw = event.target.value;
                  setRawValue(nextRaw);
                  const nextParsed = parseDiscountRawValue(discountDraft.discountType, nextRaw);
                  setDiscountDraft((current) => ({
                    ...current,
                    discountValue: nextParsed.draftValue,
                  }));
                }}
              />
            </div>
          </div>
        </fieldset>
        <div className="field">
          <label className="field__label-row" htmlFor="discount-redemption-limit">
            <span>Redemption limit</span>{" "}
            <span className="field-help field-help--inline">(blank is unlimited)</span>
          </label>
          <input
            id="discount-redemption-limit"
            min="1"
            step="1"
            type="number"
            value={discountDraft.redemptionLimit}
            onChange={(event) => {
              setDiscountDraft((current) => ({
                ...current,
                redemptionLimit: event.target.value,
              }));
            }}
          />
        </div>
        {editingDiscountCodeId ? null : (
          <label>
            <input
              checked={discountDraft.active}
              type="checkbox"
              onChange={(event) => {
                setDiscountDraft((current) => ({
                  ...current,
                  active: event.target.checked,
                }));
              }}
            />{" "}
            Available for redemption
          </label>
        )}
        <div className="dialog__actions">
          <DialogClose asChild>
            <button className="button button--secondary" disabled={busy} type="button">
              Cancel
            </button>
          </DialogClose>
          <button className="button button--primary" disabled={!canSubmit} type="submit">
            {busy ? "Saving…" : "Save discount code"}
          </button>
        </div>
      </form>
    </>
  );
}

export function DiscountCodeForm({
  bundles,
  busy,
  closeDiscountDialog,
  discountDialogOpen,
  discountDraft,
  discountError,
  editingDiscountCodeId,
  saveDiscountCode,
  setDiscountDraft,
  ticketEvents,
}: {
  readonly bundles: readonly TicketBundle[];
  readonly busy: boolean;
  readonly closeDiscountDialog: () => void;
  readonly discountDialogOpen: boolean;
  readonly discountDraft: DiscountDraft;
  readonly discountError?: string | null | undefined;
  readonly editingDiscountCodeId: string | null;
  readonly saveDiscountCode: (event: SyntheticEvent<HTMLFormElement>) => Promise<void>;
  readonly setDiscountDraft: Dispatch<SetStateAction<DiscountDraft>>;
  readonly ticketEvents: readonly OrganizationEvent[];
}) {
  return (
    <Dialog
      description="Set the eligible item, discount, and optional Organization-wide redemption limit."
      onClose={closeDiscountDialog}
      open={discountDialogOpen}
      title={editingDiscountCodeId ? "Edit discount code" : "New discount code"}
    >
      <DiscountCodeFormFields
        bundles={bundles}
        busy={busy}
        discountDraft={discountDraft}
        discountError={discountError}
        editingDiscountCodeId={editingDiscountCodeId}
        key={discountDialogOpen ? (editingDiscountCodeId ?? "new") : "closed"}
        saveDiscountCode={saveDiscountCode}
        setDiscountDraft={setDiscountDraft}
        ticketEvents={ticketEvents}
      />
    </Dialog>
  );
}
