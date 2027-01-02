import { useCallback, useState } from "react";
import { formatPrice, timeAgo } from "../../lib/format";
import { STAGE, stageItems, stageOf, type Stage } from "../../lib/kitchen";
import { useLive, useNow } from "../../lib/live";
import type { OrderWithItems } from "../../lib/orders";
import { supabase } from "../../lib/supabase";
import { LiveDot, StagePill } from "../StagePill";

const COLUMNS: { title: string; dot: Stage; stages: Stage[] }[] = [
  { title: "Waiting", dot: "waiting", stages: ["waiting", "paying"] },
  { title: "In the kitchen", dot: "cooking", stages: ["new", "cooking"] },
  { title: "Ready", dot: "ready", stages: ["ready"] },
  { title: "Served, to pay", dot: "served", stages: ["served"] },
];

/** What the counter and the kitchen are doing right now, for the dashboard. */
export default function LiveBoard({ restaurantId, currency, onOpen }: { restaurantId: string; currency: string; onOpen: (orderId: string, title: string) => void }) {
  const [orders, setOrders] = useState<OrderWithItems[] | null>(null);
  useNow(30_000);
  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("orders")
      .select("*, order_items(*), floor_tables(label)")
      .eq("restaurant_id", restaurantId)
      .not("status", "in", '("completed","canceled")')
      .order("created_at", { ascending: true })
      .limit(150);
    if (!error) setOrders((data as OrderWithItems[]) ?? []);
  }, [restaurantId]);
  useLive(restaurantId, load, 15_000);

  if (!orders) return <div className="skeleton h-40" />;
  const items = (o: OrderWithItems) => (o.order_items ?? []).filter((i) => i.kitchen_status !== "voided");
  const name = (o: OrderWithItems) => (o.floor_tables?.label ? `Table ${o.floor_tables.label}` : o.guest_label || `Order #${o.order_number}`);

  return (
    <section aria-label="Right now">
      <div className="mb-4 flex items-center justify-between gap-4">
        <p className="text-sm text-smoke">{orders.length === 0 ? "No open orders. New ones show up here by themselves." : `${orders.length} open order${orders.length === 1 ? "" : "s"}`}</p>
        <LiveDot restaurantId={restaurantId} />
      </div>
      <div className="grid grid-cols-2 items-start gap-3 lg:grid-cols-4">
        {COLUMNS.map((c) => {
          const list = orders.filter((o) => c.stages.includes(stageOf(o.status, stageItems(items(o)))));
          return (
            <div key={c.title} className={`min-w-0 rounded-3xl bg-cloud p-2 ${list.length ? "max-lg:col-span-2" : ""}`}>
              <h3 className="flex items-center gap-2 px-2.5 py-2 text-sm font-medium">
                <span className={`size-2.5 shrink-0 rounded-full ${STAGE[c.dot].dot}`} />
                <span className="truncate">{c.title}</span>
                <span className="ml-auto tabular-nums text-smoke">{list.length}</span>
              </h3>
              <ul className="scrollbar-none grid max-h-[calc(100dvh-20rem)] gap-2 overflow-y-auto sm:max-lg:grid-cols-2">
                {list.map((o) => (
                  <li key={o.id}>
                    <button type="button" className="w-full rounded-2xl bg-white p-3.5 text-left shadow-[0_1px_2px_rgba(31,41,51,0.05)] transition-shadow hover:shadow-md" onClick={() => onOpen(o.id, `Order #${o.order_number}`)}>
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="truncate font-medium">{name(o)}</span>
                        <span className="shrink-0 text-xs text-smoke">{timeAgo(o.created_at)}</span>
                      </span>
                      <span className="mt-1 line-clamp-2 text-sm text-smoke">
                        {items(o).map((i) => `${i.qty}× ${i.name}`).join(", ") || "Every item was removed"}
                      </span>
                      <span className="mt-2.5 flex items-center justify-between gap-2">
                        <StagePill status={o.status} items={items(o)} />
                        <span className="text-sm font-semibold tabular-nums">{formatPrice(Number(o.total), currency)}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}
