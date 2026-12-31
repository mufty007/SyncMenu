import { cents, isClosed, type PosOrder } from "./api";
import { draftSubtotal, type Draft } from "./drafts";

/** What the ticket will come to once sent. The server has the final say. */
export function ticketTotals(order: PosOrder | null, draft: Draft, taxBps: number) {
  // A sent ticket is paid from the ledger, not a second tax calculation.
  if (order && draft.lines.length === 0) {
    return {
      subtotal: cents(order.subtotal),
      tax: cents(order.tax),
      tip: cents(order.tip),
      paid: cents(order.paid),
      total: cents(order.total),
      due: isClosed(order) ? 0 : cents(order.due),
    };
  }
  const subtotal = cents(order?.subtotal ?? 0) + cents(draftSubtotal(draft));
  const tax = Math.round((subtotal * taxBps) / 10_000);
  const tip = cents(order?.tip ?? 0);
  const paid = cents(order?.paid ?? 0);
  const total = subtotal + tax + tip;
  // After a refund a finished order still owes nothing.
  const due = order && isClosed(order) ? 0 : Math.max(total - paid, 0);
  return { subtotal, tax, tip, paid, total, due };
}
