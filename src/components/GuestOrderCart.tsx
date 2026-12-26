import { useMemo, useState } from "react";
import { Minus, Plus, ShoppingBag, X } from "lucide-react";
import { formatPrice } from "../lib/format";
import { addCartLine, hasOptions, optionNames } from "../lib/options";
import type { GuestSubmit } from "../lib/guestCheckout";
import type { GuestPayOptions } from "../lib/payments";
import type { CartLine, GuestPaymentMethod, MenuItem, OrderItemOption } from "../lib/types";
import ItemOptionsSheet from "./ItemOptionsSheet";

export function useGuestCart() {
  const [cart, setCart] = useState<CartLine[]>([]);
  const [open, setOpen] = useState(false);

  /** The item whose options are being chosen. */
  const [choosing, setChoosing] = useState<MenuItem | null>(null);

  function addItem(item: MenuItem) {
    if (hasOptions(item)) {
      setChoosing(item);
      return;
    }
    setCart((prev) => addCartLine(prev, item));
    setOpen(true);
  }

  function addChosen(options: OrderItemOption[], qty: number, instructions: string) {
    if (!choosing) return;
    const item = choosing;
    setCart((prev) => addCartLine(prev, item, options, qty, instructions));
    setChoosing(null);
    setOpen(true);
  }

  function updateQty(index: number, delta: number) {
    setCart((prev) =>
      prev
        .map((l, i) => (i === index ? { ...l, qty: l.qty + delta } : l))
        .filter((l) => l.qty > 0)
    );
  }

  function clear() {
    setCart([]);
    setOpen(false);
  }

  const count = cart.reduce((n, l) => n + l.qty, 0);
  const subtotal = cart.reduce((n, l) => n + l.unit_price * l.qty, 0);

  return {
    cart,
    open,
    setOpen,
    addItem,
    choosing,
    setChoosing,
    addChosen,
    updateQty,
    clear,
    count,
    subtotal,
    setCart,
  };
}

export function GuestOptionsSheet({
  cartApi,
  currency,
  accent,
}: {
  cartApi: ReturnType<typeof useGuestCart>;
  currency: string;
  accent: string;
}) {
  if (!cartApi.choosing) return null;
  return (
    <ItemOptionsSheet
      key={cartApi.choosing.id}
      item={cartApi.choosing}
      currency={currency}
      accent={accent}
      onAdd={cartApi.addChosen}
      onClose={() => cartApi.setChoosing(null)}
    />
  );
}

export function GuestCartButton({
  count,
  accent,
  onClick,
}: {
  count: number;
  accent: string;
  onClick: () => void;
}) {
  if (count <= 0) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      className="fixed bottom-5 right-5 z-30 inline-flex items-center gap-2 rounded-full px-5 py-3 text-sm font-semibold text-white shadow-lg"
      style={{ background: accent }}
    >
      <ShoppingBag size={16} />
      View cart · {count}
    </button>
  );
}

