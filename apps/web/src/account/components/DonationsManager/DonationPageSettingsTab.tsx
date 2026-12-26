import { systemCommunicationTemplateHref } from "@choir/domain";
import { useRef, type SyntheticEvent } from "react";

import { MarkdownToolbar } from "../MarkdownToolbar";
import type { DonationSettingsState } from "./types";

const THANK_YOU_TEMPLATE_HREF = systemCommunicationTemplateHref("donationThankYou");
const RECEIPT_TEMPLATE_HREF = systemCommunicationTemplateHref("donationConfirmation");

function TaxAcknowledgmentSettingsFieldset({
  enabled,
  legalName,
  onEnabledChange,
  onLegalNameChange,
  onStatementChange,
  onTaxIdChange,
  statement,
  taxId,
}: {
  readonly enabled: boolean;
  readonly legalName: string;
  readonly onEnabledChange: (value: boolean) => void;
  readonly onLegalNameChange?: ((value: string) => void) | undefined;
  readonly onStatementChange?: ((value: string) => void) | undefined;
  readonly onTaxIdChange?: ((value: string) => void) | undefined;
  readonly statement: string;
  readonly taxId: string;
}) {
  return (
    <fieldset className="donation-section-card donation-page-settings">
      <legend className="sr-only">Thank-you email &amp; nonprofit tax acknowledgment</legend>
      <header className="donation-section-card__header">
        <div>
          <h3>Thank-you email &amp; nonprofit tax acknowledgment</h3>
          <p>
            Configure your nonprofit tax-deductible acknowledgment details included in emailed
            donation thank-yous.
          </p>
        </div>
        <div className="donation-section-card__actions">
          <a className="button button--secondary button--sm" href={THANK_YOU_TEMPLATE_HREF}>
            Edit thank-you email template
          </a>
          <a className="button button--secondary button--sm" href={RECEIPT_TEMPLATE_HREF}>
            Edit payment receipt template
          </a>
        </div>
      </header>
      <label className="checkbox-row">
        <input
          checked={enabled}
          onChange={(event) => {
            onEnabledChange(event.target.checked);
          }}
          type="checkbox"
        />
        <span>Include nonprofit tax-deductible acknowledgment in thank-you emails</span>
      </label>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="donation-tax-legal-name">Legal organization name (optional)</label>
          <input
            aria-describedby="donation-tax-legal-name-help"
            id="donation-tax-legal-name"
            maxLength={200}
            onChange={(event) => {
              onLegalNameChange?.(event.target.value);
            }}
            placeholder="Defaults to your Organization name"
            value={legalName}
          />
          <p className="field-help" id="donation-tax-legal-name-help">
            Leave blank to use your Organization display name.
          </p>
        </div>
        <div className="field">
          <label htmlFor="donation-tax-id">Tax ID / EIN (optional)</label>
          <input
            id="donation-tax-id"
            maxLength={64}
            onChange={(event) => {
              onTaxIdChange?.(event.target.value);
            }}
            placeholder="e.g. 12-3456789"
            value={taxId}
          />
        </div>
      </div>
      <div className="field">
        <label htmlFor="donation-tax-statement">Tax acknowledgment statement</label>
        <textarea
          aria-describedby="donation-tax-statement-help"
          id="donation-tax-statement"
          maxLength={2000}
          onChange={(event) => {
            onStatementChange?.(event.target.value);
          }}
          rows={3}
          value={statement}
        />
        <p className="field-help" id="donation-tax-statement-help">
          Included in the {"{taxAcknowledgment}"} section of your Donation Thank-You email template
          when enabled.
        </p>
      </div>
    </fieldset>
  );
}

