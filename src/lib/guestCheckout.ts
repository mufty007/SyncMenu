import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { useGuestCart } from "../components/GuestOrderCart";
import { newId } from "../terminal/api";
import { callFunction } from "./functions";
import { toOrderItems } from "./options";
import { supabase } from "./supabase";
import { defaultEarn, readLoyaltyToken, type LoyaltyEarn, type LoyaltyOffer } from "./loyalty";
import type { GuestPaymentMethod } from "./types";

export interface GuestSubmit {
  guestLabel: string;
  notes: string;
  tip: number;
  payment: GuestPaymentMethod;
  loyaltyEarn?: LoyaltyEarn;
}

/** Goes to the payment page. Returns only if there is nothing left to pay. */
export async function openCardPayment(orderId: string) {
  const { url } = await callFunction<{ url?: string }>("guest-checkout", { order_id: orderId, action: "pay" });
  if (!url) return;
  // Browsers can bring this page back as it was, still saying "Opening".
  window.addEventListener("pageshow", (e) => e.persisted && window.location.reload(), { once: true });
  window.location.assign(url);
  await new Promise(() => {});
}

/** Sends a guest's order from any QR menu, then takes them to pay if they chose card. */
export function useGuestCheckout(
  cartApi: ReturnType<typeof useGuestCart>,
  place: { restaurantId?: string; tableId?: string | null; tableToken?: string | null; loyalty?: LoyaltyOffer | null }
) {
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState<{ id: string; number: number; status: string } | null>(null);
  /** The same order keeps its id, so trying again never sends it twice. */
  const last = useRef({ key: "", id: "" });

  async function submit({ guestLabel, notes, tip, payment, loyaltyEarn }: GuestSubmit) {
    const token = place.loyalty?.enabled ? readLoyaltyToken(place.restaurantId) : null;
    const args = {
      p_restaurant_id: place.restaurantId,
      p_items: toOrderItems(cartApi.cart),
      p_table_id: place.tableId ?? null,
      p_table_token: place.tableToken ?? null,
      p_guest_label: guestLabel || null,
      p_notes: notes,
      p_tip: tip,
      p_payment: payment === "card" ? "card" : "counter",
      p_loyalty_token: token,
      p_loyalty_earn: token ? loyaltyEarn ?? defaultEarn(place.loyalty) : null,
    };
    const key = JSON.stringify(args);
    if (last.current.key !== key) last.current = { key, id: newId() };
    setSubmitting(true);
    try {
      const { data, error } = await supabase.rpc("submit_guest_order", { ...args, p_client_id: last.current.id });
      if (error) throw new Error(error.message);
      const { order } = data as { order: { id: string; order_number: number; status: string } };
      last.current = { key: "", id: "" };
      if (order.status === "awaiting_payment") {
        // Going back from the payment page lands on the order, not the cart.
        window.history.replaceState(window.history.state, "", `/order-status/${order.id}`);
        cartApi.forget();
        let failed = false;
        try {
          await openCardPayment(order.id);
        } catch {
          failed = true;
        }
        cartApi.clear();
        navigate(`/order-status/${order.id}${failed ? "?retry=1" : ""}`, { replace: true });
        return;
      }
      cartApi.clear();
      setDone({ id: order.id, number: order.order_number, status: order.status });
    } finally {
      setSubmitting(false);
    }
  }

  return { submit, submitting, done, setDone };
}
