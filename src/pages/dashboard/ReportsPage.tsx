import { useCallback, useRef, useState, type ReactNode } from "react";
import { ChartColumn, Download } from "lucide-react";
import BarChart, { type Bar } from "../../components/reports/BarChart";
import CashCount from "../../components/reports/CashCount";
import { EmptyState, Notice, PageHeader, Section, Skeletons, Tabs } from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { downloadCsv } from "../../lib/csv";
import { errorMessage, toast } from "../../lib/feedback";
import { formatPrice } from "../../lib/format";
import { useLive } from "../../lib/live";
import { PAYMENT_LABEL } from "../../lib/payments";
import { useTabParam } from "../../lib/paging";
import { supabase } from "../../lib/supabase";
import { addDays, browserTimezone, formatDay, timezoneLabel, timezones, todayIn } from "../../lib/timezone";
import type { Restaurant } from "../../lib/types";

interface Report {
  from: string;
  to: string;
  unit: "hour" | "day" | "month";
  sales: number;
  discounts?: number;
  orders: number;
  tax: number;
  tips: number;
  paid: number;
  refunds: number;
  platform_fees?: number;
  over_time: { start: string; sales: number; orders: number }[];
  sources: { source: string; orders: number; sales: number }[];
  methods: { method: keyof typeof PAYMENT_LABEL; payments: number; paid: number; refunded: number }[];
  items: { name: string; qty: number; sales: number }[];
}

const SOURCES: Record<string, string> = { qr: "QR code", pos: "Counter" };
const RANGES = [
  { id: "today", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "week", label: "Last 7 days" },
  { id: "month", label: "Last 30 days" },
  { id: "custom", label: "Custom" },
] as const;
type RangeId = (typeof RANGES)[number]["id"];

const orders = (n: number) => `${n} order${n === 1 ? "" : "s"}`;

export default function ReportsPage() {
  const { restaurant } = useAuth();
  const [view, setView] = useTabParam(["sales", "cash"] as const);
  if (!restaurant) return null;
  const zone = restaurant.timezone;
  return (
    <div>
      <PageHeader title="Reports" subtitle="What you sold, how it was paid, and whether the cash adds up." />
      {!zone ? (
        <ChooseTimezone restaurant={restaurant} />
      ) : (
        <>
          <Tabs
            label="Report"
            tabs={[{ id: "sales", label: "Sales" }, { id: "cash", label: "Cash count" }]}
            value={view}
            onChange={setView}
          />
          <div className="mt-6">
            {view === "sales" ? (
              <Sales key={restaurant.id} restaurant={restaurant} zone={zone} />
            ) : (
              <CashCount key={restaurant.id} restaurant={restaurant} today={todayIn(zone)} />
            )}
          </div>
        </>
      )}
    </div>
  );
}

function ChooseTimezone({ restaurant }: { restaurant: Restaurant }) {
  const { refreshRestaurant } = useAuth();
  const [zone, setZone] = useState(browserTimezone);
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      const { error } = await supabase.rpc("set_restaurant_timezone", { p_restaurant_id: restaurant.id, p_timezone: zone });
      if (error) throw error;
      await refreshRestaurant();
    } catch (e) {
      toast(`That wasn't saved. ${errorMessage(e)}`, true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="max-w-xl">
      <Section title="Where is the restaurant?" hint="Reports use its time zone to know when each day starts and ends. You can change it later in Settings.">
        <label className="label" htmlFor="report-zone">Time zone</label>
        <select id="report-zone" className="input" value={zone} onChange={(e) => setZone(e.target.value)}>
          {timezones(zone).map((z) => <option key={z} value={z}>{timezoneLabel(z)}</option>)}
        </select>
        <button className="btn-primary mt-5" disabled={busy} onClick={() => void save()}>
          {busy ? "Saving…" : "Show my reports"}
        </button>
      </Section>
    </div>
  );
}

