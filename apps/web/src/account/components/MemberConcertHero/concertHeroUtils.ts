export function formatConcertDate(isoStartsAt: string, timezone: string): string {
  const date = new Date(isoStartsAt);
  if (isNaN(date.getTime())) return isoStartsAt;
  return new Intl.DateTimeFormat("en-US", { timeZone: timezone, dateStyle: "full" }).format(date);
}
