import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import Logo from "../components/Logo";
import { formatPrice } from "../lib/format";
import { callFunction } from "../lib/functions";
import { openCardPayment } from "../lib/guestCheckout";
import { orderStatusLabel } from "../lib/orders";
import type { GuestPayOptions } from "../lib/payments";
import { supabase } from "../lib/supabase";

interface StatusPayload {
  status: "ok" | "not_found";
  order?: {
    id: string;
    order_number: number;
    order_status: string;
    payment_status: string;
    total: number;
    refunded: number;
    guest_label: string | null;
    table_label: string | null;
    submitted_at: string | null;
  };
  pay?: GuestPayOptions;
  restaurant?: {
    id: string;
    name: string;
    brand_color: string;
    currency: string;
  };
}

const MESSAGE: Record<string, string> = {
  awaiting_acceptance: "Staff are checking your order. It goes to the kitchen once they accept it.",
  awaiting_payment: "Your order goes to the kitchen as soon as it's paid.",
  canceled: "This order was canceled. Please ask staff if you need help.",
  ready: "Your order is ready.",
  served: "Enjoy your meal.",
  completed: "Thanks for coming in.",
};
/** How long to wait for Stripe to confirm before offering to pay again. */
const CONFIRM_MS = 30_000;

export default function GuestOrderStatusPage() {
  const { orderId: paramId } = useParams();
  const [search] = useSearchParams();
  const orderId = paramId || search.get("order") || "";
  const [data, setData] = useState<StatusPayload | null>(null);
  const [confirming, setConfirming] = useState(search.get("paid") === "1");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(
    search.get("retry") ? "The card payment page couldn't be opened. Try again, or pay at the counter." : null
  );

  const load = useCallback(async () => {
    const { data: d, error: err } = await supabase.rpc("get_guest_order_status", { p_order_id: orderId });
    // Keep what we have when the connection drops.
    if (err) setData((prev) => prev ?? { status: "not_found" });
    else setData((d as StatusPayload) ?? { status: "not_found" });
  }, [orderId]);

  const status = data?.order?.order_status;
  const unpaid = status === "awaiting_payment";

  useEffect(() => {
    if (!orderId) {
      setData({ status: "not_found" });
      return;
    }
    void load();
    const t = setInterval(() => void load(), unpaid ? 3000 : 8000);
    return () => clearInterval(t);
  }, [orderId, load, unpaid]);

  // Back from paying: ask Stripe ourselves instead of waiting for its webhook.
  const started = useRef(Date.now());
  useEffect(() => {
    if (!confirming || !unpaid) return;
    let stop = false;
    void (async () => {
      while (!stop && Date.now() - started.current < CONFIRM_MS) {
        try {
          const r = await callFunction<{ status: string }>("guest-checkout", { order_id: orderId, action: "check" });
          if (r.status !== "awaiting_payment") break;
        } catch {
          // Try again below.
        }
        await new Promise((r) => setTimeout(r, 3000));
      }
      if (stop) return;
      await load();
      setConfirming(false);
    })();
    return () => {
      stop = true;
    };
  }, [confirming, unpaid, orderId, load]);

  async function act(step: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await step();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    }
    await load();
    setBusy(false);
  }

  if (!data) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-[3px] border-mist border-t-brand" />
      </div>
    );
  }

  if (data.status !== "ok" || !data.order || !data.restaurant) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center p-8 text-center">
        <Logo size={30} />
        <p className="mt-6 font-medium">Order not found</p>
        <p className="mt-1 text-sm text-smoke">Ask staff if you need help.</p>
      </div>
    );
  }

  const { order, restaurant, pay } = data;
  const accent = restaurant.brand_color || "#FF6B2C";
  const money = (n: number) => formatPrice(Number(n), restaurant.currency);
  const ready = ["ready", "served", "completed"].includes(order.order_status);
  const waitingForStripe = unpaid && confirming;
  const payText: Record<string, string> = { paid: "Paid", partial: "Partly paid", refunded: "Refunded" };

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center px-5 py-12 text-center">
      <div
        className="flex h-16 w-16 items-center justify-center rounded-full text-2xl font-bold text-white"
        style={{ background: accent }}
      >
        {ready ? "✓" : "#"}
      </div>
      <p className="mt-4 text-sm font-medium text-smoke">{restaurant.name}</p>
      <h1 className="mt-1 text-3xl font-semibold">Order #{order.order_number}</h1>
      <p className="mt-2 text-lg font-medium" style={{ color: accent }} aria-live="polite">
        {waitingForStripe ? "Confirming your payment" : orderStatusLabel(order.order_status)}
      </p>
      {(order.table_label || order.guest_label) && (
        <p className="mt-1 text-sm text-smoke">
          {order.table_label ? `Table ${order.table_label}` : order.guest_label}
        </p>
      )}
      <p className="mt-4 text-sm">
        Total {money(order.total)}
        {order.order_status !== "canceled" || order.payment_status !== "unpaid"
          ? ` · ${payText[order.payment_status] ?? "Not paid yet"}`
          : ""}
      </p>
      {Number(order.refunded) > 0 && order.payment_status !== "refunded" && (
        <p className="mt-1 text-sm">{money(order.refunded)} refunded</p>
      )}
      <p className="mt-6 max-w-xs text-sm text-smoke">
        {waitingForStripe
          ? "This only takes a moment. Please keep this page open."
          : MESSAGE[order.order_status] ?? "The kitchen is working on your order. This page updates by itself."}
      </p>
      {error && unpaid && (
        <p role="alert" className="mt-4 max-w-xs text-sm font-medium text-alert">
          {error}
        </p>
      )}
      {unpaid && !confirming ? (
        <div className="mt-8 w-full max-w-xs space-y-2">
          <button
            type="button"
            className="btn-primary min-h-12 w-full"
            style={{ background: accent, borderColor: accent }}
            disabled={busy}
            onClick={() => void act(() => openCardPayment(order.id))}
          >
            Pay {money(order.total)}
          </button>
          {pay?.counter && (
            <button
              type="button"
              className="btn-secondary min-h-12 w-full"
              disabled={busy}
              onClick={() => void act(() => callFunction("guest-checkout", { order_id: order.id, action: "counter" }))}
            >
              Pay at the counter instead
            </button>
          )}
        </div>
      ) : (
        !unpaid && (
          <Link
            to={`/r/${restaurant.id}`}
            className="btn-primary mt-8 min-h-12"
            style={{ background: accent, borderColor: accent }}
          >
            Back to menu
          </Link>
        )
      )}
    </div>
  );
}