function Sales({ restaurant, zone }: { restaurant: Restaurant; zone: string }) {
  const [range, setRange] = useState<RangeId>("today");
  const [custom, setCustom] = useState(() => ({ from: addDays(todayIn(zone), -6), to: todayIn(zone) }));
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const money = (n: number) => formatPrice(Number(n), restaurant.currency);

  const seq = useRef(0);
  const load = useCallback(async () => {
    // Worked out on every load, so a page left open moves on at midnight.
    const today = todayIn(zone);
    const { from, to } = {
      today: { from: today, to: today },
      yesterday: { from: addDays(today, -1), to: addDays(today, -1) },
      week: { from: addDays(today, -6), to: today },
      month: { from: addDays(today, -29), to: today },
      custom,
    }[range];
    const mine = ++seq.current;
    setBusy(true);
    const { data, error: err } = await supabase.rpc("get_sales_report", { p_restaurant_id: restaurant.id, p_from: from, p_to: to });
    if (mine !== seq.current) return;
    setBusy(false);
    setError(err ? errorMessage(err) : null);
    if (data) setReport(data as Report);
    // Old numbers under a new range would be read as that range's.
    else setReport((r) => (r?.from === from && r.to === to ? r : null));
  }, [restaurant.id, zone, range, custom]);
  useLive(restaurant.id, load, 60_000);

  const title = report && (report.from === report.to ? formatDay(report.from) : `${formatDay(report.from)} to ${formatDay(report.to)}`);
  const empty = report && !report.orders && !Number(report.paid) && !Number(report.refunds);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Dates" className="flex flex-wrap gap-2">
          {RANGES.map((r) => (
            <button key={r.id} type="button" aria-pressed={range === r.id} className={`choice ${range === r.id ? "choice-active" : ""}`} onClick={() => setRange(r.id)}>
              {r.label}
            </button>
          ))}
        </div>
        {range === "custom" && (
          <div className="flex items-center gap-2 text-sm text-smoke">
            <input type="date" aria-label="From" className="input w-auto" value={custom.from} max={custom.to} onChange={(e) => e.target.value && setCustom({ ...custom, from: e.target.value })} />
            to
            <input type="date" aria-label="To" className="input w-auto" value={custom.to} min={custom.from} onChange={(e) => e.target.value && setCustom({ ...custom, to: e.target.value })} />
          </div>
        )}
        <button className="btn-secondary ml-auto" disabled={!report || busy} onClick={() => report && exportReport(report, restaurant)}>
          <Download size={15} /> Download CSV
        </button>
      </div>

      {error && <Notice tone="red">{error}</Notice>}
      {!report && !error && (
        <div className="space-y-6">
          <Skeletons count={1} className="h-32" />
          <Skeletons count={1} className="h-72" />
        </div>
      )}
      {report && (
        <div className={`space-y-6 transition-opacity ${busy ? "opacity-60" : ""}`} aria-busy={busy}>
          <p className="text-sm text-smoke">{title} · {timezoneLabel(zone)} time</p>
          {empty ? (
            <div className="card">
              <EmptyState icon={ChartColumn} title="No sales in this period" hint="Orders from QR codes and the counter show up here as soon as they're placed." />
            </div>
          ) : (
            <Numbers report={report} money={money} currency={restaurant.currency} />
          )}
        </div>
      )}
    </div>
  );
}

const UNIT_TITLES = { hour: "Sales by hour", day: "Sales by day", month: "Sales by month" };

function hourLabel(start: string) {
  return new Date(`${start}:00Z`).toLocaleTimeString([], { hour: "numeric", timeZone: "UTC" });
}
function periodLabel(unit: Report["unit"], start: string, short: boolean) {
  if (unit === "hour") return hourLabel(start);
  if (unit === "month") return formatDay(start, short ? { month: "short" } : { month: "long", year: "numeric" });
  return formatDay(start, short ? { month: "short", day: "numeric" } : { weekday: "short", month: "short", day: "numeric" });
}

/** For one day, only the hours from the first sale to the last. */
function openHours(r: Report) {
  if (r.unit !== "hour") return r.over_time;
  const busy = r.over_time.map((b, i) => (b.orders ? i : -1)).filter((i) => i >= 0);
  return busy.length ? r.over_time.slice(Math.max(0, busy[0] - 1), busy[busy.length - 1] + 2) : [];
}

