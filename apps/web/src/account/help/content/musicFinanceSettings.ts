import { systemCommunicationTemplateIds } from "@choir/domain";
import { helpArticleIndex } from "../indexMeta";
import type { HelpArticle, HelpArticleMeta } from "../types";

function meta(slug: string): HelpArticleMeta {
  const found = helpArticleIndex.find((entry) => entry.slug === slug);
  if (!found) throw new Error(`Missing help article metadata for slug: ${slug}`);
  return found;
}

export const musicFinanceSettingsArticles: readonly HelpArticle[] = [
  {
    ...meta("music-library-setlists"),
    relatedSlugs: ["member-practice-player", "events-rsvp-attendance", "reports-and-exports"],
    glossaryTermIds: [
      "multi-work-piece",
      "digital-score",
      "event-score-bundle",
      "practice-player-link",
      "featured-number",
    ],
    sections: [
      {
        id: "catalog-and-scores",
        heading: "Cataloging sheet music & practice recordings",
        body: [
          "Keep your group's repertoire—including single songs and [[Multi-Work Piece]] works—inside **Music Library**. Each piece can store a main [[Digital Score]], optional {Part}-specific or alternate-edition PDFs, and practice recordings.",
          "Tip: use CSV export and import to update existing metadata in bulk—keep the **ID** column intact, choose **Fill blanks only**, **Overwrite with non-blank CSV values**, or **Full sync**, and click **Preview changes** before importing. Movements, learning tracks, and digital scores are always preserved. You can upload up to 500 rows (2 MB) at a time.",
          "In **Music Library Settings**, select two or more genres and click **Merge selected…** to combine them into an existing label or a new label with duplicate tags removed automatically. Renaming a genre to an existing label also opens the merge preview.",
        ],
        actionLinks: [
          { label: "Open Music Library", target: { kind: "feature", featureId: "music-library" } },
          {
            label: "Music Library Settings",
            target: {
              kind: "route",
              href: "/admin/library/settings",
              requiredModule: "music_library",
              audience: ["admin", "owner"],
            },
          },
        ],
      },
      {
        id: "setlists-and-folders",
        heading: "Building Set Lists, Featured Numbers & Folders",
        steps: [
          {
            title: "Build the running order",
            detail:
              "Select a **Performance** in **Set Lists**, add pieces from your library (or type new ones), and drag to put them in concert order. Credit soloists or small ensembles on any [[Featured Number]].",
            action: {
              label: "Manage Set Lists",
              target: { kind: "feature", featureId: "setlists" },
            },
          },
          {
            title: "Fix any unlinked songs",
            detail:
              "Songs showing **Not in library** (or **Missing from library** if deleted) won't carry PDFs or tracks automatically. Toggle **Show unlinked only**, then click **Link to library** (or **Set list details**) to **Add to music library** or **Link existing piece**. Reordering pauses while that filter is on.",
          },
          {
            title: "Approve & share",
            detail:
              "Approve the set list so attending {performers} see it on **My Schedule** and **Practice**. Share a [[Practice Player Link]] for passwordless listening, and track physical folders in **Music Folder Report**.",
            action: {
              label: "Music Folder Report",
              target: { kind: "feature", featureId: "reports", query: "tab=music-folders" },
            },
          },
        ],
        troubleshooting: [
          {
            issue: "A concert doesn't show up in Set Lists",
            fix: "Set Lists only attach to active **Performance** events. Create the Performance first in **Events**, then come back to **Set Lists**.",
          },
        ],
      },
    ],
  },
  {
    ...meta("communications-and-polls"),
    relatedSlugs: ["contacts-and-lists", "email-in-group-aliases", "polls-and-surveys"],
    glossaryTermIds: ["magic-link"],
    sections: [
      {
        id: "campaigns-and-magic-links",
        heading: "Choosing recipients & writing your message",
        body: [
          "In **Communications**, pick **one** recipient type for each message so the right people hear from you:",
        ],
        bullets: [
          "**Members:** Filter by roster status, sections, and optional event RSVP (turn on **Show past events** when following up after a concert).",
          "**Contacts & Lists:** Grouped into **Auto-managed lists** and **Custom lists** with search, **Preview**, and links to edit lists in Contacts. Choosing one auto-managed concert list links event placeholders to that concert automatically.",
          "**Ticket-holder notice:** Email-only urgent concert updates sent to every paid ticket holder (with **Show past performances** when needed).",
        ],
        steps: [
          {
            title: "Format text & add links",
            detail:
              "Use the formatting bar above **Message**. To add a link, highlight the words, click **Link**, paste the web address, and click **Apply link**. Click inside an existing link and choose **Link** to edit or remove it.",
            action: {
              label: "Compose Communication",
              target: { kind: "feature", featureId: "communications", query: "tab=compose" },
            },
          },
          {
            title: "Switch editor views & preview",
            detail:
              "Choose Show Markdown to edit the formatting syntax, or **Visual editor** to switch back. Use **Insert placeholder** to add a personal [[Magic Link]] (for RSVPs, polls, or practice tracks), then check **Message preview** before sending. Text messages (SMS) use plain text.",
          },
        ],
        actionLinks: [
          {
            label: "Open Communications",
            target: { kind: "feature", featureId: "communications" },
          },
        ],
      },
      {
        id: "email-domain-and-reply-to",
        heading: "Reply-To email & custom sending domain",
        body: [
          "Set your **Reply-To Email** in Organization Settings so member replies land in your staff inbox. You can also verify your group's own sending domain (via DNS records provided on that screen) so emails look like they come straight from your domain and stay out of Spam folders.",
        ],
        troubleshooting: [
          {
            issue: "A member didn't receive a group email",
            fix: "Check their delivery status inside **Communications → Messages** to see if their inbox bounced or unsubscribed, or if **Do not email** is turned on in their profile.",
          },
        ],
        actionLinks: [
          {
            label: "Configure Email Settings",
            target: {
              kind: "feature",
              featureId: "organization-settings",
              hash: "email-settings-title",
            },
          },
        ],
      },
    ],
  },
  {
    ...meta("polls-and-surveys"),
    relatedSlugs: ["communications-and-polls", "member-portal-guide"],
    glossaryTermIds: ["magic-link"],
    sections: [
      {
        id: "admin-create-poll",
        heading: "Administrators: create & share a poll",
        steps: [
          {
            title: "Create the poll",
            detail:
              "Open **Polls**, click to create a new poll, enter your question, answer choices, and optional closing date.",
            action: { label: "Polls Dashboard", target: { kind: "feature", featureId: "polls" } },
          },
          {
            title: "Send it to members",
            detail:
              "Open **Communications** and insert a personal poll [[Magic Link]] into an email or text message. Active polls also appear on the **Member Dashboard**.",
          },
          {
            title: "Watch results & close",
            detail:
              "Return to the **Polls Dashboard** anytime to see live vote counts by choice and close voting when finished.",
          },
        ],
      },
      {
        id: "member-vote-poll",
        heading: "Members: how to vote",
        body: [
          "Click the poll link in your email or open it straight from your **Member Dashboard**. Pick your choice and submit—no separate login is needed when using your email link.",
        ],
        actionLinks: [
          {
            label: "Open Member Dashboard",
            target: { kind: "route", href: "/dashboard", audience: ["member"] },
          },
        ],
      },
    ],
  },
  {
    ...meta("ticketing-donations-dues"),
    relatedSlugs: [
      "box-office-check-in",
      "ticket-gifts",
      "donations-and-programs",
      "seasons-and-cash-dues",
      "reports-and-exports",
    ],
    glossaryTermIds: ["connected-payment-account", "payment-activation", "payment-lifecycle"],
    sections: [
      {
        id: "connected-payments",
        heading: "1. Connect Stripe & turn on online payments",
        body: [
          "Money from tickets, donations, and dues goes straight to your group's own [[Connected Payment Account]] (Stripe)—never through a middleman.",
          "Connecting your Stripe account and turning on live checkout are **two separate steps** called [[Payment Activation]]. After Stripe approves your account, switch on **Tickets**, **Donations**, or **Dues** individually.",
        ],
        actionLinks: [
          {
            label: "Open Payment Settings",
            target: {
              kind: "feature",
              featureId: "organization-settings",
              hash: "payments-settings",
            },
          },
        ],
      },
      {
        id: "selling-tickets",
        heading: "2. Set up & manage concert ticket sales",
        steps: [
          {
            title: "Turn on sales for a performance",
            detail:
              "Open the concert in **Events → Ticket sales**, switch on **Enable ticket sales**, and add your ticket tiers and prices. To open on a future date instead of immediately, check **Schedule ticket sales** and enter the **Sales open** time.",
            action: { label: "Manage Events", target: { kind: "feature", featureId: "events" } },
          },
          {
            title: "Share the buying link or QR code",
            detail:
              "Open **Ticketing → Share & QR Codes** to grab buyer links or printable posters. Buyers receive QR admission tickets right after Stripe confirms payment (see [[Payment Lifecycle]]).",
            action: {
              label: "Open Ticketing",
              target: { kind: "feature", featureId: "ticketing" },
            },
          },
          {
            title: "Bundles, discount codes & refunds",
            detail:
              "Create season passes (bundles), promo codes, and issue full refunds right from **Ticketing**. Note: if a buyer added an optional donation during ticket checkout, refund the shared order in **Ticketing**.",
          },
        ],
        troubleshooting: [
          {
            issue: "Buyers see the concert page, but there's no checkout button",
            fix: "Check two things: (1) **Tickets** is switched on under **Payment Settings**, and (2) **Sales open** isn't still set to a future date on the event.",
          },
        ],
      },
      {
        id: "related-finance-guides",
        heading: "3. Next guides for gifts, donations, dues & reports",
        body: [
          "To keep these guides short and easy to follow, related money workflows live in their own guides:",
        ],
        actionLinks: [
          { label: "Gift tickets", target: { kind: "article", slug: "ticket-gifts" } },
          {
            label: "Donations & programs",
            target: { kind: "article", slug: "donations-and-programs" },
          },
          {
            label: "Seasons & cash dues",
            target: { kind: "article", slug: "seasons-and-cash-dues" },
          },
          {
            label: "Show-day check-in",
            target: { kind: "article", slug: "box-office-check-in" },
          },
          {
            label: "Financial Summary report",
            target: { kind: "article", slug: "reports-and-exports" },
          },
        ],
      },
    ],
  },
  {
    ...meta("ticket-gifts"),
    relatedSlugs: ["box-office-check-in", "ticketing-donations-dues"],
    glossaryTermIds: ["will-call"],
    sections: [
      {
        id: "ticket-gifts",
        heading: "Help a buyer give tickets and a recipient claim them",
        steps: [
          {
            title: "Buyer chooses Give as a gift",
            detail:
              "At public ticket checkout, select **Give as a gift**, enter the recipient's name, and add an optional note.",
          },
          {
            title: "Buyer chooses how to deliver it",
            detail:
              "Pick **Email it now** to send the ticket automatically after payment clears—or **I'll share it myself** to get a **Copy gift link** button and **Open gift ticket** printable page. The buyer gets the receipt; the recipient sees tickets **without** the price.",
          },
          {
            title: "Recipient views, prints, or adds to Wallet",
            detail:
              "Opening the gift link displays the QR admission ticket with **Print / Save as PDF** (and Apple Wallet / Google Wallet when enabled).",
          },
          {
            title: "If the recipient loses their link",
            detail:
              "If **Email for ticket recovery** appears on the shared gift, they can enter their email, click **Send verification email**, and confirm it. Later they can use **Find my tickets** to get a fresh link.",
          },
        ],
      },
      {
        id: "check-in-gift-at-door",
        heading: "Check in a gift order once at the door",
        body: [
          "On the [[Will Call]] CSV door list, you can search either the buyer's or recipient's last name. If **Status** says **Gift for**, find the recipient's matching **Gift from** row with the same **Order #**. Mark off tickets **only** on the row that shows a quantity.",
        ],
        actionLinks: [
          { label: "Open Concert Will Call", target: { kind: "feature", featureId: "ticketing" } },
        ],
      },
    ],
  },
  {
    ...meta("donations-and-programs"),
    relatedSlugs: ["ticketing-donations-dues", "contacts-and-lists", "reports-and-exports"],
    glossaryTermIds: [
      "payment-activation",
      "donation-recognition-publication",
      "patron",
      "payment-lifecycle",
    ],
    sections: [
      {
        id: "checkout-donations",
        heading: "Offer an optional donation during ticket checkout",
        steps: [
          {
            title: "Turn on the checkout prompt",
            detail:
              "Open **Donations → Page settings**, enable **Offer an optional donation during ticket checkout**, edit the heading, description, and 1–6 preset dollar amounts (at least $1.00), and save.",
            action: {
              label: "Open Donations",
              target: { kind: "feature", featureId: "donations" },
            },
          },
          {
            title: "Check payment activation",
            detail:
              "Online **Donations** must be turned on under [[Payment Activation]] for the prompt to show to live ticket buyers. **No thanks** is always selected by default.",
          },
        ],
        expectedResult:
          "Buyers receive one combined confirmation email with both their tickets and itemized donation receipt. Because both share one Stripe charge, refund the full payment from the linked order in **Ticketing**—not from Donations.",
      },
      {
        id: "donation-thank-you-emails",
        heading: "Send thank-you emails & tax acknowledgments",
        steps: [
          {
            title: "Set up nonprofit tax wording once",
            detail:
              "Open **Donations → Page settings**, turn on **Include nonprofit tax-deductible acknowledgment in thank-you emails**, add your legal name, Tax ID / EIN, and 501(c)(3) wording, and save. Customize the **Donation Thank-You** template under **Communications → Templates**.",
            action: {
              label: "Edit Thank-You Template",
              target: {
                kind: "feature",
                featureId: "communications",
                query: `tab=templates&templateId=${systemCommunicationTemplateIds.donationThankYou}`,
              },
            },
          },
          {
            title: "Send one-off or batch thank-yous",
            detail:
              "In **Donations → Donation history**, click **Send email** on any paid gift (add a personal note if you like), or click **Email pending** to send to all filtered paid gifts waiting for a thank-you.",
          },
          {
            title: "Record checks, cash, or bank transfers",
            detail:
              "Use **Record donation** for offline gifts. Enter an email and check **Send a thank-you email now** to queue it immediately—or click **Mark sent** if you mailed a paper card.",
          },
        ],
        expectedResult:
          "The **Thank-you** column tracks **Email queued**, **Emailed**, **Delivered**, or an error badge. Use **Retry email**, **Resend**, or **Mark manual** / **Undo** anytime.",
      },
      {
        id: "program-recognition",
        heading: "Review donor names & ads for a concert program",
        body: [
          "A [[Donation Recognition Publication]] groups donor names and program ad deadlines for one concert program or season booklet.",
        ],
        steps: [
          {
            title: "Check ad artwork windows",
            detail:
              "In **Donations → Donor levels**, see which publication is accepting ads and when artwork is due. Click **View publication** to adjust dates in **Page settings**. Ad levels only appear while that window is open.",
          },
          {
            title: "Review & combine donor names",
            detail:
              "Open **Donations → Program recognition**. Eligible gifts appear under **Awaiting next program** and move into **In review** once a publication opens. Use **Combine selected** when two gifts should print as one credit, then **Export names** (exporting keeps them in review).",
          },
          {
            title: "Lock in the printed list",
            detail:
              "Once the program goes to print, select the included listings and click **Mark as included** (leaving nothing selected marks all listings in the review list). Check the count and confirm so those names don't roll into the next program.",
          },
        ],
        callout: {
          tone: "info",
          body: "Need to inspect abandoned checkouts? In the **Donations register**, toggle **Show expired**. **Export CSV** includes expired checkouts even when hidden.",
        },
        actionLinks: [
          {
            label: "Patrons Dashboard",
            target: { kind: "feature", featureId: "patrons-dashboard" },
          },
        ],
      },
    ],
  },
  {
    ...meta("seasons-and-cash-dues"),
    relatedSlugs: ["events-rsvp-attendance", "member-dues", "reports-and-exports"],
    glossaryTermIds: ["connected-payment-account", "csv-spreadsheet"],
    sections: [
      {
        id: "cash-dues-batch",
        heading: "Record cash or check dues in a batch",
        body: [
          "For cash dues, open **Seasons & Dues → Cash dues** (or tap **Record cash dues** inside **Attendance** during rehearsal).",
        ],
        steps: [
          {
            title: "Pick the season & who paid",
            detail:
              "Choose the season, search by name or {part}, and check off each {performer} who paid—even if they missed rehearsal.",
            action: {
              label: "Cash dues",
              target: { kind: "feature", featureId: "seasons-dues", query: "tab=cash-dues" },
            },
          },
          {
            title: "Count & record",
            detail:
              "Click **Review**, match the total against the cash/checks in your hand, and click **Record**.",
          },
          {
            title: "Check the receipt",
            detail:
              "Confirmed payments appear on the receipt. If anything needs attention, click **Retry unresolved entries**—it checks the original entry first so nobody gets double-counted.",
          },
        ],
        callout: {
          tone: "info",
          body: "If you leave the page with checkboxes selected, choose **Cancel** to stay or **Discard changes** to clear your selection.",
        },
      },
      {
        id: "correct-cash-entry",
        heading: "Check payment history or fix a mistake",
        body: [
          "Open **All members** to see paid and pending records. If someone was marked paid by mistake, click **Correct entry** on the receipt or beside their name, enter a short reason, and confirm. That payment flips back to unpaid while both the original entry and correction stay in your audit history.",
        ],
        actionLinks: [
          { label: "Seasons & Dues", target: { kind: "feature", featureId: "seasons-dues" } },
        ],
      },
    ],
  },
  {
    ...meta("box-office-check-in"),
    relatedSlugs: ["ticket-gifts", "ticketing-donations-dues", "invitations-contacts-auditions"],
    glossaryTermIds: ["box-office", "will-call", "door-access-qr"],
    sections: [
      {
        id: "box-office-will-call",
        heading: "Monitor live ticket orders on Concert Will Call",
        body: [
          "The **Concert Will Call** screen picks today's or the next ticketed concert automatically and refreshes every 5 seconds while you aren't typing in the search box. Use **Refresh status** (or **Refresh** on mobile), filter by **Single-concert** or **Bundles**, or toggle **Show refunded and expired**.",
          "In the desktop summary, each paid order counts once even with multiple tickets. **Gross charged** includes buyer fees and the full charge for each matching bundle; **Net proceeds** subtracts refunds and Stripe fees (including fees Stripe keeps on refunded orders).",
        ],
        steps: [
          {
            title: "Select the performance",
            detail: "Confirm the concert in **Select performance**.",
          },
          {
            title: "Look up buyers or gift recipients",
            detail: "Search by name or email to verify ticket count and paid status.",
          },
          {
            title: "Download or resend",
            detail:
              "Click **Download will-call CSV** for a printable door list, or click **Resend** on any paid order if a guest lost their ticket email.",
          },
          {
            title: "Check in a gift order once",
            detail:
              "Search either name by last name. If **Status** says **Gift for**, find the recipient's **Gift from** row with the same **Order #** and check off tickets **only** on the row showing a quantity.",
          },
        ],
        callout: {
          tone: "info",
          title: "What stays Administrator-only",
          body: "Refunding orders, editing bundles/discounts/prices, and changing confirmation email wording require Owner or Administrator access.",
        },
        actionLinks: [
          { label: "Open Concert Will Call", target: { kind: "feature", featureId: "ticketing" } },
        ],
      },
      {
        id: "box-office-scanner",
        heading: "Scanning ticket QR codes at the door",
        body: [
          "Click **Scan tickets** at the top of **Ticketing** to open the **Ticket scanner**, pick the performance by date and time, tap **Start camera**, allow camera permission, and center one QR code in the frame.",
          "Scanning pauses while you review each result: **Admit** shows the guest count and Will Call name; **Do not admit** means double-check payment and concert with Will Call. A valid ticket can be scanned again—check **Recent scans** for repeats on this device.",
          "Tap **Scan next ticket** to keep scanning, or **Stop camera** when done. No camera? Tap **Manual entry**, type the 12 characters under **Ticket number** from the guest's email (caps don't matter), and click **Validate ticket**.",
        ],
        actionLinks: [
          {
            label: "Open Ticket Scanner",
            target: {
              kind: "route",
              href: "/admin/tickets/scan",
              requiredModule: "ticketing",
              audience: ["admin", "owner", "box-office"],
            },
          },
        ],
      },
      {
        id: "door-access-qr",
        heading: "Share a sign-in-free Door Access QR (Admins & Owners)",
        body: [
          "Need extra volunteers at the door without creating accounts? Generate a [[Door Access QR]] locked to one concert. Volunteers can scan tickets, watch the live names-and-quantities list, and download a door CSV—without seeing buyer emails, dollar totals, refunds, or resend buttons.",
        ],
        steps: [
          {
            title: "Select the concert",
            detail: "Open **Ticketing → Concert Will Call** and pick the performance.",
          },
          {
            title: "Generate & share",
            detail:
              "Click **Door access QR → Generate door access QR**. Volunteers can scan off your screen, or use **Copy link** / **Download QR code**.",
          },
          {
            title: "Rotate or revoke anytime",
            detail:
              "Reopen **Door access QR** to **Rotate QR code** (replaces the link) or **Revoke access** (disconnects volunteers right away). Links also expire automatically 24 hours after the concert starts.",
          },
        ],
        callout: {
          tone: "warning",
          title: "Keep Door Access QR codes staff-only",
          body: "Never post a Door Access QR publicly. For ticket-buyer links, use **Ticketing → Share & QR Codes**.",
        },
      },
      {
        id: "granting-box-office-access",
        heading: "Give or remove Box Office access (Admins & Owners)",
        body: [
          "Add [[Box Office]] access to a roster member from **Organization Settings → Team & access** (or from **Roster**), or invite a standalone **Box Office (ticket check-in only)** account for non-member volunteers. Removing access from a roster member keeps their normal Member account intact.",
        ],
        actionLinks: [
          {
            label: "Open Team & access",
            target: { kind: "feature", featureId: "organization-settings", query: "tab=team" },
          },
        ],
      },
    ],
  },
  {
    ...meta("reports-and-exports"),
    relatedSlugs: [
      "ticketing-donations-dues",
      "seasons-and-cash-dues",
      "music-library-setlists",
      "events-rsvp-attendance",
    ],
    glossaryTermIds: ["csv-spreadsheet", "payment-lifecycle"],
    sections: [
      {
        id: "report-tabs",
        heading: "Available reports at a glance",
        bullets: [
          "**Rehearsal Attendance:** Check attendance trends and edit records tied to linked performances.",
          "**Music Folders:** Track who has physical sheet music folders assigned or returned.",
          "**Financial Summary:** Combined view of ticket sales, donations, and dues payments with CSV export.",
        ],
        actionLinks: [{ label: "Open Reports", target: { kind: "feature", featureId: "reports" } }],
      },
      {
        id: "transaction-date-range",
        heading: "Filter and export Financial Summary",
        body: [
          "Open **Reports → Financial Summary**. It defaults to **Last 90 days**, including today. Change **From** and **Through** in your group's timezone—the summary cards, transaction list, and **Export CSV** all follow the same dates and **Show** filter.",
          "Pick **All**, **Donations**, **Ticket sales**, or **Dues**. Dues appear by payment date (including cash and refunded payments), one row per member. If several members were paid together online, the Stripe fee counts once on the first member's row. Unpaid balances are not listed.",
          "For concert closeout, pick a **Concert or ticket bundle** and click **Use first sale** to set **From** to the first completed ticket order's date (even if later refunded). Move **From** earlier if you want to include gifts received before ticket sales opened.",
        ],
        troubleshooting: [
          {
            issue: "A payment I expected isn't listed",
            fix: "Check the **From** / **Through** dates and confirm the payment shows **Paid** in **Seasons & Dues**, **Ticketing**, or **Donations**.",
          },
        ],
        actionLinks: [
          {
            label: "Open Financial Summary",
            target: { kind: "feature", featureId: "reports", query: "tab=donations-tickets" },
          },
        ],
      },
    ],
  },
  {
    ...meta("public-website-editor"),
    relatedSlugs: ["settings-audit-export", "ticketing-donations-dues"],
    glossaryTermIds: ["organization"],
    sections: [
      {
        id: "editing-public-site",
        heading: "Editing directly on your public website",
        body: [
          "Opening **Public Website** shows your live website layout. Click any heading, paragraph, photo, or button right on the page to edit it—no coding needed.",
        ],
        bullets: [
          "**Text:** A formatting bar pops up automatically above active text (headings, bold, italic, links, lists, inline photos, clear formatting).",
          "**Photos:** Replace from your computer, drag-and-drop, or paste from your clipboard. Crop separately for desktop and mobile without losing the original photo, and add a short image description for accessibility.",
          "**Buttons:** Change the label, style, and destination—another page, upcoming performances, one concert, tickets, donations, auditions, email list signup, an uploaded file, another website, or an email address.",
        ],
        actionLinks: [
          {
            label: "Open Public Website Editor",
            target: { kind: "feature", featureId: "public-website" },
          },
        ],
      },
      {
        id: "pages-and-sections",
        heading: "Managing pages and content sections",
        bullets: [
          "**Pages sidebar (left):** Switch between **Home** and custom pages, click **+ Add page**, or use the **⋯** menu beside any custom page to rename, duplicate, hide from navigation, reorder, or delete.",
          "**+ Add section:** Insert cover banners (6 layouts), rich text, photos, galleries, announcements, featured/upcoming performances, donation appeals, audition info, sponsors, contact details, documents, or dividers.",
          "**Featured performances:** Automatically pulls your published concerts so you can spotlight the next one, pick a specific concert, or list all upcoming shows.",
          "**Performances page sections:** Add optional announcements, text, photos, or an email-list signup button above or below the automatic schedule. Check **Only show custom sections when no upcoming performances are published** in the Performances banner if you only want those sections visible when your upcoming calendar is empty.",
        ],
      },
      {
        id: "settings-preview-publish",
        heading: "Settings, autosave, preview & publishing",
        body: ["Open **Website settings** at the bottom of the left sidebar to adjust:"],
        bullets: [
          "**Appearance:** Logo, theme, accent color, default cover layout, and fonts.",
          "**Navigation:** Choose **Hosted here** for a full website menu, or **Hosted elsewhere** if you already have a main website and only want standalone ticket/donation/audition pages with a return link.",
          "**Footer:** Contact email, social links, footer text, and badges.",
          "**Files & documents:** Upload PDFs and Word documents (available immediately).",
          "**Advanced (Owners & Admins only):** Website status and optional Google Ads analytics.",
        ],
        expectedResult:
          "Drafts save automatically in the background and stay private while you edit. Use **Undo** / **Redo** anytime, click **Preview** to check desktop and mobile views, then click **Publish changes** when ready for visitors.",
      },
    ],
  },
  {
    ...meta("resources-library"),
    relatedSlugs: ["member-portal-guide", "settings-audit-export"],
    sections: [
      {
        id: "sharing-resources",
        heading: "Share files & helpful links with members",
        body: [
          "**Resources** is your group's shared binder for things members need all season—handbooks, concert attire guides, parking maps, board bylaws, or trusted outside links.",
        ],
        steps: [
          {
            title: "Add a file or link (Admins & Owners)",
            detail:
              "Open **Resources** in the admin menu, upload a PDF/document or paste a web link, add a clear title, and save.",
            action: {
              label: "Manage Resources",
              target: { kind: "feature", featureId: "resources" },
            },
          },
          {
            title: "Members open it anytime",
            detail:
              "Members find every shared item under **Resources** in their menu—no digging through old emails.",
            action: {
              label: "View Member Resources",
              target: {
                kind: "route",
                href: "/member/resources",
                requiredModule: "resources",
                audience: ["member"],
              },
            },
          },
        ],
      },
    ],
  },
  {
    ...meta("settings-audit-export"),
    relatedSlugs: [
      "getting-started-admin",
      "invitations-contacts-auditions",
      "ticketing-donations-dues",
    ],
    glossaryTermIds: ["organization", "module", "organization-audit-history"],
    sections: [
      {
        id: "branding-compliance-security",
        heading: "Branding, timezone, Modules & two-step security",
        body: [
          "Keep your logo, timezone, postal address (for email footers), and nonprofit details updated in **Organization Settings**. Switch optional features on or off in **Modules**, and require extra sign-in verification (two-factor / MFA) in **Organization Security**.",
        ],
        actionLinks: [
          {
            label: "Organization Settings",
            target: { kind: "feature", featureId: "organization-settings" },
          },
          {
            label: "Organization Security",
            target: { kind: "feature", featureId: "organization-security" },
          },
          { label: "Modules", target: { kind: "feature", featureId: "modules" } },
        ],
      },
      {
        id: "audit-and-export",
        heading: "Change history (Audit) & full ZIP backup",
        body: [
          "Check [[Organization Audit History]] whenever you want to see who changed a setting or record and when. Organization Owners can also download a full **ZIP backup** of all group records, spreadsheets, and uploaded files anytime.",
        ],
        actionLinks: [
          {
            label: "View Audit History",
            target: { kind: "feature", featureId: "organization-settings", hash: "audit" },
          },
          {
            label: "Export Organization Archive",
            target: { kind: "feature", featureId: "organization-settings", hash: "export" },
          },
          {
            label: "Team & access",
            target: { kind: "feature", featureId: "organization-settings", query: "tab=team" },
          },
        ],
      },
    ],
  },
  {
    ...meta("account-and-sign-in"),
    relatedSlugs: ["getting-started-member", "getting-started-admin"],
    glossaryTermIds: ["organization", "passkey"],
    sections: [
      {
        id: "passkeys-and-sessions",
        heading: "Sign-in methods, devices & switching groups",
        body: [
          "A [[Passkey]] (Face ID, Touch ID, fingerprint, or device PIN) is the quickest and safest way to sign in. One-time email codes are always ready as a backup, and you can also add a traditional password if you prefer.",
        ],
        steps: [
          {
            title: "Add or update a passkey or password",
            detail:
              "Open **Sign-in & security** to add a passkey on your phone or laptop, or change your password.",
            action: {
              label: "Sign-in & security",
              target: { kind: "route", href: "/account/security" },
            },
          },
          {
            title: "Sign out lost or shared devices",
            detail:
              "Open **Active sessions** to see every browser signed in to your account and sign out any device you no longer use.",
            action: {
              label: "Active sessions",
              target: { kind: "route", href: "/account/sessions" },
            },
          },
          {
            title: "Switch performing groups",
            detail:
              "If you belong to more than one group, open **Your Organizations** to jump between them.",
            action: {
              label: "Your Organizations",
              target: { kind: "route", href: "/account/organizations" },
            },
          },
        ],
        troubleshooting: [
          {
            issue: "I got a new phone and my passkey isn't on it",
            fix: "Sign in with a one-time email code instead, then add a new passkey under **Sign-in & security**.",
          },
        ],
      },
    ],
  },
  {
    ...meta("platform-administration"),
    relatedSlugs: ["getting-started-admin", "settings-audit-export"],
    glossaryTermIds: ["delegated-administration", "organization-audit-history"],
    sections: [
      {
        id: "delegated-admin-and-ops",
        heading: "Delegated support access & system health",
        body: [
          "Platform Administrators require MFA and work inside one Organization at a time. Open an Organization read-only to inspect issues, or request timed [[Delegated Administration]] access when edits are needed—every action is logged in the Organization's audit history.",
        ],
        bullets: [
          "**Organizations:** Create new groups and check workspace health.",
          "**Queue dead letters:** Inspect and retry background jobs that failed repeatedly.",
          "**Email suppressions:** Review addresses blocked after bounces or spam complaints.",
        ],
        actionLinks: [
          {
            label: "Manage Organizations",
            target: { kind: "route", href: "/platform/organizations", audience: ["platform"] },
          },
          {
            label: "Platform Security & MFA",
            target: { kind: "route", href: "/platform/security", audience: ["platform"] },
          },
          {
            label: "Queue Dead Letters",
            target: { kind: "route", href: "/platform/dead-letters", audience: ["platform"] },
          },
          {
            label: "Email Suppressions",
            target: { kind: "route", href: "/platform/email-suppressions", audience: ["platform"] },
          },
        ],
      },
    ],
  },
];
