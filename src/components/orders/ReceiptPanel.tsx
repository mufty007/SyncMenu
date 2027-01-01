import { useState } from "react";
import { Mail, Printer } from "lucide-react";
import PrintOnly from "../PrintOnly";
import PrintTicket, { type TicketPayload } from "./PrintTicket";
import { formatPrice } from "../../lib/format";
import { PAYMENT_LABEL } from "../../lib/payments";
import type { PosOrder } from "../../terminal/api";

export function receiptPayload(
  order: PosOrder,
  restaurantName: string,
  currency: string
): TicketPayload {
  return {
    job_type: "receipt",
    restaurant_name: restaurantName,
    order_number: order.order_number,
    table_label: order.table_label,
    guest_label: order.guest_label,
    notes: order.notes,
    currency,
    created_at: order.created_at,
    subtotal: Number(order.subtotal),
    discount: Number(order.discount ?? 0),
    tax: Number(order.tax),
    tip: Number(order.tip),
    total: Number(order.total),
    items: order.items.map((item) => ({
      name: item.name,
      qty: item.qty,
      line_total: Number(item.line_total),
      instructions: item.instructions,
      options: item.options,
    })),
  };
}

export default function ReceiptPanel({
  order,
  restaurantName,
  currency,
  printers,
  onPrint,
  onEmail,
}: {
  order: PosOrder;
  restaurantName: string;
  currency: string;
  printers: number;
  onPrint: (orderId: string) => Promise<number>;
  onEmail: (orderId: string, email: string) => Promise<void>;
}) {
  const payload = receiptPayload(order, restaurantName, currency);
  const money = (n: number) => formatPrice(n, currency);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState<"print" | "email" | null>(null);
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null);
  const [browserPrint, setBrowserPrint] = useState(false);

  async function print() {
    setBusy("print");
    setNote(null);
    try {
      const queued = printers > 0 ? await onPrint(order.id) : 0;
      if (queued > 0) {
        setNote({ text: queued === 1 ? "Receipt sent to the printer." : `Receipt sent to ${queued} printers.`, bad: false });
      } else {
        setBrowserPrint(true);
        window.setTimeout(() => {
          window.print();
          setBrowserPrint(false);
        }, 50);
      }
    } catch (e) {
      setNote({ text: e instanceof Error ? e.message : "Couldn't print the receipt.", bad: true });
    } finally {
      setBusy(null);
    }
  }

  async function send() {
    setBusy("email");
    setNote(null);
    try {
      await onEmail(order.id, email.trim());
      setNote({ text: `Receipt emailed to ${email.trim()}.`, bad: false });
    } catch (e) {
      setNote({ text: e instanceof Error ? e.message : "Couldn't email the receipt.", bad: true });
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="mt-5 rounded-3xl border border-mist bg-cloud p-4" aria-label="Receipt">
      <h3 className="text-sm font-semibold">Receipt</h3>
      <div className="mt-3 rounded-2xl bg-white p-4">
        <PrintTicket payload={payload} />
        {order.payments.filter((p) => p.status === "succeeded").length > 0 && (
          <div className="mx-auto mt-2 max-w-xs border-t border-dashed border-mist pt-2 font-mono text-sm">
            {order.payments
              .filter((p) => p.status === "succeeded")
              .map((p) => (
                <p key={p.id} className="flex justify-between gap-3">
                  <span>{PAYMENT_LABEL[p.method]}</span>
                  <span className="tabular-nums">{money(Number(p.amount))}</span>
                </p>
              ))}
          </div>
        )}
      </div>

      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <button type="button" className="btn-secondary min-h-12" disabled={busy !== null} onClick={() => void print()}>
          <Printer size={16} /> {busy === "print" ? "Printing…" : printers > 0 ? "Print receipt" : "Print"}
        </button>
        <button
          type="button"
          className="btn-secondary min-h-12"
          disabled={busy !== null || !email.trim()}
          onClick={() => void send()}
        >
          <Mail size={16} /> {busy === "email" ? "Sending…" : "Email receipt"}
        </button>
      </div>
      <label className="mt-2 block text-sm font-medium">
        Customer email
        <input
          className="input mt-1.5 min-h-12"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="name@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </label>
      {printers === 0 && (
        <p className="mt-2 text-xs text-smoke">No receipt printer is connected, so Print uses this device.</p>
      )}
      {note && (
        <p role={note.bad ? "alert" : "status"} className={`mt-2 text-sm font-medium ${note.bad ? "text-alert" : "text-live"}`}>
          {note.text}
        </p>
      )}
      {browserPrint && (
        <PrintOnly>
          <PrintTicket payload={payload} />
        </PrintOnly>
      )}
    </section>
  );
}
