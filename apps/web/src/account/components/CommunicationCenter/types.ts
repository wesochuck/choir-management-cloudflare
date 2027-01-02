import type { useCommunicationOverview } from "./useCommunicationOverview";
import type {
  CommunicationAudienceRequest,
  CommunicationChannel,
  CommunicationDeliverySummary,
  CommunicationMessage,
  CommunicationReach,
  CommunicationResolveDeliveryEmailRequest,
  CommunicationResolveDeliveryEmailResponse,
  CommunicationRsvpIneligibility,
  CommunicationScheduledMessage,
  CommunicationTemplate,
  ContactList,
  OrganizationBranding,
  OrganizationEmailSettings,
  OrganizationEvent,
  OrganizationProviderStatusResponse,
  OrganizationRosterConfiguration,
  OrganizationVenue,
} from "@choir/contracts";
import type { CommunicationContextIssue } from "@choir/domain";

export type CommunicationAudienceTarget = CommunicationAudienceRequest["targetAudiences"][number];
export type CommunicationMessageStatus = CommunicationMessage["status"];
export type { CommunicationChannel };

export type CommunicationSection =
  "overview" | "messages" | "email-in" | "automations" | "templates" | "settings";

export type MessageWorkspaceMode = "list" | "compose";

export type MessageStatusFilter =
  "all" | "draft" | "scheduled" | "queued" | "sent" | "failed" | "skipped";

export type MessageOriginFilter = "all" | "manual" | "automated";

export type UnifiedCommunicationItem =
  | {
      readonly automated: boolean;
      readonly channel: CommunicationChannel;
      readonly id: string;
      readonly kind: "manual";
      readonly message: CommunicationMessage;
      readonly recipientCount: number;
      readonly status: CommunicationMessageStatus;
      readonly timestamp: string;
      readonly title: string;
    }
  | {
      readonly automated: true;
      readonly channel: "Email";
      readonly id: string;
      readonly kind: "scheduled";
      readonly recipientCount: number | null;
      readonly scheduledMessage: CommunicationScheduledMessage;
      readonly status: "Failed" | "Queued" | "Scheduled" | "Sent" | "Skipped";
      readonly timestamp: string;
      readonly title: string;
    };

export type CommunicationTestEmailTarget =
  | { readonly email: string }
  | { readonly profileId: string; readonly recipientLabel?: string | undefined };

export interface CommunicationReachState {
  readonly data:
    | (CommunicationReach & {
        readonly rsvpIneligible?: CommunicationRsvpIneligibility | undefined;
      })
    | null;
  readonly error: string | null;
  readonly loading: boolean;
}

export interface CommunicationCenterControllerModel {
  readonly activeSection: CommunicationSection;
  readonly overview: ReturnType<typeof useCommunicationOverview>;
  readonly navigateCommunication: (href: string) => void;
  readonly clearDeliveryDetails: () => void;
  readonly audience: CommunicationMessage["audience"];
  readonly audienceOptions: readonly CommunicationAudienceTarget[];
  readonly busy: boolean;
  readonly cancelQueuedMessage: (messageId: string, reason?: string) => Promise<void>;
  readonly channel: CommunicationChannel;
  readonly confirmationDialog: React.ReactNode;
  readonly contactLists: readonly ContactList[];
  readonly contentMarkdown: string;
  readonly contextIssues: readonly CommunicationContextIssue[];
  readonly deleteDraft: (messageId: string) => Promise<void>;
  readonly deleteTemplate: (templateId: string) => Promise<void>;
  readonly deliveryDetailsMessage: CommunicationMessage | null;
  readonly deliverySummary: CommunicationDeliverySummary | null;
  readonly draftCount: number;
  readonly emailSettings: OrganizationEmailSettings | null;
  readonly eventPromotion: CommunicationMessage["eventPromotion"];
  readonly error: string | null;
  readonly events: readonly OrganizationEvent[];
  readonly formatVoiceParts: (parts: readonly string[]) => string;
  readonly hasNextPage: boolean;
  readonly hasPreviousPage: boolean;
  readonly isReviewOpen: boolean;
  readonly isSaveTemplateOpen: boolean;
  readonly isTestEmailOpen: boolean;
  readonly loadingDeliveryId: string | null;
  readonly loadingHistory: boolean;
  readonly messageMode: MessageWorkspaceMode;
  readonly nextPage: () => Promise<void>;
  readonly nowMs: number;
  readonly openDeliveryDetails: (message: CommunicationMessage) => Promise<void>;
  readonly openNewMessage: () => void;
  readonly openNewTemplateDialog: () => void;
  readonly openReviewAndSend: () => Promise<void>;
  readonly openSaveAsTemplate: () => void;
  readonly openTestEmail: () => void;
  readonly searchQuery: string;
  readonly historyError: string | null;
  readonly retryHistory: () => void;
  readonly setMessageFilters: (
    status: MessageStatusFilter,
    origin: MessageOriginFilter,
    query: string,
  ) => void;
  readonly originFilter: MessageOriginFilter;
  readonly pageNumber: number;
  readonly previousPage: () => Promise<void>;
  readonly providerStatus: OrganizationProviderStatusResponse | null;
  readonly reachState: CommunicationReachState;
  readonly recipientsExpanded: boolean;
  readonly removeConflictingPlaceholder: (tag: string) => void;
  readonly resolveDeliveryEmail: (
    messageId: string,
    deliveryId: string,
    input: CommunicationResolveDeliveryEmailRequest,
  ) => Promise<CommunicationResolveDeliveryEmailResponse>;
  readonly resumeDraft: (draft: CommunicationMessage) => void;
  readonly retryDeliveries: (messageId: string) => Promise<void>;
  readonly reviewIssues: (messageId: string) => Promise<void>;
  readonly rosterConfiguration: OrganizationRosterConfiguration | null;
  readonly saveDraft: () => Promise<boolean>;
  readonly saveTemplate: (templateName: string) => Promise<void>;
  readonly selectedEvent: OrganizationEvent | null;
  readonly sendCommunication: () => Promise<void>;
  readonly sendTestEmail: (target: CommunicationTestEmailTarget) => Promise<void>;
  readonly setActiveSection: (section: CommunicationSection) => void;
  readonly setChannel: (channel: CommunicationChannel) => void;
  readonly setContentMarkdown: (content: string) => void;
  readonly setIsReviewOpen: (open: boolean) => void;
  readonly setIsSaveTemplateOpen: (open: boolean) => void;
  readonly setIsTestEmailOpen: (open: boolean) => void;
  readonly setMessageMode: (mode: MessageWorkspaceMode) => void;
  readonly setOriginFilter: (origin: MessageOriginFilter) => void;
  readonly setRecipientsExpanded: (expanded: boolean) => void;
  readonly setStatusFilter: (status: MessageStatusFilter) => void;
  readonly setSubject: (subject: string) => void;
  readonly setVoiceParts: (voiceParts: string) => void;
  readonly statusFilter: MessageStatusFilter;
  readonly subject: string;
  readonly successNotice: string | null;
  readonly templates: readonly CommunicationTemplate[];
  readonly timezone: string | null;
  readonly retryResources: () => void;
  readonly branding: OrganizationBranding | null;
  readonly unifiedMessages: readonly UnifiedCommunicationItem[];
  readonly updateAudience: (
    updater: (current: CommunicationMessage["audience"]) => CommunicationMessage["audience"],
  ) => void;
  readonly venues?: readonly OrganizationVenue[] | undefined;
  readonly voiceParts: string;
}
