import { useRef, useState } from "react";
import { formatPrice } from "../lib/format";
import { completeRefund, PAYMENT_LABEL, type Payment } from "../lib/payments";
import { cents, newId } from "../terminal/api";

const HOW: Record<Payment["method"], string> = {
  cash: "Hand the cash back, then record it here.",
  external: "Refund it on your card machine first, then record it here.",
  clover: "Refund it on your Clover device first, then record it here.",
  card: "It goes back to the guest's card. Their bank can take a few days to show it.",
};

/** An order's payments and refunds, on the terminal and in the dashboard. */
export default function PaymentsPanel({
  payments,
  currency,
  canRefund,
  disabled = false,
  onRefund,
  onChanged,
}: {
  payments: Payment[];
  currency: string;
  canRefund: boolean;
  disabled?: boolean;
  /** Approves the refund on the server. Throws if it is refused. */
  onRefund: (paymentId: string, clientId: string, amount: number) => Promise<{ refund_id: string; status: string }>;
  /** Reload the order. Also called after a failure, since the refund may have been saved. */
  onChanged: () => Promise<unknown> | void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null);
  const attempt = useRef(newId());
  const money = (n: number) => formatPrice(Number(n), currency);

  async function run(step: () => Promise<{ status: string; error?: string }>) {
    setBusy(true);
    setNote(null);
    try {
      const r = await step();
      if (r.status === "failed") setNote({ text: r.error ?? "The refund failed. No money was returned.", bad: true });
      else {
        setNote({ text: r.status === "pending" ? "Stripe is processing the refund." : "Refund done.", bad: false });
        setOpen(null);
      }
    } catch (e) {
      setNote({ text: e instanceof Error ? e.message : "Something went wrong", bad: true });
    } finally {
      await onChanged();
      setBusy(false);
    }
  }

  const refund = (p: Payment) =>
    run(async () => {
      const r = await onRefund(p.id, attempt.current, cents(Number(amount)) / 100);
      attempt.current = newId();
      return p.method === "card" && r.status === "pending" ? completeRefund(r.refund_id) : r;
    });

  if (payments.length === 0) return null;
  const off = busy || disabled;
  return (
    <section aria-label="Payments">
      <ul className="space-y-3 text-sm">
        {payments.map((p) => (
          <li key={p.id}>
            <div className="flex min-h-10 items-center justify-between gap-3">
              <span className="font-medium">
                {PAYMENT_LABEL[p.method]} <span className="tabular-nums">{money(p.amount)}</span>
              </span>
              {canRefund && Number(p.refundable) > 0 && open !== p.id && (
                <button
                  type="button"
                  className="btn-ghost min-h-10 px-3 underline"
                  disabled={off}
                  aria-label={`Refund ${PAYMENT_LABEL[p.method]} ${money(p.amount)}`}
                  onClick={() => {
                    setOpen(p.id);
                    setAmount(Number(p.refundable).toFixed(2));
                    attempt.current = newId();
                    setNote(null);
                  }}
                >
                  Refund
                </button>
              )}
            </div>
            {p.refunds.map((r) => (
              <div key={r.id} className="flex items-center justify-between gap-3 text-smoke">
                <span>
                  {r.status === "failed" ? "Refund failed" : r.status === "pending" ? "Refund in progress" : "Refunded"}{" "}
                  <span className="tabular-nums">{money(r.amount)}</span>
                </span>
                {r.status === "pending" && canRefund && (
                  <button type="button" className="btn-ghost min-h-10 px-3 underline" disabled={off} onClick={() => void run(() => completeRefund(r.id))}>
                    Check again
                  </button>
                )}
              </div>
            ))}
            {open === p.id && (
              <form
                className="mt-2 rounded-xl border border-mist bg-white p-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void refund(p);
                }}
              >
                <label className="block font-medium">
                  Amount to refund
                  <input
                    autoFocus
                    inputMode="decimal"
                    className="input mt-1.5 min-h-12 tabular-nums"
                    value={amount}
                    onChange={(e) => {
                      const v = e.target.value.replace(",", ".");
                      if (!/^\d{0,6}(\.\d{0,2})?$/.test(v)) return;
                      setAmount(v);
                      attempt.current = newId();
                    }}
                  />
                </label>
                <p className="mt-2 text-smoke">{HOW[p.method]}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="submit" className="btn-primary min-h-12" disabled={off || !(Number(amount) > 0) || cents(Number(amount)) > cents(p.refundable)}>
                    {busy ? "Refunding…" : `Refund ${money(Number(amount) || 0)}`}
                  </button>
                  <button type="button" className="btn-ghost min-h-12" disabled={busy} onClick={() => setOpen(null)}>
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </li>
        ))}
      </ul>
      {note && (
        <p role={note.bad ? "alert" : "status"} className={`mt-2 text-sm font-medium ${note.bad ? "text-alert" : "text-ink"}`}>
          {note.text}
        </p>
      )}
    </section>
  );
}
