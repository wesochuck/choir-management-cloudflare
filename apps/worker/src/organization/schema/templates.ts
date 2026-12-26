import {
  getSystemCommunicationTemplateDefault,
  systemCommunicationTemplateRegistry,
  type SystemCommunicationTemplateDefault,
} from "@choir/domain";

const supportedSystemCommunicationTemplates: readonly SystemCommunicationTemplateDefault[] = [
  systemCommunicationTemplateRegistry.generalAnnouncement,
  systemCommunicationTemplateRegistry.duesPaymentNotice,
  systemCommunicationTemplateRegistry.weatherScheduleDelay,
];

const rsvpSystemCommunicationTemplates: readonly SystemCommunicationTemplateDefault[] = [
  systemCommunicationTemplateRegistry.eventRsvpInvitation,
  systemCommunicationTemplateRegistry.rehearsalReminder,
];

const scheduledEventSystemCommunicationTemplates: readonly SystemCommunicationTemplateDefault[] = [
  systemCommunicationTemplateRegistry.eventRsvpFollowUp,
  systemCommunicationTemplateRegistry.attendanceReport,
  systemCommunicationTemplateRegistry.otherEventReminder,
  systemCommunicationTemplateRegistry.ticketCloseout,
];

const playerSystemCommunicationTemplates: readonly SystemCommunicationTemplateDefault[] = [
  systemCommunicationTemplateRegistry.performanceReminder,
];

const ticketSystemCommunicationTemplates: readonly SystemCommunicationTemplateDefault[] = [
  systemCommunicationTemplateRegistry.ticketConfirmation,
  systemCommunicationTemplateRegistry.ticketBundleConfirmation,
  systemCommunicationTemplateRegistry.ticketReminder,
  systemCommunicationTemplateRegistry.ticketRefund,
  systemCommunicationTemplateRegistry.ticketBundleRefund,
];

const giftTicketAndLookupSystemTemplates: readonly SystemCommunicationTemplateDefault[] = [
  systemCommunicationTemplateRegistry.ticketGiftConfirmation,
  systemCommunicationTemplateRegistry.ticketGiftRecipient,
  systemCommunicationTemplateRegistry.ticketLookup,
];

export const auditionSystemCommunicationTemplateIds = {
  confirmation: systemCommunicationTemplateRegistry.auditionConfirmation.id,
  openInquirySubmission: systemCommunicationTemplateRegistry.auditionOpenInquirySubmission.id,
  reminder: systemCommunicationTemplateRegistry.auditionReminder.id,
  submission: systemCommunicationTemplateRegistry.auditionSubmission.id,
} as const;

export const auditionSystemCommunicationTemplates: readonly SystemCommunicationTemplateDefault[] = [
  systemCommunicationTemplateRegistry.auditionSubmission,
  systemCommunicationTemplateRegistry.auditionOpenInquirySubmission,
  systemCommunicationTemplateRegistry.auditionConfirmation,
  systemCommunicationTemplateRegistry.auditionReminder,
];

const checkoutReminderSystemTemplates: readonly SystemCommunicationTemplateDefault[] = [
  systemCommunicationTemplateRegistry.checkoutReminderTicket,
  systemCommunicationTemplateRegistry.checkoutReminderDonation,
];

function seedSystemCommunicationTemplates(
  sql: SqlStorage,
  templates: readonly SystemCommunicationTemplateDefault[],
): void {
  const now = new Date().toISOString();
  for (const template of templates) {
    sql.exec(
      `INSERT INTO communication_templates
        (id, title, channel, subject, content_markdown, is_system, created_at, updated_at)
       SELECT ?, ?, ?, ?, ?, 1, ?, ?
       WHERE NOT EXISTS (SELECT 1 FROM communication_templates WHERE id = ?)`,
      template.id,
      template.title,
      template.channel,
      template.subject,
      template.contentMarkdown,
      now,
      now,
      template.id,
    );
  }
}

