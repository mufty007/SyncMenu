import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import Logo from "../components/Logo";
import CustomerMenuList from "../components/CustomerMenuList";
import {
  GuestCartButton,
  GuestCartSheet,
  useGuestCart,
} from "../components/GuestOrderCart";
import { supabase } from "../lib/supabase";
import type { MenuItem, MenuSection, TemplateConfig } from "../lib/types";

interface OrderingContext {
  status: "ok" | "not_found" | "disabled";
  ordering_enabled?: boolean;
  mode?: "hub_only" | "tables";
  tax_rate_bps?: number;
  tip_prompts?: number[];
  require_guest_name?: boolean;
  accept_qr_orders?: boolean;
  clover_payments?: boolean;
  restaurant?: {
    id: string;
    name: string;
    logo_url: string | null;
    brand_color: string;
    currency: string;
  };
  table?: { id: string; label: string; seat_count: number } | null;
  menus?: {
    id: string;
    name: string;
    template_config: Partial<TemplateConfig>;
    sections: (MenuSection & { items: MenuItem[] })[];
  }[];
}

export default function GuestOrderPage() {
  const { token } = useParams();
  const [search] = useSearchParams();
  const restaurantIdParam = search.get("r");
  const [ctx, setCtx] = useState<OrderingContext | null>(null);
  const [menuIndex, setMenuIndex] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState<{ orderNumber: number; id: string } | null>(null);
  const cartApi = useGuestCart();

  useEffect(() => {
    void (async () => {
      const { data } = await supabase.rpc("get_ordering_context", {
        p_restaurant_id: restaurantIdParam,
        p_table_token: token ?? null,
      });
      setCtx((data as OrderingContext) ?? { status: "not_found" });
    })();
  }, [token, restaurantIdParam]);

  if (!ctx) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-[3px] border-mist border-t-brand" />
      </div>
    );
  }

  if (ctx.status === "not_found" || !ctx.restaurant) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center p-8 text-center">
        <Logo size={30} />
        <p className="mt-6 font-medium">This ordering link isn't available.</p>
        <p className="mt-1 text-sm text-smoke">Ask staff for a fresh QR code.</p>
      </div>
    );
  }

  const restaurant = ctx.restaurant;
  const accent = restaurant.brand_color || "#FF6B2C";
  const menus = ctx.menus ?? [];
  const menu = menus[Math.min(menuIndex, Math.max(0, menus.length - 1))];

  if (ctx.status === "disabled" || !ctx.accept_qr_orders) {
    return (
      <div className="mx-auto min-h-screen max-w-lg bg-white px-5 py-10">
        <header className="text-center">
          {restaurant.logo_url && (
            <img
              src={restaurant.logo_url}
              alt=""
              className="mx-auto h-16 w-16 rounded-2xl object-contain"
            />
          )}
          <h1 className="mt-4 text-2xl font-semibold">{restaurant.name}</h1>
          <p className="mt-2 text-sm text-smoke">
            Online ordering isn't enabled right now. Browse the menu on the public page or ask
            staff.
          </p>
        </header>
      </div>
    );
  }

  if (done) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center p-8 text-center">
        <div
          className="flex h-16 w-16 items-center justify-center rounded-full text-2xl font-bold text-white"
          style={{ background: accent }}
        >
          ✓
        </div>
        <h1 className="mt-6 text-2xl font-semibold">Order #{done.orderNumber} sent</h1>
        <p className="mt-2 max-w-sm text-sm text-smoke">
          {ctx.table
            ? `We'll bring it to table ${ctx.table.label}.`
            : "The kitchen has your order. Pay at the counter if you haven't already."}
        </p>
        <a href={`/order-status/${done.id}`} className="btn-secondary mt-4">
          Track order
        </a>
        <button
          className="btn-primary mt-3"
          style={{ background: accent, borderColor: accent }}
          onClick={() => {
            setDone(null);
            cartApi.clear();
          }}
        >
          Order more
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto min-h-screen max-w-lg bg-white pb-28">
      <header className="border-b border-mist px-5 py-6 text-center">
        {restaurant.logo_url && (
          <img
            src={restaurant.logo_url}
            alt=""
            className="mx-auto h-14 w-14 rounded-2xl object-contain"
          />
        )}
        <h1 className="mt-3 text-2xl font-semibold">{restaurant.name}</h1>
        {ctx.table && (
          <p className="mt-1 text-sm font-medium" style={{ color: accent }}>
            Table {ctx.table.label}
          </p>
        )}
        <p className="mt-1 text-sm text-smoke">Order here — it goes straight to the kitchen.</p>
      </header>

      {menus.length > 1 && (
        <div className="flex gap-2 overflow-x-auto border-b border-mist px-5 py-3">
          {menus.map((m, i) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMenuIndex(i)}
              className="shrink-0 rounded-full px-3 py-1 text-xs font-medium"
              style={
                i === menuIndex
                  ? { background: accent, color: "#fff" }
                  : { background: "#F4F6F8", color: "#52606D" }
              }
            >
              {m.name}
            </button>
          ))}
        </div>
      )}

      <div className="px-5 py-4">
        {menu ? (
          <CustomerMenuList
            sections={menu.sections}
            accent={accent}
            currency={restaurant.currency}
            orderable
            onAddItem={(item) => cartApi.addItem(item)}
          />
        ) : (
          <p className="py-10 text-center text-sm text-smoke">No menus published yet.</p>
        )}
      </div>

      <GuestCartButton
        count={cartApi.count}
        accent={accent}
        onClick={() => cartApi.setOpen(true)}
      />
      <GuestCartSheet
        open={cartApi.open}
        onClose={() => cartApi.setOpen(false)}
        cart={cartApi.cart}
        setCart={cartApi.setCart}
        updateQty={cartApi.updateQty}
        subtotal={cartApi.subtotal}
        taxRateBps={ctx.tax_rate_bps ?? 0}
        currency={restaurant.currency}
        accent={accent}
        requireGuestName={Boolean(ctx.require_guest_name)}
        tipPrompts={(ctx.tip_prompts as number[]) ?? [15, 18, 20]}
        cloverPayments={Boolean(ctx.clover_payments)}
        submitting={submitting}
        onSubmit={async ({ guestLabel, notes, tip, payWithClover }) => {
          setSubmitting(true);
          try {
            const { data, error } = await supabase.rpc("submit_guest_order", {
              p_restaurant_id: restaurant.id,
              p_items: cartApi.cart.map((l) => ({
                menu_item_id: l.menu_item_id,
                qty: l.qty,
                instructions: l.instructions,
              })),
              p_table_id: ctx.table?.id ?? null,
              p_table_token: token ?? null,
              p_guest_label: guestLabel || null,
              p_notes: notes || "",
              p_tip: tip,
            });
            if (error) throw error;
            const payload = data as {
              status: string;
              order: { id: string; order_number: number };
            };
            if (payWithClover && payload.order?.id) {
              const res = await fetch(
                `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/clover-create-payment`,
                {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                    apikey: import.meta.env.VITE_SUPABASE_ANON_KEY as string,
                  },
                  body: JSON.stringify({
                    order_id: payload.order.id,
                    guest: true,
                  }),
                }
              );
              const body = (await res.json()) as {
                error?: string;
                checkout_url?: string;
                href?: string;
              };
              if (res.ok) {
                const url = body.checkout_url || body.href;
                if (url) window.location.href = url;
              }
            }
            cartApi.clear();
            setDone({
              orderNumber: payload.order.order_number,
              id: payload.order.id,
            });
          } finally {
            setSubmitting(false);
          }
        }}
      />
    </div>
  );
}
