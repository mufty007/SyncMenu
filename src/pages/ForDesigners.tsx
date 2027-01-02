import { Link } from "react-router-dom";
import { Check, Palette, Store, Wallet } from "lucide-react";
import { SiteFooter, SiteHeader } from "../components/SiteChrome";
import Reveal from "../components/Reveal";

const STEPS = [
  {
    icon: Store,
    title: "Add restaurants",
    body: "Create a client in your studio, pick a template or open the freeform canvas, and design the public menu and any TV boards they need.",
  },
  {
    icon: Palette,
    title: "You keep the design",
    body: "Templates, Studio, and brand stay with you. The shop edits items, prices, and takes orders on site.",
  },
  {
    icon: Wallet,
    title: "They pay SyncMenu",
    body: "The studio is free. Each restaurant can start on Free. TV boards are a paid add-on. You never put a card on file.",
  },
];

export default function ForDesigners() {
  return (
    <div className="marketing-shell">
      <SiteHeader />
      <main>
        <section className="sky -mt-[4.75rem] px-5 pb-40 pt-36 text-center sm:pb-52 sm:pt-44">
          <h1 className="headline mx-auto max-w-[16ch] text-[2.75rem] sm:text-6xl">
            You design the menus. They run the shop.
          </h1>
          <p className="mx-auto mt-6 max-w-[50ch] text-pretty text-base leading-relaxed text-ink/80 sm:text-lg">
            SyncMenu is free for menu designers. Add your restaurant clients, design their public menus, and hand them a
            simple login. They pay the monthly fee, not you. TV boards are an add-on they can turn on later.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link to="/signup?type=designer" className="btn-primary min-h-12 px-7 text-[15px]">
              Create a free studio
            </Link>
            <Link to="/login" className="btn-dark min-h-12 px-7 text-[15px]">
              Log in
            </Link>
          </div>
        </section>

        <section className="relative z-10 mx-auto -mt-24 grid max-w-6xl gap-4 px-5 pb-20 sm:-mt-32 sm:px-8 md:grid-cols-3">
          {STEPS.map((step, i) => (
            <Reveal key={step.title} delay={i * 70} className="h-full">
              <div className={`flex h-full min-h-72 flex-col rounded-[1.75rem] p-7 ${i === 1 ? "lit" : "bg-cloud"}`}>
                <span className="flex size-11 items-center justify-center rounded-full bg-white text-rust shadow-sm">
                  <step.icon size={20} />
                </span>
                <h2 className="mt-auto pt-10 text-xl font-medium tracking-[-0.03em]">{step.title}</h2>
                <p className={`mt-2 text-sm leading-relaxed ${i === 1 ? "text-ink" : "text-smoke"}`}>{step.body}</p>
              </div>
            </Reveal>
          ))}
        </section>

        <section>
          <div className="mx-auto max-w-6xl px-5 pb-24 sm:px-8">
            <Reveal>
              <div className="rounded-[2rem] bg-cloud p-8 sm:p-12">
                <h2 className="headline text-3xl sm:text-4xl">
                  Partner pricing for their shop
                </h2>
                <p className="mt-2 max-w-xl text-smoke">
                  Same product. Restaurant plans add higher limits. TV boards stay a paid add-on.
                </p>
                <ul className="mt-6 space-y-3 text-sm">
                  {[
                    "Start on Free with guest ordering",
                    "Restaurant plans add higher menu limits",
                    "TV boards at the monthly or yearly add-on price",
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