export function seedSupportedSystemCommunicationTemplates(sql: SqlStorage): void {
  seedSystemCommunicationTemplates(sql, supportedSystemCommunicationTemplates);
}

export function seedRsvpSystemCommunicationTemplates(sql: SqlStorage): void {
  seedSystemCommunicationTemplates(sql, rsvpSystemCommunicationTemplates);
}

export function seedScheduledEventSystemCommunicationTemplates(sql: SqlStorage): void {
  seedSystemCommunicationTemplates(sql, scheduledEventSystemCommunicationTemplates);
}

export function seedPlayerSystemCommunicationTemplates(sql: SqlStorage): void {
  seedSystemCommunicationTemplates(sql, playerSystemCommunicationTemplates);
}

export function seedAuditionSystemCommunicationTemplates(sql: SqlStorage): void {
  seedSystemCommunicationTemplates(sql, auditionSystemCommunicationTemplates);
}

export function seedTicketSystemCommunicationTemplates(sql: SqlStorage): void {
  seedSystemCommunicationTemplates(sql, ticketSystemCommunicationTemplates);
}

export function seedGiftTicketAndLookupTemplates(sql: SqlStorage): void {
  seedSystemCommunicationTemplates(sql, giftTicketAndLookupSystemTemplates);
}

export function refreshUnmodifiedSystemCommunicationTemplates(sql: SqlStorage): void {
  const now = new Date().toISOString();
  const templates = [
    ...supportedSystemCommunicationTemplates,
    ...rsvpSystemCommunicationTemplates,
    ...scheduledEventSystemCommunicationTemplates,
    ...playerSystemCommunicationTemplates,
    ...auditionSystemCommunicationTemplates,
    ...ticketSystemCommunicationTemplates,
  ];
  for (const template of templates) {
    sql.exec(
      `UPDATE communication_templates
       SET title = ?, channel = ?, subject = ?, content_markdown = ?, updated_at = ?
       WHERE id = ? AND is_system = 1 AND updated_at = created_at`,
      template.title,
      template.channel,
      template.subject,
      template.contentMarkdown,
      now,
      template.id,
    );
  }
}

const previousBundleTicketConfirmationTemplate = {
  contentMarkdown:
    "Hi {buyerName},\n\n## Your ticket bundle is confirmed\n\n- **Bundle:** {ticketBundleName}\n- **Tickets:** {ticketQuantity}\n- **Total paid:** {ticketAmount}\n\n### Included performances\n\n{{TICKET_EVENT_LIST}}\n\n{{TICKET_LINK}}\n\nOpen your ticket to display the QR code for admission. Keep this confirmation for your records. We look forward to seeing you.",
  subject: "Ticket bundle confirmed: {ticketBundleName}",
  title: "Bundle Ticket Confirmation",
} as const;

export function refreshUnmodifiedBundleTicketCommunicationTemplates(sql: SqlStorage): void {
  const now = new Date().toISOString();
  const template = systemCommunicationTemplateRegistry.ticketBundleConfirmation;
  sql.exec(
    `UPDATE communication_templates
     SET title = ?, channel = ?, subject = ?, content_markdown = ?, updated_at = ?
     WHERE id = ? AND is_system = 1 AND channel = 'Email'
       AND (updated_at = created_at OR
         (title = ? AND subject = ? AND content_markdown = ?))`,
    template.title,
    template.channel,
    template.subject,
    template.contentMarkdown,
    now,
    template.id,
    previousBundleTicketConfirmationTemplate.title,
    previousBundleTicketConfirmationTemplate.subject,
    previousBundleTicketConfirmationTemplate.contentMarkdown,
  );
}

