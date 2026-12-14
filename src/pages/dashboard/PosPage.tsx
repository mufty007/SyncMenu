import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  LayoutGrid,
  Map as MapIcon,
  Minus,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import NewOrderModal from "../../components/pos/NewOrderModal";
import OrderSuccess from "../../components/pos/OrderSuccess";
import PaymentModal from "../../components/pos/PaymentModal";
import TableSeat, {
  formatElapsed,
  tableStatusFromOrder,
  TableStatusLegend,
} from "../../components/pos/TableSeat";
import { useAuth } from "../../context/AuthContext";
import { formatPrice } from "../../lib/format";
import { subscribeOrders } from "../../lib/orders";
import { supabase } from "../../lib/supabase";
import type {
  CartLine,
  FloorPlan,
  FloorTable,
  Menu,
  MenuItem,
  MenuSection,
  Order,
  OrderItem,
  PaymentMethod,
} from "../../lib/types";

type SectionWithItems = MenuSection & { items: MenuItem[] };
type OpenOrder = Order & {
  order_items: OrderItem[];
  floor_tables?: { label: string } | null;
  guest_count?: number;
};

type View = "floor" | "order";

export default function PosPage() {
  const { restaurant } = useAuth();
  const [view, setView] = useState<View>("floor");
  const [plan, setPlan] = useState<FloorPlan | null>(null);
  const [tables, setTables] = useState<FloorTable[]>([]);
  const [menus, setMenus] = useState<Menu[]>([]);
  const [sections, setSections] = useState<SectionWithItems[]>([]);
  const [menuId, setMenuId] = useState("");
  const [sectionId, setSectionId] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [openOrders, setOpenOrders] = useState<OpenOrder[]>([]);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [activeOrderId, setActiveOrderId] = useState<string | null>(null);
  const [selectedTable, setSelectedTable] = useState<FloorTable | null>(null);
  const [guestLabel, setGuestLabel] = useState("");
  const [guestCount, setGuestCount] = useState(2);
  const [showNewOrder, setShowNewOrder] = useState(false);
  const [pendingTable, setPendingTable] = useState<FloorTable | null>(null);
  const [showPay, setShowPay] = useState(false);
  const [success, setSuccess] = useState<{
    orderNumber: number;
    paymentLabel: string;
    lines: CartLine[];
    subtotal: number;
    tax: number;
    tip: number;
    total: number;
    tableLabel?: string | null;
  } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cloverOk, setCloverOk] = useState(false);
  const [taxBps, setTaxBps] = useState(0);
  const [now, setNow] = useState(Date.now());

  const loadFloor = useCallback(async () => {
    if (!restaurant) return;
    const [{ data: plans }, { data: tableRows }, { data: settings }] = await Promise.all([
      supabase
        .from("floor_plans")
        .select("*")
        .eq("restaurant_id", restaurant.id)
        .order("created_at")
        .limit(1),
      supabase
        .from("floor_tables")
        .select("*")
        .eq("restaurant_id", restaurant.id)
        .order("sort_order")
        .order("label"),
      supabase
        .from("restaurant_ordering_settings")
        .select("tax_rate_bps")
        .eq("restaurant_id", restaurant.id)
        .maybeSingle(),
    ]);
    setPlan((plans as FloorPlan[] | null)?.[0] ?? null);
    setTables((tableRows as FloorTable[]) ?? []);
    setTaxBps(Number((settings as { tax_rate_bps?: number } | null)?.tax_rate_bps ?? 0));
  }, [restaurant]);

  const loadMenus = useCallback(async () => {
    if (!restaurant) return;
    const { data } = await supabase
      .from("menus")
      .select("*")
      .eq("restaurant_id", restaurant.id)
      .order("name");
    const list = (data as Menu[]) ?? [];
    setMenus(list);
    if (!menuId && list[0]) setMenuId(list[0].id);
  }, [restaurant, menuId]);

  const loadMenuBody = useCallback(async () => {
    if (!menuId) {
      setSections([]);
      return;
    }
    const { data: secs } = await supabase
      .from("menu_sections")
      .select("*")
      .eq("menu_id", menuId)
      .order("sort_order");
    const sectionRows = (secs as MenuSection[]) ?? [];
    const ids = sectionRows.map((s) => s.id);
    if (!ids.length) {
      setSections([]);
      return;
    }
    const { data: items } = await supabase
      .from("menu_items")
      .select("*")
      .in("section_id", ids)
      .order("sort_order");
    const itemRows = (items as MenuItem[]) ?? [];
    setSections(
      sectionRows.map((s) => ({
        ...s,
        items: itemRows.filter((i) => i.section_id === s.id && i.available),
      }))
    );
    if (sectionId !== "all" && !sectionRows.some((s) => s.id === sectionId)) {
      setSectionId("all");
    }
  }, [menuId, sectionId]);

  const loadOpenOrders = useCallback(async () => {
    if (!restaurant) return;
    const { data } = await supabase
      .from("orders")
      .select("*, order_items(*), floor_tables(label)")
      .eq("restaurant_id", restaurant.id)
      .not("status", "in", '("completed","canceled")')
      .order("created_at", { ascending: false });
    setOpenOrders((data as OpenOrder[]) ?? []);
  }, [restaurant]);

  const loadClover = useCallback(async () => {
    if (!restaurant) return;
    const { data } = await supabase.rpc("get_clover_integration", {
      p_restaurant_id: restaurant.id,
    });
    const row = data as { status?: string; connected?: boolean } | null;
    setCloverOk(Boolean(row?.connected || row?.status === "active"));
  }, [restaurant]);

  useEffect(() => {
    void loadFloor();
    void loadMenus();
    void loadOpenOrders();
    void loadClover();
  }, [loadFloor, loadMenus, loadOpenOrders, loadClover]);

  useEffect(() => {
    void loadMenuBody();
  }, [loadMenuBody]);

  useEffect(() => {
    if (!restaurant) return;
    return subscribeOrders(restaurant.id, () => {
      void loadOpenOrders();
      void loadFloor();
    });
  }, [restaurant, loadOpenOrders, loadFloor]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const ordersByTable = useMemo(() => {
    const map = new Map<string, OpenOrder>();
    for (const o of openOrders) {
      if (o.table_id && !map.has(o.table_id)) map.set(o.table_id, o);
    }
    return map;
  }, [openOrders]);

  const subtotal = useMemo(
    () => cart.reduce((sum, line) => sum + line.unit_price * line.qty, 0),
    [cart]
  );
  const tax = Math.round(subtotal * taxBps) / 10000;
  const total = subtotal + tax;

  const visibleItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sections
      .filter((s) => sectionId === "all" || s.id === sectionId)
      .flatMap((s) => s.items.map((item) => ({ section: s, item })))
      .filter(({ item }) => {
        if (!q) return true;
        return (
          item.name.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q)
        );
      });
  }, [sections, sectionId, query]);

  function addToCart(item: MenuItem) {
    setCart((prev) => {
      const existing = prev.find((l) => l.menu_item_id === item.id && !l.instructions);
      if (existing) {
        return prev.map((l) => (l === existing ? { ...l, qty: l.qty + 1 } : l));
      }
      return [
        ...prev,
        {
          menu_item_id: item.id,
          name: item.name,
          unit_price: Number(item.price),
          qty: 1,
          instructions: "",
        },
      ];
    });
  }

  function updateQty(index: number, delta: number) {
    setCart((prev) =>
      prev
        .map((l, i) => (i === index ? { ...l, qty: l.qty + delta } : l))
        .filter((l) => l.qty > 0)
    );
  }

  function openTable(table: FloorTable) {
    const existing = ordersByTable.get(table.id);
    if (existing) {
      setSelectedTable(table);
      setActiveOrderId(existing.id);
      setGuestLabel(existing.guest_label ?? "");
      setGuestCount(Number(existing.guest_count ?? 2));
      setCart(
        (existing.order_items ?? [])
          .filter((i) => i.kitchen_status !== "voided")
          .map((i) => ({
            menu_item_id: i.menu_item_id ?? i.id,
            name: i.name,
            unit_price: Number(i.unit_price),
            qty: i.qty,
            instructions: i.instructions,
          }))
      );
      setView("order");
      return;
    }
    setPendingTable(table);
    setShowNewOrder(true);
  }

  function startWalkup() {
    setPendingTable(null);
    setShowNewOrder(true);
  }

  function beginOrder({ guestCount: count, guestLabel: label }: { guestCount: number; guestLabel: string }) {
    setSelectedTable(pendingTable);
    setGuestCount(count);
    setGuestLabel(label);
    setActiveOrderId(null);
    setCart([]);
    setShowNewOrder(false);
    setPendingTable(null);
    setView("order");
  }

  async function sendAndMaybePay(method?: PaymentMethod) {
    if (!restaurant || cart.length === 0) return;
    setBusy(true);
    setMessage(null);
    try {
      let orderId = activeOrderId;
      if (!orderId) {
        const { data, error } = await supabase.rpc("create_pos_order", {
          p_restaurant_id: restaurant.id,
          p_table_id: selectedTable?.id ?? null,
          p_guest_label: guestLabel || null,
          p_notes: "",
          p_guest_count: guestCount,
        });
        if (error) throw error;
        orderId = (data as Order).id;
        setActiveOrderId(orderId);
      } else {
        // Adding more items to an existing open ticket
        for (const line of cart) {
          const already = openOrders
            .find((o) => o.id === orderId)
            ?.order_items?.some(
              (i) =>
                i.menu_item_id === line.menu_item_id &&
                i.qty === line.qty &&
                i.instructions === line.instructions &&
                i.kitchen_status !== "voided"
            );
          if (already) continue;
        }
      }

      // Always re-add cart lines for simplicity when creating new;
      // for existing tickets only add lines that look new (by comparing snapshot).
      const existingItems =
        openOrders.find((o) => o.id === orderId)?.order_items?.filter(
          (i) => i.kitchen_status !== "voided"
        ) ?? [];
      const isFreshTicket = existingItems.length === 0;

      if (isFreshTicket) {
        for (const line of cart) {
          const { error } = await supabase.rpc("add_order_item", {
            p_order_id: orderId,
            p_menu_item_id: line.menu_item_id,
            p_qty: line.qty,
            p_instructions: line.instructions || "",
          });
          if (error) throw error;
        }
      } else {
        // Diff: add only net-new cart rows not matching existing
        for (const line of cart) {
          const match = existingItems.find(
            (i) =>
              i.menu_item_id === line.menu_item_id &&
              i.instructions === line.instructions &&
              i.qty === line.qty
          );
          if (match) continue;
          const { error } = await supabase.rpc("add_order_item", {
            p_order_id: orderId,
            p_menu_item_id: line.menu_item_id,
            p_qty: line.qty,
            p_instructions: line.instructions || "",
          });
          if (error) throw error;
        }
      }

      const orderRow = openOrders.find((o) => o.id === orderId);
      if (!orderRow || orderRow.status === "open") {
        const { error: submitErr } = await supabase.rpc("submit_order", {
          p_order_id: orderId,
        });
        if (submitErr) throw submitErr;
      }

      let paymentLabel = "Unpaid — kitchen notified";
      if (method === "cash" || method === "external") {
        const { error: payErr } = await supabase.rpc("mark_order_paid", {
          p_order_id: orderId,
          p_method: method,
        });
        if (payErr) throw payErr;
        paymentLabel = method === "cash" ? "Cash" : "External card";
      } else if (method === "clover") {
        const { data: sessionData } = await supabase.auth.getSession();
        const token = sessionData.session?.access_token;
        const res = await fetch(
          `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/clover-create-payment`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
              apikey: import.meta.env.VITE_SUPABASE_ANON_KEY as string,
            },
            body: JSON.stringify({ order_id: orderId }),
          }
        );
        const body = (await res.json()) as { error?: string; checkout_url?: string };
        if (!res.ok) throw new Error(body.error || "Clover payment failed");
        if (body.checkout_url) window.open(body.checkout_url, "_blank", "noopener,noreferrer");
        paymentLabel = "Clover";
      }

      const { data: fresh } = await supabase
        .from("orders")
        .select("order_number, subtotal, tax, tip, total")
        .eq("id", orderId)
        .single();

      setSuccess({
        orderNumber: Number((fresh as Order)?.order_number ?? 0),
        paymentLabel,
        lines: [...cart],
        subtotal: Number((fresh as Order)?.subtotal ?? subtotal),
        tax: Number((fresh as Order)?.tax ?? tax),
        tip: Number((fresh as Order)?.tip ?? 0),
        total: Number((fresh as Order)?.total ?? total),
        tableLabel: selectedTable?.label,
      });
      setShowPay(false);
      setCart([]);
      setActiveOrderId(null);
      await loadOpenOrders();
      await loadFloor();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Could not complete order");
    } finally {
      setBusy(false);
    }
  }

  function resetToFloor() {
    setView("floor");
    setCart([]);
    setActiveOrderId(null);
    setSelectedTable(null);
    setSuccess(null);
    setShowPay(false);
    setMessage(null);
  }

  if (!restaurant) return null;
  void now;

  const width = plan?.canvas?.width ?? 1200;
  const height = plan?.canvas?.height ?? 800;

  return (
    <div className="-mx-4 -mt-4 min-h-[calc(100dvh-2rem)] bg-[#F4F6F8] sm:-mx-6 sm:-mt-6">
      {view === "floor" && (
        <div className="flex h-full min-h-[calc(100dvh-2rem)] flex-col">
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-mist bg-white px-4 py-3 sm:px-6">
            <div>
              <h1 className="text-xl font-semibold">Floor</h1>
              <p className="text-sm text-smoke">Tap a table to open or start an order.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <TableStatusLegend />
              <button type="button" className="btn-secondary" onClick={startWalkup}>
                <LayoutGrid size={15} /> Counter order
              </button>
              <Link to="/app/floor" className="btn-ghost">
                Edit layout
              </Link>
            </div>
          </header>

          {message && (
            <div className="mx-4 mt-3 rounded-xl border border-live/30 bg-live/10 px-3 py-2 text-sm sm:mx-6">
              {message}
            </div>
          )}

          <div className="relative flex-1 overflow-auto p-4 sm:p-6">
            {tables.length === 0 ? (
              <div className="card mx-auto mt-10 max-w-md p-8 text-center">
                <MapIcon className="mx-auto text-smoke" size={28} />
                <p className="mt-3 font-medium">No tables on the floor yet</p>
                <p className="mt-1 text-sm text-smoke">
                  Design your room first, or take a counter order without a table.
                </p>
                <div className="mt-4 flex justify-center gap-2">
                  <Link to="/app/floor" className="btn-primary">
                    Design floor
                  </Link>
                  <button type="button" className="btn-secondary" onClick={startWalkup}>
                    Counter order
                  </button>
                </div>
              </div>
            ) : (
              <div className="mx-auto max-w-6xl overflow-hidden rounded-3xl border border-mist bg-[#EAF2FB] shadow-sm">
                <div className="relative w-full" style={{ paddingBottom: `${(height / width) * 100}%` }}>
                  <div className="absolute inset-0">
                    {tables.map((table) => {
                      const order = ordersByTable.get(table.id);
                      const status = tableStatusFromOrder({
                        tableStatus: table.status,
                        orderStatus: order?.status,
                        paymentStatus: order?.payment_status,
                      });
                      const left = (Number(table.x) / width) * 100;
                      const top = (Number(table.y) / height) * 100;
                      return (
                        <div
                          key={table.id}
                          className="absolute -translate-x-1/2 -translate-y-1/2"
                          style={{
                            left: `${left + (Number(table.w) / width) * 50}%`,
                            top: `${top + (Number(table.h) / height) * 50}%`,
                          }}
                        >
                          <TableSeat
                            table={table}
                            status={status}
                            elapsed={formatElapsed(order?.submitted_at ?? order?.created_at)}
                            onClick={() => openTable(table)}
                          />
                          {table.zone && (
                            <p className="mt-[-2px] text-center text-[9px] font-medium uppercase tracking-wide text-smoke/80">
                              {table.zone}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Open tickets strip */}
          {openOrders.length > 0 && (
            <div className="border-t border-mist bg-white px-4 py-3 sm:px-6">
              <p className="text-xs font-semibold uppercase tracking-wide text-smoke">
                Open tickets
              </p>
              <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
                {openOrders.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    className="shrink-0 rounded-2xl border border-mist bg-cloud px-3 py-2 text-left text-sm"
                    onClick={() => {
                      const t = tables.find((x) => x.id === o.table_id) ?? null;
                      setSelectedTable(t);
                      setActiveOrderId(o.id);
                      setGuestLabel(o.guest_label ?? "");
                      setCart(
                        (o.order_items ?? [])
                          .filter((i) => i.kitchen_status !== "voided")
                          .map((i) => ({
                            menu_item_id: i.menu_item_id ?? i.id,
                            name: i.name,
                            unit_price: Number(i.unit_price),
                            qty: i.qty,
                            instructions: i.instructions,
                          }))
                      );
                      setView("order");
                    }}
                  >
                    <span className="font-semibold">#{o.order_number}</span>
                    <span className="ml-2 text-smoke">
                      {o.floor_tables?.label
                        ? `T-${o.floor_tables.label}`
                        : o.guest_label || "Counter"}
                    </span>
                    <span className="ml-2 font-medium tabular-nums">
                      {formatPrice(Number(o.total), restaurant.currency)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {view === "order" && (
        <div className="grid min-h-[calc(100dvh-2rem)] lg:grid-cols-[1fr_360px]">
          <div className="flex min-h-0 flex-col bg-white">
            <header className="flex flex-wrap items-center gap-3 border-b border-mist px-4 py-3 sm:px-5">
              <button type="button" className="btn-ghost" onClick={resetToFloor}>
                <ArrowLeft size={16} /> Floor
              </button>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">
                  {selectedTable
                    ? `Table ${selectedTable.label}`
                    : guestLabel || "Counter order"}
                  <span className="ml-2 font-normal text-smoke">
                    · {guestCount} guest{guestCount === 1 ? "" : "s"}
                  </span>
                </p>
              </div>
              <select
                className="input w-auto py-1.5"
                value={menuId}
                onChange={(e) => setMenuId(e.target.value)}
              >
                {menus.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </header>

            <div className="flex flex-wrap items-center gap-2 border-b border-mist px-4 py-3 sm:px-5">
              <div className="relative min-w-[180px] flex-1">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-smoke" />
                <input
                  className="input pl-9"
                  placeholder="Search menu…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
              <div className="flex gap-1.5 overflow-x-auto">
                <button
                  type="button"
                  className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ${
                    sectionId === "all" ? "bg-brand text-white" : "bg-cloud text-smoke"
                  }`}
                  onClick={() => setSectionId("all")}
                >
                  All
                </button>
                {sections.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ${
                      sectionId === s.id ? "bg-brand text-white" : "bg-cloud text-smoke"
                    }`}
                    onClick={() => setSectionId(s.id)}
                  >
                    {s.name}
                  </button>
                ))}
              </div>
            </div>

            {message && (
              <div className="mx-4 mt-3 rounded-xl border border-alert/30 bg-alert/5 px-3 py-2 text-sm text-alert sm:mx-5">
                {message}
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-4 sm:p-5">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
                {visibleItems.map(({ item }) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => addToCart(item)}
                    className="overflow-hidden rounded-2xl border border-mist bg-white text-left shadow-sm transition hover:border-brand/40 hover:shadow-md"
                  >
                    {item.image_url ? (
                      <img
                        src={item.image_url}
                        alt=""
                        className="aspect-[4/3] w-full object-cover"
                      />
                    ) : (
                      <div className="flex aspect-[4/3] items-center justify-center bg-cloud text-smoke">
                        <LayoutGrid size={22} />
                      </div>
                    )}
                    <div className="p-3">
                      <p className="line-clamp-2 text-sm font-semibold leading-snug">{item.name}</p>
                      <p className="mt-1 text-sm font-bold text-brand">
                        {formatPrice(item.price, restaurant.currency)}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
              {visibleItems.length === 0 && (
                <p className="py-16 text-center text-sm text-smoke">No items match.</p>
              )}
            </div>
          </div>

          <aside className="flex min-h-0 flex-col border-t border-mist bg-white lg:border-l lg:border-t-0">
            <div className="border-b border-mist px-4 py-4">
              <h2 className="font-semibold">Current order</h2>
              <p className="mt-0.5 text-xs text-smoke">
                {selectedTable
                  ? `Table ${selectedTable.label}`
                  : "Counter"}
                {guestLabel ? ` · ${guestLabel}` : ""}
              </p>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
              {cart.length === 0 && (
                <p className="text-sm text-smoke">Tap menu cards to add items.</p>
              )}
              {cart.map((line, index) => (
                <div key={`${line.menu_item_id}-${index}`} className="rounded-2xl border border-mist p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold">{line.name}</p>
                      <p className="text-xs text-brand">
                        {formatPrice(line.unit_price * line.qty, restaurant.currency)}
                      </p>
                      <input
                        className="input mt-2 py-1 text-xs"
                        placeholder="Notes (no onion…)"
                        value={line.instructions}
                        onChange={(e) =>
                          setCart((prev) =>
                            prev.map((l, i) =>
                              i === index ? { ...l, instructions: e.target.value } : l
                            )
                          )
                        }
                      />
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          className="btn-ghost px-1.5 py-1"
                          onClick={() => updateQty(index, -1)}
                        >
                          <Minus size={14} />
                        </button>
                        <span className="w-5 text-center text-sm font-semibold">{line.qty}</span>
                        <button
                          type="button"
                          className="btn-ghost px-1.5 py-1"
                          onClick={() => updateQty(index, 1)}
                        >
                          <Plus size={14} />
                        </button>
                      </div>
                      <button
                        type="button"
                        className="btn-ghost px-1.5 py-1 text-alert"
                        onClick={() => setCart((prev) => prev.filter((_, i) => i !== index))}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="border-t border-mist px-4 py-4">
              <dl className="space-y-1 text-sm">
                <div className="flex justify-between">
                  <dt className="text-smoke">Subtotal</dt>
                  <dd>{formatPrice(subtotal, restaurant.currency)}</dd>
                </div>
                {tax > 0 && (
                  <div className="flex justify-between">
                    <dt className="text-smoke">Tax</dt>
                    <dd>{formatPrice(tax, restaurant.currency)}</dd>
                  </div>
                )}
                <div className="flex justify-between text-base font-semibold">
                  <dt>Total</dt>
                  <dd className="tabular-nums">{formatPrice(total, restaurant.currency)}</dd>
                </div>
              </dl>
              <div className="mt-3 grid gap-2">
                <button
                  type="button"
                  className="btn-secondary w-full"
                  disabled={busy || cart.length === 0}
                  onClick={() => void sendAndMaybePay()}
                >
                  Send to kitchen
                </button>
                <button
                  type="button"
                  className="btn-primary w-full"
                  disabled={busy || cart.length === 0}
                  onClick={() => setShowPay(true)}
                >
                  Charge
                </button>
              </div>
            </div>
          </aside>
        </div>
      )}

      {showNewOrder && (
        <NewOrderModal
          table={pendingTable}
          onClose={() => {
            setShowNewOrder(false);
            setPendingTable(null);
          }}
          onStart={beginOrder}
        />
      )}

      {showPay && (
        <PaymentModal
          total={total}
          currency={restaurant.currency}
          cloverAvailable={cloverOk}
          busy={busy}
          onClose={() => setShowPay(false)}
          onPay={(method) => void sendAndMaybePay(method)}
        />
      )}

      {success && (
        <OrderSuccess
          {...success}
          currency={restaurant.currency}
          onDone={resetToFloor}
          onNew={() => {
            setSuccess(null);
            startWalkup();
          }}
        />
      )}
    </div>
  );
}
