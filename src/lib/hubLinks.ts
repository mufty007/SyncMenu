import { CalendarDays, Facebook, Gift, Globe, Instagram, Link2, MapPin, Music2, Phone, Twitter, UtensilsCrossed } from "lucide-react";
import type { HubLink, HubHomeProps } from "../components/hub/HubHome";
import type { HubStyle } from "./hubTemplates";
import { LINK_DEFS, type RestaurantLinks } from "./types";

const DOTS: Record<string, string> = { ubereats: "#06C167", doordash: "#FF3008", grubhub: "#F63440", deliveroo: "#00CCBC", justeat: "#FF8000" };
const SOCIAL_ICONS = { instagram: Instagram, facebook: Facebook, tiktok: Music2, x: Twitter, google_maps: MapPin } as const;

/** Always a web, phone or email link, whatever was typed. */
export function externalHref(raw: string) {
  const value = raw.trim();
  return /^(https?:\/\/|mailto:|tel:)/i.test(value) ? value : `https://${value}`;
}

/** Every button on a public page, in the order guests need them. */
export function hubLinks({ links, style, canOrder, hasMenu, loyaltyHref, bookings, onBook }: {
  links: RestaurantLinks;
  style?: HubStyle;
  canOrder: boolean;
  hasMenu: boolean;
  loyaltyHref?: string | null;
  bookings: boolean;
  onBook?: () => void;
}): { links: HubLink[]; socials: HubHomeProps["socials"] } {
  const on = (id: keyof RestaurantLinks) => (links[id] ?? "").trim();
  const phone = on("phone");
  const website = on("website");
  return {
    links: [
      hasMenu && { id: "menu", label: canOrder ? "Order now" : "See the menu", href: "#menu", icon: UtensilsCrossed, primary: true },
      ...LINK_DEFS.filter((d) => d.kind === "order" && on(d.id)).map((d) => ({ id: d.id, label: `Order on ${d.label}`, href: externalHref(on(d.id)), dot: DOTS[d.id] })),
      ...(style?.links ?? [])
        .filter((l) => l.label.trim() && l.url.trim())
        .map((l, i) => ({ id: `own-${i}`, label: l.label, href: externalHref(l.url), icon: Link2 })),
      bookings && { id: "book", label: "Book us for an event", href: "#book", icon: CalendarDays, onClick: onBook },
      loyaltyHref && { id: "loyalty", label: "Get a loyalty card", href: loyaltyHref, icon: Gift },
      phone && { id: "phone", label: `Call ${phone}`, href: `tel:${phone.replace(/[^+\d]/g, "")}`, icon: Phone },
      website && { id: "website", label: "Our website", href: externalHref(website), icon: Globe },
    ].filter(Boolean) as HubLink[],
    socials: LINK_DEFS.filter((d) => d.kind === "social" && on(d.id)).map((d) => ({
      id: d.id,
      label: d.label,
      href: externalHref(on(d.id)),
      icon: SOCIAL_ICONS[d.id as keyof typeof SOCIAL_ICONS] ?? Globe,
    })),
  };
}
