import { useState, type SyntheticEvent } from "react";
import { AuthApiError } from "../../api";
import { requestPublicTicketLookup } from "../../api/ticketing";

export function TicketLookupHeader({ heading }: { readonly heading: string }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sentEmail, setSentEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = email.trim();
    if (!trimmed) {
      setError("Enter the email address you used at checkout.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await requestPublicTicketLookup(trimmed);
      setSentEmail(trimmed);
    } catch (caught: unknown) {
      setSentEmail(null);
      if (caught instanceof AuthApiError && caught.status === 429) {
        setError("Too many ticket lookup requests. Please wait a few minutes and try again.");
      } else {
        setError("Unable to send ticket links right now. Please try again in a moment.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="public-tickets-header">
        <h1>{heading}</h1>
        <button
          aria-controls="public-ticket-lookup-panel"
          aria-expanded={open}
          className="button button--secondary ticket-lookup-toggle"
          onClick={() => {
            setOpen((current) => !current);
            setError(null);
          }}
          type="button"
        >
          Already bought tickets? Find my tickets
        </button>
      </div>

      {open ? (
        <section
          aria-label="Find my tickets"
          className="panel ticket-lookup-panel"
          id="public-ticket-lookup-panel"
        >
          <div className="ticket-lookup-panel__header">
            <div>
              <h2>Email me my tickets</h2>
              <p className="field-help">
                Enter the email address you used at checkout and we&apos;ll send links to your
                upcoming tickets.
              </p>
            </div>
            <button
              aria-label="Close ticket lookup"
              className="button button--ghost ticket-lookup-panel__close"
              onClick={() => {
                setOpen(false);
                setError(null);
              }}
              type="button"
            >
              Close
            </button>
          </div>

          <form className="ticket-lookup-panel__form" onSubmit={(e) => void handleSubmit(e)}>
            <label className="sr-only" htmlFor="ticket-lookup-email">
              Email address
            </label>
            <input
              autoComplete="email"
              className="ticket-lookup-panel__input"
              disabled={busy}
              id="ticket-lookup-email"
              onChange={(e) => {
                setEmail(e.target.value);
              }}
              placeholder="you@example.com"
              required
              type="email"
              value={email}
            />
            <button className="button button--primary" disabled={busy} type="submit">
              {busy ? "Sending…" : "Send my ticket links"}
            </button>
          </form>

          {error ? (
            <p className="notice notice--error" role="alert">
              {error}
            </p>
          ) : null}

          {sentEmail ? (
            <div className="notice notice--info ticket-lookup-panel__sent" role="status">
              <p>
                <strong>Check your inbox</strong>
              </p>
              <p>
                If we found upcoming tickets for <strong>{sentEmail}</strong>, we&apos;ve sent your
                ticket links. Check spam or promotions if you don&apos;t see the email within a few
                minutes.
              </p>
            </div>
          ) : null}
        </section>
      ) : null}
    </>
  );
}
