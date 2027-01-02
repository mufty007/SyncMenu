export const browserTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

/** Every zone the browser knows, plus the ones given in case it doesn't list them. */
export function timezones(...extra: (string | null | undefined)[]): string[] {
  const list = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.("timeZone") ?? [];
  return [...new Set([...list, "UTC", ...extra.filter((z): z is string => !!z)])].sort();
}

export const timezoneLabel = (zone: string) => zone.replace(/_/g, " ");

/** Today's date at the restaurant, as YYYY-MM-DD. */
export function todayIn(zone: string, at = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Dates with no time are written the same wherever the page is opened. */
export const formatDay = (day: string, options: Intl.DateTimeFormatOptions = { dateStyle: "medium" }) =>
  new Date(`${day.slice(0, 10)}T00:00:00Z`).toLocaleDateString([], { ...options, timeZone: "UTC" });
