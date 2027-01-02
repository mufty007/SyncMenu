import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import {
  Facebook,
  Globe,
  Instagram,
  MapPin,
  Music2,
  Phone,
  Twitter,
} from "lucide-react";
import Logo from "../components/Logo";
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
import { usePageTitle } from "../lib/pageTitle";
import { supabase } from "../lib/supabase";
import { browserTimezone, todayIn } from "../lib/timezone";
import {
  LINK_DEFS,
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
    hub_template?: "classic" | "bold" | "cart";
    bookings_enabled?: boolean;
    loyalty_enabled?: boolean;
  };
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
  menus?: HubData["menus"];
  tables?: { id: string; label: string; seat_count: number }[];
}

const ORDER_COLORS: Record<string, string> = {
  ubereats: "#06C167",
  doordash: "#FF3008",
  grubhub: "#F63440",
  deliveroo: "#00CCBC",
  justeat: "#FF8000",
};

const SOCIAL_ICONS: Record<string, React.ComponentType<{ size?: number | string }>> = {
  instagram: Instagram,
  facebook: Facebook,
  tiktok: Music2,
  x: Twitter,
  google_maps: MapPin,
};

function externalHref(raw: string) {
  const value = raw.trim();
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;
  return `https://${value}`;
}

/** Customer landing page — reached from the printed restaurant QR code. */
export default function HubPage() {
  const { restaurantId } = useParams();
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

  useEffect(() => {
    if (!restaurantId) return;
    void supabase
      .rpc("get_restaurant_hub", { p_restaurant: restaurantId })
      .then(({ data: d }) => setData((d as HubData) ?? { status: "not_found" }));
    const loadOrdering = () =>
      supabase
        .rpc("get_ordering_context", { p_restaurant_id: restaurantId, p_table_token: null })
        .then(({ data: d, error }) => {
          if (!error) setOrdering(d as OrderingMeta);
        });
    void loadOrdering();
    // Sold-out food and menu changes show up while guests are choosing.
    return subscribe(restaurantId, "setup_updated", () => void loadOrdering());
  }, [restaurantId]);

  if (!data) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-[3px] border-mist border-t-brand" />
      </div>
    );
  }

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
  const links = restaurant.links ?? {};
  const orderable = ordering?.status === "ok" && Boolean(ordering.accept_qr_orders);
  // The ordering menu also carries item options and what is sold out.
  const menus = (orderable && ordering?.menus) || data.menus || [];

  const menu = menus[Math.min(menuIndex, Math.max(0, menus.length - 1))];
  const template = restaurant.hub_template ?? "classic";
  const popular = menus.flatMap((m) => m.sections).flatMap((s) => s.items).filter((i) => i.featured && i.available).slice(0, 6);

  const orderLinks = LINK_DEFS.filter(
    (def) => def.kind === "order" && (links[def.id] ?? "").trim()
  );
  const socialLinks = LINK_DEFS.filter(
    (def) => def.kind === "social" && (links[def.id] ?? "").trim()
  );
  const phone = (links.phone ?? "").trim();
  const website = (links.website ?? "").trim();

  if (done != null) {
    return <GuestOrderSent order={done} accent={accent} onMore={() => setDone(null)} restaurantId={restaurantId} loyalty={ordering?.loyalty} />;
  }

  return (
    <div className={`mx-auto min-h-screen max-w-lg pb-28 ${template === "bold" ? "bg-ink text-white" : "bg-white"}`}>
      <header
        className={`px-5 pb-7 pt-12 text-center ${template === "cart" ? "rounded-b-[2rem]" : ""}`}
        style={{ background: template === "bold" ? accent : `linear-gradient(180deg, ${accent}40, #fff)` }}
      >
        {restaurant.logo_url && (
          <img
            src={restaurant.logo_url}
            alt=""
            className="mx-auto mb-3 h-18 w-18 max-h-20 rounded-2xl bg-white object-contain"
          />
        )}
        <h1 className="headline text-4xl">{restaurant.name}</h1>
        {restaurant.about && <p className="mx-auto mt-2 max-w-[38ch] text-pretty text-sm text-ink/80">{restaurant.about}</p>}

        {orderable && (
          <p className="mt-3 text-sm text-ink/80">Tap + to add something, then send your order from here.</p>
        )}

        {ordering?.status === "disabled" && (
          <p className="mt-3 text-sm text-ink/80">
            Online ordering isn't on right now. You can still browse the menu.
          </p>
        )}

        {(orderLinks.length > 0 || phone || website) && (
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {orderLinks.map((def) => {
              const href = externalHref(links[def.id]!);
              if (!href) return null;
              return (
                <a
                  key={def.id}
                  href={href}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 rounded-full min-h-11 bg-white px-5 text-sm font-medium shadow-[0_6px_16px_-10px_rgba(31,41,51,0.5)] transition-transform active:scale-95"
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ background: ORDER_COLORS[def.id] ?? accent }}
                  />
                  {def.label}
                </a>
              );
            })}
            {phone && (
              <a
                href={`tel:${phone.replace(/[^+\d]/g, "")}`}
                className="inline-flex items-center gap-2 min-h-11 rounded-full px-5 text-sm font-medium text-white transition-transform active:scale-95"
                style={{ background: "#1F2933" }}
              >
                <Phone size={14} /> Call
              </a>
            )}
            {website && (
              <a
                href={externalHref(website)!}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-full min-h-11 bg-white px-5 text-sm font-medium shadow-[0_6px_16px_-10px_rgba(31,41,51,0.5)] transition-transform active:scale-95"
              >
                <Globe size={14} /> Website
              </a>
            )}
          </div>
        )}

        {socialLinks.length > 0 && (
          <div className="mt-4 flex justify-center gap-3">
            {socialLinks.map((def) => {
              const Icon = SOCIAL_ICONS[def.id] ?? Globe;
              const href = externalHref(links[def.id]!);
              if (!href) return null;
              return (
                <a
                  key={def.id}
                  href={href}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={def.label}
                  title={def.label}
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-smoke shadow-sm transition-colors hover:text-ink"
                >
                  <Icon size={16} />
                </a>
              );
            })}
          </div>
        )}
      </header>

      {orderable && floorTables.length > 0 && (
        <div className="px-5 pb-3">
          <label className="block text-sm font-medium">
            Your table
            <select
              className="input mt-1.5 min-h-11"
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
            className="input min-h-11"
            aria-label="Table number or name"
            placeholder="Table number or name (optional)"
            value={guestTable}
            onChange={(e) => setGuestTable(e.target.value)}
          />
        </div>
      )}

      {popular.length > 0 && (
        <div className="px-5 pb-4">
          <p className={`text-sm font-medium ${template === "bold" ? "text-white" : ""}`}>Popular</p>
          <div className="mt-2 flex gap-2 overflow-x-auto">
            {popular.map((item) => (
              <button
                key={item.id}
                type="button"
                className="min-h-11 shrink-0 rounded-full bg-cloud px-4 text-sm font-medium text-ink"
                onClick={() => orderable && cartApi.addItem(item)}
              >
                {item.name}
              </button>
            ))}
          </div>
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
                i === menuIndex ? "bg-ink text-white" : "bg-cloud text-smoke"
              }`}
            >
              {m.name}
            </button>
          ))}
        </div>
      )}

      <div className="px-5">
        {menu ? (
          <CustomerMenuList
            sections={menu.sections}
            accent={accent}
            currency={restaurant.currency}
            badgeText={menu.template_config?.badgeText?.trim() || "Popular"}
            orderable={orderable}
            onAddItem={(item) => cartApi.addItem(item)}
          />
        ) : (
          <p className="py-14 text-center text-sm text-smoke">No menus published yet.</p>
        )}
      </div>

      {restaurant.bookings_enabled && restaurantId && (
        <BookingForm restaurantId={restaurantId} timezone={restaurant.timezone} />
      )}

      {(restaurant.loyalty_enabled ?? ordering?.loyalty?.enabled) && restaurantId && (
        <p className="mt-8 px-5 text-center text-sm">
          <a href={`/loyalty/join?r=${restaurantId}`} className={template === "bold" ? "text-white underline" : "text-rust underline"}>
            Get a loyalty card
          </a>
        </p>
      )}

      <footer className="mt-12 flex justify-center opacity-60">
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
  );
}

function BookingForm({ restaurantId, timezone }: { restaurantId: string; timezone?: string | null }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [date, setDate] = useState("");
  const [place, setPlace] = useState("");
  const [count, setCount] = useState("20");
  const [notes, setNotes] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const today = todayIn(timezone || browserTimezone());

  async function send() {
    setError(null);
    if (!name.trim()) {
      setError("Enter a name");
      return;
    }
    if (phone.replace(/\D/g, "").length < 7) {
      setError("Enter a phone number");
      return;
    }
    if (!date || date < today) {
      setError("Choose a date");
      return;
    }
    if (!place.trim()) {
      setError("Enter a place");
      return;
    }
    const guests = Number(count);
    if (!Number.isInteger(guests) || guests < 1 || guests > 500) {
      setError("Enter a guest count");
      return;
    }
    const { error: err } = await supabase.rpc("submit_booking_request", {
      p_restaurant_id: restaurantId,
      p_guest_name: name,
      p_guest_phone: phone,
      p_event_date: date,
      p_place: place,
      p_guest_count: Number(count) || 1,
      p_notes: notes,
    });
    if (err) setError(err.message);
    else setDone(true);
  }

  return (
    <section className="mx-5 mt-8 rounded-2xl bg-cloud p-5 text-ink">
      <h2 className="font-medium">Book this cart</h2>
      <p className="mt-1 text-sm text-smoke">Ask for a place and date. The owner will accept or decline.</p>
      {done ? (
        <p className="mt-2 text-sm text-smoke">Request sent. The owner will get back to you.</p>
      ) : (
        <form
          className="mt-3 space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <label className="block text-sm">
            Your name
            <input className="input mt-1" required value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="block text-sm">
            Phone
            <input className="input mt-1" required inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </label>
          <label className="block text-sm">
            Date
            <input className="input mt-1" required type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="block text-sm">
            Place
            <input className="input mt-1" required value={place} onChange={(e) => setPlace(e.target.value)} />
          </label>
          <label className="block text-sm">
            Guest count
            <input className="input mt-1" required type="number" min={1} max={500} value={count} onChange={(e) => setCount(e.target.value)} />
          </label>
          <label className="block text-sm">
            Notes
            <textarea className="input mt-1 min-h-20" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
          {error && <p className="text-sm text-alert">{error}</p>}
          <button type="submit" className="btn-primary min-h-11 w-full">
            Send request
          </button>
        </form>
      )}
    </section>
  );
}
