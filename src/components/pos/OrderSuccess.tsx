import { Check } from "lucide-react";
import { formatPrice } from "../../lib/format";
import { optionNames } from "../../lib/options";
import type { CartLine } from "../../lib/types";

export default function OrderSuccess({
  orderNumber,
  tableLabel,
  paymentLabel,
  lines,
  subtotal,
  tax,
  tip,
  total,
  currency,
  onDone,
  onNew,
}: {
  orderNumber: number;
  tableLabel?: string | null;
  paymentLabel: string;
  lines: CartLine[];
  subtotal: number;
  tax: number;
  tip: number;
  total: number;
  currency: string;
  onDone: () => void;
  onNew: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-xl">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-live/15 text-live">
            <Check size={28} strokeWidth={2.5} />
          </div>
          <h2 className="mt-4 text-xl font-semibold">Order successful</h2>
          <p className="mt-1 text-sm text-smoke">Ticket sent to the kitchen.</p>
        </div>

        <dl className="mt-6 space-y-2 text-sm">
          <div className="flex justify-between">
            <dt className="text-smoke">Transaction</dt>
            <dd className="font-semibold">#{orderNumber}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-smoke">Table</dt>
            <dd className="font-semibold">{tableLabel || "Counter"}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-smoke">Payment</dt>
            <dd className="font-semibold capitalize">{paymentLabel}</dd>
          </div>
        </dl>

        <div className="my-4 border-t border-dashed border-mist" />

        <p className="text-sm font-semibold">
          {lines.reduce((n, l) => n + l.qty, 0)} item
          {lines.reduce((n, l) => n + l.qty, 0) === 1 ? "" : "s"}
        </p>
        <ul className="mt-2 space-y-1.5 text-sm">
          {lines.map((line, i) => (
            <li key={`${line.menu_item_id}-${i}`} className="flex justify-between gap-3">
              <span>
                +{line.qty} {line.name}
                {line.options.length > 0 && (
                  <span className="block text-xs text-smoke">{optionNames(line.options)}</span>
                )}
                {line.instructions && (
                  <span className="block text-xs text-smoke">{line.instructions}</span>
                )}
              </span>
              <span className="tabular-nums">
                {formatPrice(line.unit_price * line.qty, currency)}
              </span>
            </li>
          ))}
        </ul>

        <div className="my-4 border-t border-dashed border-mist" />

        <dl className="space-y-1 text-sm">
          <div className="flex justify-between">
            <dt className="text-smoke">Subtotal</dt>
            <dd>{formatPrice(subtotal, currency)}</dd>
          </div>
          {tax > 0 && (
            <div className="flex justify-between">
              <dt className="text-smoke">Tax</dt>
              <dd>{formatPrice(tax, currency)}</dd>
            </div>
          )}
          {tip > 0 && (
            <div className="flex justify-between">
              <dt className="text-smoke">Tip</dt>
              <dd>{formatPrice(tip, currency)}</dd>
            </div>
          )}
          <div className="flex justify-between pt-2 text-base font-semibold">
            <dt>Total</dt>
            <dd className="tabular-nums">{formatPrice(total, currency)}</dd>
          </div>
        </dl>

        <div className="mt-6 grid grid-cols-2 gap-3">
          <button type="button" className="btn-secondary" onClick={onDone}>
            Back to floor
          </button>
          <button type="button" className="btn-primary" onClick={onNew}>
            New order
          </button>
        </div>
      </div>
    </div>
  );
}
