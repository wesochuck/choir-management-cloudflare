import type { PublicWebsiteSettingsRequest } from "@choir/contracts";
import { useState } from "react";
import type { HomepageSchedule } from "./useHomepageSchedule";
export type { HomepageSchedule } from "./useHomepageSchedule";
import type { HomeSchedule } from "../../public/WebsiteFeature";

type Home = NonNullable<PublicWebsiteSettingsRequest["homepage"]>;
const defaults: Home = { layout: "overlay", featuredId: null, teaser: "" };

function upcomingOptions(payload: HomeSchedule | undefined, now: number) {
  return (payload?.performances ?? [])
    .filter((event) => Date.parse(event.startsAt) > now)
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
}
function PerformancePicker({ schedule, busy, value, onChange }: OptionsProps) {
  const { payload, status, load } = schedule;
  const [now] = useState(Date.now);
  const home = value ?? defaults;
  const options = upcomingOptions(payload, now);
  const missing = home.featuredId && !options.some((event) => event.id === home.featuredId);
  const format = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: payload?.timezone,
  });
  return (
    <div className="field">
      <label htmlFor="website-feature">Featured performance</label>
      <select
        id="website-feature"
        value={home.featuredId ?? ""}
        disabled={busy || status === "loading"}
        onChange={(e) => {
          onChange({ ...home, featuredId: e.target.value || null });
        }}
      >
        <option value="">No featured performance</option>
        {missing && (
          <option value={home.featuredId ?? ""} disabled>
            {status === "ready" ? "No longer upcoming or public" : "Saved performance"}
          </option>
        )}
        {options.map((event) => (
          <option key={event.id} value={event.id}>
            {event.title} · {format.format(Date.parse(event.startsAt))}
          </option>
        ))}
      </select>
      <button
        className="button button--secondary button--sm"
        type="button"
        disabled={busy || status === "loading"}
        onClick={load}
      >
        {status === "ready" ? "Refresh public performances" : "Load public performances"}
      </button>
      <p className="field-help" role="status">
        {status === "error"
          ? "Could not load the schedule. Retry before changing the selection."
          : status === "ready" && !options.length
            ? "No upcoming performances are published."
            : "Choose a published performance. The feature ends at showtime."}
      </p>
    </div>
  );
}
interface OptionsProps {
  readonly schedule: HomepageSchedule;
  readonly busy: boolean;
  readonly value: Home | undefined;
  readonly onChange: (home: Home) => void;
}
export function HomepageOptions(props: OptionsProps) {
  const { busy, value = defaults, onChange } = props;
  return (
    <>
      <div className="field">
        <label htmlFor="website-layout">Hero layout</label>
        <select
          id="website-layout"
          disabled={busy}
          value={value.layout}
          onChange={(e) => {
            onChange({
              ...value,
              layout: e.target.value === "photo-below" ? "photo-below" : "overlay",
            });
          }}
        >
          <option value="overlay">Text over photo</option>
          <option value="photo-below">Photo below text</option>
        </select>
        <p className="field-help">
          Photo below text shows the whole image and adds performance and optional audition links.
        </p>
      </div>
      <PerformancePicker {...props} />
      <div className="field">
        <label htmlFor="website-teaser">Between-shows message</label>
        <textarea
          id="website-teaser"
          disabled={busy}
          rows={3}
          maxLength={240}
          value={value.teaser}
          onChange={(e) => {
            onChange({ ...value, teaser: e.target.value });
          }}
        />
        <p className="field-help">
          Optional. Shown when there is no active feature. Leave blank to hide it.
        </p>
      </div>
    </>
  );
}
