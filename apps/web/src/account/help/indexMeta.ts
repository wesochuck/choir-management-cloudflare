import type { HelpArticleMeta, HelpCategoryMeta } from "./types";

export const helpCategories: readonly HelpCategoryMeta[] = [
  {
    id: "getting-started",
    label: "Getting started",
    description: "First-run setup, workspaces, and signing in",
  },
  {
    id: "member-portal",
    label: "Member portal",
    description: "Dashboard, schedule, RSVPs, practice tracks, and dues",
  },
  {
    id: "roster-people",
    label: "Roster & people",
    description: "Profiles, status automation, invitations, contacts, and auditions",
  },
  {
    id: "events-attendance",
    label: "Events & attendance",
    description: "Performances, rehearsals, RSVP deadlines, attendance, and seating",
  },
  {
    id: "music-practice",
    label: "Music & practice",
    description: "Music library, digital scores, set lists, and practice player links",
  },
  {
    id: "communications",
    label: "Communications & polls",
    description: "Email and SMS broadcasts, custom domains, and engagement polls",
  },
  {
    id: "finance",
    label: "Ticketing, donations & dues",
    description: "Connected payments, ticket scanning, donor recognition, and seasons",
  },
  {
    id: "website-settings",
    label: "Website & settings",
    description: "Public website editor, modules, security, audit history, and exports",
  },
  {
    id: "account-security",
    label: "Account & security",
    description: "Passkeys, passwords, active sessions, and switching Organizations",
  },
  {
    id: "platform",
    label: "Platform administration",
    description: "Provisioning Organizations, delegated administration, and queue health",
  },
] as const;

