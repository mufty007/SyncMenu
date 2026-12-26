import type { ReactNode } from "react";
import { formatPrice, timeAgo } from "../lib/format";
import { orderStatusLabel } from "../lib/orders";
import { optionNames } from "../lib/options";
import { isClosed, orderName, useOnline, type PosOrder } from "./api";
import { draftSubtotal, type Draft } from "./drafts";
import { ConfirmButton } from "./Ticket";

export default function OrdersScreen({
  orders,
  drafts,
  currency,
  busy,
  tableLabel,
  onOpen,
  onOpenDraft,
  onAccept,
  onServe,
}: {
  orders: PosOrder[];
  drafts: Draft[];
  currency: string;
  busy: boolean;
  tableLabel: (id: string | null) => string | null;
  onOpen: (o: PosOrder) => void;
  onOpenDraft: (d: Draft) => void;
  onAccept: (o: PosOrder, accept: boolean) => void;
  onServe: (o: PosOrder) => void;
}) {
  const off = !useOnline() || busy;
  const waiting = orders.filter((o) => o.status === "awaiting_acceptance").reverse();
  const open = orders.filter((o) => !isClosed(o) && o.status !== "awaiting_acceptance");
  const closed = orders.filter(isClosed);
  const owed = orders.filter((o) => Number(o.refund_due) > 0);
  const money = (n: number) => formatPrice(Number(n), currency);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-4">
      <div className="mx-auto max-w-4xl space-y-8">
        {waiting.length > 0 && (
          <Group title="Waiting for you" count={waiting.length}>
            <div className="grid gap-3 md:grid-cols-2">
              {waiting.map((o) => (
                <article key={o.id} className="flex flex-col rounded-3xl border-2 border-brand bg-white p-5">
                  <div className="flex items-baseline justify-between gap-3">
                    <h3 className="text-lg font-semibold">{orderName(o)}</h3>
                    <p className="font-semibold tabular-nums">{money(o.total)}</p>
                  </div>
                  <p className="text-sm text-smoke">
                    #{o.order_number}
                    {o.table_label && o.guest_label ? ` · ${o.guest_label}` : ""} · {timeAgo(o.created_at)} · Pays at the counter
                  </p>
                  <ul className="my-3 flex-1 space-y-1 text-[15px]">
                    {o.items.map((i) => (
                      <li key={i.id}>
                        <span className="font-semibold">{i.qty}×</span> {i.name}
                        {i.options.length > 0 && <span className="text-smoke"> ({optionNames(i.options)})</span>}
                        {i.instructions && <span className="block pl-6 text-sm font-medium text-ember">{i.instructions}</span>}
                      </li>
                    ))}
                  </ul>
                  {o.notes && <p className="mb-3 rounded-lg bg-amber/10 px-3 py-2 text-sm">{o.notes}</p>}
                  <div className="grid grid-cols-[1fr_2fr] gap-2">
                    <ConfirmButton label="Decline" confirm="Tap again" disabled={off} className="btn-secondary min-h-14" onConfirm={() => onAccept(o, false)} />
                    <button type="button" disabled={off} className="btn-primary min-h-14 text-base" onClick={() => onAccept(o, true)}>
                      Accept
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </Group>
        )}

        {owed.length > 0 && (
          <Group title="Refund needed" count={owed.length}>
            <List>
              {owed.map((o) => (
                <li key={o.id} className="flex">
                  <OrderButton o={o} money={money} onOpen={onOpen} />
                </li>
              ))}
            </List>
          </Group>
        )}

        {drafts.length > 0 && (
          <Group title="Not sent yet" count={drafts.length}>
            <List>
              {drafts.map((d) => (
                <li key={d.id}>
                  <button type="button" className="flex min-h-16 w-full items-center justify-between gap-3 px-4 py-2 text-left active:bg-cloud" onClick={() => onOpenDraft(d)}>
                    <span className="min-w-0">
                      <span className="block font-semibold">
                        {tableLabel(d.table_id) ? `Table ${tableLabel(d.table_id)}` : d.guest_label || "New order"}
                      </span>
                      <span className="block truncate text-sm text-smoke">{d.lines.map((l) => `${l.qty}× ${l.name}`).join(", ")}</span>
                    </span>
                    <span className="tabular-nums">{money(draftSubtotal(d))}</span>
                  </button>
                </li>
              ))}
            </List>
          </Group>
        )}

        <Group title="Open" count={open.length}>
          {open.length === 0 ? (
            <p className="text-smoke">No open orders.</p>
          ) : (
            <List>
              {open.map((o) => (
                <li key={o.id} className="flex items-center gap-2 pr-3">
                  <OrderButton o={o} money={money} onOpen={onOpen} />
                  {["submitted", "in_kitchen", "ready"].includes(o.status) && (
                    <button type="button" disabled={off} className={`${o.status === "ready" ? "btn-primary" : "btn-secondary"} min-h-12 shrink-0`} onClick={() => onServe(o)}>
                      Served
                    </button>
                  )}
                </li>
              ))}
            </List>
          )}
        </Group>

        {closed.length > 0 && (
          <Group title="Finished in the last 12 hours" count={closed.length}>
            <List>
              {closed.map((o) => (
                <li key={o.id} className="flex">
                  <OrderButton o={o} money={money} onOpen={onOpen} />
                </li>
              ))}
            </List>
          </Group>
        )}
      </div>
    </div>
  );
}

function OrderButton({ o, money, onOpen }: { o: PosOrder; money: (n: number) => string; onOpen: (o: PosOrder) => void }) {
  const refund = Number(o.refund_due) > 0;
  const pay = refund
    ? `Refund ${money(o.refund_due)}`
    : o.payment_status === "refunded"
      ? "Refunded"
      : o.status === "canceled"
        ? ""
        : Number(o.due) === 0
          ? "Paid"
          : `${money(o.due)} due`;
  return (
    <button type="button" className="flex min-h-16 min-w-0 flex-1 items-center justify-between gap-3 px-4 py-2 text-left active:bg-cloud" onClick={() => onOpen(o)}>
      <span className="min-w-0">
        <span className="block truncate font-semibold">{orderName(o)}</span>
        <span className="block truncate text-sm text-smoke">
          #{o.order_number} · {orderStatusLabel(o.status)} · {timeAgo(o.created_at)}
        </span>
      </span>
      <span className="shrink-0 text-right tabular-nums">
        <span className="block font-semibold">{money(o.total)}</span>
        <span className={`block text-sm ${refund || (Number(o.due) > 0 && o.status !== "canceled") ? "font-medium text-ember" : "text-smoke"}`}>{pay}</span>
      </span>
    </button>
  );
}

function Group({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 text-xl font-medium tracking-[-0.03em]">
        {title} <span className="font-normal text-smoke">{count}</span>
      </h2>
      {children}
    </section>
  );
}

const List = ({ children }: { children: ReactNode }) => (
  <ul className="divide-y divide-mist overflow-hidden rounded-3xl bg-white shadow-[0_1px_2px_rgba(31,41,51,0.05)]">{children}</ul>
);
