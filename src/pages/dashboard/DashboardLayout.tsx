import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, Outlet } from "react-router-dom";
import {
  Armchair,
  Boxes,
  CalendarDays,
  ChartColumn,
  ChefHat,
  ClipboardList,
  ExternalLink,
  Gift,
  Globe,
  House,
  LayoutGrid,
  MonitorPlay,
  Plus,
  Settings,
  Tablet,
} from "lucide-react";
import Logo, { SyncIcon } from "../../components/Logo";
import AccountMenu from "../../components/AccountMenu";
import AppShell, { type ShellNavGroup, type ShellNavItem } from "../../components/AppShell";
import type { SearchLink } from "../../components/PageSearch";
import Walkthrough from "../../components/Walkthrough";
import { useAuth } from "../../context/AuthContext";
import { trialDaysLeft } from "../../lib/format";
import { useLive } from "../../lib/live";
import { supabase } from "../../lib/supabase";
import TransferBanner from "../../components/TransferBanner";

const TOUR_KEY = "syncmenu.tour";

const HOME: ShellNavItem = { to: "/app/home", label: "Home", icon: House, words: "overview dashboard today" };
const MENUS: ShellNavItem = { to: "/app/menus", label: "Menus", icon: LayoutGrid, words: "items prices sections" };

const navGroups = (orders: ShellNavItem, kitchen: ShellNavItem, bookings: ShellNavItem): ShellNavGroup[] => [
  { items: [HOME] },
  {
    label: "Service",
    items: [orders, kitchen, { to: "/app/floor", label: "Tables", icon: Armchair, words: "floor plan seating" }, bookings],
  },
  {
    label: "Menu and stock",
    items: [
      MENUS,
      { to: "/app/inventory", label: "Inventory", icon: Boxes, words: "stock count sold out import export" },
      { to: "/app/screens", label: "TV screens", icon: MonitorPlay, also: ["/app/setup-tv", "/app/playlists", "/app/media"], words: "display boards" },
    ],
  },
  {
    label: "Guests",
    items: [
      { to: "/app/public", label: "Public page", icon: Globe, words: "link in bio qr code template opening hours" },
      { to: "/app/loyalty", label: "Loyalty", icon: Gift, words: "punch card points rewards nfc" },
    ],
  },
  {
    label: "Business",
    items: [
      { to: "/app/reports", label: "Reports", icon: ChartColumn, words: "sales tips tax" },
      { to: "/app/pos", label: "Point of sale", icon: Tablet, words: "pos devices staff pin stripe payments" },
      { to: "/app/settings", label: "Settings", icon: Settings, also: ["/app/ordering", "/app/print-station", "/app/billing"], words: "logo currency color" },
    ],
  },
];

const moreLinks = (canDesign: boolean): SearchLink[] => [
  { to: "/app/inventory?add=1", label: "Add an item", group: "Inventory", icon: Plus, words: "new product" },
  { to: "/app/inventory?tab=low", label: "Low stock", group: "Inventory", icon: Boxes },
  { to: "/app/orders?tab=history", label: "Order history", group: "Orders", icon: ClipboardList, words: "refund past" },
  { to: "/app/reports?tab=cash", label: "Cash count", group: "Reports", icon: ChartColumn, words: "end of day drawer" },
  { to: "/app/ordering", label: "Ordering and tax", group: "Settings", icon: Settings, words: "qr guests kitchen" },
  { to: "/app/ordering?tab=printers", label: "Printers", group: "Settings", icon: Settings, words: "receipt kitchen bridge ticket" },
  { to: "/app/billing", label: "Billing", group: "Settings", icon: Settings, words: "plan subscription upgrade invoice" },
  { to: "/app/pos?tab=staff", label: "Staff and PINs", group: "Point of sale", icon: Tablet },
  { to: "/app/pos?tab=payments", label: "Card payments", group: "Point of sale", icon: Tablet, words: "stripe cash clover" },
  { to: "/app/setup-tv", label: "TV setup guide", group: "TV screens", icon: MonitorPlay },
  ...(canDesign
    ? [
        { to: "/app/playlists", label: "Playlists", group: "TV screens", icon: MonitorPlay, words: "slideshow" },
        { to: "/app/media", label: "Media", group: "TV screens", icon: MonitorPlay, words: "photos videos uploads" },
        { to: "/app/settings/integrations", label: "Integrations", group: "Settings", icon: Settings, words: "clover import" },
      ]
    : []),
];

