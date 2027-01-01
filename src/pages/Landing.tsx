import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, Check, ChevronDown, ChefHat, CreditCard, Map, Plug, QrCode, Smartphone, Store, Tv } from "lucide-react";
import BillingIntervalToggle from "../components/BillingIntervalToggle";
import { DemoBoard, Device } from "../components/DemoBoard";
import { SyncIcon } from "../components/Logo";
import Reveal from "../components/Reveal";
import { SiteFooter, SiteHeader } from "../components/SiteChrome";
import { planCheckoutPath, planSignupPath, type BillingInterval } from "../lib/billingParams";
import { usePlatformSettings } from "../lib/usePlatformSettings";
import type { TemplateId } from "../lib/types";

const DELIVERY_APPS = [
  { name: "Uber Eats", color: "#06C167" },
  { name: "DoorDash", color: "#FF3008" },
  { name: "Grubhub", color: "#F63440" },
];

const INCLUDED = [
  {
    title: "Floor plan",
    body: "Lay out tables once. The terminal uses the same map during service.",
  },
  {
    title: "Cash, card machine, or your processor",
    body: "Take cash or any card machine. Connect Stripe or Clover when you want cards on file.",
  },
  {
    title: "Kitchen tickets",
    body: "Orders print on a thermal printer, or show on the kitchen screen.",
  },
  {
    title: "Staff PINs",
    body: "Each person signs in on the shared tablet. Managers can void and refund.",
  },
  {
    title: "Design studio",
    body: "Start from a ready-made look, or design your own board on a drag-and-drop canvas.",
  },
  {
    title: "Printable QR kits",
    body: "Posters, tents, and stickers that open your live menu or table ordering.",
  },
];

const STEPS = [
  {
    title: "Build your menu",
    body: "Add items, prices, and photos once. Every station uses that menu.",
  },
  {
    title: "Open the counter and kitchen",
    body: "Pair a tablet for the till and a screen for tickets. Staff sign in with a PIN.",
  },
  {
    title: "Put out tables and screens",
    body: "Lay out the floor, print QR codes, and open the player on any TV.",
  },
  {
    title: "Stay in sync",
    body: "Sold out or a price change? Two taps, and the counter, kitchen, boards and guests match.",
  },
];

const HARDWARE = [
  {
    title: "Smart TV browser",
    tag: "Free",
    body: "Open one link in your TV's browser, press OK for fullscreen, scan the QR. Live in two minutes.",
  },
  {
    title: "Streaming stick + kiosk app",
    tag: "About $25, and our pick",
    body: "A Fire TV or Google TV stick running a kiosk browser: true fullscreen, launches on power-on, recovers after power cuts.",
  },
  {
    title: "Tablet or Raspberry Pi",
    tag: "Use what's lying around",
    body: "Install the player as a fullscreen app on any tablet, or run a Pi in kiosk mode behind the TV.",
  },
];

const FAQS = [
  {
    q: "What does SyncMenu run?",
    a: "A public menu guests can order from, loyalty, the counter till, the kitchen screen, and optional TV boards. They all use one menu.",
  },
  {
    q: "Do I need Clover or Stripe to take orders?",
    a: "No. Staff can take cash or record a payment from any card machine. Connect Stripe for guest card pay. SyncMenu takes 5¢ on each USD card order and 2¢ more when the guest tips. Stripe still charges its own fee.",
  },
  {
    q: "Do I need special hardware?",
    a: "No. A tablet can be the till, another screen can be the kitchen, and any TV with a browser can be a menu board. A ~$25 Fire TV or Google TV stick is the steadiest board setup.",
  },
  {
    q: "What happens if my internet drops?",
    a: "Boards keep showing the last menu and reconnect on their own. If the till loses the connection mid-payment, it keeps trying and does not charge twice.",
  },
  {
    q: "How long does setup take?",
    a: "Most owners can take a counter order and put a menu on a TV the same day. No designer, no IT person, no installer.",
  },
  {
    q: "I use Clover for delivery. Does SyncMenu work with that?",
    a: "Yes. Connect Clover and choose which menu syncs. Edits in SyncMenu push to Clover, and if Uber Eats, DoorDash, or Grubhub are linked inside Clover, those menus update too.",
  },
];

