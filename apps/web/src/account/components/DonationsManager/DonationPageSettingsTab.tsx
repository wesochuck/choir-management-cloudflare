import { useRef, type SyntheticEvent } from "react";

import { MarkdownToolbar } from "../MarkdownToolbar";
import type { DonationSettingsState } from "./types";

export function DonationPageSettingsTab({
  busy,
  checkoutDonationDescription = "",
  checkoutDonationEnabled = false,
  checkoutDonationError = null,
  checkoutDonationHeading = "Support our music",
  checkoutDonationPresets = "5, 10, 25, 50",
  donationsPaymentActive,
  portalButtonText,
  portalDescription,
  portalThankYouMessage,
  savePortalSettings,
  setCheckoutDonationDescription,
  setCheckoutDonationEnabled,
  setCheckoutDonationHeading,
  setCheckoutDonationPresets,
  setPortalButtonText,
  setPortalDescription,
  setPortalThankYouMessage,
  settingsState,
}: {
  readonly busy: boolean;
  readonly checkoutDonationDescription?: string;
  readonly checkoutDonationEnabled?: boolean;
  readonly checkoutDonationError?: string | null;
  readonly checkoutDonationHeading?: string;
  readonly checkoutDonationPresets?: string;
  readonly donationsPaymentActive?: boolean | undefined;
  readonly portalButtonText: string;
  readonly portalDescription: string;
  readonly portalThankYouMessage: string;
  readonly savePortalSettings: (event: SyntheticEvent<HTMLFormElement>) => Promise<void>;
  readonly setCheckoutDonationDescription?: (value: string) => void;
  readonly setCheckoutDonationEnabled?: (value: boolean) => void;
  readonly setCheckoutDonationHeading?: (value: string) => void;
  readonly setCheckoutDonationPresets?: (value: string) => void;
  readonly setPortalButtonText: (value: string) => void;
  readonly setPortalDescription: (value: string) => void;
  readonly setPortalThankYouMessage: (value: string) => void;
  readonly settingsState: DonationSettingsState;
}) {
  const descriptionRef = useRef<HTMLTextAreaElement | null>(null);

  if (settingsState.status === "loading") return <p>Loading donation settings…</p>;
  if (settingsState.status === "error") {
    return <p className="notice notice--error">Donation settings could not be loaded.</p>;
  }
  return (
    <form onSubmit={(event) => void savePortalSettings(event)}>
      <fieldset className="surface-card form-stack donation-page-settings">
        <legend>Donation page settings</legend>
        <div>
          <p>Customize the headline and explanation shown to donors before checkout.</p>
        </div>
        <div className="field">
          <label htmlFor="donation-portal-cta-heading">Call-to-action heading</label>
          <input
            id="donation-portal-cta-heading"
            maxLength={200}
            onChange={(event) => {
              setPortalButtonText(event.target.value);
            }}
            required
            value={portalButtonText}
          />
        </div>
        <div className="field">
          <label htmlFor="donation-portal-description">Portal description</label>
          <MarkdownToolbar
            onChange={setPortalDescription}
            textareaRef={descriptionRef}
            value={portalDescription}
          />
          <textarea
            aria-describedby="donation-portal-description-help"
            id="donation-portal-description"
            maxLength={2000}
            onChange={(event) => {
              setPortalDescription(event.target.value);
            }}
            ref={descriptionRef}
            rows={5}
            value={portalDescription}
          />
          <p className="field-help" id="donation-portal-description-help">
            Supports Markdown formatting and links, including hosted public documents such as
            printable mail-in donation forms.
          </p>
        </div>
        <div className="field">
          <label htmlFor="donation-portal-thank-you">Thank-you message after donation</label>
          <textarea
            aria-describedby="donation-portal-thank-you-help"
            id="donation-portal-thank-you"
            maxLength={2000}
            onChange={(event) => {
              setPortalThankYouMessage(event.target.value);
            }}
            required
            rows={5}
            value={portalThankYouMessage}
          />
          <p className="field-help" id="donation-portal-thank-you-help">
            Shown after a successful gift. Use plain text; this message cannot contain HTML.
          </p>
        </div>
      </fieldset>
      {setCheckoutDonationEnabled ? (
        <fieldset className="surface-card form-stack donation-page-settings">
          <legend>Ticket checkout donation</legend>
          <p>
            Offer ticket buyers an optional add-on donation during single-performance and bundle
            checkout. Requires online Donations payments to be activated.
          </p>
          <label className="checkbox-row">
            <input
              checked={checkoutDonationEnabled}
              onChange={(event) => {
                setCheckoutDonationEnabled(event.target.checked);
              }}
              type="checkbox"
            />
            <span>Offer an optional donation during ticket checkout</span>
          </label>
          {donationsPaymentActive === false ? (
            <p
              className={`notice ${checkoutDonationEnabled ? "notice--warning" : "notice--info"}`}
              role="status"
            >
              {checkoutDonationEnabled
                ? "Online Donations payments are currently inactive, so ticket buyers will not see this prompt yet. Activate Donations in "
                : "Online Donations payments are currently inactive. Before ticket buyers can see this prompt, activate Donations in "}
              <a href="/admin/settings#payments-settings">Payment Settings</a>.
            </p>
          ) : null}
          <div className="field">
            <label htmlFor="checkout-donation-heading">Checkout prompt heading</label>
            <input
              id="checkout-donation-heading"
              maxLength={160}
              onChange={(event) => {
                setCheckoutDonationHeading?.(event.target.value);
              }}
              required={checkoutDonationEnabled}
              value={checkoutDonationHeading}
            />
          </div>
          <div className="field">
            <label htmlFor="checkout-donation-description">Checkout prompt description</label>
            <input
              id="checkout-donation-description"
              maxLength={500}
              onChange={(event) => {
                setCheckoutDonationDescription?.(event.target.value);
              }}
              value={checkoutDonationDescription}
            />
          </div>
          <div className="field">
            <label htmlFor="checkout-donation-presets">Suggested amounts (USD)</label>
            <input
              aria-describedby="checkout-donation-presets-help"
              aria-invalid={Boolean(checkoutDonationError)}
              id="checkout-donation-presets"
              onChange={(event) => {
                setCheckoutDonationPresets?.(event.target.value);
              }}
              placeholder="5, 10, 25, 50"
              value={checkoutDonationPresets}
            />
            <p className="field-help" id="checkout-donation-presets-help">
              Comma-separated dollar amounts (1 to 6 presets, minimum $1.00). Buyers can always
              choose a custom amount or skip donating.
            </p>
            {checkoutDonationError ? (
              <p className="notice notice--error" role="alert">
                {checkoutDonationError}
              </p>
            ) : null}
          </div>
        </fieldset>
      ) : null}
      <button className="button button--primary" disabled={busy} type="submit">
        {busy ? "Saving…" : "Save page settings"}
      </button>
    </form>
  );
}
