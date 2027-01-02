import { useState } from "react";
import { MapPin } from "lucide-react";
import { errorMessage, toast } from "../../lib/feedback";
import { statusText, type PageToday } from "../../lib/openHours";
import { supabase } from "../../lib/supabase";
import { Section } from "../ui";

/** The two things that change most days. Each button saves straight away. */
export default function TodayCard({ restaurantId, today, fixed, onChange }: {
  restaurantId: string;
  today: PageToday;
  /** The saved place has no end date. */
  fixed: boolean;
  onChange: () => Promise<unknown> | void;
}) {
  const [place, setPlace] = useState(today.place ?? "");
  const [onlyToday, setOnlyToday] = useState(today.place ? !fixed : true);
  const [busy, setBusy] = useState(false);
  const status = statusText(today);

  async function save(args: { p_closed?: boolean; p_place?: string; p_only_today?: boolean }, done: string) {
    setBusy(true);
    const { error } = await supabase.rpc("set_page_today", { p_restaurant_id: restaurantId, ...args });
    if (error) toast(errorMessage(error), true);
    else {
      toast(done);
      await onChange();
    }
    setBusy(false);
  }

  return (
    <Section
      title="Today"
      hint={today.open ? `Guests see you as open${status ? ` ${status.detail}` : ""}.` : `Closed. Guests can look but not order.${status?.detail ? ` ${status.detail}.` : ""}`}
      actions={
        today.paused ? (
          <button type="button" className="btn-go min-h-11" disabled={busy} onClick={() => void save({ p_closed: false }, "Open again")}>
            Open again
          </button>
        ) : today.open ? (
          <button type="button" className="btn-secondary min-h-11" disabled={busy} onClick={() => void save({ p_closed: true }, "Closed for today. You open again tomorrow.")}>
            Close for today
          </button>
        ) : null
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save({ p_place: place, p_only_today: onlyToday }, place.trim() ? "Your spot is on the page" : "Spot removed");
        }}
      >
        <label className="label" htmlFor="page-place">Where are you?</label>
        <div className="flex flex-wrap gap-2">
          <div className="relative min-w-0 flex-1 basis-56">
            <MapPin size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-smoke" aria-hidden />
            <input id="page-place" className="input min-h-11 pl-10" maxLength={160} placeholder="5th & Main, by the library" value={place} onChange={(e) => setPlace(e.target.value)} />
          </div>
          <button type="submit" className="btn-dark min-h-11" disabled={busy}>Update spot</button>
        </div>
        <label className="mt-3 flex min-h-11 w-fit cursor-pointer items-center gap-2.5 text-sm">
          <input type="checkbox" className="size-4 accent-brand" checked={onlyToday} onChange={(e) => setOnlyToday(e.target.checked)} />
          Only for today. It comes off the page overnight.
        </label>
      </form>
    </Section>
  );
}