/** Guest orders to answer, and orders the kitchen is making. */
function useOrderCounts(restaurantId: string | undefined) {
  const [counts, setCounts] = useState({ waiting: 0, making: 0 });
  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("orders")
      .select("status")
      .eq("restaurant_id", restaurantId!)
      .in("status", ["awaiting_acceptance", "submitted", "in_kitchen"])
      .limit(200);
    if (error) return;
    const waiting = (data ?? []).filter((o) => o.status === "awaiting_acceptance").length;
    setCounts({ waiting, making: (data ?? []).length - waiting });
  }, [restaurantId]);
  useLive(restaurantId, load, 30_000);
  return counts;
}

function usePendingBookings(restaurantId: string | undefined) {
  const [pending, setPending] = useState(0);
  const load = useCallback(async () => {
    if (!restaurantId) return;
    const { data, error } = await supabase.rpc("list_booking_requests", { p_restaurant_id: restaurantId });
    if (error) return;
    setPending(((data as { status: string }[]) ?? []).filter((row) => row.status === "pending").length);
  }, [restaurantId]);
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 30_000);
    return () => clearInterval(t);
  }, [load]);
  return pending;
}

export default function DashboardLayout() {
  const { restaurant, canDesign } = useAuth();
  const daysLeft = restaurant ? trialDaysLeft(restaurant.trial_ends_at) : 0;
  const { waiting, making } = useOrderCounts(restaurant?.id);
  const pendingBookings = usePendingBookings(restaurant?.id);
  const orders = useMemo<ShellNavItem>(() => ({ to: "/app/orders", label: "Orders", icon: ClipboardList, badge: waiting, words: "tickets history" }), [waiting]);
  const kitchen = useMemo<ShellNavItem>(() => ({ to: "/app/kitchen", label: "Kitchen", icon: ChefHat, badge: making, words: "kds cook" }), [making]);
  const groups = useMemo(
    () => navGroups(orders, kitchen, { to: "/app/bookings", label: "Bookings", icon: CalendarDays, badge: pendingBookings, words: "events catering requests" }),
    [orders, kitchen, pendingBookings]
  );
  const more = useMemo(() => moreLinks(canDesign), [canDesign]);
  const [tourOpen, setTourOpen] = useState(false);

  useEffect(() => {
    if (localStorage.getItem(TOUR_KEY) === "pending") {
      const t = setTimeout(() => setTourOpen(true), 700);
      return () => clearTimeout(t);
    }
  }, []);

  function closeTour() {
    localStorage.setItem(TOUR_KEY, "done");
    setTourOpen(false);
  }

  return (
    <>
      <AppShell
        brand={<Logo size={26} />}
        brandSmall={<SyncIcon size={30} />}
        groups={groups}
        moreLinks={more}
        phoneTabs={[HOME, orders, kitchen, MENUS]}
        storageKey="syncmenu"
        drawerPinned={tourOpen}
        account={(collapsed) => <AccountMenu collapsed={collapsed} onTour={() => setTourOpen(true)} />}
        tools={
          <>
            {daysLeft > 0 && (
              <Link to="/app/billing" className="flex h-10 items-center rounded-xl bg-amber/15 px-3.5 text-sm font-medium text-[#8a5200] transition-colors hover:bg-amber/25">
                {daysLeft} day{daysLeft === 1 ? "" : "s"} left in your trial
              </Link>
            )}
            {restaurant && (
              <a
                href={restaurant.page_handle ? `/@${restaurant.page_handle}` : `/r/${restaurant.id}`}
                target="_blank"
                rel="noreferrer"
                className="flex h-10 items-center gap-2 rounded-xl px-3.5 text-sm font-medium text-smoke transition-colors hover:bg-cloud hover:text-ink"
              >
                View page <ExternalLink size={15} />
              </a>
            )}
          </>
        }
      >
        <TransferBanner />
        <Outlet />
      </AppShell>
      {tourOpen && <Walkthrough onClose={closeTour} />}
    </>
  );
}
