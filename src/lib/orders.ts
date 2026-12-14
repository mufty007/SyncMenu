import { supabase } from "./supabase";
import type { Order, OrderItem } from "./types";

export type OrderWithItems = Order & {
  order_items?: OrderItem[];
  floor_tables?: { label: string } | null;
};

export async function loadActiveOrders(restaurantId: string) {
  const { data, error } = await supabase
    .from("orders")
    .select("*, order_items(*), floor_tables(label)")
    .eq("restaurant_id", restaurantId)
    .not("status", "in", '("completed","canceled")')
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data as OrderWithItems[]) ?? [];
}

export async function loadKitchenOrders(restaurantId: string) {
  const { data, error } = await supabase
    .from("orders")
    .select("*, order_items(*), floor_tables(label)")
    .eq("restaurant_id", restaurantId)
    .in("status", ["submitted", "in_kitchen", "ready"])
    .order("submitted_at", { ascending: true });
  if (error) throw error;
  return (data as OrderWithItems[]) ?? [];
}

export function subscribeOrders(
  restaurantId: string,
  onUpdate: () => void
) {
  const channel = supabase
    .channel(`orders:${restaurantId}`)
    .on("broadcast", { event: "orders_updated" }, () => onUpdate())
    .subscribe();
  return () => {
    void supabase.removeChannel(channel);
  };
}

export function subscribePrintJobs(
  restaurantId: string,
  onUpdate: () => void
) {
  const channel = supabase
    .channel(`prints:${restaurantId}`)
    .on("broadcast", { event: "print_jobs_updated" }, () => onUpdate())
    .subscribe();
  return () => {
    void supabase.removeChannel(channel);
  };
}

export function orderStatusLabel(status: string) {
  switch (status) {
    case "open":
      return "Open";
    case "submitted":
      return "Submitted";
    case "in_kitchen":
      return "In kitchen";
    case "ready":
      return "Ready";
    case "completed":
      return "Completed";
    case "canceled":
      return "Canceled";
    default:
      return status;
  }
}
