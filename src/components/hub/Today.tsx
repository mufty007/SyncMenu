import { ChevronDown, Clock, MapPin, Navigation } from "lucide-react";
import { DAYS, directionsUrl, statusText, wallClock, type PageToday } from "../../lib/openHours";
import { todayIn } from "../../lib/timezone";

/** Where the restaurant is today and whether it is open. Nothing shows until the owner sets one. */
export default function Today({ today, dark = false, big = false, frame = "", preview = false }: { today?: PageToday; dark?: boolean; big?: boolean; frame?: string; preview?: boolean }) {
  const status = today && statusText(today);
  if (!today || (!status && !today.place)) return null;
  const Go = preview ? "span" : "a";
  const soft = dark ? "text-white/70" : "text-smoke";
  return (
    <section aria-label="Today" className={`rounded-3xl p-5 text-left ${dark ? "bg-white/12 text-white backdrop-blur-md" : "bg-white text-ink shadow-[0_18px_40px_-24px_rgba(31,41,51,0.45)]"} ${frame}`}>
      {today.place && (
        <div className={big ? "" : "flex items-center gap-4"}>
          <div className="min-w-0 flex-1">
            <p className={`text-sm ${soft}`}>Where we are</p>
            <p className={`mt-0.5 flex items-start gap-2 text-balance font-semibold leading-snug ${big ? "text-2xl tracking-[-0.03em]" : "text-base"}`}>
              {!big && <MapPin size={18} className="mt-0.5 shrink-0" aria-hidden />}
              <span className="min-w-0 break-words">{today.place}</span>
            </p>
          </div>
          <Go
            {...(preview ? {} : { href: directionsUrl(today.place), target: "_blank", rel: "noreferrer" })}
            className={`inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold transition-transform active:scale-95 ${
              dark ? "bg-white text-ink" : "bg-ink text-white"
            } ${big ? "mt-4 w-full" : ""}`}
          >
            <Navigation size={15} aria-hidden /> Directions
          </Go>
        </div>
      )}
      {status && (
        <div className={today.place ? `mt-4 border-t pt-3 ${dark ? "border-white/15" : "border-mist"}` : ""}>
          {today.hours && today.scheduled && !preview ? (
            <details className="group">
              <summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 text-sm [&::-webkit-details-marker]:hidden">
                <Status open={today.open} dark={dark} {...status} />
                <span className={`ml-auto flex shrink-0 items-center gap-1 ${soft}`}>
                  Hours <ChevronDown size={16} className="transition-transform group-open:rotate-180" aria-hidden />
                </span>
              </summary>
              <Week today={today} soft={soft} />
            </details>
          ) : (
            <p className="flex min-h-9 items-center gap-2 text-sm">
              <Status open={today.open} dark={dark} {...status} />
            </p>
          )}
        </div>
      )}
    </section>
  );
}

function Status({ open, dark, label, detail }: { open: boolean; dark: boolean; label: string; detail: string }) {
  const tone = open ? (dark ? "text-[#6ee7ad]" : "text-[#0f7a4a]") : dark ? "text-[#ffb4b6]" : "text-[#b4232a]";
  return (
    <span className="flex min-w-0 items-center gap-2">
      <Clock size={17} className={`shrink-0 ${tone}`} aria-hidden />
      <span>
        <span className={`font-semibold ${tone}`}>{label}</span>
        {detail && ` ${open ? "" : "· "}${detail}`}
      </span>
    </span>
  );
}

function Week({ today, soft }: { today: PageToday; soft: string }) {
  const now = new Date(`${todayIn(today.timezone || "UTC")}T00:00:00Z`).getUTCDay();
  return (
    <dl className="mt-2 space-y-1.5 pb-1 text-sm">
      {[1, 2, 3, 4, 5, 6, 0].map((day) => {
        const windows = today.hours?.[day] ?? [];
        return (
          <div key={day} className={`flex justify-between gap-4 ${day === now ? "font-semibold" : soft}`}>
            <dt>{DAYS[day]}</dt>
            <dd className="text-right tabular-nums">
              {windows.length === 0
                ? "Closed"
                : windows.map(([from, to]) => (from === to ? "24 hours" : `${wallClock(from)} to ${wallClock(to)}`)).join(", ")}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
