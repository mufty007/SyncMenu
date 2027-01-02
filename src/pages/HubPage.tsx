import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import Logo from "../components/Logo";
import BookingForm from "../components/hub/BookingForm";
import PopularRow from "../components/hub/PopularRow";
import HubHome from "../components/hub/HubHome";
import CustomerMenuList from "../components/CustomerMenuList";
import {
  GuestCartButton,
  GuestCartSheet,
  GuestOrderSent,
  GuestOptionsSheet,
  useGuestCart,
} from "../components/GuestOrderCart";
import { useGuestCheckout } from "../lib/guestCheckout";
import type { LoyaltyOffer } from "../lib/loyalty";
import type { GuestPayOptions } from "../lib/payments";
import { subscribe } from "../lib/live";
import NotFoundPage from "./NotFoundPage";
import { usePageTitle } from "../lib/pageTitle";
import { supabase } from "../lib/supabase";
import { hubLinks } from "../lib/hubLinks";
import { HUB_TEMPLATES, hubTheme, NIGHT, type HubStyle, type HubTemplateId } from "../lib/hubTemplates";
import { useTurnover, type PageToday } from "../lib/openHours";
import {
  type MenuItem,
  type MenuSection,
  type RestaurantLinks,
  type TemplateConfig,
} from "../lib/types";

interface HubData {
  status: "ok" | "not_found";
  restaurant?: {
    id: string;
    name: string;
    logo_url: string | null;
    brand_color: string;
    currency: string;
    timezone?: string | null;
    links: RestaurantLinks;
    about: string;
    hub_template?: HubTemplateId;
    hub_style?: HubStyle;
    bookings_enabled?: boolean;
    loyalty_enabled?: boolean;
  };
  today?: PageToday;
  menus?: {
    id: string;
    name: string;
    template_config: Partial<TemplateConfig>;
    sections: (MenuSection & { items: MenuItem[] })[];
  }[];
}

interface OrderingMeta {
  status: string;
  mode?: string;
  accept_qr_orders?: boolean;
  pay?: GuestPayOptions;
  tax_rate_bps?: number;
  tip_prompts?: number[];
  require_guest_name?: boolean;
  loyalty?: LoyaltyOffer;
  today?: PageToday;
  menus?: HubData["menus"];
  tables?: { id: string; label: string; seat_count: number }[];
}

/** /@lupes-tacos, the address owners put in their bio. */
export function HandlePage() {
  const { handle = "" } = useParams();
  const [id, setId] = useState<string | null>();
  const name = handle.startsWith("@") ? handle.slice(1) : "";
  useEffect(() => {
    if (!name) return;
    void supabase.rpc("resolve_page_handle", { p_handle: name }).then(({ data }) => setId((data as string | null) ?? null));
  }, [name]);
  if (!name || id === null) return <NotFoundPage />;
  return id ? <HubPage id={id} /> : <Loading />;
}

const Loading = () => (
  <div className="flex min-h-dvh items-center justify-center">
    <div className="h-8 w-8 animate-spin rounded-full border-[3px] border-mist border-t-brand" />
  </div>
);

