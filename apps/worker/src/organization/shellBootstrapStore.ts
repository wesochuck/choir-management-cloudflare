import type {
  ModuleState,
  OrganizationBranding,
  OrganizationImpersonatedProfile,
  OrganizationNotificationsResponse,
  OrganizationRosterConfiguration,
} from "@choir/contracts";

import { readBrandingDataFromStore } from "./brandingStore";
import {
  readOrganizationDashboardSummaryDataFromStore,
  type OrganizationDashboardSummaryData,
} from "./calendarManagementStore/queries";
import { rosterConfigurationFromStore } from "./calendarManagementStore/shared";
import { listNotificationReceipts } from "./notificationInboxStore";
import { readModuleStatesFromStore } from "./setupStore";

export interface ShellBootstrapStoreInput {
  readonly boxOfficeOnly?: boolean;
  readonly impersonatedProfileId: string | null;
  readonly includeDashboardSummary: boolean;
  readonly notificationProfileId: string | null;
  readonly organizationId: string;
  readonly treasurerOnly?: boolean;
  readonly websiteOnly?: boolean;
}

export interface ShellBootstrapStoreResult {
  readonly branding: OrganizationBranding | null;
  readonly dashboardSummary?: OrganizationDashboardSummaryData;
  readonly impersonatedProfile: OrganizationImpersonatedProfile | null;
  readonly modules: readonly ModuleState[];
  readonly notifications?: Omit<OrganizationNotificationsResponse, "requestId">;
  readonly rosterConfiguration: OrganizationRosterConfiguration;
}

interface ImpersonatedProfileRow {
  readonly [column: string]: SqlStorageValue;
  readonly displayName: string;
  readonly id: string;
  readonly voicePart: string | null;
}

function readImpersonatedProfileFromStore(
  storage: DurableObjectStorage,
  profileId: string,
): OrganizationImpersonatedProfile | null {
  const row = storage.sql
    .exec<ImpersonatedProfileRow>(
      `SELECT id, display_name AS displayName, voice_part AS voicePart
       FROM profiles
       WHERE id = ?
       LIMIT 1`,
      profileId,
    )
    .toArray()
    .at(0);
  if (!row) return null;
  return {
    displayName: row.displayName,
    id: row.id,
    voicePart: row.voicePart ?? "",
  };
}

/**
 * Single-RPC shell + admin overview bootstrap read for an Organization Durable Object.
 * Returns null when the Organization store has not been provisioned yet so callers
 * can degrade cleanly to core auth status without failing authentication.
 */
export function readShellBootstrapFromStore(
  storage: DurableObjectStorage,
  input: ShellBootstrapStoreInput,
): ShellBootstrapStoreResult | null {
  const allModules = readModuleStatesFromStore(storage, input.organizationId);
  if (!allModules) {
    return null;
  }

  const modules: readonly ModuleState[] = input.websiteOnly
    ? allModules.filter((module) => module.id === "public_website")
    : input.boxOfficeOnly
      ? allModules.filter((module) => module.id === "ticketing")
      : input.treasurerOnly
        ? allModules.filter(
            (module) =>
              module.id === "bookkeeping" ||
              module.id === "donations" ||
              module.id === "dues" ||
              module.id === "ticketing",
          )
        : allModules;

  const branding = readBrandingDataFromStore(storage, input.organizationId);
  const rosterConfiguration = rosterConfigurationFromStore(storage);
  const impersonatedProfile = input.impersonatedProfileId
    ? readImpersonatedProfileFromStore(storage, input.impersonatedProfileId)
    : null;
  const dashboardSummary = input.includeDashboardSummary
    ? (readOrganizationDashboardSummaryDataFromStore(storage, input.organizationId) ?? undefined)
    : undefined;
  const notifications = input.notificationProfileId
    ? listNotificationReceipts(storage, {
        cursor: null,
        filter: "all",
        limit: 1,
        profileId: input.notificationProfileId,
      })
    : undefined;

  return {
    branding,
    ...(dashboardSummary ? { dashboardSummary } : {}),
    impersonatedProfile,
    modules,
    ...(notifications ? { notifications } : {}),
    rosterConfiguration,
  };
}
