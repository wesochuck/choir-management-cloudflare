import { useEffect, useState } from "react";
import { recipientTicketSchema } from "@choir/contracts";
import type { z } from "zod";
import { publicDate } from "../shared";
import { QRCodeImage } from "../../../shared/QRCodeImage";
import { TicketWalletButton } from "./TicketWalletButton";

async function giftRequest(action: string, token: string, email?: string): Promise<unknown> {
  const response = await fetch("/api/public/tickets/gift", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, token, email }),
  });
  if (!response.ok)
    throw new Error(
      response.status === 409
        ? "A verification was recently requested or this gift is already claimed."
        : "This gift link is unavailable.",
    );
  return response.json();
}
export function TicketGift({ token, verify }: { token: string; verify: boolean }) {
  const [gift, setGift] = useState<z.infer<typeof recipientTicketSchema>>();
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  useEffect(() => {
    let active = true;
    if (!verify)
      void giftRequest("read", token)
        .then((data) => {
          if (active) setGift(recipientTicketSchema.parse(data));
        })
        .catch(() => {
          if (active) setStatus("This gift link is unavailable.");
        });
    return () => {
      active = false;
    };
  }, [token, verify]);
  async function submit() {
    setBusy(true);
    try {
      await giftRequest(verify ? "verify" : "claim", token, verify ? undefined : email);
      setDone(true);
      setStatus(
        verify
          ? "Email verified. Use Find my tickets to recover your gift."
          : "Check your inbox to verify your email.",
      );
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Verification failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="public-section public-section--narrow form-stack">
      <h1>{verify ? "Verify your gift ticket email" : "Your gift tickets"}</h1>
      {gift && (
        <>
          <p>
            {gift.quantity} {gift.quantity === 1 ? "ticket" : "tickets"} · {gift.title}
          </p>
          <div className="panel ticket-gift-details">
            <strong>Tickets from {gift.sender}</strong>
            <p>{publicDate(gift.startsAt, gift.timezone)}</p>
            <p>{gift.venue}</p>
            {gift.message && <blockquote>{gift.message}</blockquote>}
          </div>
          <details>
            <summary className="button button--primary">View tickets</summary>
            <QRCodeImage payload={gift.scanToken} alt="Concert admission QR code" />
          </details>
          {gift.walletAvailable && <TicketWalletButton token={token} />}
          <aside className="panel">
            <strong>Need your tickets again?</strong>
            <p>
              Use <a href="/tickets#find-tickets">Find my tickets</a> to receive a private link by
              email.
            </p>
          </aside>
        </>
      )}
      {!gift && !verify && !status && <p role="status">Loading gift…</p>}
      {(verify || gift?.canClaim) && !done && (
        <form
          className="form-stack"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {!verify && (
            <label className="field">
              Email for ticket recovery
              <input
                type="email"
                required
                maxLength={320}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                }}
              />
            </label>
          )}
          <button className="button" disabled={busy}>
            {verify ? "Confirm email" : "Send verification email"}
          </button>
        </form>
      )}
      <p role="status">{status}</p>
    </section>
  );
}
export function GiftShareLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <section className="panel form-stack">
      <h2>Share your gift</h2>
      <label className="field">
        Private gift link
        <input
          readOnly
          value={url}
          onFocus={(e) => {
            e.target.select();
          }}
        />
      </label>
      <button
        className="button"
        onClick={() =>
          void navigator.clipboard
            .writeText(url)
            .then(() => {
              setCopied(true);
            })
            .catch(() => {
              setCopied(false);
            })
        }
      >
        {copied ? "Copied" : "Copy gift link"}
      </button>
    </section>
  );
}