export function GuestCartSheet({
  open,
  onClose,
  cart,
  setCart,
  updateQty,
  subtotal,
  taxRateBps,
  currency,
  accent,
  requireGuestName,
  tipPrompts,
  pay,
  submitting,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  cart: CartLine[];
  setCart: React.Dispatch<React.SetStateAction<CartLine[]>>;
  updateQty: (index: number, delta: number) => void;
  subtotal: number;
  taxRateBps: number;
  currency: string;
  accent: string;
  requireGuestName: boolean;
  tipPrompts: number[];
  pay: GuestPayOptions;
  submitting: boolean;
  onSubmit: (opts: GuestSubmit) => Promise<void>;
}) {
  const [guestLabel, setGuestLabel] = useState("");
  const [notes, setNotes] = useState("");
  const [tipPct, setTipPct] = useState<number | null>(null);
  const [customTip, setCustomTip] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [choice, setChoice] = useState<GuestPaymentMethod>("cash");

  const tax = useMemo(
    () => Math.round(subtotal * taxRateBps) / 10000,
    [subtotal, taxRateBps]
  );
  const tip = tipPct != null
    ? Math.round(subtotal * tipPct) / 100
    : Number(customTip) || 0;
  const total = subtotal + tax + tip;

  if (!open) return null;

  async function submit(payment: GuestPaymentMethod) {
    setError(null);
    setChoice(payment);
    if (requireGuestName && !guestLabel.trim()) {
      setError("Please enter your name.");
      return;
    }
    try {
      await onSubmit({ guestLabel, notes, tip, payment });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not submit order");
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4">
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 shadow-xl sm:rounded-3xl">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Your order</h2>
          <button className="btn-ghost px-2" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <ul className="mt-4 space-y-3">
          {cart.map((line, index) => (
            <li key={`${line.menu_item_id}-${index}`} className="text-sm">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{line.name}</p>
                  {line.options.length > 0 && (
                    <p className="text-xs text-smoke">{optionNames(line.options)}</p>
                  )}
                  <p style={{ color: accent }} className="font-semibold">
                    {formatPrice(line.unit_price * line.qty, currency)}
                  </p>
                  <input
                    className="input mt-1 py-1 text-xs"
                    placeholder="Instructions (no onions…)"
                    value={line.instructions}
                    onChange={(e) =>
                      setCart((prev) =>
                        prev.map((l, i) =>
                          i === index ? { ...l, instructions: e.target.value } : l
                        )
                      )
                    }
                  />
                </div>
                <div className="flex items-center gap-1">
                  <button className="btn-ghost px-1.5" onClick={() => updateQty(index, -1)}>
                    <Minus size={14} />
                  </button>
                  <span className="w-5 text-center font-semibold">{line.qty}</span>
                  <button className="btn-ghost px-1.5" onClick={() => updateQty(index, 1)}>
                    <Plus size={14} />
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>

        <div className="mt-4 space-y-2">
          <input
            className="input"
            placeholder={requireGuestName ? "Your name (required)" : "Your name (optional)"}
            value={guestLabel}
            onChange={(e) => setGuestLabel(e.target.value)}
          />
          <textarea
            className="input min-h-[72px]"
            placeholder="Order notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        {tipPrompts.length > 0 && (
          <div className="mt-3">
            <p className="text-xs font-medium text-smoke">Tip</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {tipPrompts.map((pct) => (
                <button
                  key={pct}
                  type="button"
                  className="rounded-full border px-3 py-1 text-xs font-medium"
                  style={
                    tipPct === pct
                      ? { background: accent, borderColor: accent, color: "#fff" }
                      : undefined
                  }
                  onClick={() => {
                    setTipPct(pct);
                    setCustomTip("");
                  }}
                >
                  {pct}%
                </button>
              ))}
              <input
                className="input w-24 py-1 text-xs"
                placeholder="Custom $"
                value={customTip}
                onChange={(e) => {
                  setCustomTip(e.target.value);
                  setTipPct(null);
                }}
              />
            </div>
          </div>
        )}

        <div className="mt-4 space-y-1 border-t border-mist pt-3 text-sm">
          <div className="flex justify-between">
            <span className="text-smoke">Subtotal</span>
            <span>{formatPrice(subtotal, currency)}</span>
          </div>
          {tax > 0 && (
            <div className="flex justify-between">
              <span className="text-smoke">Tax</span>
              <span>{formatPrice(tax, currency)}</span>
            </div>
          )}
          {tip > 0 && (
            <div className="flex justify-between">
              <span className="text-smoke">Tip</span>
              <span>{formatPrice(tip, currency)}</span>
            </div>
          )}
          <div className="flex justify-between font-semibold">
            <span>Total</span>
            <span>{formatPrice(total, currency)}</span>
          </div>
        </div>

        {error && <p className="mt-3 text-sm text-alert">{error}</p>}

        <div className="mt-4 flex flex-col gap-2">
          {pay.card && total > 0 && (
            <button
              className="btn-primary min-h-12 w-full"
              style={{ background: accent, borderColor: accent }}
              disabled={submitting || cart.length === 0}
              onClick={() => void submit("card")}
            >
              {submitting && choice === "card" ? "Opening payment…" : `Pay now ${formatPrice(total, currency)}`}
            </button>
          )}
          {pay.card && pay.counter && total > 0 ? (
            <button
              className="btn-secondary min-h-12 w-full"
              disabled={submitting || cart.length === 0}
              onClick={() => void submit("cash")}
            >
              {submitting && choice === "cash" ? "Sending…" : "Pay at the counter"}
            </button>
          ) : (
            (!pay.card || total <= 0) && (
              <>
                <button
                  className="btn-primary min-h-12 w-full"
                  style={{ background: accent, borderColor: accent }}
                  disabled={submitting || cart.length === 0}
                  onClick={() => void submit("cash")}
                >
                  {submitting ? "Sending…" : "Place order"}
                </button>
                {total > 0 && <p className="text-center text-xs text-smoke">You pay at the counter.</p>}
              </>
            )
          )}
        </div>
      </div>
    </div>
  );
}

/** Shown right after a guest sends an order. */
export function GuestOrderSent({
  order,
  tableLabel,
  accent,
  onMore,
}: {
  order: { id: string; number: number; status: string };
  tableLabel?: string | null;
  accent: string;
  onMore: () => void;
}) {
  const waiting = order.status === "awaiting_acceptance";
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center p-8 text-center">
      <div
        className="flex h-16 w-16 items-center justify-center rounded-full text-2xl font-bold text-white"
        style={{ background: accent }}
      >
        ✓
      </div>
      <h1 className="mt-6 text-2xl font-semibold">Order #{order.number} sent</h1>
      <p className="mt-2 max-w-sm text-smoke">
        {waiting
          ? "Staff will check it, then the kitchen starts."
          : tableLabel
            ? `We'll bring it to table ${tableLabel}.`
            : "The kitchen has your order."}{" "}
        Pay at the counter.
      </p>
      <a href={`/order-status/${order.id}`} className="btn-secondary mt-4 min-h-12">
        Track order
      </a>
      <button
        type="button"
        className="btn-primary mt-3 min-h-12"
        style={{ background: accent, borderColor: accent }}
        onClick={onMore}
      >
        Order more
      </button>
    </div>
  );
}
