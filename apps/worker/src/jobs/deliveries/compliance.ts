import { BOOKKEEPING_REVIEW_TASK_TEMPLATE_KEY } from "@choir/contracts";
import { formatCommunicationCalendarDate } from "@choir/domain";
import { queueAutomatedOrganizationCommunication } from "../../organization/organizationCommunications";
import { organizationStoreStub } from "../../organization/rpc/client";
import type { DeliveryJob } from "../contracts";
import type { JobConsumerEnv } from "./shared";
import { deliveryOrigin, readOrganizationBrandingConfig } from "./shared";

interface DueComplianceTask {
  readonly description: string;
  readonly id: string;
  readonly isBookkeepingReview: boolean;
  readonly lastCompletedDate: string | null;
  readonly nextDueDate: string;
  readonly referenceUrl: string | null;
  readonly responsibleEmail: string | null;
  readonly responsibleName: string | null;
  readonly responsibleNeedsReassignment: boolean;
  readonly source: string;
  readonly title: string;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function resolveResponsibleDisplay(
  env: JobConsumerEnv,
  organizationId: string,
  membershipId: string | null,
): Promise<{
  readonly email: string | null;
  readonly name: string | null;
  readonly needsReassignment: boolean;
}> {
  if (!membershipId) return { email: null, name: null, needsReassignment: false };
  if (!env.CONTROL_DB) {
    throw new Error("CONTROL_DB is required for nonprofit compliance notification delivery.");
  }
  const row = await env.CONTROL_DB.prepare(
    `SELECT u.email AS email, u.name AS name, m.role AS role
     FROM member m
     JOIN user u ON u.id = m.userId
     WHERE m.id = ? AND m.organizationId = ? LIMIT 1`,
  )
    .bind(membershipId, organizationId)
    .first<{ readonly email: string; readonly name: string | null; readonly role: string }>();
  if (!row || (row.role !== "owner" && row.role !== "admin")) {
    return { email: null, name: null, needsReassignment: true };
  }
  const name = row.name?.trim();
  const email = row.email.trim();
  if (!name || !email) return { email: null, name: null, needsReassignment: true };
  return { email, name, needsReassignment: false };
}

async function resolveEligibleComplianceTask(
  env: JobConsumerEnv,
  job: DeliveryJob,
): Promise<DueComplianceTask | null> {
  const parts = job.idempotencyKey.split(":");
  // New: nonprofit-compliance:{org}:{taskId}:{due}:{occurrence}
  // Legacy: nonprofit-compliance:{org}:{kind}:{due}:{occurrence}
  const taskIdOrKind = parts[2];
  const cycleDueDate = parts[3];
  if (!taskIdOrKind || !cycleDueDate) return null;

  const stub = organizationStoreStub(env, job.organizationId);
  const compliance = await stub.readNonprofitCompliance();

  const isUuid = UUID_PATTERN.test(taskIdOrKind);
  const task = isUuid
    ? compliance.tasks.find((candidate) => candidate.id === taskIdOrKind)
    : compliance.tasks.find((candidate) => candidate.kind === taskIdOrKind);

  if (!task || !task.applicable || !task.nextDueDate || task.nextDueDate !== cycleDueDate) {
    return null;
  }
  if (task.archived) return null;
  const source = task.source;
  const isBookkeepingReview =
    task.kind === BOOKKEEPING_REVIEW_TASK_TEMPLATE_KEY ||
    task.templateKey === BOOKKEEPING_REVIEW_TASK_TEMPLATE_KEY;
  if (source !== "custom" && !isBookkeepingReview && !compliance.enabled) {
    return null;
  }

  const responsible = await resolveResponsibleDisplay(
    env,
    job.organizationId,
    task.responsibleMembershipId,
  );

  return {
    description: task.description,
    id: task.id,
    isBookkeepingReview,
    lastCompletedDate: task.lastCompletedDate,
    nextDueDate: task.nextDueDate,
    referenceUrl: task.referenceUrl,
    responsibleEmail: responsible.email,
    responsibleName: responsible.name,
    responsibleNeedsReassignment: responsible.needsReassignment,
    source,
    title: task.title,
  };
}

interface AdministratorRecipientsResult {
  readonly profileIds: readonly string[];
  readonly recipients: readonly {
    readonly email: string;
    readonly name: string;
    readonly phone: string;
    readonly profileId: string;
  }[];
}

function collectAdministratorRecipient(
  row: {
    readonly email: string;
    readonly name: string | null;
    readonly profileId: string | null;
    readonly role: string;
    readonly treasurer: number;
  },
  includeTreasurers: boolean,
  seenEmails: Set<string>,
  recipients: {
    readonly email: string;
    readonly name: string;
    readonly phone: string;
    readonly profileId: string;
  }[],
  profileIds: Set<string>,
): void {
  const profileId = typeof row.profileId === "string" ? row.profileId.trim() : "";
  if (profileId) {
    profileIds.add(profileId);
  }
  const isTreasurer = row.role === "treasurer" || row.treasurer === 1;
  const eligibleWithoutProfile = includeTreasurers && isTreasurer;
  if (typeof row.email !== "string") return;
  const email = row.email.trim().toLowerCase();
  if (!email || (!profileId && !eligibleWithoutProfile) || seenEmails.has(email)) return;

  const trimmedName = row.name?.trim();
  const name = trimmedName && trimmedName.length > 0 ? trimmedName : "Choir Administrator";
  seenEmails.add(email);
  recipients.push({
    email,
    name,
    phone: "",
    profileId,
  });
}

async function resolveAdministratorRecipients(
  env: JobConsumerEnv,
  organizationId: string,
  options: { readonly includeTreasurers?: boolean } = {},
): Promise<AdministratorRecipientsResult> {
  if (!env.CONTROL_DB) {
    throw new Error("CONTROL_DB is required for nonprofit compliance notification delivery.");
  }

  const includeTreasurers = Boolean(options.includeTreasurers);
  const query = includeTreasurers
    ? `SELECT u.email AS email, u.name AS name, m.profileId AS profileId, m.role AS role, m.treasurer AS treasurer
       FROM member m
       JOIN user u ON u.id = m.userId
       WHERE m.organizationId = ?
         AND (m.role IN ('owner', 'admin', 'treasurer') OR m.treasurer = 1)`
    : `SELECT u.email AS email, u.name AS name, m.profileId AS profileId, m.role AS role, 0 AS treasurer
       FROM member m
       JOIN user u ON u.id = m.userId
       WHERE m.organizationId = ?
         AND m.role IN ('owner', 'admin')`;

  const result = await env.CONTROL_DB.prepare(query).bind(organizationId).all<{
    readonly email: string;
    readonly name: string | null;
    readonly profileId: string | null;
    readonly role: string;
    readonly treasurer: number;
  }>();

  const seenEmails = new Set<string>();
  const recipients: {
    readonly email: string;
    readonly name: string;
    readonly phone: string;
    readonly profileId: string;
  }[] = [];
  const profileIds = new Set<string>();
  for (const row of result.results) {
    collectAdministratorRecipient(row, includeTreasurers, seenEmails, recipients, profileIds);
  }
  return { profileIds: [...profileIds], recipients };
}

function buildComplianceReminderMarkdown(
  organizationName: string,
  task: DueComplianceTask,
  taskUrl: string,
): string {
  const responsibleLine = task.responsibleNeedsReassignment
    ? `Needs reassignment (previously assigned administrator is no longer eligible)`
    : task.responsibleName && task.responsibleEmail
      ? `${task.responsibleName} (${task.responsibleEmail})`
      : `Unassigned`;
  const lines = [
    `## Compliance reminder due`,
    ``,
    `**${organizationName}** has a compliance reminder that still needs to be completed.`,
    ``,
    `- **Requirement:** ${task.title}`,
    `- **Due date:** ${formatCommunicationCalendarDate(task.nextDueDate)}`,
    `- **Last completed:** ${task.lastCompletedDate ? formatCommunicationCalendarDate(task.lastCompletedDate) : "Not recorded"}`,
    `- **Responsible:** ${responsibleLine}`,
    `- **Reminder cadence:** Weekly until marked complete`,
    ``,
    `[Review task and mark completed](${taskUrl})`,
    ``,
    `Sign in with your Organization Owner or Administrator account to record completion.`,
  ];
  if (task.responsibleNeedsReassignment) {
    lines.push(
      ``,
      `The designated responsible administrator is no longer an eligible Owner or Administrator. ` +
        `Please assign a current Owner or Administrator. This reminder was still sent to all currently eligible Owners and Administrators.`,
    );
  }
  if (task.description && task.description.trim().length > 0) {
    lines.push(``, `**Notes:** ${task.description.trim()}`);
  }
  if (task.referenceUrl && task.referenceUrl.trim().length > 0) {
    lines.push(``, `**Reference:** ${task.referenceUrl.trim()}`);
  }
  lines.push(
    ``,
    `Open Organization Settings → Compliance & deadlines to mark the filing complete or update its due date according to the date stored in Choir Management. ` +
      `The app tracks Organization-entered deadlines; it does not determine whether a filing is legally required.`,
  );
  return lines.join("\n");
}

export async function deliverComplianceReminderJob(
  env: JobConsumerEnv,
  job: DeliveryJob,
): Promise<void> {
  const task = await resolveEligibleComplianceTask(env, job);
  if (!task) {
    return;
  }

  const adminRecipients = await resolveAdministratorRecipients(env, job.organizationId, {
    includeTreasurers: task.isBookkeepingReview,
  });
  if (adminRecipients.recipients.length === 0) {
    console.warn(`No active owners or administrators found for organization ${job.organizationId}`);
    return;
  }

  const branding = await readOrganizationBrandingConfig(env, job.organizationId);
  const origin = await deliveryOrigin(env, job.organizationId, { unsubscribeUrl: null });
  const organizationName = branding.organizationName
    ? branding.organizationName
    : "Choir Management";

  const subject = `Action required: ${task.title} is due`;
  const taskUrl = new URL("/admin/settings", origin);
  taskUrl.searchParams.set("tab", "compliance");
  taskUrl.searchParams.set("task", task.id);
  const signInUrl = new URL("/login", origin);
  signInUrl.searchParams.set("returnTo", `${taskUrl.pathname}${taskUrl.search}`);
  const contentMarkdown = buildComplianceReminderMarkdown(organizationName, task, signInUrl.href);

  if (adminRecipients.profileIds.length > 0) {
    const stub = organizationStoreStub(env, job.organizationId);
    const responsibleDisplay = task.responsibleNeedsReassignment
      ? "Needs reassignment"
      : task.responsibleName && task.responsibleEmail
        ? `${task.responsibleName} (${task.responsibleEmail})`
        : "Unassigned";
    const body = `Due ${task.nextDueDate}. Responsible: ${responsibleDisplay}.`;
    const destinationPath = `/admin/settings?tab=compliance&task=${encodeURIComponent(task.id)}`;
    await stub.recordComplianceInboxNotices({
      body,
      cycleDueDate: task.nextDueDate,
      destinationPath,
      idempotencyKey: job.idempotencyKey,
      occurredAt: new Date().toISOString(),
      profileIds: adminRecipients.profileIds,
      taskId: task.id,
      title: subject,
    });
  }

  const profileRecipients = adminRecipients.recipients.filter(
    (recipient) => recipient.profileId.trim().length > 0,
  );
  if (profileRecipients.length === 0) {
    console.warn(
      `No profile-backed recipients found for compliance reminder in organization ${job.organizationId}`,
    );
    return;
  }

  await queueAutomatedOrganizationCommunication(
    env,
    {
      actorUserId: "system:scheduler",
      organizationId: job.organizationId,
      organizationOrigin: origin,
      requestId: job.jobId,
    },
    {
      contentMarkdown,
      dedupeKey: `compliance-reminder:${job.idempotencyKey}`,
      eventId: null,
      recipients: profileRecipients,
      subject,
    },
  );
}
