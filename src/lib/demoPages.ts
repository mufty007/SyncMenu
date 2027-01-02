import type { HubHomeProps } from "../components/hub/HubHome";
import { hubLinks } from "./hubLinks";
import type { HubTemplateId } from "./hubTemplates";
import type { PageToday } from "./openHours";
import type { RestaurantLinks } from "./types";

const at9pm = new Date(Date.UTC(2026, 5, 1, 21)).toISOString();
const spot = (place: string): PageToday => ({ open: true, paused: false, scheduled: true, opens_at: null, closes_at: at9pm, timezone: "UTC", hours: null, place });

function demo(template: HubTemplateId, name: string, accent: string, about: string, photo: string | null, place: string, links: RestaurantLinks, own: string[] = []): HubHomeProps {
  return {
    template, name, accent, about, today: spot(place),
    style: { cover_url: photo && `/demo/${photo}.webp` },
    ...hubLinks({
      links, canOrder: true, hasMenu: true, bookings: true, loyaltyHref: "#card",
      style: { links: own.map((label) => ({ label, url: "example.com" })) },
    }),
  };
}

/** Made-up restaurants for SyncMenu's own pages. Each shows a real template. */
export const DEMO_PAGES: HubHomeProps[] = [
  demo("photo", "Noche Taqueria", "#E4501A", "Late-night tacos off the plancha.", "night-tacos", "Pier 9 lot, by the ferry", { instagram: "x", tiktok: "x", google_maps: "x" }),
  demo("pop", "Smash Hatch", "#FFC42E", "Two patties. No reservations.", null, "Corner of Oak & 12th", { instagram: "x", tiktok: "x", doordash: "x" }),
  demo("cover", "Lupe's Tacos", "#FF6B2C", "Al pastor since 1998.", "tacos", "5th & Main, by the library", { instagram: "x", facebook: "x", ubereats: "x" }),
  demo("night", "Kumo Shakes", "#7C5CFF", "Thick shakes and soft serve.", null, "Night market, row C", { instagram: "x", tiktok: "x" }, ["Flavor of the week"]),
  demo("cart", "Elote Abuelita", "#22935A", "Corn, lime, chile, cotija.", null, "Mission Park, north gate", { instagram: "x", google_maps: "x" }),
];
