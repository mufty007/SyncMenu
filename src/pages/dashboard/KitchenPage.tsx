import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Bell, BellOff } from "lucide-react";
import KitchenBoard, { useTicketChime, type KitchenTicket } from "../../components/kitchen/KitchenBoard";
import { useAuth } from "../../context/AuthContext";
import { useSoundBlocked } from "../../lib/chime";
import { loadKitchenOrders, subscribeOrders, type OrderWithItems } from "../../lib/orders";
import { supabase } from "../../lib/supabase";

const SOUND_KEY = "syncmenu.kitchen.sound";

function toTicket(o: OrderWithItems): KitchenTicket {
  const items = (o.order_items ?? [])
    .filter((i) => !["voided", "served"].includes(i.kitchen_status))
    .sort((a, b) => (a.round ?? 1) - (b.round ?? 1) || a.created_at.localeCompare(b.created_at));
  return {
    id: o.id,
    order_number: o.order_number,
    source: o.source,
    status: o.status,
    table_label: o.floor_tables?.label ?? null,
    guest_label: o.guest_label,
    notes: o.notes,
    since: items[0]?.created_at ?? o.submitted_at ?? o.created_at,
    items: items.map((i) => ({
      id: i.id,
      name: i.name,
      qty: i.qty,
      instructions: i.instructions,
      options: (i.options ?? []).map((x) => x.name),
      round: i.round ?? 1,
      ready: i.kitchen_status === "ready",
    })),
  };
}

export default function KitchenPage() {
  const { restaurant } = useAuth();
  const [orders, setOrders] = useState<OrderWithItems[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [soundOn, setSoundOn] = useState(() => localStorage.getItem(SOUND_KEY) !== "0");
  useSoundBlocked();

  const load = useCallback(async () => {
    if (!restaurant) return;
    try {
      setOrders(await loadKitchenOrders(restaurant.id));
      setError(null);
    } catch {
      // Keep the tickets already on screen: an empty board looks like no orders.
      setError("Couldn't refresh the orders. Trying again…");
    }
  }, [restaurant]);

  useEffect(() => {
    if (!restaurant) return;
    void load();
    const t = setInterval(() => void load(), 12_000);
    const off = subscribeOrders(restaurant.id, () => void load());
    return () => {
      clearInterval(t);
      off();
    };
  }, [restaurant, load]);

  const tickets = useMemo(
    () =>
      orders
        ?.map(toTicket)
        .filter((t) => t.items.length > 0)
        .sort((a, b) => Number(a.status === "ready") - Number(b.status === "ready") || a.since.localeCompare(b.since)) ?? null,
    [orders]
  );
  useTicketChime(tickets, soundOn);

  function toggleSound() {
    localStorage.setItem(SOUND_KEY, soundOn ? "0" : "1");
    setSoundOn(!soundOn);
  }

  async function setStatus(id: string, status: "ready" | "served") {
    setBusy(id);
    const { error: err } = await supabase.rpc("set_order_status", { p_order_id: id, p_status: status });
    await load();
    if (err) setError(err.message);
    setBusy(null);
  }

  if (!restaurant) return null;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Kitchen</h1>
          <p className="mt-1 text-sm text-smoke">
            Every order the kitchen still has to make. For a tablet in the kitchen, pair a{" "}
            <Link to="/app/pos" className="font-medium text-ink underline">
              kitchen screen
            </Link>
            .
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn-ghost" onClick={toggleSound}>
            {soundOn ? <Bell size={16} /> : <BellOff size={16} />}
            {soundOn ? "Sound on" : "Sound off"}
          </button>
          <Link to="/app/orders" className="btn-ghost">
            History
          </Link>
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-4 rounded-xl bg-alert/10 px-4 py-3 text-sm font-medium text-alert">
          {error}
        </p>
      )}
      {tickets === null && !error && (
        <div className="mt-10 flex justify-center">
          <div className="h-8 w-8 animate-spin rounded-full border-[3px] border-mist border-t-brand" />
        </div>
      )}
      {tickets?.length === 0 && (
        <div className="card mt-6 px-6 py-14 text-center">
          <p className="font-medium">No orders right now</p>
          <p className="mt-1 text-sm text-smoke">New ones show up here by themselves.</p>
        </div>
      )}
      {tickets && tickets.length > 0 && (
        <div className="mt-6">
          <KitchenBoard tickets={tickets} busyId={busy} onStatus={(id, s) => void setStatus(id, s)} />
        </div>
      )}
    </div>
  );
}
