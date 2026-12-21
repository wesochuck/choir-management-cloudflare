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
        id: "roster-invitations-and-linking",
        heading: "Inviting {Performers} & Linking Portal Accounts",
        body: [
          "The **Login account** column on the Roster shows each {performer}'s portal role (**Member**, **Admin**, **Owner**, **Website**, or **Box Office**), **Invited** when a direct invitation is pending, or **No account**. Use **Invite** in the Roster toolbar, or open a row's **⋯** menu (or **Edit profile**) to send a direct invitation, cancel a pending invite, change a role, grant Website Editor or Box Office access, or link an unlinked login.",
          "Open **Roster → Invitations & links** to create reusable join links and downloadable QR codes, review pending invitations, or link any portal accounts that did not auto-match a Profile by verified email.",
        ],
        actionLinks: [
          {
            label: "Open Invitations & links",
            target: { kind: "feature", featureId: "roster", query: "section=invitations" },
          },
          {
            label: "Open Team & access",
            target: { kind: "feature", featureId: "organization-settings", query: "tab=team" },
          },
        ],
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
        heading: "Granting portal access & managing Team & access",
        body: [
          "Portal access is invitation-only. Send an [[Organization Invitation]] from **Roster** (per profile or via **Roster → Invitations & links** for direct emails and reusable QR join links) or from **Organization Settings → Team & access** for Owners, Administrators, Website Editors, and Box Office accounts. Recipients activate their own passkey or password—administrators never handle passwords.",
          "Use **Organization Settings → Team & access** to audit everyone with elevated access (Owners, Administrators, Website Editors, and Box Office accounts, including roster members with delegated grants) or switch the filter to **All portal accounts** to promote an existing member.",
        ],
        actionLinks: [
          {
            label: "Open Invitations & links",
            target: { kind: "feature", featureId: "roster", query: "section=invitations" },
          },
          {
            label: "Open Team & access",
            target: { kind: "feature", featureId: "organization-settings", query: "tab=team" },
          },
        ],
      },
      {
        id: "contacts-and-auditions",
        heading: "Community Contacts & Auditions",
        body: [
          "Keep patrons, alumni, and newsletter subscribers in **Contacts** separately from your active performing roster. Use **Auditions & Inquiries** to publish audition slots, review submissions, and convert accepted candidates into roster profiles.",
          "Under **Contacts → Lists**, paid ticket purchases automatically populate an **Auto-managed** list for each performance (`<Concert Title> — Ticket Purchasers`, including every concert in a Ticket Bundle) and an Organization-wide **All Ticket Purchasers** list. Paid donations automatically populate **All Donors** and, when linked to a publication, `<Publication Name> — Donors`. Ticket buyers and donors who opt into marketing emails are also added to the **Auto-managed** **Marketing Opt-In** list and automatically removed from it if they unsubscribe. Past concert and closed publication lists are hidden by default to keep lists focused; toggle **Show past & closed lists** (or **Show past concert lists** in Contacts) to view or message them.",
          "In **Communications**, choose a single recipient type: **Members** (filtered by status, sections, and optional event RSVP with **Show past events**), **Contacts & Lists** (grouped into **Auto-managed lists** and **Custom lists**, with search, **Preview** to inspect members, and **Manage lists** / **Edit** links to Contacts), or **Ticket-holder notice** (Email-only urgent event updates for all paid ticket holders, with **Show past performances**). When you select a single auto-managed concert list under **Contacts & Lists**, event placeholders link to that concert automatically.",
          "Organization Owners and Administrators can rename auto-managed lists, edit their descriptions, view or adjust members, and select **New message** to email them in **Communications**, while deletion is prevented so future purchases and donations continue to populate the same lists.",
          "To collect signups at concerts or events, open **Contacts → Contact lists** and enable **Public email signup** to share the Organization-wide signup link (`/contacts/signup`) and downloadable QR code. For any custom contact list, choose **Signup link** to enable a list-specific link and QR code that you can disable or **Rotate link** anytime if a QR code is misused. Anyone who signs up is marked subscribed for email and added to **Marketing Opt-In** (plus the specific custom list when using a list link). Previously unsubscribed addresses are resubscribed, existing contact details are never overwritten, and hard-bounced or spam-complained addresses remain suppressed.",
        ],
        actionLinks: [
          { label: "Manage Contacts", target: { kind: "feature", featureId: "contacts" } },
          { label: "Review Auditions", target: { kind: "feature", featureId: "auditions" } },
        ],
      },
      {
        id: "audition-notification-warnings",
        heading: "Resolve migrated audition notification recipients",
        body: [
          "In **Auditions & Inquiries → Settings → Audition notifications**, look for **Review migrated notification recipients**. An Organization Owner or Administrator can resolve each listed address.",
          "Search for the address in **Contacts**. If the contact belongs to the intended recipient, open it, choose **Edit contact**, set **Linked Organization Profile**, and select **Save changes**. If there is no existing contact, enter the address in **Contact email** on the recipient's roster profile.",
          "Open the active profile in **Roster → Email & notifications**. Enable **Audition notices**, verify **Do not email** is off, and choose **Save Profile**. Return to Audition settings to confirm the warning clears when the listed address is eligible for delivery.",
          "If the address is obsolete or you configured notices at a different email, select **Dismiss warning** next to it. This saves immediately and leaves recipient preferences intact.",
        ],
        actionLinks: [
          {
            label: "Open Auditions & Inquiries",
            target: { kind: "feature", featureId: "auditions" },
          },
          { label: "Open Contacts", target: { kind: "feature", featureId: "contacts" } },
          { label: "Open Roster", target: { kind: "feature", featureId: "roster" } },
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
          "Create reusable Venues first, then schedule Performances and linked Rehearsals. Standard Performances require an explicit [[RSVP Deadline]] evaluated in your Organization Timezone.",
          "To sell tickets, open the Performance in **Events → Ticket sales** and select **Enable ticket sales**. By default, sales start when you save. To open later, check **Schedule ticket sales**, enter **Sales open** in the displayed Organization timezone before the performance starts, then save. The public performance and ticket link are visible right away. Buyers see the opening time until checkout opens automatically. Passes containing multiple performances wait for the latest opening.",
          "To open immediately, clear **Schedule ticket sales** and save. To stop sales and clear the schedule, turn off **Enable ticket sales** and save. This leaves the performance visible on the website.",
          "For optional Performances, open **Basics → Processing exemptions** in the event editor to independently enable **Exempt from RSVP processing** (removes the RSVP deadline requirement, skips automated pending-RSVP follow-ups and Pending-to-No expiration, and prevents misses from affecting member status automation while still letting {performers} optionally RSVP until start) or **Exempt from donations processing** (skips automated pre-performance donor list reminders).",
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
          "To collect seasonal dues at rehearsal, choose **Record cash dues** in **Attendance**. The shortcut opens **Seasons & Dues → Cash dues**. Choose the season, select the {performers} who paid, and review the cash total before recording. You can record dues for anyone on the roster, including {performers} who missed rehearsal.",
          "In **Attendance**, tap a {performer}'s row to check them in as **Present**. To mark an expected {performer} **Absent** directly from the **Unmarked** filter without accidental taps, swipe their row left (or tap the **‹** button on the right edge) and tap **Absent**. Use **Undo** in the top bar to reverse an individual change, or use **Mark remaining…** (**✓+** on mobile) to bulk-mark remaining unmarked expected {performers} **Absent** or remaining non-present expected {performers} **Present**.",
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
  {
    ...meta("email-in-group-aliases"),
    relatedSlugs: ["communications-and-polls", "events-rsvp-attendance"],
    glossaryTermIds: ["email-in-group-alias"],
    sections: [
      {
        id: "create-email-in-address",
        heading: "Creating an Email-In Address",
        body: [
          "An [[Email-In Group Alias]] gives Organization Owners and Administrators a dedicated address they can email directly from Gmail, Outlook, Apple Mail, or any other email client—without logging into the portal.",
          "Open **Communications → Email-In** and choose **New email-in address**, or click **Create email-in address** directly on an event in **RSVP Manager**. Choose an **Event RSVP list** (defaulting to Attending **Yes**, configurable to Pending, Declined, or All), a **Roster group** (filtered by roster status and optional {Parts}), or a **Contact list** (any auto-managed or custom list from **Contacts → Lists**).",
          "Newly created and rotated addresses include your Organization slug prefix (`groups+<org-slug>-<label>-<code>@...`) so administrators who manage multiple Organizations can tell addresses apart at a glance. Existing addresses continue to work without changes.",
          "Recipients are resolved live each time you send an email, respecting member and contact unsubscribes, bounce suppressions, do-not-email preferences, and the 500-recipient inbound limit.",
        ],
        actionLinks: [
          {
            label: "Open Email-In Addresses",
            target: { kind: "feature", featureId: "communications", query: "tab=email-in" },
          },
          { label: "Open RSVP Manager", target: { kind: "feature", featureId: "rsvp" } },
        ],
      },
      {
        id: "sending-security-attachments",
        heading: "Who Can Send, Replies & Attachments",
        body: [
          "**Authorized senders only:** Only Organization Owners and Organization Administrators sending from their verified portal email address are accepted. Emails from unauthorized or unauthenticated senders are rejected automatically without bouncing to outsiders.",
          "**Replies & receipts:** Outbound emails set **Reply-To** to the sending administrator so member replies come back to you—never back to the whole group. You also receive a confirmation receipt with the recipient count and a link to **Communications → Messages**.",
          "**Safe attachments:** Up to 10 safe file attachments (PDF, Office documents, images, audio, text, CSV, or calendar files; up to 10 MB per file and 15 MB total) are forwarded automatically. Executables, scripts, HTML, SVG, and archive files are rejected with an explanation email back to you.",
          "**Pause, rotate, or troubleshoot:** You can pause an address, rotate it to immediately invalidate an old address, or check **Recent email-in activity** under **Communications → Email-In** if a broadcast was not queued.",
        ],
      },
    ],
  },
];
