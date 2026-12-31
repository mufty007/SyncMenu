import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Copy, Minus, Plus, Printer, Trash2 } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import TableSeat, {
  tableLook,
  tableStatusLabel,
  TableStatusLegend,
  type TableVisualStatus,
} from "../../components/pos/TableSeat";
import { useAuth } from "../../context/AuthContext";
import { subscribe } from "../../lib/live";
import { supabase } from "../../lib/supabase";
import type { FloorPlan, FloorTable, Order, RestaurantOrderingSettings } from "../../lib/types";

const GRID = 10;
const TABLE = 92;

type LiveOrder = Pick<Order, "id" | "table_id" | "status" | "payment_status" | "created_at" | "order_number">;

function snap(n: number) {
  return Math.round(n / GRID) * GRID;
}

export default function FloorPlanPage() {
  const { restaurant } = useAuth();
  const [plan, setPlan] = useState<FloorPlan | null>(null);
  const [tables, setTables] = useState<FloorTable[]>([]);
  const [orders, setOrders] = useState<LiveOrder[]>([]);
  const [settings, setSettings] = useState<RestaurantOrderingSettings | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dragging, setDragging] = useState<{ id: string; ox: number; oy: number } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [armedDelete, setArmedDelete] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const tablesRef = useRef(tables);
  tablesRef.current = tables;

  const loadOrders = useCallback(async () => {
    if (!restaurant) return;
    const [{ data }, { data: states }] = await Promise.all([
      supabase
        .from("orders")
        .select("id, table_id, status, payment_status, created_at, order_number")
        .eq("restaurant_id", restaurant.id)
        .not("status", "in", "(completed,canceled)"),
      supabase.from("floor_tables").select("id, status").eq("restaurant_id", restaurant.id),
    ]);
    setOrders((data as LiveOrder[]) ?? []);
    // Only the status: someone may be moving tables on this page.
    const now = new Map((states as Pick<FloorTable, "id" | "status">[] | null)?.map((t) => [t.id, t.status]));
    setTables((list) => list.map((t) => ({ ...t, status: now.get(t.id) ?? t.status })));
  }, [restaurant]);

  const load = useCallback(async () => {
    if (!restaurant) return;
    setLoading(true);
    setError(null);
    const [{ data: settingsData }, { data: plans }] = await Promise.all([
      supabase
        .from("restaurant_ordering_settings")
        .select("*")
        .eq("restaurant_id", restaurant.id)
        .maybeSingle(),
      supabase
        .from("floor_plans")
        .select("*")
        .eq("restaurant_id", restaurant.id)
        .order("created_at")
        .limit(1),
    ]);
    setSettings(settingsData as RestaurantOrderingSettings | null);

    let active = (plans as FloorPlan[] | null)?.[0] ?? null;
    if (!active) {
      const { data: created, error: createError } = await supabase
        .from("floor_plans")
        .insert({
          restaurant_id: restaurant.id,
          name: "Main floor",
          canvas: { width: 1200, height: 800 },
        })
        .select("*")
        .single();
      if (createError) {
        setError(createError.message);
        setLoading(false);
        return;
      }
      // Two first visits can insert at once. Always keep the oldest plan.
      const { data: again } = await supabase
        .from("floor_plans")
        .select("*")
        .eq("restaurant_id", restaurant.id)
        .order("created_at")
        .limit(1);
      active = (again as FloorPlan[] | null)?.[0] ?? (created as FloorPlan);
    }
    setPlan(active);

    const { data: tableRows, error: tableError } = await supabase
      .from("floor_tables")
      .select("*")
      .eq("floor_plan_id", active.id)
      .order("sort_order")
      .order("label");
    if (tableError) setError(tableError.message);
    setTables((tableRows as FloorTable[]) ?? []);
    setDirty(false);
    await loadOrders();
    setLoading(false);
  }, [restaurant, loadOrders]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!restaurant) return;
    const t = setInterval(() => void loadOrders(), 15_000);
    const off = subscribe(restaurant.id, "orders_updated", () => void loadOrders());
    const offTables = subscribe(restaurant.id, "setup_updated", () => void loadOrders());
    return () => {
      clearInterval(t);
      off();
      offTables();
    };
  }, [restaurant, loadOrders]);

  async function setMode(mode: "hub_only" | "tables") {
    if (!restaurant) return;
    const { data, error: modeError } = await supabase
      .from("restaurant_ordering_settings")
      .upsert({
        restaurant_id: restaurant.id,
        mode,
        enabled: settings?.enabled ?? true,
      })
      .select("*")
      .single();
    if (modeError) {
      setError(modeError.message);
      return;
    }
    setSettings(data as RestaurantOrderingSettings);
    setMessage(
      mode === "hub_only"
        ? "Guests now scan one restaurant code. Your floor plan is kept."
        : "Guests now scan the code on their table."
    );
  }

  async function addTable(shape: "rect" | "circle" = "rect") {
    if (!restaurant || !plan) return;
    const n = tables.length + 1;
    const { data, error: addError } = await supabase
      .from("floor_tables")
      .insert({
        restaurant_id: restaurant.id,
        floor_plan_id: plan.id,
        label: `T-${n}`,
        shape,
        seat_count: shape === "circle" ? 6 : 4,
        x: snap(80 + ((n - 1) % 5) * 180),
        y: snap(70 + Math.floor((n - 1) / 5) * 150),
        w: 110,
        h: 100,
        sort_order: n,
        zone: "",
      })
      .select("*")
      .single();
    if (addError) {
      setError(addError.message);
      return;
    }
    setTables((t) => [...t, data as FloorTable]);
    setSelectedId((data as FloorTable).id);
    setArmedDelete(false);
  }

  function saveTable(table: FloorTable, patch: Partial<FloorTable>) {
    const next = { ...table, ...patch };
    setTables((list) => list.map((t) => (t.id === table.id ? next : t)));
    setDirty(true);
    setMessage(null);
  }

  async function publishFloor() {
    if (!plan) return;
    const blank = tablesRef.current.find((t) => !t.label.trim());
    if (blank) {
      setError("Every table needs a name before you save.");
      setSelectedId(blank.id);
      return;
    }
    setSaving(true);
    setError(null);
    const results = await Promise.all(
      tablesRef.current.map((table) =>
        supabase
          .from("floor_tables")
          .update({
            label: table.label.trim(),
            zone: table.zone ?? "",
            seat_count: table.seat_count,
            shape: table.shape,
            x: table.x,
            y: table.y,
          })
          .eq("id", table.id)
      )
    );
    setSaving(false);
    const failed = results.find((r) => r.error);
    if (failed?.error) {
      setError(failed.error.message);
      return;
    }
    setDirty(false);
    setMessage("Saved. The terminal is using this layout now.");
  }

  async function removeTable(table: FloorTable) {
    setTables((list) => list.filter((t) => t.id !== table.id));
    if (selectedId === table.id) setSelectedId(null);
    setArmedDelete(false);
    const { error: removeError } = await supabase.from("floor_tables").delete().eq("id", table.id);
    if (removeError) {
      setError(removeError.message);
      void load();
    }
  }

  function onPointerDown(e: React.PointerEvent, table: FloorTable, el: HTMLElement) {
    e.preventDefault();
    setSelectedId(table.id);
    setArmedDelete(false);
    const board = el.closest("[data-floor-board]") as HTMLElement | null;
    if (!board) return;
    const rect = board.getBoundingClientRect();
    const scaleX = (plan?.canvas.width ?? 1200) / rect.width;
    const scaleY = (plan?.canvas.height ?? 800) / rect.height;
    setDragging({
      id: table.id,
      ox: (e.clientX - rect.left) * scaleX - Number(table.x),
      oy: (e.clientY - rect.top) * scaleY - Number(table.y),
    });
    el.setPointerCapture(e.pointerId);
  }

  function onPointerMove(e: React.PointerEvent) {
    if (!dragging || !plan) return;
    const board = e.currentTarget as HTMLElement;
    const rect = board.getBoundingClientRect();
    const scaleX = plan.canvas.width / rect.width;
    const scaleY = plan.canvas.height / rect.height;
    const x = snap(
      Math.max(0, Math.min(plan.canvas.width - TABLE, (e.clientX - rect.left) * scaleX - dragging.ox))
    );
    const y = snap(
      Math.max(0, Math.min(plan.canvas.height - TABLE, (e.clientY - rect.top) * scaleY - dragging.oy))
    );
    setTables((list) => list.map((t) => (t.id === dragging.id ? { ...t, x, y } : t)));
    setDirty(true);
  }

  function onPointerUp() {
    if (!dragging) return;
    setDragging(null);
  }

  const selected = tables.find((t) => t.id === selectedId) ?? null;
  const width = plan?.canvas.width ?? 1200;
  const height = plan?.canvas.height ?? 800;
  const seats = tables.reduce((n, t) => n + (Number(t.seat_count) || 0), 0);
  const tablesMode = settings?.mode === "tables";

  const visual = useMemo(() => {
    const map = new Map<string, { status: TableVisualStatus; order: LiveOrder | null }>();
    for (const table of tables) {
      map.set(table.id, tableLook(table.status, orders.filter((o) => o.table_id === table.id)));
    }
    return map;
  }, [tables, orders]);

  const grouped = useMemo(() => {
    const groups = new Map<string, FloorTable[]>();
    for (const table of tables) {
      const zone = table.zone?.trim() || "Unassigned";
      groups.set(zone, [...(groups.get(zone) ?? []), table]);
    }
    return [...groups.entries()];
  }, [tables]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!selected || dragging) return;
      const target = e.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      const step = e.shiftKey ? GRID * 4 : GRID;
      if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        const x = snap(
          Math.max(0, Math.min(width - TABLE, Number(selected.x) + (e.key === "ArrowRight" ? step : e.key === "ArrowLeft" ? -step : 0)))
        );
        const y = snap(
          Math.max(0, Math.min(height - TABLE, Number(selected.y) + (e.key === "ArrowDown" ? step : e.key === "ArrowUp" ? -step : 0)))
        );
        saveTable(selected, { x, y });
      }
      if (e.key === "Escape") setSelectedId(null);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, dragging, width, height]);

  if (!restaurant) return null;

  const selectedVisual = selected ? visual.get(selected.id) : null;
  const qrUrl = selected ? `${window.location.origin}/t/${selected.qr_token}` : "";

  return (
    <div className="flex min-h-[calc(100dvh-8rem)] flex-col">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="page-title">Tables</h1>
          <p className="mt-1 max-w-xl text-sm text-smoke">
            Place tables the way the room is laid out, rename them, then save. The terminal picks up the saved map right away.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn-primary" disabled={!dirty || saving || loading} onClick={() => void publishFloor()}>
            {saving ? "Saving…" : "Save"}
          </button>
          <div className="inline-flex rounded-xl border border-mist bg-white p-1" role="radiogroup" aria-label="Guest QR mode">
            <button
              type="button"
              role="radio"
              aria-checked={!tablesMode}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium ${!tablesMode ? "bg-ink text-white" : "text-smoke"}`}
              onClick={() => void setMode("hub_only")}
            >
              One restaurant QR
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={tablesMode}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium ${tablesMode ? "bg-ink text-white" : "text-smoke"}`}
              onClick={() => void setMode("tables")}
            >
              Table QRs
            </button>
          </div>
          <Link to="/app/print-qr/table-tents" className="btn-secondary">
            <Printer size={16} /> Print table QRs
          </Link>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-smoke">
          {tables.length} {tables.length === 1 ? "table" : "tables"}
          {tables.length > 0 ? ` · ${seats} seats` : ""}
          {" · "}
          {tablesMode ? "Guests scan the code on their table." : "Guests scan one restaurant code."}
        </p>
        <TableStatusLegend />
      </div>

      {(message || error) && (
        <div
          className={`mt-4 rounded-xl border px-3 py-2 text-sm ${
            error ? "border-alert/30 bg-alert/10 text-ink" : "border-live/30 bg-live/10"
          }`}
          role={error ? "alert" : "status"}
        >
          {error ?? message}
        </div>
      )}

      <div className="mt-5 grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <section className="flex min-h-[28rem] flex-col overflow-hidden rounded-2xl border border-mist bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-mist px-3 py-2">
            <p className="px-1 text-sm font-medium">Room</p>
            <div className="flex gap-2">
              <button type="button" className="btn-primary py-2" onClick={() => void addTable("rect")}>
                <Plus size={16} /> Table
              </button>
              <button type="button" className="btn-secondary py-2" onClick={() => void addTable("circle")}>
                <Plus size={16} /> Round
              </button>
            </div>
          </div>

          {loading ? (
            <div className="flex flex-1 items-center justify-center bg-cloud text-sm text-smoke">Loading the room…</div>
          ) : (
            <div
              data-floor-board
              role="application"
              aria-label="Floor map. Drag a table to move it. Arrow keys nudge the selected table."
              className="relative min-h-[24rem] flex-1 touch-none overflow-hidden bg-cloud"
              style={{
                aspectRatio: `${width} / ${height}`,
                backgroundImage: "radial-gradient(#d5d8de 1px, transparent 1px)",
                backgroundSize: "20px 20px",
              }}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerLeave={onPointerUp}
              onPointerDown={(e) => {
                if (e.target === e.currentTarget) {
                  setSelectedId(null);
                  setArmedDelete(false);
                }
              }}
            >
              {tables.map((table) => {
                const look = visual.get(table.id);
                return (
                  <div
                    key={table.id}
                    className={`absolute ${dragging?.id === table.id ? "cursor-grabbing" : "cursor-grab"}`}
                    style={{
                      left: `${(Number(table.x) / width) * 100}%`,
                      top: `${(Number(table.y) / height) * 100}%`,
                    }}
                    onPointerDown={(e) => onPointerDown(e, table, e.currentTarget)}
                  >
                    <TableSeat
                      table={table}
                      size="md"
                      status={look?.status ?? "open"}
                      selected={table.id === selectedId}
                      onClick={() => setSelectedId(table.id)}
                    />
                    {table.zone && (
                      <p className="mt-0.5 text-center text-[11px] font-medium text-smoke">{table.zone}</p>
                    )}
                  </div>
                );
              })}
              {tables.length === 0 && (
                <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
                  <p className="text-lg font-semibold">No tables yet</p>
                  <p className="mt-1 max-w-sm text-sm text-smoke">
                    Add a table or a round, then drag it into place. Staff will see the same layout on the terminal.
                  </p>
                  <button type="button" className="btn-primary mt-4" onClick={() => void addTable("rect")}>
                    <Plus size={16} /> Add the first table
                  </button>
                </div>
              )}
            </div>
          )}
        </section>

        <aside className="flex min-h-0 flex-col gap-3">
          {selected ? (
            <div className="card flex flex-1 flex-col p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold">{selected.label}</h2>
                  <p className="mt-0.5 text-sm text-smoke">
                    {tableStatusLabel(selectedVisual?.status ?? "open")}
                    {selectedVisual?.order ? ` · Order #${selectedVisual.order.order_number}` : ""}
                  </p>
                </div>
                <button
                  type="button"
                  className={`btn-ghost px-2 ${armedDelete ? "text-alert" : "text-smoke"}`}
                  onClick={() => {
                    if (armedDelete) void removeTable(selected);
                    else {
                      setArmedDelete(true);
                      window.setTimeout(() => setArmedDelete(false), 4000);
                    }
                  }}
                >
                  <Trash2 size={16} />
                  {armedDelete ? "Tap again" : "Remove"}
                </button>
              </div>

              <label className="label mt-4">
                Name
                <input
                  className="input"
                  value={selected.label}
                  onChange={(e) => saveTable(selected, { label: e.target.value })}
                />
              </label>
              <label className="label mt-3">
                Zone
                <input
                  className="input"
                  value={selected.zone ?? ""}
                  onChange={(e) => saveTable(selected, { zone: e.target.value })}
                  placeholder="Main dining"
                />
              </label>

              <div className="mt-3">
                <p className="label">Seats</p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className="btn-secondary px-3"
                    aria-label="Fewer seats"
                    onClick={() => saveTable(selected, { seat_count: Math.max(1, Number(selected.seat_count) - 1) })}
                  >
                    <Minus size={16} />
                  </button>
                  <span className="min-w-8 text-center text-sm font-semibold tabular-nums">{selected.seat_count}</span>
                  <button
                    type="button"
                    className="btn-secondary px-3"
                    aria-label="More seats"
                    onClick={() => saveTable(selected, { seat_count: Math.min(50, Number(selected.seat_count) + 1) })}
                  >
                    <Plus size={16} />
                  </button>
                </div>
              </div>

              <div className="mt-3">
                <p className="label">Shape</p>
                <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Table shape">
                  {(
                    [
                      ["rect", "Rectangle"],
                      ["circle", "Round"],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={selected.shape === id}
                      className={`rounded-xl border px-3 py-2 text-sm font-medium ${
                        selected.shape === id ? "border-ink bg-ink text-white" : "border-mist bg-white"
                      }`}
                      onClick={() => saveTable(selected, { shape: id })}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-4 rounded-2xl border border-mist bg-cloud p-3 text-center">
                <QRCodeSVG value={qrUrl} size={128} className="mx-auto" />
                <p className="mt-2 text-xs text-smoke">Table QR</p>
                <button
                  type="button"
                  className="btn-ghost mt-1"
                  onClick={() => {
                    void navigator.clipboard.writeText(qrUrl).then(() => {
                      setCopied(true);
                      window.setTimeout(() => setCopied(false), 1600);
                    });
                  }}
                >
                  <Copy size={14} /> {copied ? "Copied" : "Copy link"}
                </button>
              </div>
            </div>
          ) : (
            <div className="card flex min-h-0 flex-1 flex-col p-4">
              <h2 className="font-semibold">Tables</h2>
              <p className="mt-1 text-sm text-smoke">Select a table to rename it or change seats. Save when the room is ready.</p>
              {tables.length === 0 ? (
                <p className="mt-6 text-sm text-smoke">Nothing on the floor yet.</p>
              ) : (
                <div className="mt-3 min-h-0 flex-1 space-y-4 overflow-y-auto">
                  {grouped.map(([zone, list]) => (
                    <div key={zone}>
                      <p className="text-xs font-medium text-smoke">{zone}</p>
                      <ul className="mt-1 divide-y divide-mist">
                        {list.map((table) => {
                          const look = visual.get(table.id);
                          return (
                            <li key={table.id}>
                              <button
                                type="button"
                                className="flex w-full items-center justify-between py-2.5 text-left"
                                onClick={() => setSelectedId(table.id)}
                              >
                                <span>
                                  <span className="block text-sm font-medium">{table.label}</span>
                                  <span className="text-xs text-smoke">
                                    {table.seat_count} seats · {table.shape === "circle" ? "Round" : "Rectangle"}
                                  </span>
                                </span>
                                <span className="text-xs font-medium text-smoke">{tableStatusLabel(look?.status ?? "open")}</span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          <p className="px-1 text-xs text-smoke">Drag a table to move it. Arrow keys nudge the selected table. Save to put the layout on the terminal.</p>
        </aside>
      </div>
    </div>
  );
}
