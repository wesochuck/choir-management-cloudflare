import type { TicketConfirmationSettings } from "@choir/contracts";
import {
  systemCommunicationTemplateHref,
  systemCommunicationTemplateRegistry,
  type SystemCommunicationTemplateKey,
} from "@choir/domain";
import type { Dispatch, SetStateAction, SyntheticEvent } from "react";

const TICKET_TEMPLATE_LINKS: readonly {
  readonly description: string;
  readonly key: SystemCommunicationTemplateKey;
}[] = [
  {
    description: "Sent after a single-concert ticket purchase.",
    key: "ticketConfirmation",
  },
  {
    description: "Sent after a season pass or ticket bundle purchase.",
    key: "ticketBundleConfirmation",
  },
  {
    description: "Receipt sent to the buyer of a gift ticket order.",
    key: "ticketGiftConfirmation",
  },
  {
    description: "Ticket delivery email sent to the gift recipient.",
    key: "ticketGiftRecipient",
  },
  {
    description: "Sent when a buyer uses Find My Tickets.",
    key: "ticketLookup",
  },
  {
    description: "Upcoming concert reminder sent to ticket holders.",
    key: "ticketReminder",
  },
  {
    description: "Sent after a single-concert ticket refund.",
    key: "ticketRefund",
  },
  {
    description: "Sent after a season pass or bundle refund.",
    key: "ticketBundleRefund",
  },
  {
    description: "Post-concert ticket sales and check-in summary sent to staff.",
    key: "ticketCloseout",
  },
];

export function ConfirmationPanel({
  confirmationDraft,
  confirmationLoadError,
  confirmationLoaded,
  confirmationSaving,
  onSubmit,
  setConfirmationDraft,
}: {
  readonly confirmationDraft: TicketConfirmationSettings;
  readonly confirmationLoadError: string | null;
  readonly confirmationLoaded: boolean;
  readonly confirmationSaving: boolean;
  readonly onSubmit: (event: SyntheticEvent<HTMLFormElement>) => void;
  readonly setConfirmationDraft: Dispatch<SetStateAction<TicketConfirmationSettings>>;
}) {
  return confirmationLoaded ? (
    <div
      aria-labelledby="ticketing-confirmation-tab"
      className="ticket-confirmation-settings"
      id="ticketing-confirmation-panel"
      role="tabpanel"
    >
      <form
        aria-label="Admission and confirmation page wording"
        onSubmit={(event) => {
          onSubmit(event);
        }}
      >
        <fieldset className="ticket-confirmation-settings__fieldset">
          <legend className="sr-only">Admission and confirmation page wording</legend>
          <header className="ticket-template-section-header">
            <h3>Admission and confirmation page wording</h3>
          </header>
          <div className="ticket-confirmation-settings__grid">
            <div className="field">
              <label htmlFor="ticket-success-message">Success Message</label>
              <textarea
                id="ticket-success-message"
                onChange={(event) => {
                  setConfirmationDraft((current) => ({
                    ...current,
                    successMessage: event.target.value,
                  }));
                }}
                rows={3}
                value={confirmationDraft.successMessage}
              />
            </div>
            <div className="field">
              <label htmlFor="ticket-pending-message">Pending / Unverified Message</label>
              <textarea
                id="ticket-pending-message"
                onChange={(event) => {
                  setConfirmationDraft((current) => ({
                    ...current,
                    pendingMessage: event.target.value,
                  }));
                }}
                rows={3}
                value={confirmationDraft.pendingMessage}
              />
            </div>
            <div className="field">
              <label htmlFor="ticket-admission-instructions">Admission Instructions</label>
              <textarea
                id="ticket-admission-instructions"
                onChange={(event) => {
                  const val = event.target.value;
                  setConfirmationDraft((current) => ({
                    ...current,
                    admissionInstructions: val,
                    willCallInstructions: val,
                  }));
                }}
                rows={4}
                value={confirmationDraft.admissionInstructions}
              />
            </div>
            <div className="field">
              <label htmlFor="ticket-qr-code-instructions">QR Code Instructions</label>
              <textarea
                id="ticket-qr-code-instructions"
                onChange={(event) => {
                  setConfirmationDraft((current) => ({
                    ...current,
                    qrCodeInstructions: event.target.value,
                  }));
                }}
                rows={4}
                value={confirmationDraft.qrCodeInstructions}
              />
            </div>
          </div>
          <div className="form-actions">
            <button className="button button--primary" disabled={confirmationSaving} type="submit">
              {confirmationSaving ? "Saving…" : "Save ticket wording"}
            </button>
          </div>
        </fieldset>
      </form>

      <section
        aria-labelledby="ticket-email-templates-heading"
        className="ticket-confirmation-settings__fieldset"
      >
        <header className="ticket-template-section-header">
          <div>
            <h3 id="ticket-email-templates-heading">Ticket email templates</h3>
            <p className="ticket-confirmation-settings__hint">
              Customize ticket emails and placeholders in Communications → Templates.
            </p>
          </div>
          <a
            className="button button--secondary button--sm"
            href="/admin/communications?tab=templates"
          >
            Manage all templates
          </a>
        </header>

        <ul className="ticket-template-list">
          {TICKET_TEMPLATE_LINKS.map(({ description, key }) => {
            const template = systemCommunicationTemplateRegistry[key];
            return (
              <li className="ticket-template-row" key={key}>
                <div className="ticket-template-row__info">
                  <span className="ticket-template-row__title">{template.title}</span>
                  <span className="ticket-template-row__description">{description}</span>
                </div>
                <a
                  aria-label={`Edit ${template.title} template`}
                  className="button button--secondary button--sm"
                  href={systemCommunicationTemplateHref(key)}
                >
                  Edit template
                </a>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  ) : (
    <div
      aria-labelledby="ticketing-confirmation-tab"
      id="ticketing-confirmation-panel"
      role="tabpanel"
    >
      {confirmationLoadError === null ? (
        <p className="notice notice--info" role="status">
          Loading ticket confirmation wording…
        </p>
      ) : (
        <p className="notice notice--error" role="alert">
          {confirmationLoadError}
        </p>
      )}
    </div>
  );
}
