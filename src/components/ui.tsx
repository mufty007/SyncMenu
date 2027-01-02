import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link, NavLink } from "react-router-dom";
import { ArrowLeft, ChevronLeft, ChevronRight, MoreHorizontal, Search, X, type LucideIcon } from "lucide-react";

/* Building blocks shared by the owner dashboard and the platform console. */

export function PageHeader({
  title,
  subtitle,
  actions,
  back,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  back?: { to: string; label: string };
}) {
  return (
    <header className="mb-6">
      {back && (
        <Link to={back.to} className="btn-ghost -ml-3 mb-2">
          <ArrowLeft size={16} /> {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div className="min-w-0 max-w-2xl">
          <h1 className="page-title">{title}</h1>
          {subtitle && <p className="mt-1 text-sm leading-relaxed text-smoke">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}

/** Underlined filter tabs. */
export function Tabs<T extends string>({
  label,
  tabs,
  value,
  onChange,
}: {
  label: string;
  tabs: { id: T; label: ReactNode; count?: number }[];
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="tab-row">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          aria-pressed={value === t.id}
          className={`tab ${value === t.id ? "tab-active" : ""}`}
          onClick={() => onChange(t.id)}
        >
          {t.label}
          {t.count !== undefined && (
            <span className={`rounded-md px-1.5 py-0.5 text-xs tabular-nums ${value === t.id ? "bg-brand/12 text-rust" : "bg-mist/70 text-smoke"}`}>{t.count}</span>
          )}
        </button>
      ))}
    </div>
  );
}

/** The same tabs, for sections that are separate pages. */
export function NavTabs({ label, tabs }: { label: string; tabs: { to: string; label: string; end?: boolean }[] }) {
  return (
    <nav aria-label={label} className="tab-row mb-6">
      {tabs.map((t) => (
        <NavLink key={t.to} to={t.to} end={t.end} className={({ isActive }) => `tab ${isActive ? "tab-active" : ""}`}>
          {t.label}
        </NavLink>
      ))}
    </nav>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  hint,
  action,
}: {
  icon: LucideIcon;
  title: string;
  hint?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand/10 text-ember">
        <Icon size={26} strokeWidth={1.8} />
      </span>
      <p className="mt-4 text-base font-semibold">{title}</p>
      {hint && <p className="mt-1 max-w-sm text-sm leading-relaxed text-smoke">{hint}</p>}
      {action && <div className="mt-5 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

/** A card with a heading, an explanation and its controls. */
export function Section({
  title,
  hint,
  actions,
  children,
}: {
  title: ReactNode;
  hint?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className="card p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-xl flex-1 basis-60">
          <h2 className="text-base font-semibold">{title}</h2>
          {hint && <p className="mt-1 text-sm leading-relaxed text-smoke">{hint}</p>}
        </div>
        {actions}
      </div>
      {children && <div className="mt-5">{children}</div>}
    </section>
  );
}

export type Tone = "green" | "red" | "amber" | "blue" | "neutral";

const TONES: Record<Tone, string> = {
  green: "bg-live/12 text-[#0f7a4a]",
  red: "bg-alert/10 text-[#c22f35]",
  amber: "bg-amber/20 text-[#8a5200]",
  blue: "bg-[#2f6fed]/10 text-[#2458c4]",
  neutral: "bg-mist/70 text-smoke",
};

export function Pill({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${TONES[tone]}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {children}
    </span>
  );
}

export function Notice({
  tone = "neutral",
  children,
  className = "",
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      role={tone === "red" ? "alert" : "status"}
      className={`rounded-xl px-4 py-3 text-sm font-medium leading-relaxed ${TONES[tone]} ${className}`}
    >
      {children}
    </div>
  );
}

/** Grey shapes in the size of what is loading, so the page doesn't jump. */
export function Skeletons({ count = 3, className = "h-48" }: { count?: number; className?: string }) {
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} aria-hidden className={`skeleton ${className}`} />
      ))}
      <span role="status" className="sr-only">
        Loading
      </span>
    </>
  );
}

