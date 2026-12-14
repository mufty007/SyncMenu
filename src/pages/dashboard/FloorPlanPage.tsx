import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Plus, Printer, Trash2 } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import TableSeat, { TableStatusLegend } from "../../components/pos/TableSeat";
import { useAuth } from "../../context/AuthContext";
import { supabase } from "../../lib/supabase";
import type { FloorPlan, FloorTable, RestaurantOrderingSettings } from "../../lib/types";

export default function FloorPlanPage() {
  const { restaurant } = useAuth();
  const [plan, setPlan] = useState<FloorPlan | null>(null);
  const [tables, setTables] = useState<FloorTable[]>([]);
  const [settings, setSettings] = useState<RestaurantOrderingSettings | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dragging, setDragging] = useState<{ id: string; ox: number; oy: number } | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!restaurant) return;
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
      const { data: created } = await supabase
        .from("floor_plans")
        .insert({
          restaurant_id: restaurant.id,
          name: "Main floor",
          canvas: { width: 1200, height: 800 },
        })
        .select("*")
        .single();
      active = created as FloorPlan;
    }
    setPlan(active);

    const { data: tableRows } = await supabase
      .from("floor_tables")
      .select("*")
      .eq("floor_plan_id", active.id)
      .order("sort_order")
      .order("label");
    setTables((tableRows as FloorTable[]) ?? []);
  }, [restaurant]);

  useEffect(() => {
    void load();
  }, [load]);

  async function setMode(mode: "hub_only" | "tables") {
    if (!restaurant) return;
    const { data, error } = await supabase
      .from("restaurant_ordering_settings")
      .upsert({
        restaurant_id: restaurant.id,
        mode,
        enabled: settings?.enabled ?? true,
      })
      .select("*")
      .single();
    if (error) {
      setMessage(error.message);
      return;
    }
    setSettings(data as RestaurantOrderingSettings);
    setMessage(
      mode === "hub_only"
        ? "Using single restaurant QR. Floor plan kept for later."
        : "Tables mode on — guests scan per-table codes."
    );
  }

  async function addTable(shape: "rect" | "circle" = "rect") {
    if (!restaurant || !plan) return;
    const n = tables.length + 1;
    const { data, error } = await supabase
      .from("floor_tables")
      .insert({
        restaurant_id: restaurant.id,
        floor_plan_id: plan.id,
        label: `T-${n}`,
        shape,
        seat_count: shape === "circle" ? 6 : 4,
        x: 60 + (n % 6) * 140,
        y: 60 + Math.floor(n / 6) * 120,
        w: 110,
        h: 100,
        sort_order: n,
        zone: "",
      })
      .select("*")
      .single();
    if (error) {
      setMessage(error.message);
      return;
    }
    setTables((t) => [...t, data as FloorTable]);
    setSelectedId((data as FloorTable).id);
  }

  async function saveTable(table: FloorTable, patch: Partial<FloorTable>) {
    setTables((list) => list.map((t) => (t.id === table.id ? { ...t, ...patch } : t)));
    await supabase.from("floor_tables").update(patch).eq("id", table.id);
  }

  async function removeTable(table: FloorTable) {
    if (!confirm(`Remove table ${table.label}?`)) return;
    setTables((list) => list.filter((t) => t.id !== table.id));
    await supabase.from("floor_tables").delete().eq("id", table.id);
    if (selectedId === table.id) setSelectedId(null);
  }

  function onPointerDown(e: React.PointerEvent, table: FloorTable, el: HTMLElement) {
    e.preventDefault();
    setSelectedId(table.id);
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
    const x = Math.max(
      0,
      Math.min(plan.canvas.width - 80, (e.clientX - rect.left) * scaleX - dragging.ox)
    );
    const y = Math.max(
      0,
      Math.min(plan.canvas.height - 80, (e.clientY - rect.top) * scaleY - dragging.oy)
    );
    setTables((list) => list.map((t) => (t.id === dragging.id ? { ...t, x, y } : t)));
  }

  async function onPointerUp() {
    if (!dragging) return;
    const table = tables.find((t) => t.id === dragging.id);
    setDragging(null);
    if (table) {
      await supabase.from("floor_tables").update({ x: table.x, y: table.y }).eq("id", table.id);
    }
  }

  const selected = tables.find((t) => t.id === selectedId) ?? null;
  const width = plan?.canvas.width ?? 1200;
  const height = plan?.canvas.height ?? 800;

  if (!restaurant) return null;

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Floor plan</h1>
          <p className="mt-1 text-sm text-smoke">
            Drag tables like a seating map. POS uses this layout live.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            className={settings?.mode === "hub_only" ? "btn-primary" : "btn-secondary"}
            onClick={() => void setMode("hub_only")}
          >
            Single restaurant QR
          </button>
          <button
            className={settings?.mode === "tables" ? "btn-primary" : "btn-secondary"}
            onClick={() => void setMode("tables")}
          >
            Tables mode
          </button>
          <Link to="/app/pos" className="btn-secondary">
            Open POS floor
          </Link>
          <Link to="/app/print-qr/table-tents" className="btn-ghost">
            <Printer size={14} /> Print table QRs
          </Link>
        </div>
      </div>

      {message && (
        <div className="mt-4 rounded-xl border border-live/30 bg-live/10 px-3 py-2 text-sm">
          {message}
        </div>
      )}

      <div className="mt-4">
        <TableStatusLegend />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_300px]">
        <div
          data-floor-board
          className="relative overflow-hidden rounded-3xl border border-mist bg-[#EAF2FB] touch-none"
          style={{ aspectRatio: `${width} / ${height}` }}
          onPointerMove={onPointerMove}
          onPointerUp={() => void onPointerUp()}
          onPointerLeave={() => void onPointerUp()}
        >
          {tables.map((table) => (
            <div
              key={table.id}
              className="absolute cursor-grab active:cursor-grabbing"
              style={{
                left: `${(Number(table.x) / width) * 100}%`,
                top: `${(Number(table.y) / height) * 100}%`,
              }}
              onPointerDown={(e) => onPointerDown(e, table, e.currentTarget)}
            >
              <TableSeat
                table={table}
                status={
                  table.status === "occupied"
                    ? "occupied"
                    : table.status === "dirty"
                      ? "dirty"
                      : "open"
                }
                selected={table.id === selectedId}
                editing
                onClick={() => setSelectedId(table.id)}
                onDelete={() => void removeTable(table)}
              />
              {table.zone && (
                <p className="text-center text-[9px] font-medium uppercase tracking-wide text-smoke">
                  {table.zone}
                </p>
              )}
            </div>
          ))}
          {tables.length === 0 && (
            <div className="absolute inset-0 flex items-center justify-center text-sm text-smoke">
              Add tables to start designing your room
            </div>
          )}
        </div>

        <aside className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <button className="btn-primary" onClick={() => void addTable("rect")}>
              <Plus size={16} /> Table
            </button>
            <button className="btn-secondary" onClick={() => void addTable("circle")}>
              <Plus size={16} /> Round
            </button>
          </div>

          {selected ? (
            <div className="card space-y-3 p-4">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold">{selected.label}</h2>
                <button
                  className="btn-ghost text-alert"
                  onClick={() => void removeTable(selected)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
              <label className="block text-xs font-medium text-smoke">
                Label
                <input
                  className="input mt-1"
                  value={selected.label}
                  onChange={(e) => void saveTable(selected, { label: e.target.value })}
                />
              </label>
              <label className="block text-xs font-medium text-smoke">
                Zone (e.g. Main Dining)
                <input
                  className="input mt-1"
                  value={selected.zone ?? ""}
                  onChange={(e) => void saveTable(selected, { zone: e.target.value })}
                  placeholder="Main Dining Area"
                />
              </label>
              <label className="block text-xs font-medium text-smoke">
                Seats
                <input
                  className="input mt-1"
                  type="number"
                  min={1}
                  max={50}
                  value={selected.seat_count}
                  onChange={(e) =>
                    void saveTable(selected, { seat_count: Number(e.target.value) || 1 })
                  }
                />
              </label>
              <label className="block text-xs font-medium text-smoke">
                Shape
                <select
                  className="input mt-1"
                  value={selected.shape}
                  onChange={(e) =>
                    void saveTable(selected, {
                      shape: e.target.value as "rect" | "circle",
                    })
                  }
                >
                  <option value="rect">Rectangle</option>
                  <option value="circle">Circle</option>
                </select>
              </label>
              <div className="rounded-xl border border-mist bg-white p-3 text-center">
                <QRCodeSVG
                  value={`${window.location.origin}/t/${selected.qr_token}`}
                  size={140}
                  className="mx-auto"
                />
                <p className="mt-2 break-all text-[10px] text-smoke">
                  /t/{selected.qr_token}
                </p>
              </div>
            </div>
          ) : (
            <p className="text-sm text-smoke">Select a table to edit label, zone, seats, or QR.</p>
          )}

          <div className="card p-4 text-sm text-smoke">
            <p className="font-medium text-ink">Tip</p>
            <p className="mt-1">
              Drag tables on the blue canvas. Open <strong>POS</strong> to see live occupied /
              ready / paid colors on the same layout.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
