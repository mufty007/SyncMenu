import { useEffect } from "react";
import { useLocation } from "react-router-dom";

const HOME = "SyncMenu: phone ordering for food carts and restaurants";

/** Longest match wins. Guest pages and paired devices set their own titles. */
const TITLES: [path: string, title: string][] = [
  ["/app/home", "Home"],
  ["/app/menus", "Menus"],
  ["/app/screens", "Screens"],
  ["/app/setup-tv", "Set up a TV"],
  ["/app/playlists", "Playlists"],
  ["/app/media", "Media"],
  ["/app/public", "Public page"],
  ["/app/orders", "Orders"],
  ["/app/reports", "Reports"],
  ["/app/loyalty", "Loyalty"],
  ["/app/inventory", "Inventory"],
  ["/app/bookings", "Bookings"],
  ["/loyalty", "Loyalty card"],
  ["/app/kitchen", "Kitchen"],
  ["/app/pos", "Point of sale"],
  ["/app/floor", "Tables"],
  ["/app/ordering", "Ordering"],
  ["/app/print-station", "Print station"],
  ["/app/print-qr", "Print QR codes"],
  ["/app/settings", "Settings"],
  ["/app/settings/integrations", "Integrations"],
  ["/app/billing", "Billing"],
  ["/platform", "Platform"],
  ["/studio", "Studio"],
  ["/for-designers", "For designers"],
  ["/contact", "Contact"],
  ["/privacy", "Privacy"],
  ["/terms", "Terms"],
  ["/login", "Log in"],
  ["/signup", "Sign up"],
  ["/forgot-password", "Reset your password"],
  ["/reset-password", "Choose a new password"],
  ["/onboarding", "Set up your restaurant"],
  ["/invite", "Invitation"],
  ["/pair", "Pair a screen"],
  ["/pair-device", "Connect a device"],
  ["/play", "Menu board"],
  ["/unsubscribe", "Unsubscribe"],
];
const OWN_TITLE = /^\/(terminal|kds|pos|r|t|order|order-status|m|loyalty)(\/|$)/;

export function titleFor(path: string): string {
  const match = TITLES.filter(([p]) => path === p || path.startsWith(`${p}/`)).sort((a, b) => b[0].length - a[0].length)[0];
  return match ? `${match[1]} · SyncMenu` : HOME;
}

export function RouteTitle() {
  const { pathname } = useLocation();
  useEffect(() => {
    if (!OWN_TITLE.test(pathname)) document.title = titleFor(pathname);
  }, [pathname]);
  return null;
}

/** For pages named after something that has to load first. */
export function usePageTitle(title: string | null | undefined | false) {
  useEffect(() => {
    if (title) document.title = title;
  }, [title]);
}
