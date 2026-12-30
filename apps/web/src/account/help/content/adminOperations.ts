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
    relatedSlugs: [
      "invitations-contacts-auditions",
      "contacts-and-lists",
      "events-rsvp-attendance",
    ],
    glossaryTermIds: [
      "organization-profile",
      "roster-vs-contacts",
      "on-break",
      "profile-status-automation",
      "on-break-timeout",
      "manual-status-control",
      "member-impersonation",
    ],
    sections: [
      {
        id: "profiles-and-parts",
        heading: "Organization Profiles, Sections & {Parts}",
        body: [
          "Every person participating in your group gets an [[Organization Profile]] with a status of **Active**, **On Break**, or **Inactive**. Anyone with a {Part} assignment counts as a performing member for RSVPs, attendance, and status rules. Staff profiles without a {Part} are left out of performer workflows.",
          "Not sure whether someone belongs on the Roster or in Contacts? See [[Roster vs. Contacts]].",
        ],
        bullets: [
          "To add one person: open **Roster** and click **Add {performer}**.",
          "To add many people at once: use CSV import inside **Roster** with a [[CSV File]] spreadsheet from Excel or Google Sheets.",
          "The **Login account** column shows whether each person can sign in (**Member**, **Admin**, **Owner**, **Website**, **Box Office**, **Invited**, or **No account**).",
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
        heading: "Automatic Active / On Break / Inactive rules",
        body: [
          "[[Profile Status Automation]] saves you manual cleanup: it can mark a {performer} **Inactive** after consecutive missed performances (default: 3) and bring them back to **Active** when they RSVP **Yes** to a future concert.",
          "Separately, [[On Break Timeout]] moves automatically managed [[On Break]] profiles to **Inactive** after a set number of calendar days (default: 365).",
        ],
        callout: {
          tone: "info",
          title: "Preview before saving",
          body: "Changing the miss threshold or On Break Timeout shows you every person who would change status before you save. Turn on [[Manual Status Control]] on any individual profile to exempt them from automatic changes.",
        },
        actionLinks: [
          {
            label: "Configure Roster Automation",
            target: { kind: "feature", featureId: "roster", query: "section=settings" },
          },
        ],
      },
      {
        id: "member-impersonation",
        heading: "Preview what a member sees (View as member)",
        body: [
          "If a {performer} says something looks confusing or missing, open their profile in **Roster** and start [[Member Impersonation]]. A persistent banner stays at the top so you can exit anytime, and every change is clearly logged.",
        ],
        troubleshooting: [
          {
            issue: "A member's status changed back automatically after I edited it",
            fix: "Open their profile and turn on [[Manual Status Control]] so automatic rules leave their status alone.",
          },
          {
            issue: "A person signed up with a different email than the one on the roster",
            fix: "Open **Roster → Invitations & links** to manually link their login to the right profile.",
          },
          {
            issue:
              "I want to see every email sent to a member (including receipts, invitations, and reminders)",
            fix: "Open the member's profile → **Activity**, then switch the view filter to **Emails**. Turn on **Show suppressed / skipped** to inspect blocked attempts. Global sign-in codes and password resets remain separate for multi-Organization privacy.",
          },
          {
            issue:
              "I can't permanently delete a profile, or I want to remove someone from Contacts when archiving",
            fix: "Profiles with attendance, RSVP, dues, folder, poll, message, or suppression history must be archived instead of deleted. From the profile's **⋯** menu choose **Archive**, then select **Keep Contacts** (default) or **Delete unused roster-email Contacts**. Removing unused Contacts also clears the profile's email address—restoring the profile later won't restore the email.",
          },
        ],
      },
    ],
  },
  {
    ...meta("invitations-contacts-auditions"),
    relatedSlugs: ["roster-and-status-automation", "box-office-check-in", "public-website-editor"],
    glossaryTermIds: ["organization-invitation", "box-office"],
    sections: [
      {
        id: "who-can-do-what",
        heading: "Who can do what? (Team roles at a glance)",
        body: [
          "The portal is invite-only. Nobody ever creates or shares a password for someone else—people activate their own sign-in through an [[Organization Invitation]].",
        ],
        table: {
          headers: ["Role", "What they can do"],
          rows: [
            [
              "Organization Owner",
              "Everything—including Stripe payments, ownership transfer, deleting the group, and managing Administrators.",
            ],
            [
              "Organization Administrator",
              "Full day-to-day management: roster, events, music, emails, tickets, donations, and settings.",
            ],
            [
              "Member",
              "Personal dashboard, schedule, RSVPs, practice tracks, calendar sync, directory, resources, and dues.",
            ],
            [
              "Website Editor",
              "Edit and publish the public website and public PDFs only. Can be added to a member or invited standalone.",
            ],
            [
              "Box Office",
              "Show-day ticket check-in, Will Call list, door CSV, and resending ticket emails. Cannot refund or change prices.",
            ],
          ],
        },
      },
      {
        id: "sending-invites",
        heading: "How to invite members or helpers",
        steps: [
          {
            title: "Invite a single {performer} from the Roster",
            detail:
              "Use **Invite** in the Roster toolbar—or open a person's **⋯** menu (or **Edit profile**)—to email an invite, cancel a pending invite, change a role, or link an unlinked login.",
            action: { label: "Open Roster", target: { kind: "feature", featureId: "roster" } },
          },
          {
            title: "Create reusable join links or QR codes",
            detail:
              "Open **Roster → Invitations & links** to share a link or printable QR code at rehearsal, check pending invitations, or fix unlinked accounts.",
            action: {
              label: "Open Invitations & links",
              target: { kind: "feature", featureId: "roster", query: "section=invitations" },
            },
          },
          {
            title: "Review elevated access in Team & access",
            detail:
              "Open **Organization Settings → Team & access** to see every Owner, Administrator, Website Editor, and [[Box Office]] helper in one place—or filter to **All portal accounts** to promote an existing member.",
            action: {
              label: "Open Team & access",
              target: { kind: "feature", featureId: "organization-settings", query: "tab=team" },
            },
          },
        ],
        troubleshooting: [
          {
            issue: "A volunteer only needs to edit the website or scan tickets",
            fix: "Invite them from **Team & access** as a standalone **Website Editor** or **Box Office** account so they don't clutter your performing roster.",
          },
          {
            issue: "A member joined through a QR link, but their schedule looks empty",
            fix: "Their login may not be linked to their roster profile yet. Link it under **Roster → Invitations & links**.",
          },
        ],
      },
    ],
  },
  {
    ...meta("contacts-and-lists"),
    relatedSlugs: [
      "communications-and-polls",
      "donations-and-programs",
      "invitations-contacts-auditions",
    ],
    glossaryTermIds: ["roster-vs-contacts", "csv-spreadsheet"],
    sections: [
      {
        id: "roster-vs-contacts",
        heading: "Keep community contacts separate from your roster",
        body: [
          "Use **Contacts** for audience members, donors, alumni, and newsletter subscribers so marketing emails never collide with member rehearsal notices.",
        ],
        table: {
          headers: ["Use Roster for…", "Use Contacts for…"],
          rows: [
            ["Current, on-break, or past {performers}", "Ticket buyers and audience members"],
            ["Directors and staff with portal logins", "Donors, sponsors, and alumni"],
            ["RSVPs, attendance, seating, and dues", "Concert announcements and newsletters"],
          ],
        },
        actionLinks: [
          { label: "Manage Contacts", target: { kind: "feature", featureId: "contacts" } },
        ],
      },
      {
        id: "auto-managed-lists",
        heading: "Automatic (auto-managed) mailing lists",
        body: [
          "Under **Contacts → Lists**, the system builds and updates several lists for you automatically:",
        ],
        bullets: [
          "**`<Concert Title> — Ticket Purchasers`:** Everyone who buys a ticket for that concert (including bundles).",
          "**All Ticket Purchasers:** Everyone who has ever bought a ticket.",
          "**All Donors** (and **`<Publication Name> — Donors`**): Everyone with a paid donation.",
          "**Marketing Opt-In:** Ticket buyers and donors who agreed to marketing emails (removed automatically if they unsubscribe).",
        ],
        callout: {
          tone: "info",
          body: "Past concert and closed publication lists stay hidden to reduce clutter. Turn on **Show past & closed lists** (or **Show past concert lists**) to view or email them. You can rename or email auto-managed lists, and deletion is blocked so future purchases keep updating them.",
        },
      },
      {
        id: "public-signup-links",
        heading: "Collect email signups at concerts (links & QR codes)",
        steps: [
          {
            title: "Open Contacts → Contact lists",
            detail:
              "Enable **Public email signup** for your Organization-wide signup link (`/contacts/signup`) and printable QR code—or choose **Signup link** on any custom list for a list-specific QR code.",
            action: {
              label: "Manage Contacts",
              target: { kind: "feature", featureId: "contacts" },
            },
          },
          {
            title: "Display or share the QR code",
            detail:
              "Put the QR code in your printed program or lobby table. Anyone who signs up is subscribed and added to **Marketing Opt-In** (plus the specific list if using a list link).",
          },
          {
            title: "Rotate if a link is misused",
            detail:
              "You can disable a signup link or click **Rotate link** anytime to invalidate the old QR code immediately.",
          },
        ],
        expectedResult:
          "Existing contact info is never overwritten by a public signup, and addresses that previously bounced hard or reported spam stay safely blocked.",
      },
      {
        id: "contact-email-history",
        heading: "Review email history for a contact",
        body: [
          "Open any contact to view the **Emails** tab, which lists every Organization email sent to that contact—including campaigns, ticket confirmations, gifts, ticket lookups, donation receipts and thank-you emails, checkout reminders, and audition notices. If the contact is linked to a roster profile, profile-targeted emails appear here as well.",
          "Use the category filter to narrow results, or turn on **Show suppressed / skipped** to see attempts blocked by unsubscribes or provider suppressions.",
        ],
      },
    ],
  },
  {
    ...meta("auditions-and-inquiries"),
    relatedSlugs: ["roster-and-status-automation", "contacts-and-lists"],
    glossaryTermIds: ["organization-profile"],
    sections: [
      {
        id: "running-auditions",
        heading: "Set up slots, review submissions & add accepted members",
        steps: [
          {
            title: "Configure audition slots or open-inquiry mode",
            detail:
              "Open **Auditions & Inquiries → Settings** to choose **Auditions Required** (with specific time slots) or **Open Interest / No Audition** (with your regular rehearsal schedule), turn on notifications, and control what prospective members see.",
            action: {
              label: "Open Auditions & Inquiries",
              target: { kind: "feature", featureId: "auditions" },
            },
          },
          {
            title: "Share the public signup form",
            detail:
              "Link directly to your audition or join page from your **Public Website** buttons or emails so new people can sign up without logging in.",
          },
          {
            title: "Message, track outreach & convert members",
            detail:
              "Use **Message** (or **Send message** in the row menu) to email a prospective singer using your organization's email sender and automatically mark them **Contacted**. In **Open Interest / No Audition** mode, **Convert to Profile** appears directly on contacted rows; in **Auditions Required** mode, you can still schedule a timed slot before converting.",
          },
        ],
        expectedResult:
          "Accepted candidates show up on your **Roster** ready to be invited when your season begins.",
      },
      {
        id: "audition-notification-warnings",
        heading: "Resolve migrated audition notification recipients",
        body: [
          "If your group migrated from an older system, **Auditions & Inquiries → Settings → Audition notifications** may show a **Review migrated notification recipients** warning. Clear each listed address below:",
        ],
        steps: [
          {
            title: "Match the email to the intended person",
            detail:
              "Search **Contacts** for the address. If found, choose **Edit contact**, set **Linked Organization Profile**, and select **Save changes**. If not found, add the address under **Contact email** on that person's roster profile.",
            action: { label: "Open Contacts", target: { kind: "feature", featureId: "contacts" } },
          },
          {
            title: "Turn on Audition notices on their profile",
            detail:
              "Open their active profile in **Roster → Email & notifications**. Enable **Audition notices**, confirm **Do not email** is off, and click **Save Profile**.",
            action: { label: "Open Roster", target: { kind: "feature", featureId: "roster" } },
          },
          {
            title: "Confirm or dismiss",
            detail:
              "Return to Audition settings—the warning clears automatically once the address can receive mail. If the address is outdated, click **Dismiss warning** beside it.",
          },
        ],
      },
    ],
  },
  {
    ...meta("events-rsvp-attendance"),
    relatedSlugs: [
      "venues-and-locations",
      "seating-and-formations",
      "music-library-setlists",
      "seasons-and-cash-dues",
    ],
    glossaryTermIds: [
      "rsvp-deadline",
      "rsvp-expiry",
      "emergency-cancellation",
      "attendance-reconciliation",
    ],
    sections: [
      {
        id: "scheduling-events",
        heading: "Scheduling Performances, Rehearsals & Ticket Sales",
        body: [
          "Create reusable **Venues** first, then add each **Performance** and its linked **Rehearsals**. Standard performances need an [[RSVP Deadline]] set in your group's timezone.",
          "To sell tickets, open the Performance in **Events → Ticket sales** and select **Enable ticket sales**. By default, sales start when you save. To open later, check **Schedule ticket sales**, enter **Sales open** in the displayed Organization timezone before the performance starts, then save. Buyers see the opening time until checkout opens automatically. Passes containing multiple performances wait for the latest opening.",
          "To open immediately, clear **Schedule ticket sales** and save. To stop sales and clear the schedule, turn off **Enable ticket sales** and save (the performance stays visible on your website).",
        ],
        bullets: [
          "**Optional performances:** Open **Basics → Processing exemptions** to turn on **Exempt from RSVP processing** (no deadline, skips reminder emails and status penalties while still letting {performers} RSVP) or **Exempt from donations processing** (skips donor-list reminder emails).",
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
        heading: "Monitoring RSVPs & Taking Attendance",
        body: [
          "Use **RSVP Manager** to check headcount by {Part} and override responses after a deadline. When **Emergency cancellations** is on (the default), a {performer} who said **Yes** can submit a one-way [[Emergency Cancellation]] with a reason through the end of performance day, alerting managers immediately.",
        ],
        steps: [
          {
            title: "Check people in as Present",
            detail:
              "In **Attendance**, tap a {performer}'s row to mark them **Present**. [[Attendance Reconciliation]] automatically sets their RSVP (and parent performance RSVP for a linked rehearsal) to **Yes**.",
            action: {
              label: "Open Attendance",
              target: { kind: "feature", featureId: "attendance" },
            },
          },
          {
            title: "Mark someone Absent safely",
            detail:
              "From the **Unmarked** filter, swipe a row left (or tap the **‹** button on the right edge) and tap **Absent** to avoid accidental taps.",
          },
          {
            title: "Undo or bulk-mark the rest",
            detail:
              "Use **Undo** in the top bar to reverse a single tap, or use **Mark remaining…** (**✓+** on mobile) to finish the rest of the room quickly.",
          },
        ],
        callout: {
          tone: "tip",
          title: "Collecting dues at rehearsal?",
          body: "Tap **Record cash dues** inside **Attendance** to jump straight to **Seasons & Dues → Cash dues** and record payments for anyone on the roster.",
        },
        actionLinks: [
          { label: "Open RSVP Manager", target: { kind: "feature", featureId: "rsvp" } },
        ],
      },
      {
        id: "performance-series",
        heading: "Managing a Performance Series (multi-night runs)",
        body: [
          "Group sequential performances (such as a Thursday/Friday/Saturday concert run) into a [[Performance Series]] so {performers} can RSVP to all nights at once while each night keeps its own roster, attendance, seating, folders, and ticketing.",
          "Do not use a Performance Series for an entire season of different concerts—use separate performances and **Seasons** instead so member RSVP cards and linked rehearsals stay focused on one concert run at a time.",
        ],
        steps: [
          {
            title: "Create a new multi-night series",
            detail:
              "From **Events**, open the **New** menu and select **New performance series**. Enter the shared venue, RSVP deadline, default call time, and add two or more dates.",
          },
          {
            title: "Group existing performances",
            detail:
              "Select two or more standalone performances in **Events**, enter a series name in the selection bar, and click **Group into series**. Existing RSVPs, history, tickets, and seating stay intact.",
          },
          {
            title: "Edit shared fields or link rehearsals",
            detail:
              "When editing any performance in a series, check **Apply changed shared fields** to propagate venue, duration, RSVP deadline, call time, or details to all active sibling nights. When creating a rehearsal, choose the series from the **Parent performance or series** selector.",
          },
          {
            title: "Rename or ungroup non-destructively",
            detail:
              "Use the **Performance series** bar above the events list to **Rename** or **Ungroup** a series without deleting any performances or RSVPs.",
          },
        ],
      },
    ],
  },
  {
    ...meta("venues-and-locations"),
    relatedSlugs: ["events-rsvp-attendance"],
    sections: [
      {
        id: "managing-venues",
        heading: "Save locations once, reuse them on every event",
        body: [
          "Keeping rehearsal halls and concert venues in **Venues** prevents typos and gives members consistent addresses and map links across their Dashboard, Schedule, and phone calendar.",
        ],
        steps: [
          {
            title: "Add a venue",
            detail:
              "Open **Venues**, add the venue's name, street address, and optional seating capacity or arrival notes, then save.",
            action: { label: "Manage Venues", target: { kind: "feature", featureId: "venues" } },
          },
          {
            title: "Attach it to events",
            detail:
              "When creating or editing any rehearsal or performance in **Events**, pick the saved venue from the dropdown.",
            action: { label: "Manage Events", target: { kind: "feature", featureId: "events" } },
          },
        ],
        troubleshooting: [
          {
            issue: "A member says venue directions aren't working",
            fix: "Make sure the venue has a full street address (street, city, state/province, and postal code) saved on it.",
          },
        ],
      },
    ],
  },
  {
    ...meta("seating-and-formations"),
    relatedSlugs: ["events-rsvp-attendance", "roster-and-status-automation"],
    glossaryTermIds: ["seating-formation", "section-bucket"],
    sections: [
      {
        id: "formations-and-charts",
        heading: "Administrators: build layouts & publish seating charts",
        body: [
          "Instead of dragging every person one by one, save a reusable [[Seating Formation]] template arranged in columns or rows—color-coded by [[Section Bucket]] or exact {Part}.",
        ],
        steps: [
          {
            title: "Create a formation template",
            detail:
              "Open **Seating → Formations**, choose rows or columns, and define your riser layout once so you can reuse it every concert.",
            action: {
              label: "Manage Seating Formations",
              target: { kind: "feature", featureId: "seating", query: "tab=formations" },
            },
          },
          {
            title: "Apply it to an event & publish",
            detail:
              "Select the performance in **Seating**, apply your formation to auto-fill spots, adjust anyone manually, and publish when ready.",
            action: {
              label: "Open Seating Manager",
              target: { kind: "feature", featureId: "seating" },
            },
          },
        ],
      },
      {
        id: "member-find-seat",
        heading: "Members: find your seat on stage",
        body: [
          "Once your director publishes a chart for a concert, open your event details from **Dashboard** or **My Schedule** to see your assigned row and spot. Charts are shown from the director's point of view, with the back row at the top.",
        ],
        actionLinks: [
          {
            label: "Open My Schedule",
            target: {
              kind: "route",
              href: "/schedule",
              requiredModule: "events",
              audience: ["member"],
            },
          },
        ],
      },
    ],
  },
  {
    ...meta("email-in-group-aliases"),
    relatedSlugs: ["communications-and-polls", "events-rsvp-attendance", "contacts-and-lists"],
    glossaryTermIds: ["email-in-group-alias"],
    sections: [
      {
        id: "create-email-in-address",
        heading: "Create an Email-In address",
        body: [
          "An [[Email-In Group Alias]] lets you email a group straight from Gmail, Outlook, or Apple Mail—without signing in to the portal.",
        ],
        steps: [
          {
            title: "Create the address",
            detail:
              "Open **Communications → Email-In** and choose **New email-in address** (or click **Create email-in address** directly on an event in **RSVP Manager**).",
            action: {
              label: "Open Email-In Addresses",
              target: { kind: "feature", featureId: "communications", query: "tab=email-in" },
            },
          },
          {
            title: "Pick who receives emails sent to it",
            detail:
              "Choose an **Event RSVP list** (defaults to **Yes**, or change to Pending, Declined, or All), a **Roster group** (by status and {Parts}), or a **Contact list**.",
          },
          {
            title: "Send from your normal inbox",
            detail:
              "Copy the generated address (`groups+<org-slug>-<label>-<code>@...`) into your email app's **To** field. Recipients update live each time you send, skipping unsubscribed and bounced addresses (up to 500 recipients per message).",
          },
        ],
        expectedResult:
          "Member replies go straight back to you (never to the whole group), and you receive a quick confirmation email with the recipient count and a link to **Communications → Messages**.",
      },
      {
        id: "sending-security-attachments",
        heading: "Who can send, attachments & troubleshooting",
        bullets: [
          "**Approved senders only:** Only Organization Owners and Administrators sending from their verified portal email address can send to these addresses. Unauthorized messages are quietly blocked.",
          "**Safe attachments allowed:** PDFs, Word/Excel/PowerPoint files, images, audio, text, CSV, and calendar files—up to **10 files**, **10 MB per file**, and **15 MB total**.",
          "**Blocked for safety:** Programs/executables, scripts, HTML, SVG, and ZIP/archive files are rejected with an explanation email back to you.",
          "**Pause or replace:** Pause an address anytime, or **Rotate** it to shut off the old address and issue a new one.",
        ],
        troubleshooting: [
          {
            issue: "My email wasn't delivered to the group",
            fix: "Open **Communications → Email-In → Recent email-in activity** to see the reason. Most often it was sent from a different email address than your login, or included a blocked attachment.",
          },
        ],
        actionLinks: [
          { label: "Open RSVP Manager", target: { kind: "feature", featureId: "rsvp" } },
        ],
      },
    ],
  },
];
