import type { OrganizationAuthStatusResponse } from "@choir/contracts";

import { appQueryClient } from "../api/queryClient";
import { queryKeys } from "../api/queryKeys";

/**
 * Seeds TanStack Query caches from the unified `/api/organization/auth-status`
 * bootstrap payload before overview and header components mount so they render
 * immediately without duplicate fetches.
 */
export function seedShellBootstrapQueries(
  authStatus: OrganizationAuthStatusResponse,
  userId: string,
): void {
  const bootstrap = authStatus.bootstrap;
  if (!bootstrap) return;

  if (bootstrap.dashboardSummary) {
    appQueryClient.setQueryData(
      queryKeys.organization.dashboardSummary,
      bootstrap.dashboardSummary,
    );
  }
  if (bootstrap.rosterConfiguration) {
    appQueryClient.setQueryData(
      queryKeys.organization.rosterConfiguration,
      bootstrap.rosterConfiguration,
    );
  }
  if (bootstrap.notifications) {
    appQueryClient.setQueryData(
      queryKeys.notifications.list(authStatus.organizationId, userId, {
        cursor: null,
        filter: "all",
        limit: 1,
      }),
      bootstrap.notifications,
    );
  }
}
