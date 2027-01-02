import { useEffect } from "react";
import { addDays, todayIn } from "./timezone";

/** Keys are days, 0 (Sunday) to 6. Each day has [opens, closes] pairs as HH:MM. */
export type OpenHours = Record<string, [string, string][]>;

/** What the server says about today. It decides; the page only words it. */
export interface PageToday {
  open: boolean;
  /** Closed by hand for the rest of the day. */
  paused: boolean;
  /** Opening hours are set. */
  scheduled: boolean;
  opens_at: string | null;
  closes_at: string | null;
  timezone: string | null;
  hours: OpenHours | null;
  place: string | null;
}

export const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "11 AM" rather than "11:00 AM". 24-hour clocks keep their minutes. */
const shorten = (time: string) => time.replace(/:00(?=\s?[AP]M)/i, "");

const clock = (at: string, zone: string) =>
  shorten(new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", timeZone: zone }));

export const wallClock = (time: string) => clock(`2026-01-01T${time}:00Z`, "UTC");

/** Null when there is nothing to say, because no hours are set. */
export function statusText(today: PageToday): { label: string; detail: string } | null {
  const zone = today.timezone || "UTC";
  if (today.open) {
    if (!today.scheduled) return null;
    return { label: "Open", detail: today.closes_at ? `until ${clock(today.closes_at, zone)}` : "24 hours" };
  }
  const label = today.paused ? "Closed for today" : "Closed";
  if (!today.opens_at) return { label, detail: "" };
  const day = todayIn(zone, new Date(today.opens_at));
  const now = todayIn(zone);
  const time = clock(today.opens_at, zone);
  const when =
    day === now ? `at ${time}`
    : day === addDays(now, 1) ? `tomorrow at ${time}`
    : `${DAYS[new Date(`${day}T00:00:00Z`).getUTCDay()]} at ${time}`;
  return { label, detail: `Opens ${when}` };
}

export const directionsUrl = (place: string) =>
  `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(place)}`;

/** Asks again when the restaurant opens or closes, and when a guest comes back to the page. */
export function useTurnover(today: PageToday | undefined, reload: () => unknown) {
  const next = today?.closes_at ?? today?.opens_at;
  useEffect(() => {
    const wait = next ? new Date(next).getTime() - Date.now() : NaN;
    const t = wait > 0 && wait < 86_400_000 ? setTimeout(reload, wait + 1000) : undefined;
    const back = () => document.visibilityState === "visible" && void reload();
    document.addEventListener("visibilitychange", back);
    return () => {
      clearTimeout(t);
      document.removeEventListener("visibilitychange", back);
    };
  }, [next, reload]);
}
