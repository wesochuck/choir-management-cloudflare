import { formatCommunicationCalendarDate } from "@choir/domain";
import { deliverOrganizationCommunication } from "../../communications/provider";
import { organizationStoreStub } from "../../organization/rpc/client";
import type { DeliveryJob } from "../contracts";
import type { JobConsumerEnv } from "./shared";
import {
  deliveryOrigin,
  readOrganizationBrandingConfig,
  readOrganizationEmailSenderConfig,
} from "./shared";

interface DueComplianceTask {
  readonly description: string;
  readonly id: string;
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
  if (source !== "custom" && !compliance.enabled) {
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
  readonly recipients: Map<string, string>;
}

async function resolveAdministratorRecipients(
  env: JobConsumerEnv,
  organizationId: string,
): Promise<AdministratorRecipientsResult> {
  if (!env.CONTROL_DB) {
    throw new Error("CONTROL_DB is required for nonprofit compliance notification delivery.");
  }

  const result = await env.CONTROL_DB.prepare(
    `SELECT u.email AS email, u.name AS name, m.profileId AS profileId
     FROM member m
     JOIN user u ON u.id = m.userId
     WHERE m.organizationId = ?
       AND m.role IN ('owner', 'admin')`,
  )
    .bind(organizationId)
    .all<{
      readonly email: string;
      readonly name: string | null;
      readonly profileId: string | null;
    }>();

  const recipients = new Map<string, string>();
  const profileIds = new Set<string>();
  for (const row of result.results) {
    if (typeof row.email === "string" && row.email.trim().length > 0) {
      const email = row.email.trim().toLowerCase();
      const trimmedName = row.name?.trim();
      const name = trimmedName && trimmedName.length > 0 ? trimmedName : "Choir Administrator";
      if (!recipients.has(email)) {
        recipients.set(email, name);
      }
    }
    if (typeof row.profileId === "string" && row.profileId.trim().length > 0) {
      profileIds.add(row.profileId.trim());
    }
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

async function recordComplianceReminderEmailSummary(
  env: JobConsumerEnv,
  input: {
    readonly failedCount: number;
    readonly jobId: string;
    readonly organizationId: string;
    readonly sentCount: number;
    readonly subject: string;
    readonly taskId: string;
  },
): Promise<void> {
  if (input.sentCount === 0 && input.failedCount === 0) return;
  await organizationStoreStub(env, input.organizationId).recordTransactionalEmailLog({
    automatic: true,
    href: `/admin/settings?tab=compliance&task=${encodeURIComponent(input.taskId)}`,
    id: input.jobId,
    kind: "compliance_reminder",
    organizationId: input.organizationId,
    recipientCount: input.sentCount > 0 ? input.sentCount : input.failedCount,
    status: input.sentCount > 0 ? "sent" : "failed",
    subject: input.subject,
  });
}

async function sendComplianceReminderEmails(
  env: JobConsumerEnv,
  input: {
    readonly branding: Awaited<ReturnType<typeof readOrganizationBrandingConfig>>;
    readonly contentMarkdown: string;
    readonly idempotencyKey: string;
    readonly jobId: string;
    readonly logoUrl: string | null;
    readonly organizationId: string;
    readonly organizationName: string;
    readonly recipients: ReadonlyMap<string, string>;
    readonly senderConfig: Awaited<ReturnType<typeof readOrganizationEmailSenderConfig>>;
    readonly subject: string;
    readonly taskId: string;
  },
): Promise<void> {
  let sentCount = 0;
  let failedCount = 0;
  for (const [email, name] of input.recipients.entries()) {
    // Provider routes identify one recipient in one occurrence, including across job retries.
    // Hash the tuple to keep the key bounded and avoid embedding recipient addresses in logs.
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(JSON.stringify([input.organizationId, input.idempotencyKey, email])),
    );
    const sourceId = Array.from(new Uint8Array(digest), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
    const deliveryResult = await deliverOrganizationCommunication(env, {
      channel: "email",
      contentMarkdown: input.contentMarkdown,
      deliveryId: crypto.randomUUID(),
      destination: email,
      fromName: input.senderConfig.fromName ?? undefined,
      messageId: input.jobId,
      organizationId: input.organizationId,
      organizationLogoUrl: input.logoUrl,
      organizationName: input.organizationName,
      physicalAddress: input.branding.physicalAddress,
      recipientName: name,
      replyTo: input.senderConfig.replyTo ?? undefined,
      sendingDomain: input.senderConfig.sendingDomain ?? undefined,
      sourceId,
      sourceKind: "compliance_reminder",
      subject: input.subject,
      unsubscribeUrl: null,
    });
    if (deliveryResult.status === "sent") sentCount += 1;
    else if (deliveryResult.status === "failed") failedCount += 1;
  }
  await recordComplianceReminderEmailSummary(env, {
    failedCount,
    jobId: input.jobId,
    organizationId: input.organizationId,
    sentCount,
    subject: input.subject,
    taskId: input.taskId,
  });
}

export async function deliverComplianceReminderJob(
  env: JobConsumerEnv,
  job: DeliveryJob,
): Promise<void> {
  const task = await resolveEligibleComplianceTask(env, job);
  if (!task) {
    return;
  }

  const adminRecipients = await resolveAdministratorRecipients(env, job.organizationId);
  if (adminRecipients.recipients.size === 0) {
    console.warn(`No active owners or administrators found for organization ${job.organizationId}`);
    return;
  }

  const [senderConfig, branding] = await Promise.all([
    readOrganizationEmailSenderConfig(env, job.organizationId),
    readOrganizationBrandingConfig(env, job.organizationId),
  ]);
  const origin = await deliveryOrigin(env, job.organizationId, { unsubscribeUrl: null });
  const logoUrl = branding.logoFileId ? `${origin}/api/public/logo` : null;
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

  await sendComplianceReminderEmails(env, {
    branding,
    contentMarkdown,
    idempotencyKey: job.idempotencyKey,
    jobId: job.jobId,
    logoUrl,
    organizationId: job.organizationId,
    organizationName,
    recipients: adminRecipients.recipients,
    senderConfig,
    subject,
    taskId: task.id,
  });
}
