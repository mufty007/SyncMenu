import { useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { textOn } from "../../lib/color";
import { supabase } from "../../lib/supabase";
import { browserTimezone, formatDay, todayIn } from "../../lib/timezone";

/** Closed until a guest asks for it, so the menu stays the main thing on the page. */
export default function BookingForm({ restaurantId, timezone, accent, open, onOpen }: {
  restaurantId: string;
  timezone?: string | null;
  accent: string;
  open: boolean;
  onOpen: (open: boolean) => void;
}) {
  const [f, setF] = useState({ name: "", phone: "", email: "", date: "", time: "", place: "", count: "", notes: "" });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const today = todayIn(timezone || browserTimezone());
  const field = (key: keyof typeof f) => ({
    value: f[key],
    onChange: (e: { target: { value: string } }) => setF((v) => ({ ...v, [key]: e.target.value })),
  });
  const box = "input mt-1.5 min-h-12 text-base";

  async function send() {
    setError(null);
    if (f.phone.replace(/\D/g, "").length < 7) return setError("Enter a phone number they can reach you on.");
    setBusy(true);
    const { data, error: err } = await supabase.rpc("submit_booking_request", {
      p_restaurant_id: restaurantId,
      p_guest_name: f.name,
      p_guest_phone: f.phone,
      p_event_date: f.date,
      p_place: f.place,
      p_guest_count: Number(f.count),
      p_notes: f.notes,
      p_event_time: f.time || null,
      p_guest_email: f.email.trim() || null,
    });
    setBusy(false);
    if (err) return setError(err.message);
    setDone(true);
    // The request is saved either way. This only lets the owner know sooner.
    void supabase.functions.invoke("booking-email", { body: { booking_id: (data as { id: string }).id, kind: "request" } }).catch(() => {});
  }

  return (
    <section id="book" className="mx-5 mt-10 scroll-mt-6 overflow-hidden rounded-[1.75rem] bg-white text-ink ring-1 ring-ink/10">
      <h2>
        <button type="button" aria-expanded={open} className="flex min-h-16 w-full items-center gap-3 px-5 py-4 text-left" onClick={() => onOpen(!open)}>
          <span className="flex-1">
            <span className="block text-lg font-semibold tracking-[-0.02em]">Book us for an event</span>
            <span className="block text-sm text-smoke">Birthdays, offices, weddings</span>
          </span>
          <ChevronDown size={20} className={`shrink-0 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
        </button>
      </h2>
      {open && done && (
        <div className="px-5 pb-6" role="status">
          <p className="flex items-center gap-2 font-semibold text-[#0f7a4a]">
            <Check size={19} strokeWidth={2.5} aria-hidden /> Request sent
          </p>
          <p className="mt-1.5 text-sm text-smoke">
            {formatDay(f.date)} at {f.place}. {f.email.trim() ? `They'll reply to ${f.email.trim()} or call you.` : `They'll call or text ${f.phone}.`}
          </p>
        </div>
      )}
      {open && !done && (
        <form
          className="grid grid-cols-2 gap-x-3 gap-y-4 px-5 pb-5 text-sm font-medium"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <label>
            Date
            <input className={box} required type="date" min={today} {...field("date")} />
          </label>
          <label>
            Start time
            <input className={box} type="time" {...field("time")} />
          </label>
          <label className="col-span-2">
            Where
            <input className={box} required maxLength={200} autoComplete="street-address" placeholder="Address or venue" {...field("place")} />
          </label>
          <label>
            Guests
            <input className={box} required type="number" inputMode="numeric" min={1} max={500} placeholder="40" {...field("count")} />
          </label>
          <label>
            Your name
            <input className={box} required maxLength={80} autoComplete="name" {...field("name")} />
          </label>
          <label className="col-span-2">
            Phone
            <input className={box} required type="tel" maxLength={30} autoComplete="tel" {...field("phone")} />
          </label>
          <label className="col-span-2">
            Email <span className="font-normal text-smoke">(optional, for their reply)</span>
            <input className={box} type="email" maxLength={120} autoComplete="email" {...field("email")} />
          </label>
          <label className="col-span-2">
            Anything else <span className="font-normal text-smoke">(optional)</span>
            <textarea className={`${box} min-h-20`} maxLength={500} {...field("notes")} />
          </label>
          {error && <p role="alert" className="col-span-2 text-alert">{error}</p>}
          <button type="submit" disabled={busy} className="col-span-2 min-h-13 rounded-full text-base font-semibold transition-transform active:scale-[0.98] disabled:opacity-60" style={{ background: accent, color: textOn(accent) }}>
            {busy ? "Sending…" : "Ask for this date"}
          </button>
        </form>
      )}
    </section>
  );
}
