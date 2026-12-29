import type { GlossaryTerm } from "../types";

export const glossaryTerms: readonly GlossaryTerm[] = [
  {
    id: "performance-series",
    term: "Performance Series",
    category: "events-attendance",
    definition:
      "An explicit grouping of two or more sequential or related Performances (such as a Thursday/Friday/Saturday concert run) shown together so {performers} can respond to all nights at once while each night keeps its own RSVP roster, attendance, seating, folders, and ticketing.",
    relatedArticleSlugs: ["events-rsvp-attendance", "member-schedule-rsvps"],
    relatedLinks: [
      { label: "Events", target: { kind: "feature", featureId: "events" } },
      {
        label: "My Schedule",
        target: { kind: "route", href: "/schedule", requiredModule: "events" },
      },
    ],
  },
  {
    id: "organization",
    term: "Organization",
    category: "getting-started",
    definition:
      "Your performing group's own private workspace—with its own roster, calendar, music library, website, emails, and payments. If someone belongs to two groups, each group stays completely separate.",
    relatedArticleSlugs: ["getting-started-admin", "getting-started-member", "account-and-sign-in"],
    relatedLinks: [
      { label: "Your Organizations", target: { kind: "route", href: "/account/organizations" } },
    ],
  },
  {
    id: "organization-profile",
    term: "Organization Profile",
    category: "roster-people",
    definition:
      "A person's record on your group's roster. It stores their contact details, {Part} assignment, emergency contacts, and status—and you can add someone here even before they have a login.",
    relatedArticleSlugs: ["roster-and-status-automation", "member-portal-guide"],
    relatedLinks: [
      { label: "Roster", target: { kind: "feature", featureId: "roster" } },
      {
        label: "My Profile",
        target: { kind: "route", href: "/profile", requiredModule: "roster" },
      },
    ],
  },
  {
    id: "roster-vs-contacts",
    term: "Roster vs. Contacts",
    category: "roster-people",
    audiences: ["admin", "owner"],
    definition:
      "Use Roster for active, on-break, or past {performers} and staff who participate in your group. Use Contacts for everyone else—ticket buyers, donors, alumni, and newsletter subscribers—so concert emails never mix with rehearsal emails.",
    relatedArticleSlugs: ["roster-and-status-automation", "contacts-and-lists"],
    relatedLinks: [
      { label: "Roster", target: { kind: "feature", featureId: "roster" } },
      { label: "Contacts", target: { kind: "feature", featureId: "contacts" } },
    ],
  },
  {
    id: "organization-invitation",
    term: "Organization Invitation",
    category: "roster-people",
    definition:
      "How a person gets permission to sign in. Because the portal is invite-only, an administrator sends an email invite (or shares a join link), and the person sets up their own sign-in method—administrators never see or create passwords.",
    relatedArticleSlugs: ["invitations-contacts-auditions"],
    relatedLinks: [
      {
        label: "Invitations & links",
        target: { kind: "feature", featureId: "roster", query: "section=invitations" },
      },
      {
        label: "Team & access",
        target: { kind: "feature", featureId: "organization-settings", query: "tab=team" },
      },
    ],
  },
  {
    id: "box-office",
    term: "Box Office",
    category: "finance",
    audiences: ["box-office", "admin", "owner"],
    definition:
      "A focused helper role for show-day ticket staff. Box Office people can view the live Concert Will Call list, download the door list, resend ticket emails, and scan tickets—without access to refunds, prices, or other admin settings.",
    relatedArticleSlugs: ["box-office-check-in", "invitations-contacts-auditions"],
    relatedLinks: [
      { label: "Concert Will Call", target: { kind: "feature", featureId: "ticketing" } },
    ],
  },
  {
    id: "will-call",
    term: "Will Call",
    category: "finance",
    audiences: ["box-office", "admin", "owner"],
    definition:
      "The live list of people who bought tickets for a concert. Use it on show day to check who paid, look up gift orders, resend a missing ticket email, or download a printable door list.",
    relatedArticleSlugs: ["box-office-check-in"],
    relatedLinks: [
      { label: "Concert Will Call", target: { kind: "feature", featureId: "ticketing" } },
    ],
  },
  {
    id: "door-access-qr",
    term: "Door Access QR",
    category: "finance",
    audiences: ["admin", "owner", "box-office"],
    definition:
      "A private, sign-in-free QR code and link for show-day volunteers helping at ONE concert. Volunteers scan it to check tickets and view a names-and-quantities door list—without seeing buyer emails or dollar totals. It expires automatically 24 hours after the concert starts.",
    relatedArticleSlugs: ["box-office-check-in"],
    relatedLinks: [
      { label: "Concert Will Call", target: { kind: "feature", featureId: "ticketing" } },
    ],
  },
  {
    id: "first-run-setup",
    term: "First-Run Setup",
    category: "getting-started",
    audiences: ["admin", "owner"],
    definition:
      "A step-by-step launch checklist you can finish at your own pace. It helps you pick your features, add your group's name and timezone, connect email or payments, and get ready for members.",
    relatedArticleSlugs: ["getting-started-admin"],
    relatedLinks: [
      { label: "Setup Checklist", target: { kind: "feature", featureId: "setup-checklist" } },
    ],
  },
  {
    id: "module",
    term: "Module",
    category: "website-settings",
    definition:
      "An optional feature—like Ticketing, Auditions, Seating, or Dues—that you can turn on or off for your group. Turning a feature off hides it from menus without deleting any of your saved data.",
    relatedArticleSlugs: ["getting-started-admin", "settings-audit-export"],
    relatedLinks: [
      { label: "Modules Settings", target: { kind: "feature", featureId: "modules" } },
    ],
  },
  {
    id: "on-break",
    term: "On Break",
    category: "roster-people",
    definition:
      "The status for a {performer} who is sitting out for a while (for example, a season off or medical leave) while staying on your roster so they can return easily later.",
    relatedArticleSlugs: ["roster-and-status-automation"],
    relatedLinks: [{ label: "Roster", target: { kind: "feature", featureId: "roster" } }],
  },
  {
    id: "profile-status-automation",
    term: "Profile Status Automation",
    category: "roster-people",
    audiences: ["admin", "owner"],
    definition:
      "An optional time-saver that moves a {performer} to Inactive after a set number of missed performances (default: 3), and switches them back to Active when they RSVP Yes to a future performance. You can turn this off for any individual person.",
    relatedArticleSlugs: ["roster-and-status-automation"],
    relatedLinks: [
      {
        label: "Roster Automation Settings",
        target: { kind: "feature", featureId: "roster", query: "section=settings" },
      },
    ],
  },
  {
    id: "on-break-timeout",
    term: "On Break Timeout",
    category: "roster-people",
    audiences: ["admin", "owner"],
    definition:
      "An automatic rule (default: 365 days) that moves a {performer} from On Break to Inactive if they have been away for a full year. Turning on Manual Status Control for that person exempts them from this rule.",
    relatedArticleSlugs: ["roster-and-status-automation"],
    relatedLinks: [
      {
        label: "Roster Automation Settings",
        target: { kind: "feature", featureId: "roster", query: "section=settings" },
      },
    ],
  },
  {
    id: "manual-status-control",
    term: "Manual Status Control",
    category: "roster-people",
    audiences: ["admin", "owner"],
    definition:
      "A switch on a person's profile that tells the system: “Don't change this person's Active, On Break, or Inactive status automatically.” Useful for long-term leave, honorary members, or special cases.",
    relatedArticleSlugs: ["roster-and-status-automation"],
    relatedLinks: [{ label: "Roster", target: { kind: "feature", featureId: "roster" } }],
  },
  {
    id: "member-impersonation",
    term: "Member Impersonation",
    category: "roster-people",
    audiences: ["admin", "owner"],
    definition:
      "A “view as this member” troubleshooting mode for administrators. It lets you temporarily see the Member Portal the exact way a {performer} sees it, with a clear banner at the top so you can exit anytime.",
    relatedArticleSlugs: ["roster-and-status-automation"],
    relatedLinks: [{ label: "Roster", target: { kind: "feature", featureId: "roster" } }],
  },
  {
    id: "rsvp-deadline",
    term: "RSVP Deadline",
    category: "events-attendance",
    definition:
      "The last day members can answer Yes or No to a Performance on their own (open until 11:59 p.m. in your group's timezone). After that day, only an administrator can change an answer. Rehearsals do not have RSVP deadlines.",
    relatedArticleSlugs: ["events-rsvp-attendance", "member-schedule-rsvps"],
    relatedLinks: [
      { label: "Events", target: { kind: "feature", featureId: "events" } },
      { label: "RSVP Manager", target: { kind: "feature", featureId: "rsvp" } },
    ],
  },
  {
    id: "rsvp-expiry",
    term: "RSVP Expiry",
    category: "events-attendance",
    definition:
      "An optional setting that automatically changes unanswered (“Pending”) Performance RSVPs to **No** once the RSVP Deadline passes, so your headcount stays accurate without chasing non-responders.",
    relatedArticleSlugs: ["events-rsvp-attendance", "member-schedule-rsvps"],
    relatedLinks: [{ label: "RSVP Manager", target: { kind: "feature", featureId: "rsvp" } }],
  },
  {
    id: "emergency-cancellation",
    term: "Emergency Cancellation",
    category: "member-portal",
    definition:
      "A last-minute way for a {performer} who RSVP'd **Yes** to step out after the deadline (for example, sudden illness) with a short reason. It immediately alerts group managers and can only be undone by an administrator.",
    relatedArticleSlugs: ["member-schedule-rsvps", "events-rsvp-attendance"],
    relatedLinks: [
      {
        label: "My Schedule",
        target: { kind: "route", href: "/schedule", requiredModule: "events" },
      },
    ],
  },
  {
    id: "linked-rehearsal-rsvp",
    term: "Linked Rehearsal RSVP",
    category: "member-portal",
    definition:
      "When a rehearsal is tied to a concert, answering Yes to the concert automatically includes you for its rehearsals. You can still mark yourself absent from one rehearsal with a quick note, and saying No to the concert hides those rehearsals from your schedule.",
    relatedArticleSlugs: ["member-schedule-rsvps"],
    relatedLinks: [
      {
        label: "My Schedule",
        target: { kind: "route", href: "/schedule", requiredModule: "events" },
      },
    ],
  },
  {
    id: "attendance-reconciliation",
    term: "Attendance Reconciliation",
    category: "events-attendance",
    audiences: ["admin", "owner"],
    definition:
      "If someone shows up and you mark them **Present** at a rehearsal or concert, their RSVP automatically updates to **Yes** (including the parent concert for a linked rehearsal). Marking someone **Absent** never overwrites their stated RSVP.",
    relatedArticleSlugs: ["events-rsvp-attendance"],
    relatedLinks: [{ label: "Attendance", target: { kind: "feature", featureId: "attendance" } }],
  },
  {
    id: "section-bucket",
    term: "Section Bucket",
    category: "events-attendance",
    definition:
      "A broad grouping of {parts} (for example, Soprano/Alto or Brass) used to color-code and arrange stage seating charts when you don't need every individual sub-{part} in its own block.",
    relatedArticleSlugs: ["seating-and-formations"],
  },
  {
    id: "seating-formation",
    term: "Seating Formation",
    category: "events-attendance",
    definition:
      "A reusable stage layout pattern (arranged in columns or rows by section or exact {Part}) that lets you fill out a concert seating chart in a few clicks instead of dragging every person one by one.",
    relatedArticleSlugs: ["seating-and-formations"],
    relatedLinks: [
      {
        label: "Seating Formations",
        target: { kind: "feature", featureId: "seating", query: "tab=formations" },
      },
    ],
  },
  {
    id: "multi-work-piece",
    term: "Multi-Work Piece",
    category: "music-practice",
    audiences: ["admin", "owner"],
    definition:
      "A larger work (like a mass, cantata, or medley) kept together in the Music Library with its individual movements or songs organized underneath it.",
    relatedArticleSlugs: ["music-library-setlists"],
    relatedLinks: [
      { label: "Music Library", target: { kind: "feature", featureId: "music-library" } },
    ],
  },
  {
    id: "digital-score",
    term: "Digital Score",
    category: "music-practice",
    definition:
      "A sheet music PDF attached to a piece in the Music Library. Every piece can have one main score plus optional {Part}-specific or alternate-edition PDFs that members receive automatically.",
    relatedArticleSlugs: ["music-library-setlists", "member-practice-player"],
    relatedLinks: [
      { label: "Music Library", target: { kind: "feature", featureId: "music-library" } },
    ],
  },
  {
    id: "event-score-bundle",
    term: "Event Score Bundle",
    category: "music-practice",
    definition:
      "One downloadable ZIP folder containing the PDF sheet music for every song on an event's approved set list, automatically picking the right {Part}-specific score when available.",
    relatedArticleSlugs: ["member-practice-player", "music-library-setlists"],
    relatedLinks: [
      {
        label: "Practice",
        target: { kind: "route", href: "/practice", requiredModule: "practice_player" },
      },
    ],
  },
  {
    id: "practice-player-link",
    term: "Practice Player Link",
    category: "music-practice",
    definition:
      "A special shareable link for one concert that lets people listen to approved practice tracks without logging in. If it is ever forwarded to the wrong person, you can replace (“rotate”) the link to turn off the old one.",
    relatedArticleSlugs: ["music-library-setlists", "member-practice-player"],
    relatedLinks: [{ label: "Set Lists", target: { kind: "feature", featureId: "setlists" } }],
  },
  {
    id: "offline-copy",
    term: "Offline Copy",
    category: "member-portal",
    definition:
      "Practice audio saved right on your phone, tablet, or laptop so you can rehearse in a basement or on an airplane with no Wi-Fi. It checks for updates automatically next time you are online.",
    relatedArticleSlugs: ["member-practice-player"],
    relatedLinks: [
      {
        label: "Practice",
        target: { kind: "route", href: "/practice", requiredModule: "practice_player" },
      },
    ],
  },
  {
    id: "featured-number",
    term: "Featured Number",
    category: "music-practice",
    definition:
      "A song on a set list that spotlights specific soloists or a small group, displayed as Solo, Group, or Performers TBA.",
    relatedArticleSlugs: ["music-library-setlists"],
    relatedLinks: [{ label: "Set Lists", target: { kind: "feature", featureId: "setlists" } }],
  },
  {
    id: "magic-link",
    term: "Magic Link",
    category: "communications",
    definition:
      "A personal one-tap link inserted into an email or text message. It lets a member RSVP, vote in a poll, or open practice tracks right away—no password needed.",
    relatedArticleSlugs: ["communications-and-polls", "member-schedule-rsvps"],
    relatedLinks: [
      { label: "Communications", target: { kind: "feature", featureId: "communications" } },
    ],
  },
  {
    id: "email-in-group-alias",
    term: "Email-In Group Alias",
    category: "communications",
    audiences: ["owner", "admin"],
    definition:
      "A private email address for a specific group (like an event's Yes RSVPs, a section, or a contact list). Approved Owners and Administrators can email that address straight from Gmail, Outlook, or Apple Mail without signing in to the portal.",
    relatedArticleSlugs: ["email-in-group-aliases", "communications-and-polls"],
    relatedLinks: [
      {
        label: "Email-In Addresses",
        target: { kind: "feature", featureId: "communications", query: "tab=email-in" },
      },
    ],
  },
  {
    id: "connected-payment-account",
    term: "Connected Payment Account",
    category: "finance",
    definition:
      "Your group's own Stripe bank-payout account. Ticket, donation, and dues payments go directly to your group—not through someone else's account.",
    relatedArticleSlugs: ["ticketing-donations-dues", "member-dues"],
    relatedLinks: [
      {
        label: "Payment Settings",
        target: {
          kind: "feature",
          featureId: "organization-settings",
          hash: "payments-settings",
        },
      },
    ],
  },
  {
    id: "payment-activation",
    term: "Payment Activation",
    category: "finance",
    audiences: ["admin", "owner"],
    definition:
      "Separate “go live” switches for **Tickets**, **Donations**, and **Dues**. Even after you connect Stripe, online payments stay turned off for each feature until you turn its switch on.",
    relatedArticleSlugs: ["ticketing-donations-dues", "donations-and-programs"],
    relatedLinks: [
      {
        label: "Payment Settings",
        target: {
          kind: "feature",
          featureId: "organization-settings",
          hash: "payments-settings",
        },
      },
    ],
  },
  {
    id: "payment-lifecycle",
    term: "Payment Lifecycle",
    category: "finance",
    audiences: ["admin", "owner"],
    definition:
      "The four stages of an online checkout: **pending** (buyer started checking out), **paid** (confirmed by Stripe), **expired** (buyer closed the page without paying), or **refunded** (money sent back).",
    relatedArticleSlugs: [
      "ticketing-donations-dues",
      "donations-and-programs",
      "reports-and-exports",
    ],
  },
  {
    id: "donation-recognition-publication",
    term: "Donation Recognition Publication",
    category: "finance",
    audiences: ["admin", "owner"],
    definition:
      "The concert program (or season booklet) where you print donor names and program ads. It sets one shared cutoff date for ad artwork and helps you track which donor names have already been printed.",
    relatedArticleSlugs: ["donations-and-programs"],
    relatedLinks: [{ label: "Donations", target: { kind: "feature", featureId: "donations" } }],
  },
  {
    id: "patron",
    term: "Patron",
    category: "finance",
    audiences: ["admin", "owner"],
    definition:
      "A supporter who buys tickets, makes donations, or both. The Patrons Dashboard combines their history in one place so you can recognize and thank your biggest supporters.",
    relatedArticleSlugs: ["donations-and-programs"],
    relatedLinks: [
      {
        label: "Patrons Dashboard",
        target: { kind: "feature", featureId: "patrons-dashboard" },
      },
    ],
  },
  {
    id: "csv-spreadsheet",
    term: "CSV File",
    category: "getting-started",
    definition:
      "A simple spreadsheet file that opens in Excel, Google Sheets, or Apple Numbers. Use CSV files to import your roster, music catalog, or contacts in bulk—or to export door lists and financial reports.",
    relatedArticleSlugs: [
      "reports-and-exports",
      "contacts-and-lists",
      "roster-and-status-automation",
    ],
  },
  {
    id: "passkey",
    term: "Passkey",
    category: "account-security",
    definition:
      "A password-free way to sign in using your phone or computer's built-in lock (Face ID, Touch ID, fingerprint, or device PIN). It is faster and safer than typing a password—and email sign-in codes are always available as a backup.",
    relatedArticleSlugs: ["account-and-sign-in", "getting-started-member"],
    relatedLinks: [
      { label: "Sign-in & security", target: { kind: "route", href: "/account/security" } },
    ],
  },
  {
    id: "organization-audit-history",
    term: "Organization Audit History",
    category: "website-settings",
    audiences: ["admin", "owner", "platform"],
    definition:
      "A chronological log showing who changed important settings or records, and when. It is helpful for treasurers, boards, and troubleshooting—including any support edits made by a Platform Administrator.",
    relatedArticleSlugs: ["settings-audit-export", "platform-administration"],
    relatedLinks: [
      {
        label: "Audit History",
        target: { kind: "feature", featureId: "organization-settings", hash: "audit" },
      },
    ],
  },
  {
    id: "delegated-administration",
    term: "Delegated Administration",
    category: "platform",
    audiences: ["platform", "owner", "admin"],
    definition:
      "Timed, logged access that lets a Platform Administrator temporarily make support changes inside one Organization. Every action is recorded in that Organization's Audit History under the Platform Administrator's own name.",
    relatedArticleSlugs: ["platform-administration"],
    relatedLinks: [
      {
        label: "Platform Access",
        target: { kind: "route", href: "/platform/access", audience: ["platform"] },
      },
    ],
  },
  {
    id: "bookkeeping",
    term: "Bookkeeping",
    category: "finance",
    audiences: ["admin", "owner"],
    definition:
      "The optional module for simple cash-basis books: recording income and expenses, importing bank statements, reconciling your Bank account, and preparing year-end Form 990 figures.",
    relatedArticleSlugs: ["bookkeeping-getting-started", "bookkeeping-reports-990"],
    relatedLinks: [{ label: "Bookkeeping", target: { kind: "feature", featureId: "bookkeeping" } }],
  },
  {
    id: "treasurer-access",
    term: "Treasurer Access",
    category: "finance",
    audiences: ["admin", "owner"],
    definition:
      "Organization-scoped access to Bookkeeping, financial reports, Manual Donation recording, Thank-You Letter Status updates, and cash dues—without roster, email, payment-setting, refund, or access management.",
    relatedArticleSlugs: ["bookkeeping-getting-started"],
    relatedLinks: [
      {
        label: "Team & Access",
        target: { kind: "feature", featureId: "organization-settings", query: "tab=team" },
      },
    ],
  },
  {
    id: "money-account",
    term: "Money Account",
    category: "finance",
    audiences: ["admin", "owner"],
    definition:
      "One of the three places where your group's money sits: Bank (the one reconciled account), Stripe Balance awaiting payout, or Checks & cash to deposit (Undeposited Funds).",
    relatedArticleSlugs: ["bookkeeping-getting-started", "bookkeeping-deposits-payouts"],
    relatedLinks: [
      {
        label: "Register",
        target: { kind: "feature", featureId: "bookkeeping", query: "tab=register" },
      },
    ],
  },
  {
    id: "ledger-entry",
    term: "Ledger Entry",
    category: "finance",
    audiences: ["admin", "owner"],
    definition:
      "One dated dollar amount moving into or out of one Money Account, with a Finance Category (or split across multiple categories summing to the exact total), payee, memo, and source.",
    relatedArticleSlugs: ["bookkeeping-register-entries"],
    relatedLinks: [
      {
        label: "Register",
        target: { kind: "feature", featureId: "bookkeeping", query: "tab=register" },
      },
    ],
  },
  {
    id: "derived-entry",
    term: "Derived Entry",
    category: "finance",
    audiences: ["admin", "owner"],
    definition:
      "A Ledger Entry created automatically from a ticket, donation, dues, fee, refund, or dispute record. Its amount and date always follow the source record.",
    relatedArticleSlugs: ["bookkeeping-register-entries"],
    relatedLinks: [
      {
        label: "Register",
        target: { kind: "feature", featureId: "bookkeeping", query: "tab=register" },
      },
    ],
  },
  {
    id: "books-start-date",
    term: "Books Start Date",
    category: "finance",
    audiences: ["admin", "owner"],
    definition:
      "The date your Organization's books begin, paired with opening balances for Bank, Stripe Balance, and Checks & cash to deposit. Records before this date stay in their modules and do not create Derived Entries.",
    relatedArticleSlugs: ["bookkeeping-getting-started"],
    relatedLinks: [
      {
        label: "Settings",
        target: { kind: "feature", featureId: "bookkeeping", query: "tab=settings" },
      },
    ],
  },
  {
    id: "bank-reconciliation",
    term: "Bank Reconciliation",
    category: "finance",
    audiences: ["admin", "owner"],
    definition:
      "A completed check confirming the Bank Money Account agrees with a bank statement's ending balance. It locks the date, total amount, Money Account, and void status of cleared entries while keeping categories and memos editable.",
    relatedArticleSlugs: ["bookkeeping-reconciliation"],
    relatedLinks: [
      {
        label: "Reconcile",
        target: { kind: "feature", featureId: "bookkeeping", query: "tab=reconcile" },
      },
    ],
  },
  {
    id: "form-990-summary",
    term: "Form 990 Summary",
    category: "finance",
    audiences: ["admin", "owner"],
    definition:
      "A year-end preparation worksheet showing annual gross receipts (for the IRS $50,000 Form 990-N check) plus revenue by Form 990 line and expenses by functional class. It is not tax advice and does not file anything.",
    relatedArticleSlugs: ["bookkeeping-reports-990"],
    relatedLinks: [
      {
        label: "Reports",
        target: { kind: "feature", featureId: "bookkeeping", query: "tab=reports" },
      },
    ],
  },
];
