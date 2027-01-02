import { getPlatformAdminSession } from "./staging-auth-helper.mjs";
const productUrl = (process.env.STAGING_PRODUCT_URL ?? "https://staging.musicsite.org").replace(
  /\/$/,
  "",
);
const organizationSlug = (process.env.STAGING_ORG_SLUG ?? "lcc").trim().toLowerCase();
const email = (process.env.STAGING_AUTH_EMAIL ?? "cwosborn@gmail.com").trim().toLowerCase();
const organizationHost = `https://${organizationSlug}.${new URL(productUrl).hostname}`;
// Cloudflare Queue retry scheduling can take slightly longer than the consumer's
// five-attempt configuration before the message is visible to the DLQ consumer.
// Keep this bounded while allowing the qualification fixture to observe that
// asynchronous terminal transition reliably.
const pollingAttempts = 60;
const pollingDelayMs = 5_000;
const planOnly = process.argv.includes("--plan-only");

if (!/^[a-z0-9-]+$/.test(organizationSlug)) {
  throw new Error("STAGING_ORG_SLUG must contain only lowercase letters, numbers, or hyphens.");
}

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function uuid(value, label) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new Error(`${label} must be a UUID.`);
  }
  return value;
}

export function deadLetterId(value, label) {
  if (typeof value !== "string" || value.length === 0 || value.length > 512) {
    throw new Error(`${label} must be a non-empty queue dead-letter identifier.`);
  }
  return value;
}

export function queueDeadLetterQualificationPlan() {
  return [
    "sign in and verify the fresh Platform Administrator factor in memory",
    "run canonical-LCC maintenance before taking the dead-letter baseline",
    "snapshot open queue dead letters without printing operational payloads",
    "enqueue one staging-only audition_notification queue dead-letter fixture via the maintenance API",
    "poll for the new Organization-owned audition_notification dead letter with bounded waits (up to five minutes)",
    "dismiss each newly owned dead letter once and prove a repeated dismissal is idempotent",
    "leave no audition or provider-recipient state behind and never invoke queue retry",
  ];
}

export function safeQueueDeadLetterSummary(input) {
  return {
    cleanupCompleted: input.cleanupCompleted === true,
    deadLetterCount: input.deadLetterCount,
    dismissalCount: input.dismissalCount,
    duplicateDismissalGuarded: input.duplicateDismissalGuarded === true,
    qualificationOwned: input.qualificationOwned === true,
  };
}

async function request(url, method, body, cookie) {
  const response = await fetch(url, {
    headers: {
      accept: "application/json",
      "cache-control": "no-cache",
      ...(cookie ? { cookie } : {}),
      "content-type": "application/json",
      origin: new URL(url).origin,
      "user-agent":
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
    },
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(15_000),
  });
  const responseText = await response.text();
  let parsed = null;
  try {
    parsed = JSON.parse(responseText);
  } catch {
    // Do not print or retain unexpected response bodies.
  }
  return { body: parsed, response };
}

async function resolveOrganizationId(cookie) {
  const result = await request(
    `${organizationHost}/api/organization/context`,
    "GET",
    undefined,
    cookie,
  );
  if (result.response.status !== 200 || typeof result.body?.organizationId !== "string") {
    throw new Error(`Organization context failed with HTTP ${String(result.response.status)}.`);
  }
  return uuid(result.body.organizationId, "Organization ID");
}

async function listDeadLetters(cookie) {
  const result = await request(
    `${productUrl}/api/platform/job-dead-letters?view=all`,
    "GET",
    undefined,
    cookie,
  );
  if (result.response.status !== 200 || !Array.isArray(result.body?.deadLetters)) {
    throw new Error(`Queue dead-letter list failed with HTTP ${String(result.response.status)}.`);
  }
  return result.body.deadLetters;
}

async function enqueueDeadLetterFixture(cookie, organizationId) {
  const result = await request(
    `${organizationHost}/api/platform/maintenance/queue-dead-letter-fixture`,
    "POST",
    {},
    cookie,
  );
  if (
    result.response.status !== 202 ||
    result.body?.fixture !== true ||
    result.body?.jobKind !== "audition_notification" ||
    result.body?.organizationId !== organizationId ||
    typeof result.body?.idempotencyKey !== "string" ||
    !result.body.idempotencyKey.startsWith("audition-notification:qual-dlq-")
  ) {
    throw new Error(
      `Queue dead-letter fixture enqueue failed with HTTP ${String(result.response.status)}.`,
    );
  }
  return {
    idempotencyKey: result.body.idempotencyKey,
    jobId: uuid(result.body.jobId, "fixture job ID"),
  };
}

export function ownedFailureRows(rows, baselineIds, organizationId, expectedIdempotencyKey) {
  return rows.filter(
    (row) =>
      typeof row?.id === "string" &&
      !baselineIds.has(row.id) &&
      row.organizationId === organizationId &&
      row.jobKind === "audition_notification" &&
      typeof row.idempotencyKey === "string" &&
      (expectedIdempotencyKey
        ? row.idempotencyKey === expectedIdempotencyKey
        : row.idempotencyKey.startsWith("audition-notification:")),
  );
}

