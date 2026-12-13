# 0085. Run independent local suites concurrently and verify authenticated staging before promotion

Status: Accepted

Date: 2026-12-12

## Context

Workerd and Playwright accounted for about 90% of the last sequential release check. Both consume
the verified build and run with separate local state. The production runbook also requires
authenticated qualification, while the staging deployment receipt records only deployment and
anonymous verification.

## Decision

Amend ADRs 0013 and 0051. Keep strict CI browser-free when invoked alone. Full qualification runs
the same steps and adds Chromium alongside Workerd after build verification. Wait for both suites
and recheck the original artifact before recording reusable evidence. Serial diagnostics use the
same checks. Keep the existing four-hour limit, clean commit requirement, fresh hosted checks and
staging-only reuse.

Allow one explicitly confirmed command to qualify, push the exact commit and call guarded staging
deployment. Run up to four consecutive anonymous GET probes concurrently, keeping other methods
exclusive. Preserve tenant coverage and status expectations.

Require a second, local receipt from a complete authenticated staging run for all production entry
points. Bind evidence to the staged commit, Worker version, deployment identity, staging timestamp,
lockfile and artifact manifest. Recheck live staging and artifact identity before and after the
suite. Full reruns replace previous proof. Filtered diagnostics cannot grant it. Production always
promotes the retained artifact and still requires separate authorization.

## Consequences

Old staging deployments require a successful authenticated run before promotion. Receipts and timing
history remain local to the trusted workstation. History and cleanup previews cannot authorize
deployment. No hosted migration is required. Use serial qualification if resource contention is
observed. Reverting these scripts does not change hosted versions or data. Continue to require full
authenticated qualification even if reverting to older tooling.
