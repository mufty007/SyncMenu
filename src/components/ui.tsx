import type { ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import { ArrowLeft, type LucideIcon } from "lucide-react";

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
  tabs: { id: T; label: ReactNode }[];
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
