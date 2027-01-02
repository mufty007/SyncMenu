import { useCallback, useEffect, useMemo, useState } from "react";
import { Boxes } from "lucide-react";
import { EmptyState, Notice, PageHeader } from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { errorMessage, toast } from "../../lib/feedback";
import { useLive } from "../../lib/live";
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
  /** Counts being typed. Anything else shows the live number. */
  const [counts, setCounts] = useState<Record<string, string>>({});
  /** Ticked, but not counted yet. Nothing is saved until there is a count. */
  const [starting, setStarting] = useState<Record<string, boolean>>({});
  const [receives, setReceives] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!restaurant) return;
    const { data, error: err } = await supabase.rpc("list_inventory", { p_restaurant_id: restaurant.id });
    if (err) setError(errorMessage(err));
    else setRows((data as Row[]) ?? []);
  }, [restaurant]);

  useEffect(() => {
    void load();
  }, [load]);
  // Sales change the counts while this page is open.
  useLive(restaurant?.id, load, 15_000);

  const visible = useMemo(() => {
    if (!rows) return [];
    const needle = query.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter((row) => row.name.toLowerCase().includes(needle) || row.menu.toLowerCase().includes(needle));
  }, [rows, query]);

  async function run(row: Row, call: PromiseLike<{ error: { message: string } | null }>, done: string) {
    setBusyId(row.id);
    setError(null);
    const { error: err } = await call;
    setBusyId(null);
    if (err) {
      setError(errorMessage(err));
      return;
    }
    toast(done);
    setReceives((current) => ({ ...current, [row.id]: "" }));
    setCounts(({ [row.id]: _typed, ...rest }) => rest);
    setStarting((current) => ({ ...current, [row.id]: false }));
    await load();
  }

  const save = (row: Row, tracked: boolean, qty: number) =>
    run(
      row,
      supabase.rpc("set_item_stock", { p_item_id: row.id, p_tracked: tracked, p_qty: qty }),
      tracked && qty === 0 ? `${row.name} is sold out` : tracked ? `${row.name}: ${qty} on hand` : `${row.name} is no longer counted`
    );

  const receive = (row: Row, qty: number) =>
    run(row, supabase.rpc("receive_item_stock", { p_item_id: row.id, p_qty: qty }), `Added ${qty} ${row.name}`);

  /** Turning counting on waits for a number, so the item stays on sale. */
  function track(row: Row, on: boolean) {
    if (row.stock_tracked) void save(row, false, row.stock_qty);
    else {
      setStarting((current) => ({ ...current, [row.id]: on }));
      setCounts((current) => ({ ...current, [row.id]: "" }));
    }
  }

  if (!restaurant) return null;
  return (
    <div>
      <PageHeader
        title="Inventory"
        subtitle="Receive stock or correct a count. At zero the item is sold out on the public page, POS app, and kitchen."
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
            <>
              <ul className="space-y-3 md:hidden">
                {visible.map((row) => {
                  const on = row.stock_tracked || Boolean(starting[row.id]);
                    const count = counts[row.id] ?? (on ? String(row.stock_qty) : "");
                  const incoming = receives[row.id] ?? "";
                  return (
                    <li key={row.id} className="card space-y-3 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="font-medium">{row.name}</p>
                          <p className="text-xs text-smoke">{row.menu}</p>
                        </div>
                        <p className="text-sm text-smoke">{row.available ? "On sale" : "Sold out"}</p>
                      </div>
                      <label className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={on}
                          disabled={busyId === row.id}
                          onChange={(e) => track(row, e.target.checked)}
                        />
                        Track stock
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          className="input min-w-0 flex-1"
                          type="number"
                          min={0}
                          aria-label={`On hand for ${row.name}`}
                          value={count}
                          disabled={!on || busyId === row.id}
                              placeholder={on ? "How many?" : "Not counted"}
                          onChange={(e) => setCounts((current) => ({ ...current, [row.id]: e.target.value }))}
                        />
                        <button
                          type="button"
                          className="btn-secondary"
                          disabled={!on || busyId === row.id || !/^\d+$/.test(count) || (row.stock_tracked && Number(count) === row.stock_qty)}
                          onClick={() => void save(row, true, Math.max(0, Number(count) || 0))}
                        >
                          Save
                        </button>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          className="input min-w-0 flex-1"
                          type="number"
                          min={1}
                          aria-label={`Receive ${row.name}`}
                          placeholder="Receive qty"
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
                            if (added > 0) void receive(row, added);
                          }}
                        >
                          Add
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            <div className="card hidden overflow-x-auto md:block">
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
                    const on = row.stock_tracked || Boolean(starting[row.id]);
                    const count = counts[row.id] ?? (on ? String(row.stock_qty) : "");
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
                            checked={on}
                            disabled={busyId === row.id}
                            onChange={(e) => track(row, e.target.checked)}
                          />
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <input
                              className="input w-32"
                              type="number"
                              min={0}
                              aria-label={`On hand for ${row.name}`}
                              value={count}
                              disabled={!on || busyId === row.id}
                              placeholder={on ? "How many?" : "Not counted"}
                              onChange={(e) => setCounts((current) => ({ ...current, [row.id]: e.target.value }))}
                            />
                            <button
                              type="button"
                              className="btn-secondary"
                              disabled={!on || busyId === row.id || !/^\d+$/.test(count) || (row.stock_tracked && Number(count) === row.stock_qty)}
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
                                if (added > 0) void receive(row, added);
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
            </>
          )}
        </div>
      )}
    </div>
  );
}
