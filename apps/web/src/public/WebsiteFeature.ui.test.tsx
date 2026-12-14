import { publicWebsiteSettingsRequestSchema } from "@choir/contracts";
import { futureIsoDate, pastIsoDate } from "@choir/testkit";
import { render, screen, act } from "@testing-library/react";
import { expect, it, vi, afterEach } from "vitest";
import { getPublicCommerceProjection } from "../api";
import { WebsiteFeature, type HomeSchedule } from "./WebsiteFeature";
vi.mock("../api", () => ({ getPublicCommerceProjection: vi.fn() }));
const id = "13c5916f-5481-4a84-850f-983aa48b9c45";
const settings = publicWebsiteSettingsRequestSchema.parse({
  enabledNavigation: ["tickets"],
  homepage: { layout: "overlay", featuredId: id, teaser: "Watch for updates" },
});
const show = {
  id,
  advancePriceCents: 1000,
  dayOfPriceCents: 1200,
  doorsOpenTime: "",
  graphicFileId: null,
  location: "",
  venueAddress: "",
  venueName: "Recital Hall",
  publicDetails: "",
  title: "Winter show",
  isTicketingEnabled: true,
  startsAt: futureIsoDate({ days: 3 }),
  ticketCapacity: null,
  ticketSlug: "winter-show",
};
function schedule(changes: Partial<HomeSchedule["performances"][number]> = {}): HomeSchedule {
  return { performances: [{ ...show, ...changes }], timezone: "America/New_York" };
}
afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
});
it.each([
  [{}, "Get tickets"],
  [{ ticketCapacity: 30 }, "Check availability"],
  [{ ticketSalesOpenAt: futureIsoDate({ days: 1 }) }, "See performances"],
  [{ isTicketingEnabled: false }, "See performances"],
  [{ id: "different" }, "See performances"],
] as const)("only links to a verified live sale %j", async (changes, label) => {
  vi.mocked(getPublicCommerceProjection).mockResolvedValue({
    organizationId: "org-alpha",
    generatedAt: new Date().toISOString(),
    version: 1,
    payload: {
      ...schedule(changes),
      settings,
      organizationName: "Choir",
      mediaFileIds: [],
      ticketBundles: [],
    },
  });
  await act(async () => {
    render(<WebsiteFeature settings={settings} schedule={schedule()} />);
    await Promise.resolve();
  });
  expect(screen.getByRole("link", { name: label })).toHaveAttribute(
    "href",
    label === "See performances" ? "/performances" : "/tickets/winter-show",
  );
  expect(screen.getByText("Recital Hall")).toBeVisible();
});
it("expires at showtime without a reload and never makes a preview interactive", () => {
  vi.useFakeTimers();
  const startsAt = new Date(Date.now() + 5000).toISOString();
  render(<WebsiteFeature settings={settings} schedule={schedule({ startsAt })} preview />);
  expect(screen.getByText("Winter show")).toBeVisible();
  expect(screen.queryByRole("link")).toBeNull();
  act(() => {
    vi.advanceTimersByTime(5001);
  });
  expect(screen.getByText("Watch for updates")).toBeVisible();
  expect(screen.queryByText("Winter show")).toBeNull();
  expect(getPublicCommerceProjection).not.toHaveBeenCalled();
});
it("does not promote removed, past or disabled shows", () => {
  const { rerender } = render(
    <WebsiteFeature settings={settings} schedule={schedule({ id: "other" })} />,
  );
  expect(screen.getByText("Watch for updates")).toBeVisible();
  rerender(
    <WebsiteFeature
      settings={settings}
      schedule={schedule({ startsAt: pastIsoDate({ days: 1 }), isTicketingEnabled: false })}
    />,
  );
  expect(screen.getByText("Watch for updates")).toBeVisible();
  rerender(
    <WebsiteFeature settings={{ ...settings, enabledNavigation: [] }} schedule={schedule()} />,
  );
  expect(screen.getByRole("link")).toHaveAttribute("href", "/performances");
  expect(getPublicCommerceProjection).not.toHaveBeenCalled();
});

it("renders legacy callout links safely and keeps event actions independent", () => {
  const home = {
    ...settings.homepage,
    teaser:
      "Consider making a [donation](https://lmc.musicsite.org/donate) or [joining](https://lmc.musicsite.org/auditions) the chorus. [Bad](javascript:alert) <script>bad</script>",
  };
  const legacy = publicWebsiteSettingsRequestSchema.parse({ homepage: home });
  const { rerender, container } = render(<WebsiteFeature settings={legacy} schedule={undefined} />);
  expect(screen.getByRole("heading", { name: "Coming up" })).toBeVisible();
  expect(screen.getByRole("link", { name: "See performances" })).toHaveAttribute(
    "href",
    "/performances",
  );
  expect(screen.getByRole("link", { name: "donation" })).toHaveAttribute(
    "href",
    "https://lmc.musicsite.org/donate",
  );
  expect(screen.getByRole("link", { name: "joining" })).toHaveAttribute(
    "href",
    "https://lmc.musicsite.org/auditions",
  );
  expect(screen.queryByRole("link", { name: "Bad" })).toBeNull();
  expect(container.querySelector("script")).toBeNull();
  const custom = publicWebsiteSettingsRequestSchema.parse({
    homepage: {
      ...home,
      heading: "Our community",
      button: { href: "/donate", label: "Support us" },
    },
  });
  rerender(<WebsiteFeature settings={custom} schedule={undefined} />);
  expect(screen.getByRole("heading", { name: "Our community" })).toBeVisible();
  expect(screen.getByRole("link", { name: "Support us" })).toHaveAttribute("href", "/donate");
  rerender(<WebsiteFeature settings={custom} schedule={schedule()} />);
  expect(screen.getByRole("link", { name: "See performances" })).toHaveAttribute(
    "href",
    "/performances",
  );
  expect(screen.queryByText("Support us")).toBeNull();
  const hidden = publicWebsiteSettingsRequestSchema.parse({ homepage: { ...home, button: null } });
  rerender(<WebsiteFeature settings={hidden} schedule={undefined} />);
  expect(screen.queryByRole("link", { name: "See performances" })).toBeNull();
  expect(screen.getAllByRole("link")).toHaveLength(2);
});
