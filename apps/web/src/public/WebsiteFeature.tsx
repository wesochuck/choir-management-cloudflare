import type {
  PublishedOrganizationProjection,
  PublicWebsiteSettingsRequest,
} from "@choir/contracts";
import { ticketSalesPath } from "@choir/domain";
import { useState, useEffect } from "react";
import { getPublicCommerceProjection } from "../api";
import { getEventVenueDetails } from "./venueDetails";

export type HomeSchedule = Pick<
  PublishedOrganizationProjection["payload"],
  "performances" | "timezone"
>;
type Performance = HomeSchedule["performances"][number];
interface Props {
  readonly settings: PublicWebsiteSettingsRequest;
  readonly schedule: HomeSchedule | undefined;
  readonly preview?: boolean;
}

function useLivePerformance(id: string | undefined) {
  const [live, setLive] = useState<Performance>();
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    void getPublicCommerceProjection(controller.signal)
      .then(({ payload }) => {
        if (!controller.signal.aborted)
          setLive(payload.performances.find((item) => item.id === id));
      })
      .catch(() => {
        if (!controller.signal.aborted) setLive(undefined);
      });
    return () => controller.abort();
  }, [id]);
  return live?.id === id ? live : undefined;
}

function actionFor(event: Performance | undefined, now: number) {
  const fallback = { href: "/performances", label: "See performances" };
  if (!event?.isTicketingEnabled || Date.parse(event.startsAt) <= now) return fallback;
  if (event.ticketSalesOpenAt && Date.parse(event.ticketSalesOpenAt) > now) return fallback;
  // A capacity limit isn't a live count of remaining seats.
  return {
    href: ticketSalesPath(event),
    label: event.ticketCapacity === null ? "Get tickets" : "Check availability",
  };
}
function Showtime({ event, timezone }: { readonly event: Performance; readonly timezone: string }) {
  const venue = getEventVenueDetails(event);
  const format = new Intl.DateTimeFormat(undefined, {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: timezone,
  });
  return (
    <div>
      <h2>{event.title}</h2>
      <p>
        <time dateTime={event.startsAt}>{format.format(Date.parse(event.startsAt))}</time>
      </p>
      {venue.displayName || venue.venueAddress ? (
        <p>{venue.displayName || venue.venueAddress}</p>
      ) : null}
    </div>
  );
}
function useFeatureTime(event: Performance | undefined) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!event) return;
    const refresh = () => setNow(Date.now());
    const boundaries = [
      Date.parse(event.startsAt),
      Date.parse(event.ticketSalesOpenAt ?? ""),
    ].filter((time) => time > now);
    const timer = boundaries.length
      ? window.setTimeout(
          refresh,
          Math.min(2_000_000_000, Math.max(1, Math.min(...boundaries) - Date.now())),
        )
      : undefined;
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [event, now]);
  return now;
}
export function WebsiteFeature({ settings, schedule, preview = false }: Props) {
  const home = settings.homepage;
  const event = schedule?.performances.find((item) => item.id === home?.featuredId);
  const ticketed = event?.isTicketingEnabled && settings.enabledNavigation.includes("tickets");
  const live = useLivePerformance(!preview && ticketed ? event.id : undefined);
  const now = useFeatureTime(live ?? event);
  const active = event && Date.parse(event.startsAt) > now;
  const action = actionFor(active && ticketed ? (preview ? event : live) : undefined, now);
  if (!active && !home?.teaser.trim()) return null;
  return (
    <section className="public-section homepage-feature">
      {active && schedule ? (
        <Showtime event={event} timezone={schedule.timezone} />
      ) : (
        <div>
          <h2>Coming up</h2>
          <p>{home?.teaser}</p>
        </div>
      )}
      {preview ? (
        <span className="button button--primary">{action.label}</span>
      ) : (
        <a className="button button--primary" href={action.href}>
          {action.label}
        </a>
      )}
    </section>
  );
}
