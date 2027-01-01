import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { Check } from "lucide-react";
import Logo from "../components/Logo";
import { formatPrice } from "../lib/format";
import { callFunction } from "../lib/functions";
import { openCardPayment } from "../lib/guestCheckout";
import { subscribe } from "../lib/live";
import { usePageTitle } from "../lib/pageTitle";
import { orderStatusLabel } from "../lib/orders";
import type { GuestPayOptions } from "../lib/payments";
import { supabase } from "../lib/supabase";
import SaveLoyaltyCard from "../components/loyalty/SaveLoyaltyCard";
import type { LoyaltyOffer } from "../lib/loyalty";

interface StatusPayload {
  status: "ok" | "not_found";
  order?: {
    id: string;
    order_number: number;
    order_status: string;
    payment_status: string;
    subtotal?: number;
    discount?: number;
    tax?: number;
    tip?: number;
    total: number;
    /** Missing until the database is updated. */
    items?: { id: string; name: string; qty: number; line_total: number; instructions: string; options: string[] }[];
    refunded: number;
    guest_label: string | null;
    table_label: string | null;
    submitted_at: string | null;
  };
  pay?: GuestPayOptions;
  loyalty?: LoyaltyOffer;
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

const STEPS = ["Order received", "Being made", "Ready for you"];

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

  usePageTitle(data?.order && `Order #${data.order.order_number}`);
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

  const restaurantId = data?.restaurant?.id;
  useEffect(() => {
    if (restaurantId) return subscribe(restaurantId, "orders_updated", () => void load());
  }, [restaurantId, load]);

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
  const step = ready ? 2 : ["submitted", "in_kitchen"].includes(order.order_status) ? 1 : 0;
  const payText: Record<string, string> = { paid: "Paid", partial: "Partly paid", refunded: "Refunded" };

  return (
    <div
      className="flex min-h-dvh justify-center px-5 py-10"
      style={{ background: `linear-gradient(180deg, ${accent}40, #fff 22rem)` }}
    >
    <main className="w-full max-w-md">
      <p className="text-sm font-medium">{restaurant.name}</p>
      <h1 className="headline mt-1 text-4xl">Order #{order.order_number}</h1>
      {(order.table_label || order.guest_label) && (
        <p className="mt-2 text-sm text-ink/80">
          {order.table_label ? `Table ${order.table_label}` : order.guest_label}
        </p>
      )}

      <section className="card mt-6 p-6">
        <p className="text-xl font-medium tracking-[-0.03em]" aria-live="polite">
          {waitingForStripe ? "Confirming your payment" : orderStatusLabel(order.order_status)}
        </p>
        <p className="mt-1.5 text-sm leading-relaxed text-smoke">
          {waitingForStripe
            ? "This only takes a moment. Please keep this page open."
            : MESSAGE[order.order_status] ?? "The kitchen is working on your order. This page updates by itself."}
        </p>
        {order.order_status !== "canceled" && (
          <ol className="mt-6">
            {STEPS.map((label, i) => (
              <li key={label} className="relative flex gap-3 pb-5 last:pb-0" aria-current={i === step ? "step" : undefined}>
                {i < STEPS.length - 1 && (
                  <span
                    aria-hidden
                    className="absolute bottom-0 left-[0.6875rem] top-6 w-0.5"
                    style={{ background: i < step ? accent : "var(--color-mist)" }}
                  />
                )}
                <span
                  className={`flex size-6 shrink-0 items-center justify-center rounded-full ${i <= step ? "text-white" : "border-2 border-mist"}`}
                  style={i <= step ? { background: accent } : undefined}
                >
                  {(i < step || ready) && i <= step ? (
                    <Check size={14} strokeWidth={3} aria-hidden />
                  ) : (
                    i === step && <span className="size-2 rounded-full bg-white" />
                  )}
                </span>
                <span className={`text-sm leading-6 ${i <= step ? "font-medium" : "text-smoke"}`}>{label}</span>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="card mt-4 p-6">
        {(order.items ?? []).length > 0 && (
          <div className="mb-4 border-b border-mist pb-4 text-sm">
            <ul className="space-y-2.5">
              {order.items!.map((i) => (
                <li key={i.id} className="flex justify-between gap-4">
                  <div className="min-w-0">
                    <p>{i.qty}× {i.name}</p>
                    {i.options.length > 0 && <p className="text-smoke">{i.options.join(", ")}</p>}
                    {i.instructions && <p className="text-smoke">{i.instructions}</p>}
                  </div>
                  <span className="shrink-0 tabular-nums">{money(i.line_total)}</span>
                </li>
              ))}
            </ul>
            {(Number(order.tax) > 0 || Number(order.tip) > 0 || Number(order.discount) > 0) && (
              <dl className="mt-3 space-y-1 text-smoke">
                {[["Subtotal", order.subtotal], ["Discount", order.discount], ["Tax", order.tax], ["Tip", order.tip]].map(([label, value]) =>
                  Number(value) > 0 && (
                    <div key={label} className="flex justify-between gap-4">
                      <dt>{label}</dt>
                      <dd className="tabular-nums">{label === "Discount" ? `−${money(Number(value))}` : money(Number(value))}</dd>
                    </div>
                  )
                )}
              </dl>
            )}
          </div>
        )}
        <div className="flex items-baseline justify-between gap-4">
        <p>
          Total <span className="font-semibold tabular-nums">{money(order.total)}</span>
        </p>
        <p className="text-right text-sm text-smoke">
          {order.order_status !== "canceled" || order.payment_status !== "unpaid"
            ? payText[order.payment_status] ?? "Not paid yet"
            : ""}
          {Number(order.refunded) > 0 && order.payment_status !== "refunded" && (
            <span className="block">{money(order.refunded)} refunded</span>
          )}
        </p>
        </div>
      </section>
      {error && unpaid && (
        <p role="alert" className="mt-4 rounded-2xl bg-alert/10 px-4 py-3 text-sm font-medium text-alert">
          {error}
        </p>
      )}
      {unpaid && !confirming ? (
        <div className="mt-6 space-y-2">
          <button
            type="button"
            className="btn-primary min-h-13 w-full text-base"
            style={{ background: accent, borderColor: accent }}
            disabled={busy}
            onClick={() => void act(() => openCardPayment(order.id))}
          >
            Pay {money(order.total)}
          </button>
          {pay?.counter && (
            <button
              type="button"
              className="btn-secondary min-h-13 w-full text-base"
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
            className="btn-secondary mt-6 min-h-13 w-full text-base"
          >
            Back to menu
          </Link>
        )
      )}
      {data.loyalty?.enabled && restaurant && (
        <SaveLoyaltyCard restaurantId={restaurant.id} offer={data.loyalty} orderId={order.id} accent={accent} />
      )}
    </main>
    </div>
  );
}
