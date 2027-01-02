import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Check, ChevronDown } from "lucide-react";
import BillingIntervalToggle from "../components/BillingIntervalToggle";
import PagePreview, { Phone } from "../components/hub/PagePreview";
import { BookingArt, CloverArt, CounterArt, LoyaltyArt, MapArt, SoldOutArt, StepArt, TvArt } from "../components/marketing/Art";
import FeeCalculator from "../components/marketing/FeeCalculator";
import OrderDemo from "../components/marketing/OrderDemo";
import Reveal from "../components/Reveal";
import { SiteFooter, SiteHeader } from "../components/SiteChrome";
import { planCheckoutPath, planSignupPath, type BillingInterval } from "../lib/billingParams";
import { DEMO_PAGES } from "../lib/demoPages";
import { HUB_TEMPLATES } from "../lib/hubTemplates";
import { usePlatformSettings } from "../lib/usePlatformSettings";

const STEPS = [
  {
    title: "Add your menu",
    body: "Type in what you sell, with prices and photos. Starter items are already there to swap out.",
  },
  {
    title: "Put the code on the cart",
    body: "Print the QR poster, or write your link to an NFC tag. Guests scan or tap. There's no app to download.",
  },
  {
    title: "Cook what comes in",
    body: "Orders show up on your phone or tablet with every size, extra and note. Mark them ready and the guest sees it.",
  },
];

const COUNTER = [
  ["Counter app", "Ring up walk-ups on any phone or tablet. Staff sign in with their own PIN."],
  ["Kitchen screen", "One queue for phone, counter and table orders. It can print tickets too."],
  ["Tables and tabs", "See who's seated, ready or waiting to pay. Split the bill at the end."],
  ["Reports and cash count", "Sales, tips, best sellers, and what should be in the drawer tonight."],
];

const faqs = (order: number, tip: number) => [
  {
    q: "What does it cost?",
    a: `Nothing a month on the Free plan. When a guest pays by card on their phone, SyncMenu takes ${order}¢, plus ${tip}¢ if they tip. Stripe charges its own card fee. Cash orders have no SyncMenu fee.`,
  },
  {
    q: "Do I need Stripe to start?",
    a: "No. Guests can order on their phone and pay you at the window with cash or your own card machine. Connect Stripe when you want them to pay as they order. The money goes to your Stripe account, not ours.",
  },
  {
    q: "Do guests need an app or an account?",
    a: "No. The menu, the order and the loyalty card all open in the phone's browser.",
  },
  {
    q: "We move around. How do guests find us?",
    a: "Your page shows where you are today and when you're open. Change it from your phone when you park. The link and QR code stay the same.",
  },
  {
    q: "What if the internet drops?",
    a: "The counter app keeps the order you're on and sends it when the connection is back. Nothing is charged twice.",
  },
  {
    q: "I have a sit-down restaurant. Is this for me?",
    a: "Yes. The counter app, kitchen screen, table plan and staff PINs work on every plan. Paid plans add more menus and storage.",
  },
];

const wrap = "mx-auto max-w-6xl px-5 sm:px-8";
const h2 = "headline text-[2rem] sm:text-[2.75rem]";
const lead = "text-pretty text-base leading-relaxed text-smoke";

function Perks({ items }: { items: string[] }) {
  return (
    <ul className="space-y-3">
      {items.map((perk) => (
        <li key={perk} className="flex items-start gap-2.5 text-sm">
          <Check size={16} strokeWidth={2.5} className="mt-0.5 shrink-0 text-rust" aria-hidden />
          {perk}
        </li>
      ))}
    </ul>
  );
}

function Feature({ title, body, className = "", children }: { title: string; body: string; className?: string; children?: ReactNode }) {
  return (
    <article className={`flex h-full flex-col justify-between gap-8 overflow-hidden rounded-[2rem] p-7 sm:p-8 ${className}`}>
      <div>
        <h3 className="text-xl font-medium tracking-[-0.03em]">{title}</h3>
        <p className="mt-2 max-w-[44ch] text-sm leading-relaxed text-ink/75">{body}</p>
      </div>
      {children}
    </article>
  );
}

