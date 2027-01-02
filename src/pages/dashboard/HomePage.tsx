import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { Boxes, CalendarDays, Check, ChevronRight, ClipboardList, Copy, ExternalLink, PartyPopper, X, type LucideIcon } from "lucide-react";
import BarChart from "../../components/reports/BarChart";
import { Notice, Section, Skeletons } from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { toast } from "../../lib/feedback";
import { formatPrice, trialDaysLeft } from "../../lib/format";
import { isLow, type StockItem } from "../../lib/inventory";
import { useLive } from "../../lib/live";
import { supabase } from "../../lib/supabase";
import { addDays, browserTimezone, formatDay, todayIn } from "../../lib/timezone";
import type { Restaurant } from "../../lib/types";

interface Day {
  start: string;
  sales: number;
  orders: number;
}
interface Now {
  waiting: number;
  making: number;
  bookings: number;
  low: StockItem[];
  out: StockItem[];
  ordering: boolean;
  menu: { id: string; edited: boolean } | null;
}

export default function HomePage() {
  const { restaurant } = useAuth();
  return restaurant ? <Home key={restaurant.id} restaurant={restaurant} /> : null;
}

const greeting = (hour: number) => (hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening");
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function Home({ restaurant }: { restaurant: Restaurant }) {
  const zone = restaurant.timezone;
  const [days, setDays] = useState<Day[] | null>(null);
  const [now, setNow] = useState<Now | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    const today = todayIn(zone ?? browserTimezone());
    const id = restaurant.id;
    const [report, orders, bookings, stock, ordering, menus] = await Promise.all([
      zone ? supabase.rpc("get_sales_report", { p_restaurant_id: id, p_from: addDays(today, -6), p_to: today }) : null,
      supabase.from("orders").select("status").eq("restaurant_id", id).in("status", ["awaiting_acceptance", "submitted", "in_kitchen"]).limit(300),
      supabase.rpc("list_booking_requests", { p_restaurant_id: id }),
      supabase.rpc("list_inventory", { p_restaurant_id: id }),
      supabase.from("restaurant_ordering_settings").select("enabled").eq("restaurant_id", id).maybeSingle(),
      supabase.from("menus").select("id, created_at, updated_at").eq("restaurant_id", id).order("updated_at", { ascending: false }).limit(1),
    ]);
    const error = report?.error ?? orders.error ?? bookings.error ?? stock.error ?? ordering.error ?? menus.error;
    setFailed(Boolean(error));
    if (error) return;
    if (report) setDays((report.data as { over_time: Day[] }).over_time);
    const waiting = orders.data!.filter((o) => o.status === "awaiting_acceptance").length;
    const items = (stock.data as StockItem[]) ?? [];
    const menu = menus.data?.[0];
    setNow({
      waiting,
      making: orders.data!.length - waiting,
      bookings: ((bookings.data as { status: string }[]) ?? []).filter((b) => b.status === "pending").length,
      low: items.filter(isLow),
      out: items.filter((i) => !i.available),
      ordering: Boolean(ordering.data?.enabled),
      // The starter menu is filled in the moment it is made.
      menu: menu ? { id: menu.id, edited: Date.parse(menu.updated_at) - Date.parse(menu.created_at) > 120_000 } : null,
    });
  }, [restaurant.id, zone]);
  useLive(restaurant.id, load, 60_000);

  const clock = new Date();
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: zone ?? undefined }).format(clock));
  const daysLeft = trialDaysLeft(restaurant.trial_ends_at);

  return (
    <div>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-smoke">{formatDay(todayIn(zone ?? browserTimezone()), { weekday: "long", month: "long", day: "numeric" })}</p>
          <h1 className="page-title mt-0.5">{greeting(hour)}</h1>
        </div>
        {daysLeft > 0 && (
          <Link to="/app/billing" className="text-sm font-medium text-[#8a5200] underline underline-offset-2 lg:hidden">
            {plural(daysLeft, "day")} left in your trial
          </Link>
        )}
      </header>
      {failed && <Notice tone="red" className="mb-6">Some of this couldn't be loaded. It tries again by itself.</Notice>}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-6">
          {now && <Setup restaurant={restaurant} now={now} />}
          <Sales days={days} zone={zone} currency={restaurant.currency} />
          {now ? <Attention now={now} /> : !failed && <Skeletons count={1} className="h-52" />}
        </div>
        <PageCard restaurant={restaurant} />
      </div>
    </div>
  );
}

