import { useState } from "react";
import { getTicketWalletPass } from "../../../api/ticketing";

export function TicketWalletButton({
  className,
  compact = false,
  eventId,
  eventTitle,
  token,
}: {
  readonly className?: string | undefined;
  readonly compact?: boolean | undefined;
  readonly eventId?: string | undefined;
  readonly eventTitle?: string | undefined;
  readonly token: string;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function openWallet() {
    setBusy(true);
    setFailed(false);
    try {
      window.location.assign(await getTicketWalletPass(token, eventId));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  const wrapperClassName = className
    ? `ticket-wallet-action no-print ${className}`
    : "ticket-wallet-action no-print";
  return (
    <div className={wrapperClassName}>
      <button
        aria-describedby={compact ? undefined : "ticket-wallet-help"}
        aria-label={eventTitle ? `Add ${eventTitle} to Wallet` : undefined}
        className="button button--secondary"
        disabled={busy}
        onClick={() => void openWallet()}
        type="button"
      >
        {busy ? "Opening wallet…" : "Add to Wallet"}
      </button>
      {!compact && (
        <p className="field-help" id="ticket-wallet-help">
          WalletWallet opens so you can save your ticket to Apple Wallet or Google Wallet. Look for
          the concert title in your wallet.
        </p>
      )}
      {failed && (
        <p role="status">
          Wallet is currently unavailable. You can still use the QR code on this receipt.
        </p>
      )}
    </div>
  );
}
