import type { PublicWebsiteSettingsRequest } from "@choir/contracts";

type Home = NonNullable<PublicWebsiteSettingsRequest["homepage"]>;
export const defaultCalloutHeading = "Coming up";
export const defaultCalloutButton = { href: "/performances", label: "See performances" };

// Omitted on legacy sites; an explicit null means the editor turned the button off.
export function calloutButton(home: Home | undefined) {
  return home?.button === undefined ? defaultCalloutButton : home.button;
}

export function calloutHeading(home: Home | undefined) {
  const heading = home?.heading?.trim();
  if (!heading) return defaultCalloutHeading;
  return heading;
}
