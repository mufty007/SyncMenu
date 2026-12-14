import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import Logo from "../components/Logo";
import { formatPrice } from "../lib/format";
import { orderStatusLabel } from "../lib/orders";
import { supabase } from "../lib/supabase";

interface StatusPayload {
  status: "ok" | "not_found";
  order?: {
    id: string;
    order_number: number;
    order_status: string;
    payment_status: string;
    total: number;
    guest_label: string | null;
    table_label: string | null;
    submitted_at: string | null;
  };
  restaurant?: {
    id: string;
    name: string;
    brand_color: string;
    currency: string;
  };
}

export default function GuestOrderStatusPage() {
  const { orderId: paramId } = useParams();
  const [search] = useSearchParams();
  const orderId = paramId || search.get("order") || "";
  const paidHint = search.get("paid");
  const [data, setData] = useState<StatusPayload | null>(null);

  useEffect(() => {
    if (!orderId) {
      setData({ status: "not_found" });
      return;
    }
    const load = () => {
      void supabase
        .rpc("get_guest_order_status", { p_order_id: orderId })
        .then(({ data: d }) => setData((d as StatusPayload) ?? { status: "not_found" }));
    };
    load();
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, [orderId]);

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

  const { order, restaurant } = data;
  const accent = restaurant.brand_color || "#FF6B2C";
  const ready = order.order_status === "ready" || order.order_status === "completed";
  const paid =
    order.payment_status === "paid" || paidHint === "1" || paidHint === "paid";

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
      <p className="mt-2 text-lg font-medium" style={{ color: accent }}>
        {orderStatusLabel(order.order_status)}
      </p>
      {(order.table_label || order.guest_label) && (
        <p className="mt-1 text-sm text-smoke">
          {order.table_label ? `Table ${order.table_label}` : order.guest_label}
        </p>
      )}
      <p className="mt-4 text-sm">
        Total {formatPrice(Number(order.total), restaurant.currency)}
        {" · "}
        <span className="capitalize">{paid ? "Paid" : order.payment_status}</span>
      </p>
      {paidHint === "pending" && !paid && (
        <p className="mt-3 rounded-xl bg-cloud px-3 py-2 text-sm text-smoke">
          Card payment is pending — staff can finish it on a Clover device, or you can pay at the
          counter.
        </p>
      )}
      <p className="mt-6 max-w-xs text-sm text-smoke">
        {ready
          ? "Your order is ready. Thanks for dining with us."
          : "This page updates automatically while the kitchen works on your order."}
      </p>
      <Link
        to={`/r/${restaurant.id}`}
        className="btn-primary mt-8"
        style={{ background: accent, borderColor: accent }}
      >
        Back to menu
      </Link>
    </div>
  );
}
