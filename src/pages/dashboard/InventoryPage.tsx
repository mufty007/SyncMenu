import { useCallback, useEffect, useMemo, useState } from "react";
import { Boxes } from "lucide-react";
import { EmptyState, Notice, PageHeader } from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { errorMessage, toast } from "../../lib/feedback";
import { supabase } from "../../lib/supabase";

interface Row {
  id: string;
  name: string;
  menu: string;
  available: boolean;
  stock_tracked: boolean;
  stock_qty: number;
}

export default function InventoryPage() {
  const { restaurant } = useAuth();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [receives, setReceives] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!restaurant) return;
    const { data, error: err } = await supabase.rpc("list_inventory", { p_restaurant_id: restaurant.id });
    if (err) setError(errorMessage(err));
    else {
      const next = (data as Row[]) ?? [];
      setRows(next);
      setCounts(Object.fromEntries(next.map((row) => [row.id, String(row.stock_qty)])));
    }
  }, [restaurant]);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(() => {
    if (!rows) return [];
    const needle = query.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter((row) => row.name.toLowerCase().includes(needle) || row.menu.toLowerCase().includes(needle));
  }, [rows, query]);

  async function save(row: Row, tracked: boolean, qty: number) {
    setBusyId(row.id);
    setError(null);
    const { error: err } = await supabase.rpc("set_item_stock", {
      p_item_id: row.id,
      p_tracked: tracked,
      p_qty: qty,
    });
    setBusyId(null);
    if (err) setError(errorMessage(err));
    else {
      toast(tracked && qty === 0 ? `${row.name} is sold out` : "Saved");
      setReceives((current) => ({ ...current, [row.id]: "" }));
      await load();
    }
  }

  if (!restaurant) return null;
  return (
    <div>
      <PageHeader
        title="Inventory"
        subtitle="Receive stock or correct a count. At zero the item is sold out on the menu, till and boards."
      />
      {error && <Notice tone="red">{error}</Notice>}
      {!rows ? (
        <p className="text-sm text-smoke">Loading…</p>
      ) : rows.length === 0 ? (
        <EmptyState icon={Boxes} title="No items yet" hint="Add menu items first, then set a count here." />
      ) : (
        <div className="space-y-4">
          <input
            className="input max-w-sm"
            type="search"
            placeholder="Search items"
            aria-label="Search items"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {visible.length === 0 ? (
            <EmptyState icon={Boxes} title="No matching items" hint="Try a different name or menu." />
          ) : (
            <div className="card overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-mist text-left text-xs text-smoke">
                  <tr>
                    <th className="px-4 py-3 font-medium">Item</th>
                    <th className="px-4 py-3 font-medium">Track</th>
                    <th className="px-4 py-3 font-medium">On hand</th>
                    <th className="px-4 py-3 font-medium">Receive</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((row) => {
                    const count = counts[row.id] ?? String(row.stock_qty);
                    const incoming = receives[row.id] ?? "";
                    return (
                      <tr key={row.id} className="border-b border-mist last:border-0">
                        <td className="px-4 py-3">
                          <p className="font-medium">{row.name}</p>
                          <p className="text-xs text-smoke">{row.menu}</p>
                        </td>
                        <td className="px-4 py-3">
                          <input
                            type="checkbox"
                            aria-label={`Track ${row.name}`}
                            checked={row.stock_tracked}
                            disabled={busyId === row.id}
                            onChange={(e) => void save(row, e.target.checked, row.stock_qty)}
                          />
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <input
                              className="input w-24"
                              type="number"
                              min={0}
                              aria-label={`On hand for ${row.name}`}
                              value={count}
                              disabled={!row.stock_tracked || busyId === row.id}
                              onChange={(e) => setCounts((current) => ({ ...current, [row.id]: e.target.value }))}
                            />
                            <button
                              type="button"
                              className="btn-secondary"
                              disabled={!row.stock_tracked || busyId === row.id || Number(count) === row.stock_qty}
                              onClick={() => void save(row, true, Math.max(0, Number(count) || 0))}
                            >
                              Save
                            </button>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <input
                              className="input w-20"
                              type="number"
                              min={1}
                              aria-label={`Receive ${row.name}`}
                              placeholder="Qty"
                              value={incoming}
                              disabled={busyId === row.id}
                              onChange={(e) => setReceives((current) => ({ ...current, [row.id]: e.target.value }))}
                            />
                            <button
                              type="button"
                              className="btn-secondary"
                              disabled={busyId === row.id || !(Number(incoming) > 0)}
                              onClick={() => {
                                const added = Math.max(0, Math.floor(Number(incoming) || 0));
                                void save(row, true, row.stock_qty + added);
                              }}
                            >
                              Add
                            </button>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-smoke">{row.available ? "On" : "Sold out"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
