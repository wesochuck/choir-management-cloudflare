import type {
  DuesRecord,
  OrganizationMembershipSummary,
  OrganizationProfile,
  OrganizationProfileActivityResponse,
  OrganizationProfileDeliveriesResponse,
  OrganizationProfileFolderNumber,
  OrganizationProfilePerformanceHistoryResponse,
  OrganizationProfileStatusHistoryResponse,
  OrganizationRosterConfiguration,
  Season,
} from "@choir/contracts";

export type RosterState =
  | { readonly status: "error" }
  | { readonly status: "loading" }
  | {
      readonly configuration: OrganizationRosterConfiguration;
      readonly memberships: readonly OrganizationMembershipSummary[];
      readonly profiles: readonly OrganizationProfile[];
      readonly status: "ready";
    };

export type RosterSection = "roster" | "invitations" | "settings" | "automation";

export type RosterStatusFilter = "all" | OrganizationProfile["globalStatus"];

export type RosterAccessFilter =
  "all" | "linked" | "invited" | "unlinked" | "admins" | "websiteEditors" | "boxOffice";

export type RosterEmailNotificationFilterId =
  | "allowed"
  | "alwaysCopied"
  | "blocked"
  | "suppressed"
  | "admin"
  | "audition"
  | "rsvpDecline"
  | "financial"
  | "remRehearsal"
  | "remPerformance"
  | "remOther"
  | "anyRemOff";

export type RosterEmailNotificationFilterMode = "and" | "or";

export type RosterEmailNotificationGroup = "delivery" | "alerts" | "reminders";

export type ProfileTab =
  "activity" | "dues" | "email" | "folders" | "info" | "messages" | "performance";

export type ProfileActivityState =
  | { readonly status: "idle" }
  | { readonly status: "loading" }
  | { readonly status: "error" }
  | {
      readonly data: OrganizationProfileActivityResponse;
      readonly status: "ready";
    };

export type ProfileStatusHistoryState =
  | { readonly status: "error" | "idle" | "loading" }
  | { readonly data: OrganizationProfileStatusHistoryResponse; readonly status: "ready" };

export type ProfileDeliveriesState =
  | { readonly status: "idle" }
  | { readonly status: "loading" }
  | { readonly status: "error" }
  | {
      readonly data: OrganizationProfileDeliveriesResponse;
      readonly status: "ready";
    };

export type PerformanceHistoryState =
  | { readonly status: "idle" }
  | { readonly status: "loading" }
  | { readonly status: "error" }
  | {
      readonly data: OrganizationProfilePerformanceHistoryResponse;
      readonly status: "ready";
    };

export type ProfileDuesState =
  | { readonly status: "idle" }
  | { readonly status: "loading" }
  | { readonly status: "error" }
  | {
      readonly dues: readonly DuesRecord[];
      readonly seasons: readonly Season[];
      readonly status: "ready";
    };

export type ProfileFolderNumbersState =
  | { readonly status: "idle" }
  | { readonly status: "loading" }
  | { readonly status: "error" }
  | {
      readonly folderNumbers: readonly OrganizationProfileFolderNumber[];
      readonly status: "ready";
    };

export type RsvpStatus = "No" | "Pending" | "Yes";
