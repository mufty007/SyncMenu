import { useCallback, useEffect, useState } from "react";
import { Link, Outlet } from "react-router-dom";
import {
  Armchair,
  Boxes,
  CalendarDays,
  ChartColumn,
  ChefHat,
  ClipboardList,
  Gift,
  CreditCard,
  Film,
  Globe,
  LayoutGrid,
  ListVideo,
  MonitorPlay,
  Settings,
  Tablet,
} from "lucide-react";
import Logo, { SyncIcon } from "../../components/Logo";
import AccountMenu from "../../components/AccountMenu";
import AppShell, { type ShellNavGroup, type ShellNavItem } from "../../components/AppShell";
import Walkthrough from "../../components/Walkthrough";
import { useAuth } from "../../context/AuthContext";
import { trialDaysLeft } from "../../lib/format";
import { useLive } from "../../lib/live";
import { supabase } from "../../lib/supabase";
import TransferBanner from "../../components/TransferBanner";

const TOUR_KEY = "syncmenu.tour";

const MENUS = { to: "/app/menus", label: "Menus", icon: LayoutGrid };
const SCREENS = { to: "/app/screens", label: "Screens", icon: MonitorPlay, also: ["/app/setup-tv"] };
const PUBLIC = { to: "/app/public", label: "Public page", icon: Globe };
const ORDERS = { to: "/app/orders", label: "Orders", icon: ClipboardList };
const KITCHEN = { to: "/app/kitchen", label: "Kitchen", icon: ChefHat };

const navGroups = (canDesign: boolean, ORDERS: ShellNavItem, KITCHEN: ShellNavItem, BOOKINGS: ShellNavItem): ShellNavGroup[] => [
  {
    label: "Menu and public page",
    items: [
      MENUS,
      SCREENS,
      ...(canDesign
        ? [
            { to: "/app/playlists", label: "Playlists", icon: ListVideo },
            { to: "/app/media", label: "Media", icon: Film },
          ]
        : []),
      PUBLIC,
    ],
  },
  {
    label: "Orders",
    items: [
      ORDERS,
      KITCHEN,
      { to: "/app/reports", label: "Reports", icon: ChartColumn },
      { to: "/app/loyalty", label: "Loyalty", icon: Gift },
      { to: "/app/inventory", label: "Inventory", icon: Boxes },
      BOOKINGS,
      { to: "/app/pos", label: "Point of sale", icon: Tablet },
      { to: "/app/floor", label: "Tables", icon: Armchair },
    ],
  },
  {
    label: "Business",
    items: [
      { to: "/app/settings", label: "Settings", icon: Settings, also: ["/app/ordering", "/app/print-station"] },
      { to: "/app/billing", label: "Billing", icon: CreditCard },
    ],
  },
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
  const orders = { ...ORDERS, badge: waiting };
  const kitchen = { ...KITCHEN, badge: making };
  const bookings = { to: "/app/bookings", label: "Bookings", icon: CalendarDays, badge: pendingBookings };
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
        groups={navGroups(canDesign, orders, kitchen, bookings)}
        phoneTabs={[MENUS, orders, kitchen, PUBLIC]}
        collapseKey="syncmenu.sidebar-collapsed"
        drawerPinned={tourOpen}
        account={(collapsed) => <AccountMenu collapsed={collapsed} onTour={() => setTourOpen(true)} />}
        banner={
          daysLeft > 0 && (
            <div className="flex items-center justify-center gap-3 border-b border-amber/30 bg-amber/15 px-4 py-2 text-sm">
              <span>
                <strong className="font-semibold">
                  {daysLeft} day{daysLeft === 1 ? "" : "s"}
                </strong>{" "}
                left in your free trial
              </span>
              <Link to="/app/billing" className="font-semibold underline underline-offset-2">
                See plans
              </Link>
            </div>
          )
        }
      >
        <TransferBanner />
        <Outlet />
      </AppShell>
      {tourOpen && <Walkthrough onClose={closeTour} />}
    </>
  );
}
