import { Link } from "react-router-dom";
import { ArrowUpRight, Check, Palette, Store, Wallet } from "lucide-react";
import { SiteFooter, SiteHeader } from "../components/SiteChrome";
import Reveal from "../components/Reveal";

const STEPS = [
  {
    n: "01",
    icon: Store,
    title: "Add restaurants",
    body: "Create a client in your studio, pick a template or open the freeform canvas, and design every board they need.",
    tone: "bg-brand text-white",
  },
  {
    n: "02",
    icon: Palette,
    title: "You keep the design",
    body: "Templates, Studio, playlists, and brand stay with you. The shop edits items, prices, and pairs TVs on site.",
    tone: "bg-ink text-white",
  },
  {
    n: "03",
    icon: Wallet,
    title: "They pay SyncMenu",
    body: "The studio is free. Each restaurant subscribes from $15/month for two screens. You never put a card on file.",
    tone: "bg-cloud text-ink border border-mist",
  },
];

export default function ForDesigners() {
  return (
    <div className="marketing-shell grain">
      <SiteHeader />
      <main>
        <section className="border-b border-mist/70 bg-[radial-gradient(900px_420px_at_0%_0%,rgba(255,107,44,0.12),transparent_55%)]">
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-28">
            <Reveal>
              <span className="eyebrow">For menu designers</span>
              <h1 className="mt-5 max-w-3xl font-display text-4xl font-extrabold tracking-[-0.04em] text-ink sm:text-6xl">
                Design the boards. Let the restaurant run the shop.
              </h1>
              <p className="mt-5 max-w-2xl text-pretty text-lg font-light text-smoke">
                SyncMenu is free for studios. Add your restaurant clients, design
                their menus, and invite the owner with limited access — they pay
                a monthly restaurant fee, not you.
              </p>
              <div className="mt-9 flex flex-wrap gap-3">
                <Link to="/signup?type=designer" className="btn-cta">
                  Create a free studio
                  <span className="btn-cta-icon">
                    <ArrowUpRight size={14} strokeWidth={2} />
                  </span>
                </Link>
                <Link to="/login" className="btn-cta-ghost">
                  Log in
                </Link>
              </div>
            </Reveal>
          </div>
        </section>

        <section className="border-b border-mist bg-white">
          <div className="mx-auto grid max-w-6xl gap-4 px-4 py-16 sm:px-6 md:grid-cols-3">
            {STEPS.map((step, i) => (
              <Reveal key={step.title} delay={i * 70}>
                <div className={`h-full rounded-2xl p-6 ${step.tone}`}>
                  <p
                    className={`font-display text-3xl font-bold tracking-tight ${
                      step.tone.includes("text-white") ? "text-white/30" : "text-brand/35"
                    }`}
                  >
                    {step.n}
                  </p>
                  <div
                    className={`mt-4 flex size-10 items-center justify-center rounded-xl ${
                      step.tone.includes("text-white")
                        ? "bg-white/15 text-white"
                        : "bg-brand/10 text-brand"
                    }`}
                  >
                    <step.icon size={20} strokeWidth={1.75} />
                  </div>
                  <h2 className="mt-4 font-semibold">{step.title}</h2>
                  <p
                    className={`mt-2 text-sm leading-relaxed ${
                      step.tone.includes("text-white") ? "text-white/75" : "text-smoke"
                    }`}
                  >
                    {step.body}
                  </p>
                </div>
              </Reveal>
            ))}
          </div>
        </section>

        <section className="bg-cloud">
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
            <Reveal>
              <div className="rounded-2xl border border-mist bg-white p-8 sm:p-12">
                <h2 className="font-display text-3xl font-bold tracking-tight">
                  Partner pricing for their shop
                </h2>
                <p className="mt-2 max-w-xl text-smoke">
                  Same product, a little more screen room — designed shops usually
                  have a counter and a kitchen.
                </p>
                <ul className="mt-6 space-y-3 text-sm">
                  {[
                    "$15 / month — 2 screens",
                    "$30 / month — up to 6 screens",
                    "$99 / month — up to 12 screens",
                  ].map((line) => (
                    <li key={line} className="flex items-center gap-2">
                      <Check size={16} className="text-live" strokeWidth={2} /> {line}
                    </li>
                  ))}
                </ul>
                <Link to="/signup?type=designer" className="btn-primary mt-8 inline-flex">
                  Start designing free
                </Link>
              </div>
            </Reveal>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
