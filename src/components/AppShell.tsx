import { useEffect, useState, type ReactNode } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { Menu, PanelLeftClose, PanelLeftOpen, X, type LucideIcon } from "lucide-react";

export interface ShellNavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  /** Other addresses that belong to this item. */
  also?: string[];
  /** How many things need attention. Hidden at zero. */
  badge?: number;
}
export interface ShellNavGroup {
  label?: string;
  items: ShellNavItem[];
}

interface AppShellProps {
  brand: ReactNode;
  /** Shown instead of the brand when the sidebar is collapsed. */
  brandSmall?: ReactNode;
  groups: ShellNavGroup[];
  /** Under the brand: which restaurant this is, and the account menu. */
  account?: (collapsed: boolean) => ReactNode;
  footer?: ReactNode;
  banner?: ReactNode;
  /** Up to four items kept in reach of the thumb on phones. */
  phoneTabs?: ShellNavItem[];
  children: ReactNode;
  /** Dark sidebar (platform console). */
  variant?: "light" | "dark";
  /** Remembers a collapsed sidebar under this key. */
  collapseKey?: string;
  /** Keep the phone drawer open, for the first-run tour. */
  drawerPinned?: boolean;
}

const isActive = (item: ShellNavItem, path: string) =>
  [item.to, ...(item.also ?? [])].some((to) => path === to || (!item.end && path.startsWith(`${to}/`)));

function Badge({ n, className }: { n: number; className: string }) {
  return (
    <span className={`flex h-5 min-w-5 items-center justify-center rounded-full bg-brand px-1.5 text-xs font-semibold tabular-nums text-white ${className}`}>
      {n > 99 ? "99+" : n}
    </span>
  );
}

