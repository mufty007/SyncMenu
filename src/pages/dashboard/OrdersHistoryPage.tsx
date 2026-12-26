import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ClipboardList, RefreshCw } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { formatPrice } from "../../lib/format";
import { orderStatusLabel, subscribeOrders } from "../../lib/orders";
import { supabase } from "../../lib/supabase";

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

  const load = useCallback(async () => {
    if (!restaurant) return;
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
      setBusy(false);
      if (error) {
        setRows([]);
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
    setBusy(false);
    if (error) {
      setRows([]);
      return;
    }
    setRows((data as HistoryRow[]) ?? []);
  }, [restaurant, filter]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!restaurant) return;
    return subscribeOrders(restaurant.id, () => void load());
  }, [restaurant, load]);

  if (!restaurant) return null;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Orders</h1>
          <p className="mt-1 text-sm text-smoke">History of QR and POS tickets.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/app/kitchen" className="btn-secondary">
            Kitchen board
          </Link>
          <Link to="/app/pos" className="btn-secondary">
            Point of sale
          </Link>
          <button className="btn-ghost" disabled={busy} onClick={() => void load()}>
            <RefreshCw size={14} className={busy ? "animate-spin" : ""} /> Refresh
          </button>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            className={filter === f.id ? "btn-primary" : "btn-ghost"}
            onClick={() => setFilter(f.id)}
          >
            {f.label}
          </button>
        ))}
      </div>

      {rows === null && (
        <div className="mt-10 flex justify-center">
          <div className="h-8 w-8 animate-spin rounded-full border-[3px] border-mist border-t-brand" />
        </div>
      )}

      {rows && rows.length === 0 && (
        <div className="card mt-8 flex flex-col items-center px-6 py-16 text-center">
          <ClipboardList size={28} className="text-smoke" />
          <p className="mt-3 font-medium">No orders yet</p>
          <p className="mt-1 max-w-sm text-sm text-smoke">
            Enable ordering and take a test order from the public QR or POS.
          </p>
          <Link to="/app/ordering" className="btn-primary mt-4">
            Ordering settings
          </Link>
        </div>
      )}

      {rows && rows.length > 0 && (
        <div className="card mt-6 overflow-hidden p-0">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-mist bg-cloud/50 text-xs uppercase tracking-wide text-smoke">
              <tr>
                <th className="px-4 py-3 font-medium">Order</th>
                <th className="px-4 py-3 font-medium">Guest / table</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Pay</th>
                <th className="px-4 py-3 font-medium text-right">Total</th>
                <th className="px-4 py-3 font-medium">When</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-mist last:border-0 hover:bg-cloud/40">
                  <td className="px-4 py-3">
                    <p className="font-medium">#{r.order_number}</p>
                    <p className="text-xs uppercase text-smoke">
                      {r.source} · {r.item_count} item{r.item_count === 1 ? "" : "s"}
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    {r.table_label ? `Table ${r.table_label}` : r.guest_label || "—"}
                  </td>
                  <td className="px-4 py-3">{orderStatusLabel(r.status)}</td>
                  <td className="px-4 py-3 capitalize">{r.payment_status}</td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums">
                    {formatPrice(Number(r.total), restaurant.currency)}
                  </td>
                  <td className="px-4 py-3 text-xs text-smoke">
                    {new Date(r.created_at).toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
