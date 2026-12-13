export function exportTimeParts(date: Date, timezone: string) {
  if (!Number.isFinite(date.getTime())) throw new RangeError("Invalid export date");
  if (!timezone) throw new RangeError("An Organization timezone is required.");
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
    timeZoneName: "short",
  }).formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes) => {
    const value = parts.find((part) => part.type === type)?.value;
    if (!value) throw new RangeError("Missing export date field");
    return value;
  };
  return {
    year: read("year"),
    month: read("month"),
    day: read("day"),
    hour: read("hour"),
    minute: read("minute"),
    second: read("second"),
    period: read("dayPeriod"),
    zone: read("timeZoneName"),
  };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** CSV callers provide the Organization timezone. Other downloads retain their UTC convention. */
export function timestampedExportFilename(
  filename: string,
  exportedAt: Date,
  timezone = "UTC",
): string {
  const t = exportTimeParts(exportedAt, timezone);
  const month = MONTHS[Number(t.month) - 1];
  if (!month) throw new RangeError("Invalid export month");
  const zone = t.zone.replace(/[^a-zA-Z0-9+-]/g, "");
  const stamp = `${t.year}-${month}-${t.day}_${t.hour}-${t.minute}-${t.second}-${t.period}-${zone}`;
  const extensionIndex = filename.lastIndexOf(".");
  const extension = extensionIndex > 0 ? filename.slice(extensionIndex) : "";
  const stem = extensionIndex > 0 ? filename.slice(0, extensionIndex) : filename;
  const suffix = `_${stamp}${extension}`;
  return `${stem.slice(0, Math.max(0, 255 - suffix.length))}${suffix}`;
}