export default function AppShell({
  brand,
  brandSmall,
  groups,
  account,
  footer,
  banner,
  phoneTabs,
  children,
  variant = "light",
  collapseKey,
  drawerPinned,
}: AppShellProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [wantCollapsed, setCollapsed] = useState(() => Boolean(collapseKey) && localStorage.getItem(collapseKey!) === "1");
  const { pathname } = useLocation();
  const dark = variant === "dark";
  // The drawer on phones always shows labels.
  const collapsed = wantCollapsed && !drawerOpen;

  useEffect(() => {
    if (!drawerPinned) setDrawerOpen(false);
  }, [pathname, drawerPinned]);
  useEffect(() => {
    if (drawerPinned) setDrawerOpen(true);
    else setDrawerOpen(false);
  }, [drawerPinned]);
  useEffect(() => {
    if (!drawerOpen) return;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setDrawerOpen(false);
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", onKey);
    };
  }, [drawerOpen]);

  function toggleCollapsed() {
    localStorage.setItem(collapseKey!, wantCollapsed ? "0" : "1");
    setCollapsed(!wantCollapsed);
  }

  const surface = dark ? "bg-ink text-white border-white/10" : "bg-white border-mist/70";
  const quiet = dark ? "text-white/60 hover:bg-white/10 hover:text-white" : "text-smoke hover:bg-cloud hover:text-ink";

  return (
    <div className="min-h-dvh bg-cloud lg:flex">
      <header className={`sticky top-0 z-30 flex h-14 items-center justify-between border-b pl-4 pr-2 lg:hidden ${surface}`}>
        {brand}
        <button
          type="button"
          className={`flex h-11 w-11 items-center justify-center rounded-xl ${quiet}`}
          aria-label="Open menu"
          aria-expanded={drawerOpen}
          onClick={() => setDrawerOpen(true)}
        >
          <Menu size={22} />
        </button>
      </header>

      {drawerOpen && (
        <button
          type="button"
          className="fixed inset-0 z-40 bg-ink/50 lg:hidden"
          aria-label="Close menu"
          onClick={() => setDrawerOpen(false)}
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex h-dvh w-[min(100vw-3rem,18rem)] flex-col border-r px-3 pb-3 transition-[transform,width,visibility] duration-200 lg:visible lg:sticky lg:top-0 lg:z-20 lg:shrink-0 lg:translate-x-0 ${surface} ${
          collapsed ? "lg:w-[68px]" : "lg:w-60"
        } ${drawerOpen ? "translate-x-0" : "invisible -translate-x-full"}`}
      >
        <div className={`flex shrink-0 items-center py-3 ${collapsed ? "flex-col gap-2" : "h-16 justify-between pl-2"}`}>
          {collapsed ? brandSmall : brand}
          <button
            type="button"
            className={`flex h-11 w-11 items-center justify-center rounded-xl lg:hidden ${quiet}`}
            aria-label="Close menu"
            onClick={() => setDrawerOpen(false)}
          >
            <X size={20} />
          </button>
          {collapseKey && (
            <button
              type="button"
              className={`hidden h-9 w-9 items-center justify-center rounded-lg lg:flex ${quiet}`}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              onClick={toggleCollapsed}
            >
              {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
            </button>
          )}
        </div>

        {account && <div className="relative shrink-0 pb-2">{account(collapsed)}</div>}

        <nav aria-label="Main" className="scrollbar-none min-h-0 flex-1 overflow-y-auto pb-3">
          {groups.map((group, i) => (
            <div key={group.label ?? i} className={i ? "mt-4" : ""}>
              {group.label && !collapsed && (
                <p className={`px-3 pb-1 text-xs font-medium ${dark ? "text-white/45" : "text-smoke"}`}>{group.label}</p>
              )}
              {collapsed && i > 0 && <div className={`mx-2 mb-3 border-t ${dark ? "border-white/10" : "border-mist"}`} />}
              <ul className="space-y-0.5">
                {group.items.map((item) => {
                  const active = isActive(item, pathname);
                  const Icon = item.icon;
                  return (
                    <li key={item.to}>
                      <NavLink
                        to={item.to}
                        title={collapsed ? item.label : undefined}
                        aria-label={item.label}
                        aria-current={active ? "page" : undefined}
                        data-tour={item.label}
                        className={`relative flex min-h-11 items-center gap-3 rounded-xl text-sm font-medium transition-colors lg:min-h-10 ${
                          collapsed ? "justify-center" : "px-3"
                        } ${active ? (dark ? "bg-white/15 text-white" : "bg-brand/10 text-rust") : quiet}`}
                      >
                        <Icon size={18} className={`shrink-0 ${active ? (dark ? "text-brand" : "text-brand") : ""}`} />
                        {!collapsed && item.label}
                        {Boolean(item.badge) && <Badge n={item.badge!} className={collapsed ? "absolute right-1 top-0.5" : "ml-auto"} />}
                      </NavLink>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        {footer && <div className={`shrink-0 border-t pt-3 ${dark ? "border-white/10" : "border-mist"}`}>{footer}</div>}
      </aside>

      <main className={`app-wash min-w-0 flex-1 ${phoneTabs ? "pb-20 lg:pb-0" : ""}`}>
        {banner}
        <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</div>
      </main>

      {phoneTabs && (
        <nav
          aria-label="Shortcuts"
          className="fixed inset-x-0 bottom-0 z-30 grid border-t border-mist bg-white pb-[env(safe-area-inset-bottom)] lg:hidden"
          style={{ gridTemplateColumns: `repeat(${phoneTabs.length + 1}, minmax(0, 1fr))` }}
        >
          {phoneTabs.map((item) => {
            const active = isActive(item, pathname);
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                aria-current={active ? "page" : undefined}
                data-tour={item.label}
                className={`relative flex h-16 flex-col items-center justify-center gap-1 text-xs font-medium ${active ? "text-rust" : "text-smoke"}`}
              >
                <Icon size={21} className={active ? "text-brand" : ""} />
                {item.label}
                {Boolean(item.badge) && <Badge n={item.badge!} className="absolute left-1/2 top-1.5 ml-1" />}
              </NavLink>
            );
          })}
          <button
            type="button"
            className="flex h-16 flex-col items-center justify-center gap-1 text-xs font-medium text-smoke"
            onClick={() => setDrawerOpen(true)}
          >
            <Menu size={21} />
            More
          </button>
        </nav>
      )}
    </div>
  );
}
