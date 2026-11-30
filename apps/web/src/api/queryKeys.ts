export const queryKeys = {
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
    all: ["organization"] as const,
    attendance: (eventId: string) => ["organization", "events", eventId, "attendance"] as const,
    auditionSettings: ["organization", "audition-settings"] as const,
    auditions: ["organization", "auditions"] as const,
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
    contactDetail: (contactId: string) => ["organization", "contacts", contactId] as const,
    contactLists: ["organization", "contact-lists"] as const,
    contactProfiles: ["organization", "contacts", "profiles"] as const,
    contacts: (filters: {
      readonly listId?: string | undefined;
      readonly query?: string | undefined;
      readonly source?: string | undefined;
      readonly status?: string | undefined;
    }) => ["organization", "contacts", "list", filters] as const,
    donationPublicationReview: (publicationId: string, filter: string, cursor?: string) =>
      ["organization", "donations", "publication-review", publicationId, filter, cursor] as const,
    donationPublications: (cursor?: string) =>
      ["organization", "donation-settings", "publications", cursor] as const,
    donationSettings: ["organization", "donation-settings"] as const,
    donations: ["organization", "donations"] as const,
    events: ["organization", "events"] as const,
    loudnessStatuses: ["organization", "loudness", "statuses"] as const,
    memberships: ["organization", "memberships"] as const,
    music: ["organization", "music"] as const,
    musicLibrarySettings: ["organization", "music-library-settings"] as const,
    myDues: ["organization", "my-dues"] as const,
    patrons: ["organization", "patrons"] as const,
    polls: (archived = false) => ["organization", "polls", { archived }] as const,
    profiles: ["organization", "profiles"] as const,
    rosterConfiguration: ["organization", "roster-configuration"] as const,
    rsvpBootstrap: ["organization", "rsvp", "bootstrap"] as const,
    rsvpHistory: (eventId: string) => ["organization", "events", eventId, "history"] as const,
    seatingConfiguration: ["organization", "seating-configuration"] as const,
    ticketBundles: ["organization", "ticket-bundles"] as const,
    ticketConfirmationSettings: ["organization", "ticket-confirmation-settings"] as const,
    ticketOrders: ["organization", "ticket-orders"] as const,
    venues: ["organization", "venues"] as const,
  },
  platform: {
    setupStatus: ["platform", "setup-status"] as const,
  },
} as const;
