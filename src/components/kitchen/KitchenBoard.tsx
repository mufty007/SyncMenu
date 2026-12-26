import { useState } from "react";
import { Check, ChefHat, Clock, Flame, Undo2 } from "lucide-react";
import { STAGE, stageOf } from "../../lib/kitchen";
import { useNow } from "../../lib/live";
import Perforation from "../Perforation";
import type { KitchenStep, KitchenTicket } from "./useKitchen";

const SLOW_MIN = 8;
const LATE_MIN = 15;

const COLUMNS = [
  { stage: "new" as const, title: "New", empty: "New orders show up here by themselves." },
  { stage: "cooking" as const, title: "Cooking", empty: "Nothing on the go." },
  { stage: "ready" as const, title: "Ready", empty: "Finished orders wait here to be handed over." },
];

interface BoardProps {
  tickets: KitchenTicket[];
  disabled?: boolean;
  /** Each column scrolls by itself, for a screen that never scrolls. */
  fill?: boolean;
  /** itemIds null means the whole ticket. */
  onMove: (id: string, itemIds: string[] | null, to: KitchenStep) => void;
  onHandOver: (id: string) => void;
}

/** Tickets by stage, for the kitchen screen and the dashboard. Never shows prices. */
export default function KitchenBoard({ tickets, disabled = false, fill = false, onMove, onHandOver }: BoardProps) {
  const now = useNow();
  const [shown, setShown] = useState<(typeof COLUMNS)[number]["stage"]>("new");
  const byStage = (stage: string) => tickets.filter((t) => stageOf(t.status, t.items) === stage);

  return (
    <div className={fill ? "flex h-full min-h-0 flex-col" : ""}>
      <div role="group" aria-label="Show tickets" className="mb-3 grid shrink-0 grid-cols-3 gap-1 rounded-full bg-white p-1 md:hidden">
        {COLUMNS.map((c) => (
          <button
            key={c.stage}
            type="button"
            aria-pressed={shown === c.stage}
            onClick={() => setShown(c.stage)}
            className={`min-h-11 rounded-full text-sm font-medium ${shown === c.stage ? "bg-ink text-white" : "text-smoke"}`}
          >
            {c.title} {byStage(c.stage).length}
          </button>
        ))}
      </div>
      <div className={`grid gap-4 md:grid-cols-3 ${fill ? "min-h-0 flex-1" : "items-start"}`}>
        {COLUMNS.map((c) => {
          const list = byStage(c.stage);
          return (
            <section
              key={c.stage}
              aria-label={c.title}
              className={`@container flex min-h-0 min-w-0 flex-col ${shown === c.stage ? "" : "max-md:hidden"}`}
            >
              <h2 className="flex shrink-0 items-center gap-2.5 px-1 pb-3 max-md:hidden">
                <span className={`size-3 rounded-full ${STAGE[c.stage].dot}`} />
                <span className="text-lg font-medium tracking-[-0.02em]">{c.title}</span>
                <span className="rounded-full bg-white px-2.5 py-0.5 text-sm font-medium tabular-nums text-smoke">{list.length}</span>
              </h2>
              <div className={`grid content-start gap-3 @min-[36rem]:grid-cols-2 @min-[56rem]:grid-cols-3 ${fill ? "min-h-0 flex-1 overflow-y-auto pb-4" : ""}`}>
                {list.map((t) => (
                  <Ticket key={t.id} t={t} stage={c.stage} now={now} disabled={disabled} onMove={onMove} onHandOver={onHandOver} />
                ))}
                {list.length === 0 && (
                  <p className="col-span-full rounded-3xl border-2 border-dashed border-mist px-6 py-10 text-center text-sm text-smoke">{c.empty}</p>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

function Ticket({
  t,
  stage,
  now,
  disabled,
  onMove,
  onHandOver,
}: { t: KitchenTicket; stage: "new" | "cooking" | "ready"; now: number } & Pick<BoardProps, "disabled" | "onMove" | "onHandOver">) {
  const mins = Math.max(0, Math.floor((now - new Date(t.since).getTime()) / 60_000));
  const ready = stage === "ready";
  const rounds = [...new Set(t.items.map((i) => i.round))];
  const done = t.items.filter((i) => i.ready).length;
  const pace = ready || mins < SLOW_MIN ? "bg-cloud text-smoke" : mins < LATE_MIN ? "bg-amber/25 text-[#7a4800]" : "bg-alert text-white";
  const big = "min-h-14 text-base";

  return (
    <article className={`overflow-hidden rounded-3xl bg-white shadow-[0_1px_2px_rgba(31,41,51,0.05),0_12px_28px_-20px_rgba(31,41,51,0.35)] ${!ready && mins >= LATE_MIN ? "ring-2 ring-alert" : ""}`}>
      <header className="flex items-center gap-3 p-4 pb-3">
        <span className={`flex h-12 min-w-12 shrink-0 items-center justify-center rounded-full px-2 text-lg font-semibold text-white ${STAGE[stage].dot}`}>
          {t.table_label && t.table_label.length <= 4 ? t.table_label : <ChefHat size={20} />}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-lg font-semibold leading-6">
            {t.table_label ? `Table ${t.table_label}` : t.guest_label || `Order #${t.order_number}`}
          </h3>
          <p className="truncate text-sm text-smoke">
            #{t.order_number}
            {t.source === "qr" ? " · Phone order" : ""}
          </p>
        </div>
        <span className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[15px] font-semibold tabular-nums ${pace}`}>
          <Clock size={14} aria-hidden /> {mins} min
        </span>
      </header>
      {t.notes && <p className="mx-4 mb-2 rounded-2xl bg-amber/20 px-3.5 py-2.5 font-medium">{t.notes}</p>}
      {done > 0 && !ready && (
        <div className="mx-4 mb-1 flex items-center gap-3 text-sm text-smoke">
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-mist">
            <span className="block h-full rounded-full bg-live" style={{ width: `${(done / t.items.length) * 100}%` }} />
          </span>
          {done} of {t.items.length}
        </div>
      )}
      <div className="px-2 pb-3">
        {rounds.map((round) => (
          <div key={round}>
            {(rounds.length > 1 || round > 1) && <p className="px-2 pt-2 text-sm font-medium text-smoke">Round {round}</p>}
            <ul>
              {t.items
                .filter((i) => i.round === round)
                .map((i) => (
                  <li key={i.id}>
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={i.ready}
                      disabled={disabled}
                      className="flex min-h-12 w-full items-start gap-3 rounded-2xl px-2 py-2 text-left text-lg leading-snug active:bg-cloud disabled:opacity-60"
                      onClick={() => onMove(t.id, [i.id], i.ready ? "cooking" : "ready")}
                    >
                      <span className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border-2 ${i.ready ? "border-live bg-live text-white" : "border-mist"}`}>
                        {i.ready && <Check size={14} strokeWidth={3.5} aria-hidden />}
                      </span>
                      <span className={`min-w-0 ${i.ready && !ready ? "text-smoke line-through" : ""}`}>
                        <span className="font-semibold tabular-nums">{i.qty}×</span> <span className="font-medium">{i.name}</span>
                        {i.options.map((o, n) => (
                          <span key={n} className="block text-base text-smoke">
                            {o}
                          </span>
                        ))}
                        {i.instructions && <span className="block text-base font-semibold text-rust">{i.instructions}</span>}
                      </span>
                    </button>
                  </li>
                ))}
            </ul>
          </div>
        ))}
      </div>
      <Perforation />
      <div className="flex gap-2 p-4">
        {stage === "new" && (
          <>
            <button type="button" disabled={disabled} className={`btn-primary flex-1 px-3 ${big}`} onClick={() => onMove(t.id, null, "cooking")}>
              <Flame size={18} /> Start
            </button>
            <button type="button" disabled={disabled} className={`btn-secondary ${big}`} onClick={() => onMove(t.id, null, "ready")}>
              Ready
            </button>
          </>
        )}
        {stage === "cooking" && (
          <button type="button" disabled={disabled} className={`btn-go flex-1 ${big}`} onClick={() => onMove(t.id, null, "ready")}>
            <Check size={18} /> Ready
          </button>
        )}
        {ready && (
          <>
            <button type="button" disabled={disabled} className={`btn-dark flex-1 px-3 ${big}`} onClick={() => onHandOver(t.id)}>
              Handed over
            </button>
            <button type="button" disabled={disabled} aria-label="Back to cooking" title="Back to cooking" className={`btn-secondary w-14 px-0 ${big}`} onClick={() => onMove(t.id, null, "cooking")}>
              <Undo2 size={18} />
            </button>
          </>
        )}
      </div>
    </article>
  );
}
