import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Printer } from "lucide-react";
import PrintOnly from "../PrintOnly";
import { Notice, Pill, Section, Skeletons } from "../ui";
import { errorMessage, toast } from "../../lib/feedback";
import { formatPrice } from "../../lib/format";
import { useLive } from "../../lib/live";
import { supabase } from "../../lib/supabase";
import { formatDay } from "../../lib/timezone";
import type { Restaurant } from "../../lib/types";

interface Count {
  id: string;
  opening: number;
  cash_paid: number;
  cash_refunded: number;
  expected: number;
  counted: number;
  difference: number;
  note: string;
  counted_by: string | null;
  created_at: string;
}
interface CashDay {
  day: string;
  cash_paid: number;
  cash_refunded: number;
  last_opening: number | null;
  counts: Count[];
}

const amount = (text: string) => {
  const n = Number(text.trim().replace(",", "."));
  return text.trim() && Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
};
const cents = (n: number) => Math.round(n * 100);

export default function CashCount({ restaurant, today }: { restaurant: Restaurant; today: string }) {
  const [day, setDay] = useState(today);
  const [data, setData] = useState<CashDay | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState("");
  const [counted, setCounted] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const money = (n: number) => formatPrice(Number(n), restaurant.currency);

  const seq = useRef(0);
  const load = useCallback(async () => {
    const mine = ++seq.current;
    const { data: d, error: err } = await supabase.rpc("get_cash_day", { p_restaurant_id: restaurant.id, p_day: day });
    if (mine !== seq.current) return;
    setError(err ? errorMessage(err) : null);
    if (d) setData(d as CashDay);
  }, [restaurant.id, day]);
  useLive(restaurant.id, load, 60_000);

  // A new day starts a new count, with the usual opening cash filled in.
  const shown = data?.day === day ? data : null;
  const ready = !!shown;
  useEffect(() => {
    setCounted("");
    setNote("");
    setOpening(shown?.last_opening == null ? "" : Number(shown.last_opening).toFixed(2));
  }, [day, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = amount(opening);
  const have = amount(counted);
  const expected = shown && start !== null ? start + Number(shown.cash_paid) - Number(shown.cash_refunded) : null;
  const latest = shown?.counts[0];
  const moved =
    latest && shown &&
    (cents(latest.cash_paid) !== cents(shown.cash_paid) || cents(latest.cash_refunded) !== cents(shown.cash_refunded));

  async function save(e: FormEvent) {
    e.preventDefault();
    if (start === null || have === null || busy) return;
    setBusy(true);
    seq.current++; // A refresh already on its way would show the day without this count.
    try {
      const { data: d, error: err } = await supabase.rpc("save_cash_count", {
        p_restaurant_id: restaurant.id, p_day: day, p_opening: start, p_counted: have, p_note: note,
      });
      if (err) throw err;
      setData(d as CashDay);
      setCounted("");
      setNote("");
      toast("Cash count saved.");
    } catch (err) {
      toast(`That wasn't saved. ${errorMessage(err)}`, true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <Section
        title="Count the cash"
        hint="Count the drawer at the end of the day and compare it with what should be there."
        actions={
          <input
            type="date"
            aria-label="Day to count"
            className="input w-auto"
            value={day}
            max={today}
            onChange={(e) => e.target.value && e.target.value <= today && setDay(e.target.value)}
          />
        }
      >
        {error && <Notice tone="red" className="mb-4">{error}</Notice>}
        {!shown && !error && <Skeletons count={1} className="h-56" />}
        {shown && (
          <form onSubmit={save} className="space-y-4">
            <div>
              <label className="label" htmlFor="cash-opening">Cash in the drawer at the start</label>
              <input id="cash-opening" className="input" inputMode="decimal" placeholder="0.00" value={opening} onChange={(e) => setOpening(e.target.value)} />
            </div>
            <div className="space-y-1.5 text-sm">
              <Line label="Cash payments" value={`+ ${money(shown.cash_paid)}`} />
              <Line label="Cash refunds" value={`− ${money(shown.cash_refunded)}`} />
              <Line label="Should be in the drawer" value={expected === null ? "—" : money(expected)} strong />
            </div>
            <div>
              <label className="label" htmlFor="cash-counted">Cash you counted</label>
              <input id="cash-counted" className="input" inputMode="decimal" placeholder="0.00" value={counted} onChange={(e) => setCounted(e.target.value)} />
            </div>
            {expected !== null && have !== null && (
              <p role="status" className="text-sm font-medium"><Difference value={have - expected} money={money} /></p>
            )}
            <div>
              <label className="label" htmlFor="cash-note">Note (optional)</label>
              <input id="cash-note" className="input" maxLength={200} placeholder="e.g. Paid the window cleaner from the drawer" value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
            <button type="submit" className="btn-primary" disabled={busy || start === null || have === null}>
              {busy ? "Saving…" : latest ? "Save a new count" : "Save count"}
            </button>
          </form>
        )}
      </Section>

      <Section
        title={`Counts for ${formatDay(day)}`}
        hint="Counting again keeps the earlier counts."
        actions={
          latest && (
            <button className="btn-secondary" onClick={() => window.print()}>
              <Printer size={15} /> Print
            </button>
          )
        }
      >
        {moved && (
          <Notice tone="amber" className="mb-4">Cash was taken or refunded after the last count. Count again to include it.</Notice>
        )}
        {shown && !latest && <p className="text-sm text-smoke">Not counted yet.</p>}
        <ul className="divide-y divide-mist">
          {shown?.counts.map((c) => (
            <li key={c.id} className="py-3 text-sm first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">{money(c.counted)} counted</span>
                <Difference value={c.difference} money={money} />
              </div>
              <p className="mt-1 text-xs text-smoke">
                {money(c.expected)} expected · {when(c.created_at, restaurant.timezone)}
                {c.counted_by && ` · ${c.counted_by}`}
              </p>
              {c.note && <p className="mt-1">{c.note}</p>}
            </li>
          ))}
        </ul>
      </Section>

      {latest && (
        <PrintOnly>
          <div className="mx-auto max-w-xs bg-white p-4 font-mono text-sm text-black">
            <p className="text-center font-bold">{restaurant.name}</p>
            <p className="text-center">Cash count</p>
            <p className="text-center">{formatDay(day)}</p>
            <hr className="my-3 border-dashed border-black" />
            <Line label="Opening cash" value={money(latest.opening)} />
            <Line label="Cash payments" value={money(latest.cash_paid)} />
            <Line label="Cash refunds" value={`-${money(latest.cash_refunded)}`} />
            <Line label="Expected" value={money(latest.expected)} />
            <Line label="Counted" value={money(latest.counted)} />
            <hr className="my-3 border-dashed border-black" />
            <p className="font-bold">{differenceText(latest.difference, money)}</p>
            {latest.note && <p className="mt-2">{latest.note}</p>}
            <p className="mt-3 text-xs">{when(latest.created_at, restaurant.timezone)}</p>
            {latest.counted_by && <p className="break-all text-xs">{latest.counted_by}</p>}
          </div>
        </PrintOnly>
      )}
    </div>
  );
}

const when = (iso: string, zone?: string | null) =>
  new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short", timeZone: zone ?? undefined });

function differenceText(value: number, money: (n: number) => string) {
  const c = cents(value);
  return c === 0 ? "Matches exactly" : `${money(Math.abs(c) / 100)} ${c < 0 ? "short" : "over"}`;
}

function Difference({ value, money }: { value: number; money: (n: number) => string }) {
  const c = cents(value);
  return <Pill tone={c === 0 ? "green" : c < 0 ? "red" : "amber"}>{differenceText(value, money)}</Pill>;
}

function Line({ label, value, strong }: { label: ReactNode; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 ${strong ? "font-semibold" : ""}`}>
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}
