import { useEffect, useMemo, useState, type ReactNode } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { ChevronDown, Menu, PanelLeftClose, PanelLeftOpen, Search, X, type LucideIcon } from "lucide-react";
import PageSearch, { type SearchLink } from "./PageSearch";

export interface ShellNavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  /** Other addresses that belong to this item. */
  also?: string[];
  /** How many things need attention. Hidden at zero. */
  badge?: number;
  /** Other words people might search for. */
  words?: string;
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
  footer?: (collapsed: boolean) => ReactNode;
  /** Right side of the top bar. */
  tools?: ReactNode;
  /** Pages that are not in the sidebar but can be searched for. */
  moreLinks?: SearchLink[];
  /** Up to four items kept in reach of the thumb on phones. */
  phoneTabs?: ShellNavItem[];
  children: ReactNode;
  /** Dark sidebar (platform console). */
  variant?: "light" | "dark";
  /** Remembers the sidebar's shape under this key. */
  storageKey: string;
  /** Keep the phone drawer and every group open, for the first-run tour. */
  drawerPinned?: boolean;
}

const isActive = (item: ShellNavItem, path: string) =>
  [item.to, ...(item.also ?? [])].some((to) => path === to || (!item.end && path.startsWith(`${to}/`)));

function Badge({ n, className }: { n: number; className: string }) {
  return (
    <span className={`flex h-5 min-w-5 items-center justify-center rounded-full bg-ember px-1.5 text-xs font-semibold tabular-nums text-white ${className}`}>
      {n > 99 ? "99+" : n}
    </span>
  );
}

