export const queryKeys = {
  doorAccess: {
    snapshot: (token: string) => ["door-access", "snapshot", token] as const,
  },
  notifications: {
    all: ["notifications"] as const,
    list: (
      organizationId: string,
      userId: string,
      params: {
        readonly cursor?: string | null | undefined;
        readonly filter?: string | undefined;
        readonly limit?: number | undefined;
      },
    ) =>
      [
        "notifications",
        organizationId,
        userId,
        {
          cursor: params.cursor ?? null,
          filter: params.filter ?? "all",
          limit: params.limit ?? 25,
        },
      ] as const,
    scope: (organizationId: string, userId: string) =>
      ["notifications", organizationId, userId] as const,
  },
  organization: {
    access: ["organization", "access"] as const,
    adminSearch: (params: {
      readonly category?: string | undefined;
      readonly includeHidden: boolean;
      readonly modulesKey?: string | undefined;
      readonly query: string;
      readonly workspace: string;
    }) => ["organization", "admin-search", params] as const,
    all: ["organization"] as const,
    attendance: (eventId: string) => ["organization", "events", eventId, "attendance"] as const,
    auditionSettings: ["organization", "audition-settings"] as const,
    auditions: ["organization", "auditions"] as const,
    branding: ["organization", "branding"] as const,
    calendarFeedUrls: ["organization", "calendar-feed-urls"] as const,
    calendarSettings: ["organization", "calendar-settings"] as const,
    communicationHistory: (params: {
      readonly cursor: string | null;
      readonly origin: string;
      readonly search: string;
      readonly status: string;
    }) => ["organization", "communications", "history", params] as const,
    communicationHistoryAll: ["organization", "communications", "history"] as const,
    communicationHistoryDraftCount: ["organization", "communications", "draft-count"] as const,
    communicationOverview: ["organization", "communications", "overview"] as const,
    communicationRecipients: (messageId: string, cursor: string | null) =>
      ["organization", "communications", messageId, "recipients", cursor] as const,
    communicationTemplates: ["organization", "communication-templates"] as const,
    inboundEmailAliases: (eventId?: string | null) =>
      ["organization", "communications", "inbound-aliases", eventId ?? "all"] as const,
    inboundEmailAliasesAll: ["organization", "communications", "inbound-aliases"] as const,
    inboundEmailEvents: ["organization", "communications", "inbound-aliases", "events"] as const,
    contactDetail: (contactId: string) => ["organization", "contacts", contactId] as const,
    contactEmails: (
      contactId: string,
      params: {
        readonly category?: string | undefined;
        readonly includeSuppressed?: boolean | undefined;
      },
    ) =>
      [
        "organization",
        "contacts",
        contactId,
        "emails",
        {
          category: params.category ?? "all",
          includeSuppressed: params.includeSuppressed ?? false,
        },
      ] as const,
    profileEmails: (
      profileId: string,
      params: {
        readonly category?: string | undefined;
        readonly includeSuppressed?: boolean | undefined;
      },
    ) =>
      [
        "organization",
        "profiles",
        profileId,
        "emails",
        {
          category: params.category ?? "all",
          includeSuppressed: params.includeSuppressed ?? false,
        },
      ] as const,
    contactLists: ["organization", "contact-lists"] as const,
    contactProfiles: ["organization", "contacts", "profiles"] as const,
    contacts: (filters: {
      readonly listId?: string | undefined;
      readonly query?: string | undefined;
      readonly source?: string | undefined;
      readonly status?: string | undefined;
    }) => ["organization", "contacts", "list", filters] as const,
    dashboardSummary: ["organization", "dashboard-summary"] as const,
    directory: ["organization", "directory"] as const,
    discountCodes: ["organization", "discount-codes"] as const,
    donationPublicationReview: (publicationId: string, filter: string, cursor?: string) =>
      ["organization", "donations", "publication-review", publicationId, filter, cursor] as const,
    donationPublications: (cursor?: string) =>
      ["organization", "donation-settings", "publications", cursor] as const,
    donationRecognition: (status?: string, publicationId?: string) =>
      ["organization", "donations", "recognition", status, publicationId] as const,
    donationSettings: ["organization", "donation-settings"] as const,
    donationThankYouPreview: (donationId: string, personalNote: string) =>
      ["organization", "donations", "thank-you-preview", donationId, personalNote] as const,
    donations: ["organization", "donations"] as const,
    cashDues: (seasonId: string, profiles: readonly string[]) =>
      ["organization", "cash-dues", seasonId, profiles] as const,
    dues: ["organization", "dues"] as const,
    emailSettings: ["organization", "email-settings"] as const,
    events: ["organization", "events"] as const,
    invitations: ["organization", "invitations"] as const,
    loudnessStatuses: ["organization", "loudness", "statuses"] as const,
    memberPolls: ["organization", "member-polls"] as const,
    memberships: ["organization", "memberships"] as const,
    modules: ["organization", "modules"] as const,
    music: ["organization", "music"] as const,
    musicLibrarySettings: ["organization", "music-library-settings"] as const,
    myDues: ["organization", "my-dues"] as const,
    mySchedule: ["organization", "my-schedule"] as const,
    patrons: ["organization", "patrons"] as const,
    paymentSettings: ["organization", "payment-settings"] as const,
    polls: (archived = false) => ["organization", "polls", { archived }] as const,
    profiles: ["organization", "profiles"] as const,
    providerStatus: ["organization", "provider-status"] as const,
    resources: ["organization", "resources"] as const,
    rosterAutomationPreview: (configKey: string, profileId: string | null) =>
      ["organization", "roster-automation-preview", configKey, profileId] as const,
    rosterConfiguration: ["organization", "roster-configuration"] as const,
    rsvpHistory: (eventId: string) => ["organization", "events", eventId, "history"] as const,
    seasons: ["organization", "seasons"] as const,
    seatingCharts: (eventId: string) => ["organization", "seating-charts", eventId] as const,
    seatingConfiguration: ["organization", "seating-configuration"] as const,
    setupChecklist: ["organization", "setup-checklist"] as const,
    ticketBundles: ["organization", "ticket-bundles"] as const,
    commerceReport: (from: string, before: string) =>
      ["organization", "commerce-report", from, before] as const,
    commerceReportFirstSale: (kind: string, id: string) =>
      ["organization", "commerce-report-first-sale", kind, id] as const,
    ticketConfirmationSettings: ["organization", "ticket-confirmation-settings"] as const,
    ticketDoorAccess: (eventId: string) => ["organization", "ticket-door-access", eventId] as const,
    ticketOrders: ["organization", "ticket-orders"] as const,
    bookkeepingSettings: ["organization", "bookkeeping", "settings"] as const,
    bookkeepingCategories: ["organization", "bookkeeping", "categories"] as const,
    bookkeepingRegister: (account: string, search?: string, includeVoided?: boolean) =>
      [
        "organization",
        "bookkeeping",
        "register",
        account,
        search ?? "",
        includeVoided ? "voided" : "active",
      ] as const,
    bookkeepingBackfill: ["organization", "bookkeeping", "backfill"] as const,
    bookkeepingStatus: ["organization", "bookkeeping", "status"] as const,
    bookkeepingOpenReceipts: ["organization", "bookkeeping", "undeposited-receipts"] as const,
    bookkeepingDepositDetail: (transferGroupId: string) =>
      ["organization", "bookkeeping", "deposits", transferGroupId] as const,
    bookkeepingImports: ["organization", "bookkeeping", "imports"] as const,
    bookkeepingImportDetail: (importId: string) =>
      ["organization", "bookkeeping", "imports", importId] as const,
    bookkeepingReconciliations: ["organization", "bookkeeping", "reconciliations"] as const,
    bookkeepingIncomeExpense: (
      period: string,
      fiscalYear: number,
      quarter: number,
      compare: boolean,
      startDate?: string,
      endDate?: string,
    ) =>
      [
        "organization",
        "bookkeeping",
        "reports",
        "income-expense",
        period,
        fiscalYear,
        quarter,
        compare,
        startDate ?? "",
        endDate ?? "",
      ] as const,
    bookkeepingForm990: (fiscalYear: number) =>
      ["organization", "bookkeeping", "reports", "form-990", fiscalYear] as const,
    bookkeepingEvents: ["organization", "bookkeeping", "events"] as const,
    bookkeepingEventFinancial: (eventId: string, bundleAllocation: string) =>
      [
        "organization",
        "bookkeeping",
        "reports",
        "event-financial",
        eventId,
        bundleAllocation,
      ] as const,
    bookkeepingTransactionDetail: (
      period: string,
      fiscalYear: number,
      quarter: number,
      account: string,
      categoryId: string,
      startDate?: string,
      endDate?: string,
    ) =>
      [
        "organization",
        "bookkeeping",
        "reports",
        "transaction-detail",
        period,
        fiscalYear,
        quarter,
        account,
        categoryId,
        startDate ?? "",
        endDate ?? "",
      ] as const,
    bookkeepingCashFlow: (
      period: string,
      fiscalYear: number,
      quarter: number,
      compare: boolean,
      startDate?: string,
      endDate?: string,
    ) =>
      [
        "organization",
        "bookkeeping",
        "reports",
        "cash-flow",
        period,
        fiscalYear,
        quarter,
        compare,
        startDate ?? "",
        endDate ?? "",
      ] as const,
    venues: ["organization", "venues"] as const,
  },
  platform: {
    deadLetters: (filters: Record<string, string | undefined>) =>
      ["platform", "dead-letters", filters] as const,
    emailFeedback: (filters: Record<string, string | undefined>) =>
      ["platform", "email-feedback", filters] as const,
    emailSuppressions: (filters: Record<string, string | undefined>) =>
      ["platform", "email-suppressions", filters] as const,
    organizations: ["platform", "organizations"] as const,
    setupStatus: ["platform", "setup-status"] as const,
  },
} as const;
