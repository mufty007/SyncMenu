import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Bell, BellOff, ChefHat, Check, Clock } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { formatPrice } from "../../lib/format";
import {
  loadKitchenOrders,
  orderStatusLabel,
  subscribeOrders,
  type OrderWithItems,
} from "../../lib/orders";
import { supabase } from "../../lib/supabase";

const SOUND_KEY = "syncmenu.kitchen.sound";

function elapsedLabel(iso: string | null | undefined) {
  if (!iso) return "";
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (mins < 1) return "just now";
  if (mins === 1) return "1 min";
  if (mins < 60) return `${mins} min`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m`;
}

function playChime() {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = 880;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.4);
    osc.stop(ctx.currentTime + 0.45);
    void ctx.resume();
  } catch {
    /* ignore */
  }
}

export default function KitchenPage() {
  const { restaurant } = useAuth();
  const [orders, setOrders] = useState<OrderWithItems[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [soundOn, setSoundOn] = useState(() => localStorage.getItem(SOUND_KEY) !== "0");
  const [now, setNow] = useState(Date.now());
  const [flashIds, setFlashIds] = useState<Set<string>>(new Set());
  const knownIds = useRef<Set<string> | null>(null);

  const load = useCallback(async () => {
    if (!restaurant) return;
    try {
      const next = await loadKitchenOrders(restaurant.id);
      const nextIds = new Set(next.map((o) => o.id));
      if (knownIds.current) {
        const fresh = next.filter((o) => !knownIds.current!.has(o.id));
        if (fresh.length > 0) {
          if (soundOn) playChime();
          setFlashIds((prev) => {
            const copy = new Set(prev);
            fresh.forEach((o) => copy.add(o.id));
            return copy;
          });
          window.setTimeout(() => {
            setFlashIds((prev) => {
              const copy = new Set(prev);
              fresh.forEach((o) => copy.delete(o.id));
              return copy;
            });
          }, 4000);
        }
      }
      knownIds.current = nextIds;
      setOrders(next);
    } catch {
      setOrders([]);
    }
  }, [restaurant, soundOn]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!restaurant) return;
    return subscribeOrders(restaurant.id, () => void load());
  }, [restaurant, load]);

  useEffect(() => {
    const t = setInterval(() => void load(), 12_000);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  function toggleSound() {
    setSoundOn((v) => {
      localStorage.setItem(SOUND_KEY, v ? "0" : "1");
      return !v;
    });
  }

  async function bump(orderId: string, status: "ready" | "completed" | "in_kitchen") {
    setBusy(orderId);
    await supabase.rpc("set_order_status", { p_order_id: orderId, p_status: status });
    await load();
    setBusy(null);
  }

  if (!restaurant) return null;
  void now;

  const sorted = [...(orders ?? [])].sort((a, b) => {
    const ta = new Date(a.submitted_at ?? a.created_at).getTime();
    const tb = new Date(b.submitted_at ?? b.created_at).getTime();
    return ta - tb;
  });

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Kitchen</h1>
          <p className="mt-1 text-sm text-smoke">Live tickets from QR and POS orders.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn-ghost"
            onClick={toggleSound}
            title={soundOn ? "Mute new-ticket chime" : "Enable new-ticket chime"}
          >
            {soundOn ? <Bell size={16} /> : <BellOff size={16} />}
            {soundOn ? "Sound on" : "Sound off"}
          </button>
          <Link to="/app/orders" className="btn-ghost">
            History
          </Link>
          <div className="inline-flex items-center gap-2 rounded-full bg-cloud px-3 py-1.5 text-xs font-medium text-smoke">
            <ChefHat size={14} />
            {orders?.length ?? 0} active
          </div>
        </div>
      </div>

      {orders === null && (
        <div className="mt-10 flex justify-center">
          <div className="h-8 w-8 animate-spin rounded-full border-[3px] border-mist border-t-brand" />
        </div>
      )}

      {orders && orders.length === 0 && (
        <div className="card mt-8 flex flex-col items-center px-6 py-16 text-center">
          <Clock size={28} className="text-smoke" />
          <p className="mt-3 font-medium">No tickets yet</p>
          <p className="mt-1 max-w-sm text-sm text-smoke">
            When guests order from a QR or staff sends from POS, tickets land here in realtime.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Link to="/app/pos" className="btn-secondary">
              Open POS
            </Link>
            <Link to="/app/ordering" className="btn-ghost">
              Ordering settings
            </Link>
          </div>
        </div>
      )}

      <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {sorted.map((order) => {
          const items = (order.order_items ?? []).filter((i) => i.kitchen_status !== "voided");
          const tableLabel = order.floor_tables?.label;
          const age = elapsedLabel(order.submitted_at ?? order.created_at);
          const isNew = flashIds.has(order.id);
          const aging =
            order.submitted_at &&
            Date.now() - new Date(order.submitted_at).getTime() > 15 * 60_000;
          const accent = isNew
            ? "border-brand ring-2 ring-brand/30 bg-brand/10"
            : order.status === "ready"
              ? "border-live/40 bg-live/5"
              : aging
                ? "border-amber/50 bg-amber/10"
                : order.status === "in_kitchen"
                  ? "border-brand/30 bg-brand/5"
                  : "border-mist";
          return (
            <article key={order.id} className={`rounded-2xl border p-4 transition ${accent}`}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-smoke">
                    #{order.order_number} · {order.source.toUpperCase()}
                    {isNew && (
                      <span className="ml-2 rounded-full bg-brand px-2 py-0.5 text-[10px] text-white">
                        NEW
                      </span>
                    )}
                  </p>
                  <h2 className="mt-0.5 text-lg font-semibold">
                    {tableLabel ? `Table ${tableLabel}` : order.guest_label || "Walk-up"}
                  </h2>
                  <p className="text-xs text-smoke">
                    {orderStatusLabel(order.status)}
                    {age ? ` · ${age}` : ""}
                    {aging ? " · running long" : ""}
                  </p>
                </div>
                <p className="text-sm font-semibold">
                  {formatPrice(Number(order.total), restaurant.currency)}
                </p>
              </div>

              <ul className="mt-3 space-y-2 border-t border-mist/70 pt-3">
                {items.map((item) => (
                  <li key={item.id} className="text-sm">
                    <span className="font-semibold">{item.qty}×</span> {item.name}
                    {(item.options ?? []).map((o) => (
                      <p key={o.choice_id} className="pl-5 text-sm font-medium">
                        + {o.name}
                      </p>
                    ))}
                    {item.instructions && (
                      <p className="pl-5 text-xs font-medium text-brand">
                        Note: {item.instructions}
                      </p>
                    )}
                  </li>
                ))}
              </ul>

              {order.notes && (
                <p className="mt-2 rounded-lg bg-cloud px-2 py-1.5 text-xs text-smoke">
                  {order.notes}
                </p>
              )}

              <div className="mt-4 flex flex-wrap gap-2">
                {order.status !== "ready" && (
                  <button
                    className="btn-primary min-h-11 min-w-[7rem]"
                    disabled={busy === order.id}
                    onClick={() => void bump(order.id, "ready")}
                  >
                    <Check size={14} /> Ready
                  </button>
                )}
                <button
                  className="btn-secondary min-h-11"
                  disabled={busy === order.id}
                  onClick={() => void bump(order.id, "completed")}
                >
                  Done
                </button>
                {order.status === "submitted" && (
                  <button
                    className="btn-ghost min-h-11"
                    disabled={busy === order.id}
                    onClick={() => void bump(order.id, "in_kitchen")}
                  >
                    Start
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