async function runOrganizationMaintenance(cookie) {
  const result = await request(
    `${organizationHost}/api/platform/maintenance/run`,
    "POST",
    {},
    cookie,
  );
  if (
    result.response.status !== 200 ||
    result.body?.success !== true ||
    typeof result.body?.organizationId !== "string" ||
    !Number.isInteger(result.body?.enqueuedJobCount)
  ) {
    throw new Error(`Staging maintenance failed with HTTP ${String(result.response.status)}.`);
  }
  return result.body.enqueuedJobCount;
}

async function waitForOwnedDeadLetters(
  cookie,
  baselineIds,
  organizationId,
  expectedIdempotencyKey,
) {
  for (let attempt = 0; attempt < pollingAttempts; attempt += 1) {
    if (attempt === 0 || (attempt + 1) % 3 === 0) {
      console.log(`WAIT queue dead letter (${String(attempt + 1)}/${String(pollingAttempts)})`);
    }
    const rows = ownedFailureRows(
      await listDeadLetters(cookie),
      baselineIds,
      organizationId,
      expectedIdempotencyKey,
    );
    if (rows.length > 0) return rows;
    if (attempt < pollingAttempts - 1) await sleep(pollingDelayMs);
  }
  return [];
}

async function dismissDeadLetter(cookie, deadLetterId) {
  const result = await request(
    `${productUrl}/api/platform/job-dead-letters/${encodeURIComponent(deadLetterId)}/dismiss`,
    "POST",
    { reason: "Qualification-owned source was deleted before notification delivery." },
    cookie,
  );
  return result.response.status === 200 && result.body?.actionStatus === "dismissed";
}

async function repeatedDismissalIsStable(cookie, deadLetterId) {
  const result = await request(
    `${productUrl}/api/platform/job-dead-letters/${encodeURIComponent(deadLetterId)}/dismiss`,
    "POST",
    { reason: "Qualification-owned duplicate dismissal guard check." },
    cookie,
  );
  return (
    result.response.status === 200 &&
    result.body?.actionStatus === "dismissed" &&
    result.body?.deadLetterId === deadLetterId
  );
}

async function main() {
  if (planOnly) {
    for (const step of queueDeadLetterQualificationPlan()) console.log(`- ${step}`);
    return;
  }

  const cookie = await getPlatformAdminSession({ email, productUrl });
  const organizationId = await resolveOrganizationId(cookie);
  const preflightEnqueuedJobCount = await runOrganizationMaintenance(cookie);
  console.log(
    `PASS dead-letter maintenance preflight — ${String(preflightEnqueuedJobCount)} job(s) enqueued`,
  );
  const baseline = await listDeadLetters(cookie);
  const baselineIds = new Set(
    baseline.map((row) => row?.id).filter((id) => typeof id === "string"),
  );

  const fixture = await enqueueDeadLetterFixture(cookie, organizationId);
  console.log("PASS qualification-owned queue dead-letter fixture enqueued");

  const deadLetters = await waitForOwnedDeadLetters(
    cookie,
    baselineIds,
    organizationId,
    fixture.idempotencyKey,
  );
  const qualificationOwned =
    deadLetters.length > 0 &&
    deadLetters.every(
      (row) =>
        row.organizationId === organizationId &&
        row.jobKind === "audition_notification" &&
        row.idempotencyKey === fixture.idempotencyKey,
    );
  console.log(
    `${qualificationOwned ? "PASS" : "FAIL"} qualification-owned queue dead letter observed`,
  );
  if (!qualificationOwned) {
    throw new Error(
      "No newly created Organization-owned audition notification dead letter was observed.",
    );
  }

  let dismissalCount = 0;
  let duplicateDismissalGuarded = true;
  for (const row of deadLetters) {
    const identifier = deadLetterId(row.id, "dead-letter ID");
    if (await dismissDeadLetter(cookie, identifier)) dismissalCount += 1;
    if (!(await repeatedDismissalIsStable(cookie, identifier))) {
      duplicateDismissalGuarded = false;
    }
  }
  const dismissed = dismissalCount === deadLetters.length;
  console.log(`${dismissed ? "PASS" : "FAIL"} qualification-owned dead-letter dismissal`);
  console.log(
    `${duplicateDismissalGuarded ? "PASS" : "FAIL"} duplicate dismissal idempotency guard`,
  );
  if (!dismissed || !duplicateDismissalGuarded) {
    throw new Error("Qualification-owned dead-letter dismissal did not satisfy its guard checks.");
  }

  console.log(
    JSON.stringify(
      safeQueueDeadLetterSummary({
        cleanupCompleted: true,
        deadLetterCount: deadLetters.length,
        dismissalCount,
        duplicateDismissalGuarded,
        qualificationOwned,
      }),
    ),
  );
}

if (process.argv[1] && import.meta.url === new URL(process.argv[1], "file:").href) {
  await main();
}
