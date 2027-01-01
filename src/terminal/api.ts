import { useSyncExternalStore } from "react";
import { supabase } from "../lib/supabase";
import type {
  FloorTable,
  KitchenItemStatus,
  MenuItem,
  OrderItemOption,
  OrderSource,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  ServiceStyle,
} from "../lib/types";
import type { Payment } from "../lib/payments";

export type DeviceKind = "terminal" | "kitchen";

export interface PosMenu {
  id: string;
  name: string;
  sections: { id: string; name: string; items: MenuItem[] }[];
}

export interface StaffTile {
  id: string;
  name: string;
  role: "cashier" | "manager";
}

export interface Bootstrap {
  device: { id: string; name: string; kind: DeviceKind };
  restaurant: { id: string; name: string; logo_url: string | null; currency: string };
}

export interface TerminalBootstrap extends Bootstrap {
  entitled: boolean;
  service_style: ServiceStyle;
  payment_methods: PaymentMethod[];
  tax_rate_bps: number;
  tip_prompts: number[];
  staff: StaffTile[];
  tables: Omit<FloorTable, "qr_token">[];
  canvas: { width: number; height: number } | null;
  receipt_printers?: number;
  loyalty?: import("../lib/loyalty").LoyaltyOffer;
  menus: PosMenu[];
}

export interface PosOrderItem {
  id: string;
  client_id: string | null;
  menu_item_id?: string | null;
  name: string;
  qty: number;
  unit_price: number;
  line_total: number;
  instructions: string;
  options: OrderItemOption[];
  round: number;
  kitchen_status: KitchenItemStatus;
  /** The kitchen is making it. */
  started?: boolean;
}

export interface PosOrder {
  id: string;
  order_number: number;
  source: OrderSource;
  status: OrderStatus;
  payment_status: PaymentStatus;
  table_id: string | null;
  table_label: string | null;
  guest_label: string | null;
  guest_count: number;
  notes: string;
  subtotal: number;
  discount?: number;
  tax: number;
  tip: number;
  total: number;
  loyalty_card_id?: string | null;
  loyalty_earn?: "punch" | "points" | null;
  loyalty?: { id?: string; short_code: string; punch_count: number; points_balance: number; token: string } | null;
  paid: number;
  due: number;
  created_at: string;
  items: PosOrderItem[];
  /** Money taken that is no longer owed, for example on a canceled order. */
  refund_due: number;
  payments: Payment[];
}

export interface Session {
  token: string;
  staff: StaffTile;
}

export const isClosed = (o: PosOrder) => o.status === "completed" || o.status === "canceled";
export const orderName = (o: Pick<PosOrder, "table_label" | "guest_label" | "order_number">) =>
  o.table_label ? `Table ${o.table_label}` : o.guest_label || `Order #${o.order_number}`;

/** "offline" means we don't know whether the server got it. */
export type PosErrorKind = "offline" | "unpaired" | "locked" | "refused";

export class PosError extends Error {
  constructor(
    public kind: PosErrorKind,
    message: string
  ) {
    super(message);
  }
}

// ------------------------------------------------------------------
// Connection state, shared by every screen
// ------------------------------------------------------------------

let online = navigator.onLine;
const listeners = new Set<() => void>();
function setOnline(next: boolean) {
  if (next === online) return;
  online = next;
  listeners.forEach((l) => l());
}
window.addEventListener("offline", () => setOnline(false));

export function useOnline() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => online
  );
}

export async function call<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 15_000);
  const { data, error, status } = await supabase.rpc(fn, args).abortSignal(abort.signal);
  clearTimeout(timer);
  if (!error) {
    setOnline(true);
    return data as T;
  }
  // No answer, or an answer from something in front of the database.
  if (!status || status >= 500 || status === 408 || status === 429) {
    setOnline(false);
    throw new PosError("offline", "No connection");
  }
  setOnline(true);
  if (error.message.startsWith("pos:unpaired")) throw new PosError("unpaired", "This device was removed");
  if (error.message.startsWith("pos:locked")) throw new PosError("locked", "Enter your PIN again");
  throw new PosError("refused", error.message);
}

export const errorText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

// ------------------------------------------------------------------
// Saved on the device
// ------------------------------------------------------------------

export function readStore<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(`syncmenu.pos.${key}`) ?? "null") as T | null;
  } catch {
    return null;
  }
}

export function writeStore(key: string, value: unknown) {
  try {
    if (value == null) localStorage.removeItem(`syncmenu.pos.${key}`);
    else localStorage.setItem(`syncmenu.pos.${key}`, JSON.stringify(value));
  } catch {
    // Storage full or blocked: the ticket still works until the page closes.
  }
}

/** crypto.randomUUID needs https, and tablets are sometimes set up over http. */
export function newId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Money in cents, so sums never drift. */
export const cents = (n: number) => Math.round(Number(n) * 100);
