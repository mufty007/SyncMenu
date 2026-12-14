import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  CookingPot,
  ListVideo,
  Plug,
  QrCode,
  Store,
  X,
  Zap,
} from "lucide-react";
import BillingIntervalToggle from "../components/BillingIntervalToggle";
import ScaledFrame from "../components/ScaledFrame";
import MenuBoard from "../templates/MenuBoard";
import Reveal from "../components/Reveal";
import { SiteFooter, SiteHeader } from "../components/SiteChrome";
import { planCheckoutPath, planSignupPath, type BillingInterval } from "../lib/billingParams";
import { usePlatformSettings } from "../lib/usePlatformSettings";
import type { TemplateId } from "../lib/types";

/* ------------------------------------------------------------------ */
/* Content                                                             */
/* ------------------------------------------------------------------ */

const MARQUEE = [
  "Live menu boards",
  "Instant sync",
  "Clover + delivery",
  "QR ordering",
  "Staff POS",
  "Kitchen tickets",
  "Offline resilient",
  "Any TV browser",
];

const OLD_WAY = [
  "Redesign the menu file every time a price changes",
  "Update Clover inventory separately from your TVs",
  "Log into Uber Eats and DoorDash to fix the same item again",
  "So something's always wrong somewhere",
];

const NEW_WAY = [
  "Change the price on your phone or laptop",
  "Every screen updates in seconds — automatically",
  "Connected to Clover? Delivery apps follow too",
  "86'd an item? Toggle it off. Done everywhere.",
];

const CLOVER_FLOW = [
  { label: "You edit once", detail: "Prices, items, sold-outs — all in SyncMenu" },
  { label: "TVs update live", detail: "Every menu board in your shop, instantly" },
  { label: "Clover gets the push", detail: "Your POS menu stays matched" },
  { label: "Delivery apps follow", detail: "Uber Eats, DoorDash & Grubhub when linked in Clover" },
];

const DELIVERY_APPS = [
  { name: "Uber Eats", color: "#06C167" },
  { name: "DoorDash", color: "#FF3008" },
  { name: "Grubhub", color: "#F63440" },
];

const SPOTLIGHTS = [
  {
    id: "boards",
    eyebrow: "Live menu boards",
    title: "Any TV with a browser becomes a menu board",
    body: "Smart TVs, Fire sticks, tablets — open one link, scan a QR, and you're live. No USB sticks. No proprietary boxes.",
    points: [
      "Pair a screen in about a minute",
      "Landscape or portrait per screen",
      "Assign different menus to different TVs",
    ],
    visual: "board" as const,
  },
  {
    id: "sync",
    eyebrow: "Instant sync",
    title: "Change a price. It's on every screen in seconds.",
    body: "SyncMenu is built around one promise: your menu stays matched. Edit once from your phone — boards flip without walking over to the TV.",
    points: [
      "Realtime updates over the internet",
      "86 an item with one toggle",
      "Last menu cached so screens never go blank",
    ],
    visual: "sync" as const,
  },
  {
    id: "clover",
    eyebrow: "Clover + delivery",
    title: "Stop updating the same menu three times",
    body: "Connect Clover and push menu changes from SyncMenu. When Uber Eats, DoorDash, or Grubhub are linked in Clover, those menus follow too.",
    points: [
      "One source of truth for POS and boards",
      "Optional Clover delivery sync add-on",
      "TVs can show the same menu or a different one",
    ],
    visual: "clover" as const,
  },
  {
    id: "orders",
    eyebrow: "QR + orders",
    title: "QR menus, guest ordering, POS, and kitchen",
    body: "Print a QR for the live customer menu. Take table or walk-up orders. Run staff POS and kitchen tickets from the same system of record.",
    points: [
      "Public menu pages with dietary filters",
      "Guest QR ordering by table or walk-up",
      "Staff POS, kitchen board, and thermal print",
    ],
    visual: "orders" as const,
  },
];

const INCLUDED = [
  {
    title: "Templates + design studio",
    body: "Nine professional looks, or design your own on a drag-and-drop canvas — fonts, photos, every color.",
  },
  {
    title: "Playlists & rotation",
    body: "Rotate your main menu, lunch deals, and specials on one screen with timed slides.",
  },
  {
    title: "Never goes dark",
    body: "Internet hiccup? Screens keep showing the last menu and reconnect on their own.",
  },
  {
    title: "Hardware you already have",
    body: "If it opens a web page, it's a menu board. ~$25 streaming stick setup for true fullscreen.",
  },
  {
    title: "Media library",
    body: "Upload item photos and logos with per-plan storage — optimized for bright TV screens.",
  },
  {
    title: "Printable QR kits",
    body: "Posters, tents, and stickers that open your live menu or ordering flow.",
  },
];

