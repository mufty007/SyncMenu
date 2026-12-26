import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Menu, X } from "lucide-react";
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
  const { pathname } = useLocation();

  return (
    <>
      <header className="pointer-events-none sticky top-0 z-40 px-3 pt-3 sm:px-5 sm:pt-4">
        <div className="pointer-events-auto mx-auto flex max-w-6xl items-center justify-between gap-3 max-lg:rounded-full max-lg:bg-white/85 max-lg:py-1.5 max-lg:pl-3 max-lg:pr-1.5 max-lg:shadow-[0_8px_30px_-12px_rgba(31,41,51,0.25)] max-lg:backdrop-blur-xl">
          <Link to="/" onClick={() => setOpen(false)} aria-label="SyncMenu home" className="rounded-full lg:bg-white/70 lg:px-3 lg:py-2 lg:backdrop-blur-xl">
            <Logo size={28} />
          </Link>

          <nav aria-label="Main" className="hidden items-center rounded-full bg-white/70 p-1 shadow-[0_8px_30px_-12px_rgba(31,41,51,0.2)] backdrop-blur-xl lg:flex">
            {NAV_LINKS.map(({ to, label }) => (
              <Link
                key={to}
                to={to}
                aria-current={pathname === to ? "page" : undefined}
                className={`flex min-h-10 items-center rounded-full px-4 text-sm font-medium transition-colors duration-200 hover:bg-white hover:text-ink ${
                  pathname === to ? "bg-white text-ink" : "text-ink/75"
                }`}
              >
                {label}
              </Link>
            ))}
          </nav>

          <div className="hidden items-center gap-1.5 lg:flex">
            <Link to="/login" className="flex min-h-10 items-center rounded-full bg-white/70 px-4 text-sm font-medium backdrop-blur-xl transition-colors hover:bg-white">
              Log in
            </Link>
            <Link to="/signup" className="btn-primary">
              Start free trial
            </Link>
          </div>

          <div className="flex items-center gap-2 lg:hidden">
            <Link to="/signup" className="btn-primary px-4">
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
                    className="block rounded-2xl px-4 py-3.5 text-lg font-medium tracking-[-0.02em] text-ink transition-colors hover:bg-cloud"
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
                  className="btn-primary min-h-12 w-full"
                  onClick={() => setOpen(false)}
                >
                  Start free trial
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
    <footer className="bg-white">
      <div className="mx-auto flex max-w-6xl flex-col gap-12 px-4 py-16 sm:px-6 sm:py-20 lg:flex-row lg:justify-between">
        <div className="max-w-sm">
          <Logo size={26} />
          <p className="mt-4 text-sm leading-relaxed text-smoke">
            One menu for your TVs, your counter, your kitchen and your guests' phones.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-10 sm:grid-cols-3 sm:gap-16">
          <div>
            <p className="text-sm font-medium">
              Product
            </p>
            <ul className="mt-4 space-y-2.5 text-sm text-smoke">
              <li>
                <Link to="/#features" className="transition-colors hover:text-rust">
                  Features
                </Link>
              </li>
              <li>
                <Link to="/#how-it-works" className="transition-colors hover:text-rust">
                  How it works
                </Link>
              </li>
              <li>
                <Link to="/#clover" className="transition-colors hover:text-rust">
                  Clover sync
                </Link>
              </li>
              <li>
                <Link to="/#pricing" className="transition-colors hover:text-rust">
                  Pricing
                </Link>
              </li>
            </ul>
          </div>
          <div>
            <p className="text-sm font-medium">
              Company
            </p>
            <ul className="mt-4 space-y-2.5 text-sm text-smoke">
              <li>
                <Link to="/for-designers" className="transition-colors hover:text-rust">
                  For designers
                </Link>
              </li>
              <li>
                <Link to="/contact" className="transition-colors hover:text-rust">
                  Contact
                </Link>
              </li>
              <li>
                <Link to="/signup" className="transition-colors hover:text-rust">
                  Start free trial
                </Link>
              </li>
            </ul>
          </div>
          <div>
            <p className="text-sm font-medium">
              Legal
            </p>
            <ul className="mt-4 space-y-2.5 text-sm text-smoke">
              <li>
                <Link to="/privacy" className="transition-colors hover:text-rust">
                  Privacy
                </Link>
              </li>
              <li>
                <Link to="/terms" className="transition-colors hover:text-rust">
                  Terms
                </Link>
              </li>
            </ul>
          </div>
        </div>
      </div>
      <div className="border-t border-mist/60">
        <p className="mx-auto max-w-6xl px-4 py-6 text-sm text-smoke sm:px-6">
          Menus in sync. © {new Date().getFullYear()} SyncMenu
        </p>
      </div>
    </footer>
  );
}
