import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, Menu, X } from "lucide-react";
import Logo from "./Logo";

const NAV_LINKS = [
  { to: "/#features", label: "Features" },
  { to: "/#how-it-works", label: "How it works" },
  { to: "/#clover", label: "Clover" },
  { to: "/#pricing", label: "Pricing" },
  { to: "/for-designers", label: "For designers" },
  { to: "/contact", label: "Contact" },
];

export function SiteHeader() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <header className="pointer-events-none sticky top-0 z-40 px-3 pt-3 sm:px-5 sm:pt-4">
        <div className="pointer-events-auto mx-auto flex max-w-6xl items-center justify-between gap-3 rounded-full border border-white/60 bg-white/75 px-3 py-2 shadow-[0_8px_40px_rgba(31,41,51,0.08)] backdrop-blur-xl sm:px-4">
          <Link to="/" onClick={() => setOpen(false)} aria-label="SyncMenu home" className="pl-1">
            <Logo size={28} />
          </Link>

          <nav className="hidden items-center gap-0.5 lg:flex">
            {NAV_LINKS.map(({ to, label }) => (
              <Link
                key={to}
                to={to}
                className="rounded-full px-3 py-1.5 text-[13px] font-medium text-smoke transition-colors duration-200 hover:bg-cloud hover:text-ink"
              >
                {label}
              </Link>
            ))}
          </nav>

          <div className="hidden items-center gap-2 lg:flex">
            <Link
              to="/login"
              className="rounded-full px-3 py-1.5 text-[13px] font-medium text-smoke transition-colors hover:text-ink"
            >
              Log in
            </Link>
            <Link to="/signup" className="btn-cta text-[13px]">
              Start free trial
              <span className="btn-cta-icon">
                <ArrowUpRight size={14} strokeWidth={2} />
              </span>
            </Link>
          </div>

          <div className="flex items-center gap-2 lg:hidden">
            <Link to="/signup" className="btn-primary rounded-full px-3.5 py-2 text-xs">
              Try free
            </Link>
            <button
              type="button"
              className="inline-flex size-10 items-center justify-center rounded-full bg-cloud text-ink transition-colors hover:bg-mist"
              aria-label={open ? "Close menu" : "Open menu"}
              aria-expanded={open}
              onClick={() => setOpen((v) => !v)}
            >
              {open ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>
      </header>

      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            className="absolute inset-0 bg-ink/40 backdrop-blur-md"
            aria-label="Close menu"
            onClick={() => setOpen(false)}
          />
          <nav className="absolute inset-x-3 top-20 rounded-[1.75rem] border border-white/50 bg-white/95 p-5 shadow-[0_24px_80px_rgba(31,41,51,0.2)] backdrop-blur-xl">
            <ul className="space-y-1">
              {NAV_LINKS.map(({ to, label }, i) => (
                <li
                  key={to}
                  className="reveal reveal-visible"
                  style={{ transitionDelay: `${80 + i * 40}ms` }}
                >
                  <Link
                    to={to}
                    className="block rounded-2xl px-4 py-3.5 font-display text-lg font-semibold tracking-tight text-ink transition-colors hover:bg-cloud"
                    onClick={() => setOpen(false)}
                  >
                    {label}
                  </Link>
                </li>
              ))}
              <li className="pt-3">
                <Link
                  to="/login"
                  className="block rounded-2xl px-4 py-3 text-sm font-medium text-smoke hover:bg-cloud hover:text-ink"
                  onClick={() => setOpen(false)}
                >
                  Log in
                </Link>
              </li>
              <li className="pt-1">
                <Link
                  to="/signup"
                  className="btn-cta w-full justify-between"
                  onClick={() => setOpen(false)}
                >
                  Start free trial
                  <span className="btn-cta-icon">
                    <ArrowUpRight size={14} strokeWidth={2} />
                  </span>
                </Link>
              </li>
            </ul>
          </nav>
        </div>
      )}
    </>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-mist/70 bg-white">
      <div className="mx-auto flex max-w-6xl flex-col gap-12 px-4 py-16 sm:px-6 sm:py-20 lg:flex-row lg:justify-between">
        <div className="max-w-sm">
          <Logo size={26} />
          <p className="mt-4 text-sm leading-relaxed text-smoke">
            The menu system of record for independent restaurants. Edit once —
            TVs, Clover, delivery, and QR orders stay matched.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-10 sm:grid-cols-3 sm:gap-16">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-smoke">
              Product
            </p>
            <ul className="mt-4 space-y-2.5 text-sm text-ink/80">
              <li>
                <Link to="/#features" className="transition-colors hover:text-brand">
                  Features
                </Link>
              </li>
              <li>
                <Link to="/#how-it-works" className="transition-colors hover:text-brand">
                  How it works
                </Link>
              </li>
              <li>
                <Link to="/#clover" className="transition-colors hover:text-brand">
                  Clover sync
                </Link>
              </li>
              <li>
                <Link to="/#pricing" className="transition-colors hover:text-brand">
                  Pricing
                </Link>
              </li>
            </ul>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-smoke">
              Company
            </p>
            <ul className="mt-4 space-y-2.5 text-sm text-ink/80">
              <li>
                <Link to="/for-designers" className="transition-colors hover:text-brand">
                  For designers
                </Link>
              </li>
              <li>
                <Link to="/contact" className="transition-colors hover:text-brand">
                  Contact
                </Link>
              </li>
              <li>
                <Link to="/signup" className="transition-colors hover:text-brand">
                  Start free trial
                </Link>
              </li>
            </ul>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-smoke">
              Legal
            </p>
            <ul className="mt-4 space-y-2.5 text-sm text-ink/80">
              <li>
                <Link to="/privacy" className="transition-colors hover:text-brand">
                  Privacy
                </Link>
              </li>
              <li>
                <Link to="/terms" className="transition-colors hover:text-brand">
                  Terms
                </Link>
              </li>
            </ul>
          </div>
        </div>
      </div>
      <div className="border-t border-mist/60">
        <p className="mx-auto max-w-6xl px-4 py-5 text-xs text-smoke sm:px-6">
          Menus in sync. © {new Date().getFullYear()} SyncMenu
        </p>
      </div>
    </footer>
  );
}
