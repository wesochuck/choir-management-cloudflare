# Signed-Link Behavior Contract

The Cloudflare architecture enforces each flow's purpose, authorization, expiry/revocation
semantics, and host/Organization binding.

## Required envelope

Every newly issued signed value is versioned and contains:

- the authoritative Organization ID;
- one exact purpose;
- the subject identity/profile where applicable;
- the resource ID where applicable;
- issued-at and expiry timestamps for bounded links;
- revocation material or version where the flow is revocable;
- an unpredictable nonce when replay must be single-use.

The Worker selects the Organization from the validated hostname first. Verification rejects a token
whose Organization differs from that hostname even when the signature is otherwise valid. A
client-supplied Organization ID never chooses a Durable Object or R2 prefix.

Signatures use a versioned, purpose-separated key derived from a deployed secret. Verification must
decode with explicit size limits, reject unknown versions/algorithms, compute the expected
signature, and compare fixed-length bytes in constant time. Logs and audit summaries never contain a
full token or signature.

## Flow matrix

| Purpose          | Subject/resource                            | Expiry and replay                                        | Revocation                                                    |
| ---------------- | ------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------- |
| RSVP             | Profile + event                             | bounded; repeat reads/updates allowed while active       | event/link version and profile access state                   |
| Poll             | Profile + poll                              | bounded by poll/archive policy; response changes allowed | poll archive/revocation state                                 |
| Player           | event/set list and authorized profile scope | short-lived; repeat media reads allowed                  | event/set-list publication or link version                    |
| Audition         | audition inquiry                            | bounded; only allowed status/scheduling actions          | audition status/link version                                  |
| Unsubscribe      | Profile + communication channel             | bounded; idempotent repeated unsubscribe                 | not applicable after successful idempotent preference change  |
| Calendar feed    | Profile                                     | long-lived feed credential                               | explicit per-profile calendar-feed version reset              |
| Ticket scan      | ticket                                      | no time expiry; stable printable credential              | refund, void, or explicit ticket revocation                   |
| Ticket door      | ticketed Performance                        | 24h after Performance start; repeat door reads/scans     | immediate admin rotation, revocation, or event cancel/archive |
| Private download | actor/session + file                        | very short-lived and single-purpose                      | authorization and file state are rechecked                    |

The Organization campaign-email unsubscribe flow is implemented with a one-year signed envelope
bound to the hostname-resolved Organization and Profile. Delivery snapshots retain only the URL
needed by the provider adapter. The public endpoint applies the email preference and suppression
idempotently, rejects cross-Organization replay, and never returns token contents in its response or
audit event. All signed-link flows in this matrix are implemented with strict security and tenant
isolation.

## Required adversarial tests

- malformed, oversized, truncated, unknown-version, and expired tokens;
- signature mismatch and timing-safe fixed-length comparison;
- token replay on another Organization hostname;
- resource substitution and subject substitution;
- revoked calendar feed, archived poll, refunded/void ticket, and removed membership;
- custom-public-host use of an authenticated-only purpose;
- duplicate scan/unsubscribe delivery remains idempotent;
- no full token appears in logs, errors, metrics, or audit payloads.

Ticket scan envelopes use `expiresAt: 0` for newly issued credentials. Only the `ticket_scan`
purpose ignores time expiry, including older signed ticket codes whose stored nonce still matches.
Receipt reads reuse the existing credential without rotating it. Paid status, included-event checks,
Organization binding, signature verification, and nonce matching remain required (ADR 0067).

## Practice Player share URLs

Shared Set List URLs use `/practice/{slug}#{code}`. An Organization-scoped, rate-limited POST
exchanges the code for the existing `player_public` envelope without navigating. The code lookup and
comparison bind it to the hostname-resolved Organization, slug, event, and current nonce. The
exchange and all playback requests enforce the existing expiry and publication requirements. The
exchange uses `no-store` and `no-referrer`. The readable shell uses `no-referrer` and `noindex`.
Existing signed URLs still use the versioned envelope directly (ADR 0081).

## Incomplete checkout recovery and reminder opt-out

`checkout_recovery` is bound to the Organization, opaque reminder resource, persisted nonce, and
bounded expiry. It exposes only email and allowed purchase choices; it grants no account, receipt,
ticket, or payment authorization. Completion and supersession revoke access. Its seven-day lifetime
is shortened by applicable ticket-sales closure. The holder must review current terms and explicitly
start a fresh checkout; GET never creates a provider session or reserves inventory.

`checkout_reminder_unsubscribe` is separately bound to the Organization and an opaque recipient
subject, with a one-year bounded credential. An explicit idempotent POST stops both ticket and
donation reminders for that email within the Organization, without changing campaign preferences or
receipts. GET does not change a preference. The stored opt-out has no automatic expiry and survives
reminder-history cleanup independently of token expiry.

Both flows resolve the hostname before token verification, enforce purpose-separated signatures and
size limits through the existing verifier, return private projections with no-store/no-referrer, and
preserve usable tokens across reload and mobile restoration. Private URLs never appear in staff
history or generic previews. A forwarded recovery link can reveal its prefilled email; email prefill
is not proof of identity. Existing provider safety suppressions remain authoritative.

## Concert ticket gifts

A paid single-concert order can grant admission through a separate `ticket_gift` link. The recipient
can see the concert, gift message, quantity, and existing scan credential. The receipt and payment
details stay with the buyer. Gift and Wallet reads recheck paid status on the hostname-resolved
Organization. Gift links expire after the later of seven days from issue or one day after the
concert. Email recovery issues the appropriate purpose for each paid order. Self-share gifts support
one verified recovery address. A separate half-hour `ticket_gift_claim` link confirms the pending
address by explicit POST against the stored nonce. Opening the email does not change the recovery
address.

## Performance Door Access QR

A Door Access QR uses `/door/{slug}#{code}` (ADR 0086). A rate-limited, hostname-scoped POST to
`/api/public/door/exchange` verifies the slug and SHA-256 digest of `{code}` against the active,
unrevoked, unexpired `ticket_door_access_links` row and returns a signed `ticket_door_access`
envelope bound to the Organization, Performance ID, nonce, and 24-hour-post-start expiry. Every
subsequent POST to `/api/public/door/orders`, `/api/public/door/scan`, and
`/api/public/door/will-call` resolves the Organization from the hostname first, verifies the signed
envelope, and rechecks live revocation, rotation nonce, expiry, and Performance status in the
Organization Durable Object. Responses exclude buyer email addresses and financial amounts, forbid
refunds and email resends, and use `no-store` and `no-referrer`; the `/door/*` shell uses
`no-referrer` and `noindex`.
