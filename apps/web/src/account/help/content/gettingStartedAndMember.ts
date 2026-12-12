import { helpArticleIndex } from "../indexMeta";
import type { HelpArticle, HelpArticleMeta } from "../types";

function meta(slug: string): HelpArticleMeta {
  const found = helpArticleIndex.find((entry) => entry.slug === slug);
  if (!found) throw new Error(`Missing help article metadata for slug: ${slug}`);
  return found;
}

export const gettingStartedAndMemberArticles: readonly HelpArticle[] = [
  {
    ...meta("getting-started-admin"),
    relatedSlugs: [
      "roster-and-status-automation",
      "events-rsvp-attendance",
      "settings-audit-export",
    ],
    glossaryTermIds: ["organization", "module", "organization-invitation", "first-run-setup"],
    sections: [
      {
        id: "checklist-and-modules",
        heading: "1. Choose your Modules and finish First-Run Setup",
        body: [
          "Every [[Organization]] can enable or disable individual [[Module]] capabilities without losing data. Disabling unused modules (such as Ticketing or Auditions) keeps navigation focused and marks their readiness items as not applicable.",
          "Use the Setup Checklist to see which configuration steps are complete and which integrations still need attention.",
        ],
        steps: [
          {
            title: "Review enabled Modules",
            detail:
              "Turn off any capabilities your group does not use right now; you can re-enable them later.",
            action: { label: "Open Modules", target: { kind: "feature", featureId: "modules" } },
          },
          {
            title: "Configure Organization identity & timezone",
            detail:
              "Set your Organization Timezone, Physical Address (for email footers), and logo so schedules and emails render accurately.",
            action: {
              label: "Open Organization Settings",
              target: { kind: "feature", featureId: "organization-settings" },
            },
          },
          {
            title: "Work through the Setup Checklist",
            detail:
              "Confirm each readiness item before opening your Organization to {performers} and patrons.",
            action: {
              label: "Open Setup Checklist",
              target: { kind: "feature", featureId: "setup-checklist" },
            },
          },
        ],
      },
      {
        id: "add-people",
        heading: "2. Build your roster and send invitations",
        body: [
          "You can create [[Organization Profile]] records (or import them via CSV) before anyone needs a login. When you are ready, send [[Organization Invitation]] emails to grant portal access.",
        ],
        actionLinks: [
          { label: "Go to Roster", target: { kind: "feature", featureId: "roster" } },
          {
            label: "Invitations & links",
            target: { kind: "feature", featureId: "roster", query: "section=invitations" },
          },
          {
            label: "Team & access",
            target: { kind: "feature", featureId: "organization-settings", query: "tab=team" },
          },
        ],
        callout: {
          tone: "tip",
          title: "Quick navigation shortcut",
          body: "Press Cmd+K (Mac) or Ctrl+K (Windows/Linux) anywhere to jump to pages, {performers}, events, settings, or help guides.",
        },
      },
    ],
  },
  {
    ...meta("member-portal-guide"),
    relatedSlugs: ["member-schedule-rsvps", "member-practice-player", "member-dues"],
    glossaryTermIds: ["organization-profile", "linked-rehearsal-rsvp", "offline-copy"],
    sections: [
      {
        id: "dashboard-overview",
        heading: "Your Member Dashboard",
        body: [
          "Your Member Dashboard brings together your next rehearsals and performances, open RSVP requests, featured assignments, practice tracks, polls, and dues status in one place.",
          "Check Arrive for your call time and Starts for the event time. Select the venue for directions. Choose View details for the address, notes, attire, and your assigned seat when available.",
          "Choose Open Practice Player for the next performance or select a linked song in its set list to practice that piece.",
        ],
        actionLinks: [
          { label: "Open Dashboard", target: { kind: "route", href: "/dashboard" } },
          {
            label: "Open My Schedule",
            target: { kind: "route", href: "/schedule", requiredModule: "events" },
          },
        ],
      },
      {
        id: "profile-and-directory",
        heading: "Keep your Profile and Directory preferences current",
        body: [
          "Your [[Organization Profile]] stores your contact details, {Part} assignment, emergency contacts, and directory opt-in preferences for this Organization.",
        ],
        actionLinks: [
          {
            label: "Edit My Profile",
            target: { kind: "route", href: "/profile", requiredModule: "roster" },
          },
          {
            label: "Browse Directory",
            target: { kind: "route", href: "/directory", requiredModule: "directory" },
          },
          {
            label: "View Resources",
            target: { kind: "route", href: "/member/resources", requiredModule: "resources" },
          },
        ],
      },
    ],
  },
  {
    ...meta("member-schedule-rsvps"),
    relatedSlugs: ["member-portal-guide", "member-practice-player"],
    glossaryTermIds: ["rsvp-deadline", "rsvp-expiry", "linked-rehearsal-rsvp"],
    sections: [
      {
        id: "performance-rsvps",
        heading: "Responding to Performances & RSVP Deadlines",
        body: [
          "Each Performance has an explicit [[RSVP Deadline]]. Responses stay open through 11:59 p.m. on that date in your Organization's timezone. After the deadline passes, normal self-service closes and an Organization Administrator must record additions or changes.",
          "**Pending** means you can still respond. If you miss the deadline and see **No response**, contact your director to make changes.",
          "If your Organization allows emergency cancellations and your recorded response is **Yes**, you can still submit a one-way **Emergency cancellation** through the end of the performance day from your email RSVP link, My Schedule, or the Member Dashboard. A brief reason is required, and Organization managers are alerted right away. Once canceled, only an Organization Administrator can re-add you.",
          "If your Organization enables [[RSVP Expiry]], unanswered Pending responses automatically convert to No after the deadline.",
        ],
        actionLinks: [
          {
            label: "View My Schedule",
            target: { kind: "route", href: "/schedule", requiredModule: "events" },
          },
        ],
      },
      {
        id: "schedule-set-list",
        heading: "Find the set list and scores",
        body: [
          "In **My schedule**, select **Set list** on the event card to see the running order, durations, and featured {performers}. If the performance has no set list yet, check back later.",
          "Choose **Score (PDF)** below a piece to open its music or **Download score bundle (ZIP)** to save all available scores. These links appear only when scores are available to you.",
        ],
      },
      {
        id: "linked-rehearsals",
        heading: "How Linked Rehearsals work",
        body: [
          "Rehearsals linked to a Performance inherit your parent Performance RSVP while you are attending (Yes or Pending). You can still decline an individual rehearsal by marking No and providing a brief absence note.",
          "If you decline the parent Performance (No), its linked rehearsals are automatically hidden from your schedule.",
        ],
        callout: {
          tone: "info",
          body: "Rehearsals do not have RSVP Deadlines or automatic RSVP Expiry, so you can update a rehearsal absence whenever your plans change.",
        },
      },
    ],
  },
  {
    ...meta("member-practice-player"),
    relatedSlugs: ["member-schedule-rsvps", "music-library-setlists"],
    glossaryTermIds: [
      "digital-score",
      "event-score-bundle",
      "offline-copy",
      "practice-player-link",
    ],
    sections: [
      {
        id: "listening-and-offline",
        heading: "Streaming tracks & saving Offline Copies",
        body: [
          "When an event has an approved Set List with published audio tracks, you can stream learning tracks directly from the Practice view. Save an [[Offline Copy]] on your device to practice without an internet connection—it refreshes automatically the next time you are online.",
        ],
        actionLinks: [
          {
            label: "Open Practice Player",
            target: { kind: "route", href: "/practice", requiredModule: "practice_player" },
          },
        ],
      },
      {
        id: "scores-and-bundles",
        heading: "Digital Scores & Event Score Bundles",
        body: [
          "For events you are attending, you can open each piece's [[Digital Score]] (automatically preferring a supplementary score matching your {Part} when available) or download a single [[Event Score Bundle]] ZIP containing every score on the approved Set List.",
        ],
      },
    ],
  },
  {
    ...meta("member-dues"),
    relatedSlugs: ["member-portal-guide", "account-and-sign-in"],
    glossaryTermIds: ["connected-payment-account", "payment-lifecycle"],
    sections: [
      {
        id: "checking-dues",
        heading: "Active Season dues & payment history",
        body: [
          "Open Season Dues to see your current Active Season balance, payment status, and past receipts. When online payments are active for your Organization, you can pay directly through the Organization's [[Connected Payment Account]].",
        ],
        actionLinks: [
          {
            label: "Open Season Dues",
            target: { kind: "route", href: "/dues", requiredModule: "dues" },
          },
        ],
      },
    ],
  },
];