const STEPS = [
  {
    n: "01",
    title: "Build your menu",
    body: "Add sections and items, pick a template — or design your own.",
    span: "md:col-span-7 md:row-span-2",
    tone: "bg-brand text-white",
  },
  {
    n: "02",
    title: "Pair your TV",
    body: "Open one link on the TV and scan the QR. About a minute.",
    span: "md:col-span-5",
    tone: "bg-ink text-white",
  },
  {
    n: "03",
    title: "Connect Clover",
    body: "Optional. Push once — POS and delivery apps follow.",
    span: "md:col-span-5",
    tone: "bg-white text-ink border border-mist",
  },
  {
    n: "04",
    title: "Stay in sync",
    body: "Sold out? Price change? Two taps. Everywhere updates.",
    span: "md:col-span-7",
    tone: "bg-cloud text-ink border border-mist/80",
  },
];

const HARDWARE = [
  {
    title: "Smart TV browser",
    tag: "Free — works right now",
    body: "Open one link in your TV's browser, press OK for fullscreen, scan the QR. Live in two minutes.",
    recommended: false,
  },
  {
    title: "Streaming stick + kiosk app",
    tag: "~$25 — the pro setup",
    body: "A Fire TV or Google TV stick running a kiosk browser: true fullscreen, launches on power-on, recovers after power cuts.",
    recommended: true,
  },
  {
    title: "Tablet or Raspberry Pi",
    tag: "Use what's lying around",
    body: "Install the player as a fullscreen app on any tablet, or run a Pi in kiosk mode behind the TV.",
    recommended: false,
  },
];

