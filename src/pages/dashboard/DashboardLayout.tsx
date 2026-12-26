import { useEffect, useState } from "react";
import { Link, Outlet } from "react-router-dom";
import {
  Armchair,
  ChefHat,
  ClipboardList,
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
import AppShell, { type ShellNavGroup } from "../../components/AppShell";
import Walkthrough from "../../components/Walkthrough";
import { useAuth } from "../../context/AuthContext";
import { trialDaysLeft } from "../../lib/format";
import TransferBanner from "../../components/TransferBanner";

const TOUR_KEY = "syncmenu.tour";

const MENUS = { to: "/app/menus", label: "Menus", icon: LayoutGrid };
const SCREENS = { to: "/app/screens", label: "Screens", icon: MonitorPlay, also: ["/app/setup-tv"] };
const ORDERS = { to: "/app/orders", label: "Orders", icon: ClipboardList };
const KITCHEN = { to: "/app/kitchen", label: "Kitchen", icon: ChefHat };

const navGroups = (canDesign: boolean): ShellNavGroup[] => [
  {
    label: "Menu and screens",
    items: [
      MENUS,
      SCREENS,
      ...(canDesign
        ? [
            { to: "/app/playlists", label: "Playlists", icon: ListVideo },
            { to: "/app/media", label: "Media", icon: Film },
          ]
        : []),
      { to: "/app/public", label: "Public page", icon: Globe },
    ],
  },
  {
    label: "Orders",
    items: [
      ORDERS,
      KITCHEN,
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

export default function DashboardLayout() {
  const { restaurant, canDesign } = useAuth();
  const daysLeft = restaurant ? trialDaysLeft(restaurant.trial_ends_at) : 0;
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
        groups={navGroups(canDesign)}
        phoneTabs={[MENUS, ORDERS, KITCHEN, SCREENS]}
        collapseKey="syncmenu.sidebar-collapsed"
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
