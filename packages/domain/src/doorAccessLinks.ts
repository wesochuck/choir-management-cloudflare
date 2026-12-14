const doorAccessPath = /^\/door\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/u;
const maximumDoorAccessSlugLength = 48;

export const DOOR_ACCESS_EXPIRY_AFTER_START_SECONDS = 24 * 60 * 60;

export const doorAccessCodePattern = /^[A-Za-z0-9_-]{21}[AQgw]$/u;

export function doorAccessSlug(title: string): string {
  return (
    title
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, "-")
      .replace(/^-+/u, "")
      .slice(0, maximumDoorAccessSlugLength)
      .replace(/-+$/u, "") || "performance"
  );
}

export function doorAccessPathSlug(pathname: string): string | null {
  const slug = doorAccessPath.exec(pathname)?.[1];
  return slug && slug.length <= maximumDoorAccessSlugLength ? slug : null;
}

export function isDoorAccessPath(pathname: string): boolean {
  return doorAccessPathSlug(pathname) !== null;
}

export function doorAccessExpiresAtSeconds(eventStartsAt: string): number {
  const startMs = Date.parse(eventStartsAt);
  if (!Number.isFinite(startMs)) {
    throw new RangeError("Performance start time must be a valid ISO timestamp.");
  }
  return Math.floor(startMs / 1_000) + DOOR_ACCESS_EXPIRY_AFTER_START_SECONDS;
}