const previousEventReminderTemplates = [
  {
    contentMarkdown:
      "Hi {recipientName},\n\n## Please RSVP for {eventTitle}\n\n- **Date and time:** {eventDate}\n- **Location:** {eventLocation}\n- **Event type:** {eventType}\n\n{{RSVP_LINKS}}\n\n### Event details\n\n{eventDetails}",
    id: systemCommunicationTemplateRegistry.eventRsvpInvitation.id,
    subject: "Please RSVP: {eventTitle}",
    title: "Event RSVP Invitation",
  },
  {
    contentMarkdown:
      "Hi {recipientName},\n\n## Rehearsal reminder\n\n- **Rehearsal:** {eventTitle}\n- **Date and time:** {eventDate}\n- **Location:** {eventLocation}\n\nPlease confirm whether you can attend.\n\n{{RSVP_LINKS}}\n\nThank you,\nChoir Management",
    id: systemCommunicationTemplateRegistry.rehearsalReminder.id,
    subject: "Rehearsal reminder: {eventTitle}",
    title: "Rehearsal Reminder",
  },
  {
    contentMarkdown:
      "Hi {recipientName},\n\n## Your RSVP is still needed\n\n- **Event:** {eventTitle}\n- **Date and time:** {eventDate}\n- **Location:** {eventLocation}\n\nPlease let us know whether you can attend.\n\n{{RSVP_LINKS}}\n\nThank you,\nChoir Management",
    id: systemCommunicationTemplateRegistry.eventRsvpFollowUp.id,
    subject: "RSVP needed: {eventTitle}",
    title: "Event RSVP Follow-up",
  },
  {
    contentMarkdown:
      "Hi {recipientName},\n\n## Event reminder: {eventTitle}\n\n- **Date and time:** {eventDate}\n- **Location:** {eventLocation}\n\n### Event details\n\n{eventDetails}\n\nThank you,\nChoir Management",
    id: systemCommunicationTemplateRegistry.otherEventReminder.id,
    subject: "Event reminder: {eventTitle}",
    title: "Other Event Reminder",
  },
  {
    contentMarkdown:
      "Hi {recipientName},\n\n## Performance reminder: {eventTitle}\n\n- **Call time:** {eventCallTime}\n- **Performance:** {eventDate}\n- **Location:** {eventLocation}\n\n{{RSVP_LINKS}}\n\n### Set list\n\n{setlist}\n\n### Practice materials\n\n{{PLAYER_LINK}}\n\nThank you,\nChoir Management",
    id: systemCommunicationTemplateRegistry.performanceReminder.id,
    subject: "Performance reminder: {eventTitle}",
    title: "Performance Reminder",
  },
] as const;

export function refreshUnmodifiedEventReminderCommunicationTemplates(sql: SqlStorage): void {
  const now = new Date().toISOString();
  for (const previous of previousEventReminderTemplates) {
    const template = getSystemCommunicationTemplateDefault(previous.id);
    if (!template) continue;
    sql.exec(
      `UPDATE communication_templates
       SET title = ?, channel = ?, subject = ?, content_markdown = ?, updated_at = ?
       WHERE id = ? AND is_system = 1 AND channel = 'Email'
         AND (updated_at = created_at OR
           (title = ? AND subject = ? AND content_markdown = ?))`,
      template.title,
      template.channel,
      template.subject,
      template.contentMarkdown,
      now,
      template.id,
      previous.title,
      previous.subject,
      previous.contentMarkdown,
    );
  }
}

export function seedCheckoutReminderTemplates(sql: SqlStorage): void {
  const now = new Date().toISOString();
  for (const template of checkoutReminderSystemTemplates) {
    sql.exec(
      `INSERT OR IGNORE INTO communication_templates(id,title,channel,subject,content_markdown,is_system,created_at,updated_at) VALUES(?,?,'Email',?,?,1,?,?)`,
      template.id,
      template.title,
      template.subject,
      template.contentMarkdown,
      now,
      now,
    );
  }
}

export function seedDonationThankYouSystemCommunicationTemplate(sql: SqlStorage): void {
  const now = new Date().toISOString();
  const template = systemCommunicationTemplateRegistry.donationThankYou;
  sql.exec(
    `INSERT OR IGNORE INTO communication_templates
      (id, title, channel, subject, content_markdown, is_system, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
    template.id,
    template.title,
    template.channel,
    template.subject,
    template.contentMarkdown,
    now,
    now,
  );
}