const SHOWCASE: { id: TemplateId; label: string; accent: string }[] = [
  { id: "classic", label: "Classic", accent: "#FF6B2C" },
  { id: "bold", label: "Bold Board", accent: "#FF6B2C" },
  { id: "chalk", label: "Chalkboard", accent: "#FFB020" },
  { id: "luxe", label: "Night Luxe", accent: "#D4AF7A" },
  { id: "market", label: "Fresh Market", accent: "#22B573" },
  { id: "spotlight", label: "Spotlight", accent: "#1E3A5F" },
  { id: "vivid", label: "Vivid Zones", accent: "#E5484D" },
  { id: "promo", label: "Promo Hero", accent: "#3B82F6" },
  { id: "custom", label: "Your Design", accent: "#FF6B2C" },
];

const wrap = "mx-auto max-w-6xl px-5 sm:px-8";
const h2 = "headline text-[2rem] sm:text-[2.75rem]";
const lead = "text-pretty text-base leading-relaxed text-smoke";

function Row({ name, price, struck, muted }: { name: string; price: string; struck?: string; muted?: boolean }) {
  return (
    <div className={`flex items-center justify-between gap-3 py-2.5 text-sm ${muted ? "text-smoke/60" : ""}`}>
      <span className="truncate font-medium">{name}</span>
      <span className="shrink-0 tabular-nums">
        {struck && <s className="mr-2 text-smoke/60">{struck}</s>}
        <span className="font-semibold">{price}</span>
      </span>
    </div>
  );
}

/** A white panel that runs off the bottom of its card. */
function Peek({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mt-auto rounded-t-2xl bg-white px-4 pt-3 text-ink shadow-[0_-10px_30px_-18px_rgba(31,41,51,0.3)]">
      <p className="border-b border-mist pb-2.5 text-xs font-medium text-smoke">{title}</p>
      <div className="h-32 divide-y divide-mist overflow-hidden">{children}</div>
    </div>
  );
}

function PosPreview({ wingsPrice = 5.9 }: { wingsPrice?: number }) {
  const wings = `$${wingsPrice.toFixed(2)}`;
  const ticket = (wingsPrice * 2 + 3.2).toFixed(2);
  const items: [string, string, number?][] = [
    ["6 Hot Wings", wings, 2],
    ["Fillet Burger", "$6.50"],
    ["Family Bucket", "$19.90"],
    ["Peri Fries", "$3.20", 1],
  ];
  return (
    <div className="flex h-full gap-2.5 p-4 text-[11px]">
      <div className="grid flex-1 grid-cols-2 content-start gap-2">
        {items.map(([name, price, n]) => (
          <div key={name} className="relative rounded-xl bg-white p-2.5 shadow-sm">
            <p className="font-semibold leading-tight">{name}</p>
            <p className="mt-3 text-smoke">{price}</p>
            {n && (
              <span className="absolute bottom-2 right-2 flex size-5 items-center justify-center rounded-full bg-brand font-semibold text-white">
                {n}
              </span>
            )}
          </div>
        ))}
      </div>
      <div className="flex w-[42%] flex-col rounded-xl bg-white p-2.5 shadow-sm">
        <p className="font-semibold">Table 4</p>
        <p className="mt-2 flex justify-between"><span>2× Hot Wings</span>${(wingsPrice * 2).toFixed(2)}</p>
        <p className="mt-1 flex justify-between"><span>1× Peri Fries</span>$3.20</p>
        <p className="mt-auto flex justify-between border-t border-mist pt-2 font-semibold"><span>Total</span>${ticket}</p>
        <span className="mt-2 rounded-full bg-ink py-1.5 text-center font-semibold text-white">Pay ${ticket}</span>
      </div>
    </div>
  );
}

