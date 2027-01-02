import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, ClipboardList } from "lucide-react";
import LiveBoard from "../../components/orders/LiveBoard";
import PaymentsPanel from "../../components/PaymentsPanel";
import { EmptyState, Notice, PageHeader, Pager, Pill, SearchBox, SidePanel, Skeletons, Tabs, type Tone } from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { formatPrice } from "../../lib/format";
import { errorMessage } from "../../lib/feedback";
import { useLive } from "../../lib/live";
import { useTabParam } from "../../lib/paging";
import { orderStatusLabel } from "../../lib/orders";
import { optionNames } from "../../lib/options";
import { supabase } from "../../lib/supabase";
import type { PosOrder } from "../../terminal/api";

interface HistoryRow {
  id: string;
  order_number: number;
  source: string;
  status: string;
  payment_status: string;
  guest_label: string | null;
  table_label: string | null;
  total: number;
  item_count: number;
  created_at: string;
}

const STATUS_TONES: Record<string, Tone> = {
  awaiting_acceptance: "amber",
  awaiting_payment: "amber",
  in_kitchen: "blue",
  ready: "green",
  served: "green",
};
const PAY_TONES: Record<string, Tone> = { paid: "green", partial: "amber", refunded: "neutral", unpaid: "amber" };
const PAY_LABELS: Record<string, string> = { paid: "Paid", partial: "Partly paid", refunded: "Refunded", unpaid: "Not paid" };
const SOURCES: Record<string, string> = { qr: "QR code", pos: "Counter" };

const FILTERS = [
  { id: "all", label: "Every order" },
  { id: "active", label: "Not finished" },
  { id: "completed", label: "Completed" },
  { id: "canceled", label: "Canceled" },
];
const SIZE = 25;

export default function OrdersPage() {
  const { restaurant } = useAuth();
  const [tab, setTab] = useTabParam(["live", "history"] as const);
  const [open, setOpen] = useState<{ id: string; title: string } | null>(null);
  if (!restaurant) return null;
  return (
    <div>
      <PageHeader title="Orders" subtitle="Open an order to see its items, payments and refunds." />
      <Tabs label="Orders" value={tab} onChange={setTab} tabs={[{ id: "live", label: "Right now" }, { id: "history", label: "History" }]} />
      <div className="mt-5">
        {tab === "live" ? (
          <LiveBoard key={restaurant.id} restaurantId={restaurant.id} currency={restaurant.currency} onOpen={(id, title) => setOpen({ id, title })} />
        ) : (
          <History key={restaurant.id} restaurantId={restaurant.id} currency={restaurant.currency} onOpen={(id, title) => setOpen({ id, title })} />
        )}
      </div>
      {open && (
        <SidePanel title={open.title} onClose={() => setOpen(null)}>
          <OrderDetails id={open.id} restaurantId={restaurant.id} currency={restaurant.currency} />
        </SidePanel>
      )}
    </div>
  );
}

