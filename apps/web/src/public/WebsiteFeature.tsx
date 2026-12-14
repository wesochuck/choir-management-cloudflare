import type {
  PublishedOrganizationProjection,
  PublicWebsiteSettingsRequest,
} from "@choir/contracts";
import { ticketSalesPath } from "@choir/domain";
import { useState, useEffect } from "react";
import { getPublicCommerceProjection } from "../api";
import { calloutButton, calloutHeading } from "./homepageCallout";
import { PublicCopy } from "./PublicCopy";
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
    return () => {
      controller.abort();
    };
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
    const refresh = () => {
      setNow(Date.now());
    };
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
function useSpotlight({ settings, schedule, preview }: Props) {
  const event = schedule?.performances.find((item) => item.id === settings.homepage?.featuredId);
  const ticketed = event?.isTicketingEnabled && settings.enabledNavigation.includes("tickets");
  const now = useFeatureTime(event);
  const active = event && Date.parse(event.startsAt) > now;
  const sale = active && ticketed ? event : undefined;
  const live = useLivePerformance(preview ? undefined : sale?.id);
  return { event: active ? event : undefined, action: actionFor(preview ? sale : live, now) };
}
export function WebsiteFeature(props: Props) {
  const { settings, schedule, preview } = props;
  const home = settings.homepage;
  const { event, action: eventAction } = useSpotlight(props);
  const action = event ? eventAction : calloutButton(home);
  if (!event && !home?.teaser.trim()) return null;
  return (
    <section className="public-section homepage-feature">
      {event && schedule ? (
        <Showtime event={event} timezone={schedule.timezone} />
      ) : (
        <div>
          <h2>{calloutHeading(home)}</h2>
          <PublicCopy text={home?.teaser} />
        </div>
      )}
      {!action ? null : preview ? (
        <span className="button button--primary">{action.label}</span>
      ) : (
        <a className="button button--primary" href={action.href}>
          {action.label}
        </a>
      )}
    </section>
  );
}
