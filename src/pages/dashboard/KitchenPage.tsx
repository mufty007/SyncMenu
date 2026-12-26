import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Bell, BellOff, ChefHat } from "lucide-react";
import KitchenBoard, { useTicketChime, type KitchenTicket } from "../../components/kitchen/KitchenBoard";
import { EmptyState, Notice, PageHeader, Skeletons } from "../../components/ui";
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
      <PageHeader
        title="Kitchen"
        subtitle={
          <>
            Every order still to make. For a tablet in the kitchen, pair a{" "}
            <Link to="/app/pos" className="font-medium text-ink underline underline-offset-2">
              kitchen screen
            </Link>
            .
          </>
        }
        actions={
          <button type="button" className="btn-secondary" onClick={toggleSound}>
            {soundOn ? <Bell size={16} /> : <BellOff size={16} />}
            {soundOn ? "Sound on" : "Sound off"}
          </button>
        }
      />
      {error && <Notice tone="red" className="mb-6">{error}</Notice>}
      {tickets === null && !error && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <Skeletons className="h-56" />
        </div>
      )}
      {tickets?.length === 0 && (
        <div className="card">
          <EmptyState icon={ChefHat} title="All caught up" hint="New orders show up here by themselves, with a sound." />
        </div>
      )}
      {tickets && tickets.length > 0 && (
        <div>
          <KitchenBoard tickets={tickets} busyId={busy} onStatus={(id, s) => void setStatus(id, s)} />
        </div>
      )}
    </div>
  );
}