export const helpArticleIndex: readonly HelpArticleMeta[] = [
  {
    slug: "getting-started-admin",
    title: "Getting started for Organization Administrators",
    summary:
      "Complete First-Run Setup, configure Modules, invite staff, and launch your Organization.",
    category: "getting-started",
    audiences: ["admin", "owner"],
    routePatterns: [
      { pathname: "/admin" },
      { pathname: "/admin/settings/setup-checklist" },
      { pathname: "/setup" },
    ],
    keywords: ["setup", "first-run", "launch", "checklist", "onboarding", "overview", "modules"],
    quickLinks: [
      { label: "Setup checklist", target: { kind: "feature", featureId: "setup-checklist" } },
      { label: "Manage modules", target: { kind: "feature", featureId: "modules" } },
      {
        label: "Invite members",
        target: { kind: "feature", featureId: "membership-invitations" },
      },
    ],
  },
  {
    slug: "member-portal-guide",
    title: "Using the Member Portal",
    summary:
      "Navigate your dashboard, respond to rehearsals and performances, practice music, and update your profile.",
    category: "member-portal",
    audiences: ["member"],
    routePatterns: [
      { pathname: "/dashboard" },
      { pathname: "/profile" },
      { pathname: "/directory" },
      { pathname: "/member/resources" },
      { pathname: "/member/polls", prefix: true },
    ],
    keywords: ["member", "dashboard", "profile", "directory", "resources", "polls", "portal"],
    quickLinks: [
      {
        label: "My schedule",
        target: { kind: "route", href: "/schedule", requiredModule: "events" },
      },
      {
        label: "My Profile",
        target: { kind: "route", href: "/profile", requiredModule: "roster" },
      },
      {
        label: "Practice",
        target: { kind: "route", href: "/practice", requiredModule: "practice_player" },
      },
    ],
  },
  {
    slug: "member-schedule-rsvps",
    title: "My Schedule & Linked Rehearsal RSVPs",
    summary:
      "Understand how Performance RSVPs, RSVP Deadlines, and Linked Rehearsals work for {performers}.",
    category: "member-portal",
    audiences: ["member"],
    requiredModule: "events",
    routePatterns: [{ pathname: "/schedule" }, { pathname: "/calendar" }],
    keywords: [
      "schedule",
      "rsvp",
      "rehearsal",
      "performance",
      "deadline",
      "calendar",
      "decline",
      "emergency cancellation",
      "late cancel",
    ],
    quickLinks: [
      {
        label: "Open My Schedule",
        target: { kind: "route", href: "/schedule", requiredModule: "events" },
      },
      { label: "Member Dashboard", target: { kind: "route", href: "/dashboard" } },
    ],
  },
  {
    slug: "member-practice-player",
    title: "Practice Player, Digital Scores & Offline Copies",
    summary:
      "Listen to approved learning tracks, download Event Score Bundles, and save Offline Copies for rehearsal.",
    category: "member-portal",
    audiences: ["member"],
    requiredModule: "practice_player",
    routePatterns: [{ pathname: "/practice" }],
    keywords: ["practice", "audio", "tracks", "offline", "scores", "pdf", "bundle", "player"],
    quickLinks: [
      {
        label: "Open Practice",
        target: { kind: "route", href: "/practice", requiredModule: "practice_player" },
      },
      {
        label: "My Schedule",
        target: { kind: "route", href: "/schedule", requiredModule: "events" },
      },
    ],
  },
  {
    slug: "member-dues",
    title: "Viewing and paying Season Dues",
    summary: "Check your Active Season dues balance, pay online, and review past payment history.",
    category: "member-portal",
    audiences: ["member"],
    requiredModule: "dues",
    routePatterns: [{ pathname: "/dues" }],
    keywords: ["dues", "season", "payment", "balance", "receipt"],
    quickLinks: [
      {
        label: "Open Season Dues",
        target: { kind: "route", href: "/dues", requiredModule: "dues" },
      },
    ],
  },
  {
    slug: "roster-and-status-automation",
    title: "Roster, Sections & Profile Status Automation",
    summary:
      "Manage Organization Profiles, {Part} assignments, On Break Timeout, and automatic status transitions.",
    category: "roster-people",
    audiences: ["admin", "owner"],
    requiredModule: "roster",
    routePatterns: [
      { pathname: "/admin/roster", prefix: true },
      { pathname: "/admin/roster", queryKey: "section", queryValue: "settings" },
    ],
    keywords: [
      "roster",
      "profile",
      "status",
      "on break",
      "automation",
      "timeout",
      "impersonation",
      "sections",
      "parts",
    ],
    quickLinks: [
      { label: "Open Roster", target: { kind: "feature", featureId: "roster" } },
      {
        label: "Status automation settings",
        target: { kind: "feature", featureId: "roster", query: "section=settings" },
      },
      {
        label: "Membership Invitations",
        target: { kind: "feature", featureId: "membership-invitations" },
      },
    ],
  },
  {
    slug: "invitations-contacts-auditions",
    title: "Invitations, Contacts & Auditions",
    summary:
      "Grant portal access via Organization Invitations, organize marketing Contacts, and review Auditions.",
    category: "roster-people",
    audiences: ["admin", "owner"],
    routePatterns: [
      { pathname: "/admin/settings/invitations" },
      { pathname: "/admin/invitations" },
      { pathname: "/admin/contacts", prefix: true },
      { pathname: "/admin/auditions", prefix: true },
    ],
    keywords: ["invitations", "contacts", "lists", "auditions", "inquiries", "onboarding"],
    quickLinks: [
      {
        label: "Membership Invitations",
        target: { kind: "feature", featureId: "membership-invitations" },
      },
      { label: "Contacts", target: { kind: "feature", featureId: "contacts" } },
      { label: "Auditions & Inquiries", target: { kind: "feature", featureId: "auditions" } },
    ],
  },
  {
    slug: "events-rsvp-attendance",
    title: "Events, RSVP Deadlines & Attendance Reconciliation",
    summary:
      "Schedule performances and rehearsals, configure RSVP Expiry, track RSVP Balance, and record attendance.",
    category: "events-attendance",
    audiences: ["admin", "owner"],
    requiredModule: "events",
    routePatterns: [
      { pathname: "/admin/events", prefix: true },
      { pathname: "/admin/rsvp", prefix: true },
      { pathname: "/admin/attendance", prefix: true },
      { pathname: "/admin/venues", prefix: true },
    ],
    keywords: [
      "events",
      "rehearsal",
      "performance",
      "rsvp",
      "deadline",
      "expiry",
      "emergency cancellation",
      "late cancel",
      "attendance",
      "reconciliation",
      "venues",
    ],
    quickLinks: [
      { label: "Manage Events", target: { kind: "feature", featureId: "events" } },
      { label: "RSVP Manager", target: { kind: "feature", featureId: "rsvp" } },
      { label: "Attendance", target: { kind: "feature", featureId: "attendance" } },
      { label: "Venues", target: { kind: "feature", featureId: "venues" } },
    ],
  },
  {
    slug: "seating-and-formations",
    title: "Seating Charts & Formations",
    summary:
      "Design reusable Seating Formations, auto-paint stage charts by Section Bucket or {Part}, and publish charts.",
    category: "events-attendance",
    audiences: ["admin", "owner", "member"],
    requiredModule: "seating",
    routePatterns: [
      { pathname: "/admin/seating", prefix: true },
      { pathname: "/seating", prefix: true },
    ],
    keywords: ["seating", "chart", "formation", "columns", "rows", "stage", "risers"],
    quickLinks: [
      { label: "Seating Manager", target: { kind: "feature", featureId: "seating" } },
      {
        label: "Seating Formations",
        target: { kind: "feature", featureId: "seating", query: "tab=formations" },
      },
    ],
  },
  {
    slug: "music-library-setlists",
    title: "Music Library, Digital Scores & Set Lists",
    summary:
      "Catalog works and movements, attach Primary and Supplementary Scores, approve Set Lists, and share Practice Player Links.",
    category: "music-practice",
    audiences: ["admin", "owner"],
    requiredModule: "music_library",
    routePatterns: [
      { pathname: "/admin/library", prefix: true },
      { pathname: "/admin/music", prefix: true },
      { pathname: "/admin/setlists", prefix: true },
      { pathname: "/admin/reports", queryKey: "tab", queryValue: "music-folders" },
    ],
    keywords: [
      "music",
      "library",
      "scores",
      "pdf",
      "recordings",
      "set list",
      "featured number",
      "practice player",
      "folders",
    ],
    quickLinks: [
      { label: "Music Library", target: { kind: "feature", featureId: "music-library" } },
      { label: "Set Lists", target: { kind: "feature", featureId: "setlists" } },
      {
        label: "Music Folder Report",
        target: { kind: "feature", featureId: "reports", query: "tab=music-folders" },
      },
    ],
  },
  {
    slug: "communications-and-polls",
    title: "Communications, Custom Email Domains & Polls",
    summary:
      "Send targeted Email and SMS campaigns, embed Personalized Magic Links, and track Engagement Polls.",
    category: "communications",
    audiences: ["admin", "owner"],
    requiredModule: "communications",
    routePatterns: [
      { pathname: "/admin/communications", prefix: true },
      { pathname: "/admin/polls", prefix: true },
    ],
    keywords: [
      "communications",
      "email",
      "sms",
      "brevo",
      "domain",
      "reply-to",
      "polls",
      "magic link",
      "templates",
    ],
    quickLinks: [
      { label: "Communications", target: { kind: "feature", featureId: "communications" } },
      { label: "Polls Dashboard", target: { kind: "feature", featureId: "polls" } },
      {
        label: "Email settings",
        target: {
          kind: "feature",
          featureId: "organization-settings",
          hash: "email-settings-title",
        },
      },
    ],
  },
  {
    slug: "ticketing-donations-dues",
    title: "Payments, Ticketing, Donations & Season Dues",
    summary:
      "Activate your Connected Payment Account, sell and scan tickets, manage donor recognition, and collect dues.",
    category: "finance",
    audiences: ["admin", "owner"],
    routePatterns: [
      { pathname: "/admin/tickets", prefix: true },
      { pathname: "/admin/ticketing", prefix: true },
      { pathname: "/admin/donations", prefix: true },
      { pathname: "/admin/seasons", prefix: true },
    ],
    keywords: [
      "stripe",
      "payments",
      "tickets",
      "scanner",
      "will-call",
      "donations",
      "checkout donation",
      "add-on donation",
      "ticket donation",
      "manual donation",
      "donor recognition",
      "awaiting next program",
      "in review",
      "export names",
      "mark as included",
      "ticket gifting",
      "give as a gift",
      "recipient",
      "claim",
      "verification",
      "find my tickets",
      "recognition",
      "dues",
      "seasons",
    ],
    quickLinks: [
      {
        label: "Payment settings",
        target: { kind: "feature", featureId: "organization-settings", hash: "payments-settings" },
      },
      { label: "Ticketing", target: { kind: "feature", featureId: "ticketing" } },
      { label: "Donations", target: { kind: "feature", featureId: "donations" } },
      { label: "Seasons & Dues", target: { kind: "feature", featureId: "seasons-dues" } },
    ],
  },
  {
    slug: "public-website-editor",
    title: "Structured Public Website & Custom Domains",
    summary:
      "Customize your Organization's public website, hero imagery, About/History pages, documents, and custom domain.",
    category: "website-settings",
    audiences: ["admin", "owner", "website-editor"],
    routePatterns: [{ pathname: "/admin/website", prefix: true }],
    keywords: ["website", "public", "domain", "branding", "documents", "pages", "editor"],
    quickLinks: [
      { label: "Public Website Editor", target: { kind: "feature", featureId: "public-website" } },
      {
        label: "Organization branding",
        target: {
          kind: "feature",
          featureId: "organization-settings",
          hash: "branding-settings-title",
        },
      },
    ],
  },
  {
    slug: "settings-audit-export",
    title: "Organization Settings, Security, Audit & Export",
    summary:
      "Configure timezone, branding, nonprofit compliance, Organization MFA, Audit History, and portable ZIP exports.",
    category: "website-settings",
    audiences: ["admin", "owner"],
    routePatterns: [
      { pathname: "/admin/settings", prefix: true },
      { pathname: "/admin/reports", prefix: true },
      { pathname: "/admin/resources", prefix: true },
    ],
    keywords: [
      "settings",
      "timezone",
      "address",
      "compliance",
      "mfa",
      "security",
      "audit",
      "export",
      "zip",
      "reports",
    ],
    quickLinks: [
      {
        label: "Organization Settings",
        target: { kind: "feature", featureId: "organization-settings" },
      },
      { label: "Modules", target: { kind: "feature", featureId: "modules" } },
      {
        label: "Organization Security",
        target: { kind: "feature", featureId: "organization-security" },
      },
      { label: "Reports", target: { kind: "feature", featureId: "reports" } },
    ],
  },
  {
    slug: "account-and-sign-in",
    title: "Your Account, Passkeys & Active Sessions",
    summary:
      "Manage passkeys, email sign-in codes, optional passwords, active browser sessions, and Organization switching.",
    category: "account-security",
    audiences: ["account", "member", "admin", "owner", "website-editor", "platform"],
    routePatterns: [{ pathname: "/account", prefix: true }],
    keywords: [
      "account",
      "passkey",
      "password",
      "security",
      "sessions",
      "organizations",
      "notifications",
    ],
    quickLinks: [
      { label: "Your Organizations", target: { kind: "route", href: "/account/organizations" } },
      { label: "Sign-in & security", target: { kind: "route", href: "/account/security" } },
      { label: "Active sessions", target: { kind: "route", href: "/account/sessions" } },
    ],
  },
  {
    slug: "platform-administration",
    title: "Platform Administration & Delegated Access",
    summary:
      "Provision Organizations, use timed Delegated Administration, monitor queue dead letters, and review email suppressions.",
    category: "platform",
    audiences: ["platform"],
    routePatterns: [{ pathname: "/platform", prefix: true }],
    keywords: [
      "platform",
      "delegated",
      "elevation",
      "mfa",
      "dead letters",
      "suppressions",
      "organizations",
    ],
    quickLinks: [
      {
        label: "Organizations",
        target: { kind: "route", href: "/platform/organizations", audience: ["platform"] },
      },
      {
        label: "Platform security",
        target: { kind: "route", href: "/platform/security", audience: ["platform"] },
      },
      {
        label: "Queue dead letters",
        target: { kind: "route", href: "/platform/dead-letters", audience: ["platform"] },
      },
      {
        label: "Email suppressions",
        target: { kind: "route", href: "/platform/email-suppressions", audience: ["platform"] },
      },
    ],
  },
];
