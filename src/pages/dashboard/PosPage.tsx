import { useCallback, useEffect, useMemo, useState } from "react";
import { Minus, Plus, ShoppingBag, Trash2, CreditCard, Banknote } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { formatPrice } from "../../lib/format";
import { supabase } from "../../lib/supabase";
import type {
  CartLine,
  FloorTable,
  Menu,
  MenuItem,
  MenuSection,
  Order,
  OrderItem,
} from "../../lib/types";

type SectionWithItems = MenuSection & { items: MenuItem[] };

export default function PosPage() {
  const { restaurant } = useAuth();
  const [menus, setMenus] = useState<Menu[]>([]);
  const [sections, setSections] = useState<SectionWithItems[]>([]);
  const [tables, setTables] = useState<FloorTable[]>([]);
  const [menuId, setMenuId] = useState<string>("");
  const [tableId, setTableId] = useState<string>("");
  const [guestLabel, setGuestLabel] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [openOrders, setOpenOrders] = useState<(Order & { order_items: OrderItem[] })[]>([]);
  const [activeOrderId, setActiveOrderId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [noteDraft, setNoteDraft] = useState<Record<string, string>>({});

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
    if (ids.length === 0) {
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
  }, [menuId]);

  const loadTables = useCallback(async () => {
    if (!restaurant) return;
    const { data } = await supabase
      .from("floor_tables")
      .select("*")
      .eq("restaurant_id", restaurant.id)
      .order("sort_order")
      .order("label");
    setTables((data as FloorTable[]) ?? []);
  }, [restaurant]);

  const loadOpenOrders = useCallback(async () => {
    if (!restaurant) return;
    const { data } = await supabase
      .from("orders")
      .select("*, order_items(*)")
      .eq("restaurant_id", restaurant.id)
      .eq("source", "pos")
      .in("status", ["open", "submitted", "in_kitchen", "ready"])
      .order("created_at", { ascending: false });
    setOpenOrders((data as (Order & { order_items: OrderItem[] })[]) ?? []);
  }, [restaurant]);

  useEffect(() => {
    void loadMenus();
    void loadTables();
    void loadOpenOrders();
  }, [loadMenus, loadTables, loadOpenOrders]);

  useEffect(() => {
    void loadMenuBody();
  }, [loadMenuBody]);

  const subtotal = useMemo(
    () => cart.reduce((sum, line) => sum + line.unit_price * line.qty, 0),
    [cart]
  );

  function addToCart(item: MenuItem) {
    setCart((prev) => {
      const existing = prev.find((l) => l.menu_item_id === item.id && !l.instructions);
      if (existing) {
        return prev.map((l) =>
          l === existing ? { ...l, qty: l.qty + 1 } : l
        );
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

  async function sendOrder(andPay?: "cash" | "external") {
    if (!restaurant || cart.length === 0) return;
    setBusy(true);
    setMessage(null);
    try {
      let orderId = activeOrderId;
      if (!orderId) {
        const { data, error } = await supabase.rpc("create_pos_order", {
          p_restaurant_id: restaurant.id,
          p_table_id: tableId || null,
          p_guest_label: guestLabel || null,
        });
        if (error) throw error;
        orderId = (data as Order).id;
        setActiveOrderId(orderId);
      }

      for (const line of cart) {
        const { error } = await supabase.rpc("add_order_item", {
          p_order_id: orderId,
          p_menu_item_id: line.menu_item_id,
          p_qty: line.qty,
          p_instructions: line.instructions || noteDraft[line.menu_item_id] || "",
        });
        if (error) throw error;
      }

      const { error: submitErr } = await supabase.rpc("submit_order", {
        p_order_id: orderId,
      });
      if (submitErr) throw submitErr;

      if (andPay) {
        const { error: payErr } = await supabase.rpc("mark_order_paid", {
          p_order_id: orderId,
          p_method: andPay,
        });
        if (payErr) throw payErr;
      }

      setCart([]);
      setNoteDraft({});
      setActiveOrderId(null);
      setGuestLabel("");
      setMessage(andPay ? "Order sent and marked paid." : "Order sent to kitchen.");
      await loadOpenOrders();
      await loadTables();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Could not send order");
    } finally {
      setBusy(false);
    }
  }

  async function payExisting(orderId: string, method: "cash" | "external") {
    setBusy(true);
    try {
      const { error } = await supabase.rpc("mark_order_paid", {
        p_order_id: orderId,
        p_method: method,
      });
      if (error) throw error;
      setMessage("Marked paid.");
      await loadOpenOrders();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Payment failed");
    } finally {
      setBusy(false);
    }
  }

  async function startCloverPay(orderId: string) {
    setBusy(true);
    setMessage(null);
    try {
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
      const body = (await res.json()) as { error?: string; checkout_url?: string; href?: string };
      if (!res.ok) throw new Error(body.error || "Clover payment failed");
      const url = body.checkout_url || body.href;
      if (url) window.open(url, "_blank", "noopener,noreferrer");
      else setMessage("Clover payment session created.");
      await loadOpenOrders();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Clover payment failed");
    } finally {
      setBusy(false);
    }
  }

  if (!restaurant) return null;

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <div>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold">POS</h1>
            <p className="mt-1 text-sm text-smoke">Take orders at the counter or table.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              className="input w-auto"
              value={menuId}
              onChange={(e) => setMenuId(e.target.value)}
            >
              {menus.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
            {tables.length > 0 && (
              <select
                className="input w-auto"
                value={tableId}
                onChange={(e) => setTableId(e.target.value)}
              >
                <option value="">No table</option>
                {tables.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label} ({t.status})
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        <div className="mt-4">
          <input
            className="input max-w-xs"
            placeholder="Guest name (optional)"
            value={guestLabel}
            onChange={(e) => setGuestLabel(e.target.value)}
          />
        </div>

        {message && (
          <div className="mt-4 rounded-xl border border-live/30 bg-live/10 px-3 py-2 text-sm">
            {message}
          </div>
        )}

        <div className="mt-6 space-y-6">
          {sections.map((section) => (
            <section key={section.id}>
              <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-smoke">
                {section.name}
              </h2>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
                {section.items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => addToCart(item)}
                    className="rounded-xl border border-mist bg-white p-3 text-left transition hover:border-brand/40 hover:bg-brand/5"
                  >
                    <p className="line-clamp-2 text-sm font-medium">{item.name}</p>
                    <p className="mt-1 text-sm font-semibold text-brand">
                      {formatPrice(item.price, restaurant.currency)}
                    </p>
                  </button>
                ))}
              </div>
            </section>
          ))}
          {sections.length === 0 && (
            <p className="text-sm text-smoke">Pick a menu with available items.</p>
          )}
        </div>

        {openOrders.length > 0 && (
          <div className="mt-10">
            <h2 className="text-lg font-semibold">Open POS tickets</h2>
            <div className="mt-3 space-y-2">
              {openOrders.map((o) => (
                <div
                  key={o.id}
                  className="rounded-xl border border-mist px-3 py-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium">
                        #{o.order_number} · {o.status} · {o.payment_status}
                      </p>
                      <p className="text-xs text-smoke">
                        {(o.order_items ?? []).filter((i) => i.kitchen_status !== "voided").length}{" "}
                        items · {formatPrice(Number(o.total), restaurant.currency)}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {o.payment_status !== "paid" && (
                        <>
                          <button
                            className="btn-ghost"
                            disabled={busy}
                            onClick={() => void payExisting(o.id, "cash")}
                          >
                            <Banknote size={14} /> Cash
                          </button>
                          <button
                            className="btn-ghost"
                            disabled={busy}
                            onClick={() => void payExisting(o.id, "external")}
                          >
                            External
                          </button>
                          <button
                            className="btn-secondary"
                            disabled={busy}
                            onClick={() => void startCloverPay(o.id)}
                          >
                            <CreditCard size={14} /> Clover
                          </button>
                        </>
                      )}
                      <button
                        className="btn-ghost text-alert"
                        disabled={busy}
                        onClick={async () => {
                          if (!confirm(`Cancel order #${o.order_number}?`)) return;
                          setBusy(true);
                          await supabase.rpc("set_order_status", {
                            p_order_id: o.id,
                            p_status: "canceled",
                          });
                          await loadOpenOrders();
                          setBusy(false);
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                  <ul className="mt-2 space-y-1 border-t border-mist/60 pt-2">
                    {(o.order_items ?? [])
                      .filter((i) => i.kitchen_status !== "voided")
                      .map((item) => (
                        <li
                          key={item.id}
                          className="flex items-center justify-between gap-2 text-xs"
                        >
                          <span>
                            {item.qty}× {item.name}
                          </span>
                          <button
                            className="text-alert underline"
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true);
                              await supabase.rpc("void_order_item", {
                                p_order_item_id: item.id,
                                p_reason: "voided from POS",
                              });
                              await loadOpenOrders();
                              setBusy(false);
                            }}
                          >
                            Void
                          </button>
                        </li>
                      ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <aside className="card sticky top-4 h-fit p-4">
        <div className="flex items-center gap-2 font-semibold">
          <ShoppingBag size={18} /> Cart
        </div>
        {cart.length === 0 ? (
          <p className="mt-4 text-sm text-smoke">Tap items to add them.</p>
        ) : (
          <ul className="mt-4 space-y-3">
            {cart.map((line, index) => (
              <li key={`${line.menu_item_id}-${index}`} className="text-sm">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{line.name}</p>
                    <p className="text-smoke">
                      {formatPrice(line.unit_price, restaurant.currency)}
                    </p>
                    <input
                      className="input mt-1 py-1 text-xs"
                      placeholder="Special instructions"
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
                  <div className="flex items-center gap-1">
                    <button className="btn-ghost px-1.5 py-1" onClick={() => updateQty(index, -1)}>
                      <Minus size={14} />
                    </button>
                    <span className="w-5 text-center font-semibold">{line.qty}</span>
                    <button className="btn-ghost px-1.5 py-1" onClick={() => updateQty(index, 1)}>
                      <Plus size={14} />
                    </button>
                    <button
                      className="btn-ghost px-1.5 py-1 text-alert"
                      onClick={() => setCart((prev) => prev.filter((_, i) => i !== index))}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-4 border-t border-mist pt-3">
          <div className="flex justify-between text-sm">
            <span className="text-smoke">Subtotal</span>
            <span className="font-semibold">
              {formatPrice(subtotal, restaurant.currency)}
            </span>
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-2">
          <button
            className="btn-primary w-full"
            disabled={busy || cart.length === 0}
            onClick={() => void sendOrder()}
          >
            Send to kitchen
          </button>
          <button
            className="btn-secondary w-full"
            disabled={busy || cart.length === 0}
            onClick={() => void sendOrder("cash")}
          >
            <Banknote size={14} /> Send + cash paid
          </button>
          <button
            className="btn-ghost w-full"
            disabled={busy || cart.length === 0}
            onClick={() => void sendOrder("external")}
          >
            Send + external card
          </button>
        </div>
      </aside>
    </div>
  );
}
