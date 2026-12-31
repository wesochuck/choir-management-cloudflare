import { organizationProfileRequestSchema, type CurrentAuthSession } from "@choir/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { AuthApiError } from "../../../api/client";
import {
  createOrganizationProfile,
  linkOrganizationMembershipProfile,
  listOrganizationMemberships,
} from "../../../api/profiles";
import { queryKeys } from "../../../api/queryKeys";
import type { NavigateFn } from "./hooks";

export interface UnlinkedAdminBannerProps {
  readonly currentSession: NonNullable<CurrentAuthSession>;
  readonly onNavigate: NavigateFn;
  readonly onProfileLinked: () => void;
}

export function UnlinkedAdminBanner({
  currentSession,
  onNavigate,
  onProfileLinked,
}: UnlinkedAdminBannerProps) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCreateAndLink() {
    setBusy(true);
    setError(null);
    try {
      const { memberships } = await listOrganizationMemberships();
      const normalizedEmail = currentSession.user.email.trim().toLowerCase();
      const ownMembership = memberships.find(
        (m) =>
          m.userId === currentSession.user.id || m.email.trim().toLowerCase() === normalizedEmail,
      );
      if (!ownMembership) {
        setError("Could not find your organization membership. Open Roster to link your Profile.");
        return;
      }
      if (!ownMembership.profileId) {
        const created = await createOrganizationProfile(
          organizationProfileRequestSchema.parse({
            displayName:
              ownMembership.name || currentSession.user.name || "Organization Administrator",
            receiveAdminNotifications: true,
            receiveFinancialAlerts: true,
            receiveRsvpDeclineNotices: true,
            showInDirectory: false,
          }),
          ownMembership.email,
        );
        await linkOrganizationMembershipProfile(ownMembership.id, created.id);
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.organization.memberships }),
        queryClient.invalidateQueries({ queryKey: queryKeys.organization.profiles }),
        queryClient.invalidateQueries({ queryKey: queryKeys.organization.access }),
      ]);
      onProfileLinked();
    } catch (caught: unknown) {
      setError(
        caught instanceof AuthApiError
          ? caught.message
          : caught instanceof Error
            ? caught.message
            : "Your Profile could not be created and linked.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside
      aria-label="Unlinked administrator warning"
      className="notice notice--warning unlinked-admin-banner"
      role="alert"
    >
      <div className="unlinked-admin-banner__copy">
        <strong>Your administrator account does not have a linked Profile.</strong>{" "}
        <span>
          You will not receive administrative email alerts or notification inbox notices until your
          account is linked.
        </span>
        {error ? (
          <p className="unlinked-admin-banner__error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
      <div className="unlinked-admin-banner__actions">
        <button
          className="button button--primary button--small"
          disabled={busy}
          onClick={() => {
            void handleCreateAndLink();
          }}
          type="button"
        >
          {busy ? "Creating…" : "Create & link my Profile"}
        </button>
        <a
          className="unlinked-admin-banner__link"
          href="/admin/roster?section=invitations"
          onClick={(event) => {
            if (
              event.metaKey ||
              event.ctrlKey ||
              event.shiftKey ||
              event.altKey ||
              event.button !== 0
            ) {
              return;
            }
            event.preventDefault();
            void onNavigate("/admin/roster?section=invitations");
          }}
        >
          Link existing in Roster
        </a>
      </div>
    </aside>
  );
}
