import { NavLink, Outlet } from "react-router-dom";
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
import Logo from "../../components/Logo";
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

  const footer = (
    <>
      <p className="truncate px-3 text-xs text-white/60">{session?.user.email}</p>
      <NavLink
        to={isDesigner ? "/studio" : "/app/menus"}
        className="mt-1 flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium text-white/70 hover:bg-white/10 hover:text-white lg:min-h-10"
      >
        <Users size={16} /> {isDesigner ? "Studio" : "Owner dashboard"}
      </NavLink>
      <button
        onClick={() => void signOut()}
        className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium text-white/70 hover:bg-white/10 hover:text-white lg:min-h-10"
      >
        <LogOut size={16} /> Sign out
      </button>
    </>
  );

  return (
    <AppShell brand={brand} groups={GROUPS} footer={footer} variant="dark">
      <Outlet />
    </AppShell>
  );
}
