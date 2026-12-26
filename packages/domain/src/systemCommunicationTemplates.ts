import { checkoutReminderTemplates } from "./checkoutReminderTemplates";
import { donationThankYouTemplate } from "./donationThankYou";

export type SystemCommunicationTemplateChannel = "Both" | "Email" | "SMS";

export const systemCommunicationTemplateIds = {
  attendanceReport: "5f0ca4a5-7e4c-4e1a-9a1c-000000000016",
  auditionConfirmation: "5f0ca4a5-7e4c-4e1a-9a1c-000000000010",
  auditionOpenInquirySubmission: "5f0ca4a5-7e4c-4e1a-9a1c-000000000022",
  auditionReminder: "5f0ca4a5-7e4c-4e1a-9a1c-000000000012",
  auditionSubmission: "5f0ca4a5-7e4c-4e1a-9a1c-000000000011",
  checkoutReminderDonation: "97fb0b60-4841-4dc1-a0c0-7e87cc984602",
  checkoutReminderTicket: "97fb0b60-4841-4dc1-a0c0-7e87cc984601",
  donationConfirmation: "5f0ca4a5-7e4c-4e1a-9a1c-000000000013",
  donationThankYou: donationThankYouTemplate.id,
  duesConfirmation: "5f0ca4a5-7e4c-4e1a-9a1c-000000000014",
  duesPaymentNotice: "5f0ca4a5-7e4c-4e1a-9a1c-000000000002",
  eventRsvpFollowUp: "5f0ca4a5-7e4c-4e1a-9a1c-000000000015",
  eventRsvpInvitation: "5f0ca4a5-7e4c-4e1a-9a1c-000000000004",
  generalAnnouncement: "5f0ca4a5-7e4c-4e1a-9a1c-000000000001",
  otherEventReminder: "5f0ca4a5-7e4c-4e1a-9a1c-000000000019",
  performanceReminder: "5f0ca4a5-7e4c-4e1a-9a1c-000000000006",
  rehearsalReminder: "5f0ca4a5-7e4c-4e1a-9a1c-000000000005",
  ticketBundleConfirmation: "5f0ca4a5-7e4c-4e1a-9a1c-000000000008",
  ticketBundleRefund: "5f0ca4a5-7e4c-4e1a-9a1c-000000000018",
  ticketCloseout: "5f0ca4a5-7e4c-4e1a-9a1c-000000000020",
  ticketConfirmation: "5f0ca4a5-7e4c-4e1a-9a1c-000000000007",
  ticketGiftConfirmation: "5f0ca4a5-7e4c-4e1a-9a1c-000000000023",
  ticketGiftRecipient: "5f0ca4a5-7e4c-4e1a-9a1c-000000000024",
  ticketLookup: "5f0ca4a5-7e4c-4e1a-9a1c-000000000025",
  ticketRefund: "5f0ca4a5-7e4c-4e1a-9a1c-000000000017",
  ticketReminder: "5f0ca4a5-7e4c-4e1a-9a1c-000000000009",
  weatherScheduleDelay: "5f0ca4a5-7e4c-4e1a-9a1c-000000000003",
} as const;

export type SystemCommunicationTemplateKey = keyof typeof systemCommunicationTemplateIds;

export interface SystemCommunicationTemplateDefault {
  readonly channel: SystemCommunicationTemplateChannel;
  readonly contentMarkdown: string;
  readonly id: string;
  readonly key: SystemCommunicationTemplateKey;
  readonly subject: string;
  readonly title: string;
}

const ticketCheckoutReminder = checkoutReminderTemplates[0];
const donationCheckoutReminder = checkoutReminderTemplates[1];

