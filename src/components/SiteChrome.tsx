import { useState } from "react";
import { Link } from "react-router-dom";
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

  return (
    <header className="sticky top-0 z-40 border-b border-mist/60 bg-white/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6 sm:py-3.5">
        <Link to="/" onClick={() => setOpen(false)} aria-label="SyncMenu home">
          <Logo size={30} />
        </Link>

        <nav className="hidden items-center gap-0.5 lg:flex">
          {NAV_LINKS.map(({ to, label }) => (
            <Link key={to} to={to} className="btn-ghost text-[13px]">
              {label}
            </Link>
          ))}
        </nav>

        <div className="hidden items-center gap-2 lg:flex">
          <Link to="/login" className="btn-ghost text-[13px]">
            Log in
          </Link>
          <Link to="/signup" className="btn-primary">
            Start free trial
          </Link>
        </div>

        <div className="flex items-center gap-2 lg:hidden">
          <Link to="/signup" className="btn-primary px-3 py-2 text-xs">
            Try free
          </Link>
          <button
            type="button"
            className="btn-ghost px-2 py-2"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>
      </div>

      {open && (
        <nav className="border-t border-mist bg-white px-4 py-3 lg:hidden">
          <ul className="space-y-1">
            {NAV_LINKS.map(({ to, label }) => (
              <li key={to}>
                <Link
                  to={to}
                  className="block rounded-xl px-3 py-2.5 text-sm font-medium text-ink hover:bg-cloud"
                  onClick={() => setOpen(false)}
                >
                  {label}
                </Link>
              </li>
            ))}
            <li>
              <Link
                to="/login"
                className="block rounded-xl px-3 py-2.5 text-sm font-medium text-ink hover:bg-cloud"
                onClick={() => setOpen(false)}
              >
                Log in
              </Link>
            </li>
          </ul>
        </nav>
      )}
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-mist bg-cloud">
      <div className="mx-auto flex max-w-6xl flex-col gap-10 px-4 py-12 sm:px-6 sm:py-14 lg:flex-row lg:justify-between">
        <div className="max-w-sm">
          <Logo size={24} />
          <p className="mt-3 text-sm leading-relaxed text-smoke">
            The menu system of record for independent restaurants. Edit once —
            TVs, Clover, delivery, and QR orders stay matched.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-10 sm:grid-cols-3 sm:gap-14">
          <div>
            <p className="text-sm font-semibold text-ink">Product</p>
            <ul className="mt-3 space-y-2 text-sm text-smoke">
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
            <p className="text-sm font-semibold text-ink">Company</p>
            <ul className="mt-3 space-y-2 text-sm text-smoke">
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
            <p className="text-sm font-semibold text-ink">Legal</p>
            <ul className="mt-3 space-y-2 text-sm text-smoke">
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
