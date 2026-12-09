import type { GlossaryTerm } from "../types";

export const glossaryTerms: readonly GlossaryTerm[] = [
  {
    id: "organization",
    term: "Organization",
    category: "getting-started",
    definition:
      "An independently managed performing group with its own isolated roster, events, music library, website, communications, and financial records. One person can belong to multiple Organizations with a separate role in each.",
    relatedArticleSlugs: ["getting-started-admin", "account-and-sign-in"],
    relatedLinks: [
      { label: "Your Organizations", target: { kind: "route", href: "/account/organizations" } },
    ],
  },
  {
    id: "organization-profile",
    term: "Organization Profile",
    category: "roster-people",
    definition:
      "An Organization-owned record for a person on the roster or staff. A Profile can exist before the person has portal login access and stores their {Part} assignment, contact details, and Profile Status.",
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
    id: "organization-invitation",
    term: "Organization Invitation",
    category: "roster-people",
    definition:
      "The invitation-only workflow for granting portal access. An administrator invites an email address with a specific role, and the recipient activates their own passkey or password.",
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
      "Organization-scoped access to show-day ticketing operations: viewing the live Concert Will Call checklist and performance sales summary, downloading Will-Call CSV door lists, resending ticket confirmations, and scanning ticket QR codes at the door. Can be granted to an existing Organization Member or invited as a standalone box-office-only account.",
    relatedArticleSlugs: ["box-office-check-in", "ticketing-donations-dues"],
    relatedLinks: [
      { label: "Concert Will Call", target: { kind: "feature", featureId: "ticketing" } },
    ],
  },
  {
    id: "first-run-setup",
    term: "First-Run Setup",
    category: "getting-started",
    definition:
      "The resumable initialization checklist for configuring an Organization's identity, enabled Modules, integrations, and initial data prior to launch.",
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
      "A product capability (such as Events, Music Library, Ticketing, or Dues) that an Organization can enable or disable without deleting its existing data.",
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
      "The Profile Status for a {performer} who is temporarily not participating while remaining on the Organization's roster.",
    relatedArticleSlugs: ["roster-and-status-automation"],
    relatedLinks: [{ label: "Roster", target: { kind: "feature", featureId: "roster" } }],
  },
  {
    id: "profile-status-automation",
    term: "Profile Status Automation",
    category: "roster-people",
    definition:
      "A Roster Setting that automatically moves a {performer} to Inactive after consecutive missed Performances (default 3) and restores non-Active profiles to Active on a future attending RSVP, unless manual status control is enabled.",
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
    definition:
      "A time-based Roster Setting (default 365 calendar days) that moves an automatically managed On Break {performer} to Inactive after the configured period elapses. Manual status control exempts a profile from the timeout.",
    relatedArticleSlugs: ["roster-and-status-automation"],
    relatedLinks: [
      {
        label: "Roster Automation Settings",
        target: { kind: "feature", featureId: "roster", query: "section=settings" },
      },
    ],
  },
  {
    id: "member-impersonation",
    term: "Member Impersonation",
    category: "roster-people",
    definition:
      "A time-bounded administrative view allowing an Organization Administrator or Owner to see the Member Portal as a specific roster profile for troubleshooting. Displays a persistent exit banner and attributes all actions to both actor and member.",
    relatedArticleSlugs: ["roster-and-status-automation"],
    relatedLinks: [{ label: "Roster", target: { kind: "feature", featureId: "roster" } }],
  },
  {
    id: "rsvp-deadline",
    term: "RSVP Deadline",
    category: "events-attendance",
    definition:
      "The explicit close date set on each Performance. Member self-service stays open through 11:59 p.m. on that date in the Organization's timezone; afterward only administrators can override responses. Rehearsals have no RSVP Deadline.",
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
      "An Organization switch that automatically converts Pending Performance RSVPs to No after the Performance's RSVP Deadline passes. Automatic conversions are logged in Event RSVP History.",
    relatedArticleSlugs: ["events-rsvp-attendance", "member-schedule-rsvps"],
    relatedLinks: [{ label: "RSVP Manager", target: { kind: "feature", featureId: "rsvp" } }],
  },
  {
    id: "linked-rehearsal-rsvp",
    term: "Linked Rehearsal RSVP",
    category: "member-portal",
    definition:
      "Rehearsals linked to a parent Performance inherit your Performance RSVP while you are attending (Yes or Pending). You may decline an individual rehearsal with an absence note; declining the parent Performance hides its linked rehearsals.",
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
    definition:
      "Recording a {performer} as Present for a Performance or linked Rehearsal automatically reconciles their RSVP for that event (and parent Performance) to Yes. Marking Absent does not overwrite their stated RSVP.",
    relatedArticleSlugs: ["events-rsvp-attendance"],
    relatedLinks: [{ label: "Attendance", target: { kind: "feature", featureId: "attendance" } }],
  },
  {
    id: "seating-formation",
    term: "Seating Formation",
    category: "events-attendance",
    definition:
      "A reusable layout template (Columns or Rows, by Section Bucket or exact {Part}) used to auto-paint stage seating charts.",
    relatedArticleSlugs: ["seating-and-formations"],
    relatedLinks: [
      {
        label: "Seating Formations",
        target: { kind: "feature", featureId: "seating", query: "tab=formations" },
      },
    ],
  },
  {
    id: "digital-score",
    term: "Digital Score",
    category: "music-practice",
    definition:
      "A sheet music PDF attached to a Music Piece. Each piece has a Primary Score and optional Supplementary Scores (matched automatically to a {performer}'s {Part} or edition type).",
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
      "A downloadable ZIP archive compiled for an attending member containing the Digital Scores matching their {Part} (or Primary Scores) for every piece on an event's approved Set List.",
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
      "A signed, shareable event link that lets anyone with the link stream approved practice tracks without signing in. Links can be rotated at any time to revoke prior access.",
    relatedArticleSlugs: ["music-library-setlists", "member-practice-player"],
    relatedLinks: [{ label: "Set Lists", target: { kind: "feature", featureId: "setlists" } }],
  },
  {
    id: "offline-copy",
    term: "Offline Copy",
    category: "member-portal",
    definition:
      "A practice audio file saved locally on your device for playback without an internet connection. Offline Copies refresh automatically when you return online.",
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
      "A piece on a Set List highlighting one or more ordered Performer Credits (presented as Solo, Group, or Performers TBA).",
    relatedArticleSlugs: ["music-library-setlists"],
    relatedLinks: [{ label: "Set Lists", target: { kind: "feature", featureId: "setlists" } }],
  },
  {
    id: "connected-payment-account",
    term: "Connected Payment Account",
    category: "finance",
    definition:
      "The Organization-owned Stripe account that receives ticket, donation, and dues revenue directly. The Organization is the merchant of record.",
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
    definition:
      "The explicit per-module switch (Tickets, Donations, or Dues) to accept live online payments once your Connected Payment Account and readiness checks pass.",
    relatedArticleSlugs: ["ticketing-donations-dues"],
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
    definition:
      "The verified state machine for online checkouts: pending (session created), paid (verified by provider webhook), expired (closed unpaid), or refunded.",
    relatedArticleSlugs: ["ticketing-donations-dues", "member-dues"],
  },
  {
    id: "donation-recognition-publication",
    term: "Donation Recognition Publication",
    category: "finance",
    definition:
      "The active concert program or publication accepting donor name recognition and ad artwork, with shared cutoff dates across donation levels.",
    relatedArticleSlugs: ["ticketing-donations-dues"],
    relatedLinks: [{ label: "Donations", target: { kind: "feature", featureId: "donations" } }],
  },
  {
    id: "organization-audit-history",
    term: "Organization Audit History",
    category: "website-settings",
    definition:
      "The Organization-visible chronological record of administrative changes, including actions taken via Delegated Administration.",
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
    definition:
      "The audited workflow allowing a Platform Administrator to enter one Organization Scope and perform timed operational edits attributed directly to their Platform Administrator identity.",
    relatedArticleSlugs: ["platform-administration"],
    audiences: ["platform", "owner", "admin"],
    relatedLinks: [
      {
        label: "Platform Access",
        target: { kind: "route", href: "/platform/access", audience: ["platform"] },
      },
    ],
  },
];
