import type { QueryClient } from "@tanstack/react-query";

import {
  organizationCalendarSettingsQueryOptions,
  organizationEventsQueryOptions,
  organizationProfilesQueryOptions,
  organizationRosterConfigurationQueryOptions,
  organizationVenuesQueryOptions,
} from "./organizationQueries";

type Prefetcher = (queryClient: QueryClient) => Promise<unknown>;

const noop = () => undefined;

const prefetchEvents: Prefetcher = (qc) => qc.query(organizationEventsQueryOptions()).catch(noop);
const prefetchVenues: Prefetcher = (qc) => qc.query(organizationVenuesQueryOptions()).catch(noop);
const prefetchCalendarSettings: Prefetcher = (qc) =>
  qc.query(organizationCalendarSettingsQueryOptions()).catch(noop);
const prefetchRosterConfiguration: Prefetcher = (qc) =>
  qc.query(organizationRosterConfigurationQueryOptions()).catch(noop);
const prefetchProfiles: Prefetcher = (qc) =>
  qc.query(organizationProfilesQueryOptions()).catch(noop);

const ROUTE_PREFETCHERS: Readonly<Record<string, readonly Prefetcher[]>> = {
  "/admin/attendance": [
    prefetchEvents,
    prefetchProfiles,
    prefetchRosterConfiguration,
    prefetchCalendarSettings,
  ],
  "/admin/communications": [
    prefetchEvents,
    prefetchVenues,
    prefetchCalendarSettings,
    prefetchRosterConfiguration,
  ],
  "/admin/events": [
    prefetchEvents,
    prefetchVenues,
    prefetchCalendarSettings,
    prefetchRosterConfiguration,
  ],
  "/admin/reports": [prefetchEvents, prefetchProfiles, prefetchRosterConfiguration],
  "/admin/roster": [prefetchProfiles, prefetchRosterConfiguration],
  "/admin/rsvp": [prefetchEvents, prefetchProfiles, prefetchRosterConfiguration],
  "/admin/seating": [prefetchEvents, prefetchVenues, prefetchProfiles, prefetchRosterConfiguration],
  "/admin/venues": [prefetchVenues],
};

export function prefetchOrganizationRoute(queryClient: QueryClient, href: string): void {
  const path = href.split("?")[0] ?? href;
  const prefetchers = ROUTE_PREFETCHERS[path];
  if (!prefetchers) return;
  for (const prefetch of prefetchers) {
    void prefetch(queryClient);
  }
}
