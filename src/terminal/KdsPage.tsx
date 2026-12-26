import { useCallback, useEffect, useState } from "react";
import { VolumeX } from "lucide-react";
import KitchenBoard, { useTicketChime, type KitchenTicket } from "../components/kitchen/KitchenBoard";
import { useSoundBlocked } from "../lib/chime";
import { subscribeOrders } from "../lib/orders";
import { call, errorText, PosError, useOnline, type Bootstrap } from "./api";
import { Device, type DeviceContext } from "./device";
import { Spinner } from "./ui";

export default function KdsPage() {
  return <Device<Bootstrap> kind="kitchen">{(ctx) => <Kitchen ctx={ctx} />}</Device>;
}

function Kitchen({ ctx }: { ctx: DeviceContext<Bootstrap> }) {
  const { token, boot, unpair } = ctx;
  const online = useOnline();
  const muted = useSoundBlocked();
  const [tickets, setTickets] = useState<KitchenTicket[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handle = useCallback(
    (e: unknown) => {
      if (e instanceof PosError && e.kind === "unpaired") unpair();
      else if (!(e instanceof PosError && e.kind === "offline")) setError(errorText(e));
    },
    [unpair]
  );
  const load = useCallback(async () => {
    try {
      setTickets(await call<KitchenTicket[]>("kds_orders", { p_device: token }));
      setError(null);
    } catch (e) {
      handle(e);
    }
  }, [token, handle]);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), online ? 10_000 : 3000);
    const off = subscribeOrders(boot.restaurant.id, () => void load());
    return () => {
      clearInterval(t);
      off();
    };
  }, [load, online, boot.restaurant.id]);
  useTicketChime(tickets, true);

  async function setStatus(id: string, status: "ready" | "served") {
    setBusyId(id);
    try {
      await call("kds_set_status", { p_device: token, p_order_id: id, p_status: status });
      await load();
    } catch (e) {
      handle(e);
    }
    setBusyId(null);
  }

  if (!tickets && online) return <Spinner />;
  const making = tickets?.filter((t) => t.status !== "ready") ?? [];
  const ready = tickets?.filter((t) => t.status === "ready") ?? [];

  return (
    <div className="flex h-dvh flex-col bg-ink text-white">
      <header className="flex min-h-14 shrink-0 items-center justify-between gap-3 px-4">
        <h1 className="truncate text-lg font-semibold">
          Kitchen <span className="font-normal text-white/60">{boot.restaurant.name}</span>
        </h1>
        {muted && (
          <button type="button" className="flex min-h-12 items-center gap-2 rounded-xl bg-amber px-4 font-semibold text-ink">
            <VolumeX size={18} /> Tap to turn on sound
          </button>
        )}
      </header>
      {(!online || error) && (
        <p role="alert" className="bg-alert px-4 py-3 text-center font-medium">
          {!online ? "No connection. New orders won't show until it's back." : error}
        </p>
      )}
      <main className="min-h-0 flex-1 space-y-6 overflow-y-auto p-4 pt-1">
        {making.length === 0 && (
          <p className="py-16 text-center text-xl text-white/70">{ready.length ? "Nothing left to make." : "No orders right now."}</p>
        )}
        <KitchenBoard tickets={making} busyId={busyId} disabled={!online} onStatus={(id, s) => void setStatus(id, s)} />
        {ready.length > 0 && (
          <section>
            <h2 className="mb-3 text-lg font-semibold">Ready to hand over</h2>
            <KitchenBoard tickets={ready} busyId={busyId} disabled={!online} onStatus={(id, s) => void setStatus(id, s)} />
          </section>
        )}
      </main>
    </div>
  );
}
