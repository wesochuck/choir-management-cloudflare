import { isValidTimeZone } from "@choir/domain";
import { queryOptions } from "@tanstack/react-query";

import {
  getOrganizationCalendarSettings,
  listOrganizationEvents,
  listOrganizationVenues,
} from "../../api/events";
import { listOrganizationMusic } from "../../api/music";
import {
  getOrganizationRosterConfiguration,
  listOrganizationInvitations,
} from "../../api/organization";
import { listOrganizationMemberships, listOrganizationProfiles } from "../../api/profiles";
import { queryKeys } from "../../api/queryKeys";

export const ORGANIZATION_CORE_STALE_TIME_MS = 30_000;

export function organizationEventsQueryOptions() {
  return queryOptions({
    queryFn: ({ signal }) => listOrganizationEvents(signal),
    queryKey: queryKeys.organization.events,
    staleTime: ORGANIZATION_CORE_STALE_TIME_MS,
  });
}

export function organizationVenuesQueryOptions() {
  return queryOptions({
    queryFn: ({ signal }) => listOrganizationVenues(signal),
    queryKey: queryKeys.organization.venues,
    staleTime: ORGANIZATION_CORE_STALE_TIME_MS,
  });
}

export function organizationCalendarSettingsQueryOptions() {
  return queryOptions({
    queryFn: async ({ signal }) => {
      const settings = await getOrganizationCalendarSettings(signal);
      // Reject malformed settings before they can select the device's timezone.
      if (!isValidTimeZone(settings.timezone)) throw new Error("Invalid Organization timezone.");
      return settings;
    },
    queryKey: queryKeys.organization.calendarSettings,
    staleTime: ORGANIZATION_CORE_STALE_TIME_MS,
  });
}

export function organizationRosterConfigurationQueryOptions() {
  return queryOptions({
    queryFn: ({ signal }) => getOrganizationRosterConfiguration(signal),
    queryKey: queryKeys.organization.rosterConfiguration,
    staleTime: ORGANIZATION_CORE_STALE_TIME_MS,
  });
}

export function organizationProfilesQueryOptions() {
  return queryOptions({
    queryFn: ({ signal }) => listOrganizationProfiles(signal),
    queryKey: queryKeys.organization.profiles,
    staleTime: ORGANIZATION_CORE_STALE_TIME_MS,
  });
}

export function organizationMembershipsQueryOptions() {
  return queryOptions({
    queryFn: ({ signal }) => listOrganizationMemberships(signal),
    queryKey: queryKeys.organization.memberships,
    staleTime: ORGANIZATION_CORE_STALE_TIME_MS,
  });
}

export function organizationInvitationsQueryOptions() {
  return queryOptions({
    queryFn: ({ signal }) => listOrganizationInvitations(signal),
    queryKey: queryKeys.organization.invitations,
    staleTime: ORGANIZATION_CORE_STALE_TIME_MS,
  });
}

export function organizationMusicQueryOptions() {
  return queryOptions({
    queryFn: ({ signal }) => listOrganizationMusic(signal),
    queryKey: queryKeys.organization.music,
    staleTime: ORGANIZATION_CORE_STALE_TIME_MS,
  });
}