/** The page guests reach from the printed QR code or the link in a bio. */
export default function HubPage({ id }: { id?: string }) {
  const params = useParams();
  const restaurantId = id ?? params.restaurantId;
  const [bookOpen, setBookOpen] = useState(window.location.hash === "#book");
  /** ?look= shows a look the owner has not saved yet. */
  const [search] = useSearchParams();
  const [data, setData] = useState<HubData | null>(null);
  const [ordering, setOrdering] = useState<OrderingMeta | null>(null);
  const [menuIndex, setMenuIndex] = useState(0);
  const [guestTable, setGuestTable] = useState("");
  const [tableId, setTableId] = useState("");
  const menuItems = useMemo(() => ordering?.menus?.flatMap((m) => m.sections).flatMap((s) => s.items), [ordering?.menus]);
  const cartApi = useGuestCart(restaurantId ?? "", menuItems);
  usePageTitle(data?.restaurant?.name);
  const floorTables = ordering?.tables ?? [];
  const picked = floorTables.find((t) => t.id === tableId);
  const { submit, submitting, done, setDone } = useGuestCheckout(cartApi, { restaurantId, tableId: tableId || null, loyalty: ordering?.loyalty });

  const today = ordering?.today ?? data?.today;

  const loadOrdering = useCallback(async () => {
    const { data: d, error } = await supabase.rpc("get_ordering_context", { p_restaurant_id: restaurantId, p_table_token: null });
    if (!error) setOrdering(d as OrderingMeta);
  }, [restaurantId]);
  useTurnover(today, loadOrdering);

  useEffect(() => {
    if (!restaurantId) return;
    void supabase
      .rpc("get_restaurant_hub", { p_restaurant: restaurantId })
      .then(({ data: d }) => setData((d as HubData) ?? { status: "not_found" }));
    void loadOrdering();
    // Sold-out food and menu changes show up while guests are choosing.
    return subscribe(restaurantId, "setup_updated", () => void loadOrdering());
  }, [restaurantId, loadOrdering]);

  if (!data) return <Loading />;

  if (data.status !== "ok" || !data.restaurant) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center p-8 text-center">
        <Logo size={30} />
        <p className="mt-6 font-medium">This page isn't available.</p>
        <p className="mt-1 text-sm text-smoke">Ask the staff for a fresh QR code.</p>
      </div>
    );
  }

  const { restaurant } = data;
  const accent = restaurant.brand_color || "#FF6B2C";
  const takesOrders = ordering?.status === "ok" && Boolean(ordering.accept_qr_orders);
  const closed = takesOrders && today?.open === false;
  const orderable = takesOrders && !closed;
  // The ordering menu also carries item options and what is sold out.
  const menus = (takesOrders && ordering?.menus) || data.menus || [];

  const menu = menus[Math.min(menuIndex, Math.max(0, menus.length - 1))];
  const popular = menus.flatMap((m) => m.sections).flatMap((s) => s.items).filter((i) => i.featured && i.available).slice(0, 8);

  if (done != null) {
    return <GuestOrderSent order={done} accent={accent} onMore={() => setDone(null)} restaurantId={restaurantId} loyalty={ordering?.loyalty} />;
  }

  const template: HubTemplateId =
    HUB_TEMPLATES.find((t) => t.id === search.get("look"))?.id ?? restaurant.hub_template ?? "classic";
  const theme = hubTheme(template, accent);
  const { dark } = theme;
  const soft = dark ? "text-white/70" : "text-smoke";
  const loyaltyOn = restaurant.loyalty_enabled ?? ordering?.loyalty?.enabled;
  const firstPhoto = menus.flatMap((m) => m.sections).flatMap((s) => s.items).find((i) => i.image_url)?.image_url;

  return (
    <div className="min-h-dvh" style={{ background: dark ? NIGHT : theme.page.background }}>
    <div className="mx-auto min-h-dvh max-w-lg pb-28" style={theme.page}>
      <HubHome
        template={template}
        accent={accent}
        name={restaurant.name}
        logo={restaurant.logo_url}
        about={restaurant.about}
        style={restaurant.hub_style}
        fallbackPhoto={firstPhoto}
        today={today}
        hint={closed ? "You can look at the menu now and order when we open." : null}
        {...hubLinks({
          links: restaurant.links ?? {},
          style: restaurant.hub_style,
          canOrder: orderable,
          hasMenu: menus.length > 0,
          bookings: Boolean(restaurant.bookings_enabled),
          loyaltyHref: loyaltyOn ? `/loyalty/join?r=${restaurantId}` : null,
          onBook: () => setBookOpen(true),
        })}
      />

      <div id="menu" className="scroll-mt-4" />
      <PopularRow
        items={popular}
        title="Popular"
        accent={accent}
        currency={restaurant.currency}
        dark={dark}
        onAdd={orderable ? (item) => cartApi.addItem(item) : undefined}
      />

      {orderable && floorTables.length > 0 && (
        <div className="px-5 pb-3">
          <label className="block text-sm font-medium">
            Your table
            <select
              className="input mt-1.5 min-h-11 text-ink"
              aria-label="Your table"
              value={tableId}
              onChange={(e) => setTableId(e.target.value)}
            >
              <option value="">No table / takeaway</option>
              {floorTables.map((table) => (
                <option key={table.id} value={table.id}>
                  {table.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      {orderable && floorTables.length === 0 && (
        <div className="px-5 pb-3">
          <input
            className="input min-h-11 text-ink"
            aria-label="Table number or name"
            placeholder="Table number or name (optional)"
            value={guestTable}
            onChange={(e) => setGuestTable(e.target.value)}
          />
        </div>
      )}

      {menus.length > 1 && (
        <div className="scrollbar-none flex gap-2 overflow-x-auto px-5 pb-2">
          {menus.map((m, i) => (
            <button
              key={m.id}
              onClick={() => setMenuIndex(i)}
              type="button"
              aria-pressed={i === menuIndex}
              className={`min-h-11 shrink-0 rounded-full px-5 text-sm font-medium transition-colors ${
                i === menuIndex ? (dark ? "bg-white text-ink" : "bg-ink text-white") : dark ? "bg-white/10 text-white/80" : "bg-white text-smoke ring-1 ring-mist"
              }`}
            >
              {m.name}
            </button>
          ))}
        </div>
      )}

      <div className={theme.panel ? `mx-3 rounded-[1.75rem] bg-white px-5 pb-6 text-ink ${template === "pop" ? "border-[2.5px] border-ink" : ""}` : "px-5"}>
        {menu ? (
          <CustomerMenuList
            sections={menu.sections}
            accent={accent}
            currency={restaurant.currency}
            badgeText={menu.template_config?.badgeText?.trim() || "Popular"}
            orderable={orderable}
            look={theme.list}
            onAddItem={(item) => cartApi.addItem(item)}
          />
        ) : (
          <p className={`py-14 text-center text-sm ${soft}`}>No menus published yet.</p>
        )}
      </div>

      {restaurant.bookings_enabled && restaurantId && (
        <BookingForm restaurantId={restaurantId} timezone={restaurant.timezone} accent={accent} open={bookOpen} onOpen={setBookOpen} />
      )}

      <footer className={`mt-12 flex justify-center opacity-60 ${dark ? "brightness-0 invert" : ""}`}>
        <Logo size={18} />
      </footer>

      {orderable && (
        <>
          <GuestOptionsSheet cartApi={cartApi} currency={restaurant.currency} accent={accent} />
          <GuestCartButton
            count={cartApi.count}
            subtotal={cartApi.subtotal}
            currency={restaurant.currency}
            accent={accent}
            dark={dark}
            onClick={() => cartApi.setOpen(true)}
          />
          <GuestCartSheet
            open={cartApi.open}
            onClose={() => cartApi.setOpen(false)}
            cart={cartApi.cart}
            setCart={cartApi.setCart}
            updateQty={cartApi.updateQty}
            subtotal={cartApi.subtotal}
            taxRateBps={ordering?.tax_rate_bps ?? 0}
            currency={restaurant.currency}
            accent={accent}
            requireGuestName={Boolean(ordering?.require_guest_name)}
            tipPrompts={(ordering?.tip_prompts as number[]) ?? [15, 18, 20]}
            pay={ordering?.pay ?? { card: false, counter: true }}
            submitting={submitting}
            removed={cartApi.removed}
            loyalty={ordering?.loyalty}
            restaurantId={restaurantId}
            onSubmit={(o) =>
              submit({
                ...o,
                guestLabel: [o.guestLabel, picked ? `Table ${picked.label}` : guestTable && `Table ${guestTable}`]
                  .filter(Boolean)
                  .join(" · "),
              })
            }
          />
        </>
      )}
    </div>
    </div>
  );
}