function Numbers({ report: r, money, currency }: { report: Report; money: (n: number) => string; currency: string }) {
  const periods = openHours(r);
  const bars: Bar[] = periods.map((b) => ({
    key: b.start,
    label: periodLabel(r.unit, b.start, true),
    title: periodLabel(r.unit, b.start, false),
    value: Number(b.sales),
    detail: orders(b.orders),
  }));
  const tick = new Intl.NumberFormat(undefined, { style: "currency", currency, notation: "compact", maximumFractionDigits: 2, minimumFractionDigits: 0 });
  return (
    <>
      <div className="card grid gap-x-8 gap-y-6 p-5 sm:p-6 lg:grid-cols-[auto_1fr] lg:items-center">
        <div className="lg:border-r lg:border-mist lg:pr-8">
          <p className="text-sm text-smoke">Sales</p>
          <p className="mt-1 text-5xl font-semibold tracking-[-0.04em]">{money(r.sales)}</p>
          <p className="mt-1 text-xs text-smoke">Food and drink, before tax and tips</p>
        </div>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3 xl:grid-cols-5">
          <Stat label="Orders" value={r.orders} />
          <Stat label="Average order" value={r.orders ? money(Number(r.sales) / r.orders) : "—"} />
          <Stat label="Tax" value={money(r.tax)} />
          <Stat label="Tips" value={money(r.tips)} />
          <Stat label="Discounts" value={money(r.discounts ?? 0)} />
          <Stat label="SyncMenu fees" value={money(r.platform_fees ?? 0)} />
          <Stat label="Refunds" value={money(r.refunds)} />
        </dl>
      </div>

      {bars.length > 0 && (
        <Section title={UNIT_TITLES[r.unit]}>
          <BarChart bars={bars} label={UNIT_TITLES[r.unit]} format={money} formatTick={(n) => tick.format(n)} />
          <details className="mt-4 text-sm">
            <summary className="cursor-pointer font-medium text-smoke hover:text-ink">Show as a table</summary>
            <div className="mt-3 max-h-80 overflow-auto">
              <Table head={["Time", "Orders", "Sales"]} rows={periods.map((b) => [periodLabel(r.unit, b.start, false), b.orders, money(b.sales)])} />
            </div>
          </details>
        </Section>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Section title="Best sellers" hint={r.items.length > 10 ? "The top 10. The CSV lists more." : undefined}>
          {r.items.length ? (
            <Table head={["Item", "Sold", "Sales"]} rows={r.items.slice(0, 10).map((i) => [i.name, i.qty, money(i.sales)])} />
          ) : (
            <p className="text-sm text-smoke">Nothing sold.</p>
          )}
        </Section>
        <div className="space-y-6">
          <Section title="Payments" hint="Money taken and given back in this period, with tax and tips. An order placed one day and paid the next makes this differ from sales.">
            {r.methods.length ? (
              <Table
                head={["Type", "Taken", "Refunded"]}
                rows={[
                  ...r.methods.map((m) => [PAYMENT_LABEL[m.method] ?? m.method, money(m.paid), money(m.refunded)]),
                  [<strong key="t">Total</strong>, <strong key="p">{money(r.paid)}</strong>, <strong key="r">{money(r.refunds)}</strong>],
                ]}
              />
            ) : (
              <p className="text-sm text-smoke">No payments yet.</p>
            )}
          </Section>
          <Section title="Where orders came from">
            {r.sources.length ? (
              <Table head={["From", "Orders", "Sales"]} rows={r.sources.map((s) => [SOURCES[s.source] ?? s.source, s.orders, money(s.sales)])} />
            ) : (
              <p className="text-sm text-smoke">No orders.</p>
            )}
          </Section>
        </div>
      </div>
    </>
  );
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-smoke">{label}</dt>
      <dd className="mt-0.5 text-xl font-semibold">{value}</dd>
    </div>
  );
}

/** Name first, then two columns of numbers. */
function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <table className="w-full text-sm">
      <thead className="border-b border-mist text-left text-xs text-smoke">
        <tr>{head.map((h, i) => <th key={h} className={`pb-2 font-medium ${i ? "pl-4 text-right" : ""}`}>{h}</th>)}</tr>
      </thead>
      <tbody>
        {rows.map((r, n) => (
          <tr key={n} className="border-b border-mist last:border-0">
            {r.map((c, i) => <td key={i} className={`py-2.5 ${i ? "whitespace-nowrap pl-4 text-right tabular-nums" : "break-words"}`}>{c}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function exportReport(r: Report, restaurant: Restaurant) {
  const n = (v: number) => Number(Number(v).toFixed(2));
  downloadCsv(`sales-${r.from}${r.to === r.from ? "" : `-to-${r.to}`}.csv`, [
    ["Section", "Name", "Count", `Amount (${restaurant.currency})`, `Refunded (${restaurant.currency})`],
    ["Summary", "Sales before tax and tips", r.orders, n(r.sales), null],
    ["Summary", "Discounts", null, n(r.discounts ?? 0), null],
    ["Summary", "SyncMenu fees", null, n(r.platform_fees ?? 0), null],
    ["Summary", "Tax", null, n(r.tax), null],
    ["Summary", "Tips", null, n(r.tips), null],
    ["Summary", "Payments", null, n(r.paid), n(r.refunds)],
    ...r.over_time.map((b) => [UNIT_TITLES[r.unit], r.unit === "hour" ? b.start.replace("T", " ") : r.unit === "month" ? b.start.slice(0, 7) : b.start.slice(0, 10), b.orders, n(b.sales), null]),
    ...r.methods.map((m) => ["Payment type", PAYMENT_LABEL[m.method] ?? m.method, m.payments, n(m.paid), n(m.refunded)]),
    ...r.sources.map((s) => ["Order source", SOURCES[s.source] ?? s.source, s.orders, n(s.sales), null]),
    ...r.items.map((i) => ["Item", i.name, i.qty, n(i.sales), null]),
  ]);
}
