# Permanent Staging Deployment Runbook

The sole staging release path runs locally from an authenticated maintainer workstation. GitHub
Actions is disabled; the local command requires complete release qualification before deployment.
This path does not authorize a production deployment.

## Publish a local commit to staging

When authorized to push and deploy, commit locally on clean `main`, then run

```bash
npm run release:publish -- --staging --yes
```

The command checks the branch, remote ancestry, installation, lockfile, Chromium launch and Wrangler
staging access. It uses saved Wrangler OAuth for this invocation. If that sign-in fails, check
`env -u CLOUDFLARE_API_TOKEN npx --no-install wrangler whoami` in your own terminal. The command
runs the full gate once, verifies reusable evidence, pushes exactly that commit without force,
verifies evidence and remote state again and calls the guarded staging command. It never commits
changes or promotes production. A failure after push leaves the commit published. Check the remote
and staging status before retrying the individual deployment step below.

## Inspect releases

| Command                                | What it checks                                                                                                                                                              |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run release:status`               | Local Git state, reusable qualification, last receipts, live production and staging health versions, staging Worker identity, artifact integrity and authenticated evidence |
| `npm run release:status -- --offline`  | Local checks only, using the latest staging receipt. The remote-tracking ref and receipts may be stale                                                                      |
| `npm run release:history`              | Last 30 local runs, elapsed times, long and failed steps, browser retries and recurring failures by project and source location                                             |
| `npm run release:cleanup -- --dry-run` | Potential cleanup candidates. This tool has no deletion mode                                                                                                                |

Timing data starts with the first run of the new tooling. It is stored locally under
`.wrangler/releases/history/` and never authorizes deployment. Overlapping durations are not
additive. Use `npm run check:release -- --serial` for troubleshooting on a constrained machine. That
command performs the same checks and invalidates prior qualification like every explicit run.

The cleanup preview retains the ten most recent staging releases, the last 30 days, every production
release, the current authenticated candidate, known rollback versions of protected releases and
unclassified directories. The preview uses local records. Verify actual live versions and rollback
requirements separately before authorizing any removal.

## Deploy an already published commit

1. Sign in to the correct Cloudflare account with Wrangler. Keep credentials in Wrangler's supported
   encrypted profile or keyring; never place them in the repository.
2. Ensure `main` is clean, pushed, and exactly synchronized with `origin/main`.
3. Run:

   ```bash
   npm run release:staging -- --yes
   ```

   `npm run deploy:staging -- --yes` remains an alias for the same implementation.

The command refuses a dirty tree, a branch other than `main`, or a local commit that differs from
`origin/main`. It reuses a matching recent successful `npm run check:release` qualification, or runs
the complete gate (browser-free CI plus the Chromium E2E suite) when evidence is unavailable or
invalid. It copies and verifies the qualified build as one immutable release artifact, verifies the
staging email-feedback subscription, captures the active rollback version, applies forward-only D1
migrations and version-external triggers, uploads an inactive Worker Version, and only then shifts
staging traffic.

After promotion it qualifies the exact `BUILD_VERSION`, direct Worker health and readiness, both
seeded Organization hosts, and the safe anonymous API boundary. Up to four consecutive anonymous GET
probes run concurrently. Other methods and authenticated checks stay sequential. Every route and
seeded host keeps the same expected outcome. A real qualification failure shifts traffic back to the
captured Worker Version. The script checks that the restored version serves 100% of traffic and that
direct Worker health and readiness recover. It also checks the previous build when the pre-deploy
health probe could identify it. Failed attempts that reach migrations retain a local report under
`.wrangler/releases/failed-staging/` with the migration, trigger, and rollback states. A `started`
step may have partially applied and needs inspection. Only a complete success retains the qualified
bytes under `.wrangler/releases/artifacts/<sha>/` and writes a separate staging receipt
`.wrangler/releases/staging-<sha>.json` tying together the commit SHA, lockfile hash, artifact
manifest hash, staging Worker version and deployment IDs, `BUILD_VERSION`, release-gate evidence,
and qualification time. Failed or rolled-back attempts never create a promotable receipt, and a
second staging run for the same SHA replaces the persistent artifact only after its own successful
qualification. The temporary build directory is removed afterward. All release records under
`.wrangler/releases/` are ignored by Git and must never contain secrets.

`npm run check:ci` is the browser-free subset of qualification. `npm run check:release` is the full
standalone release qualification command (check:ci plus the Playwright Chromium E2E suite); run it
before any promotion that does not go through the staging deploy command below.

### Reusing local release checks

After a successful full gate on a clean committed checkout, `check:release` saves
`.wrangler/releases/qualification.json`. Deployment can reuse this record for four hours measured
from the start of the gate, including time spent running checks. It verifies the same checkout,
commit, lockfile, Node version/platform, dependency installation identity, build/test environment,
local `.env*`/`.dev.vars*` configuration, and the complete Worker/web artifact file hashes. Local
configuration values are hashed; their contents are never saved in the record. A changed commit,
dirty tree (including untracked files), dependency reinstall, missing/changed build files, invalid
record, or expired evidence causes the entire gate to run again. Copying artifacts for upload
rehashes them against the qualification record before any hosted resource is changed.

An explicit `npm run check:release` always runs every check and invalidates old evidence before
starting, so a failed rerun cannot reuse an earlier success. A successful run on uncommitted work
does not create reusable evidence. Commit first, run `npm run check:release`, push, then deploy to
avoid repeating qualification. The record is local to that checkout; a different machine must
qualify independently. It is a trusted workstation cache, not a signed attestation of dependency
contents or authorization to deploy.

The normal feature-to-staging sequence is:

1. Run focused tests and relevant static/browser checks while developing.
2. Commit the candidate locally; do not push yet.
3. Run `npm run check:release` once on that clean commit. It already includes `check:ci`, the
   deployable build, integration tests, and desktop/mobile Chromium tests. Workerd and Chromium
   overlap only after the build passes verification. Both must finish successfully. Playwright
   serves the web assets from that build and uses a fresh local Worker state directory. If it fails,
   fix and commit the changes, then qualify the new clean commit.
4. Push the qualified commit to `main`.
5. When staging deployment is authorized, run `npm run deploy:staging -- --yes` from the same
   checkout within the four-hour window. Look for “Reusing verified check:release evidence”.

Standalone qualification and staging deployment share effective release build defaults through
`scripts/release-environment.mjs`, including `VITE_PRACTICE_LOUDNESS_ENABLED=true`. An explicit
value (including `false`) takes precedence and must match across qualification and deployment. Do
not reinstall dependencies, rebuild artifacts, or change build/test settings between these steps
unless you intend to qualify again. No extra manual full-gate invocation is needed before deployment
when the receipt still matches.

When evidence cannot be reused, the command reports the affected input categories (such as commit,
dependency installation, local configuration, or build/test environment), expiration, missing
evidence/artifacts, or artifact verification failure. Diagnostics never print configuration values.

To force fresh checks during deployment:

```bash
npm run deploy:staging -- --yes --force-release-checks
```

Fresh checkout/remote checks, Cloudflare identity and email configuration checks, migrations,
trigger updates, deployed-build API qualification, and rollback readiness always run. Reuse skips
the local full gate and the Chromium installation check; it never substitutes for staging health
qualification and never creates a production-promotable staging receipt by itself.

Routes, queue consumers, schedules, and Workflow triggers are not Worker-versioned. Automatic code
rollback cannot revert those settings. Keep trigger changes backward compatible and follow
`docs/runbooks/rollback.md` if a trigger change is the source of an incident.

Do not use `wrangler deploy` for promotion. Do not point the local command at the production
environment. Production promotion reuses the retained staging artifact via
`npm run release:promote -- --yes` (see `docs/runbooks/production-deployment.md`) and never
rebuilds; staging success alone never promotes production automatically.

## Authentication cookie compatibility

Staging uses the `choir-management-staging` cookie namespace, scoped to the staging product domain.
It ignores older `choir-management` cookies, including cookies inherited from a parent domain, so
stale browser state cannot mask a new staging sign-in. Local and production cookie names are
unchanged. The first promotion of this namespace requires existing staging users to sign in once;
clearing browser storage is unnecessary. Passkey registrations and account data are unchanged.

There is no database migration. Rolling back to a version using the previous namespace may require
another sign-in; older cookies are deliberately left untouched to avoid modifying parent-domain
sessions. Staging qualification helpers recognize both namespaces and verify the session with the
server before reusing cached credentials.
