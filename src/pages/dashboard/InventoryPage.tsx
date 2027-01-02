import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Boxes, CircleSlash, Download, PackagePlus, Pencil, Plus, Tag, Trash2, Upload } from "lucide-react";
import ImportPanel from "../../components/inventory/ImportPanel";
import ItemPanel, { type MenuChoice } from "../../components/inventory/ItemPanel";
import ItemPhoto from "../../components/inventory/ItemPhoto";
import StockHistory from "../../components/inventory/StockHistory";
import StockPanel, { type StockAction } from "../../components/inventory/StockPanel";
import { EmptyState, Notice, PageHeader, Pager, Pill, RowMenu, SearchBox, Skeletons, Tabs, type RowAction } from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { downloadCsv } from "../../lib/csv";
import { askConfirm, errorMessage, toast } from "../../lib/feedback";
import { formatPrice } from "../../lib/format";
import { exportRows, isLow, itemState, type StockItem } from "../../lib/inventory";
import { useLive } from "../../lib/live";
import { usePaged, useTabParam } from "../../lib/paging";
import { supabase } from "../../lib/supabase";

const VIEWS = ["all", "low", "out", "uncounted", "history"] as const;
type View = (typeof VIEWS)[number];
type BulkAction = "on_sale" | "sold_out" | "stop_counting" | "delete";

const IN_VIEW: Record<Exclude<View, "history">, (i: StockItem) => boolean> = {
  all: () => true,
  low: isLow,
  out: (i) => !i.available,
  uncounted: (i) => !i.stock_tracked,
};
const count = (n: number) => `${n} item${n === 1 ? "" : "s"}`;

