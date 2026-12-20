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
    relatedSlugs: ["member-practice-player", "events-rsvp-attendance"],
    glossaryTermIds: [
      "digital-score",
      "event-score-bundle",
      "practice-player-link",
      "featured-number",
    ],
    sections: [
      {
        id: "catalog-and-scores",
        heading: "Cataloging Works, Digital Scores & Recordings",
        body: [
          "Store owned works and Multi-Work Pieces in the Music Library. Each piece can have a Primary [[Digital Score]], optional {Part}-specific or edition Supplementary Scores, and practice Reference Recordings.",
          "Configure publisher catalog lookup URLs and Practice Player Link expiry durations in Music Library Settings.",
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
        heading: "Set Lists, Featured Numbers & Folder Reports",
        body: [
          "Build an event's Set List, credit soloists or small groups on a [[Featured Number]], and approve the list to publish it to attending {performers}. Share a [[Practice Player Link]] for passwordless audio access, and track physical music folders in the Music Folder Report.",
          "Songs added without a Music Library match show a **Not in library** badge (or **Missing from library** if a linked piece was deleted). Select **Show unlinked only** above the list to focus on them, and use **Link to library** (or **Set list details**) to either **Add to music library** as a new piece or **Link existing piece**. Pieces already on the set list cannot be linked twice; reordering is paused while the filter is active.",
        ],
        actionLinks: [
          { label: "Manage Set Lists", target: { kind: "feature", featureId: "setlists" } },
          {
            label: "Music Folder Report",
            target: { kind: "feature", featureId: "reports", query: "tab=music-folders" },
          },
        ],
      },
    ],
  },
  {
    ...meta("communications-and-polls"),
    relatedSlugs: ["invitations-contacts-auditions", "settings-audit-export"],
    glossaryTermIds: ["organization-invitation"],
    sections: [
      {
        id: "campaigns-and-magic-links",
        heading: "Sending Campaigns & Personalized Magic Links",
        body: [
          "Compose Email and SMS announcements targeted to roster segments, event RSVPs, or Contact Lists. Embed Personalized Magic Links so {performers} can RSVP, vote in an Engagement Poll, or open practice tracks in one tap.",
          "While composing an email, format your message with the controls above **Message**. To add a link, select the words you want to link, choose **Link**, enter the website address, and choose **Apply link**. Place the cursor inside an existing link and choose **Link** to edit or remove it.",
          "Choose **Show Markdown** to edit the formatting syntax, or **Visual editor** to return to formatted editing. Use **Insert placeholder** for personalized content and check the **Message preview** before sending. SMS messages use a plain-text field.",
        ],
        actionLinks: [
          {
            label: "Open Communications",
            target: { kind: "feature", featureId: "communications" },
          },
          {
            label: "Compose Communication",
            target: { kind: "feature", featureId: "communications", query: "tab=compose" },
          },
          { label: "Open Polls Dashboard", target: { kind: "feature", featureId: "polls" } },
        ],
      },
      {
        id: "email-domain-and-reply-to",
        heading: "Custom Email Domain & Reply-To Address",
        body: [
          "Configure your Organization Reply-To Email and verify a dedicated custom sending subdomain (SPF, DKIM, DMARC) in Organization Settings so member replies reach your staff and deliverability stays high.",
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
    ...meta("ticketing-donations-dues"),
    relatedSlugs: ["box-office-check-in", "settings-audit-export", "member-dues"],
    glossaryTermIds: [
      "connected-payment-account",
      "payment-activation",
      "payment-lifecycle",
      "donation-recognition-publication",
    ],
    sections: [
      {
        id: "connected-payments",
        heading: "Connected Payment Account & Payment Activation",
        body: [
          "All ticket, donation, and dues revenue settles directly to your Organization's [[Connected Payment Account]]. Onboarding your account is separate from [[Payment Activation]]—explicitly activate live online payments per module once readiness checks pass.",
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
        id: "program-recognition",
        heading: "Review donor names for a program",
        body: [
          "In Donations, open **Program recognition**. Paid or received gifts from eligible donors who opted in can appear under **Awaiting next program**. Opening a new publication moves waiting listings into **In review**.",
          "In **In review**, choose the program and check the display names. Use **Combine selected** when multiple listings should print as one credit. Use **Export names** to prepare the program. Exporting leaves the listings in review.",
          "Once the program is final, select the printed listings and choose **Mark as included**. With no selection this acts on every listing in the current review list. Check the program name and count before confirming. Check **Included** for the record. Those names will not roll into the next program.",
        ],
        actionLinks: [
          { label: "Open Donations", target: { kind: "feature", featureId: "donations" } },
        ],
      },
      {
        id: "ticket-gifts",
        heading: "Help a buyer give tickets and a recipient claim them",
        body: [
          "At public ticket checkout, select **Give as a gift**, enter the recipient’s name, and optionally add a message. Choose **Email it now** and enter the recipient’s email for delivery after payment clears. With **I’ll share it myself**, use **Copy gift link** after purchase to send the private link, or select **Open gift ticket** to preview or print a one-page admission ticket to hand over in person. The buyer receives a gift purchase receipt and the recipient sees their tickets without the price.",
          "The recipient opens the gift link to view their admission ticket with QR code, print or save a PDF (**Print / Save as PDF**), or add it to Apple Wallet or Google Wallet when enabled. If the shared gift offers **Email for ticket recovery**, enter an email address, choose **Send verification email**, then open that email and choose **Confirm email**. The recipient can then use **Find my tickets** to receive a fresh private link.",
        ],
      },
      {
        id: "checkout-donations",
        heading: "Offer an optional donation at ticket checkout",
        body: [
          "To invite ticket buyers to add a charitable gift during single-performance or bundle checkout, open **Donations → Page settings**, enable **Offer an optional donation during ticket checkout**, customize the heading, short description, and suggested dollar presets (1 to 6 amounts, minimum $1.00), and save.",
          "Online Donations payments must be activated under [[Payment Activation]] for the prompt to appear to live ticket buyers. Buyers always start with **No thanks** selected, can pick a preset or enter a custom amount (even on free or 100%-discounted ticket orders), and can optionally opt into program recognition.",
          "When payment completes, the buyer receives one combined confirmation email with both their tickets and itemized donation receipt. The gift is recorded automatically in Donations, Patrons, and (when opted in) Program recognition. Because tickets and the add-on gift share one Stripe charge, refund the full payment from the linked order in **Ticketing** rather than from Donations.",
        ],
        actionLinks: [
          { label: "Open Donations", target: { kind: "feature", featureId: "donations" } },
          { label: "Open Ticketing", target: { kind: "feature", featureId: "ticketing" } },
        ],
      },
      {
        id: "donation-thank-you-emails",
        heading: "Send donation thank-you emails",
        body: [
          "To configure nonprofit tax acknowledgment wording (optional legal name, Tax ID / EIN, and 501(c)(3) statement), open **Donations → Page settings**, enable **Include nonprofit tax-deductible acknowledgment in thank-you emails**, enter your organization's details, and save. You can customize the reusable **Donation Thank-You** email template in **Communications → Templates** (separate from the automatic **Donation Payment Receipt** sent immediately after online payment).",
          "From **Donations → Donation History**, select **Send email** on any paid donation with a donor email address to preview the email, optionally add a personal note or customize the full subject and message, and queue delivery. Select **Email pending** to batch-send thank-you emails to all filtered pending paid donations with an email address on file.",
          "In **Donations → Donor levels**, see which publication is accepting ads and when artwork is due. Select **View publication** to open publication setup in **Page settings**. Program ad levels are offered only during the artwork window. Year-round levels and custom gifts stay available.",
          "In the **Donations register**, select **Show expired** to view checkouts that expired before payment. **Export CSV** includes those records even when the register hides them.",
          "When recording an offline check, cash, or bank transfer gift in **Record donation**, enter the donor's email address and select **Send a thank-you email now** to queue the thank-you immediately. For donors without an email address or when you send a physical card, use **Mark sent** to track manual acknowledgments.",
          "Delivery status appears directly in the **Thank-you** column (**Email queued**, **Emailed**, **Delivered**, or an error badge if a delivery fails, bounces, or is suppressed). Use **Retry email** or **Resend** if you need to email again, or **Mark manual** / **Undo** to adjust the record.",
        ],
        actionLinks: [
          { label: "Open Donations", target: { kind: "feature", featureId: "donations" } },
          {
            label: "Edit Thank-You Template",
            target: {
              kind: "feature",
              featureId: "communications",
              query: "tab=templates",
            },
          },
        ],
      },
      {
        id: "tickets-donations-seasons",
        heading: "Ticketing, Donations & Season Dues",
        body: [
          "For cash dues, open **Seasons & Dues → Cash dues**. Choose the season, search by name or {part}, and select each {performer} who paid. Choose **Review**, compare the cash total with the money collected, then choose **Record**. The receipt shows confirmed payments and any entries that need attention. **Retry unresolved entries** checks the original payment before retrying. If you leave with selected payments, choose **Cancel** to keep working or **Discard changes** to clear the selection.",
          "Use **All members** to check a paid or pending record. For a mistaken batch entry, choose **Correct entry** on the receipt or beside the paid {performer} in **All members**. Enter a reason to return just that payment to unpaid. The original entry and correction are retained in the audit history.",
          "Manage ticket tiers, discount codes, will-call lists, and door QR scanning in Ticketing. Record offline checks or cash as Manual Donations, send emailed thank-yous or track manual acknowledgments, and manage [[Donation Recognition Publication]] deadlines in Donations. Define your Active Season and dues obligations in Seasons & Dues.",
        ],
        actionLinks: [
          { label: "Ticketing", target: { kind: "feature", featureId: "ticketing" } },
          {
            label: "Ticket Scanner",
            target: {
              kind: "route",
              href: "/admin/tickets/scan",
              requiredModule: "ticketing",
              audience: ["admin", "owner", "box-office"],
            },
          },
          { label: "Donations", target: { kind: "feature", featureId: "donations" } },
          { label: "Seasons & Dues", target: { kind: "feature", featureId: "seasons-dues" } },
          {
            label: "Cash dues",
            target: { kind: "feature", featureId: "seasons-dues", query: "tab=cash-dues" },
          },
        ],
      },
      {
        id: "transaction-date-range",
        heading: "Filter and export Financial Summary",
        body: [
          "Open **Reports → Financial Summary**. The report opens to **Last 90 days**, including today. Set **From** and **Through** to change the date range in your Organization Timezone. The summary, transaction list, and **Export CSV** use the same dates and **Show** selection.",
          "Choose **All**, **Donations**, **Ticket sales**, or **Dues**. Dues appear by payment date, including cash and refunded payments. Each member has a separate row showing the season and payment method. A shared checkout counts the Stripe fee once, on the first member’s row. If a payment is missing, check the dates and its status in **Seasons & Dues**. Unpaid balances are excluded.",
          "For concert closeout, select a **Concert or ticket bundle** and choose **Use first sale** to set **From** to the first completed ticket order's report date. Completed orders that were later refunded still qualify. You can enter an earlier date to include gifts received before ticket sales, and the date range can include dues and gifts unrelated to the concert or bundle.",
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
    ...meta("box-office-check-in"),
    relatedSlugs: ["ticketing-donations-dues", "settings-audit-export"],
    glossaryTermIds: ["box-office", "door-access-qr", "organization"],
    sections: [
      {
        id: "box-office-will-call",
        heading: "Monitoring live incoming tickets on Concert Will Call",
        body: [
          "The **Concert Will Call** screen automatically selects today's or the next ticketed performance and refreshes incoming orders every 5 seconds while you are not typing a search query. Use **Refresh status** (or **Refresh** on mobile) to pull an immediate update, filter by **Single-concert** or **Bundles**, toggle **Show refunded and expired**, and search by buyer or gift recipient name or email.",
          "In the desktop performance summary, each paid order counts once, even when it includes several tickets. **Gross charged** includes customer fees and the full charge for each matching bundle. **Net proceeds** deducts refunds and Stripe fees, including fees retained on refunded orders.",
          "With [[Box Office]] access, you can review ticket counts, capacity, and performance revenue totals, download the **Download will-call CSV** door list, and select **Resend** on any paid order to resend a buyer's ticket confirmation email.",
        ],
        steps: [
          {
            title: "Select the performance",
            detail:
              "Confirm the performance in **Select performance** (it defaults to today's or the next upcoming ticketed concert).",
          },
          {
            title: "Verify incoming buyers",
            detail:
              "Watch the live will-call table for new paid orders, or search by buyer or gift recipient name to check ticket quantity and payment status.",
          },
          {
            title: "Export or resend if needed",
            detail:
              "Choose **Download will-call CSV** for a printable door list, or click **Resend** on a paid order if a patron cannot find their confirmation email.",
          },
          {
            title: "Check in a gift order once",
            detail:
              "Look up either name by last name in the CSV. If **Status** says **Gift for**, find the recipient’s **Gift from** row with the same **Order #**. Mark off tickets only on the row with a quantity. If names repeat, use the buyer email to confirm the order.",
          },
        ],
        callout: {
          tone: "info",
          title: "What stays Administrator-only",
          body: "Refunding orders, creating or editing season bundles and discount codes, editing performance ticket settings, and changing confirmation wording require Organization Administrator or Owner access.",
        },
        actionLinks: [
          { label: "Open Concert Will Call", target: { kind: "feature", featureId: "ticketing" } },
        ],
      },
      {
        id: "box-office-scanner",
        heading: "Scanning ticket QR codes at the door",
        body: [
          "Select **Scan tickets** at the top of the Ticketing page to open the **Ticket scanner**. Choose the performance by date and time. Tap **Start camera**, allow camera access and center one QR code in the frame.",
          "Scanning pauses while you review the result. **Admit** shows the number of guests and the Will Call name. For **Do not admit**, check the performance and payment with Will Call. A valid ticket can be scanned more than once. Check **Recent scans** for repeats on this device.",
          "Tap **Scan next ticket** to resume or **Stop camera** to leave the scanner. If the camera is unavailable, choose **Manual entry**. Ask the guest to open the ticket from their confirmation email. Type or paste the 12 characters under **Ticket number** and choose **Validate ticket**. Capitalization does not matter. If the number cannot be verified, try the QR code or check Will Call.",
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
        id: "granting-box-office-access",
        heading: "Granting or removing Box Office access (Administrators & Owners)",
        body: [
          "Organization Owners and Administrators can grant **Box Office** access to an existing roster member from **Organization Settings → Team & access** or from **Roster** (row **⋯** menu or **Edit profile**), or invite a standalone **Box Office (ticket check-in only)** account for door volunteers who are not on the roster.",
          "Removing Box Office access from a roster member preserves their normal Member account; removing it from a standalone Box Office account removes their box-office-only Membership.",
        ],
        actionLinks: [
          {
            label: "Open Team & access",
            target: { kind: "feature", featureId: "organization-settings", query: "tab=team" },
          },
        ],
      },
      {
        id: "door-access-qr",
        heading: "Sharing a sign-in-free Door Access QR (Administrators & Owners)",
        body: [
          "When show-day door volunteers need quick access without creating an account, Organization Owners and Administrators can generate a [[Door Access QR]] for a single ticketed performance from **Ticketing → Concert Will Call**.",
          "Scanning the QR opens a dedicated door view locked to that performance. Volunteers can validate tickets with the **Ticket scanner** (camera QR or 12-character **Manual entry**), watch the live-refreshing ticket sales list (buyer and gift recipient names, quantities, bundle badges, and status), and choose **Download will-call CSV** for a names-and-quantities door list. Buyer emails, dollar totals, refunds, and confirmation email resends are never shown or allowed.",
        ],
        steps: [
          {
            title: "Select the performance",
            detail:
              "Open **Ticketing → Concert Will Call** and choose the specific performance in **Select performance**.",
          },
          {
            title: "Generate and share the QR",
            detail:
              "Select **Door access QR** and click **Generate door access QR**. Volunteers can scan the QR directly off your screen, or you can **Copy link** or **Download QR code**.",
          },
          {
            title: "Rotate or revoke immediately if needed",
            detail:
              "Reopen **Door access QR** at any time to **Rotate QR code** (issuing a fresh code and cutting off the old one) or **Revoke access** (disconnecting open volunteer devices on their next refresh or scan). Active links also expire automatically 24 hours after the performance starts.",
          },
        ],
        callout: {
          tone: "warning",
          title: "Keep Door Access QR codes staff-only",
          body: "Do not post a Door Access QR code publicly. Use Ticketing → Share & QR Codes for public buyer links. Box Office accounts cannot generate, rotate, or revoke Door Access QR codes.",
        },
        actionLinks: [
          { label: "Open Concert Will Call", target: { kind: "feature", featureId: "ticketing" } },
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
          "Opening **Public Website** launches a dedicated visual editor showing your live website layout. Click any heading, paragraph, cover photo, or button directly on the canvas to edit it—no HTML or Markdown knowledge is required.",
          "Formatting tools appear automatically above active text (headings, bold, italic, links, bulleted and numbered lists, inline photos, and clear formatting). Clicking a photo lets you replace it (from your computer, drag-and-drop, or clipboard paste), crop and reposition it for desktop and mobile screens without losing the original photo, update its alternative text, or remove it.",
          "Clicking a button opens a dialog to change its text, style, and destination—including another website page, upcoming performances, a specific performance, ticket purchases, donations, audition inquiries, an uploaded document, an external website, or an email address.",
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
        body: [
          "Use the **Pages** sidebar on the left to switch between **Home** and your custom pages, choose **+ Add page** to create a new page with its web address, or open the **⋯** menu beside any custom page to rename, duplicate, hide from or show in navigation, reorder, or delete it.",
          "Click **+ Add section** between sections to insert predefined blocks such as a cover banner (with 6 visual layouts), rich text, photos, photo galleries, announcements, featured or upcoming performances, donation appeals, audition info, sponsors, contact details, downloadable documents, or dividers. Hover or click any section to change its layout or options, drag or move it up and down, duplicate, hide, or delete it.",
          "Featured performance sections automatically load your published performances so you can spotlight the next upcoming performance, choose a specific concert, show all upcoming performances, or hide the section.",
        ],
      },
      {
        id: "settings-preview-publish",
        heading: "Website settings, autosave, preview, and publishing",
        body: [
          "Open **Website settings** at the bottom of the left sidebar to manage **Appearance** (logo, website theme, accent color, default cover layout, and fonts), **Navigation** (choose **Hosted here** for a unified, reorderable **Header menu** with built-in pages, custom pages, and external links, or **Hosted elsewhere** for standalone performances, tickets, donations, and auditions pages with an optional return link to your main website, readiness badges, **Copy link**, **View page**, and direct setup links), **Footer** (contact email, social links, footer copy, and badges/widgets), **Files & documents** (uploaded PDFs and Word documents, which become available immediately), and **Advanced** (website status and Google Ads analytics—available to Organization Owners and Administrators only).",
          "Draft changes save automatically in the background while staying private to your team, and **Undo** / **Redo** work across text, photos, layouts, buttons, and sections. Use **Preview** to test desktop and mobile views with all editing controls hidden, then select **Publish changes** when you are ready for visitors to see your updates.",
        ],
      },
    ],
  },
  {
    ...meta("settings-audit-export"),
    relatedSlugs: ["getting-started-admin", "ticketing-donations-dues"],
    glossaryTermIds: ["organization", "module", "organization-audit-history"],
    sections: [
      {
        id: "branding-compliance-security",
        heading: "Branding, Nonprofit Compliance & Security",
        body: [
          "Maintain your Organization Logo, timezone, physical postal address, and nonprofit tax/acknowledgment details in Organization Settings. Enable optional Organization MFA requirements in Organization Security.",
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
        id: "team-and-access",
        heading: "Team & Access (Owners, Administrators, Website Editors & Box Office)",
        body: [
          "Open **Organization Settings → Team & access** to review everyone who holds elevated permissions—Organization Owners, Organization Administrators, Website Editors, and Box Office accounts (both standalone scoped accounts and roster members granted Website Editor or Box Office access). You can invite team members, change roles, grant or remove Website Editor or Box Office access, and filter to **All portal accounts** to promote an existing member.",
        ],
        actionLinks: [
          {
            label: "Open Team & access",
            target: { kind: "feature", featureId: "organization-settings", query: "tab=team" },
          },
        ],
      },
      {
        id: "audit-and-export",
        heading: "Audit History & Portable Organization Export",
        body: [
          "Review administrative changes (including Delegated Administration) in [[Organization Audit History]]. Organization Owners can generate a portable ZIP archive of all Organization records, CSVs, and uploaded files at any time.",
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
          { label: "Open Reports", target: { kind: "feature", featureId: "reports" } },
        ],
      },
    ],
  },
  {
    ...meta("account-and-sign-in"),
    relatedSlugs: ["member-portal-guide", "getting-started-admin"],
    glossaryTermIds: ["organization"],
    sections: [
      {
        id: "passkeys-and-sessions",
        heading: "Passkeys, Sign-In Methods & Active Sessions",
        body: [
          "A passkey is the fastest, most secure way to sign in. One-time email codes are always available as a fallback, and you can optionally set a conventional password. Review and revoke signed-in browsers anytime under Active Sessions.",
        ],
        actionLinks: [
          { label: "Sign-in & security", target: { kind: "route", href: "/account/security" } },
          { label: "Active sessions", target: { kind: "route", href: "/account/sessions" } },
          {
            label: "Your Organizations",
            target: { kind: "route", href: "/account/organizations" },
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
        heading: "Delegated Administration & Platform Operations",
        body: [
          "Platform Administrators require MFA and operate on one Organization Scope at a time. Enter an Organization Scope to inspect its overview read-only, or request timed [[Delegated Administration]] elevation when operational edits are needed—every change is recorded in the Organization's Audit History.",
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
