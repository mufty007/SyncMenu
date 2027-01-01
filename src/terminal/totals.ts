import { cents, isClosed, type PosOrder } from "./api";
import { draftSubtotal, type Draft } from "./drafts";

/** What the ticket will come to once sent. The server has the final say. */
export function ticketTotals(order: PosOrder | null, draft: Draft, taxBps: number) {
  // A sent ticket is paid from the ledger, not a second tax calculation.
  if (order && draft.lines.length === 0) {
    return {
      subtotal: cents(order.subtotal),
      discount: cents(order.discount ?? 0),
      tax: cents(order.tax),
      tip: cents(order.tip),
      paid: cents(order.paid),
      total: cents(order.total),
      due: isClosed(order) ? 0 : cents(order.due),
    };
  }
  const subtotal = cents(order?.subtotal ?? 0) + cents(draftSubtotal(draft));
  const discount = Math.min(cents(order?.discount ?? 0), subtotal);
  const tax = Math.round(((subtotal - discount) * taxBps) / 10_000);
  const tip = cents(order?.tip ?? 0);
  const paid = cents(order?.paid ?? 0);
  const total = subtotal - discount + tax + tip;
  // After a refund a finished order still owes nothing.
  const due = order && isClosed(order) ? 0 : Math.max(total - paid, 0);
  return { subtotal, discount, tax, tip, paid, total, due };
}
