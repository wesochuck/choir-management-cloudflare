# Checkout Add-On Donations

Status: Accepted. Decision date: 2026-12-03

## Context

Performing arts Organizations frequently invite patrons to add a small charitable gift while
purchasing concert tickets or bundles. Recording the gift cleanly alongside ticket revenue is
essential for 501(c)(3) accounting (separating non-deductible ticket admission from charitable
contributions), Patron history, Thank-You letter tracking, and the Year-Round Donor Recognition
Queue (ADR 0076), without forcing buyers through two separate checkouts or sending duplicate emails.

## Decision

1. **Single Stripe Checkout Session with linked records:** Public ticket checkout (single
   performances and ticket bundles, including `$0` / 100%-discounted orders) accepts an optional
   add-on donation (`>= $1.00`). Inside one Durable Object transaction, checkout creates the
   `ticket_purchases` row, a linked `donations` row (`ticket_purchase_id` ↔ `donation_id`), and a
   single `payment_attempts` row owned by the ticket order for the combined charge total.
2. **Configuration and activation gate:** Organizations opt in via
   `donationSettings.checkoutDonation` (`enabled`, `heading`, `description`,
   `suggestedAmountsCents`). In Stripe mode, offering or accepting a checkout donation requires
   `activations.donations === true` (and `activations.tickets === true` when ticket subtotal `> 0`).
   Free ticket orders with an add-on donation bypass the free-order shortcut and route through
   Stripe Checkout with a `$0` ticket line item and the donation line item.
3. **Processing fee attribution:** Processing fees apply to the donation portion only when
   `passFeeToDonor` is enabled; otherwise the Organization absorbs the donation's fee. On combined
   charges with `passFeeToDonor: true`, Stripe's fixed fee is grossed up once across the combined
   subtotal, and the marginal fee above the ticket fee is recorded on `donation_fee_cents`. Because
   one `payment_attempts` row owns the Stripe settlement, Stripe processor fees are reconciled once
   on the ticket order and excluded from unreconciled fee warnings in Donation summaries.
4. **ADR 0076 recognition and single combined email:** Buyers who select a donation amount see the
   window-aware program recognition opt-in checkbox (unchecked by default). Paid add-on gifts upsert
   Patron totals, link Contacts, and enqueue into the Donor Recognition Queue when opted in. Buyers
   receive one combined ticket confirmation email containing the itemized donation summary and
   recognition expectation rather than two separate emails.
5. **Atomic full-charge refunds:** Refunding a combined order from Ticketing (or via Stripe
   `charge.refunded` webhook / reconciliation) refunds the full `PaymentIntent` and atomically
   transitions both `ticket_purchases` and the linked `donations` row to `refunded`, unlinking from
   recognition and decrementing Patron totals. Standalone refunds on ticket-linked rows from
   Donations are rejected (`409 linked_ticket_order_refund_required`) to prevent accidentally
   voiding concert tickets.

## Consequences

- Clean accounting separation between ticket admission and charitable gifts with zero
  double-charging or double-counting in commerce reports.
- Full parity with Patron history, Donation CSV exports, Thank-You tracking, and ADR 0076
  recognition without duplicating Stripe sessions or confirmation emails.
- Partial refunds (refunding only the ticket or only the donation) remain out of scope while Stripe
  settlement enforces full-charge refunds.