export const systemCommunicationTemplateRegistry: {
  readonly [K in SystemCommunicationTemplateKey]: SystemCommunicationTemplateDefault & {
    readonly key: K;
  };
} = {
  attendanceReport: {
    channel: "Email",
    contentMarkdown:
      "## {attendanceRate}% attendance for {eventTitle}\n\n- **Present:** {presentCount} of {totalCount}\n- **Date and time:** {eventDate}\n- **Event type:** {eventType}\n\n{thresholdWarningsSection}\n\n### Absences\n\n{absenteesList}\n\nThank you,\nChoir Management",
    id: systemCommunicationTemplateIds.attendanceReport,
    key: "attendanceReport",
    subject: "Attendance report: {eventTitle}",
    title: "Attendance Report",
  },
  auditionConfirmation: {
    channel: "Email",
    contentMarkdown:
      "Hi {recipientName},\n\n## Your audition is confirmed\n\n- **Date:** {auditionDate}\n- **Time:** {auditionTime}\n- **Location:** {auditionLocation}\n\n{{AUDITION_LINK}}\n\nUse the link above if you need to review or update your audition. We look forward to meeting you.\n\nBest,\nChoir Management",
    id: systemCommunicationTemplateIds.auditionConfirmation,
    key: "auditionConfirmation",
    subject: "Your audition is confirmed",
    title: "Audition Confirmed",
  },
  auditionOpenInquirySubmission: {
    channel: "Email",
    contentMarkdown:
      "Hi {recipientName},\n\n## Thanks for reaching out!\n\nThank you for your interest in singing with us. Our team has received your inquiry and will follow up with rehearsal details soon.\n\n{rehearsalDetails}\n\nNo action is needed right now.\n\nBest,\nChoir Management",
    id: systemCommunicationTemplateIds.auditionOpenInquirySubmission,
    key: "auditionOpenInquirySubmission",
    subject: "Thanks for your interest in singing with us",
    title: "Open Inquiry Thanks",
  },
  auditionReminder: {
    channel: "Email",
    contentMarkdown:
      "Hi {recipientName},\n\n## Your audition is tomorrow\n\n- **Date:** {auditionDate}\n- **Time:** {auditionTime}\n- **Location:** {auditionLocation}\n\n{{AUDITION_LINK}}\n\nUse the link above if you need to review or update your audition. We look forward to seeing you.\n\nBest,\nChoir Management",
    id: systemCommunicationTemplateIds.auditionReminder,
    key: "auditionReminder",
    subject: "Reminder: your audition is tomorrow",
    title: "Audition Reminder",
  },
  auditionSubmission: {
    channel: "Email",
    contentMarkdown:
      "Hi {recipientName},\n\n## We received your audition inquiry\n\nThank you for your interest. Our team will review your information and contact you with next steps.\n\nNo action is needed right now.\n\nBest,\nChoir Management",
    id: systemCommunicationTemplateIds.auditionSubmission,
    key: "auditionSubmission",
    subject: "We received your audition inquiry",
    title: "Audition Submission Thanks",
  },
  checkoutReminderDonation: {
    ...donationCheckoutReminder,
    id: systemCommunicationTemplateIds.checkoutReminderDonation,
    key: "checkoutReminderDonation",
  },
  checkoutReminderTicket: {
    ...ticketCheckoutReminder,
    id: systemCommunicationTemplateIds.checkoutReminderTicket,
    key: "checkoutReminderTicket",
  },
  donationConfirmation: {
    channel: "Email",
    contentMarkdown:
      "Hi {recipientName},\n\n## Thank you for your donation\n\nYour gift to {organizationName} was received.\n\n**Donation receipt**\n\n- **Donation amount:** {paymentAmount}\n- **Payment status:** {paymentStatus}\n\nPlease keep this email for your records.",
    id: systemCommunicationTemplateIds.donationConfirmation,
    key: "donationConfirmation",
    subject: "Donation receipt from {organizationName}",
    title: "Donation Payment Receipt",
  },
  donationThankYou: {
    ...donationThankYouTemplate,
    id: systemCommunicationTemplateIds.donationThankYou,
    key: "donationThankYou",
  },
  duesConfirmation: {
    channel: "Email",
    contentMarkdown:
      "Hi {recipientName},\n\n## Dues payment received\n\nYour seasonal dues payment to {organizationName} is confirmed.\n\n- **Amount:** {paymentAmount}\n- **Status:** {paymentStatus}\n\nPlease keep this receipt for your records.",
    id: systemCommunicationTemplateIds.duesConfirmation,
    key: "duesConfirmation",
    subject: "Dues payment receipt from {organizationName}",
    title: "Dues Payment Receipt",
  },
  duesPaymentNotice: {
    channel: "Email",
    contentMarkdown:
      "Hi {recipientName},\n\n## Seasonal dues are ready for payment\n\n**Action needed:** Please submit your dues for the current term at your earliest convenience.\n\nIf you have already paid, no further action is needed.\n\nThank you for supporting the choir.",
    id: systemCommunicationTemplateIds.duesPaymentNotice,
    key: "duesPaymentNotice",
    subject: "Reminder: seasonal dues are ready for payment",
    title: "Dues Payment Notice",
  },
  eventRsvpFollowUp: {
    channel: "Email",
    contentMarkdown:
      "Hi {recipientName},\n\n## Your RSVP is still needed\n\n- **Event:** {eventTitle}\n- **Date and time:** {eventDate}\n- **Location:** {eventLocation}\n\nPlease let us know whether you can attend.\n\n{{RSVP_LINKS}}\n\n### Event details\n\n{eventInternalDetails}\n\nThank you,\nChoir Management",
    id: systemCommunicationTemplateIds.eventRsvpFollowUp,
    key: "eventRsvpFollowUp",
    subject: "RSVP needed: {eventTitle}",
    title: "Event RSVP Follow-up",
  },
  eventRsvpInvitation: {
    channel: "Email",
    contentMarkdown:
      "Hi {recipientName},\n\n## Please RSVP for {eventTitle}\n\n- **Date and time:** {eventDate}\n- **Location:** {eventLocation}\n- **Event type:** {eventType}\n\n{{RSVP_LINKS}}\n\n### Event details\n\n{eventInternalDetails}",
    id: systemCommunicationTemplateIds.eventRsvpInvitation,
    key: "eventRsvpInvitation",
    subject: "Please RSVP: {eventTitle}",
    title: "Event RSVP Invitation",
  },
  generalAnnouncement: {
    channel: "Email",
    contentMarkdown:
      "## Your announcement\n\n[Lead with the most important update.]\n\n- What is changing: [Add details]\n- When: [Add date and time]\n- What members should do: [Add next step]\n\nThank you,\nChoir Management",
    id: systemCommunicationTemplateIds.generalAnnouncement,
    key: "generalAnnouncement",
    subject: "Choir update: [Key message]",
    title: "General Announcement",
  },
  otherEventReminder: {
    channel: "Email",
    contentMarkdown:
      "Hi {recipientName},\n\n## Event reminder: {eventTitle}\n\n- **Date and time:** {eventDate}\n- **Location:** {eventLocation}\n\n### Event details\n\n{eventInternalDetails}\n\nThank you,\nChoir Management",
    id: systemCommunicationTemplateIds.otherEventReminder,
    key: "otherEventReminder",
    subject: "Event reminder: {eventTitle}",
    title: "Other Event Reminder",
  },
  performanceReminder: {
    channel: "Email",
    contentMarkdown:
      "Hi {recipientName},\n\n## Performance reminder: {eventTitle}\n\n- **Call time:** {eventCallTime}\n- **Performance:** {eventDate}\n- **Location:** {eventLocation}\n\n{{RSVP_LINKS}}\n\n### Event details\n\n{eventInternalDetails}\n\n### Set list\n\n{setlist}\n\n### Practice materials\n\n{{PLAYER_LINK}}\n\nThank you,\nChoir Management",
    id: systemCommunicationTemplateIds.performanceReminder,
    key: "performanceReminder",
    subject: "Performance reminder: {eventTitle}",
    title: "Performance Reminder",
  },
  rehearsalReminder: {
    channel: "Email",
    contentMarkdown:
      "Hi {recipientName},\n\n## Rehearsal reminder\n\n- **Rehearsal:** {eventTitle}\n- **Date and time:** {eventDate}\n- **Location:** {eventLocation}\n\nPlease confirm whether you can attend.\n\n{{RSVP_LINKS}}\n\n### Event details\n\n{eventInternalDetails}\n\nThank you,\nChoir Management",
    id: systemCommunicationTemplateIds.rehearsalReminder,
    key: "rehearsalReminder",
    subject: "Rehearsal reminder: {eventTitle}",
    title: "Rehearsal Reminder",
  },
  ticketBundleConfirmation: {
    channel: "Email",
    contentMarkdown:
      "Hi {recipientName},\n\n## Your ticket bundle is confirmed\n\n- **Bundle:** {ticketBundleName}\n- **Tickets:** {ticketQuantity}\n- **Total paid:** {ticketAmount}\n\n### Included concerts\n\n{{TICKET_EVENT_LIST}}\n\n{{TICKET_LINK}}\n\nOpen your ticket to display the QR code for admission. Keep this confirmation for your records. We look forward to seeing you.",
    id: systemCommunicationTemplateIds.ticketBundleConfirmation,
    key: "ticketBundleConfirmation",
    subject: "Ticket bundle confirmed: {ticketBundleName}",
    title: "Bundle Ticket Confirmation",
  },
  ticketBundleRefund: {
    channel: "Email",
    contentMarkdown:
      "Hi {recipientName},\n\n## Your ticket bundle refund has been processed\n\n- **Bundle:** {ticketBundleName}\n- **Tickets:** {ticketQuantity}\n- **Refund amount:** {refundAmount}\n- **Refund processed:** {refundDate}\n\n### Included concerts\n\n{{TICKET_EVENT_LIST}}\n\nReview your order details and refund status using the link below:\n\n{{TICKET_ORDER_LINK}}\n\nYour refund has been processed by the organization. Your bank or card provider may take additional time to post the credit to your account.",
    id: systemCommunicationTemplateIds.ticketBundleRefund,
    key: "ticketBundleRefund",
    subject: "Refund processed: {ticketBundleName}",
    title: "Bundle Ticket Refund Confirmation",
  },
  ticketCloseout: {
    channel: "Email",
    contentMarkdown:
      "Hi {recipientName},\n\n## Ticket closeout: {eventTitle}\n\n- **Date and time:** {eventDate}\n- **Location:** {eventLocation}\n\n### Ticket proceeds credited to this concert\n\n- Single-event ticket payments: {singleTicketPayments}\n- Season-pass proceeds credited here: {seasonPassProceeds}\n- Refunds: {refunds}\n- **Net ticket proceeds:** {netProceeds}\n\nNet proceeds are before card processing fees. Season-pass proceeds are counted with the first performance in the bundle.\n\n### Admissions issued or covered\n\n- Single-event tickets: {singleEventAdmissions}\n- Season-pass admissions included: {seasonPassAdmissions}\n- Complimentary admissions: {complimentaryAdmissions}\n- **Total admissions issued or covered:** {totalAdmissions}\n\n### Check-ins recorded\n\n{checkInsSection}\n\n[View ticket orders]({ticketOrdersUrl})",
    id: systemCommunicationTemplateIds.ticketCloseout,
    key: "ticketCloseout",
    subject: "Ticket closeout: {eventTitle}",
    title: "Ticket Closeout",
  },
  ticketConfirmation: {
    channel: "Email",
    contentMarkdown:
      "Hi {recipientName},\n\n## Your ticket order is confirmed\n\n- **Event:** {eventTitle}\n- **Date:** {eventDate}\n- **Venue:** {venueName}\n- **Address:** {venueAddress}\n- **Tickets:** {ticketQuantity}\n- **Total paid:** {ticketAmount}\n\n{{TICKET_LINK}}\n\nOpen your ticket to display the QR code for admission. Keep this confirmation for your records. We look forward to seeing you.",
    id: systemCommunicationTemplateIds.ticketConfirmation,
    key: "ticketConfirmation",
    subject: "Tickets confirmed: {eventTitle}",
    title: "Ticket Confirmation",
  },
  ticketGiftConfirmation: {
    channel: "Email",
    contentMarkdown:
      "Hi {recipientName},\n\n## Your gift ticket order is confirmed\n\n- **Gift for:** {giftRecipientName}\n- **Delivery:** {giftDeliverySummary}\n- **Event:** {eventTitle}\n- **Date:** {eventDate}\n- **Venue:** {venueName}\n- **Address:** {venueAddress}\n- **Tickets:** {ticketQuantity}\n- **Total paid:** {ticketAmount}\n\n{giftMessageSection}\n\n{giftDeliveryNote}\n\n{{TICKET_ORDER_LINK}}\n\nKeep this receipt for your records.",
    id: systemCommunicationTemplateIds.ticketGiftConfirmation,
    key: "ticketGiftConfirmation",
    subject: "Gift ticket receipt: {eventTitle}",
    title: "Gift Ticket Confirmation",
  },
  ticketGiftRecipient: {
    channel: "Email",
    contentMarkdown:
      "## You've been sent concert tickets\n\nYou have {ticketQuantity} concert {ticketWord} from {giftSenderName}.\n\n{eventTitle}\n\n{eventDate}\n\n{venueName}\n\n{giftMessage}\n\n{{GIFT_TICKET_LINK}}\n\nNo account needed. Save this email or use Find my tickets later.",
    id: systemCommunicationTemplateIds.ticketGiftRecipient,
    key: "ticketGiftRecipient",
    subject: "{giftSenderName} sent you concert tickets",
    title: "Gift Ticket Delivery",
  },
  ticketLookup: {
    channel: "Email",
    contentMarkdown:
      "## Your upcoming tickets\n\nHere are your upcoming ticket receipts. Open any link below to view your QR code, print your ticket, or add it to Apple Wallet or Google Wallet:\n\n{{TICKET_LOOKUP_LIST}}\n\nDidn't request this? You can safely ignore this email.",
    id: systemCommunicationTemplateIds.ticketLookup,
    key: "ticketLookup",
    subject: "Your tickets for {organizationName}",
    title: "Find My Tickets Lookup",
  },
  ticketRefund: {
    channel: "Email",
    contentMarkdown:
      "Hi {recipientName},\n\n## Your ticket refund has been processed\n\n- **Event:** {eventTitle}\n- **Date:** {eventDate}\n- **Tickets:** {ticketQuantity}\n- **Refund amount:** {refundAmount}\n- **Refund processed:** {refundDate}\n\nReview your order details and refund status using the link below:\n\n{{TICKET_ORDER_LINK}}\n\nYour refund has been processed by the organization. Your bank or card provider may take additional time to post the credit to your account.",
    id: systemCommunicationTemplateIds.ticketRefund,
    key: "ticketRefund",
    subject: "Refund processed: {eventTitle}",
    title: "Ticket Refund Confirmation",
  },
  ticketReminder: {
    channel: "Email",
    contentMarkdown:
      "Hi {recipientName},\n\n## Your event is coming up\n\n- **Event:** {eventTitle}\n- **Date:** {eventDate}\n- **Venue:** {venueName}\n- **Address:** {venueAddress}\n- **Tickets:** {ticketQuantity}\n\n{{TICKET_LINK}}\n\nOpen your ticket to display the QR code for admission. We look forward to seeing you.",
    id: systemCommunicationTemplateIds.ticketReminder,
    key: "ticketReminder",
    subject: "Reminder: {eventTitle}",
    title: "Ticket Concert Reminder",
  },
  weatherScheduleDelay: {
    channel: "Both",
    contentMarkdown:
      "Schedule update for {eventTitle}\n\n[State whether the event is delayed, cancelled, or relocated.]\n\nNew time or status: [Add details]\nWhat you need to do: [Add next step]\n\nPlease stay safe.",
    id: systemCommunicationTemplateIds.weatherScheduleDelay,
    key: "weatherScheduleDelay",
    subject: "Schedule change: {eventTitle}",
    title: "Weather / Schedule Delay Alert",
  },
};

export const systemCommunicationTemplateDefaults: readonly SystemCommunicationTemplateDefault[] =
  Object.values(systemCommunicationTemplateRegistry);

const systemCommunicationTemplatesById = new Map<string, SystemCommunicationTemplateDefault>(
  systemCommunicationTemplateDefaults.map((template) => [template.id, template]),
);

export function getSystemCommunicationTemplateByKey(
  key: SystemCommunicationTemplateKey,
): SystemCommunicationTemplateDefault {
  return systemCommunicationTemplateRegistry[key];
}

export function getSystemCommunicationTemplateDefault(
  templateId: string,
): SystemCommunicationTemplateDefault | null {
  return systemCommunicationTemplatesById.get(templateId) ?? null;
}

export function isSystemCommunicationTemplateId(templateId: string): boolean {
  return systemCommunicationTemplatesById.has(templateId);
}

export function systemCommunicationTemplateHref(key: SystemCommunicationTemplateKey): string {
  return `/admin/communications?tab=templates&templateId=${systemCommunicationTemplateIds[key]}`;
}