const stored = (key: string): string[] => {
  try {
    const list = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};

export default function AppShell({
  brand,
  brandSmall,
  groups,
  account,
  footer,
  tools,
  moreLinks,
  phoneTabs,
  children,
  variant = "light",
  storageKey,
  drawerPinned,
}: AppShellProps) {
  const railKey = `${storageKey}.sidebar-collapsed`;
  const groupKey = `${storageKey}.sidebar-groups`;
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [wantCollapsed, setCollapsed] = useState(() => localStorage.getItem(railKey) === "1");
  const [shut, setShut] = useState(() => stored(groupKey));
  const { pathname } = useLocation();
  const dark = variant === "dark";
  // The drawer on phones always shows labels, and so does the tour.
  const collapsed = wantCollapsed && !drawerOpen && !drawerPinned;

  useEffect(() => {
    if (!drawerPinned) setDrawerOpen(false);
  }, [pathname, drawerPinned]);
  useEffect(() => {
    setDrawerOpen(Boolean(drawerPinned));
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
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Not while a side panel is open: it would hide unsaved work.
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "k" || document.querySelector("[role=dialog], dialog[open]")) return;
      e.preventDefault();
      setSearching(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const links = useMemo<SearchLink[]>(
    () => [...groups.flatMap((g) => g.items.map(({ to, label, icon, words }) => ({ to, label, icon, words, group: g.label }))), ...(moreLinks ?? [])],
    [groups, moreLinks]
  );

  function toggleCollapsed() {
    localStorage.setItem(railKey, wantCollapsed ? "0" : "1");
    setCollapsed(!wantCollapsed);
  }
  function toggleGroup(label: string) {
    const next = shut.includes(label) ? shut.filter((g) => g !== label) : [...shut, label];
    localStorage.setItem(groupKey, JSON.stringify(next));
    setShut(next);
  }

  const surface = dark ? "bg-ink text-white border-white/10" : "bg-cloud border-mist";
  const quiet = dark ? "text-white/65 hover:bg-white/10 hover:text-white" : "text-smoke hover:bg-mist/70 hover:text-ink";
  const on = dark ? "bg-white/15 text-white" : "bg-white text-ink shadow-[0_1px_3px_rgba(31,41,51,0.12)]";

  const searchButton = (
    <button
      type="button"
      className="flex h-10 w-full max-w-sm items-center gap-2.5 rounded-xl bg-cloud px-3.5 text-sm text-smoke transition-colors hover:bg-mist/70"
      aria-label="Find a page"
      onClick={() => setSearching(true)}
    >
      <Search size={16} aria-hidden /> Find a page or setting
      <kbd className="ml-auto rounded-md bg-white px-1.5 py-0.5 font-sans text-xs text-smoke shadow-[0_1px_2px_rgba(31,41,51,0.14)]">Ctrl K</kbd>
    </button>
  );

  return (
    <div className="min-h-dvh bg-white lg:flex">
      <a href="#main" className="sr-only z-50 rounded-xl bg-ink px-4 py-3 text-sm font-medium text-white focus:not-sr-only focus:fixed focus:left-3 focus:top-3">
        Skip to content
      </a>
      <header className={`sticky top-0 z-30 flex h-14 items-center gap-1 border-b pl-4 pr-2 lg:hidden ${dark ? surface : "border-mist bg-white"}`}>
        <span className="mr-auto">{brand}</span>
        <button type="button" className={`flex h-11 w-11 items-center justify-center rounded-xl ${quiet}`} aria-label="Find a page" onClick={() => setSearching(true)}>
          <Search size={20} />
        </button>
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
        <button type="button" className="fixed inset-0 z-40 bg-ink/50 lg:hidden" aria-label="Close menu" onClick={() => setDrawerOpen(false)} />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex h-dvh w-[min(100vw-3rem,18rem)] flex-col border-r px-3 pb-3 transition-[transform,width,visibility] duration-200 lg:visible lg:sticky lg:top-0 lg:z-20 lg:shrink-0 lg:translate-x-0 ${surface} ${
          collapsed ? "lg:w-[68px]" : "lg:w-60"
        } ${drawerOpen ? "translate-x-0" : "invisible -translate-x-full"}`}
      >
        <div className={`flex shrink-0 items-center ${collapsed ? "flex-col gap-2 py-3" : "h-16 justify-between pl-2"}`}>
          {collapsed ? brandSmall : brand}
          <button
            type="button"
            className={`flex h-11 w-11 items-center justify-center rounded-xl lg:hidden ${quiet}`}
            aria-label="Close menu"
            onClick={() => setDrawerOpen(false)}
          >
            <X size={20} />
          </button>
          <button
            type="button"
            className={`hidden h-9 w-9 items-center justify-center rounded-lg lg:flex ${quiet}`}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            onClick={toggleCollapsed}
          >
            {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
          </button>
        </div>

        {account && <div className="relative shrink-0 pb-3">{account(collapsed)}</div>}

        <nav aria-label="Main" className="scrollbar-none -mx-1 min-h-0 flex-1 overflow-y-auto px-1 pb-3 pt-0.5">
          {groups.map((group, i) => {
            const open = collapsed || drawerPinned || !group.label || !shut.includes(group.label);
            // A closed group still shows the page you are on.
            const items = open ? group.items : group.items.filter((item) => isActive(item, pathname));
            const hiddenCount = open ? 0 : group.items.reduce((n, item) => n + (items.includes(item) ? 0 : (item.badge ?? 0)), 0);
            return (
              <div key={group.label ?? i} className={i ? (collapsed ? "mt-3" : "mt-4") : ""}>
                {group.label && !collapsed && (
                  <button
                    type="button"
                    aria-expanded={open}
                    className={`group mb-0.5 flex min-h-8 w-full items-center gap-2 rounded-lg px-3 text-left text-xs font-medium transition-colors ${dark ? "text-white/50 hover:text-white" : "text-smoke hover:text-ink"}`}
                    onClick={() => toggleGroup(group.label!)}
                  >
                    {group.label}
                    <ChevronDown size={14} className={`transition-transform ${open ? "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 max-lg:opacity-100" : "-rotate-90"}`} />
                    {hiddenCount > 0 && <Badge n={hiddenCount} className="ml-auto" />}
                  </button>
                )}
                {collapsed && i > 0 && <div className={`mx-2 mb-3 border-t ${dark ? "border-white/10" : "border-mist"}`} />}
                <ul className="space-y-0.5">
                  {items.map((item) => {
                    const active = isActive(item, pathname);
                    const Icon = item.icon;
                    return (
                      <li key={item.to}>
                        <NavLink
                          to={item.to}
                          title={collapsed ? item.label : undefined}
                          aria-label={item.badge ? `${item.label}, ${item.badge} waiting` : item.label}
                          aria-current={active ? "page" : undefined}
                          data-tour={item.label}
                          className={`relative flex min-h-11 items-center gap-3 rounded-xl text-sm font-medium transition-colors lg:min-h-10 ${collapsed ? "justify-center" : "px-3"} ${active ? on : quiet}`}
                        >
                          <Icon size={18} strokeWidth={1.9} className={`shrink-0 ${active ? "text-brand" : ""}`} />
                          {!collapsed && item.label}
                          {Boolean(item.badge) && <Badge n={item.badge!} className={collapsed ? "absolute right-1 top-0.5" : "ml-auto"} />}
                        </NavLink>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </nav>

        {footer && <div className={`shrink-0 border-t pt-3 ${dark ? "border-white/10" : "border-mist"}`}>{footer(collapsed)}</div>}
      </aside>

      <div className={`min-w-0 flex-1 ${phoneTabs ? "pb-20 lg:pb-0" : ""}`}>
        <div className="sticky top-0 z-20 hidden h-16 items-center justify-between gap-6 border-b border-mist bg-white px-8 lg:flex">
          {searchButton}
          {tools && <div className="flex shrink-0 items-center gap-2">{tools}</div>}
        </div>
        <main id="main" tabIndex={-1} className="mx-auto max-w-7xl px-4 py-6 outline-none sm:px-6 lg:px-8 lg:py-8">
          {children}
        </main>
      </div>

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
                className={`relative flex h-16 flex-col items-center justify-center gap-1 text-xs font-medium ${active ? "text-ink" : "text-smoke"}`}
              >
                <Icon size={21} className={active ? "text-brand" : ""} />
                {item.label}
                {Boolean(item.badge) && <Badge n={item.badge!} className="absolute left-1/2 top-1.5 ml-1" />}
              </NavLink>
            );
          })}
          <button type="button" className="flex h-16 flex-col items-center justify-center gap-1 text-xs font-medium text-smoke" onClick={() => setDrawerOpen(true)}>
            <Menu size={21} />
            More
          </button>
        </nav>
      )}
      {searching && <PageSearch links={links} onClose={() => setSearching(false)} />}
    </div>
  );
}
