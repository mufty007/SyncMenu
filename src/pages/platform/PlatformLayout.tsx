import { Link, Outlet } from "react-router-dom";
import {
  Building2,
  CreditCard,
  LayoutDashboard,
  LogOut,
  Mail,
  Palette,
  Plug,
  ScrollText,
  Settings,
  Shield,
  Users,
} from "lucide-react";
import Logo, { SyncIcon } from "../../components/Logo";
import AppShell, { type ShellNavGroup } from "../../components/AppShell";
import { useAuth } from "../../context/AuthContext";

const GROUPS: ShellNavGroup[] = [
  {
    items: [
      { to: "/platform", label: "Overview", icon: LayoutDashboard, end: true },
      { to: "/platform/tenants", label: "Restaurants", icon: Building2 },
      { to: "/platform/studios", label: "Designers", icon: Palette },
      { to: "/platform/billing", label: "Billing", icon: CreditCard },
    ],
  },
  {
    label: "Tools",
    items: [
      { to: "/platform/emails", label: "Emails", icon: Mail },
      { to: "/platform/integrations", label: "Integrations", icon: Plug },
      { to: "/platform/settings", label: "Settings", icon: Settings },
      { to: "/platform/admins", label: "Admins", icon: Shield },
      { to: "/platform/audit", label: "Audit log", icon: ScrollText },
    ],
  },
];

export default function PlatformLayout() {
  const { signOut, session, isDesigner } = useAuth();

  const brand = (
    <span className="flex items-center gap-2">
      <Logo variant="white" size={26} />
      <span className="rounded-md bg-white/10 px-1.5 py-0.5 text-xs font-medium text-white/80">Admin</span>
    </span>
  );

  const row = "flex min-h-11 w-full items-center gap-3 rounded-xl text-sm font-medium text-white/70 hover:bg-white/10 hover:text-white lg:min-h-10";
  const home = isDesigner ? "Studio" : "Owner dashboard";
  const footer = (collapsed: boolean) => (
    <>
      {!collapsed && <p className="mb-1 truncate px-3 text-xs text-white/60">{session?.user.email}</p>}
      <Link to={isDesigner ? "/studio" : "/app"} aria-label={home} title={collapsed ? home : undefined} className={`${row} ${collapsed ? "justify-center" : "px-3"}`}>
        <Users size={17} /> {!collapsed && home}
      </Link>
      <button type="button" onClick={() => void signOut()} aria-label="Sign out" title={collapsed ? "Sign out" : undefined} className={`${row} ${collapsed ? "justify-center" : "px-3"}`}>
        <LogOut size={17} /> {!collapsed && "Sign out"}
      </button>
    </>
  );

  return (
    <AppShell brand={brand} groups={GROUPS} footer={footer} variant="dark" storageKey="syncmenu.platform" brandSmall={<SyncIcon size={30} />}>
      <Outlet />
    </AppShell>
  );
}