function CheckoutDonationSettingsFieldset({
  description,
  donationsPaymentActive,
  enabled,
  error,
  heading,
  onDescriptionChange,
  onEnabledChange,
  onHeadingChange,
  onPresetsChange,
  presets,
}: {
  readonly description: string;
  readonly donationsPaymentActive?: boolean | undefined;
  readonly enabled: boolean;
  readonly error: string | null;
  readonly heading: string;
  readonly onDescriptionChange?: ((value: string) => void) | undefined;
  readonly onEnabledChange: (value: boolean) => void;
  readonly onHeadingChange?: ((value: string) => void) | undefined;
  readonly onPresetsChange?: ((value: string) => void) | undefined;
  readonly presets: string;
}) {
  return (
    <fieldset className="donation-section-card donation-page-settings">
      <legend className="sr-only">Ticket checkout donation</legend>
      <header className="donation-section-card__header">
        <div>
          <h3>Ticket checkout donation</h3>
          <p>
            Offer ticket buyers an optional add-on donation during single-performance and bundle
            checkout. Requires online Donations payments to be activated.
          </p>
        </div>
      </header>
      <label className="checkbox-row">
        <input
          checked={enabled}
          onChange={(event) => {
            onEnabledChange(event.target.checked);
          }}
          type="checkbox"
        />
        <span>Offer an optional donation during ticket checkout</span>
      </label>
      {donationsPaymentActive === false ? (
        <p className={`notice ${enabled ? "notice--warning" : "notice--info"}`} role="status">
          {enabled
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
            onHeadingChange?.(event.target.value);
          }}
          required={enabled}
          value={heading}
        />
      </div>
      <div className="field">
        <label htmlFor="checkout-donation-description">Checkout prompt description</label>
        <input
          id="checkout-donation-description"
          maxLength={500}
          onChange={(event) => {
            onDescriptionChange?.(event.target.value);
          }}
          value={description}
        />
      </div>
      <div className="field">
        <label htmlFor="checkout-donation-presets">Suggested amounts (USD)</label>
        <input
          aria-describedby="checkout-donation-presets-help"
          aria-invalid={Boolean(error)}
          id="checkout-donation-presets"
          onChange={(event) => {
            onPresetsChange?.(event.target.value);
          }}
          placeholder="5, 10, 25, 50"
          value={presets}
        />
        <p className="field-help" id="checkout-donation-presets-help">
          Comma-separated dollar amounts (1 to 6 presets, minimum $1.00). Buyers can always choose a
          custom amount or skip donating.
        </p>
        {error ? (
          <p className="notice notice--error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </fieldset>
  );
}

function PortalSaveErrorNotice({ error }: { readonly error: string | null | undefined }) {
  if (!error) return null;
  return (
    <p className="notice notice--error" role="alert">
      {error}
    </p>
  );
}

export function DonationPageSettingsTab(props: {
  readonly busy: boolean;
  readonly checkoutDonationDescription?: string;
  readonly checkoutDonationEnabled?: boolean;
  readonly checkoutDonationError?: string | null;
  readonly checkoutDonationHeading?: string;
  readonly checkoutDonationPresets?: string;
  readonly donationsPaymentActive?: boolean | undefined;
  readonly portalButtonText: string;
  readonly portalDescription: string;
  readonly portalSaveError?: string | null | undefined;
  readonly portalThankYouMessage: string;
  readonly savePortalSettings: (event: SyntheticEvent<HTMLFormElement>) => Promise<void>;
  readonly setCheckoutDonationDescription?: (value: string) => void;
  readonly setCheckoutDonationEnabled?: (value: boolean) => void;
  readonly setCheckoutDonationHeading?: (value: string) => void;
  readonly setCheckoutDonationPresets?: (value: string) => void;
  readonly setPortalButtonText: (value: string) => void;
  readonly setPortalDescription: (value: string) => void;
  readonly setPortalThankYouMessage: (value: string) => void;
  readonly setTaxAcknowledgmentEnabled?: (value: boolean) => void;
  readonly setTaxAcknowledgmentLegalName?: (value: string) => void;
  readonly setTaxAcknowledgmentStatement?: (value: string) => void;
  readonly setTaxAcknowledgmentTaxId?: (value: string) => void;
  readonly settingsState: DonationSettingsState;
  readonly taxAcknowledgmentEnabled?: boolean;
  readonly taxAcknowledgmentLegalName?: string;
  readonly taxAcknowledgmentStatement?: string;
  readonly taxAcknowledgmentTaxId?: string;
}) {
  const {
    busy,
    portalButtonText,
    portalDescription,
    portalThankYouMessage,
    savePortalSettings,
    setPortalButtonText,
    setPortalDescription,
    setPortalThankYouMessage,
    settingsState,
  } = props;
  const descriptionRef = useRef<HTMLTextAreaElement | null>(null);

  if (settingsState.status === "loading") return <p>Loading donation settings…</p>;
  if (settingsState.status === "error") {
    return <p className="notice notice--error">Donation settings could not be loaded.</p>;
  }
  return (
    <form
      className="donation-page-settings-form"
      onSubmit={(event) => void savePortalSettings(event)}
    >
      <fieldset className="donation-section-card donation-page-settings">
        <legend className="sr-only">Donation page settings</legend>
        <header className="donation-section-card__header">
          <div>
            <h3>Donation page settings</h3>
            <p>Customize the headline and explanation shown to donors before checkout.</p>
          </div>
        </header>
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
      {props.setCheckoutDonationEnabled ? (
        <CheckoutDonationSettingsFieldset
          description={props.checkoutDonationDescription ?? ""}
          donationsPaymentActive={props.donationsPaymentActive}
          enabled={props.checkoutDonationEnabled ?? false}
          error={props.checkoutDonationError ?? null}
          heading={props.checkoutDonationHeading ?? "Support our music"}
          onDescriptionChange={props.setCheckoutDonationDescription}
          onEnabledChange={props.setCheckoutDonationEnabled}
          onHeadingChange={props.setCheckoutDonationHeading}
          onPresetsChange={props.setCheckoutDonationPresets}
          presets={props.checkoutDonationPresets ?? "5, 10, 25, 50"}
        />
      ) : null}
      {props.setTaxAcknowledgmentEnabled ? (
        <TaxAcknowledgmentSettingsFieldset
          enabled={props.taxAcknowledgmentEnabled ?? false}
          legalName={props.taxAcknowledgmentLegalName ?? ""}
          onEnabledChange={props.setTaxAcknowledgmentEnabled}
          onLegalNameChange={props.setTaxAcknowledgmentLegalName}
          onStatementChange={props.setTaxAcknowledgmentStatement}
          onTaxIdChange={props.setTaxAcknowledgmentTaxId}
          statement={props.taxAcknowledgmentStatement ?? ""}
          taxId={props.taxAcknowledgmentTaxId ?? ""}
        />
      ) : null}
      <PortalSaveErrorNotice error={props.portalSaveError} />
      <button className="button button--primary" disabled={busy} type="submit">
        {busy ? "Saving…" : "Save page settings"}
      </button>
    </form>
  );
}
