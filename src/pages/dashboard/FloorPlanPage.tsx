import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Plus, Printer, Trash2 } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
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

  async function addTable() {
    if (!restaurant || !plan) return;
    const n = tables.length + 1;
    const { data, error } = await supabase
      .from("floor_tables")
      .insert({
        restaurant_id: restaurant.id,
        floor_plan_id: plan.id,
        label: String(n),
        x: 40 + (n % 6) * 120,
        y: 40 + Math.floor(n / 6) * 100,
        w: 100,
        h: 80,
        sort_order: n,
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

  function onPointerDown(e: React.PointerEvent, table: FloorTable) {
    e.preventDefault();
    setSelectedId(table.id);
    const svg = (e.target as Element).closest("svg");
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const scaleX = (plan?.canvas.width ?? 1200) / rect.width;
    const scaleY = (plan?.canvas.height ?? 800) / rect.height;
    setDragging({
      id: table.id,
      ox: (e.clientX - rect.left) * scaleX - Number(table.x),
      oy: (e.clientY - rect.top) * scaleY - Number(table.y),
    });
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  }

  function onPointerMove(e: React.PointerEvent) {
    if (!dragging || !plan) return;
    const svg = e.currentTarget as SVGSVGElement;
    const rect = svg.getBoundingClientRect();
    const scaleX = plan.canvas.width / rect.width;
    const scaleY = plan.canvas.height / rect.height;
    const x = Math.max(
      0,
      Math.min(plan.canvas.width - 40, (e.clientX - rect.left) * scaleX - dragging.ox)
    );
    const y = Math.max(
      0,
      Math.min(plan.canvas.height - 40, (e.clientY - rect.top) * scaleY - dragging.oy)
    );
    setTables((list) =>
      list.map((t) => (t.id === dragging.id ? { ...t, x, y } : t))
    );
  }

  async function onPointerUp() {
    if (!dragging) return;
    const table = tables.find((t) => t.id === dragging.id);
    setDragging(null);
    if (table) {
      await supabase
        .from("floor_tables")
        .update({ x: table.x, y: table.y })
        .eq("id", table.id);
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
            Design tables for per-table QR, or switch to one restaurant code.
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

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_300px]">
        <div className="overflow-auto rounded-2xl border border-mist bg-[#f7f5f2] p-3">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="h-auto w-full touch-none"
            onPointerMove={onPointerMove}
            onPointerUp={() => void onPointerUp()}
            onPointerLeave={() => void onPointerUp()}
          >
            <rect x={0} y={0} width={width} height={height} fill="#f7f5f2" />
            {tables.map((table) => {
              const selectedStyle = table.id === selectedId;
              const fill =
                table.status === "occupied"
                  ? "#FF6B2C33"
                  : table.status === "dirty"
                    ? "#F5A52433"
                    : "#ffffff";
              const stroke = selectedStyle ? "#FF6B2C" : "#C9CDD3";
              return (
                <g
                  key={table.id}
                  onPointerDown={(e) => onPointerDown(e, table)}
                  style={{ cursor: "grab" }}
                >
                  {table.shape === "circle" ? (
                    <ellipse
                      cx={Number(table.x) + Number(table.w) / 2}
                      cy={Number(table.y) + Number(table.h) / 2}
                      rx={Number(table.w) / 2}
                      ry={Number(table.h) / 2}
                      fill={fill}
                      stroke={stroke}
                      strokeWidth={selectedStyle ? 3 : 2}
                    />
                  ) : (
                    <rect
                      x={Number(table.x)}
                      y={Number(table.y)}
                      width={Number(table.w)}
                      height={Number(table.h)}
                      rx={12}
                      fill={fill}
                      stroke={stroke}
                      strokeWidth={selectedStyle ? 3 : 2}
                    />
                  )}
                  <text
                    x={Number(table.x) + Number(table.w) / 2}
                    y={Number(table.y) + Number(table.h) / 2}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fontSize={18}
                    fontWeight={600}
                    fill="#1A1C1E"
                  >
                    {table.label}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        <aside className="space-y-4">
          <button className="btn-primary w-full" onClick={() => void addTable()}>
            <Plus size={16} /> Add table
          </button>

          {selected ? (
            <div className="card space-y-3 p-4">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold">Table {selected.label}</h2>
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
            <p className="text-sm text-smoke">Select a table to edit or print its QR.</p>
          )}

          <div className="card p-4 text-sm text-smoke">
            <p className="font-medium text-ink">Mode</p>
            <p className="mt-1">
              {settings?.mode === "tables"
                ? "Guests must scan a table QR (or staff assigns a table in POS)."
                : "One restaurant QR on /r/… — guests can optionally enter a table name."}
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