function History({ restaurantId, currency, onOpen }: { restaurantId: string; currency: string; onOpen: (id: string, title: string) => void }) {
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [data, setData] = useState<{ rows: HistoryRow[]; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setPage(0), [filter, query]);

  const seq = useRef(0);
  const load = useCallback(async () => {
    const mine = ++seq.current;
    let q = supabase
      .from("orders")
      .select("id, order_number, source, status, payment_status, guest_label, total, created_at, floor_tables(label), order_items(kitchen_status)", { count: "exact" })
      .eq("restaurant_id", restaurantId);
    if (filter === "active") q = q.not("status", "in", '("completed","canceled")');
    else if (filter !== "all") q = q.eq("status", filter);
    const number = /^#?(\d{1,9})$/.exec(query.trim());
    if (number) q = q.eq("order_number", Number(number[1]));
    else if (query.trim()) q = q.ilike("guest_label", `%${query.trim().replace(/[%_\\]/g, "\\$&")}%`);
    const { data: list, count, error: err } = await q.order("created_at", { ascending: false }).range(page * SIZE, page * SIZE + SIZE - 1);
    if (mine !== seq.current) return;
    setError(err ? errorMessage(err) : null);
    // Keep the list on screen when a refresh fails.
    if (err) return;
    type Raw = Omit<HistoryRow, "table_label" | "item_count"> & { floor_tables: { label: string } | null; order_items: { kitchen_status: string }[] };
    setData({
      total: count ?? 0,
      rows: (list as unknown as Raw[]).map((r) => ({
        ...r,
        table_label: r.floor_tables?.label ?? null,
        item_count: r.order_items.filter((i) => i.kitchen_status !== "voided").length,
      })),
    });
  }, [restaurantId, filter, query, page]);
  useLive(restaurantId, load, 20_000);

  const narrowed = filter !== "all" || Boolean(query.trim());
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3">
        <SearchBox label="Order number or guest name" value={query} onChange={setQuery} />
        <select className="input w-auto" aria-label="Status" value={filter} onChange={(e) => setFilter(e.target.value)}>
          {FILTERS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
        </select>
      </div>
      {error && <Notice tone="red">{error}</Notice>}
      {!data ? (
        !error && <Skeletons count={1} className="h-96" />
      ) : (
        <div className="card overflow-hidden">
          {data.rows.length === 0 ? (
            <EmptyState
              icon={ClipboardList}
              title={narrowed ? "No matching orders" : "No orders yet"}
              hint={narrowed ? "Try another name, number or status." : "Turn on ordering, then scan your QR code or open the POS app to send a test order."}
              action={!narrowed && <Link to="/app/ordering" className="btn-primary">Set up ordering</Link>}
            />
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Guest or table</th>
                    <th>Status</th>
                    <th>Payment</th>
                    <th className="text-right">Total</th>
                    <th>When</th>
                    <th><span className="sr-only">Open</span></th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((r) => (
                    <tr key={r.id} className="relative transition-colors hover:bg-cloud/60">
                      <td>
                        <button type="button" className="font-semibold after:absolute after:inset-0" aria-label={`Open order ${r.order_number}`} onClick={() => onOpen(r.id, `Order #${r.order_number}`)}>
                          #{r.order_number}
                        </button>
                        <p className="whitespace-nowrap text-xs text-smoke">
                          {SOURCES[r.source] ?? r.source} · {r.item_count} item{r.item_count === 1 ? "" : "s"}
                        </p>
                      </td>
                      <td>{r.table_label ? `Table ${r.table_label}` : r.guest_label || "—"}</td>
                      <td><Pill tone={STATUS_TONES[r.status]}>{orderStatusLabel(r.status)}</Pill></td>
                      <td>
                        <Pill tone={r.status === "canceled" && r.payment_status === "unpaid" ? "neutral" : PAY_TONES[r.payment_status]}>
                          {PAY_LABELS[r.payment_status] ?? r.payment_status}
                        </Pill>
                      </td>
                      <td className="text-right font-semibold tabular-nums">{formatPrice(Number(r.total), currency)}</td>
                      <td className="whitespace-nowrap text-smoke">{new Date(r.created_at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</td>
                      <td className="w-10 pl-0 text-smoke"><ChevronRight size={17} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pager page={page} size={SIZE} total={data.total} onPage={setPage} className="border-t border-mist" />
        </div>
      )}
    </div>
  );
}

function OrderDetails({ id, restaurantId, currency }: { id: string; restaurantId: string; currency: string }) {
  const [order, setOrder] = useState<PosOrder | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { data, error: err } = await supabase.rpc("get_order_payments", { p_order_id: id });
    // One missed refresh shouldn't hide an order that's already showing.
    if (err) setError(err.message);
    else {
      setError(null);
      setOrder(data as PosOrder);
    }
  }, [id]);
  useLive(restaurantId, load, 20_000);

  if (error && !order) return <p role="alert" className="text-sm font-medium text-alert">{error}</p>;
  if (!order) return <p className="text-sm text-smoke">Loading…</p>;
  return (
    <div className="space-y-6">
      <ul className="space-y-1.5 text-sm">
        {order.items.map((i) => (
          <li key={i.id} className="flex justify-between gap-3">
            <span>
              <span className="font-semibold">{i.qty}×</span> {i.name}
              {i.options.length > 0 && <span className="text-smoke"> ({optionNames(i.options)})</span>}
            </span>
            <span className="tabular-nums">{formatPrice(Number(i.line_total), currency)}</span>
          </li>
        ))}
        {order.items.length === 0 && <li className="text-smoke">Every item was removed.</li>}
      </ul>
      <div className="border-t border-mist pt-5">
        {Number(order.refund_due) > 0 && (
          <p className="mb-2 rounded-lg bg-amber/10 px-3 py-2 text-sm font-medium">
            {formatPrice(Number(order.refund_due), currency)} was paid but isn't owed. Refund it below.
          </p>
        )}
        {order.payments.length === 0 && <p className="text-sm text-smoke">Nothing paid yet.</p>}
        <PaymentsPanel
          payments={order.payments}
          currency={currency}
          canRefund
          onRefund={async (paymentId, clientId, amount) => {
            const { data, error: err } = await supabase.rpc("refund_order_payment", {
              p_payment_id: paymentId,
              p_client_id: clientId,
              p_amount: amount,
            });
            if (err) throw new Error(err.message);
            return data as { refund_id: string; status: string };
          }}
          onChanged={load}
        />
      </div>
    </div>
  );
}
