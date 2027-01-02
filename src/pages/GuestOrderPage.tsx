import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import Logo from "../components/Logo";
import Today from "../components/hub/Today";
import CustomerMenuList from "../components/CustomerMenuList";
import {
  GuestCartButton,
  GuestCartSheet,
  GuestOrderSent,
  GuestOptionsSheet,
  useGuestCart,
} from "../components/GuestOrderCart";
import { useGuestCheckout } from "../lib/guestCheckout";
import type { GuestPayOptions } from "../lib/payments";
import { usePageTitle } from "../lib/pageTitle";
import { subscribe } from "../lib/live";
import { useTurnover, type PageToday } from "../lib/openHours";
import { supabase } from "../lib/supabase";
import type { LoyaltyOffer } from "../lib/loyalty";
import type { MenuItem, MenuSection, TemplateConfig } from "../lib/types";

interface OrderingContext {
  status: "ok" | "not_found" | "disabled";
  ordering_enabled?: boolean;
  mode?: "hub_only" | "tables";
  tax_rate_bps?: number;
  tip_prompts?: number[];
  require_guest_name?: boolean;
  accept_qr_orders?: boolean;
  pay?: GuestPayOptions;
  loyalty?: LoyaltyOffer;
  today?: PageToday;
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
  const menuItems = useMemo(() => ctx?.menus?.flatMap((m) => m.sections).flatMap((s) => s.items), [ctx?.menus]);
  const cartApi = useGuestCart(token ?? restaurantIdParam ?? "", menuItems);
  usePageTitle(ctx?.restaurant && `Order at ${ctx.restaurant.name}`);
  const { submit, submitting, done, setDone } = useGuestCheckout(cartApi, {
    restaurantId: ctx?.restaurant?.id,
    tableId: ctx?.table?.id,
    tableToken: token,
    loyalty: ctx?.loyalty,
  });

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("get_ordering_context", {
      p_restaurant_id: restaurantIdParam,
      p_table_token: token ?? null,
    });
    // Keep the menu on screen if a refresh fails.
    if (error) setCtx((prev) => prev ?? { status: "not_found" });
    else setCtx((data as OrderingContext) ?? { status: "not_found" });
  }, [token, restaurantIdParam]);
  useEffect(() => {
    void load();
  }, [load]);
  useTurnover(ctx?.today, load);
  const liveId = ctx?.restaurant?.id;
  useEffect(() => {
    if (liveId) return subscribe(liveId, "setup_updated", () => void load());
  }, [liveId, load]);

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

  const open = ctx.today?.open !== false;

  if (done) {
    return <GuestOrderSent order={done} tableLabel={ctx.table?.label} accent={accent} onMore={() => setDone(null)} restaurantId={restaurant.id} loyalty={ctx.loyalty} />;
  }

  return (
    <div className="mx-auto min-h-screen max-w-lg bg-white pb-28">
      <header className="px-5 pb-6 pt-8" style={{ background: `linear-gradient(180deg, ${accent}40, #fff)` }}>
        <div className="flex items-center gap-4">
          {restaurant.logo_url && (
            <img src={restaurant.logo_url} alt="" className="size-14 rounded-2xl bg-white object-contain" />
          )}
          <div className="min-w-0">
            <h1 className="page-title">{restaurant.name}</h1>
            {ctx.table && <p className="mt-0.5 font-medium">Table {ctx.table.label}</p>}
          </div>
        </div>
        {open ? (
          <p className="mt-4 text-sm text-ink/80">Tap + to add something, then send your order from here.</p>
        ) : (
          <div className="mt-4">
            <Today today={ctx.today && { ...ctx.today, place: null }} />
            <p className="mt-3 text-sm text-ink/80">You can look at the menu now and order when we open.</p>
          </div>
        )}
      </header>

      {menus.length > 1 && (
        <div className="scrollbar-none flex gap-2 overflow-x-auto px-5 pb-2" role="group" aria-label="Menus">
          {menus.map((m, i) => (
            <button
              key={m.id}
              type="button"
              aria-pressed={i === menuIndex}
              onClick={() => setMenuIndex(i)}
              className={`min-h-11 shrink-0 rounded-full px-5 text-sm font-medium ${i === menuIndex ? "bg-ink text-white" : "bg-cloud text-smoke"}`}
            >
              {m.name}
            </button>
          ))}
        </div>
      )}

      <div className="px-5 pb-4">
        {menu ? (
          <CustomerMenuList
            sections={menu.sections}
            accent={accent}
            currency={restaurant.currency}
            orderable={open}
            onAddItem={(item) => cartApi.addItem(item)}
          />
        ) : (
          <p className="py-10 text-center text-sm text-smoke">No menus published yet.</p>
        )}
      </div>

      <GuestOptionsSheet cartApi={cartApi} currency={restaurant.currency} accent={accent} />
      <GuestCartButton
        count={open ? cartApi.count : 0}
        subtotal={cartApi.subtotal}
        currency={restaurant.currency}
        accent={accent}
        onClick={() => cartApi.setOpen(true)}
      />
      <GuestCartSheet
        open={open && cartApi.open}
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
        pay={ctx.pay ?? { card: false, counter: true }}
        submitting={submitting}
        removed={cartApi.removed}
        loyalty={ctx.loyalty}
        restaurantId={restaurant.id}
        onSubmit={submit}
      />
    </div>
  );
}
