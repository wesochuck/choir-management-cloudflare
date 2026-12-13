# Cloudflare Application Goal Contract

## Outcome

Operate and maintain the standalone `choir-management-cloudflare` multi-tenant application through a
production-ready permanent staging deployment. Deliver high reliability, strict tenant isolation,
responsive and accessible web interfaces, and robust provider integrations on Cloudflare Workers,
Durable Objects, and D1. Legacy parity tracking has been retired (ADR 0049); contemporary Cloudflare
code, contracts, tests, and ADRs are authoritative. The active deployment target is permanent
staging. Do not launch production without explicit authorization and an updated goal contract.

## Authorized Production Promotion

On December 12, 2026, the user authorized promoting staging release
`89289dcd00eda50a6dc445196f2e63fe84cbd102` to the existing production environment. Use the retained
staging artifact and matching lockfile after authenticated staging qualification and production
preflight. Retain the prior Worker version for rollback and verify the exact production build,
health, and readiness. Permanent staging remains the default deployment target.

For `89289dcd`, the user approved keeping the existing production Stripe configuration. The
production Worker has no separate live Stripe v2 Event Destination signing secret.

On December 11, 2026, the user authorized promoting staging release
`69cfeb422e05f4fbd37cb62967c4461083a46094` to the existing production environment. Promote the
retained staging artifact and lockfile after authenticated staging qualification and production
preflight. Retain the prior production Worker version and verify the exact deployed build, health,
and readiness. Permanent staging remains the default deployment target.

For `69cfeb42`, the user approved proceeding with the existing production Stripe configuration. The
production Worker has no separate live Stripe v2 Event Destination signing secret.

The user approved promoting staging release `9bbde80ffa2ab6462d38a0f9ff21109e32d74067` to the
existing production environment. Promotion depends on passing authenticated staging qualification,
verifying the retained staging artifact and lockfile, and completing the production preflight in the
[production runbook](../runbooks/production-deployment.md). Retain the prior production Worker
version and verify the promoted build, health, and readiness. Permanent staging remains the default
deployment target.

For `9bbde80f`, the user approved using the existing production Stripe configuration. A distinct
live Stripe v2 Event Destination signing secret is not configured on the production Worker.

On December 2, 2026, the user approved promoting staging release
`1023e53261ea87a07d5bf8eaf561b764c4c83fae` to the existing production environment. The production
runbook's qualification and preflight requirements apply to this promotion. Use the retained staging
artifact and lockfile, independently verify production resources and secrets, retain the prior
Worker version for rollback, and verify production health, readiness, and the deployed build
version. Permanent staging remains the default deployment target.

The user approved using the existing production Stripe configuration for this release while the
status of a separate live Stripe v2 Event Destination is unverified.

The November 29, 2026, production promotion of `64aa51162426a4b1e2370fd5cf4161f1e40adbce` returned
HTTP 200 for production health and readiness, and the health endpoint reported the exact approved
build. See the
[verified production promotion](../runbooks/production-deployment.md#verified-promotion-of-64aa511)
for artifact provenance and the rollback Worker version.

## Required Execution

1. Read `AGENTS.md`, this goal contract, `docs/goal/READINESS.md`, `CONTEXT.md`, and accepted ADRs
   under `docs/adr/`.
2. Follow strict development iteration and canonical qualification gates (`npm run check:ci`,
   `npm run check:release`).
3. Maintain route integrity with `npm run check:routes` whenever API endpoints change.
4. Keep staging qualification suites functional and validated (`npm run qualify:staging:all`).
5. Keep this repository's CI, tests, builds, deployment, and runtime fully standalone.
6. Use local/fake external effects until an explicitly configured staging gate requires real
   Cloudflare primitives or provider sandbox/test modes.
7. Continue through safe implementation and verification. Pause only for interactive authorization,
   secure secret entry, absent external entitlement/permission, or a genuinely product-changing
   decision not resolved by accepted ADRs.

## Hard Constraints

- One Organization is the tenant and operational authorization boundary.
- Control-plane D1, per-Organization SQLite Durable Objects, Organization-scoped R2, derived KV
  routing cache, Queues, Workflows, and per-Organization alarms retain the responsibilities defined
  in architecture ADRs.
- The web frontend uses repository-owned Radix-based primitives (`@choir/ui`) and maintains
  accessible, responsive behavior.
- Strict TypeScript, forward-only expand/contract migrations, bounded network work, idempotent
  external effects, secret redaction, accessibility, responsive behavior, and tenant-isolation
  testing are mandatory.
- Staging and production are isolated. Production promotion requires the identical staging-qualified
  commit and lockfile and explicit approval for the release.

## Completion Criteria

Operating criteria are satisfied when: permanent staging is healthy on real Cloudflare primitives
and provider sandbox/test modes; supported scale, tenant isolation, custom-domain behavior, platform
email, queues/dead letters, Stripe/Brevo webhooks, exports, schedulers, observability, migrations,
security checks, dependency audit, and qualification suites (`npm run qualify:staging:all`) pass; no
unresolved critical/high security finding remains; and production resources remain isolated.

## Goal Invocation

Use a short persistent objective that points here:

> Execute `docs/goal/GOAL.md`. Treat its outcome, constraints, and criteria as the persistent
> definition of done. Keep `docs/goal/READINESS.md` current, continue autonomously through safe
> work, and limit production actions to explicitly authorized releases.
