import type { ReactNode } from "react";
import Perforation from "../components/Perforation";
import { StagePill } from "../components/StagePill";
import { formatPrice, timeAgo } from "../lib/format";
import { STAGE, stageItems, stageOf, type Stage } from "../lib/kitchen";
import { useNow } from "../lib/live";
import { optionNames } from "../lib/options";
import { isClosed, orderName, useOnline, type PosOrder } from "./api";
import { draftSubtotal, type Draft } from "./drafts";
import { ConfirmButton } from "./Ticket";

const orderStage = (o: PosOrder) => stageOf(o.status, stageItems(o.items));

const COLUMNS: { title: string; dot: Stage; stages: Stage[]; empty: string }[] = [
  { title: "In the kitchen", dot: "cooking", stages: ["new", "cooking"], empty: "Nothing being made." },
  { title: "Ready to serve", dot: "ready", stages: ["ready"], empty: "Orders the kitchen has finished show up here." },
  { title: "Served, to pay", dot: "served", stages: ["served"], empty: "Everyone has paid." },
];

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
  useNow(30_000);
  const off = !useOnline() || busy;
  const waiting = orders.filter((o) => o.status === "awaiting_acceptance").reverse();
  const open = orders.filter((o) => !isClosed(o)).reverse();
  const closed = orders.filter(isClosed);
  const owed = orders.filter((o) => Number(o.refund_due) > 0);
  const money = (n: number) => formatPrice(Number(n), currency);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-6 sm:px-5">
      <div className="space-y-8">
        {waiting.length > 0 && (
          <section>
            <Heading title="Waiting for you" count={waiting.length} dot="waiting" />
            <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
              {waiting.map((o) => (
                <article key={o.id} className="flex flex-col overflow-hidden rounded-3xl bg-white shadow-[0_14px_30px_-18px_rgba(228,80,26,0.5)] ring-2 ring-brand">
                  <div className="flex items-start justify-between gap-3 p-5 pb-0">
                    <div className="min-w-0">
                      <h3 className="truncate text-xl font-medium tracking-[-0.03em]">{orderName(o)}</h3>
                      <p className="text-sm text-smoke">
                        #{o.order_number}
                        {o.table_label && o.guest_label ? ` · ${o.guest_label}` : ""} · {timeAgo(o.created_at)}
                      </p>
                    </div>
                    <p className="text-right">
                      <span className="block text-xl font-semibold tabular-nums">{money(o.total)}</span>
                      <span className="text-sm text-smoke">Pays at the counter</span>
                    </p>
                  </div>
                  <ul className="flex-1 space-y-1.5 p-5 text-[15px]">
                    {o.items.map((i) => (
                      <li key={i.id}>
                        <span className="font-semibold tabular-nums">{i.qty}×</span> {i.name}
                        {i.options.length > 0 && <span className="text-smoke"> ({optionNames(i.options)})</span>}
                        {i.instructions && <span className="block pl-6 text-sm font-medium text-rust">{i.instructions}</span>}
                      </li>
                    ))}
                  </ul>
                  {o.notes && <p className="mx-5 mb-5 rounded-2xl bg-amber/20 px-4 py-2.5 text-sm font-medium">{o.notes}</p>}
                  <Perforation />
                  <div className="grid grid-cols-[1fr_2fr] gap-2 p-4">
                    <ConfirmButton label="Decline" confirm="Tap again" disabled={off} className="btn-secondary min-h-14 px-2" onConfirm={() => onAccept(o, false)} />
                    <button type="button" disabled={off} className="btn-primary min-h-14 text-base" onClick={() => onAccept(o, true)}>
                      Accept
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {owed.length > 0 && (
          <Group title="Refund needed" count={owed.length} dot="waiting">
            {owed.map((o) => (
              <li key={o.id} className="flex">
                <OrderButton o={o} money={money} onOpen={onOpen} />
              </li>
            ))}
          </Group>
        )}

        {drafts.length > 0 && (
          <Group title="Not sent yet" count={drafts.length} dot="waiting">
            {drafts.map((d) => (
              <li key={d.id}>
                <button type="button" className="flex min-h-16 w-full items-center justify-between gap-3 px-5 py-2.5 text-left active:bg-cloud" onClick={() => onOpenDraft(d)}>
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
          </Group>
        )}

        <div className="grid items-start gap-x-4 gap-y-8 lg:grid-cols-3">
          {COLUMNS.map((c) => {
            const list = open.filter((o) => c.stages.includes(orderStage(o)));
            return (
              <section key={c.title} className="min-w-0">
                <Heading title={c.title} count={list.length} dot={c.dot} />
                <ul className="grid gap-3 sm:max-lg:grid-cols-2">
                  {list.map((o) => (
                    <li key={o.id} className="rounded-3xl bg-white p-2 shadow-[0_1px_2px_rgba(31,41,51,0.05),0_12px_26px_-20px_rgba(31,41,51,0.4)]">
                      <button type="button" className="w-full rounded-2xl p-3 text-left active:bg-cloud" onClick={() => onOpen(o)}>
                        <span className="flex items-baseline justify-between gap-3">
                          <span className="truncate text-lg font-medium tracking-[-0.02em]">{orderName(o)}</span>
                          <span className="font-semibold tabular-nums">{money(o.total)}</span>
                        </span>
                        <span className="mt-0.5 flex justify-between gap-3 text-sm text-smoke">
                          <span>
                            #{o.order_number} · {timeAgo(o.created_at)}
                          </span>
                          <PayText o={o} money={money} />
                        </span>
                        <span className="mt-2.5 line-clamp-2 text-sm">{o.items.map((i) => `${i.qty}× ${i.name}`).join(", ") || "Every item was removed"}</span>
                        <span className="mt-3 block"><StagePill status={o.status} items={o.items} /></span>
                      </button>
                      {o.status !== "served" && (
                        <button type="button" disabled={off} className={`${c.dot === "ready" ? "btn-go" : "btn-secondary"} mt-1 min-h-12 w-full text-[15px]`} onClick={() => onServe(o)}>
                          Served
                        </button>
                      )}
                    </li>
                  ))}
                  {list.length === 0 && <li className="col-span-full rounded-3xl border-2 border-dashed border-mist px-5 py-8 text-center text-sm text-smoke">{c.empty}</li>}
                </ul>
              </section>
            );
          })}
        </div>

        {closed.length > 0 && (
          <Group title="Finished in the last 12 hours" count={closed.length} dot="done">
            {closed.map((o) => (
              <li key={o.id} className="flex">
                <OrderButton o={o} money={money} onOpen={onOpen} />
              </li>
            ))}
          </Group>
        )}
      </div>
    </div>
  );
}

function PayText({ o, money }: { o: PosOrder; money: (n: number) => string }) {
  const refund = Number(o.refund_due) > 0;
  const text = refund
    ? `Refund ${money(o.refund_due)}`
    : o.payment_status === "refunded"
      ? "Refunded"
      : o.status === "canceled"
        ? ""
        : Number(o.due) === 0
          ? "Paid"
          : `${money(o.due)} due`;
  const owes = refund || (Number(o.due) > 0 && o.status !== "canceled");
  return <span className={`shrink-0 tabular-nums ${owes ? "font-medium text-rust" : text === "Paid" ? "font-medium text-[#0f7a4a]" : ""}`}>{text}</span>;
}

function OrderButton({ o, money, onOpen }: { o: PosOrder; money: (n: number) => string; onOpen: (o: PosOrder) => void }) {
  return (
    <button type="button" className="flex min-h-16 min-w-0 flex-1 items-center justify-between gap-3 px-5 py-2.5 text-left active:bg-cloud" onClick={() => onOpen(o)}>
      <span className="min-w-0">
        <span className="block truncate font-medium">{orderName(o)}</span>
        <span className="block truncate text-sm text-smoke">
          #{o.order_number} · {o.status === "canceled" ? "Canceled" : "Completed"} · {timeAgo(o.created_at)}
        </span>
      </span>
      <span className="flex shrink-0 flex-col text-right text-sm text-smoke">
        <span className="text-base font-semibold tabular-nums text-ink">{money(o.total)}</span>
        <PayText o={o} money={money} />
      </span>
    </button>
  );
}

function Heading({ title, count, dot }: { title: string; count: number; dot: Stage }) {
  return (
    <h2 className="flex items-center gap-2.5 px-1 pb-3">
      <span className={`size-3 rounded-full ${STAGE[dot].dot}`} />
      <span className="text-lg font-medium tracking-[-0.02em]">{title}</span>
      <span className="rounded-full bg-white px-2.5 py-0.5 text-sm font-medium tabular-nums text-smoke">{count}</span>
    </h2>
  );
}

function Group({ title, count, dot, children }: { title: string; count: number; dot: Stage; children: ReactNode }) {
  return (
    <section>
      <Heading title={title} count={count} dot={dot} />
      <ul className="divide-y divide-mist overflow-hidden rounded-3xl bg-white shadow-[0_1px_2px_rgba(31,41,51,0.05)]">{children}</ul>
    </section>
  );
}
