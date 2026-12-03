import { helpArticleIndex } from "../indexMeta";
import type { HelpArticle, HelpArticleMeta } from "../types";

function meta(slug: string): HelpArticleMeta {
  const found = helpArticleIndex.find((entry) => entry.slug === slug);
  if (!found) throw new Error(`Missing help article metadata for slug: ${slug}`);
  return found;
}

export const adminOperationsArticles: readonly HelpArticle[] = [
  {
    ...meta("roster-and-status-automation"),
    relatedSlugs: ["invitations-contacts-auditions", "events-rsvp-attendance"],
    glossaryTermIds: [
      "organization-profile",
      "on-break",
      "profile-status-automation",
      "on-break-timeout",
      "member-impersonation",
    ],
    sections: [
      {
        id: "profiles-and-parts",
        heading: "Organization Profiles, Sections & {Parts}",
        body: [
          "Each person on your roster has an [[Organization Profile]] with a Profile Status of **Active**, **On Break**, or **Inactive**. {Performer} eligibility is determined by having a {Part} assignment—administrator-only profiles without a {Part} are excluded from performer-only workflows and status automation.",
        ],
        actionLinks: [
          { label: "Open Roster", target: { kind: "feature", featureId: "roster" } },
          {
            label: "Add a {performer}",
            target: { kind: "feature", featureId: "roster", query: "action=add" },
          },
        ],
      },
      {
        id: "status-automation",
        heading: "Profile Status Automation & On Break Timeout",
        body: [
          "[[Profile Status Automation]] can automatically move a {performer} to Inactive after consecutive missed Performances and restore them to Active on a future attending RSVP. Separately, [[On Break Timeout]] moves automatically managed [[On Break]] profiles to Inactive after a configured number of calendar days (default 365).",
          "Both rules respect per-profile **manual status control**: enable manual control on an individual profile to exempt it from all automatic transitions.",
        ],
        actionLinks: [
          {
            label: "Configure Roster Automation",
            target: { kind: "feature", featureId: "roster", query: "section=settings" },
          },
        ],
        callout: {
          tone: "info",
          body: "Changing the miss threshold or On Break Timeout previews every affected profile before you save.",
        },
      },
      {
        id: "member-impersonation",
        heading: "Troubleshooting with Member Impersonation",
        body: [
          "Use [[Member Impersonation]] from a {performer}'s profile to view the Member Portal exactly as they see it. Impersonation is time-bounded, displays a persistent exit banner, and attributes any changes in audit history to both you and the member.",
        ],
      },
    ],
  },
  {
    ...meta("invitations-contacts-auditions"),
    relatedSlugs: ["roster-and-status-automation", "communications-and-polls"],
    glossaryTermIds: ["organization-invitation", "organization-profile"],
    sections: [
      {
        id: "organization-invitations",
        heading: "Granting portal access with Organization Invitations",
        body: [
          "Portal access is invitation-only. Send an [[Organization Invitation]] to an email address with an Organization Membership role (Member, Administrator, Owner, or Website Editor). Recipients activate their own passkey or password—administrators never handle passwords.",
        ],
        actionLinks: [
          {
            label: "Open Membership Invitations",
            target: { kind: "feature", featureId: "membership-invitations" },
          },
        ],
      },
      {
        id: "contacts-and-auditions",
        heading: "Community Contacts & Auditions",
        body: [
          "Keep patrons, alumni, and newsletter subscribers in **Contacts** separately from your active performing roster. Use **Auditions & Inquiries** to publish audition slots, review submissions, and convert accepted candidates into roster profiles.",
        ],
        actionLinks: [
          { label: "Manage Contacts", target: { kind: "feature", featureId: "contacts" } },
          { label: "Review Auditions", target: { kind: "feature", featureId: "auditions" } },
        ],
      },
    ],
  },
  {
    ...meta("events-rsvp-attendance"),
    relatedSlugs: [
      "seating-and-formations",
      "music-library-setlists",
      "roster-and-status-automation",
    ],
    glossaryTermIds: ["rsvp-deadline", "rsvp-expiry", "attendance-reconciliation"],
    sections: [
      {
        id: "scheduling-events",
        heading: "Scheduling Performances, Rehearsals & Venues",
        body: [
          "Create reusable Venues first, then schedule Performances and linked Rehearsals. Every Performance requires an explicit [[RSVP Deadline]] evaluated in your Organization Timezone.",
        ],
        actionLinks: [
          { label: "Manage Events", target: { kind: "feature", featureId: "events" } },
          {
            label: "Create New Event",
            target: { kind: "feature", featureId: "events", query: "action=new" },
          },
          { label: "Manage Venues", target: { kind: "feature", featureId: "venues" } },
        ],
      },
      {
        id: "rsvps-and-attendance",
        heading: "RSVP Balance, Expiry & Attendance Reconciliation",
        body: [
          "Use the RSVP Manager to monitor real-time RSVP Balance by {Part} and override responses after a deadline when needed. When **Emergency cancellations** is enabled in RSVP automation settings (on by default), {performers} who RSVP'd **Yes** can submit a one-way emergency cancellation with a required reason through the end of the performance day, which updates their RSVP to **No** and immediately sends an urgent email and inbox alert to Organization managers.",
          "When you record a {performer} as **Present** in Attendance, [[Attendance Reconciliation]] automatically reconciles their RSVP for that event (and the parent Performance for a linked Rehearsal) to Yes.",
        ],
        actionLinks: [
          { label: "Open RSVP Manager", target: { kind: "feature", featureId: "rsvp" } },
          { label: "Open Attendance", target: { kind: "feature", featureId: "attendance" } },
        ],
      },
    ],
  },
  {
    ...meta("seating-and-formations"),
    relatedSlugs: ["events-rsvp-attendance", "roster-and-status-automation"],
    glossaryTermIds: ["seating-formation"],
    sections: [
      {
        id: "formations-and-charts",
        heading: "Reusable Formations & Auto-Painting Charts",
        body: [
          "Define reusable [[Seating Formation]] templates (Columns or Rows, by Section Bucket or exact {Part}) and apply them to any event's seating chart. Published charts are displayed to {performers} from the director's perspective, back row first.",
        ],
        actionLinks: [
          { label: "Open Seating Manager", target: { kind: "feature", featureId: "seating" } },
          {
            label: "Manage Seating Formations",
            target: { kind: "feature", featureId: "seating", query: "tab=formations" },
          },
        ],
      },
    ],
  },
];
