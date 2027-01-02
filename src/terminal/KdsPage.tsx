import { useCallback, useMemo, useState } from "react";
import { ListChecks, Search, UtensilsCrossed, VolumeX } from "lucide-react";
import KitchenBoard from "../components/kitchen/KitchenBoard";
import { useKitchen, type KitchenStep, type KitchenTicket } from "../components/kitchen/useKitchen";
import Logo from "../components/Logo";
import { LiveDot } from "../components/StagePill";
import { useSoundBlocked } from "../lib/chime";
import { useLive, useNow } from "../lib/live";
import { call, errorText, PosError, useOnline, type Bootstrap } from "./api";
import { IonContent, IonHeader, IonPage, IonToolbar } from "@ionic/react";
import PosShell from "../pos/PosShell";
import { Device, type DeviceContext } from "./device";
import { Sheet, Spinner } from "./ui";

export default function KdsPage({ embedded = false }: { embedded?: boolean }) {
  const page = <Device<Bootstrap> kind="kitchen">{(ctx) => <Kitchen ctx={ctx} />}</Device>;
  return embedded ? page : <PosShell>{page}</PosShell>;
}

function Kitchen({ ctx }: { ctx: DeviceContext<Bootstrap> }) {
  const { token, boot, unpair } = ctx;
  const online = useOnline();
  const muted = useSoundBlocked();
  const now = useNow();
  const [error, setError] = useState<string | null>(null);
  const [panel, setPanel] = useState<"totals" | "menu" | null>(null);

  const onError = useCallback(
    (e: unknown) => {
      if (e instanceof PosError && e.kind === "unpaired") unpair();
      else if (!e) setError(null);
      else if (!(e instanceof PosError && e.kind === "offline")) setError(errorText(e));
    },
    [unpair]
  );
  const { tickets, move, handOver } = useKitchen({
    restaurantId: boot.restaurant.id,
    every: online ? 10_000 : 3000,
    sound: true,
    fetchTickets: useCallback(() => call<KitchenTicket[]>("kds_orders", { p_device: token }), [token]),
    setItems: useCallback(
      (id: string, items: string[] | null, to: KitchenStep) =>
        call("kds_set_items", { p_device: token, p_order_id: id, p_item_ids: items, p_status: to }),
      [token]
    ),
    serve: useCallback((id: string) => call("kds_set_status", { p_device: token, p_order_id: id, p_status: "served" }), [token]),
    onError,
  });

  if (!tickets && online) {
    return (
      <IonPage>
        <IonContent>
          <Spinner />
        </IonContent>
      </IonPage>
    );
  }
  const list = tickets ?? [];
  const headerButton = "btn-secondary min-h-12 border-transparent max-sm:w-12 max-sm:px-0";

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <div className="flex w-full min-w-0 items-center gap-2">
            <span className="max-md:hidden"><Logo size={24} /></span>
            <div className="min-w-0 flex-1">
              <p className="text-xl font-medium tracking-[-0.03em]">Kitchen</p>
              <p className="truncate text-sm text-smoke">{boot.restaurant.name}</p>
            </div>
            <span className="max-sm:hidden"><LiveDot restaurantId={boot.restaurant.id} /></span>
            {muted && (
              <button type="button" className="btn-primary min-h-12 px-3" aria-label="Turn on sound">
                <VolumeX size={18} /> <span className="max-lg:hidden">Turn on sound</span>
              </button>
            )}
            <button type="button" className={headerButton} aria-label="To make" onClick={() => setPanel("totals")}>
              <ListChecks size={18} /> <span className="max-sm:hidden">To make</span>
            </button>
            <button type="button" className={headerButton} aria-label="Sold out" onClick={() => setPanel("menu")}>
              <UtensilsCrossed size={18} /> <span className="max-sm:hidden">Sold out</span>
            </button>
            <time className="px-1 text-xl font-medium tabular-nums tracking-[-0.03em] max-md:hidden sm:text-2xl">
              {new Date(now).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
            </time>
          </div>
        </IonToolbar>
      </IonHeader>
      {(!online || error) && (
        <p role="alert" className="bg-alert px-4 py-3 text-center font-medium text-white">
          {!online ? "No connection. New orders won't show until it's back." : error}
        </p>
      )}
      <IonContent scrollY={false}>
        <main className="app-wash h-full min-h-0 bg-cloud px-3 pt-2 sm:px-6">
          <KitchenBoard fill tickets={list} disabled={!online} onMove={move} onHandOver={handOver} />
        </main>
      </IonContent>
      {panel === "totals" && <Totals tickets={list} onClose={() => setPanel(null)} />}
      {panel === "menu" && <SoldOut token={token} restaurantId={boot.restaurant.id} onClose={() => setPanel(null)} />}
    </IonPage>
  );
}

