const placeholder = /^(tbd|tba|to be announced|location to be announced|to be determined)$/i;

export function buildVenueMapsUrl(venueName: string, venueAddress: string): string | null {
  const query = [venueAddress, venueName]
    .map((value) => value.trim().replace(/\s+/g, " "))
    .find((value) => value && !placeholder.test(value));
  if (!query) return null;

  // Escape parentheses so the same URL also works inside Markdown links.
  const encoded = encodeURIComponent(query).replaceAll("(", "%28").replaceAll(")", "%29");
  return `https://www.google.com/maps/search/?api=1&query=${encoded}`;
}