function PhonePreview({ wingsPrice = 5.9 }: { wingsPrice?: number }) {
  return (
    <div className="flex h-full justify-center overflow-hidden pt-5">
      <div className="h-[22rem] w-44 rounded-[1.75rem] bg-ink p-1.5">
        <div className="h-full rounded-[1.4rem] bg-white p-3 text-[11px]">
          <p className="text-sm font-semibold">Big Bite Chicken</p>
          <p className="text-smoke">Table 4</p>
          {[
            ["6 Hot Wings", `$${wingsPrice.toFixed(2)}`],
            ["Fillet Burger", "$6.50"],
            ["Peri Fries", "$3.20"],
          ].map(([name, price]) => (
            <div key={name} className="mt-2 flex items-center justify-between rounded-xl bg-cloud p-2.5">
              <span>
                <span className="block font-semibold">{name}</span>
                <span className="text-smoke">{price}</span>
              </span>
              <span className="flex size-6 items-center justify-center rounded-full bg-brand text-sm leading-none text-white">+</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function KitchenPreview() {
  return (
    <div className="grid h-full grid-cols-2 content-start gap-2.5 p-4 text-[11px]">
      {[
        ["Table 4", "2 min", ["2× Hot Wings", "1× Peri Fries"], "bg-mist"],
        ["Maya", "Ready", ["1× Fillet Burger", "1× Coleslaw"], "bg-live text-white"],
      ].map(([name, time, lines, tone]) => (
        <div key={name as string} className="overflow-hidden rounded-xl bg-white shadow-sm">
          <p className={`flex justify-between px-3 py-2 font-semibold ${tone as string}`}>
            <span>{name}</span>
            <span>{time}</span>
          </p>
          <ul className="space-y-1.5 p-3 font-medium">
            {(lines as string[]).map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function HeroTill({ wingsPrice }: { wingsPrice: number }) {
  const ticket = (wingsPrice * 2 + 3.2).toFixed(2);
  return (
    <div className="flex h-full flex-col p-4 text-left text-[12px]">
      <p className="text-xs font-medium text-smoke">Counter · Table 4</p>
      <p className="mt-3 flex justify-between font-medium"><span>2× Hot Wings</span>${(wingsPrice * 2).toFixed(2)}</p>
      <p className="mt-1 flex justify-between font-medium"><span>1× Peri Fries</span>$3.20</p>
      <p className="mt-auto flex justify-between border-t border-mist pt-2 font-semibold"><span>Total</span>${ticket}</p>
      <span className="mt-2 rounded-full bg-ink py-1.5 text-center font-semibold text-white">Pay ${ticket}</span>
    </div>
  );
}

function FloorPreview() {
  const tables = [
    ["T1", "Open"],
    ["T2", "Seated"],
    ["T3", "Ready"],
    ["T4", "Pay"],
    ["T5", "Open"],
    ["T6", "Clear"],
  ];
  return (
    <div className="grid h-full grid-cols-3 content-center gap-3 p-5">
      {tables.map(([label, state]) => (
        <div key={label} className="rounded-2xl bg-white px-3 py-4 text-center shadow-sm">
          <p className="text-sm font-semibold">{label}</p>
          <p className="mt-1 text-[11px] text-smoke">{state}</p>
        </div>
      ))}
    </div>
  );
}

function ScreensPreview({ wingsPrice = 5.9 }: { wingsPrice?: number }) {
  return (
    <div className="flex h-full items-center p-4">
      <Device className="w-full">
        <DemoBoard wingsPrice={wingsPrice} />
      </Device>
    </div>
  );
}

const TOOLS = [
  {
    title: "Counter till",
    body: "Tap items, split the bill, take cash or card. Staff sign in with a PIN.",
    visual: "pos" as const,
  },
  {
    title: "Table and QR ordering",
    body: "Guests scan a code, choose, and pay on their phone or at the counter.",
    visual: "phone" as const,
  },
  {
    title: "Kitchen screen",
    body: "Every order in one queue, with sizes, extras and notes. Prints tickets too.",
    visual: "kitchen" as const,
  },
  {
    title: "Floor plan",
    body: "See which tables are open, seated, ready, or waiting to pay.",
    visual: "floor" as const,
  },
  {
    title: "Menu boards",
    body: "Any TV becomes a live board. Price and sold-out changes land in seconds.",
    visual: "screens" as const,
  },
  {
    title: "One menu for all of it",
    body: "Edit once. The till, kitchen, boards, guest phones and delivery stay matched.",
    visual: "sync" as const,
  },
];

function ToolVisual({ kind, wingsPrice }: { kind: (typeof TOOLS)[number]["visual"]; wingsPrice: number }) {
  if (kind === "pos") return <PosPreview wingsPrice={wingsPrice} />;
  if (kind === "phone") return <PhonePreview wingsPrice={wingsPrice} />;
  if (kind === "kitchen") return <KitchenPreview />;
  if (kind === "floor") return <FloorPreview />;
  if (kind === "screens") return <ScreensPreview wingsPrice={wingsPrice} />;
  return (
    <ul className="flex h-full flex-col justify-center gap-2 px-5 text-sm font-medium">
      {["Counter till", "Kitchen screen", "Table ordering", "Menu boards", "Delivery apps"].map((label) => (
        <li key={label} className="flex items-center gap-2 rounded-xl bg-white px-3 py-2 shadow-sm">
          <Check size={14} strokeWidth={3} className="text-live" /> {label}
        </li>
      ))}
    </ul>
  );
}

/** SyncMenu in the middle, everything that follows it around the outside. */
function SyncMap() {
  const top = [
    { icon: Smartphone, label: "Guest phones" },
    { icon: Store, label: "Counter" },
    { icon: ChefHat, label: "Kitchen" },
  ];
  const bottom = [
    { icon: Map, label: "Floor" },
    { icon: Tv, label: "TV boards" },
    { icon: QrCode, label: "QR menu" },
    { icon: CreditCard, label: "Clover" },
    { label: "Uber Eats", color: "#06C167" },
    { label: "DoorDash", color: "#FF3008" },
    { label: "Grubhub", color: "#F63440" },
  ];
  const line = { fill: "none", stroke: "currentColor", strokeWidth: 1.5, vectorEffect: "non-scaling-stroke" as const };
  return (
    <div className="mx-auto mt-12 max-w-4xl">
      <ul className="flex flex-wrap justify-center gap-3 sm:gap-8">
        {top.map(({ icon: Icon, label }) => (
          <li key={label} className="flex items-center gap-2.5 rounded-full border border-mist bg-white py-2 pl-3 pr-5 text-sm font-medium">
            <Icon size={18} className="text-rust" /> {label}
          </li>
        ))}
      </ul>
      <svg aria-hidden viewBox="0 0 900 70" preserveAspectRatio="none" className="h-14 w-full text-brand/45">
        <path {...line} d="M220 0C220 50 450 20 450 70" />
        <path {...line} d="M450 0C450 40 450 40 450 70" />
        <path {...line} d="M680 0C680 50 450 20 450 70" />
      </svg>
      <div className="mx-auto flex size-24 items-center justify-center rounded-full border border-brand/25 bg-white shadow-[0_20px_50px_-20px_rgba(228,80,26,0.6)]">
        <SyncIcon size={52} />
      </div>
      <svg aria-hidden viewBox="0 0 900 90" preserveAspectRatio="none" className="h-20 w-full text-brand/45 max-sm:hidden">
        {[64, 193, 321, 450, 579, 707, 836].map((x) => (
          <path key={x} {...line} d={`M450 0C450 60 ${x} 30 ${x} 90`} />
        ))}
      </svg>
      <ul className="grid grid-cols-3 gap-y-6 max-sm:mt-8 sm:grid-cols-4 lg:grid-cols-7">
        {bottom.map(({ icon: Icon, label, color }) => (
          <li key={label} className="flex flex-col items-center gap-2.5 text-sm font-medium">
            <span className="flex size-14 items-center justify-center rounded-full border border-mist bg-white shadow-sm">
              {Icon ? <Icon size={22} className="text-rust" /> : <span className="size-4 rounded-full" style={{ background: color }} />}
            </span>
            {label}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function Landing() {
  const [wingsPrice, setWingsPrice] = useState(5.9);
  const [pulse, setPulse] = useState(false);
  const [billingInterval, setBillingInterval] = useState<BillingInterval>("monthly");
  const [look, setLook] = useState(SHOWCASE[0]);
  const { config, plans } = usePlatformSettings();

  function changePrice() {
    setWingsPrice((p) => (p === 5.9 ? 4.9 : 5.9));
    setPulse(true);
    setTimeout(() => setPulse(false), 800);
  }

  return (
    <div className="marketing-shell">
      <SiteHeader />

      <section className="sky -mt-[4.75rem] overflow-hidden pt-[4.75rem]">
        <div className={`${wrap} pt-14 text-center sm:pt-20`}>
          <h1 className="headline mx-auto max-w-full text-[2.15rem] sm:max-w-[16ch] sm:text-6xl md:text-[4.5rem]">
            One menu. The cart and the restaurant.
          </h1>
          <p className="mx-auto mt-6 max-w-[48ch] px-1 text-pretty text-base leading-relaxed text-ink/80 sm:text-lg">
            A public menu guests can order from, loyalty on their phone, and a till when you need one. TV boards are an add-on.
          </p>
          <ul className="mt-6 flex flex-wrap justify-center gap-2 text-sm font-medium">
            {["Carts", "Ordering", "Loyalty", "Counter", "Kitchen"].map((label) => (
              <li key={label} className="rounded-full bg-white/80 px-3 py-1.5 text-ink/80">
                {label}
              </li>
            ))}
          </ul>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link to="/signup" className="btn-primary min-h-12 px-7 text-[15px]">
              Start free
            </Link>
            <button type="button" onClick={changePrice} className="btn-dark min-h-12 px-6 text-[15px]">
              <span className="size-2.5 rounded-full bg-live shadow-[0_0_0_4px_rgba(34,181,115,0.25)]" />
              Change a price
            </button>
          </div>
          <p className="mt-4 text-sm text-ink/75">Free plan with guest ordering. Card orders take Stripe’s fee plus 5¢, and 2¢ more on tips.</p>

          <div className="mx-auto mt-12 max-w-4xl pb-16 sm:mt-14">
            <Device className={pulse ? "sync-pulse" : ""}>
              <DemoBoard wingsPrice={wingsPrice} />
            </Device>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <div aria-hidden className="h-44 overflow-hidden rounded-[1.5rem] bg-white shadow-[0_20px_40px_-24px_rgba(120,45,10,0.4)]">
                <HeroTill wingsPrice={wingsPrice} />
              </div>
              <div className="flex flex-col justify-center rounded-[1.5rem] bg-white p-4 text-left shadow-[0_20px_40px_-24px_rgba(120,45,10,0.4)]">
                <p className="text-xs font-medium text-smoke">Same price everywhere</p>
                <Row name="6 Hot Wings" price={`$${wingsPrice.toFixed(2)}`} />
                <p aria-live="polite" className="flex items-center gap-2 border-t border-mist pt-2.5 text-xs font-medium text-live">
                  <Check size={14} strokeWidth={3} /> {pulse ? "Updating the shop" : "Counter, kitchen and boards match"}
                </p>
              </div>
              <div aria-hidden className="h-44 overflow-hidden rounded-[1.5rem] bg-cloud shadow-[0_20px_40px_-24px_rgba(120,45,10,0.4)]">
                <KitchenPreview />
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="features" className="scroll-mt-20 bg-cloud py-20 sm:py-28">
        <div className={wrap}>
          <Reveal>
            <h2 className={`${h2} mx-auto max-w-[20ch] text-center`}>Everything service needs, on one menu</h2>
            <p className={`${lead} mx-auto mt-4 max-w-[52ch] text-center`}>
              Counter, kitchen, tables, guest phones and boards. Payments can be cash, any card machine, Stripe, or Clover.
            </p>
          </Reveal>
          <div className="mt-12 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {TOOLS.map((t, i) => (
              <Reveal key={t.title} delay={i * 70} className="h-full">
                <article className="flex h-full flex-col rounded-[1.75rem] bg-white p-5">
                  <div aria-hidden className="h-56 overflow-hidden rounded-2xl bg-cloud">
                    <ToolVisual kind={t.visual} wingsPrice={wingsPrice} />
                  </div>
                  <div className="px-2 pb-3 pt-6">
                    <h3 className="text-xl font-medium tracking-[-0.03em]">{t.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-smoke">{t.body}</p>
                  </div>
                </article>
              </Reveal>
            ))}
          </div>
          <Reveal>
            <dl className="mt-14 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
              {INCLUDED.map((row) => (
                <div key={row.title}>
                  <dt className="font-medium">{row.title}</dt>
                  <dd className="mt-1.5 text-sm leading-relaxed text-smoke">{row.body}</dd>
                </div>
              ))}
            </dl>
          </Reveal>
        </div>
      </section>

      <section className="py-20 sm:py-28">
        <div className={wrap}>
          <Reveal>
            <div className="flex flex-wrap items-end justify-between gap-6">
              <div>
                <h2 className={`${h2} max-w-[16ch]`}>One change should update the whole shop</h2>
                <p className={`${lead} mt-4 max-w-[52ch]`}>
                  The till, the kitchen, the boards and the delivery listing drift apart when each one is edited by hand.
                </p>
              </div>
              <Link to="/#how-it-works" className="btn-secondary min-h-11">
                How it works
              </Link>
            </div>
          </Reveal>
          <div className="mt-12 grid gap-4 md:grid-cols-3">
            {[
              {
                title: "Prices",
                body: "Edit the price once. The till, boards and guest menu show it in seconds.",
                peek: (
                  <Peek title="Edited just now">
                    <Row name="6 Hot Wings" price="$4.90" struck="$5.90" />
                    <Row name="Fillet Burger" price="$6.50" />
                    <Row name="Family Bucket" price="$19.90" />
                  </Peek>
                ),
              },
              {
                title: "Delivery apps",
                body: "Connect Clover and the apps linked to it follow your menu too.",
                lit: true,
                peek: (
                  <Peek title="Linked through Clover">
                    {DELIVERY_APPS.map((a) => (
                      <div key={a.name} className="flex items-center gap-2.5 py-2.5 text-sm font-medium">
                        <span className="size-2.5 rounded-full" style={{ background: a.color }} /> {a.name}
                        <Check size={15} strokeWidth={2.5} className="ml-auto text-live" />
                      </div>
                    ))}
                  </Peek>
                ),
              },
              {
                title: "Sold out",
                body: "Run out of something? Switch it off and it's gone everywhere.",
                peek: (
                  <Peek title="Available today">
                    <Row name="Fillet Burger" price="On" />
                    <Row name="Coleslaw" price="Sold out" muted />
                    <Row name="Peri Fries" price="On" />
                  </Peek>
                ),
              },
            ].map((c, i) => (
              <Reveal key={c.title} delay={i * 70} className="h-full">
                <article
                  className={`flex h-full min-h-88 flex-col gap-8 overflow-hidden rounded-[1.75rem] px-6 pt-7 ${c.lit ? "lit" : "bg-cloud"}`}
                >
                  <div>
                    <h3 className="text-xl font-medium tracking-[-0.03em]">{c.title}</h3>
                    <p className={`mt-2 text-sm leading-relaxed ${c.lit ? "text-ink" : "text-smoke"}`}>{c.body}</p>
                  </div>
                  {c.peek}
                </article>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <section id="clover" className="scroll-mt-20 bg-cloud py-20 sm:py-28">
        <div className={wrap}>
          <Reveal>
            <h2 className={`${h2} mx-auto max-w-[18ch] text-center`}>Edit in one place, updated in all of them</h2>
            <p className={`${lead} mx-auto mt-4 max-w-[54ch] text-center`}>
              The counter, kitchen, floor, boards and guest phones follow the same menu. With the Clover add-on, delivery
              apps linked in Clover follow too.
            </p>
            <SyncMap />
          </Reveal>
        </div>
      </section>

      <section id="how-it-works" className="scroll-mt-20 py-20 sm:py-28">
        <div className={wrap}>
          <Reveal>
            <h2 className={`${h2} max-w-[16ch]`}>Open for service the same day</h2>
          </Reveal>
          <ol className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s, i) => (
              <Reveal key={s.title} delay={i * 60} className="h-full">
                <li className={`flex h-full min-h-56 flex-col rounded-[1.75rem] p-6 ${i === 1 ? "lit-soft" : "bg-cloud"}`}>
                  <span className="flex size-10 items-center justify-center rounded-full bg-ink text-sm font-semibold text-white">
                    {i + 1}
                  </span>
                  <h3 className="mt-auto pt-8 text-xl font-medium tracking-[-0.03em]">{s.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-smoke">{s.body}</p>
                </li>
              </Reveal>
            ))}
          </ol>
          <Reveal>
            <h3 className="headline mt-20 text-2xl sm:text-3xl">Use the tablets and screens you already have</h3>
            <div className="mt-8 grid gap-8 md:grid-cols-3">
              {HARDWARE.map((h) => (
                <div key={h.title} className="border-t border-ink/15 pt-5">
                  <h4 className="font-medium">{h.title}</h4>
                  <p className="mt-1 text-sm font-medium text-rust">{h.tag}</p>
                  <p className="mt-3 text-sm leading-relaxed text-smoke">{h.body}</p>
                </div>
              ))}
            </div>
          </Reveal>
        </div>
      </section>

      <section className="py-20 sm:py-28">
        <div className={wrap}>
          <Reveal>
            <h2 className={`${h2} mx-auto max-w-[18ch] text-center`}>Nine looks, or design your own</h2>
            <div className="scrollbar-none -mx-5 mt-8 flex gap-2 overflow-x-auto px-5 lg:flex-wrap lg:justify-center" role="group" aria-label="Menu board look">
              {SHOWCASE.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={look.id === t.id}
                  onClick={() => setLook(t)}
                  className={`min-h-11 shrink-0 rounded-full px-5 text-sm font-medium transition-colors ${
                    look.id === t.id ? "bg-ink text-white" : "bg-cloud text-smoke hover:text-ink"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <div className="sky sky-panel mt-8 overflow-hidden rounded-[1.75rem] px-4 pt-8 sm:rounded-[2.5rem] sm:px-16 sm:pt-16">
              <Device className="mx-auto -mb-4 max-w-4xl">
                <div key={look.id} className="anim-fade">
                  <DemoBoard templateId={look.id} accent={look.accent} />
                </div>
              </Device>
            </div>
          </Reveal>
        </div>
      </section>

      <section id="pricing" className="scroll-mt-20 bg-cloud py-20 sm:py-28">
        <div className={wrap}>
          <Reveal>
            <h2 className={`${h2} text-center`}>Start free. Pay more when you need more.</h2>
            <p className={`${lead} mt-4 text-center`}>
              Free includes the public menu and guest ordering. Restaurant plans add higher limits. TV boards are a paid add-on.
            </p>
            <BillingIntervalToggle value={billingInterval} onChange={setBillingInterval} className="mt-8" />
          </Reveal>
          <div className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <Reveal className="h-full">
              <article className="flex h-full flex-col rounded-[2rem] bg-white p-7 sm:p-8">
                <h3 className="text-lg font-medium tracking-[-0.02em]">Free</h3>
                <p className="mt-1 text-sm text-smoke">Carts and a first public menu</p>
                <p className="mt-6">
                  <span className="text-5xl font-medium tracking-[-0.05em] tabular-nums">$0</span>
                  <span className="text-sm text-smoke"> a month</span>
                </p>
                <ul className="mb-8 mt-6 space-y-3">
                  {["Public page and guest ordering", "Loyalty cards", "Counter and kitchen", "5 saved menus"].map((perk) => (
                    <li key={perk} className="flex items-start gap-2.5 text-sm">
                      <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-brand text-white">
                        <Check size={10} strokeWidth={4} />
                      </span>
                      {perk}
                    </li>
                  ))}
                </ul>
                <Link to="/signup" className="btn-secondary mt-auto min-h-12 w-full">
                  Start free
                </Link>
              </article>
            </Reveal>
            {plans.map((plan, i) => (
              <Reveal key={plan.id} delay={i * 70} className="h-full">
                <article className={`flex h-full flex-col rounded-[2rem] p-7 sm:p-8 ${plan.popular ? "lit-soft shadow-[0_30px_60px_-35px_rgba(228,80,26,0.7)]" : "bg-white"}`}>
                  <div className="flex min-h-7 items-center justify-between gap-2">
                    <h3 className="text-lg font-medium tracking-[-0.02em]">{plan.name}</h3>
                    {plan.popular && (
                      <span className="rounded-full bg-white px-3 py-1 text-xs font-medium text-rust shadow-sm">Most popular</span>
                    )}
                  </div>
                  <p className="mt-1 text-sm text-smoke">{plan.tagline}</p>
                  <p className="mt-6">
                    <span className="text-5xl font-medium tracking-[-0.05em] tabular-nums">
                      ${billingInterval === "yearly" ? plan.annualMonthly : plan.monthly}
                    </span>
                    <span className="text-sm text-smoke"> a month</span>
                  </p>
                  <p className="mt-2 text-sm text-smoke">
                    {billingInterval === "yearly"
                      ? `$${plan.annualMonthly * 12} billed once a year`
                      : `$${plan.annualMonthly} a month if you pay yearly`}
                  </p>
                  <ul className="mb-8 mt-6 space-y-3">
                    {plan.perks.map((perk) => (
                      <li key={perk} className="flex items-start gap-2.5 text-sm">
                        <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-brand text-white">
                          <Check size={10} strokeWidth={4} />
                        </span>
                        {perk}
                      </li>
                    ))}
                  </ul>
                  <Link
                    to={planCheckoutPath(plan.id, billingInterval)}
                    className={`${plan.popular ? "btn-primary" : "btn-secondary"} mt-auto min-h-12 w-full`}
                  >
                    Get {plan.name}
                  </Link>
                </article>
              </Reveal>
            ))}
          </div>
          <Reveal>
            <div className="mt-4 flex flex-wrap items-center gap-x-8 gap-y-5 rounded-[2rem] bg-white p-7 sm:p-8">
              <div className="flex min-w-0 flex-1 basis-80 gap-4">
                <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-brand/10 text-rust">
                  <Plug size={20} />
                </span>
                <div>
                  <h3 className="font-medium">
                    TV boards, ${billingInterval === "yearly" ? config.tv.pricing.annualMonthly : config.tv.pricing.monthly} a month extra
                  </h3>
                  <p className="mt-1 text-sm leading-relaxed text-smoke">
                    Put the same menu on TVs. Current paying restaurants keep the screens they already have. Clover stays a separate add-on.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {plans.map((plan) => (
                  <Link key={plan.id} to={planSignupPath(plan.id, billingInterval, "clover")} className="btn-secondary">
                    {plan.name} with Clover
                  </Link>
                ))}
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      <section className="py-20 sm:py-28">
        <div className={`${wrap} grid gap-10 lg:grid-cols-[1fr_1.4fr] lg:gap-20`}>
          <Reveal>
            <h2 className={h2}>Questions owners ask</h2>
            <p className={`${lead} mt-4`}>Something else? We usually reply within one business day.</p>
            <Link to="/contact" className="btn-dark mt-6 min-h-11">
              Contact us
            </Link>
          </Reveal>
          <div className="space-y-2">
            {FAQS.map((f, i) => (
              <details key={f.q} name="faq" open={i === 0} className="group rounded-3xl bg-cloud open:bg-gradient-to-b open:from-[#ffeadd] open:to-cloud">
                <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 rounded-3xl px-6 py-4 font-medium [&::-webkit-details-marker]:hidden">
                  {f.q}
                  <ChevronDown size={18} className="shrink-0 text-smoke transition-transform duration-200 group-open:rotate-180" />
                </summary>
                <p className="max-w-[62ch] px-6 pb-6 text-sm leading-relaxed text-smoke">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className="px-3 pb-3">
        <div className="sky sky-panel overflow-hidden rounded-[2rem] px-6 py-24 text-center sm:rounded-[2.5rem] sm:py-32">
          <h2 className="headline mx-auto max-w-[16ch] text-4xl sm:text-6xl">Run tonight's service from one menu</h2>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link to="/signup" className="btn-dark min-h-12 px-7 text-[15px]">
              Start free
            </Link>
            <Link to="/for-designers" className="btn-secondary min-h-12 border-transparent px-6 text-[15px]">
              I design menus <ArrowUpRight size={16} />
            </Link>
          </div>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}
