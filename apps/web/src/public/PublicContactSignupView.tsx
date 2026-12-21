import type { PublicContactSignupInfo } from "@choir/contracts";
import { useEffect, useState, type SyntheticEvent } from "react";

import { AuthApiError } from "../api/client";
import { getPublicContactSignupInfo, submitPublicContactSignup } from "../api/contactSignup";

type LoadState =
  | { readonly status: "loading" }
  | { readonly info: PublicContactSignupInfo; readonly status: "ready" }
  | { readonly status: "unavailable" };

export function PublicContactSignupView({ token }: { readonly token: string | null }) {
  const [resolved, setResolved] = useState<{
    readonly state: LoadState;
    readonly token: string | null;
  } | null>(null);
  const [email, setEmail] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedMessage, setSubmittedMessage] = useState<string | null>(null);
  const loadState: LoadState = resolved?.token === token ? resolved.state : { status: "loading" };

  useEffect(() => {
    const controller = new AbortController();
    getPublicContactSignupInfo(token, controller.signal)
      .then((info) => {
        setResolved({ state: { info, status: "ready" }, token });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof DOMException && err.name === "AbortError") return;
        setResolved({ state: { status: "unavailable" }, token });
      });
    return () => {
      controller.abort();
    };
  }, [token]);

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError("Please enter your email address.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const response = await submitPublicContactSignup({
        email: trimmedEmail,
        ...(firstName.trim() ? { firstName: firstName.trim() } : {}),
        ...(lastName.trim() ? { lastName: lastName.trim() } : {}),
        ...(token ? { token } : {}),
      });
      setSubmittedMessage(response.message);
    } catch (err: unknown) {
      if (err instanceof AuthApiError) {
        if (err.status === 404) {
          setResolved({ state: { status: "unavailable" }, token });
          return;
        }
        setError(err.message);
      } else {
        setError("We could not complete your signup right now. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (loadState.status === "loading") {
    return (
      <main className="auth-layout">
        <section className="auth-card" aria-labelledby="public-signup-title">
          <h1 id="public-signup-title">Join our email list</h1>
          <p className="notice notice--info" role="status">
            Loading signup form…
          </p>
        </section>
      </main>
    );
  }

  if (loadState.status === "unavailable") {
    return (
      <main className="auth-layout">
        <section className="auth-card" aria-labelledby="public-signup-title">
          <h1 id="public-signup-title">Signup unavailable</h1>
          <p className="notice notice--error" role="alert">
            This signup link is unavailable or has been disabled.
          </p>
          <a className="button button--secondary" href="/">
            Return to the Organization site
          </a>
        </section>
      </main>
    );
  }

  const { info } = loadState;
  const heading = info.kind === "list" && info.listName ? info.listName : info.organizationName;
  const description =
    info.kind === "list"
      ? (info.listDescription ??
        `Sign up to receive email updates from ${info.organizationName} about ${info.listName ?? "upcoming events"}.`)
      : `Get notified about upcoming concerts and events from ${info.organizationName}.`;

  return (
    <main className="auth-layout">
      <section className="auth-card" aria-labelledby="public-signup-title">
        <h1 id="public-signup-title">{heading}</h1>
        <p>{description}</p>

        {submittedMessage ? (
          <>
            <p className="notice notice--success" role="status">
              {submittedMessage}
            </p>
            <a className="button button--secondary" href="/">
              Return to the Organization site
            </a>
          </>
        ) : (
          <form
            className="form-stack"
            noValidate
            onSubmit={(event) => {
              void handleSubmit(event);
            }}
          >
            {error ? (
              <p className="notice notice--error" id="public-signup-error" role="alert">
                {error}
              </p>
            ) : null}

            <div className="field">
              <label htmlFor="public-signup-email">Email address</label>
              <input
                aria-describedby={error ? "public-signup-error" : undefined}
                aria-invalid={Boolean(error)}
                autoComplete="email"
                id="public-signup-email"
                inputMode="email"
                maxLength={320}
                onChange={(event) => {
                  setEmail(event.target.value);
                }}
                required
                type="email"
                value={email}
              />
            </div>

            <div className="field">
              <label htmlFor="public-signup-first-name">First name (optional)</label>
              <input
                autoComplete="given-name"
                id="public-signup-first-name"
                maxLength={200}
                onChange={(event) => {
                  setFirstName(event.target.value);
                }}
                type="text"
                value={firstName}
              />
            </div>

            <div className="field">
              <label htmlFor="public-signup-last-name">Last name (optional)</label>
              <input
                autoComplete="family-name"
                id="public-signup-last-name"
                maxLength={200}
                onChange={(event) => {
                  setLastName(event.target.value);
                }}
                type="text"
                value={lastName}
              />
            </div>

            <p className="form-help">
              By signing up, you agree to receive email updates from {info.organizationName}. You
              can unsubscribe at any time using the link in any email.
            </p>

            <button
              aria-busy={submitting}
              className="button button--primary"
              disabled={submitting}
              type="submit"
            >
              {submitting ? "Signing up…" : "Sign up for updates"}
            </button>
          </form>
        )}
      </section>
    </main>
  );
}
