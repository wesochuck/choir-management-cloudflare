import type { HelpArticle } from "../types";

export const bookkeepingArticles: readonly HelpArticle[] = [
  {
    slug: "bookkeeping-getting-started",
    shortLabel: "Bookkeeping setup",
    title: "Setting up Bookkeeping & Treasurer Access",
    summary:
      "Enable the optional Bookkeeping module, pick your fiscal year and Books Start Date, enter opening balances, map Finance Categories, and grant Treasurer Access.",
    category: "finance",
    audiences: ["admin", "owner"],
    requiredModule: "bookkeeping",
    routePatterns: [
      { pathname: "/admin/bookkeeping", queryKey: "tab", queryValue: "settings" },
      { pathname: "/admin/bookkeeping" },
    ],
    keywords: [
      "bookkeeping",
      "setup",
      "fiscal year",
      "books start date",
      "opening balance",
      "categories",
      "form 990 mapping",
      "review cadence",
      "treasurer access",
      "member dues mapping",
    ],
    quickLinks: [
      {
        label: "Bookkeeping Settings",
        target: { kind: "feature", featureId: "bookkeeping", query: "tab=settings" },
      },
      {
        label: "Manage Modules",
        target: { kind: "feature", featureId: "modules" },
      },
      {
        label: "Team & Access",
        target: { kind: "feature", featureId: "organization-settings", query: "tab=team" },
      },
    ],
    glossaryTermIds: ["bookkeeping", "books-start-date", "money-account", "treasurer-access"],
    relatedSlugs: [
      "bookkeeping-register-entries",
      "bookkeeping-reconciliation",
      "bookkeeping-reports-990",
    ],
    sections: [
      {
        id: "overview",
        heading: "How Bookkeeping works",
        body: [
          "The optional [[Bookkeeping]] module provides simple cash-basis books for small nonprofit groups with one bank account. Turning it on or off in Modules never deletes your bookkeeping records.",
          "Your group tracks money across three [[Money Account]] balances: Bank (the only account you reconcile), Stripe Balance (online sales awaiting payout), and Checks & cash to deposit (offline checks and cash received but not yet banked).",
        ],
        callout: {
          title: "Role permissions",
          tone: "info",
          body: "Owners and Administrators can enable the module, grant [[Treasurer Access]], and undo a completed reconciliation. Treasurers can manage the register, imports, reconciliations, categories, reports, and CSV exports—without changing payment settings, roster records, or sending emails.",
        },
      },
      {
        id: "configure-settings",
        heading: "Configure your start date, opening balances, and cadence",
        prerequisites: [
          "An Organization Owner or Administrator has enabled the Bookkeeping module.",
          "You have your bank statement balance from the day before your chosen Books Start Date.",
        ],
        steps: [
          {
            title: "Choose your fiscal year start month and Books Start Date",
            detail:
              "Under Bookkeeping → Settings, select the month your fiscal year starts (default January). Your [[Books Start Date]] defaults to the first day of the current fiscal year. Only payments dated on or after this date enter the books automatically.",
          },
          {
            title: "Enter opening balances",
            detail:
              "Enter your Bank opening balance. If you had online sales waiting for a Stripe payout or checks sitting in an envelope on that date, enter optional opening balances for Stripe Balance and Checks & cash to deposit (default $0.00).",
          },
          {
            title: "Set a review cadence reminder",
            detail:
              "Pick monthly, quarterly (default), twice a year, yearly, or no reminder. Completing a reconciliation through the due date completes the reminder automatically—nothing is ever marked overdue or blocked.",
          },
          {
            title: "Map Member dues for Form 990",
            detail:
              "Starter categories include Donations, Ticket sales, Venue, Music, and Processing fees. Member dues starts unmapped so you can choose Membership dues or Program service revenue to match how your group files.",
          },
        ],
        expectedResult:
          "Your Books Start Date, opening balances, and categories save immediately. Enabling Bookkeeping or moving the start date earlier queues a background backfill for eligible paid tickets, donations, and dues.",
        troubleshooting: [
          {
            issue: "Opening balances are locked",
            fix: "Once your first Bank Reconciliation is completed, Books Start Date and opening balances lock to keep your reconciled balance accurate. An Owner or Administrator must undo the latest reconciliation to change them.",
          },
        ],
      },
    ],
  },
  {
    slug: "bookkeeping-register-entries",
    shortLabel: "Register & splits",
    title: "Using the Register, Derived Entries & Split Expenses",
    summary:
      "Review automatic Derived Entries from tickets, donations, and dues; add manual expenses and other income; and split a Bank entry across multiple Finance Categories.",
    category: "finance",
    audiences: ["admin", "owner"],
    requiredModule: "bookkeeping",
    routePatterns: [{ pathname: "/admin/bookkeeping", queryKey: "tab", queryValue: "register" }],
    keywords: [
      "register",
      "ledger entry",
      "derived entry",
      "add expense",
      "add other income",
      "split",
      "split categories",
      "processing fees",
      "refunds",
      "disputes",
      "positive dollar amount",
    ],
    quickLinks: [
      {
        label: "Open Register",
        target: { kind: "feature", featureId: "bookkeeping", query: "tab=register" },
      },
      {
        label: "Donations",
        target: { kind: "feature", featureId: "donations" },
      },
    ],
    glossaryTermIds: ["ledger-entry", "derived-entry", "money-account"],
    relatedSlugs: ["bookkeeping-deposits-payouts", "bookkeeping-reconciliation"],
    sections: [
      {
        id: "account-switcher",
        heading: "Automatic Derived Entries and account routing",
        body: [
          "Every paid ticket order, donation, add-on donation, dues payment, refund, Stripe fee, and dispute automatically creates a [[Derived Entry]] dated on or after your Books Start Date. Online Stripe payments route to Stripe Balance, bank transfers route directly to Bank, and checks, cash, and offline card payments route to Checks & cash to deposit.",
          "To keep the register easy to scan, Derived Entries from the same day, source, and account display grouped together. Click a group row to expand individual source records.",
        ],
        table: {
          headers: ["Payment method", "Money Account"],
          rows: [
            ["Stripe (online checkout)", "Stripe Balance"],
            ["Bank transfer", "Bank"],
            ["Check, cash, offline card", "Checks & cash to deposit"],
            ["Other (non-cash / in-kind)", "Excluded from cash books by default"],
          ],
        },
      },
      {
        id: "manual-entries-splits",
        heading: "Add expenses, other income, and simple splits",
        steps: [
          {
            title: "Use Add expense or Add other income",
            detail:
              "Enter positive dollar amounts—you never need to type a minus sign or think about debits and credits. For donor checks or cash, record them under Donations instead so donor acknowledgment tracking stays in sync.",
          },
          {
            title: "Split a Bank entry across two or more categories",
            detail:
              "Select Split inside the entry drawer when one receipt covers multiple Finance Categories (for example, venue rental and printing). The drawer shows the remaining amount and saves only when Remaining is exactly $0.00.",
          },
        ],
        expectedResult:
          "Manual entries update the running balance right away. Split entries reconcile as one line in the Bank account, while reports and CSV exports expand them so category totals stay exact.",
        troubleshooting: [
          {
            issue: "Cannot edit a Derived Entry's amount or date",
            fix: "Derived Entries mirror their source ticket, donation, or dues record so totals never drift. Correct or refund the source record instead. You can still update the Finance Category and memo in Bookkeeping.",
          },
        ],
      },
    ],
  },
  {
    slug: "bookkeeping-deposits-payouts",
    shortLabel: "Deposits & payouts",
    title: "Recording Bank Deposits & Stripe Payouts",
    summary:
      "Move money from Checks & cash to deposit or Stripe Balance into your Bank account without double-counting income.",
    category: "finance",
    audiences: ["admin", "owner"],
    requiredModule: "bookkeeping",
    routePatterns: [{ pathname: "/admin/bookkeeping", queryKey: "tab", queryValue: "register" }],
    keywords: [
      "deposit",
      "record deposit",
      "checks and cash to deposit",
      "undeposited funds",
      "stripe payout",
      "transfer",
      "prior-period deposit",
      "prior-period payout",
      "undo deposit",
    ],
    quickLinks: [
      {
        label: "Open Register",
        target: { kind: "feature", featureId: "bookkeeping", query: "tab=register" },
      },
    ],
    glossaryTermIds: ["money-account", "ledger-entry"],
    relatedSlugs: ["bookkeeping-register-entries", "bookkeeping-bank-import"],
    sections: [
      {
        id: "deposits",
        heading: "Transfers never count as income or expense",
        body: [
          "When you deposit a stack of checks or receive a Stripe payout, the income was already recorded on the original sale or donation date. Recording a Deposit or Stripe payout simply moves money between your [[Money Account]] balances so income is never counted twice.",
        ],
        steps: [
          {
            title: "Record a check or cash deposit",
            detail:
              "Click Record deposit from the Register. Check off each receipt included in the bank deposit slip and enter the deposit date. For deposits covering receipts dated before your Books Start Date, choose prior-period deposit instead.",
          },
          {
            title: "Inspect a recorded deposit or its receipts",
            detail:
              "Click a deposit row or Details in the Register to view the deposit summary, every included receipt, source links, and deposit metadata. From the dialog you can edit an individual receipt, jump to Checks & cash to deposit, or undo an unreconciled deposit.",
          },
          {
            title: "Record a Stripe payout to Bank",
            detail:
              "Click Stripe payout to bank, enter the payout date and positive dollar amount arriving at your bank. The Register header shows your expected Stripe Balance for comparison.",
          },
        ],
        expectedResult:
          "Both legs of the transfer post together. Open Details on an unreconciled Deposit to review its included receipts or undo the deposit and return its receipts to Checks & cash to deposit.",
      },
    ],
  },
  {
    slug: "bookkeeping-bank-import",
    shortLabel: "Bank CSV import",
    title: "Importing Bank Statements & 3-Bucket Review",
    summary:
      "Upload a CSV download from your bank, map columns once with a 5-row preview, review suggestions in three clear buckets, and resume drafts anytime.",
    category: "finance",
    audiences: ["admin", "owner"],
    requiredModule: "bookkeeping",
    routePatterns: [{ pathname: "/admin/bookkeeping", queryKey: "tab", queryValue: "import" }],
    keywords: [
      "bank import",
      "csv import",
      "statement upload",
      "column mapping",
      "duplicate detection",
      "three buckets",
      "matched for you",
      "bank deposits to link",
      "needs a category",
      "batch confirm",
      "draft resume",
    ],
    quickLinks: [
      {
        label: "Open Import",
        target: { kind: "feature", featureId: "bookkeeping", query: "tab=import" },
      },
    ],
    glossaryTermIds: ["bookkeeping", "ledger-entry"],
    relatedSlugs: ["bookkeeping-deposits-payouts", "bookkeeping-reconciliation"],
    sections: [
      {
        id: "upload-and-review",
        heading: "Import and review without losing work",
        body: [
          "Bookkeeping remembers your bank's column mapping (either one signed amount column or separate debit and credit columns) and shows a 5-row red/green preview before creating a draft. The raw CSV file is never saved in file storage—only each line's date, amount, and trimmed description are kept.",
          "Overlapping downloads are safely deduplicated while genuinely identical charges on the same day are preserved. You can leave an import halfway through and resume the saved draft later.",
        ],
        steps: [
          {
            title: "Matched for you",
            detail:
              "Lines matching an existing Bank entry within 60 days, a pending Deposit, or a likely Stripe payout appear here. Review them and click Confirm all or confirm by type.",
          },
          {
            title: "Bank deposits to link",
            detail:
              "Select the Checks & cash to deposit receipts that sum to the bank deposit line, accept a suggested consecutive-date group, or record a prior-period deposit.",
          },
          {
            title: "Needs a category",
            detail:
              "Choose a Finance Category (remembered from past payees when available) or click Split to divide the line across multiple categories.",
          },
        ],
        expectedResult:
          "Nothing is posted automatically without your confirmation. Confirmed bank-imported entries arrive pre-selected as cleared when you open the Reconcile tab.",
      },
    ],
  },
  {
    slug: "bookkeeping-reconciliation",
    shortLabel: "Bank reconciliation",
    title: "Reconciling Your Bank Account & Partial Locking",
    summary:
      "Confirm your Bank balance matches a bank statement ending balance across any period, resolve discrepancy hints, lock reconciled dates and amounts, and undo safely.",
    category: "finance",
    audiences: ["admin", "owner"],
    requiredModule: "bookkeeping",
    routePatterns: [{ pathname: "/admin/bookkeeping", queryKey: "tab", queryValue: "reconcile" }],
    keywords: [
      "reconcile",
      "bank reconciliation",
      "statement ending balance",
      "cleared entries",
      "difference",
      "discrepancy hints",
      "partial lock",
      "undo reconciliation",
      "quarterly catch-up",
    ],
    quickLinks: [
      {
        label: "Open Reconcile",
        target: { kind: "feature", featureId: "bookkeeping", query: "tab=reconcile" },
      },
    ],
    glossaryTermIds: ["bank-reconciliation", "money-account"],
    relatedSlugs: ["bookkeeping-bank-import", "bookkeeping-reports-990"],
    sections: [
      {
        id: "reconcile-workflow",
        heading: "Reconcile on any schedule (monthly, quarterly, or catch-up)",
        steps: [
          {
            title: "Enter statement end date and ending balance",
            detail:
              "Choose any statement end date—it can span one month or several statements at once. Enter the ending balance printed on that statement.",
          },
          {
            title: "Check off cleared entries",
            detail:
              "Entries matched or created from a bank CSV import dated on or before the statement end date start pre-checked. Toggle any entry as needed until Difference reaches exactly $0.00.",
          },
          {
            title: "Complete the reconciliation",
            detail:
              "Complete is enabled only at a $0.00 difference. Completing saves an immutable reconciliation snapshot and automatically completes your linked review reminder when covering its due date.",
          },
        ],
        callout: {
          title: "What partial locking protects",
          tone: "info",
          body: "After completion, date, total amount, Money Account, and void status are locked so your reconciled bank balance cannot drift. Finance Category, split allocations that sum to the same total, payee, and memo stay editable and are recorded in Organization Audit History. Only Owners and Administrators can undo the most recent completed reconciliation.",
        },
        troubleshooting: [
          {
            issue: "Difference is not $0.00",
            fix: "Check the discrepancy hints shown below the live difference banner. They flag exact-amount uncleared entries, reversed signs, or missing bank imports.",
          },
        ],
      },
    ],
  },
  {
    slug: "bookkeeping-reports-990",
    shortLabel: "Reports & Form 990",
    title: "Income & Expense, Form 990 Summary & Ledger CSV",
    summary:
      "Review cash-basis statements by fiscal year, quarter, or custom dates; prepare Form 990-N and 990-EZ figures; and download an accountant-ready Ledger CSV.",
    category: "finance",
    audiences: ["admin", "owner"],
    requiredModule: "bookkeeping",
    routePatterns: [{ pathname: "/admin/bookkeeping", queryKey: "tab", queryValue: "reports" }],
    keywords: [
      "reports",
      "income and expense",
      "event financial report",
      "concert report",
      "bundle allocation",
      "presale",
      "day of",
      "transaction detail",
      "check number",
      "cash flow",
      "statement of cash flows",
      "form 990",
      "990-n",
      "e-postcard",
      "50000 threshold",
      "functional class",
      "unmapped categories",
      "ledger csv",
      "organization export",
      "not tax advice",
    ],
    quickLinks: [
      {
        label: "Open Reports",
        target: { kind: "feature", featureId: "bookkeeping", query: "tab=reports" },
      },
      {
        label: "Bookkeeping Settings",
        target: { kind: "feature", featureId: "bookkeeping", query: "tab=settings" },
      },
    ],
    glossaryTermIds: ["form-990-summary", "bookkeeping"],
    relatedSlugs: ["bookkeeping-getting-started", "bookkeeping-reconciliation"],
    sections: [
      {
        id: "reports-and-csv",
        heading: "Statements, concert financials, Form 990 worksheet, and exports",
        body: [
          "The Income & Expense statement shows cash-basis revenue and expenses for any fiscal year, fiscal quarter, or custom date range, with an optional prior-period comparison. Transfers and Deposits are excluded so income is never counted twice, and split entries expand cleanly.",
          "The Event Financial report summarizes income and itemized payee expenses for a single concert or event. Online single-ticket sales, checkout add-on donations, and Stripe processing fees are prefilled with the concert automatically, and online tickets break down into Pre-sale (Advance), Day-of, and optional Bundle allocation sub-lines. When running the report, choose whether multi-concert bundles split evenly across concerts, split proportionally by advance ticket price, or are excluded.",
          "Transaction Detail by Category lists every active income and expense line (expanding split entries) grouped by category with Check # / Reference numbers, Event tags, and running balances. Statement of Cash Flows summarizes operating cash received, operating cash paid, net cash change, and beginning-to-ending cash across Bank, Stripe Balance, and Checks & cash to deposit.",
          "The [[Form 990 Summary]] starts with a Form 990-N (e-Postcard) gross receipts check against the IRS $50,000 threshold (noting when fewer than three fiscal years are present in the books), followed by revenue by Form 990 line, expenses by functional class (Program, Management & general, Fundraising), and any unmapped categories. Remapping a category in Settings updates past reports automatically.",
        ],
        callout: {
          title: "Preparation worksheet only",
          tone: "warning",
          body: "The Form 990 Summary is not tax advice and does not file anything with the IRS. Review your figures with an accountant or tax preparer before filing.",
        },
        expectedResult:
          "Use Print view on any report for a clean board handout, or click Download Ledger CSV for a spreadsheet-safe RFC 4180 file that includes Reference (Check #) and Event columns and expands split entries into one row per split line sharing the parent Entry ID.",
      },
    ],
  },
];
