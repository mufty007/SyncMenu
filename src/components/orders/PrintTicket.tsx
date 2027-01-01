import { formatPrice } from "../../lib/format";
import type { OrderItemOption } from "../../lib/types";

/** What enqueue_order_prints and enqueue_test_print put in a print job. */
export interface TicketPayload {
  job_type?: "kitchen" | "receipt" | "test";
  round?: number | null;
  restaurant_name?: string;
  order_number?: number;
  source?: string;
  table_label?: string | null;
  guest_label?: string | null;
  notes?: string;
  message?: string;
  currency?: string;
  created_at?: string;
  subtotal?: number;
  discount?: number;
  tax?: number;
  tip?: number;
  total?: number;
  items?: { name: string; qty: number; line_total?: number; instructions?: string; options?: Pick<OrderItemOption, "name">[] }[];
}

export default function PrintTicket({ payload: p }: { payload: TicketPayload }) {
  const receipt = p.job_type === "receipt";
  const money = (n: number | undefined) => formatPrice(Number(n ?? 0), p.currency ?? "USD");
  return (
    <div className="print-ticket mx-auto max-w-xs bg-white p-4 font-mono text-sm text-black">
      <p className="text-center font-bold">{p.restaurant_name ?? "SyncMenu"}</p>
      {p.order_number != null && (
        <p className="text-center">
          Order #{p.order_number}
          {(p.round ?? 1) > 1 && ` · Round ${p.round}`}
        </p>
      )}
      {p.table_label && <p className="text-center text-lg font-bold">Table {p.table_label}</p>}
      {p.guest_label && <p className="text-center">{p.guest_label}</p>}
      {p.created_at && (
        <p className="text-center text-xs">
          {new Date(p.created_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}
        </p>
      )}
      <hr className="my-3 border-dashed border-black" />
      {(p.items ?? []).map((item, i) => (
        <div key={i} className="mb-2">
          <p className="flex justify-between gap-3">
            <span>{item.qty}× {item.name}</span>
            {receipt && <span className="tabular-nums">{money(item.line_total)}</span>}
          </p>
          {(item.options ?? []).map((o, j) => <p key={j} className="pl-3">+ {o.name}</p>)}
          {!receipt && item.instructions && <p className="pl-3 font-bold">* {item.instructions}</p>}
        </div>
      ))}
      {p.message && <p>{p.message}</p>}
      {!receipt && p.notes && <p className="font-bold">Note: {p.notes}</p>}
      {receipt && (
        <>
          <hr className="my-3 border-dashed border-black" />
          <Row label="Subtotal" value={money(p.subtotal)} />
          {Number(p.discount) > 0 && <Row label="Discount" value={`-${money(p.discount)}`} />}
          {Number(p.tax) > 0 && <Row label="Tax" value={money(p.tax)} />}
          {Number(p.tip) > 0 && <Row label="Tip" value={money(p.tip)} />}
          <p className="mt-1 flex justify-between gap-3 text-base font-bold">
            <span>Total</span>
            <span className="tabular-nums">{money(p.total)}</span>
          </p>
        </>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <p className="flex justify-between gap-3">
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </p>
  );
}
