import { useState } from "react";
import type { TicketCheckoutRequest } from "@choir/contracts";

type Gift = NonNullable<TicketCheckoutRequest["gift"]>;
export function TicketGiftFields({
  gift,
  onChange,
}: {
  gift: Gift | undefined;
  onChange: (value: Gift | undefined) => void;
}) {
  const [email, setEmail] = useState("");
  return (
    <fieldset className="form-stack ticket-gift-fields">
      <legend>Gift tickets</legend>
      <label className="checkbox-row">
        <input
          type="checkbox"
          checked={Boolean(gift)}
          onChange={(e) => {
            onChange(
              e.target.checked
                ? { mode: "email", recipientEmail: email, recipientName: "", message: "" }
                : undefined,
            );
          }}
        />
        <span>Give as a gift</span>
      </label>
      {gift && (
        <>
          <label>
            <input
              type="radio"
              name="gift-mode"
              checked={gift.mode === "email"}
              onChange={() => {
                onChange({ ...gift, mode: "email", recipientEmail: email });
              }}
            />{" "}
            Email it now · Sent after payment clears
          </label>
          <label>
            <input
              type="radio"
              name="gift-mode"
              checked={gift.mode === "share"}
              onChange={() => {
                onChange({
                  mode: "share",
                  recipientName: gift.recipientName,
                  message: gift.message,
                });
              }}
            />{" "}
            I’ll share it myself · Copy a link after purchase
          </label>
          <label className="field">
            Recipient name
            <input
              required
              maxLength={200}
              value={gift.recipientName}
              onChange={(e) => {
                onChange({ ...gift, recipientName: e.target.value });
              }}
            />
          </label>
          {gift.mode === "email" && (
            <label className="field">
              Recipient email
              <input
                required
                type="email"
                maxLength={320}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  onChange({ ...gift, recipientEmail: e.target.value });
                }}
              />
            </label>
          )}
          <label className="field">
            Gift message (optional)
            <textarea
              maxLength={500}
              value={gift.message}
              onChange={(e) => {
                onChange({ ...gift, message: e.target.value });
              }}
            />
          </label>
          <p>Your receipt goes to you. Your recipient won’t see the price.</p>
        </>
      )}
    </fieldset>
  );
}