function Sales({ days, zone, currency }: { days: Day[] | null; zone?: string | null; currency: string }) {
  const money = (n: number) => formatPrice(Number(n), currency);
  const tick = new Intl.NumberFormat(undefined, { style: "currency", currency, notation: "compact", maximumFractionDigits: 1, minimumFractionDigits: 0 });
  if (!zone) {
    return (
      <Section title="Sales" hint="Set your time zone once, so we know when your day starts and ends.">
        <Link to="/app/reports" className="btn-primary">Set time zone</Link>
      </Section>
    );
  }
  if (!days) return <Skeletons count={1} className="h-96" />;
  const today = days[days.length - 1];
  const before = days[days.length - 2];
  const week = days.reduce((n, d) => n + Number(d.sales), 0);
  const stats: [string, ReactNode][] = [
    ["Orders", today?.orders ?? 0],
    ["Average order", today?.orders ? money(Number(today.sales) / today.orders) : "—"],
    ["Yesterday", money(before?.sales ?? 0)],
    ["Last 7 days", money(week)],
  ];
  return (
    <section className="card p-5 sm:p-6" aria-label="Sales">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm text-smoke">Sales today</p>
          <p className="mt-1 text-4xl font-semibold tracking-[-0.04em] sm:text-5xl">{money(today?.sales ?? 0)}</p>
        </div>
        <Link to="/app/reports" className="btn-ghost -mr-3">
          Reports <ChevronRight size={16} />
        </Link>
      </div>
      <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-mist pt-5 sm:grid-cols-4">
        {stats.map(([label, value]) => (
          <div key={label}>
            <dt className="text-sm text-smoke">{label}</dt>
            <dd className="mt-0.5 text-lg font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {week > 0 && (
        <div className="mt-7">
          <BarChart
            label="Sales in the last 7 days"
            format={money}
            formatTick={(n) => tick.format(n)}
            bars={days.map((d) => ({
              key: d.start,
              label: formatDay(d.start.slice(0, 10), { weekday: "short" }),
              title: formatDay(d.start.slice(0, 10), { weekday: "long", month: "short", day: "numeric" }),
              value: Number(d.sales),
              detail: plural(d.orders, "order"),
            }))}
          />
        </div>
      )}
    </section>
  );
}

const names = (items: StockItem[]) => items.slice(0, 3).map((i) => i.name).join(", ") + (items.length > 3 ? ` and ${items.length - 3} more` : "");

function Attention({ now }: { now: Now }) {
  const rows: { to: string; icon: LucideIcon; title: string; detail: string; urgent?: boolean }[] = [];
  if (now.waiting) rows.push({ to: "/app/orders", icon: ClipboardList, title: `${plural(now.waiting, "order")} waiting for you`, detail: "Accept them to send them to the kitchen.", urgent: true });
  if (now.making) rows.push({ to: "/app/kitchen", icon: ClipboardList, title: `${plural(now.making, "order")} in the kitchen`, detail: "See what is still cooking." });
  if (now.bookings) rows.push({ to: "/app/bookings", icon: CalendarDays, title: `${plural(now.bookings, "booking request")} to answer`, detail: "Accept or decline the date.", urgent: true });
  if (now.out.length) rows.push({ to: "/app/inventory?tab=out", icon: Boxes, title: `${plural(now.out.length, "item")} sold out`, detail: names(now.out) });
  if (now.low.length) rows.push({ to: "/app/inventory?tab=low", icon: Boxes, title: `${plural(now.low.length, "item")} running low`, detail: names(now.low) });
  return (
    <section className="card overflow-hidden" aria-label="To do now">
      <h2 className="px-5 pb-3 pt-5 text-base font-semibold sm:px-6">To do now</h2>
      {rows.length === 0 ? (
        <p className="flex items-center gap-3 px-5 pb-6 text-sm text-smoke sm:px-6">
          <PartyPopper size={18} className="text-brand" /> Nothing waiting. New orders and bookings show up here.
        </p>
      ) : (
        <ul className="divide-y divide-mist border-t border-mist">
          {rows.map(({ to, icon: Icon, title, detail, urgent }) => (
            <li key={title}>
              <Link to={to} className="flex items-center gap-4 px-5 py-3.5 transition-colors hover:bg-cloud sm:px-6">
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${urgent ? "bg-brand/12 text-ember" : "bg-cloud text-smoke"}`}>
                  <Icon size={18} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">{title}</span>
                  <span className="block truncate text-sm text-smoke">{detail}</span>
                </span>
                <ChevronRight size={18} className="shrink-0 text-smoke" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Setup({ restaurant, now }: { restaurant: Restaurant; now: Now }) {
  const key = `syncmenu.setup-hidden.${restaurant.id}`;
  const [hidden, setHidden] = useState(() => localStorage.getItem(key) === "1");
  const steps = [
    { done: Boolean(now.menu?.edited), title: "Put your own items on the menu", to: now.menu ? `/app/menus/${now.menu.id}` : "/app/menus", tour: "starter-menu" },
    { done: Boolean(restaurant.logo_url), title: "Add your logo and color", to: "/app/settings" },
    { done: now.ordering, title: "Turn on ordering", to: "/app/ordering" },
    { done: Boolean(restaurant.page_handle), title: "Pick a look and short address for your page", to: "/app/public" },
  ];
  const left = steps.filter((s) => !s.done);
  if (hidden || !left.length) return null;
  return (
    <section className="card p-5 sm:p-6" aria-label="Set up">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold">Finish setting up</h2>
          <p className="mt-0.5 text-sm text-smoke">{steps.length - left.length} of {steps.length} done</p>
        </div>
        <button
          type="button"
          className="icon-btn -mr-2 -mt-2"
          aria-label="Hide setup steps"
          title="Hide"
          onClick={() => {
            localStorage.setItem(key, "1");
            setHidden(true);
          }}
        >
          <X size={18} />
        </button>
      </div>
      <ul className="mt-3 grid gap-x-6 sm:grid-cols-2">
        {steps.map((s) => (
          <li key={s.title} data-tour={s.tour}>
            <Link to={s.to} className="group flex min-h-12 items-center gap-3 text-sm">
              <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${s.done ? "bg-live/15 text-[#0f7a4a]" : "border border-smoke/40 bg-white"}`}>
                {s.done && <Check size={14} strokeWidth={2.6} />}
              </span>
              <span className={s.done ? "text-smoke line-through" : "font-medium group-hover:underline"}>{s.title}</span>
              {s.done && <span className="sr-only">Done</span>}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function PageCard({ restaurant }: { restaurant: Restaurant }) {
  const origin = window.location.origin;
  const hub = `${origin}/r/${restaurant.id}`;
  const url = restaurant.page_handle ? `${origin}/@${restaurant.page_handle}` : hub;
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <section className="overflow-hidden rounded-3xl bg-[#fff1e8] p-5 sm:p-6" aria-label="Your public page">
      <h2 className="text-base font-semibold">Your public page</h2>
      <p className="mt-1 text-sm text-smoke">Guests scan this to see the menu and order.</p>
      <div className="mt-5 flex justify-center rounded-2xl bg-white p-5">
        <QRCodeSVG value={hub} size={148} fgColor="#1f2933" title="QR code for your public page" />
      </div>
      <p className="mt-4 truncate text-center text-sm font-medium" title={url}>{url.replace(/^https?:\/\//, "")}</p>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button
          type="button"
          className="btn-secondary px-3"
          onClick={() => navigator.clipboard.writeText(url).then(() => setCopied(true), () => toast("Couldn't copy. Select the address instead.", true))}
        >
          {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? "Copied" : "Copy link"}
        </button>
        <a href={url} target="_blank" rel="noreferrer" className="btn-secondary px-3">
          <ExternalLink size={16} /> Open
        </a>
      </div>
      <Link to="/app/public" className="btn-ghost mt-2 w-full text-ink hover:bg-white/70">Change how it looks</Link>
    </section>
  );
}