const FAQS = [
  {
    q: "Do I need special hardware?",
    a: "No. Any TV, tablet or screen with a web browser works. For a rock-solid setup, most shops plug a ~$25 Fire TV or Google TV stick into the TV and run the player in a kiosk browser app.",
  },
  {
    q: "What happens if my internet drops?",
    a: "Your screens keep displaying the last menu from local cache and reconnect automatically. They never go blank mid-service.",
  },
  {
    q: "Can it match my brand?",
    a: "Yes — every template takes your logo, colors, fonts and even background photos. Or build your own look in the design studio.",
  },
  {
    q: "How long does setup take?",
    a: "Most owners go from signup to a live menu on their TV in under 15 minutes. No designer, no IT person, no installer.",
  },
  {
    q: "I use Clover for POS and delivery. Does SyncMenu work with that?",
    a: "Yes. Connect your Clover account and choose which menu syncs to delivery. Edits in SyncMenu push to Clover — and if you've linked Uber Eats, DoorDash, or Grubhub inside Clover, those menus update too.",
  },
  {
    q: "Is ordering included?",
    a: "Yes. Guest QR ordering, staff POS, kitchen tickets, and print station support ship with SyncMenu. Clover payments are optional when you connect your account.",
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

/* ------------------------------------------------------------------ */
/* Demo data                                                           */
/* ------------------------------------------------------------------ */

function demoSections(wingsPrice: number) {
  const item = (
    id: string,
    name: string,
    description: string,
    price: number,
    sort: number,
    featured = false
  ) => ({
    id,
    section_id: "",
    name,
    description,
    price,
    image_url: null,
    available: true,
    featured,
    sort_order: sort,
  });
  return [
    {
      id: "s1",
      menu_id: "demo",
      name: "Chicken",
      sort_order: 0,
      items: [
        item("i1", "6 Hot Wings", "Crispy, spicy, legendary", wingsPrice, 0, true),
        item("i2", "Fillet Burger", "Fresh lettuce & house mayo", 6.5, 1),
        item("i3", "Family Bucket", "10 pcs, 4 fries, 2 sides", 19.9, 2),
      ],
    },
    {
      id: "s2",
      menu_id: "demo",
      name: "Sides",
      sort_order: 1,
      items: [
        item("i4", "Peri Fries", "Dusted with peri-peri salt", 3.2, 0),
        item("i5", "Coleslaw", "Made fresh daily", 2.0, 1),
      ],
    },
  ];
}

function TvBezel({
  children,
  pulse = false,
  className = "",
}: {
  children: ReactNode;
  pulse?: boolean;
  className?: string;
}) {
  return (
    <div className={`bezel ${className}`}>
      <div
        className={`bezel-inner border-[7px] border-ink bg-ink ${pulse ? "sync-pulse" : ""}`}
      >
        {children}
      </div>
    </div>
  );
}

function SpotlightVisual({
  kind,
  demoData,
  pulse,
}: {
  kind: (typeof SPOTLIGHTS)[number]["visual"];
  demoData: {
    restaurantName: string;
    logoUrl: null;
    currency: string;
    menuName: string;
    sections: ReturnType<typeof demoSections>;
  };
  pulse: boolean;
}) {
  if (kind === "board" || kind === "sync") {
    return (
      <TvBezel pulse={pulse && kind === "sync"}>
        <ScaledFrame designWidth={1920} designHeight={1080}>
          <MenuBoard
            data={demoData}
            templateId="bold"
            config={{ accent: "#FF6B2C", theme: "light" }}
            orientation="landscape"
          />
        </ScaledFrame>
      </TvBezel>
    );
  }

  if (kind === "clover") {
    return (
      <div className="bezel">
        <div className="bezel-inner space-y-3 bg-cloud p-5 sm:p-7">
          {CLOVER_FLOW.map((step, i) => (
            <div
              key={step.label}
              className="flex items-start gap-3 rounded-2xl border border-mist/70 bg-white px-4 py-3.5"
            >
              <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-brand/10 text-xs font-semibold text-brand">
                {i + 1}
              </span>
              <div>
                <p className="text-sm font-semibold text-ink">{step.label}</p>
                <p className="mt-0.5 text-sm text-smoke">{step.detail}</p>
              </div>
            </div>
          ))}
          <div className="flex flex-wrap gap-2 pt-1">
            {DELIVERY_APPS.map((app) => (
              <span
                key={app.name}
                className="inline-flex items-center gap-2 rounded-full border border-mist bg-white px-3 py-1.5 text-xs font-medium"
              >
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: app.color }} />
                {app.name}
              </span>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {[
        { icon: QrCode, title: "QR menu", body: "Guests scan for the live menu" },
        { icon: Store, title: "Staff POS", body: "Ring up orders at the counter" },
        { icon: CookingPot, title: "Kitchen board", body: "Tickets that clear as you go" },
        { icon: ListVideo, title: "Print station", body: "Thermal tickets from the queue" },
      ].map(({ icon: Icon, title, body }) => (
        <div key={title} className="bezel">
          <div className="bezel-inner p-5">
            <div className="flex size-10 items-center justify-center rounded-2xl bg-brand/10 text-brand">
              <Icon size={20} strokeWidth={1.5} />
            </div>
            <p className="mt-3 text-sm font-semibold">{title}</p>
            <p className="mt-1 text-sm text-smoke">{body}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */

export default function Landing() {
  const [wingsPrice, setWingsPrice] = useState(5.9);
  const [pulse, setPulse] = useState(false);
  const [billingInterval, setBillingInterval] = useState<BillingInterval>("monthly");
  const { config, plans } = usePlatformSettings();
  const sections = useMemo(() => demoSections(wingsPrice), [wingsPrice]);

  function changePrice() {
    setWingsPrice((p) => (p === 5.9 ? 4.9 : 5.9));
    setPulse(true);
    setTimeout(() => setPulse(false), 800);
  }

  const demoData = {
    restaurantName: "Big Bite Chicken",
    logoUrl: null,
    currency: "USD",
    menuName: "Our Menu",
    sections,
  };

  return (
    <div className="marketing-shell grain">
      <SiteHeader />

      {/* Hero */}
      <section className="relative overflow-hidden">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-24 -top-32 h-[34rem] w-[34rem] rounded-full bg-[radial-gradient(circle,rgba(255,107,44,0.18),transparent_68%)]"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -left-20 top-40 h-72 w-72 rounded-full bg-[radial-gradient(circle,rgba(31,41,51,0.05),transparent_70%)]"
        />

        <div className="mx-auto grid max-w-6xl items-end gap-14 px-4 pb-20 pt-10 sm:px-6 sm:pb-28 sm:pt-14 lg:grid-cols-[1.05fr_0.95fr] lg:gap-12">
          <Reveal>
            <span className="eyebrow">
              <span className="h-1.5 w-1.5 rounded-full bg-live" />
              Menus that keep up with you
            </span>
            <h1 className="font-display mt-6 max-w-[11ch] text-[2.75rem] font-extrabold leading-[0.98] tracking-[-0.04em] text-ink sm:text-6xl md:text-[4.25rem]">
              Your menu.
              <br />
              <span className="text-brand">Every screen.</span>
              <br />
              Always in sync.
            </h1>
            <p className="mt-6 max-w-[36ch] text-base font-light leading-relaxed text-smoke sm:text-lg">
              Digital menu boards, Clover delivery sync, QR ordering, and staff
              POS — edit once from your phone and everything stays matched.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3">
              <Link to="/signup" className="btn-cta">
                Start free trial
                <span className="btn-cta-icon">
                  <ArrowUpRight size={14} strokeWidth={2} />
                </span>
              </Link>
              <button type="button" onClick={changePrice} className="btn-cta-ghost">
                See it live
              </button>
            </div>
            <p className="mt-4 text-xs font-medium tracking-wide text-smoke/80">
              14 days free · No credit card · Live in 15 minutes
            </p>
          </Reveal>

          <Reveal delay={120}>
            <div className="relative lg:mb-2">
              <TvBezel pulse={pulse} className="relative z-10">
                <ScaledFrame designWidth={1920} designHeight={1080}>
                  <MenuBoard
                    data={demoData}
                    templateId="bold"
                    config={{ accent: "#FF6B2C", theme: "light" }}
                    orientation="landscape"
                  />
                </ScaledFrame>
              </TvBezel>
              <button
                type="button"
                onClick={changePrice}
                className="btn-cta absolute -bottom-5 left-4 z-20 text-xs shadow-[0_16px_40px_rgba(255,107,44,0.35)] sm:left-1/2 sm:-translate-x-1/2"
              >
                <Zap size={14} strokeWidth={2} />
                Change the wings price
                <span className="btn-cta-icon">
                  <ArrowRight size={13} strokeWidth={2} />
                </span>
              </button>
            </div>
          </Reveal>
        </div>
      </section>

      {/* Kinetic marquee */}
      <div className="overflow-hidden border-y border-mist/70 bg-white py-4">
        <div className="marquee-track gap-10 px-4">
          {[...MARQUEE, ...MARQUEE].map((item, i) => (
            <span
              key={`${item}-${i}`}
              className="inline-flex items-center gap-10 whitespace-nowrap font-display text-sm font-semibold tracking-tight text-ink/70"
            >
              {item}
              <span className="inline-block size-1.5 rounded-full bg-brand" aria-hidden />
            </span>
          ))}
        </div>
      </div>

      {/* Clover */}
      <section id="clover" className="section-pad scroll-mt-24 bg-white">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <Reveal>
            <div className="max-w-2xl">
              <span className="eyebrow">Clover integration</span>
              <h2 className="font-display mt-5 text-3xl font-bold tracking-[-0.03em] sm:text-5xl">
                Stop updating the same menu three times
              </h2>
              <p className="mt-5 max-w-[48ch] text-lg font-light leading-relaxed text-smoke">
                Most shops run boards on TVs, a POS in Clover, and delivery on
                Uber Eats or DoorDash. SyncMenu ties them together.
              </p>
            </div>
          </Reveal>

          <div className="mt-14 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {CLOVER_FLOW.map((step, i) => (
              <Reveal key={step.label} delay={i * 80}>
                <div className="group relative h-full rounded-[1.5rem] border border-mist/80 bg-[#FAFBFC] p-6 transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] hover:-translate-y-1">
                  {i < CLOVER_FLOW.length - 1 && (
                    <ArrowRight
                      size={15}
                      className="absolute -right-2 top-1/2 z-10 hidden -translate-y-1/2 text-smoke/30 lg:block"
                      aria-hidden
                    />
                  )}
                  <p className="font-display text-[11px] font-semibold uppercase tracking-[0.18em] text-brand">
                    Step {i + 1}
                  </p>
                  <h3 className="mt-4 font-display text-lg font-semibold tracking-tight">
                    {step.label}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-smoke">{step.detail}</p>
                </div>
              </Reveal>
            ))}
          </div>

          <Reveal delay={160}>
            <div className="mt-10 flex flex-col gap-6 rounded-[1.75rem] border border-mist/80 bg-cloud/80 px-6 py-7 sm:flex-row sm:items-center sm:justify-between sm:px-8">
              <div>
                <p className="text-sm font-medium text-smoke">
                  When these are connected inside Clover, they sync from SyncMenu too
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  {DELIVERY_APPS.map((app) => (
                    <span
                      key={app.name}
                      className="inline-flex items-center gap-2 rounded-full border border-mist bg-white px-3.5 py-1.5 text-sm font-medium"
                    >
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: app.color }}
                      />
                      {app.name}
                    </span>
                  ))}
                </div>
              </div>
              <Link to="/signup" className="btn-cta shrink-0">
                Try it with your menu
                <span className="btn-cta-icon">
                  <ArrowUpRight size={14} strokeWidth={2} />
                </span>
              </Link>
            </div>
          </Reveal>
        </div>
      </section>

      {/* Old vs new */}
      <section className="section-pad bg-[#F3F5F8]">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <Reveal>
            <div className="max-w-2xl">
              <h2 className="font-display text-3xl font-bold tracking-[-0.03em] sm:text-5xl">
                Still updating menus in three different places?
              </h2>
              <p className="mt-4 text-lg font-light text-smoke">
                The TV file, the Clover inventory, the DoorDash listing —
                they shouldn't be three separate jobs.
              </p>
            </div>
          </Reveal>
          <div className="mt-14 grid gap-5 lg:grid-cols-[0.85fr_1.15fr]">
            <Reveal>
              <div className="h-full rounded-[1.75rem] border border-mist/70 bg-white/70 p-8 backdrop-blur-sm">
                <p className="font-display text-[11px] font-semibold uppercase tracking-[0.18em] text-alert">
                  The old way
                </p>
                <ul className="mt-6 space-y-4">
                  {OLD_WAY.map((line) => (
                    <li key={line} className="flex items-start gap-3 text-sm text-smoke">
                      <X size={16} className="mt-0.5 shrink-0 text-alert" strokeWidth={1.5} />
                      {line}
                    </li>
                  ))}
                </ul>
              </div>
            </Reveal>
            <Reveal delay={100}>
              <div className="h-full rounded-[1.75rem] border border-brand/20 bg-white p-8 shadow-[0_24px_60px_rgba(255,107,44,0.08)]">
                <p className="font-display text-[11px] font-semibold uppercase tracking-[0.18em] text-brand">
                  With SyncMenu
                </p>
                <ul className="mt-6 space-y-4">
                  {NEW_WAY.map((line) => (
                    <li key={line} className="flex items-start gap-3 text-sm text-ink">
                      <CheckCircle2
                        size={16}
                        className="mt-0.5 shrink-0 text-live"
                        strokeWidth={1.5}
                      />
                      {line}
                    </li>
                  ))}
                </ul>
              </div>
            </Reveal>
          </div>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="section-pad scroll-mt-24 bg-white">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <Reveal>
            <div className="max-w-2xl">
              <span className="eyebrow">What you get</span>
              <h2 className="font-display mt-5 text-3xl font-bold tracking-[-0.03em] sm:text-5xl">
                Boards. Sync. Orders. One system.
              </h2>
              <p className="mt-5 text-lg font-light leading-relaxed text-smoke">
                Built for chicken shops, sandwich counters, and takeaways that
                run hard — without a designer or an IT person.
              </p>
            </div>
          </Reveal>

          <div className="mt-20 space-y-24">
            {SPOTLIGHTS.map((spot, i) => {
              const reverse = i % 2 === 1;
              return (
                <Reveal key={spot.id}>
                  <div
                    className={`grid items-center gap-12 lg:grid-cols-2 lg:gap-16 ${
                      reverse ? "lg:[&>*:first-child]:order-2" : ""
                    }`}
                  >
                    <div>
                      <p className="font-display text-[11px] font-semibold uppercase tracking-[0.2em] text-brand">
                        {spot.eyebrow}
                      </p>
                      <h3 className="font-display mt-4 text-2xl font-bold tracking-[-0.03em] sm:text-4xl">
                        {spot.title}
                      </h3>
                      <p className="mt-5 max-w-[46ch] text-base font-light leading-relaxed text-smoke">
                        {spot.body}
                      </p>
                      <ul className="mt-7 space-y-3">
                        {spot.points.map((point) => (
                          <li key={point} className="flex items-start gap-3 text-sm text-ink">
                            <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-brand/10">
                              <Check size={12} className="text-brand" strokeWidth={2.5} />
                            </span>
                            {point}
                          </li>
                        ))}
                      </ul>
                    </div>
                    <SpotlightVisual kind={spot.visual} demoData={demoData} pulse={pulse} />
                  </div>
                </Reveal>
              );
            })}
          </div>
        </div>
      </section>

      {/* Included */}
      <section className="section-pad bg-[#F3F5F8]">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <Reveal>
            <div className="max-w-2xl">
              <h2 className="font-display text-3xl font-bold tracking-[-0.03em] sm:text-5xl">
                Everything included on every plan
              </h2>
              <p className="mt-4 text-lg font-light text-smoke">
                Screen limits change by tier. The product does not.
              </p>
            </div>
          </Reveal>
          <div className="mt-12 border-b border-mist/80">
            {INCLUDED.map((row, i) => (
              <Reveal key={row.title} delay={i * 40}>
                <div className="feature-row group">
                  <h3 className="font-display text-base font-semibold tracking-tight text-ink transition-colors group-hover:text-brand sm:text-lg">
                    {row.title}
                  </h3>
                  <p className="text-sm font-light leading-relaxed text-smoke sm:text-base">
                    {row.body}
                  </p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* How it works — asymmetric bento */}
      <section id="how-it-works" className="section-pad scroll-mt-24 bg-white">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <Reveal>
            <span className="eyebrow">Setup</span>
            <h2 className="font-display mt-5 text-3xl font-bold tracking-[-0.03em] sm:text-5xl">
              Live on your TV in minutes
            </h2>
            <p className="mt-4 max-w-xl text-lg font-light text-smoke">
              Four steps. No installer. No USB stick.
            </p>
          </Reveal>
          <div className="mt-14 grid gap-4 md:grid-cols-12 md:grid-rows-2">
            {STEPS.map((s, i) => (
              <Reveal key={s.n} delay={i * 70} className={s.span}>
                <div className={`flex h-full min-h-[180px] flex-col justify-between rounded-[1.75rem] p-7 sm:p-8 ${s.tone}`}>
                  <p
                    className={`font-display text-5xl font-extrabold tracking-[-0.04em] ${
                      s.tone.includes("text-white") ? "text-white/25" : "text-brand/25"
                    }`}
                  >
                    {s.n}
                  </p>
                  <div>
                    <h3 className="font-display text-xl font-semibold tracking-tight">{s.title}</h3>
                    <p
                      className={`mt-2 max-w-[32ch] text-sm font-light leading-relaxed ${
                        s.tone.includes("text-white") ? "text-white/75" : "text-smoke"
                      }`}
                    >
                      {s.body}
                    </p>
                  </div>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* Templates */}
      <section className="section-pad bg-ink">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <Reveal>
            <h2 className="font-display text-3xl font-bold tracking-[-0.03em] text-white sm:text-5xl">
              Nine looks. Or design your own.
            </h2>
            <p className="mt-4 max-w-lg text-base font-light text-white/55">
              Real templates from the product, rendered with a real menu. Your
              logo, your colors, your photos.
            </p>
          </Reveal>
          <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {SHOWCASE.map((t, i) => (
              <Reveal key={t.id} delay={i * 50}>
                <div className="group">
                  <div className="overflow-hidden rounded-[1.25rem] border border-white/10 bg-white/5 p-1.5 transition-transform duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] group-hover:-translate-y-1">
                    <div className="overflow-hidden rounded-[calc(1.25rem-0.375rem)]">
                      <ScaledFrame designWidth={1920} designHeight={1080}>
                        <MenuBoard
                          data={demoData}
                          templateId={t.id}
                          config={{ accent: t.accent }}
                          orientation="landscape"
                        />
                      </ScaledFrame>
                    </div>
                  </div>
                  <p className="mt-3 px-1 text-sm font-medium text-white/70">{t.label}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* Hardware */}
      <section className="section-pad bg-[#F3F5F8]">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <Reveal>
            <h2 className="font-display text-3xl font-bold tracking-[-0.03em] sm:text-5xl">
              Runs on hardware you already have
            </h2>
            <p className="mt-4 max-w-lg text-lg font-light text-smoke">
              No proprietary boxes. If it opens a web page, it's a menu board.
            </p>
          </Reveal>
          <div className="mt-14 grid items-stretch gap-4 md:grid-cols-3">
            {HARDWARE.map((h, i) => (
              <Reveal key={h.title} delay={i * 70}>
                <div
                  className={`relative h-full rounded-[1.75rem] border bg-white p-8 ${
                    h.recommended
                      ? "border-brand/30 shadow-[0_20px_50px_rgba(255,107,44,0.1)]"
                      : "border-mist/80"
                  }`}
                >
                  {h.recommended && (
                    <span className="absolute -top-3 left-6 rounded-full bg-brand px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-white">
                      Recommended
                    </span>
                  )}
                  <h3 className="font-display text-lg font-semibold tracking-tight">{h.title}</h3>
                  <p className="mt-1 text-xs font-semibold text-brand">{h.tag}</p>
                  <p className="mt-4 text-sm font-light leading-relaxed text-smoke">{h.body}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="section-pad scroll-mt-24 bg-white">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <Reveal>
            <div className="mx-auto max-w-2xl text-center">
              <span className="eyebrow">Pricing</span>
              <h2 className="font-display mt-5 text-3xl font-bold tracking-[-0.03em] sm:text-5xl">
                Simple pricing. Pick your screen plan.
              </h2>
              <p className="mt-4 text-lg font-light text-smoke">
                Every core feature is included. Add Clover delivery sync only if you need it.
              </p>
            </div>
          </Reveal>
          <BillingIntervalToggle
            value={billingInterval}
            onChange={setBillingInterval}
            className="mt-10"
          />
          <div className="mt-12 grid items-stretch gap-5 md:grid-cols-3">
            {plans.map((plan, i) => {
              const price =
                billingInterval === "yearly" ? plan.annualMonthly : plan.monthly;
              return (
                <Reveal key={plan.id} delay={i * 70}>
                  <div
                    className={`flex h-full flex-col rounded-[1.75rem] border p-8 ${
                      plan.popular
                        ? "border-brand/40 bg-white shadow-[0_24px_60px_rgba(255,107,44,0.12)]"
                        : "border-mist/80 bg-[#FAFBFC]"
                    }`}
                  >
                    {plan.popular && (
                      <span className="mb-4 w-fit rounded-full bg-brand px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-white">
                        Most popular
                      </span>
                    )}
                    <p className="font-display text-lg font-semibold tracking-tight">{plan.name}</p>
                    <p className="mt-1 min-h-[1.25rem] text-sm font-light text-smoke">
                      {plan.tagline}
                    </p>
                    <p className="mt-6">
                      <span className="font-display text-5xl font-extrabold tracking-[-0.04em] tabular-nums">
                        ${price}
                      </span>
                      <span className="text-sm text-smoke">/month</span>
                    </p>
                    <p className="mt-1 text-xs text-smoke">
                      {billingInterval === "yearly"
                        ? `billed annually ($${plan.annualMonthly * 12}/yr)`
                        : `or ~$${plan.annualMonthly}/mo billed annually`}
                    </p>
                    <ul className="mt-7 flex-1 space-y-3">
                      {plan.perks.map((perk) => (
                        <li key={perk} className="flex items-start gap-2.5 text-sm">
                          <Check size={15} className="mt-0.5 shrink-0 text-live" strokeWidth={2} />
                          {perk}
                        </li>
                      ))}
                    </ul>
                    <Link
                      to={planCheckoutPath(plan.id, billingInterval)}
                      className={`${
                        plan.popular ? "btn-cta justify-between" : "btn-cta-ghost"
                      } mt-8 w-full`}
                    >
                      {billingInterval === "yearly"
                        ? `Get ${plan.name} — annual`
                        : `Get ${plan.name} — monthly`}
                      {plan.popular && (
                        <span className="btn-cta-icon">
                          <ArrowUpRight size={14} strokeWidth={2} />
                        </span>
                      )}
                    </Link>
                  </div>
                </Reveal>
              );
            })}
          </div>

          <Reveal>
            <div className="mt-8 rounded-[1.75rem] border border-mist/80 bg-cloud/80 p-6 md:flex md:items-center md:justify-between md:gap-8 md:p-8">
              <div className="flex items-start gap-4">
                <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-brand/10 text-brand">
                  <Plug size={20} strokeWidth={1.5} />
                </div>
                <div>
                  <p className="font-display font-semibold tracking-tight">
                    Clover delivery sync add-on
                  </p>
                  <p className="mt-1 max-w-2xl text-pretty text-sm font-light text-smoke">
                    Update one SyncMenu delivery menu and push changes to Clover
                    inventory, including connected delivery apps.
                  </p>
                </div>
              </div>
              <div className="mt-5 shrink-0 md:mt-0 md:text-right">
                <p className="tabular-nums">
                  <span className="font-display text-3xl font-extrabold tracking-tight">
                    $
                    {billingInterval === "yearly"
                      ? config.clover.pricing.annualMonthly
                      : config.clover.pricing.monthly}
                  </span>
                  <span className="text-sm text-smoke">/month</span>
                </p>
                <p className="mt-0.5 text-xs text-smoke">
                  {billingInterval === "yearly"
                    ? `billed annually ($${config.clover.pricing.annualMonthly * 12}/yr)`
                    : "added to your SyncMenu subscription"}
                </p>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {plans.map((plan) => (
                <Link
                  key={plan.id}
                  to={planSignupPath(plan.id, billingInterval, "clover")}
                  className="btn-cta-ghost"
                >
                  {plan.name} + Clover
                </Link>
              ))}
            </div>
            <p className="mt-3 text-center text-xs text-smoke">
              Add-on pricing is set by SyncMenu. Your account is enabled for
              Clover by the platform team after signup.
            </p>
          </Reveal>
        </div>
      </section>

      {/* FAQ */}
      <section className="section-pad bg-[#F3F5F8]">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <Reveal>
            <h2 className="font-display text-3xl font-bold tracking-[-0.03em] sm:text-5xl">
              Questions owners actually ask
            </h2>
          </Reveal>
          <div className="mt-14 grid gap-x-16 gap-y-12 md:grid-cols-2">
            {FAQS.map((f, i) => (
              <Reveal key={f.q} delay={(i % 2) * 60}>
                <div className="border-t border-mist pt-6">
                  <h3 className="font-display text-base font-semibold tracking-tight text-ink">
                    {f.q}
                  </h3>
                  <p className="mt-3 text-sm font-light leading-relaxed text-smoke">{f.a}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* Designers */}
      <section className="bg-white py-20 sm:py-24">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <Reveal>
            <div className="flex flex-col items-start justify-between gap-8 rounded-[2rem] border border-ink/8 bg-[#FAFBFC] px-8 py-12 md:flex-row md:items-center md:px-12">
              <div className="max-w-xl">
                <p className="font-display text-[11px] font-semibold uppercase tracking-[0.2em] text-ember">
                  Partner channel
                </p>
                <h2 className="mt-3 font-display text-2xl font-bold tracking-[-0.03em] text-ink sm:text-4xl">
                  Design menus for restaurants? Use SyncMenu free.
                </h2>
                <p className="mt-4 font-light text-smoke">
                  Create boards, invite the shop as a limited operator, and they
                  pay from $15/mo. You keep design control until either side
                  transfers.
                </p>
              </div>
              <Link
                to="/for-designers"
                className="group inline-flex shrink-0 items-center gap-3 rounded-full bg-ink py-2.5 pl-6 pr-2 text-sm font-semibold text-white transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] hover:bg-ink/90 active:scale-[0.98]"
              >
                For designers
                <span className="flex size-8 items-center justify-center rounded-full bg-white/15 transition-transform duration-300 group-hover:translate-x-0.5">
                  <ArrowUpRight size={14} strokeWidth={2} />
                </span>
              </Link>
            </div>
          </Reveal>
        </div>
      </section>

      {/* Closing CTA */}
      <section className="bg-white pb-24 sm:pb-32">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <Reveal>
            <div className="relative overflow-hidden rounded-[2rem] bg-brand px-8 py-16 text-center text-white sm:px-14 sm:py-20">
              <div
                aria-hidden
                className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-white/10"
              />
              <div
                aria-hidden
                className="pointer-events-none absolute -bottom-20 -left-10 h-72 w-72 rounded-full bg-ember/40"
              />
              <h2 className="relative font-display text-3xl font-extrabold tracking-[-0.03em] sm:text-5xl">
                Your menu, finally in one place.
              </h2>
              <p className="relative mx-auto mt-4 max-w-lg text-base font-light text-white/90">
                TVs live tonight. Clover connected in minutes. Delivery apps that
                follow when you're ready.
              </p>
              <Link
                to="/signup"
                className="group relative mt-9 inline-flex items-center gap-3 rounded-full bg-white py-2.5 pl-6 pr-2 text-sm font-semibold text-ember transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] hover:bg-cloud active:scale-[0.98]"
              >
                Start your 14-day free trial
                <span className="flex size-8 items-center justify-center rounded-full bg-brand/10 transition-transform duration-300 group-hover:translate-x-0.5">
                  <ArrowUpRight size={14} strokeWidth={2} className="text-brand" />
                </span>
              </Link>
            </div>
          </Reveal>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}