export default function InventoryPage() {
  const { restaurant } = useAuth();
  const [items, setItems] = useState<StockItem[] | null>(null);
  const [menus, setMenus] = useState<MenuChoice[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useTabParam<View>(VIEWS);
  const [query, setQuery] = useState("");
  const [menuId, setMenuId] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [panel, setPanel] = useState<
    { kind: "item"; item: StockItem | null } | { kind: "stock"; item: StockItem; action: StockAction } | { kind: "import" } | null
  >(null);
  const restaurantId = restaurant?.id;
  const [params, setParams] = useSearchParams();
  const adding = params.get("add") === "1";
  useEffect(() => {
    // Waits for the menus, which the form needs to start with.
    if (!adding || !items) return;
    setParams({}, { replace: true });
    if (menus.length) setPanel({ kind: "item", item: null });
  }, [adding, items, menus.length, setParams]);

  const load = useCallback(async () => {
    if (!restaurantId) return;
    const [list, places] = await Promise.all([
      supabase.rpc("list_inventory", { p_restaurant_id: restaurantId }),
      supabase.from("menus").select("id, name, sections:menu_sections(id, name, sort_order)").eq("restaurant_id", restaurantId).order("name"),
    ]);
    const err = list.error ?? places.error;
    setError(err ? errorMessage(err) : null);
    if (list.data) setItems(list.data as StockItem[]);
    if (places.data) {
      setMenus(places.data.map((m) => ({ ...m, sections: [...m.sections].sort((a, b) => a.sort_order - b.sort_order) })));
    }
  }, [restaurantId]);
  // Sales change the counts while this page is open.
  useLive(restaurantId, load, 15_000);
  useEffect(() => {
    setItems(null);
    setPicked(new Set());
    setMenuId("");
  }, [restaurantId]);

  const matching = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (items ?? []).filter(
      (i) => (!menuId || i.menu_id === menuId) && (!needle || [i.name, i.sku, i.section].some((t) => t.toLowerCase().includes(needle)))
    );
  }, [items, query, menuId]);
  const visible = view === "history" ? [] : matching.filter(IN_VIEW[view]);
  const { rows, pager } = usePaged(visible, 25, `${view}|${query}|${menuId}`);
  // Only what is on screen in this view, so nothing hidden gets changed.
  const chosen = visible.filter((i) => picked.has(i.id));
  const pageTicked = rows.length > 0 && rows.every((i) => picked.has(i.id));

  if (!restaurant) return null;

  const tick = (ids: string[], on: boolean) =>
    setPicked((now) => {
      const next = new Set(now);
      ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
      return next;
    });

  async function bulk(list: StockItem[], action: BulkAction) {
    const one = list.length === 1 ? list[0].name : null;
    if (
      action === "delete" &&
      !(await askConfirm({
        title: one ? `Delete ${one}?` : `Delete ${count(list.length)}?`,
        body: "This takes it off every menu and screen. Past orders keep their details. You can't undo this.",
        action: one ? "Delete item" : `Delete ${count(list.length)}`,
        danger: true,
      }))
    )
      return;
    setBusy(true);
    const { data, error: err } = await supabase.rpc("bulk_inventory", { p_restaurant_id: restaurant!.id, p_ids: list.map((i) => i.id), p_action: action });
    setBusy(false);
    if (err) return toast(errorMessage(err), true);
    const n = data as number;
    const held = action === "on_sale" ? list.filter((i) => i.stock_tracked && i.stock_qty === 0).length : 0;
    if (held) toast(`${n ? `${count(n)} on sale. ` : ""}${one ?? count(held)} ${one || held === 1 ? "has" : "have"} none in stock. Add a delivery first.`, !n);
    else
      toast(
        { on_sale: `${one ?? count(n)} back on sale`, sold_out: `${one ?? count(n)} taken off sale`, stop_counting: `${one ?? count(n)} no longer counted`, delete: `${one ?? count(n)} deleted` }[action]
      );
    tick(list.map((i) => i.id), false);
    await load();
  }

  function exportItems() {
    const list = chosen.length ? chosen : view === "history" ? (items ?? []) : visible;
    downloadCsv(`inventory-${new Date().toLocaleDateString("en-CA")}.csv`, exportRows(list));
    toast(`${count(list.length)} exported`);
  }

  const actions = (i: StockItem): RowAction[] => [
    { label: "Edit", icon: Pencil, onClick: () => setPanel({ kind: "item", item: i }) },
    { label: "Change stock", icon: PackagePlus, onClick: () => setPanel({ kind: "stock", item: i, action: "received" }) },
    i.available
      ? { label: "Take off sale", icon: CircleSlash, onClick: () => void bulk([i], "sold_out") }
      : { label: "Put back on sale", icon: Tag, onClick: () => void bulk([i], "on_sale") },
    { label: "Delete", icon: Trash2, danger: true, onClick: () => void bulk([i], "delete") },
  ];
  const stockButton = (i: StockItem) => (
    <button
      type="button"
      className="inline-flex min-h-10 min-w-16 items-center justify-center rounded-xl bg-cloud px-3 text-sm font-semibold tabular-nums transition-colors hover:bg-mist/80"
      aria-label={i.stock_tracked ? `${i.name}: ${i.stock_qty} in stock. Change` : `Count ${i.name}`}
      onClick={() => setPanel({ kind: "stock", item: i, action: i.stock_tracked ? "received" : "count" })}
    >
      {i.stock_tracked ? i.stock_qty : <span className="font-medium text-smoke">Count</span>}
    </button>
  );
  const state = (i: StockItem) => {
    const s = itemState(i);
    return <Pill tone={s.tone}>{s.text}</Pill>;
  };

  const add = (
    <button type="button" className="btn-primary" onClick={() => setPanel({ kind: "item", item: null })}>
      <Plus size={16} /> Add item
    </button>
  );
  const importButton = (
    <button type="button" className="btn-secondary" onClick={() => setPanel({ kind: "import" })}>
      <Upload size={16} /> Import
    </button>
  );

  return (
    <div>
      <PageHeader
        title="Inventory"
        subtitle="Every item you sell, and how many are left. At zero it shows as sold out everywhere."
        actions={
          <>
            <button type="button" className="btn-secondary" disabled={!items?.length} onClick={exportItems}>
              <Download size={16} /> Export{chosen.length ? ` ${chosen.length}` : ""}
            </button>
            {menus.length > 0 && importButton}
            {menus.length > 0 && add}
          </>
        }
      />
      {error && <Notice tone="red" className="mb-4">{error}</Notice>}
      {!items ? (
        !error && <Skeletons count={1} className="h-96" />
      ) : items.length === 0 && view !== "history" ? (
        <div className="card">
          <EmptyState
            icon={Boxes}
            title="No items yet"
            hint={menus.length ? "Add your first item, or bring your list over from a spreadsheet or another point of sale." : "Items live on a menu, so make one first."}
            action={menus.length ? <>{add}{importButton}</> : <Link to="/app/menus" className="btn-primary">Go to menus</Link>}
          />
        </div>
      ) : (
        <div className="space-y-4">
          <Tabs
            label="Show"
            value={view}
            onChange={setView}
            tabs={[
              { id: "all", label: "All", count: matching.length },
              { id: "low", label: "Low", count: matching.filter(IN_VIEW.low).length },
              { id: "out", label: "Sold out", count: matching.filter(IN_VIEW.out).length },
              { id: "uncounted", label: "Not counted", count: matching.filter(IN_VIEW.uncounted).length },
              { id: "history", label: "History" },
            ]}
          />
          {view === "history" ? (
            <StockHistory key={restaurant.id} restaurantId={restaurant.id} />
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <SearchBox label="Search name, code or section" value={query} onChange={setQuery} />
                {menus.length > 1 && (
                  <select className="input w-auto max-w-full" aria-label="Menu" value={menuId} onChange={(e) => setMenuId(e.target.value)}>
                    <option value="">Every menu</option>
                    {menus.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                )}
              </div>

              {chosen.length > 0 && (
                <div role="region" aria-label="Selected items" className="sticky top-16 z-20 flex flex-wrap items-center gap-2 rounded-2xl bg-ink py-2 pl-4 pr-2 text-sm text-white shadow-lg lg:top-20">
                  <span className="mr-auto font-medium">{chosen.length} selected</span>
                  {(
                    [
                      ["on_sale", "On sale"],
                      ["sold_out", "Off sale"],
                      ["stop_counting", "Stop counting"],
                      ["delete", "Delete"],
                    ] as const
                  ).map(([id, label]) => (
                    <button key={id} type="button" disabled={busy} className={`min-h-10 rounded-xl px-3 font-medium transition-colors hover:bg-white/15 disabled:opacity-50 ${id === "delete" ? "text-[#ff9da0]" : ""}`} onClick={() => void bulk(chosen, id)}>
                      {label}
                    </button>
                  ))}
                  <button type="button" className="min-h-10 rounded-xl px-3 text-white/70 hover:bg-white/15" onClick={() => setPicked(new Set())}>Clear</button>
                </div>
              )}

              <div className="card overflow-hidden">
                {rows.length === 0 ? (
                  <EmptyState
                    icon={Boxes}
                    title={query ? "No matching items" : { all: "No items here", low: "Nothing is running low", out: "Nothing is sold out", uncounted: "Every item is counted" }[view]}
                    hint={query ? "Try a shorter name." : undefined}
                  />
                ) : (
                  <>
                    <ul className="divide-y divide-mist md:hidden">
                      {rows.map((i) => (
                        <li key={i.id} className="flex items-center gap-3 py-3 pl-4 pr-1">
                          <ItemPhoto url={i.image_url} />
                          <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setPanel({ kind: "item", item: i })}>
                            <span className="block truncate font-medium">{i.name}</span>
                            <span className="block truncate text-xs text-smoke">{formatPrice(Number(i.price), restaurant.currency)} · {i.section}</span>
                            {itemState(i).text !== "On sale" && <span className="mt-1.5 block">{state(i)}</span>}
                          </button>
                          {stockButton(i)}
                          <RowMenu label={`More for ${i.name}`} actions={actions(i)} />
                        </li>
                      ))}
                    </ul>
                    <table className="data-table hidden md:table">
                      <thead>
                        <tr>
                          <th className="w-10 pr-0">
                            <input type="checkbox" className="h-4 w-4 accent-brand" aria-label="Select this page" checked={pageTicked} onChange={(e) => tick(rows.map((i) => i.id), e.target.checked)} />
                          </th>
                          <th>Item</th>
                          <th>Section</th>
                          <th className="text-right">Price</th>
                          <th>In stock</th>
                          <th>Status</th>
                          <th><span className="sr-only">Actions</span></th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((i) => (
                          <tr key={i.id} className={`transition-colors ${picked.has(i.id) ? "bg-brand/5" : "hover:bg-cloud/60"}`}>
                            <td className="pr-0">
                              <input type="checkbox" className="h-4 w-4 accent-brand" aria-label={`Select ${i.name}`} checked={picked.has(i.id)} onChange={(e) => tick([i.id], e.target.checked)} />
                            </td>
                            <td>
                              <button type="button" className="group flex items-center gap-3 text-left" onClick={() => setPanel({ kind: "item", item: i })}>
                                <ItemPhoto url={i.image_url} />
                                <span>
                                  <span className="block font-medium group-hover:underline">{i.name}</span>
                                  {i.sku && <span className="block text-xs text-smoke">{i.sku}</span>}
                                </span>
                              </button>
                            </td>
                            <td>
                              <span className="block">{i.section}</span>
                              {menus.length > 1 && <span className="block text-xs text-smoke">{i.menu}</span>}
                            </td>
                            <td className="text-right tabular-nums">{formatPrice(Number(i.price), restaurant.currency)}</td>
                            <td>{stockButton(i)}</td>
                            <td>{state(i)}</td>
                            <td className="w-12 pl-0 text-right"><RowMenu label={`More for ${i.name}`} actions={actions(i)} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <Pager {...pager} className="border-t border-mist" />
                  </>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {panel?.kind === "item" && (
        <ItemPanel restaurant={restaurant} item={panel.item} items={items ?? []} menus={menus} menuId={menuId} onClose={() => setPanel(null)} onSaved={() => void load()} />
      )}
      {panel?.kind === "stock" && (
        <StockPanel item={items?.find((i) => i.id === panel.item.id) ?? panel.item} start={panel.action} onClose={() => setPanel(null)} onSaved={() => void load()} />
      )}
      {panel?.kind === "import" && (
        <ImportPanel restaurantId={restaurant.id} menus={menus} menuId={menuId} onClose={() => setPanel(null)} onSaved={() => void load()} />
      )}
    </div>
  );
}
