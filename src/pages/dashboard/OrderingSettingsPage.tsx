import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Copy, Plus, Printer, Trash2 } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { supabase } from "../../lib/supabase";
import type {
  PrintBridgeDevice,
  Printer as PrinterRow,
  RestaurantOrderingSettings,
} from "../../lib/types";

const defaultSettings = (restaurantId: string): RestaurantOrderingSettings => ({
  restaurant_id: restaurantId,
  enabled: false,
  mode: "hub_only",
  tax_rate_bps: 0,
  tip_prompts: [15, 18, 20],
  auto_send_to_kitchen: true,
  accept_qr_orders: true,
  accept_pos_orders: true,
  require_guest_name: false,
  currency_override: null,
  updated_at: new Date().toISOString(),
});

export default function OrderingSettingsPage() {
  const { restaurant } = useAuth();
  const [settings, setSettings] = useState<RestaurantOrderingSettings | null>(null);
  const [printers, setPrinters] = useState<PrinterRow[]>([]);
  const [bridges, setBridges] = useState<PrintBridgeDevice[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!restaurant) return;
    const [{ data: s }, { data: p }, { data: b }] = await Promise.all([
      supabase
        .from("restaurant_ordering_settings")
        .select("*")
        .eq("restaurant_id", restaurant.id)
        .maybeSingle(),
      supabase.from("printers").select("*").eq("restaurant_id", restaurant.id).order("name"),
      supabase
        .from("print_bridge_devices")
        .select("*")
        .eq("restaurant_id", restaurant.id)
        .order("created_at"),
    ]);
    setSettings((s as RestaurantOrderingSettings) ?? defaultSettings(restaurant.id));
    setPrinters((p as PrinterRow[]) ?? []);
    setBridges((b as PrintBridgeDevice[]) ?? []);
  }, [restaurant]);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveSettings(patch: Partial<RestaurantOrderingSettings>) {
    if (!restaurant || !settings) return;
    setSaving(true);
    const next = { ...settings, ...patch, restaurant_id: restaurant.id };
    const { data, error } = await supabase
      .from("restaurant_ordering_settings")
      .upsert(next)
      .select("*")
      .single();
    setSaving(false);
    if (error) {
      setMessage(error.message);
      return;
    }
    setSettings(data as RestaurantOrderingSettings);
    setMessage("Saved.");
  }

  async function addPrinter(type: "bridge" | "network_escpos") {
    if (!restaurant) return;
    const { data, error } = await supabase
      .from("printers")
      .insert({
        restaurant_id: restaurant.id,
        name: type === "bridge" ? "Kitchen printer" : "Network printer",
        type,
        role: "kitchen",
        connection:
          type === "network_escpos"
            ? { host: "192.168.1.50", port: 9100 }
            : { device_name: "USB thermal" },
      })
      .select("*")
      .single();
    if (error) {
      setMessage(error.message);
      return;
    }
    setPrinters((list) => [...list, data as PrinterRow]);
  }

  async function updatePrinter(id: string, patch: Partial<PrinterRow>) {
    setPrinters((list) => list.map((p) => (p.id === id ? { ...p, ...patch } : p)));
    await supabase.from("printers").update(patch).eq("id", id);
  }

  async function removePrinter(id: string) {
    if (!confirm("Remove this printer?")) return;
    setPrinters((list) => list.filter((p) => p.id !== id));
    await supabase.from("printers").delete().eq("id", id);
  }

  async function testPrint(id: string) {
    const { error } = await supabase.rpc("enqueue_test_print", { p_printer_id: id });
    setMessage(error ? error.message : "Test print queued — check the print bridge.");
  }

  async function createBridge() {
    if (!restaurant) return;
    const { data, error } = await supabase
      .from("print_bridge_devices")
      .insert({ restaurant_id: restaurant.id, name: "Counter bridge" })
      .select("*")
      .single();
    if (error) {
      setMessage(error.message);
      return;
    }
    setBridges((list) => [...list, data as PrintBridgeDevice]);
  }

  async function copyToken(token: string) {
    await navigator.clipboard.writeText(token);
    setMessage("Bridge token copied.");
  }

  if (!restaurant || !settings) return null;

  const taxPercent = (settings.tax_rate_bps / 100).toFixed(2);

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-2xl font-semibold">Ordering & printers</h1>
      <p className="mt-1 text-sm text-smoke">
        Turn on QR + POS ordering, tax, and kitchen/receipt printers.
      </p>

      {message && (
        <div className="mt-4 rounded-xl border border-live/30 bg-live/10 px-3 py-2 text-sm">
          {message}
        </div>
      )}

      {!settings.enabled && (
        <div className="card mt-6 border-brand/25 bg-brand/5 p-5">
          <p className="font-semibold">Get ordering live in a minute</p>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-smoke">
            <li>Enable ordering below</li>
            <li>Choose single restaurant QR or per-table codes on Floor</li>
            <li>Open Kitchen on a tablet and take a test order from POS</li>
          </ol>
          <button
            className="btn-primary mt-4"
            onClick={() => void saveSettings({ enabled: true })}
          >
            Enable ordering now
          </button>
        </div>
      )}

      <section className="card mt-6 space-y-4 p-5">
        <h2 className="font-semibold">Ordering</h2>
        <label className="flex items-center justify-between gap-3 text-sm">
          <span>Enable ordering</span>
          <input
            type="checkbox"
            checked={settings.enabled}
            onChange={(e) => void saveSettings({ enabled: e.target.checked })}
          />
        </label>
        <label className="block text-sm">
          Mode
          <select
            className="input mt-1"
            value={settings.mode}
            onChange={(e) =>
              void saveSettings({ mode: e.target.value as "hub_only" | "tables" })
            }
          >
            <option value="hub_only">Single restaurant QR</option>
            <option value="tables">Per-table QR</option>
          </select>
        </label>
        <label className="block text-sm">
          Tax rate (%)
          <input
            className="input mt-1"
            type="number"
            min={0}
            max={50}
            step={0.01}
            value={taxPercent}
            onChange={(e) =>
              void saveSettings({
                tax_rate_bps: Math.round(Number(e.target.value || 0) * 100),
              })
            }
          />
        </label>
        <label className="flex items-center justify-between gap-3 text-sm">
          <span>Accept QR guest orders</span>
          <input
            type="checkbox"
            checked={settings.accept_qr_orders}
            onChange={(e) => void saveSettings({ accept_qr_orders: e.target.checked })}
          />
        </label>
        <label className="flex items-center justify-between gap-3 text-sm">
          <span>Auto-send to kitchen on submit</span>
          <input
            type="checkbox"
            checked={settings.auto_send_to_kitchen}
            onChange={(e) => void saveSettings({ auto_send_to_kitchen: e.target.checked })}
          />
        </label>
        <label className="flex items-center justify-between gap-3 text-sm">
          <span>Require guest name</span>
          <input
            type="checkbox"
            checked={settings.require_guest_name}
            onChange={(e) => void saveSettings({ require_guest_name: e.target.checked })}
          />
        </label>
        <div className="flex flex-wrap gap-2 pt-2">
          <Link to="/app/floor" className="btn-secondary">
            Floor plan
          </Link>
          <Link to="/app/kitchen" className="btn-secondary">
            Kitchen board
          </Link>
          <Link to="/app/pos" className="btn-secondary">
            Point of sale
          </Link>
          <button className="btn-ghost" disabled={saving} onClick={() => setMessage("Settings saved.")}>
            {saving ? "Saving…" : "Saved automatically"}
          </button>
        </div>
      </section>

      <section className="card mt-6 space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Printers</h2>
          <div className="flex gap-2">
            <button className="btn-secondary" onClick={() => void addPrinter("bridge")}>
              <Plus size={14} /> Bridge / USB
            </button>
            <button className="btn-secondary" onClick={() => void addPrinter("network_escpos")}>
              <Plus size={14} /> Network IP
            </button>
          </div>
        </div>
        <p className="text-sm text-smoke">
          Bridge printers are claimed by the local print agent. Network printers need host:port
          (usually 9100) and the same agent on the LAN.
        </p>
        {printers.length === 0 && (
          <p className="text-sm text-smoke">No printers yet.</p>
        )}
        {printers.map((p) => {
          const conn = p.connection ?? {};
          return (
            <div key={p.id} className="rounded-xl border border-mist p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <input
                  className="input max-w-xs font-medium"
                  value={p.name}
                  onChange={(e) => void updatePrinter(p.id, { name: e.target.value })}
                />
                <div className="flex gap-1">
                  <button className="btn-ghost" onClick={() => void testPrint(p.id)}>
                    <Printer size={14} /> Test
                  </button>
                  <button className="btn-ghost text-alert" onClick={() => void removePrinter(p.id)}>
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
              <div className="mt-2 grid gap-2 sm:grid-cols-3">
                <select
                  className="input"
                  value={p.role}
                  onChange={(e) =>
                    void updatePrinter(p.id, {
                      role: e.target.value as "kitchen" | "receipt",
                    })
                  }
                >
                  <option value="kitchen">Kitchen</option>
                  <option value="receipt">Receipt</option>
                </select>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={p.enabled}
                    onChange={(e) => void updatePrinter(p.id, { enabled: e.target.checked })}
                  />
                  Enabled
                </label>
                <p className="text-xs text-smoke self-center capitalize">{p.type.replace("_", " ")}</p>
              </div>
              {p.type === "network_escpos" && (
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <input
                    className="input"
                    placeholder="Host IP"
                    value={String(conn.host ?? "")}
                    onChange={(e) =>
                      void updatePrinter(p.id, {
                        connection: { ...conn, host: e.target.value, port: conn.port ?? 9100 },
                      })
                    }
                  />
                  <input
                    className="input"
                    type="number"
                    placeholder="Port"
                    value={Number(conn.port ?? 9100)}
                    onChange={(e) =>
                      void updatePrinter(p.id, {
                        connection: {
                          ...conn,
                          host: conn.host ?? "",
                          port: Number(e.target.value) || 9100,
                        },
                      })
                    }
                  />
                </div>
              )}
            </div>
          );
        })}
      </section>

      <section className="card mt-6 space-y-4 p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold">Print bridge</h2>
          <button className="btn-secondary" onClick={() => void createBridge()}>
            <Plus size={14} /> Create device
          </button>
        </div>
        <p className="text-sm text-smoke">
          Run <code className="rounded bg-cloud px-1">tools/print-bridge</code> on a counter PC
          with the device token. It claims both bridge and network print jobs.
        </p>
        <Link to="/app/print-station" className="btn-ghost inline-flex">
          Open print station
        </Link>
        {bridges.map((b) => (
          <div
            key={b.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-mist px-3 py-2"
          >
            <div>
              <p className="text-sm font-medium">{b.name}</p>
              <p className="font-mono text-[11px] text-smoke">{b.device_token}</p>
              <p className="text-[11px] text-smoke">
                Last seen:{" "}
                {b.last_seen_at ? new Date(b.last_seen_at).toLocaleString() : "never"}
              </p>
            </div>
            <button className="btn-ghost" onClick={() => void copyToken(b.device_token)}>
              <Copy size={14} /> Copy token
            </button>
          </div>
        ))}
      </section>
    </div>
  );
}
