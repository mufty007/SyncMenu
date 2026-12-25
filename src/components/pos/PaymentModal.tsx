import { useState } from "react";
import { Banknote, CreditCard, TabletSmartphone, X } from "lucide-react";
import { formatPrice } from "../../lib/format";
import type { PaymentMethod } from "../../lib/types";

const METHODS: {
  id: PaymentMethod;
  label: string;
  blurb: string;
  icon: typeof Banknote;
}[] = [
  {
    id: "cash",
    label: "Cash",
    blurb: "Mark paid — no card processor needed",
    icon: Banknote,
  },
  {
    id: "external",
    label: "External card terminal",
    blurb: "Collected on a separate reader",
    icon: TabletSmartphone,
  },
  {
    id: "clover",
    label: "Clover",
    blurb: "Charge on your Clover device first, then record it here",
    icon: CreditCard,
  },
];

export default function PaymentModal({
  total,
  currency,
  cloverAvailable,
  busy,
  onClose,
  onPay,
}: {
  total: number;
  currency: string;
  cloverAvailable: boolean;
  busy?: boolean;
  onClose: () => void;
  onPay: (method: PaymentMethod) => void;
}) {
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const options = METHODS.filter((m) => m.id !== "clover" || cloverAvailable);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4">
      <div className="w-full max-w-md rounded-t-3xl bg-white p-6 shadow-xl sm:rounded-3xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold">Payment method</h2>
            <p className="mt-1 text-sm text-smoke">
              Select how this check was paid. Double-check before finishing.
            </p>
          </div>
          <button type="button" className="btn-ghost px-2" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <p className="mt-4 text-2xl font-semibold tabular-nums">
          {formatPrice(total, currency)}
        </p>

        <div className="mt-4 space-y-2">
          {options.map((m) => {
            const Icon = m.icon;
            const active = method === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setMethod(m.id)}
                className={`flex w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left transition ${
                  active ? "border-brand bg-brand/5" : "border-mist hover:border-brand/30"
                }`}
              >
                <span
                  className={`flex h-5 w-5 items-center justify-center rounded-full border-2 ${
                    active ? "border-brand" : "border-mist"
                  }`}
                >
                  {active && <span className="h-2.5 w-2.5 rounded-full bg-brand" />}
                </span>
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-cloud text-brand">
                  <Icon size={18} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">{m.label}</span>
                  <span className="block text-xs text-smoke">{m.blurb}</span>
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          className="btn-primary mt-6 w-full"
          disabled={busy}
          onClick={() => onPay(method)}
        >
          {busy ? "Processing…" : "Complete payment"}
        </button>
      </div>
    </div>
  );
}
