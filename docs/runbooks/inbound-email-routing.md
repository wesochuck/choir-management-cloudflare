# Inbound Email Routing Runbook (Email-In Group Aliases)

This runbook documents the Cloudflare Email Routing configuration required for **Email-In Group
Aliases** (ADR 0087). Verify current Cloudflare Email Routing documentation before changing hosted
zone settings.

## Architecture Summary

- Email-In Group Aliases use RFC 5233 subaddressing (`+tag`) on a single literal routing address per
  environment so staging and production stay isolated on the shared `musicsite.org` zone:
  - **Staging:** `groups@staging.musicsite.org` → Worker `choir-management-cloudflare-staging`
  - **Production (only when explicitly authorized):** `groups@musicsite.org` → Worker
    `choir-management-cloudflare-production`
- Individual organization and event aliases are resolved dynamically in D1
  (`inbound_email_alias_routes`) and the Organization Durable Object (`inbound_email_aliases`). No
  per-organization or per-event Cloudflare Email Routing rules or DNS records are needed.

## Staging Setup Procedure

1. Confirm Email Routing is enabled on the `musicsite.org` zone (and subdomain
   `staging.musicsite.org` has Cloudflare Email Routing MX records active).
2. Enable **Subaddressing (`+` tag support)** on the zone's Email Routing settings:
   - Dashboard: **Compute & AI → Email Service → Email Routing → Settings** → enable subaddressing
     (or verify `support_subaddress: true` via the Cloudflare Email Routing settings API).
3. Deploy the staging Worker release containing the exported `email()` handler via the guarded
   staging deployment process (`npm run deploy:staging -- --yes`).
4. Create the single literal routing rule for staging:
   - Custom address: `groups@staging.musicsite.org`
   - Action: **Send to a Worker**
   - Destination Worker: `choir-management-cloudflare-staging`
   - Status: Enabled
5. Verify end-to-end on a staging test Organization:
   - Create an Email-In alias for a test event with allowlisted QA recipients.
   - Send a test email (with a small PDF attachment) from a verified staging Owner/Admin email
     address to `groups+<tag>@staging.musicsite.org`.
   - Confirm:
     - Confirmation receipt arrives at the sender's inbox.
     - Allowlisted QA recipients receive the branded email with `Reply-To` pointing to the sender
       and the PDF attachment intact.
     - The message appears in **Communications → Messages** with the Email-In indicator.
     - Sending from an unauthorized address is rejected at SMTP level with no bounce backscatter.

## Rollback

- Disable the `groups@staging.musicsite.org` Email Routing rule in Cloudflare Dashboard/API to
  immediately halt inbound email intake without affecting outbound Cloudflare Email Sending or
  existing Communications workflows.
- Code rollback to a prior Worker version is safe: D1 migration `0029` and Organization schema
  migration `168` are additive.

## Production Boundary

Do not create or modify `groups@musicsite.org` or any production Email Routing rule without explicit
production release authorization and an updated goal contract.
