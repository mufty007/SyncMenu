export type LoyaltyEarn = "punch" | "points";

export interface LoyaltyOffer {
  enabled: boolean;
  default_earn?: LoyaltyEarn;
  punch?: { enabled: boolean; name: string; stamps_required: number | null; qualify: string | null } | null;
  points?: { enabled: boolean; name: string; earn_mode: string | null; points_per_unit: number | null } | null;
}

export interface LoyaltyReward {
  id: string;
  name: string;
  program_kind: LoyaltyEarn;
  points_cost: number | null;
  free_menu_item_id: string | null;
  discount_kind: "percent" | "amount" | null;
  discount_value: number | null;
  available: boolean;
}

export interface LoyaltyCard {
  status?: "ok" | "not_found";
  enabled?: boolean;
  id?: string;
  token: string;
  short_code: string;
  punch_count: number;
  points_balance: number;
  has_recovery_phone?: boolean;
  recovery_hint?: string | null;
  default_earn?: LoyaltyEarn;
  punch?: LoyaltyOffer["punch"];
  points?: LoyaltyOffer["points"];
  restaurant?: { id: string; name: string; logo_url: string | null; brand_color: string; currency: string };
  rewards?: LoyaltyReward[];
}

const key = (restaurantId: string) => `syncmenu.loyalty.${restaurantId}`;

export function readLoyaltyToken(restaurantId: string | undefined): string | null {
  if (!restaurantId) return null;
  try {
    return localStorage.getItem(key(restaurantId));
  } catch {
    return null;
  }
}

export function writeLoyaltyToken(restaurantId: string, token: string | null) {
  try {
    if (token) localStorage.setItem(key(restaurantId), token);
    else localStorage.removeItem(key(restaurantId));
  } catch {
    // Private mode can block storage. The card page still works from its link.
  }
}

export function loyaltyProgramsOn(offer: LoyaltyOffer | null | undefined) {
  const punch = Boolean(offer?.enabled && offer.punch?.enabled);
  const points = Boolean(offer?.enabled && offer.points?.enabled);
  return { punch, points, both: punch && points };
}

export function defaultEarn(offer: LoyaltyOffer | null | undefined): LoyaltyEarn {
  const on = loyaltyProgramsOn(offer);
  if (on.points && !on.punch) return "points";
  if (on.punch && !on.points) return "punch";
  return offer?.default_earn === "points" ? "points" : "punch";
}

/** Pull a token or short code out of a scanned loyalty URL. */
export function loyaltyScanValue(raw: string) {
  const text = raw.trim();
  const match = text.match(/\/loyalty\/([A-Za-z0-9]+)/i);
  const value = match?.[1] ?? text;
  return value === "join" || value === "recover" ? text : value;
}
