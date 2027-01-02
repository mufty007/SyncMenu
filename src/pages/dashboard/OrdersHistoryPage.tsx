import { Fragment, useCallback, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, ClipboardList, RefreshCw } from "lucide-react";
import LiveBoard from "../../components/orders/LiveBoard";
import PaymentsPanel from "../../components/PaymentsPanel";
import { EmptyState, PageHeader, Pill, Skeletons, Tabs, type Tone } from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { formatPrice } from "../../lib/format";
import { useLive } from "../../lib/live";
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
  submitted_at: string | null;
  completed_at: string | null;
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
  { id: "all", label: "All", status: null as string | null },
  { id: "active", label: "Active", status: "__active__" },
  { id: "completed", label: "Completed", status: "completed" },
  { id: "canceled", label: "Canceled", status: "canceled" },
];

export default function OrdersHistoryPage() {
  const { restaurant } = useAuth();
  const [rows, setRows] = useState<HistoryRow[] | null>(null);
  const [filter, setFilter] = useState("all");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  const seq = useRef(0);
  const load = useCallback(async () => {
    if (!restaurant) return;
    const mine = ++seq.current;
    setBusy(true);
    const f = FILTERS.find((x) => x.id === filter);
    if (f?.status === "__active__") {
      const { data, error } = await supabase
        .from("orders")
        .select("id, order_number, source, status, payment_status, guest_label, total, created_at, submitted_at, completed_at, floor_tables(label), order_items(id, kitchen_status)")
        .eq("restaurant_id", restaurant.id)
        .not("status", "in", '("completed","canceled")')
        .order("created_at", { ascending: false })
        .limit(100);
      if (mine !== seq.current) return;
      setBusy(false);
      // Keep the list on screen when a refresh fails.
      if (error) {
        setRows((prev) => prev ?? []);
        return;
      }
      setRows(
        ((data as unknown[]) ?? []).map((raw) => {
          const r = raw as HistoryRow & {
            floor_tables?: { label: string } | null;
            order_items?: { id: string; kitchen_status: string }[];
          };
          return {
            id: r.id,
            order_number: r.order_number,
            source: r.source,
            status: r.status,
            payment_status: r.payment_status,
            guest_label: r.guest_label,
            table_label: r.floor_tables?.label ?? null,
            total: Number(r.total),
            item_count: (r.order_items ?? []).filter((i) => i.kitchen_status !== "voided")
              .length,
            created_at: r.created_at,
            submitted_at: r.submitted_at,
            completed_at: r.completed_at,
          };
        })
      );
      return;
    }

    const { data, error } = await supabase.rpc("list_restaurant_orders", {
      p_restaurant_id: restaurant.id,
      p_limit: 100,
      p_status: f?.status ?? null,
    });
    if (mine !== seq.current) return;
    setBusy(false);
    if (error) {
      setRows((prev) => prev ?? []);
      return;
    }
    setRows((data as HistoryRow[]) ?? []);
  }, [restaurant, filter]);

  useLive(restaurant?.id, load, 20_000);

  // Opened from the board: show it in the list, with its items and payments.
  const history = useRef<HTMLHeadingElement>(null);
  function openFromBoard(id: string) {
    setFilter("active");
    setOpen(id);
    history.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  if (!restaurant) return null;

  return (
    <div>
      <PageHeader
        title="Orders"
        subtitle="Everything guests and staff have ordered. Open an order to see its items, payments and refunds."
        actions={
          <button className="btn-secondary" disabled={busy} onClick={() => void load()}>
            <RefreshCw size={15} className={busy ? "animate-spin" : ""} /> Refresh
          </button>
        }
      />
      <LiveBoard restaurantId={restaurant.id} currency={restaurant.currency} onOpen={openFromBoard} />
      <h2 ref={history} className="mb-2 scroll-mt-6 text-xl font-medium tracking-[-0.03em]">History</h2>
      <Tabs label="Show orders" tabs={FILTERS} value={filter} onChange={setFilter} />

      {rows === null && (
        <div className="mt-6 space-y-3">
          <Skeletons count={5} className="h-14" />
        </div>
      )}

      {rows && rows.length === 0 && (
        <div className="card mt-6">
          <EmptyState
            icon={ClipboardList}
            title={filter === "all" ? "No orders yet" : `No ${filter} orders`}
            hint={
              filter === "all"
                ? "Turn on ordering, then scan your QR code or open the POS app to send a test order."
                : "Orders show up here as their status changes."
            }
            action={
              filter === "all" && (
                <Link to="/app/ordering" className="btn-primary">
                  Set up ordering
                </Link>
              )
            }
          />
        </div>
      )}

      {rows && rows.length > 0 && (
        <div className="card mt-6 overflow-x-auto p-0">
          <table className="data-table">
            <thead>
              <tr>
                <th>Order</th>
                <th>Guest or table</th>
                <th>Status</th>
                <th>Payment</th>
                <th className="text-right">Total</th>
                <th>When</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <Fragment key={r.id}>
                <tr className="hover:bg-cloud/60">
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      className="-mx-2 flex min-h-10 items-center gap-1 rounded-lg px-2 font-medium"
                      aria-expanded={open === r.id}
                      aria-label={`Details of order ${r.order_number}`}
                      onClick={() => setOpen(open === r.id ? null : r.id)}
                    >
                      #{r.order_number}
                      <ChevronDown size={14} className={open === r.id ? "rotate-180" : ""} />
                    </button>
                    <p className="whitespace-nowrap text-xs text-smoke">
                      {SOURCES[r.source] ?? r.source} · {r.item_count} item{r.item_count === 1 ? "" : "s"}
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    {r.table_label ? `Table ${r.table_label}` : r.guest_label || "—"}
                  </td>
                  <td className="px-4 py-3">
                    <Pill tone={STATUS_TONES[r.status]}>{orderStatusLabel(r.status)}</Pill>
                  </td>
                  <td className="px-4 py-3">
                    <Pill tone={r.status === "canceled" && r.payment_status === "unpaid" ? "neutral" : PAY_TONES[r.payment_status]}>
                      {PAY_LABELS[r.payment_status] ?? r.payment_status}
                    </Pill>
                  </td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums">
                    {formatPrice(Number(r.total), restaurant.currency)}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-xs text-smoke">
                    {new Date(r.created_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}
                  </td>
                </tr>
                {open === r.id && (
                  <tr className="border-b border-mist bg-cloud/40">
                    <td colSpan={6} className="px-4 py-4">
                      <OrderDetails id={r.id} restaurantId={restaurant.id} currency={restaurant.currency} onChanged={load} />
                    </td>
                  </tr>
                )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function OrderDetails({ id, restaurantId, currency, onChanged }: { id: string; restaurantId: string; currency: string; onChanged: () => Promise<void> }) {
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
    <div className="grid gap-6 md:grid-cols-2">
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
      <div>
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
          onChanged={async () => {
            await Promise.all([load(), onChanged()]);
          }}
        />
      </div>
    </div>
  );
}
