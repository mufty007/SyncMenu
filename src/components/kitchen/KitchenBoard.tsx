import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { playChime } from "../../lib/chime";

export interface KitchenTicket {
  id: string;
  order_number: number;
  source: string;
  status: string;
  table_label: string | null;
  guest_label: string | null;
  notes: string;
  since: string;
  items: {
    id: string;
    name: string;
    qty: number;
    instructions: string;
    options: string[];
    round: number;
    ready: boolean;
  }[];
}

const LATE_MIN = 15;

/** Rings once when new items arrive, including a second round on an open order. */
export function useTicketChime(tickets: KitchenTicket[] | null, on: boolean) {
  const known = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!tickets) return;
    const ids = tickets.flatMap((t) => t.items.map((i) => i.id));
    if (on && known.current && ids.some((id) => !known.current!.has(id))) playChime();
    known.current = new Set(ids);
  }, [tickets, on]);
}

/** Tickets for the kitchen screen and the dashboard. Never shows prices. */
export default function KitchenBoard({
  tickets,
  busyId,
  disabled = false,
  onStatus,
}: {
  tickets: KitchenTicket[];
  busyId: string | null;
  disabled?: boolean;
  onStatus: (id: string, status: "ready" | "served") => void;
}) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);

  return (
    <div className="grid items-start gap-4 [grid-template-columns:repeat(auto-fill,minmax(17.5rem,1fr))]">
      {tickets.map((t) => {
        const mins = Math.max(0, Math.floor((now - new Date(t.since).getTime()) / 60_000));
        const ready = t.status === "ready";
        const late = !ready && mins >= LATE_MIN;
        const rounds = [...new Set(t.items.map((i) => i.round))];
        return (
          <article key={t.id} className="overflow-hidden rounded-3xl border border-mist bg-white text-ink">
            <header
              className={`flex items-start justify-between gap-3 px-5 py-3.5 ${
                ready ? "bg-live text-white" : late ? "bg-alert text-white" : "bg-mist"
              }`}
            >
              <div className="min-w-0">
                <h2 className="truncate text-xl font-semibold">
                  {t.table_label ? `Table ${t.table_label}` : t.guest_label || `Order #${t.order_number}`}
                </h2>
                <p className="text-sm">
                  #{t.order_number}
                  {t.source === "qr" ? " · Phone order" : ""}
                </p>
              </div>
              <p className="shrink-0 text-lg font-semibold tabular-nums">{ready ? "Ready" : `${mins} min`}</p>
            </header>
            <div className="px-5 pb-5 pt-3">
              {t.notes && <p className="mb-2 rounded-lg bg-amber/20 px-3 py-2 font-medium">{t.notes}</p>}
              {rounds.map((round) => (
                <div key={round}>
                  {(rounds.length > 1 || round > 1) && (
                    <p className="mt-2 text-sm font-medium text-smoke">Round {round}</p>
                  )}
                  <ul>
                    {t.items
                      .filter((i) => i.round === round)
                      .map((i) => (
                        <li key={i.id} className={`flex gap-2 py-1.5 text-lg leading-snug ${i.ready && !ready ? "text-smoke line-through" : ""}`}>
                          <span className="w-8 shrink-0 font-semibold tabular-nums">{i.qty}×</span>
                          <span className="min-w-0">
                            <span className="font-semibold">{i.name}</span>
                            {i.options.map((o, n) => (
                              <span key={n} className="block text-base">
                                {o}
                              </span>
                            ))}
                            {i.instructions && <span className="block text-base font-semibold text-ember">{i.instructions}</span>}
                          </span>
                        </li>
                      ))}
                  </ul>
                </div>
              ))}
              <button
                type="button"
                disabled={disabled || busyId === t.id}
                className={`${ready ? "btn-secondary" : "btn-primary"} mt-3 min-h-14 w-full text-base`}
                onClick={() => onStatus(t.id, ready ? "served" : "ready")}
              >
                <Check size={18} /> {ready ? "Handed over" : "Ready"}
              </button>
            </div>
          </article>
        );
      })}
    </div>
  );
}
