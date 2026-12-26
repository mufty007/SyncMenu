import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Check, ChevronsUpDown, HelpCircle, LogOut, Shield, Store } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import type { Restaurant } from "../lib/types";

export function RestaurantAvatar({ restaurant, size = 36 }: { restaurant: Restaurant | null; size?: number }) {
  if (restaurant?.logo_url) {
    return (
      <img
        src={restaurant.logo_url}
        alt=""
        className="shrink-0 rounded-lg border border-mist bg-white object-contain"
        style={{ width: size, height: size }}
      />
    );
  }
  const initials = (restaurant?.name ?? "?")
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center rounded-lg bg-ink text-xs font-semibold text-white"
      style={{ width: size, height: size }}
    >
      {initials}
    </span>
  );
}

/** Which restaurant this is, switching between them, and signing out. */
export default function AccountMenu({ collapsed, onTour }: { collapsed: boolean; onTour: () => void }) {
  const { restaurant, restaurants, setActiveRestaurantId, signOut, isPlatformAdmin, isDesigner, isOperator } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const row = "flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-sm font-medium hover:bg-cloud lg:min-h-10";

  return (
    <div ref={ref}>
      <button
        type="button"
        aria-expanded={open}
        aria-label={`${restaurant?.name ?? "Account"}: account menu`}
        className={`flex w-full items-center gap-3 rounded-xl border border-mist transition-colors hover:bg-cloud ${
          collapsed ? "justify-center p-1" : "p-2"
        }`}
        onClick={() => setOpen(!open)}
      >
        <RestaurantAvatar restaurant={restaurant} size={collapsed ? 32 : 36} />
        {!collapsed && (
          <>
            <span className="min-w-0 flex-1 text-left">
              <span className="block truncate text-sm font-semibold">{restaurant?.name ?? "Account"}</span>
              <span className="block truncate text-xs text-smoke">
                {isOperator ? "Limited access" : isDesigner ? "Designer" : "Owner"}
              </span>
            </span>
            <ChevronsUpDown size={15} className="shrink-0 text-smoke" />
          </>
        )}
      </button>

      {open && (
        <div className="absolute left-0 top-full z-50 w-64 rounded-xl border border-mist bg-white p-1.5 text-ink shadow-[0_16px_40px_rgba(31,41,51,0.16)]">
          {restaurants.length > 1 && (
            <div className="mb-1.5 border-b border-mist pb-1.5">
              <p className="px-3 py-1.5 text-xs font-medium text-smoke">Switch restaurant</p>
              <div className="max-h-60 overflow-y-auto">
                {restaurants.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    className={row}
                    aria-pressed={r.id === restaurant?.id}
                    onClick={() => {
                      setActiveRestaurantId(r.id);
                      setOpen(false);
                    }}
                  >
                    <RestaurantAvatar restaurant={r} size={24} />
                    <span className="min-w-0 flex-1 truncate">{r.name}</span>
                    {r.id === restaurant?.id && <Check size={16} className="shrink-0 text-brand" />}
                  </button>
                ))}
              </div>
            </div>
          )}
          {isDesigner && (
            <Link to="/studio" className={row}>
              <Store size={17} className="text-smoke" /> Studio home
            </Link>
          )}
          {isPlatformAdmin && (
            <Link to="/platform" className={row}>
              <Shield size={17} className="text-smoke" /> Platform console
            </Link>
          )}
          {!isOperator && (
            <button
              type="button"
              className={row}
              onClick={() => {
                setOpen(false);
                onTour();
              }}
            >
              <HelpCircle size={17} className="text-smoke" /> Take the tour
            </button>
          )}
          <button type="button" className={row} onClick={() => void signOut()}>
            <LogOut size={17} className="text-smoke" /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}
