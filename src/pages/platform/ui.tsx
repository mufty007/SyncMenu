import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Pill, type Tone } from "../../components/ui";

export { EmptyState, PageHeader } from "../../components/ui";

/* Shared building blocks for the platform (super-admin) console, so every
   page shares one header, stat card, status badge and empty-state style. */

export function StatCard({
  icon: Icon,
  label,
  value,
  hint,
  accent = false,
}: {
  icon: LucideIcon;
  label: string;
  value: ReactNode;
  hint?: string;
  accent?: boolean;
}) {
  return (
    <div className="card p-5">
      <div className="flex items-center justify-between">
        <p className="text-sm text-smoke">{label}</p>
        <span
          className={`flex h-8 w-8 items-center justify-center rounded-lg ${
            accent ? "bg-brand/10 text-brand" : "bg-cloud text-smoke"
          }`}
        >
          <Icon size={16} />
        </span>
      </div>
      <p className="mt-3 text-3xl font-semibold tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-xs text-smoke">{hint}</p>}
    </div>
  );
}

const STATUS_TONE: Record<string, Tone> = {
  active: "green",
  trialing: "amber",
  trial: "amber",
  suspended: "red",
  past_due: "amber",
  canceled: "neutral",
  cancelled: "neutral",
  none: "neutral",
  incomplete: "amber",
  sent: "green",
  sending: "amber",
  draft: "neutral",
};

const STATUS_LABEL: Record<string, string> = {
  past_due: "Past due",
  none: "No subscription",
};

/** Consistent pill for account/subscription status across every page. */
export function StatusBadge({ status }: { status: string | null | undefined }) {
  const key = (status ?? "none").toLowerCase();
  const tone = STATUS_TONE[key] ?? "neutral";
  const label = STATUS_LABEL[key] ?? (status ?? "none");
  return (
    <Pill tone={tone}>
      <span className="capitalize">{label}</span>
    </Pill>
  );
}

