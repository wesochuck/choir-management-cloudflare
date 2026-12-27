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
      "invitations-contacts-auditions",
      "events-rsvp-attendance",
      "settings-audit-export",
    ],
    glossaryTermIds: [
      "organization",
      "first-run-setup",
      "module",
      "organization-invitation",
      "roster-vs-contacts",
    ],
    sections: [
      {
        id: "checklist-and-modules",
        heading: "1. Set up the basics first",
        prerequisites: [
          "You need **Organization Owner** or **Organization Administrator** access.",
          "Have your group's mailing address (or PO box), logo, and local timezone handy.",
        ],
        body: [
          "Your [[Organization]] comes with optional features called [[Module]]s. Turning off features you do not use yet keeps the sidebar simple—and never deletes any data.",
        ],
        steps: [
          {
            title: "Turn off unused Modules",
            detail:
              "Disable anything your group is not ready for (like Ticketing, Seating, or Auditions). You can turn it back on anytime.",
            action: { label: "Open Modules", target: { kind: "feature", featureId: "modules" } },
          },
          {
            title: "Set your name, timezone, and mailing address",
            detail:
              "Add your group's timezone so rehearsal times and RSVP deadlines match your clock, plus a postal address for email footers.",
            action: {
              label: "Open Organization Settings",
              target: { kind: "feature", featureId: "organization-settings" },
            },
          },
          {
            title: "Follow the Setup Checklist",
            detail:
              "This resumable [[First-Run Setup]] checklist shows what is already done and what still needs attention before launch.",
            action: {
              label: "Open Setup Checklist",
              target: { kind: "feature", featureId: "setup-checklist" },
            },
          },
        ],
        expectedResult:
          "Required items turn complete as you save them, and unused features disappear from your menu until you enable them.",
      },
      {
        id: "add-people",
        heading: "2. Add your roster, then invite people",
        body: [
          "You can build your roster before anyone needs to log in. Add [[Organization Profile]] records one at a time or upload a [[CSV File]] spreadsheet. Keep ticket buyers and newsletter subscribers in **Contacts** instead—see [[Roster vs. Contacts]].",
          "When you are ready for {performers} to sign in, send an [[Organization Invitation]] email or share a reusable join link/QR code.",
        ],
        steps: [
          {
            title: "Add {performers} to the Roster",
            detail: "Include each person's name, email, and {Part} so attendance and RSVPs work.",
            action: { label: "Go to Roster", target: { kind: "feature", featureId: "roster" } },
          },
          {
            title: "Invite members and helpers",
            detail:
              "Send direct invites or generate a QR code for rehearsal night. Give board members or door volunteers only the role they need in **Team & access**.",
            action: {
              label: "Invitations & links",
              target: { kind: "feature", featureId: "roster", query: "section=invitations" },
            },
          },
        ],
        callout: {
          tone: "tip",
          title: "Fastest way to get around",
          body: "Press **Cmd+K** (Mac) or **Ctrl+K** (Windows/Linux) anywhere to jump straight to pages, {performers}, events, settings, or help guides. Press **?** anytime to open help for the page you are on.",
        },
        actionLinks: [
          {
            label: "Team & access",
            target: { kind: "feature", featureId: "organization-settings", query: "tab=team" },
          },
        ],
      },
      {
        id: "first-concert-path",
        heading: "3. Typical path to your first concert",
        body: ["Most groups follow this order once their roster is in place:"],
        bullets: [
          "Save your rehearsal hall and concert hall under **Venues** so addresses fill in automatically.",
          "Create your **Performance** first in **Events**, then add linked **Rehearsals** underneath it.",
          "Add songs and practice tracks in **Music Library**, then build and approve the concert's **Set List**.",
          "If selling tickets or taking donations online, connect your bank-payout account in **Payment Settings** and turn on **Tickets** or **Donations**.",
          "Send an announcement from **Communications** so {performers} get a one-tap link to RSVP and practice.",
        ],
        troubleshooting: [
          {
            issue: "A feature I want is missing from the sidebar",
            fix: "Open **Settings → Modules** and check that the feature is switched on.",
          },
          {
            issue: "Someone says they never received their invite email",
            fix: "Check their email spelling in **Roster → Invitations & links**, ask them to check Spam/Junk, or share a direct join link instead.",
          },
        ],
      },
    ],
  },
  {
    ...meta("getting-started-member"),
    relatedSlugs: [
      "member-portal-guide",
      "member-schedule-rsvps",
      "member-practice-player",
      "account-and-sign-in",
    ],
    glossaryTermIds: ["passkey", "magic-link", "offline-copy", "rsvp-deadline"],
    sections: [
      {
        id: "first-sign-in",
        heading: "1. Your first sign-in",
        body: [
          "You do not need to remember another password. The portal works with a [[Passkey]] (Face ID, Touch ID, fingerprint, or device PIN) or a one-time code sent to your email.",
        ],
        steps: [
          {
            title: "Open your invitation link",
            detail:
              "Click the link in your invite email (or scan your group's join QR code) and confirm your email address.",
          },
          {
            title: "Choose how to sign in next time",
            detail:
              "Set up a [[Passkey]] for quick one-tap login, or just keep using one-time email codes whenever you sign in.",
            action: {
              label: "Sign-in & security",
              target: { kind: "route", href: "/account/security" },
            },
          },
          {
            title: "Check your profile details",
            detail:
              "Verify your phone number, emergency contact, and whether you want to appear in the member directory.",
            action: {
              label: "Open My Profile",
              target: { kind: "route", href: "/profile", requiredModule: "roster" },
            },
          },
        ],
        expectedResult:
          "Next time you visit the portal, you land on your Member Dashboard showing upcoming rehearsals, concerts, and anything waiting for your response.",
      },
      {
        id: "everyday-member-tasks",
        heading: "2. What you will use most often",
        bullets: [
          "**Answer RSVPs:** Open **My Schedule** (or tap the [[Magic Link]] in an email) to say Yes or No to upcoming performances.",
          "**Practice music:** Open **Practice** to listen to learning tracks, save an [[Offline Copy]] for practicing without Wi-Fi, or grab PDF sheet music.",
          "**Sync your phone calendar:** Open **Calendar** to add rehearsals and concerts automatically to Apple, Google, or Outlook Calendar.",
          "**Check dues:** If your group collects dues here, open **Season Dues** to view your balance or receipts.",
        ],
        troubleshooting: [
          {
            issue: "I didn't receive my sign-in code or invite email",
            fix: "Check Spam, Junk, or Promotions, and confirm your director has the same email address on your roster profile.",
          },
          {
            issue: "I belong to more than one performing group",
            fix: "Open **Your Organizations** in Account settings to switch between groups cleanly.",
          },
        ],
        actionLinks: [
          { label: "Member Dashboard", target: { kind: "route", href: "/dashboard" } },
          {
            label: "Open My Schedule",
            target: { kind: "route", href: "/schedule", requiredModule: "events" },
          },
          {
            label: "Your Organizations",
            target: { kind: "route", href: "/account/organizations" },
          },
        ],
      },
    ],
  },
  {
    ...meta("member-portal-guide"),
    relatedSlugs: [
      "getting-started-member",
      "member-schedule-rsvps",
      "member-calendar-subscription",
      "member-practice-player",
      "member-dues",
    ],
    glossaryTermIds: ["organization-profile", "linked-rehearsal-rsvp", "offline-copy"],
    sections: [
      {
        id: "dashboard-overview",
        heading: "Your Member Dashboard",
        body: [
          "Your Member Dashboard puts your next rehearsals and performances, open RSVP requests, featured songs, practice tracks, polls, and dues status on one screen.",
          "Check **Arrive** for your call time and **Starts** for the event time. Select the venue for directions. Choose View details for the address, notes, attire, and your assigned seat when available.",
          "Choose **Open Practice Player** for the next performance or select a linked song in its set list to practice that piece.",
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
        id: "install-as-app",
        heading: "Add the portal to your home screen",
        body: [
          "You can install this choir portal as an app on your phone, tablet, or computer for one-tap access and offline practice playback—no app store download required.",
        ],
        steps: [
          {
            title: "On iPhone or iPad (Safari)",
            detail:
              "Open your choir portal in Safari, tap the **Share** button, then choose **Add to Home Screen** and tap **Add**.",
          },
          {
            title: "On Android or desktop (Chrome, Edge)",
            detail:
              "Tap **Install app** when the **Add to your home screen** card appears on your Member Dashboard or Practice page, or use your browser menu's **Install app** / **Add to Home screen** option.",
          },
        ],
        expectedResult:
          "The portal opens full-screen from your home screen with your choir's name and works offline for saved practice tracks.",
      },
      {
        id: "profile-and-directory",
        heading: "Updating your Profile & Directory privacy",
        body: [
          "Your [[Organization Profile]] stores your contact info, {Part} assignment, emergency contacts, and whether fellow members can see your details in the Directory.",
        ],
        steps: [
          {
            title: "Update contact & emergency info",
            detail:
              "Open **My Profile**, make any updates to your phone, address, or emergency contact, and save.",
            action: {
              label: "Edit My Profile",
              target: { kind: "route", href: "/profile", requiredModule: "roster" },
            },
          },
          {
            title: "Choose what appears in the Directory",
            detail:
              "Use the directory sharing options on your profile to control whether your email or phone number is visible to other members.",
          },
        ],
        actionLinks: [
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
    relatedSlugs: ["member-portal-guide", "member-calendar-subscription", "member-practice-player"],
    glossaryTermIds: [
      "rsvp-deadline",
      "rsvp-expiry",
      "emergency-cancellation",
      "linked-rehearsal-rsvp",
    ],
    sections: [
      {
        id: "performance-rsvps",
        heading: "Responding to Performances & RSVP Deadlines",
        body: [
          "Each Performance has an [[RSVP Deadline]]. You can answer or change your response through 11:59 p.m. on that date in your group's timezone. After that, self-service closes and an administrator must record changes.",
        ],
        table: {
          caption: "What each RSVP status means",
          headers: ["Status", "Meaning", "What you can do"],
          rows: [
            [
              "Pending",
              "You have not answered yet.",
              "Select **Yes** or **No** before the deadline.",
            ],
            [
              "Yes",
              "You plan to perform.",
              "Change before the deadline—or submit an [[Emergency Cancellation]] if something urgent happens.",
            ],
            [
              "No",
              "You are not performing.",
              "Linked rehearsals for this concert are hidden from your schedule.",
            ],
            [
              "No response",
              "The deadline passed without an answer.",
              "Contact your director if you need to be added.",
            ],
          ],
        },
        bullets: [
          "If your group allows last-minute cancellations and you RSVP'd **Yes**, you can submit a one-way [[Emergency Cancellation]] through the end of the performance day from your email link, **My Schedule**, or your Dashboard. Add a short reason so managers are notified right away. Once canceled, only an administrator can add you back.",
          "If your group enables [[RSVP Expiry]], unanswered **Pending** responses automatically switch to **No** after the deadline.",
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
          "In **My schedule**, select **Set list** on an event card to see the running order, song lengths, and featured {performers}. If no set list appears yet, check back later.",
          "Choose **Score (PDF)** below a piece to open its music, or **Download score bundle (ZIP)** to save all available scores at once.",
        ],
      },
      {
        id: "linked-rehearsals",
        heading: "How Linked Rehearsals work",
        body: [
          "Rehearsals tied to a concert automatically follow your concert RSVP while you are **Yes** or **Pending**. You can still decline a single rehearsal by marking **No** and leaving a short absence note.",
          "If you decline the concert (**No**), its linked rehearsals are automatically hidden from your schedule.",
        ],
        callout: {
          tone: "info",
          body: "Rehearsals do not have RSVP Deadlines, so you can update a rehearsal absence whenever your plans change.",
        },
      },
      {
        id: "performance-series-rsvps",
        heading: "Respond to a Performance Series (multi-night run)",
        body: [
          "When your group performs the same concert on multiple nights, those performances are grouped into one [[Performance Series]] card on **My Schedule** and your Dashboard.",
          "Use **Attend all** or **Decline all** to respond to every open night at once, or toggle **Attend** and **Decline** on individual nights if you can only make part of the run. Shared venue, directions, duration, and RSVP deadline appear once at the top; any night-specific differences show inline.",
          "Rehearsals linked to a Performance Series stay visible as long as you are **Yes** or **Pending** for at least one active night, and hide only when you explicitly decline every night in the series.",
        ],
      },
    ],
  },
  {
    ...meta("member-calendar-subscription"),
    relatedSlugs: ["member-schedule-rsvps", "member-portal-guide"],
    glossaryTermIds: ["linked-rehearsal-rsvp"],
    sections: [
      {
        id: "subscribe-calendar",
        heading: "Subscribe your phone or computer calendar",
        body: [
          "Subscribing links your personal schedule straight into Apple Calendar, Google Calendar, or Outlook. Whenever your director adds a rehearsal or updates a call time, your calendar updates automatically.",
        ],
        steps: [
          {
            title: "Copy your personal calendar link",
            detail: "Open **Calendar** in the member menu and copy your subscription link.",
            action: {
              label: "Open Calendar",
              target: { kind: "route", href: "/calendar", requiredModule: "events" },
            },
          },
          {
            title: "Add it to your calendar app",
            detail:
              "In **Apple Calendar**, go to *File → New Calendar Subscription*. In **Google Calendar**, choose *Other calendars (+) → From URL*. In **Outlook**, choose *Add calendar → Subscribe from web*.",
          },
        ],
        expectedResult:
          "Your rehearsals and performances appear as a separate calendar you can turn on or off anytime.",
        troubleshooting: [
          {
            issue: "A new change isn't showing up in Google Calendar yet",
            fix: "Google Calendar refreshes subscribed links on its own schedule (often every 12–24 hours). Always check **My Schedule** for the very latest minute-by-minute updates.",
          },
          {
            issue: "I accidentally shared my calendar link",
            fix: "Use the reset/regenerate option on the **Calendar** page to create a fresh private link and stop the old one.",
          },
        ],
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
        heading: "Play tracks & save them for offline practice",
        body: [
          "Once an event has an approved set list with published learning tracks, you can listen right in the **Practice** page—on your phone, tablet, or computer.",
        ],
        steps: [
          {
            title: "Pick an event or song",
            detail:
              "Open **Practice** to see events with tracks ready to rehearse, then press play on any piece.",
            action: {
              label: "Open Practice Player",
              target: { kind: "route", href: "/practice", requiredModule: "practice_player" },
            },
          },
          {
            title: "Save an Offline Copy (optional)",
            detail:
              "Tap the offline save option to download an [[Offline Copy]] onto your device. It works without Wi-Fi and checks for updated recordings next time you reconnect.",
          },
        ],
        troubleshooting: [
          {
            issue: "I don't see tracks for an upcoming concert",
            fix: "Tracks appear after your director approves the set list and marks recordings ready. Check back later or ask your director.",
          },
          {
            issue: "Audio won't play on my phone",
            fix: "Turn off silent/mute mode if needed, check your volume, and tap play once directly on the screen (phones block auto-play until tapped).",
          },
        ],
      },
      {
        id: "scores-and-bundles",
        heading: "Opening PDF sheet music & downloading score bundles",
        body: [
          "Each piece shows its [[Digital Score]]—automatically picking a {Part}-specific PDF when your director uploaded one. Choose the [[Event Score Bundle]] option to download one ZIP folder containing every score on the approved set list.",
        ],
      },
    ],
  },
  {
    ...meta("member-dues"),
    relatedSlugs: ["member-portal-guide", "account-and-sign-in"],
    glossaryTermIds: ["connected-payment-account"],
    sections: [
      {
        id: "checking-dues",
        heading: "Check your balance & pay Season Dues",
        body: [
          "Open **Season Dues** to see what you owe for the current season, whether you are marked paid, and any past payment receipts.",
        ],
        steps: [
          {
            title: "Review your current season balance",
            detail:
              "Your unpaid balance appears at the top of the page. Paid seasons remain listed below with receipts.",
            action: {
              label: "Open Season Dues",
              target: { kind: "route", href: "/dues", requiredModule: "dues" },
            },
          },
          {
            title: "Pay online (when enabled)",
            detail:
              "If your group accepts online payments through its [[Connected Payment Account]], click the pay button to complete checkout safely with Stripe.",
          },
          {
            title: "Or pay by cash or check",
            detail:
              "Give your payment to your treasurer or director. Once they record it in **Seasons & Dues**, your status updates to **Paid** automatically.",
          },
        ],
        troubleshooting: [
          {
            issue: "I paid by cash or check, but it still shows unpaid",
            fix: "It can take a few days for your treasurer to record batch payments. If it still looks wrong after your next rehearsal, let them know.",
          },
          {
            issue: "I don't see a pay-online button",
            fix: "Online dues payments may not be turned on for your group yet—pay using the method your treasurer shared.",
          },
        ],
      },
    ],
  },
];
