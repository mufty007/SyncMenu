import { useCallback, useEffect, useRef, useState } from "react";
import { History } from "lucide-react";
import { errorMessage } from "../../lib/feedback";
import { useLive } from "../../lib/live";
import { supabase } from "../../lib/supabase";
import { EmptyState, Notice, Pager, SearchBox, Skeletons } from "../ui";

interface Move {
  id: number;
  item_name: string;
  change: number;
  qty_after: number;
  reason: keyof typeof REASON;
  created_at: string;
}
const REASON = { sale: "Sold", return: "Put back", received: "Delivery", waste: "Waste", count: "Counted", import: "Imported" };
const SIZE = 25;

export default function StockHistory({ restaurantId }: { restaurantId: string }) {
  const [page, setPage] = useState(0);
  const [query, setQuery] = useState("");
  const [reason, setReason] = useState("");
  const [data, setData] = useState<{ rows: Move[]; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    let q = supabase.from("stock_moves").select("id, item_name, change, qty_after, reason, created_at", { count: "exact" }).eq("restaurant_id", restaurantId);
    const needle = query.trim().replace(/[%_\\]/g, "\\$&");
    if (needle) q = q.ilike("item_name", `%${needle}%`);
    if (reason) q = q.eq("reason", reason);
    const { data: rows, count, error: err } = await q.order("created_at", { ascending: false }).order("id", { ascending: false }).range(page * SIZE, page * SIZE + SIZE - 1);
    if (mine !== seq.current) return;
    setError(err ? errorMessage(err) : null);
    if (!err) setData({ rows: rows as Move[], total: count ?? 0 });
  }, [restaurantId, page, query, reason]);
  useLive(restaurantId, load, 30_000);
  useEffect(() => setPage(0), [query, reason]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3">
        <SearchBox label="Search history" value={query} onChange={setQuery} />
        <select className="input w-auto" aria-label="Reason" value={reason} onChange={(e) => setReason(e.target.value)}>
          <option value="">Every change</option>
          {Object.entries(REASON).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </div>
      {error && <Notice tone="red">{error}</Notice>}
      {!data ? (
        !error && <Skeletons count={1} className="h-80" />
      ) : (
        <div className="card overflow-hidden">
          {data.rows.length === 0 ? (
            <EmptyState icon={History} title={query || reason ? "Nothing matches" : "No changes yet"} hint={query || reason ? undefined : "Sales, deliveries, waste and counts show up here."} />
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr><th>Item</th><th>What happened</th><th className="text-right">Change</th><th className="text-right">Left</th><th className="text-right">When</th></tr>
                </thead>
                <tbody>
                  {data.rows.map((m) => (
                    <tr key={m.id}>
                      <td className="min-w-36 font-medium">{m.item_name}</td>
                      <td className="text-smoke">{REASON[m.reason] ?? m.reason}</td>
                      <td className={`text-right font-medium tabular-nums ${m.change > 0 ? "text-[#0f7a4a]" : ""}`}>{m.change > 0 ? `+${m.change}` : `−${Math.abs(m.change)}`}</td>
                      <td className="text-right tabular-nums">{m.qty_after}</td>
                      <td className="whitespace-nowrap text-right text-smoke">{new Date(m.created_at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</td>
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
