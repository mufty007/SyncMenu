import { useState } from "react";
import { StagePill } from "../components/StagePill";
import TableSeat, { tableLook, tableStatusLabel, TableStatusLegend, type TableVisualStatus } from "../components/pos/TableSeat";
import { formatPrice } from "../lib/format";
import { useNow } from "../lib/live";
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
  const now = useNow(20_000);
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

  const looks = new Map(boot.tables.map((t) => [t.id, tableLook(t.status === "dirty" ? "dirty" : "open", at(t).live)]));
  const counts: Partial<Record<TableVisualStatus, number>> = {};
  for (const l of looks.values()) counts[l.status] = (counts[l.status] ?? 0) + 1;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 px-3 pb-4 sm:px-5">
      <TableStatusLegend counts={counts} />
      <ul className="grid min-h-0 flex-1 grid-cols-2 content-start gap-3 overflow-y-auto pb-2 md:hidden">
        {boot.tables.map((t) => {
          const { live, unsent } = at(t);
          const status = looks.get(t.id)!.status;
          const due = live.reduce((n, o) => n + Number(o.due), 0);
          return (
            <li key={t.id}>
              <button type="button" className="flex min-h-24 w-full flex-col items-start rounded-3xl bg-white p-4 text-left shadow-sm" onClick={() => open(t)}>
                <span className="text-lg font-semibold">Table {t.label}</span>
                <span className="mt-1 text-sm text-smoke">{tableStatusLabel(status)}</span>
                {due > 0 && <span className="mt-auto pt-2 text-sm font-semibold tabular-nums">{money(due)}</span>}
                {unsent.length > 0 && due === 0 && <span className="mt-auto pt-2 text-sm font-medium text-rust">Not sent</span>}
              </button>
            </li>
          );
        })}
      </ul>
      <div className="min-h-0 flex-1 overflow-auto rounded-[2rem] bg-mist/45 p-4 ring-1 ring-mist/70 max-md:hidden">
        <div className="relative mx-auto w-full min-w-[32rem] md:min-w-0" style={{ aspectRatio: `${width} / ${height}`, maxWidth: `calc((100dvh - 11rem) * ${width / height})` }}>
          {boot.tables.map((t) => {
            const { live, unsent } = at(t);
            const status = looks.get(t.id)!.status;
            const due = live.reduce((n, o) => n + Number(o.due), 0);
            const oldest = live.map((o) => o.created_at).sort()[0];
            const mins = oldest ? Math.max(0, Math.floor((now - new Date(oldest).getTime()) / 60_000)) : 0;
            return (
              <div
                key={t.id}
                className="absolute flex flex-col items-center"
                style={{
                  left: `${(Number(t.x) / width) * 100}%`,
                  top: `${(Number(t.y) / height) * 100}%`,
                }}
              >
                <TableSeat table={t} size="md" status={status} note={oldest ? (mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)}h ${mins % 60}m`) : null} onClick={() => open(t)} />
                <span className="pointer-events-none absolute left-1/2 top-full -mt-1 -translate-x-1/2 whitespace-nowrap text-xs font-semibold tabular-nums">
                  {status === "waiting" ? (
                    <span className="rounded-full bg-amber px-2 py-0.5">Accept order</span>
                  ) : due > 0 ? (
                    `${money(due)}${live.length > 1 ? ` · ${live.length} orders` : ""}`
                  ) : unsent.length > 0 ? (
                    <span className="text-rust">Not sent</span>
                  ) : null}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {chosen && chosenAt && (
        <Sheet title={`Table ${chosen.label}`} onClose={() => setChoosing(null)}>
          <div className="space-y-2">
            {chosenAt.live.map((o) => (
              <button key={o.id} type="button" className="btn-secondary min-h-16 w-full justify-between rounded-3xl py-3" onClick={() => onOpenOrder(o)}>
                <span className="text-left">
                  <span className="block font-semibold">
                    #{o.order_number}
                    {o.guest_label ? ` · ${o.guest_label}` : ""}
                  </span>
                  <span className="mt-1 block"><StagePill status={o.status} items={o.items} /></span>
                </span>
                <span className="font-semibold tabular-nums">{Number(o.due) > 0 ? money(Number(o.due)) : "Paid"}</span>
              </button>
            ))}
            {chosenAt.unsent.map((d) => (
              <button key={d.id} type="button" className="btn-secondary min-h-16 w-full justify-between rounded-3xl py-3" onClick={() => onOpenDraft(d)}>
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