/** Everything still to make, added up across tickets. */
function Totals({ tickets, onClose }: { tickets: KitchenTicket[]; onClose: () => void }) {
  const rows = useMemo(() => {
    const sum = new Map<string, { name: string; options: string; qty: number }>();
    for (const i of tickets.filter((t) => t.status !== "ready").flatMap((t) => t.items)) {
      if (i.ready) continue;
      const options = i.options.join(", ");
      const key = JSON.stringify([i.name, options]);
      const row = sum.get(key) ?? { name: i.name, options, qty: 0 };
      sum.set(key, { ...row, qty: row.qty + i.qty });
    }
    return [...sum.values()].sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name));
  }, [tickets]);
  return (
    <Sheet title="Still to make" onClose={onClose}>
      {rows.length === 0 && <p className="py-8 text-center text-smoke">Nothing left to make.</p>}
      <ul className="divide-y divide-mist">
        {rows.map((r) => (
          <li key={r.name + r.options} className="flex items-center gap-4 py-3">
            <span className="flex h-11 min-w-11 items-center justify-center rounded-full bg-brand/10 px-2 text-lg font-semibold tabular-nums text-rust">{r.qty}</span>
            <span className="text-lg font-medium leading-snug">
              {r.name}
              {r.options && <span className="block text-base font-normal text-smoke">{r.options}</span>}
            </span>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

interface MenuRow {
  id: string;
  name: string;
  available: boolean;
  section: string;
  menu: string;
}

/** Takes food off sale everywhere: terminals, phones, TVs and the dashboard. */
function SoldOut({ token, restaurantId, onClose }: { token: string; restaurantId: string; onClose: () => void }) {
  const [rows, setRows] = useState<MenuRow[] | null>(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setRows(await call<MenuRow[]>("kds_menu", { p_device: token }));
    } catch (e) {
      setError(errorText(e));
    }
  }, [token]);
  useLive(restaurantId, load, 60_000, "setup_updated");

  async function toggle(r: MenuRow) {
    setError(null);
    setRows((list) => list && list.map((x) => (x.id === r.id ? { ...x, available: !r.available } : x)));
    try {
      await call("kds_set_available", { p_device: token, p_item_id: r.id, p_available: !r.available });
    } catch (e) {
      setError(errorText(e));
    }
    await load();
  }

  const q = query.trim().toLowerCase();
  const list = (rows ?? []).filter((r) => r.name.toLowerCase().includes(q));
  const menus = new Set(rows?.map((r) => r.menu)).size;
  const off = list.filter((r) => !r.available);
  const row = (r: MenuRow) => (
    <li key={r.id}>
      <button type="button" role="switch" aria-checked={r.available} aria-label={r.name} className="flex min-h-16 w-full items-center gap-4 py-2 text-left" onClick={() => void toggle(r)}>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-lg font-medium">{r.name}</span>
          <span className="block truncate text-sm text-smoke">{menus > 1 ? `${r.menu}, ${r.section}` : r.section}</span>
        </span>
        <span className={`text-sm font-medium ${r.available ? "text-smoke" : "text-alert"}`}>{r.available ? "On sale" : "Sold out"}</span>
        <span className={`flex h-8 w-14 shrink-0 items-center rounded-full p-1 transition-colors ${r.available ? "bg-live" : "bg-mist"}`}>
          <span className={`size-6 rounded-full bg-white shadow transition-transform ${r.available ? "translate-x-6" : ""}`} />
        </span>
      </button>
    </li>
  );
  return (
    <Sheet title="Sold out" onClose={onClose}>
      <p className="text-smoke">Switch off what you've run out of. It stops selling on the POS app and on phones right away.</p>
      <div className="relative mt-4">
        <Search size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-smoke" />
        <input className="input min-h-12 rounded-full pl-11" placeholder="Search the menu" aria-label="Search the menu" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      {error && <p role="alert" className="mt-3 rounded-2xl bg-alert/10 px-4 py-3 text-sm font-medium text-alert">{error}</p>}
      {rows && list.length === 0 && <p className="py-8 text-center text-smoke">{q ? `Nothing matches "${query}".` : "No menu items yet."}</p>}
      <ul className="mt-2 divide-y divide-mist">
        {off.map(row)}
        {list.filter((r) => r.available).map(row)}
      </ul>
    </Sheet>
  );
}
