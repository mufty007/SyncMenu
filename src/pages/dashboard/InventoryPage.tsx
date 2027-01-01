import { useCallback, useEffect, useState } from "react";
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

  const load = useCallback(async () => {
    if (!restaurant) return;
    const { data, error: err } = await supabase.rpc("list_inventory", { p_restaurant_id: restaurant.id });
    if (err) setError(errorMessage(err));
    else setRows((data as Row[]) ?? []);
  }, [restaurant]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(row: Row, tracked: boolean, qty: number) {
    const { error: err } = await supabase.rpc("set_item_stock", {
      p_item_id: row.id,
      p_tracked: tracked,
      p_qty: qty,
    });
    if (err) setError(errorMessage(err));
    else {
      toast("Saved");
      await load();
    }
  }

  if (!restaurant) return null;
  return (
    <div>
      <PageHeader title="Inventory" subtitle="Track a count. At zero the item is sold out on the menu, till and boards." />
      {error && <Notice tone="red">{error}</Notice>}
      {!rows ? (
        <p className="text-sm text-smoke">Loading…</p>
      ) : rows.length === 0 ? (
        <EmptyState icon={Boxes} title="No items yet" hint="Add menu items first, then set a count here." />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-mist text-left text-xs text-smoke">
              <tr>
                <th className="px-4 py-3 font-medium">Item</th>
                <th className="px-4 py-3 font-medium">Menu</th>
                <th className="px-4 py-3 font-medium">Track</th>
                <th className="px-4 py-3 font-medium">On hand</th>
                <th className="px-4 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-b border-mist last:border-0">
                  <td className="px-4 py-3 font-medium">{row.name}</td>
                  <td className="px-4 py-3 text-smoke">{row.menu}</td>
                  <td className="px-4 py-3">
                    <input
                      type="checkbox"
                      checked={row.stock_tracked}
                      onChange={(e) => void save(row, e.target.checked, row.stock_qty)}
                    />
                  </td>
                  <td className="px-4 py-3">
                    <input
                      className="input w-24"
                      type="number"
                      min={0}
                      defaultValue={row.stock_qty}
                      disabled={!row.stock_tracked}
                      onBlur={(e) => void save(row, row.stock_tracked, Math.max(0, Number(e.target.value) || 0))}
                    />
                  </td>
                  <td className="px-4 py-3 text-smoke">{row.available ? "On" : "Sold out"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