export function SearchBox({
  value,
  onChange,
  label,
  className = "",
}: {
  value: string;
  onChange: (text: string) => void;
  label: string;
  className?: string;
}) {
  return (
    <div className={`relative w-full sm:max-w-xs ${className}`}>
      <Search size={16} aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-smoke" />
      <input
        className="input pl-10"
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

/** "1–25 of 140" with back and next. Nothing to show when it all fits. */
export function Pager({
  page,
  size,
  total,
  onPage,
  className = "",
}: {
  page: number;
  size: number;
  total: number;
  onPage: (page: number) => void;
  className?: string;
}) {
  const pages = Math.ceil(total / size);
  if (pages < 2) return null;
  return (
    <nav aria-label="Pages" className={`flex items-center justify-between gap-3 px-4 py-2.5 text-sm text-smoke ${className}`}>
      <p className="tabular-nums">
        {page * size + 1}–{Math.min(total, (page + 1) * size)} of {total}
      </p>
      <div className="flex items-center gap-1">
        <button type="button" className="icon-btn" aria-label="Previous page" disabled={page === 0} onClick={() => onPage(page - 1)}>
          <ChevronLeft size={18} />
        </button>
        <span className="tabular-nums">
          Page {page + 1} of {pages}
        </span>
        <button type="button" className="icon-btn" aria-label="Next page" disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>
          <ChevronRight size={18} />
        </button>
      </div>
    </nav>
  );
}

/**
 * Slides in over the page. Not a native dialog: those sit above everything, so
 * they would hide toasts. Questions from askConfirm still open on top.
 */
export function SidePanel({
  title,
  subtitle,
  onClose,
  children,
  footer,
  wide = false,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const root = document.getElementById("root");
    // Everything behind it can't be reached by keyboard or screen reader.
    root?.setAttribute("inert", "");
    document.body.style.overflow = "hidden";
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector("dialog[open]")) return;
      // Otherwise the same key press also closes the question this may open.
      e.preventDefault();
      close.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      root?.removeAttribute("inert");
      document.body.style.overflow = "";
      before?.focus();
    };
  }, []);

  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="anim-fade absolute inset-0 bg-ink/40" onClick={() => close.current()} />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`panel-in relative flex h-dvh w-full flex-col bg-white shadow-2xl ${wide ? "sm:max-w-3xl" : "sm:max-w-lg"}`}
      >
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-mist py-4 pl-5 pr-3 sm:pl-6">
          <div className="min-w-0 pt-1">
            <h2 id={titleId} className="truncate text-lg font-semibold tracking-[-0.02em]">{title}</h2>
            {subtitle && <p className="mt-0.5 text-sm text-smoke">{subtitle}</p>}
          </div>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            <X size={19} />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">{children}</div>
        {footer && (
          <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-mist px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6">
            {footer}
          </footer>
        )}
      </div>
    </div>,
    document.body
  );
}

export interface RowAction {
  label: string;
  icon?: LucideIcon;
  danger?: boolean;
  onClick: () => void;
}

/** The "…" button at the end of a row. */
export function RowMenu({ label, actions }: { label: string; actions: RowAction[] }) {
  const [at, setAt] = useState<{ top: number; right: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!at) return;
    menu.current?.querySelector("button")?.focus();
    const close = () => setAt(null);
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && !button.current?.contains(t)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        close();
        button.current?.focus();
      }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      const all = Array.from(menu.current?.querySelectorAll("button") ?? []);
      const i = all.indexOf(document.activeElement as HTMLButtonElement);
      all[(i + (e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length]?.focus();
    };
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [at]);

  function toggle() {
    if (at) return setAt(null);
    const r = button.current!.getBoundingClientRect();
    const height = actions.length * 44 + 12;
    const below = r.bottom + 4 + height < window.innerHeight;
    setAt({ top: below ? r.bottom + 4 : Math.max(8, r.top - height - 4), right: window.innerWidth - r.right });
  }

  return (
    <>
      <button ref={button} type="button" className="icon-btn" aria-label={label} aria-haspopup="menu" aria-expanded={Boolean(at)} onClick={toggle}>
        <MoreHorizontal size={18} />
      </button>
      {at &&
        createPortal(
          <div ref={menu} role="menu" aria-label={label} className="fixed z-40 w-56 rounded-2xl border border-mist bg-white p-1.5 shadow-[0_16px_40px_rgba(31,41,51,0.16)]" style={at}>
            {actions.map(({ label: text, icon: Icon, danger, onClick }) => (
              <button
                key={text}
                type="button"
                role="menuitem"
                className={`flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium transition-colors ${danger ? "text-[#c22f35] hover:bg-alert/10" : "hover:bg-cloud"}`}
                onClick={() => {
                  setAt(null);
                  button.current?.focus();
                  onClick();
                }}
              >
                {Icon && <Icon size={17} className={danger ? "" : "text-smoke"} />}
                {text}
              </button>
            ))}
          </div>,
          document.body
        )}
    </>
  );
}