export default function Landing() {
  const [billingInterval, setBillingInterval] = useState<BillingInterval>("monthly");
  const { config, plans } = usePlatformSettings();
  const yearly = billingInterval === "yearly";
  const { order_cents: orderCents, tip_cents: tipCents } = config.fees;
  const tvPrice = yearly ? config.tv.pricing.annualMonthly : config.tv.pricing.monthly;
  const cloverPrice = yearly ? config.clover.pricing.annualMonthly : config.clover.pricing.monthly;

  return (
    <div className="marketing-shell">
      <SiteHeader />

      <section className="sky -mt-[4.75rem] overflow-hidden pt-[4.75rem]">
        <div className={`${wrap} grid items-center gap-14 pb-20 pt-14 sm:pt-20 lg:grid-cols-[1fr_1.1fr] lg:gap-12 lg:pb-28`}>
          <div>
            <h1 className="headline text-[2.6rem] sm:text-6xl lg:text-[3.9rem]">Guests order from their phone. You keep cooking.</h1>
            <p className="mt-6 max-w-[46ch] text-pretty text-lg leading-relaxed text-ink/80">
              SyncMenu gives your food cart, truck or small restaurant one page where guests see the menu, order, pay and
              collect loyalty punches.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
              <Link to="/signup" className="btn-dark min-h-13 px-8 text-base">
                Start free
              </Link>
              <Link to="/#fees" className="inline-flex min-h-11 items-center gap-1.5 font-medium underline decoration-ink/30 underline-offset-4 hover:decoration-ink">
                See what you keep <ArrowRight size={16} aria-hidden />
              </Link>
            </div>
            <p className="mt-5 text-sm font-medium text-ink/80">$0 a month. {orderCents}¢ per card order. No SyncMenu fee on cash.</p>
          </div>
          <OrderDemo />
        </div>
      </section>

      <section id="how-it-works" className="scroll-mt-20 py-20 sm:py-28">
        <div className={`${wrap} grid gap-10 lg:grid-cols-[1fr_1.5fr] lg:gap-20`}>
          <Reveal>
            <h2 className={`${h2} lg:sticky lg:top-28`}>Taking orders by your next shift</h2>
          </Reveal>
          <ol className="divide-y divide-ink/10 border-y border-ink/10">
            {STEPS.map((s, i) => (
              <li key={s.title} className="grid grid-cols-[2.5rem_1fr] items-center gap-x-4 gap-y-5 py-7 sm:grid-cols-[3.5rem_1fr_auto] sm:gap-x-6">
                <span className="text-4xl font-medium leading-none tracking-[-0.05em] text-brand sm:text-5xl" aria-hidden>
                  {i + 1}
                </span>
                <div>
                  <h3 className="text-xl font-medium tracking-[-0.03em]">{s.title}</h3>
                  <p className="mt-2 max-w-[52ch] leading-relaxed text-smoke">{s.body}</p>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <StepArt step={i} />
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section id="templates" className="scroll-mt-20 overflow-hidden bg-cloud py-20 sm:py-28">
        <div className={`${wrap} flex flex-wrap items-end justify-between gap-6`}>
          <Reveal>
            <h2 className={`${h2} max-w-[18ch]`}>The link in your bio, built to take orders</h2>
            <p className={`${lead} mt-4 max-w-[52ch]`}>
              Start from one of {HUB_TEMPLATES.length} templates. Add your photo, your colour and your links, and share one short address everywhere.
            </p>
          </Reveal>
          <Link to="/signup" className="btn-dark min-h-12 px-7">Make your page</Link>
        </div>
        <ul className="scrollbar-none mt-12 flex snap-x scroll-px-5 gap-5 overflow-x-auto px-5 pb-12 sm:gap-7 sm:px-8 xl:justify-center" tabIndex={0} aria-label="Example pages">
          {DEMO_PAGES.map((page, i) => (
            <li key={page.name} className={`w-56 shrink-0 snap-start sm:w-60 xl:w-52 ${i % 2 ? "xl:mt-12" : ""}`}>
              <Phone>
                <PagePreview {...page} height={790} />
              </Phone>
              <p className="mt-5 text-center text-sm font-medium">{HUB_TEMPLATES.find((t) => t.id === page.template)?.name}</p>
            </li>
          ))}
        </ul>
      </section>

      <section id="features" className="scroll-mt-20 py-20 sm:py-28">
        <div className={wrap}>
          <Reveal>
            <h2 className={`${h2} max-w-[20ch]`}>One link does the work of five</h2>
          </Reveal>
          <div className="mt-10 grid gap-4 lg:grid-cols-6">
            <Reveal className="lg:col-span-4">
              <Feature
                className="lit-soft"
                title="Loyalty cards nobody leaves at home"
                body="Guests tap the tag on your cart and the card opens on their phone. Punches or points, your choice of reward. Staff scan it at the window."
              >
                <LoyaltyArt />
              </Feature>
            </Reveal>
            <Reveal className="lg:col-span-2" delay={70}>
              <Feature className="bg-cloud" title="Where you are today" body="Set today's spot and hours from your phone. Guests see it at the top of your page, with directions.">
                <MapArt />
              </Feature>
            </Reveal>
            <Reveal className="lg:col-span-2">
              <Feature className="bg-mist/60" title="Sold out in one tap" body="Switch it off and it's gone from every phone. Or set a count, and it switches off by itself at zero.">
                <SoldOutArt />
              </Feature>
            </Reveal>
            <Reveal className="lg:col-span-4" delay={70}>
              <article className="relative isolate flex h-full min-h-[24rem] flex-col justify-between gap-8 overflow-hidden rounded-[2rem] p-7 text-white sm:p-8">
                <img src="/demo/night-tacos.webp" alt="" loading="lazy" className="absolute inset-0 -z-20 size-full object-cover object-bottom" />
                <div className="absolute inset-0 -z-10 bg-gradient-to-b from-[#141b21]/90 via-[#141b21]/35 to-transparent" />
                <div>
                  <h3 className="text-xl font-medium tracking-[-0.03em]">Get booked for the next event</h3>
                  <p className="mt-2 max-w-[44ch] text-sm leading-relaxed text-white/85">
                    Birthdays, offices, weddings. People ask for a date and place on your page, and you accept or decline.
                  </p>
                </div>
                <BookingArt />
              </article>
            </Reveal>
          </div>
        </div>
      </section>

      <section id="fees" className="scroll-mt-20 bg-[#fff1e7] py-20 sm:py-28">
        <div className={`${wrap} grid items-center gap-12 lg:grid-cols-2 lg:gap-20`}>
          <Reveal>
            <h2 className={h2}>We take cents, not a percentage</h2>
            <p className="mt-5 max-w-[48ch] text-pretty leading-relaxed text-ink/80">
              SyncMenu takes {orderCents}¢ on each order a guest pays by card, and {tipCents}¢ more when they tip. It's the same{" "}
              {orderCents}¢ on a $5 taco or an $80 family order.
            </p>
            <ul className="mt-6 space-y-3">
              {[
                "Guests pay the menu price, with no SyncMenu charge added",
                "Payments go to your own Stripe account",
                "Refund an order and our fee goes back too",
              ].map((t) => (
                <li key={t} className="flex gap-3 font-medium">
                  <Check size={20} className="mt-0.5 shrink-0 text-rust" aria-hidden /> {t}
                </li>
              ))}
            </ul>
          </Reveal>
          <FeeCalculator orderCents={orderCents} tipCents={tipCents} />
        </div>
      </section>

      <section id="restaurants" className="scroll-mt-20 py-20 sm:py-28">
        <div className={`${wrap} grid items-center gap-12 lg:grid-cols-[1fr_1.5fr] lg:gap-x-16 lg:gap-y-14`}>
          <Reveal>
            <h2 className={h2}>Got a counter and a kitchen? Those are in there too.</h2>
            <p className={`${lead} mt-5 max-w-[44ch]`}>
              Everything runs from the same menu, on phones and tablets you already own. Change a price once and every screen
              follows.
            </p>
          </Reveal>
          <Reveal>
            <CounterArt />
          </Reveal>
          <dl className="grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:col-span-2 lg:grid-cols-4">
            {COUNTER.map(([title, body]) => (
              <div key={title} className="border-t-2 border-brand pt-4">
                <dt className="text-lg font-medium tracking-[-0.02em]">{title}</dt>
                <dd className="mt-2 text-sm leading-relaxed text-smoke">{body}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section id="pricing" className="scroll-mt-20 bg-cloud py-20 sm:py-28">
        <div className={wrap}>
          <Reveal>
            <h2 className={h2}>Free until you outgrow it</h2>
          </Reveal>
          <article className="sky sky-panel mt-10 grid gap-8 overflow-hidden rounded-[2.5rem] p-8 sm:p-12 lg:grid-cols-[1fr_1fr_auto] lg:items-center">
            <div>
              <h3 className="text-lg font-medium">Free</h3>
              <p className="mt-2 text-6xl font-medium tracking-[-0.06em] sm:text-7xl">$0</p>
              <p className="mt-2 text-sm font-medium">a month, for as long as you like</p>
            </div>
            <ul className="space-y-2.5 font-medium">
              {["Your page, QR code and guest ordering", "Loyalty cards and event bookings", "Counter app, kitchen screen and reports", "5 menus and 50 MB of photos"].map((t) => (
                <li key={t} className="flex gap-2.5">
                  <Check size={19} className="mt-0.5 shrink-0" aria-hidden /> {t}
                </li>
              ))}
            </ul>
            <Link to="/signup" className="btn-dark min-h-13 px-8 text-base">
              Start free
            </Link>
          </article>

          <div className="mt-14 flex flex-wrap items-end justify-between gap-5">
            <h3 className="headline text-2xl">Need more menus and photos?</h3>
            <BillingIntervalToggle value={billingInterval} onChange={setBillingInterval} />
          </div>
          <div className="mt-6 grid gap-4 md:grid-cols-3">
            {plans.map((plan) => (
              <article key={plan.id} className="flex flex-col rounded-[2rem] bg-white p-7">
                <h4 className="text-lg font-medium tracking-[-0.02em]">{plan.name}</h4>
                <p className="mt-1 min-h-10 text-sm text-smoke">{plan.tagline}</p>
                <p className="mt-4">
                  <span className="text-4xl font-medium tracking-[-0.05em] tabular-nums">${yearly ? plan.annualMonthly : plan.monthly}</span>
                  <span className="text-sm text-smoke"> a month</span>
                </p>
                <p className="mb-6 mt-1 text-sm text-smoke">
                  {yearly ? `$${plan.annualMonthly * 12} billed once a year` : `$${plan.annualMonthly} a month if you pay yearly`}
                </p>
                <Perks items={plan.perks} />
                <div className="mt-auto pt-7">
                <Link to={planCheckoutPath(plan.id, billingInterval)} className="btn-secondary min-h-12 w-full">
                  Get {plan.name}
                </Link>
                </div>
              </article>
            ))}
          </div>

          <h3 className="headline mt-16 text-2xl">Add-ons for paid plans</h3>
          <div className={`mt-6 grid gap-4 ${config.clover.enabled ? "lg:grid-cols-2" : ""}`}>
            <article className={`flex flex-col overflow-hidden rounded-[2rem] bg-white ${config.clover.enabled ? "" : "sm:flex-row-reverse [&>*]:flex-1"}`}>
              <TvArt />
              <div className="flex flex-1 flex-col items-start justify-center p-7 sm:p-8">
                <h4 className="text-xl font-medium tracking-[-0.03em]">TV menu boards</h4>
                <p className="mt-1 text-sm font-medium text-rust">${tvPrice} a month</p>
                <p className="mb-5 mt-3 max-w-[46ch] text-sm leading-relaxed text-smoke">Show the same menu on a TV. Price changes and sold-out items land in seconds.</p>
                {plans[0] && (
                  <Link to={planSignupPath(plans[0].id, billingInterval, "tv")} className="btn-secondary mt-auto min-h-11">
                    Add TV boards
                  </Link>
                )}
              </div>
            </article>
            {config.clover.enabled && (
              <article id="clover" className="flex scroll-mt-24 flex-col overflow-hidden rounded-[2rem] bg-white">
                <CloverArt />
                <div className="flex flex-1 flex-col items-start p-7 sm:p-8">
                  <h4 className="text-xl font-medium tracking-[-0.03em]">Clover sync</h4>
                  <p className="mt-1 text-sm font-medium text-rust">${cloverPrice} a month</p>
                  <p className="mb-5 mt-3 max-w-[50ch] text-sm leading-relaxed text-smoke">
                    Already on Clover? Edits here update your Clover menu. Uber Eats, DoorDash and Grubhub follow if they're linked
                    inside Clover.
                  </p>
                  {plans[0] && (
                    <Link to={planSignupPath(plans[0].id, billingInterval, "clover")} className="btn-secondary mt-auto min-h-11">
                      Add Clover sync
                    </Link>
                  )}
                </div>
              </article>
            )}
          </div>
        </div>
      </section>

      <section className="py-20 sm:py-28">
        <div className={`${wrap} grid gap-10 lg:grid-cols-[1fr_1.5fr] lg:gap-20`}>
          <div>
            <h2 className={h2}>Before you sign up</h2>
            <p className={`${lead} mt-4`}>Something else? We usually reply within one business day.</p>
            <Link to="/contact" className="btn-secondary mt-6 min-h-11">
              Ask us
            </Link>
          </div>
          <div className="divide-y divide-ink/10 border-y border-ink/10">
            {faqs(orderCents, tipCents).map((f, i) => (
              <details key={f.q} open={i === 0} className="group">
                <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 py-4 text-lg font-medium tracking-[-0.02em] [&::-webkit-details-marker]:hidden">
                  {f.q}
                  <ChevronDown size={18} className="shrink-0 text-smoke transition-transform duration-200 group-open:rotate-180" aria-hidden />
                </summary>
                <p className="max-w-[62ch] pb-6 leading-relaxed text-smoke">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className="px-3 pb-3">
        <div className="sky sky-panel overflow-hidden rounded-[2rem] px-6 py-20 text-center sm:rounded-[2.5rem] sm:py-28">
          <h2 className="headline mx-auto max-w-[17ch] text-4xl sm:text-6xl">Put your menu in every guest's hand</h2>
          <Link to="/signup" className="btn-dark mt-9 min-h-13 px-8 text-base">
            Start free
          </Link>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}
