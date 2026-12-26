import { useEffect, useState } from "react";
import TableSeat, { formatElapsed, tableStatusFromOrder, TableStatusLegend } from "../components/pos/TableSeat";
import { formatPrice } from "../lib/format";
import { orderStatusLabel } from "../lib/orders";
import { isClosed, type PosOrder, type TerminalBootstrap } from "./api";
import type { Draft } from "./drafts";
import { Sheet } from "./ui";

type Table = TerminalBootstrap["tables"][number];

export default function TablesScreen({
  boot,
  orders,
  drafts,
  onOpenOrder,
  onOpenDraft,
  onNew,
  onClear,
}: {
  boot: TerminalBootstrap;
  orders: PosOrder[];
  drafts: Draft[];
  onOpenOrder: (o: PosOrder) => void;
  onOpenDraft: (d: Draft) => void;
  onNew: (t: Table) => void;
  onClear: (t: Table) => void;
}) {
  const [choosing, setChoosing] = useState<string | null>(null);
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 20_000);
    return () => clearInterval(t);
  }, []);
  const money = (n: number) => formatPrice(n, boot.restaurant.currency);
  const width = boot.canvas?.width || 1200;
  const height = boot.canvas?.height || 800;

  const at = (t: Table) => ({
    live: orders.filter((o) => o.table_id === t.id && !isClosed(o)),
    unsent: drafts.filter((d) => d.table_id === t.id && !d.order_id),
  });

  function open(t: Table) {
    const { live, unsent } = at(t);
    if (live.length + unsent.length === 0 && t.status !== "dirty") onNew(t);
    else if (live.length === 1 && unsent.length === 0) onOpenOrder(live[0]);
    else if (unsent.length === 1 && live.length === 0) onOpenDraft(unsent[0]);
    else setChoosing(t.id);
  }

  if (boot.tables.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
        <p className="text-lg font-semibold">No tables yet</p>
        <p className="mt-1 text-smoke">Lay out your room under Floor in your dashboard and it'll show up here.</p>
      </div>
    );
  }

  const chosen = boot.tables.find((t) => t.id === choosing);
  const chosenAt = chosen && at(chosen);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
      <TableStatusLegend />
      <div className="min-h-0 flex-1 overflow-auto rounded-3xl border border-mist bg-white">
        <div className="relative mx-auto min-w-[44rem]" style={{ aspectRatio: `${width} / ${height}`, maxWidth: `calc((100dvh - 10rem) * ${width / height})` }}>
          {boot.tables.map((t) => {
            const { live, unsent } = at(t);
            const ready = live.find((o) => o.status === "ready");
            const unpaid = live.find((o) => o.payment_status !== "paid");
            const lead = ready ?? unpaid ?? live[0];
            const waiting = live.some((o) => o.status === "awaiting_acceptance");
            const due = live.reduce((n, o) => n + Number(o.due), 0);
            const oldest = live.map((o) => o.created_at).sort()[0];
            return (
              <div
                key={t.id}
                className="absolute flex origin-[50%_36px] -translate-x-1/2 -translate-y-9 flex-col items-center lg:scale-125"
                style={{
                  left: `${((Number(t.x) + Number(t.w) / 2) / width) * 100}%`,
                  top: `${((Number(t.y) + Number(t.h) / 2) / height) * 100}%`,
                }}
              >
                <TableSeat
                  table={t}
                  status={tableStatusFromOrder({
                    tableStatus: live.length ? "occupied" : t.status === "dirty" ? "dirty" : "open",
                    orderStatus: lead?.status,
                    paymentStatus: lead?.payment_status,
                  })}
                  elapsed={formatElapsed(oldest)}
                  onClick={() => open(t)}
                />
                {waiting ? (
                  <span className="rounded-full bg-brand px-2 text-xs font-semibold text-white">Accept order</span>
                ) : due > 0 ? (
                  <span className="text-xs font-semibold tabular-nums">
                    {money(due)}
                    {live.length > 1 ? ` · ${live.length} orders` : ""}
                  </span>
                ) : unsent.length > 0 ? (
                  <span className="text-xs font-semibold text-ember">Not sent</span>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>

      {chosen && chosenAt && (
        <Sheet title={`Table ${chosen.label}`} onClose={() => setChoosing(null)}>
          <div className="space-y-2">
            {chosenAt.live.map((o) => (
              <button key={o.id} type="button" className="btn-secondary min-h-16 w-full justify-between" onClick={() => onOpenOrder(o)}>
                <span className="text-left">
                  <span className="block font-semibold">
                    #{o.order_number}
                    {o.guest_label ? ` · ${o.guest_label}` : ""}
                  </span>
                  <span className="text-sm text-smoke">{orderStatusLabel(o.status)}</span>
                </span>
                <span className="font-semibold tabular-nums">{Number(o.due) > 0 ? money(Number(o.due)) : "Paid"}</span>
              </button>
            ))}
            {chosenAt.unsent.map((d) => (
              <button key={d.id} type="button" className="btn-secondary min-h-16 w-full justify-between" onClick={() => onOpenDraft(d)}>
                <span className="font-semibold">Order not sent yet</span>
                <span className="text-sm text-smoke">
                  {d.lines.length} {d.lines.length === 1 ? "item" : "items"}
                </span>
              </button>
            ))}
            {chosen.status === "dirty" && chosenAt.live.length === 0 && (
              <button
                type="button"
                className="btn-secondary min-h-14 w-full"
                onClick={() => {
                  onClear(chosen);
                  setChoosing(null);
                }}
              >
                Table is cleared
              </button>
            )}
            <button type="button" className="btn-primary min-h-14 w-full" onClick={() => onNew(chosen)}>
              Start a new order
            </button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
