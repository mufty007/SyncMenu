import { useEffect, useMemo, useState } from "react";
import { Check, Minus, Plus, X } from "lucide-react";
import { textOn } from "../lib/color";
import { formatPrice } from "../lib/format";
import { addCartLine, hasOptions, optionNames } from "../lib/options";
import type { GuestSubmit } from "../lib/guestCheckout";
import { defaultEarn, loyaltyProgramsOn, readLoyaltyToken, type LoyaltyEarn, type LoyaltyOffer } from "../lib/loyalty";
import type { GuestPayOptions } from "../lib/payments";
import type { CartLine, GuestPaymentMethod, MenuItem, OrderItemOption } from "../lib/types";
import ItemOptionsSheet from "./ItemOptionsSheet";
import SaveLoyaltyCard from "./loyalty/SaveLoyaltyCard";

const cartKey = (place: string) => `syncmenu.cart.${place}`;

function readCart(place: string): CartLine[] {
  try {
    const lines = JSON.parse(sessionStorage.getItem(cartKey(place)) ?? "[]");
    return Array.isArray(lines) ? lines : [];
  } catch {
    return [];
  }
}

/** Takes out what is no longer sold and updates prices that changed. */
function refreshCart(cart: CartLine[], items: MenuItem[]): CartLine[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  return cart.flatMap((line) => {
    const item = byId.get(line.menu_item_id);
    if (!item || item.available === false) return [];
    let price = Number(item.price);
    for (const o of line.options) {
      const choice = item.option_groups?.find((g) => g.id === o.group_id)?.choices.find((c) => c.id === o.choice_id);
      if (!choice) return [];
      price += Number(choice.price_delta);
    }
    return [{ ...line, name: item.name, unit_price: price }];
  });
}

/**
 * `place` is the table or restaurant this cart is for. The cart survives a
 * reload, then is checked against `items` once the menu has loaded.
 */
export function useGuestCart(place: string, items: MenuItem[] | undefined) {
  const [cart, setCart] = useState<CartLine[]>(() => readCart(place));
  const [removed, setRemoved] = useState(false);
  useEffect(() => {
    try {
      if (cart.length) sessionStorage.setItem(cartKey(place), JSON.stringify(cart));
      else sessionStorage.removeItem(cartKey(place));
    } catch {
      // Private browsing: the cart just won't survive a reload.
    }
  }, [cart, place]);
  useEffect(() => {
    if (!items || cart.length === 0) return;
    const next = refreshCart(cart, items);
    if (JSON.stringify(next) === JSON.stringify(cart)) return;
    if (next.length < cart.length) setRemoved(true);
    setCart(next);
  }, [items, cart]);

  /** The order is placed, so a reload must not offer to send it again. */
  function forget() {
    try {
      sessionStorage.removeItem(cartKey(place));
    } catch {
      // Nothing was stored.
    }
  }
  const [open, setOpen] = useState(false);

  /** The item whose options are being chosen. */
  const [choosing, setChoosing] = useState<MenuItem | null>(null);

  function addItem(item: MenuItem) {
    if (hasOptions(item)) {
      setChoosing(item);
      return;
    }
    setCart((prev) => addCartLine(prev, item));
  }

  function addChosen(options: OrderItemOption[], qty: number, instructions: string) {
    if (!choosing) return;
    const item = choosing;
    setCart((prev) => addCartLine(prev, item, options, qty, instructions));
    setChoosing(null);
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
    setRemoved(false);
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
    forget,
    removed,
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
  subtotal,
  currency,
  accent,
  dark = false,
  onClick,
}: {
  count: number;
  subtotal: number;
  currency: string;
  accent: string;
  dark?: boolean;
  onClick: () => void;
}) {
  if (count <= 0) return null;
  return (
    <div className={`pointer-events-none fixed inset-x-0 bottom-0 z-30 mx-auto max-w-lg bg-gradient-to-t ${dark ? "from-[#141b21] via-[#141b21]/90" : "from-white via-white/90"} to-transparent px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-8`}>
      <button
        type="button"
        onClick={onClick}
        className="anim-fade pointer-events-auto flex min-h-14 w-full items-center gap-3 rounded-full pl-3 pr-6 text-base font-semibold shadow-[0_16px_32px_-12px_rgba(31,41,51,0.5)] transition-transform active:scale-[0.98]"
        style={{ background: accent, color: textOn(accent) }}
      >
        <span>View order</span>
        <span className="-order-1 flex h-8 min-w-8 items-center justify-center rounded-full bg-white px-2 text-sm text-ink tabular-nums" aria-live="polite">
          {count}
        </span>
        <span className="ml-auto tabular-nums">{formatPrice(subtotal, currency)}</span>
      </button>
    </div>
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
  removed,
  loyalty,
  restaurantId,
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
  removed: boolean;
  loyalty?: LoyaltyOffer | null;
  restaurantId?: string;
  onSubmit: (opts: GuestSubmit) => Promise<void>;
}) {
  const [guestLabel, setGuestLabel] = useState("");
  const [notes, setNotes] = useState("");
  const [tipPct, setTipPct] = useState<number | null>(null);
  const [customTip, setCustomTip] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [choice, setChoice] = useState<GuestPaymentMethod>("cash");
  const programs = loyaltyProgramsOn(loyalty);
  const hasCard = Boolean(loyalty?.enabled && restaurantId && readLoyaltyToken(restaurantId));
  const [earn, setEarn] = useState<LoyaltyEarn>(defaultEarn(loyalty));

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
      await onSubmit({ guestLabel, notes, tip, payment, loyaltyEarn: hasCard ? earn : undefined });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not submit order");
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-ink/50 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Your order"
        onClick={(e) => e.stopPropagation()}
        className="anim-slide-up max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-[2rem] bg-white px-5 shadow-xl sm:rounded-[2rem]"
      >
        <div className="sticky top-0 z-10 -mx-5 flex items-center justify-between bg-white py-3 pl-5 pr-3">
          <h2 className="text-2xl font-medium tracking-[-0.03em]">Your order</h2>
          <button type="button" className="icon-btn h-11 w-11" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {removed && (
          <p role="status" className="mb-2 rounded-2xl bg-amber/15 px-4 py-2.5 text-sm font-medium">
            Something you picked just sold out, so we took it off your order.
          </p>
        )}
        <ul className="divide-y divide-mist">
          {cart.map((line, index) => (
            <li key={`${line.menu_item_id}-${index}`} className="py-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium">{line.name}</p>
                  {line.options.length > 0 && <p className="mt-0.5 text-sm text-smoke">{optionNames(line.options)}</p>}
                </div>
                <p className="shrink-0 font-semibold tabular-nums">{formatPrice(line.unit_price * line.qty, currency)}</p>
              </div>
              <div className="mt-2.5 flex items-center gap-3">
                <input
                  className="input min-h-11 min-w-0 flex-1"
                  placeholder="Add a note, like no onions"
                  aria-label={`Note for ${line.name}`}
                  value={line.instructions}
                  onChange={(e) =>
                    setCart((prev) => prev.map((l, i) => (i === index ? { ...l, instructions: e.target.value } : l)))
                  }
                />
                <div className="flex shrink-0 items-center rounded-full bg-cloud">
                  <button
                    type="button"
                    className="icon-btn h-11 w-11"
                    aria-label={line.qty === 1 ? `Remove ${line.name}` : `Fewer ${line.name}`}
                    onClick={() => updateQty(index, -1)}
                  >
                    {line.qty === 1 ? <X size={16} /> : <Minus size={16} />}
                  </button>
                  <span className="w-5 text-center font-semibold tabular-nums" aria-live="polite">
                    {line.qty}
                  </span>
                  <button type="button" className="icon-btn h-11 w-11" aria-label={`More ${line.name}`} onClick={() => updateQty(index, 1)}>
                    <Plus size={16} />
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>

        <div className="space-y-4 border-t border-mist pt-5">
          <label className="block text-sm font-medium">
            {requireGuestName ? "Your name" : "Your name (optional)"}
            <input
              className="input mt-1.5 min-h-11"
              autoComplete="given-name"
              required={requireGuestName}
              value={guestLabel}
              onChange={(e) => setGuestLabel(e.target.value)}
            />
          </label>
          <label className="block text-sm font-medium">
            Anything else we should know?
            <textarea className="input mt-1.5 min-h-18" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
          {hasCard && programs.both && (
            <fieldset>
              <legend className="text-sm font-medium">This visit earns</legend>
              <div className="mt-2 flex gap-2">
                <button type="button" aria-pressed={earn === "punch"} className={`min-h-11 flex-1 rounded-full border text-sm font-medium ${earn === "punch" ? "border-ink bg-ink text-white" : "border-mist"}`} onClick={() => setEarn("punch")}>
                  Punches
                </button>
                <button type="button" aria-pressed={earn === "points"} className={`min-h-11 flex-1 rounded-full border text-sm font-medium ${earn === "points" ? "border-ink bg-ink text-white" : "border-mist"}`} onClick={() => setEarn("points")}>
                  Points
                </button>
              </div>
            </fieldset>
          )}
        </div>

        {tipPrompts.length > 0 && (
          <div className="mt-5">
            <p className="text-sm font-medium">Add a tip</p>
            <div className="mt-2 flex gap-2">
              {tipPrompts.map((pct) => (
                <button
                  key={pct}
                  type="button"
                  aria-pressed={tipPct === pct}
                  className={`min-h-11 flex-1 rounded-full border text-sm font-medium transition-colors ${
                    tipPct === pct ? "border-ink bg-ink text-white" : "border-mist"
                  }`}
                  onClick={() => {
                    setTipPct(tipPct === pct ? null : pct);
                    setCustomTip("");
                  }}
                >
                  {pct}%
                </button>
              ))}
              <input
                className="input min-h-11 w-24 rounded-full text-center"
                inputMode="decimal"
                aria-label="Other tip amount"
                placeholder="Other"
                value={customTip}
                onChange={(e) => {
                  setCustomTip(e.target.value);
                  setTipPct(null);
                }}
              />
            </div>
          </div>
        )}

        <div className="mt-6 space-y-1.5 rounded-3xl bg-cloud p-4 text-sm tabular-nums">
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
          <div className="flex justify-between pt-1 text-lg font-semibold">
            <span>Total</span>
            <span>{formatPrice(total, currency)}</span>
          </div>
        </div>

        <div className="sticky bottom-0 -mx-5 mt-4 flex flex-col gap-2 border-t border-mist bg-white px-5 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3">
          {error && (
            <p role="alert" className="rounded-2xl bg-alert/10 px-4 py-2.5 text-sm font-medium text-alert">
              {error}
            </p>
          )}
          {pay.card && total > 0 && (
            <button
              className="btn-primary min-h-13 w-full text-base"
              style={{ background: accent, borderColor: accent, color: textOn(accent) }}
              disabled={submitting || cart.length === 0}
              onClick={() => void submit("card")}
            >
              {submitting && choice === "card" ? "Opening payment…" : `Pay now ${formatPrice(total, currency)}`}
            </button>
          )}
          {pay.card && pay.counter && total > 0 ? (
            <button
              className="btn-secondary min-h-13 w-full text-base"
              disabled={submitting || cart.length === 0}
              onClick={() => void submit("cash")}
            >
              {submitting && choice === "cash" ? "Sending…" : "Pay at the counter"}
            </button>
          ) : (
            (!pay.card || total <= 0) && (
              <>
                <button
                  className="btn-primary min-h-13 w-full text-base"
                  style={{ background: accent, borderColor: accent, color: textOn(accent) }}
                  disabled={submitting || cart.length === 0}
                  onClick={() => void submit("cash")}
                >
                  {submitting ? "Sending…" : "Place order"}
                </button>
                {total > 0 && <p className="text-center text-sm text-smoke">You pay at the counter.</p>}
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
  restaurantId,
  loyalty,
}: {
  order: { id: string; number: number; status: string };
  tableLabel?: string | null;
  accent: string;
  onMore: () => void;
  restaurantId?: string;
  loyalty?: LoyaltyOffer | null;
}) {
  const waiting = order.status === "awaiting_acceptance";
  return (
    <div
      className="flex min-h-dvh flex-col items-center justify-center p-8 text-center"
      style={{ background: `linear-gradient(180deg, ${accent}33, #fff 60%)` }}
    >
      <div className="flex size-20 items-center justify-center rounded-full bg-live text-white">
        <Check size={36} strokeWidth={3} aria-hidden />
      </div>
      <h1 className="page-title mt-6">Order #{order.number} sent</h1>
      <p className="mt-2 max-w-sm text-smoke">
        {waiting
          ? "Staff will check it, then the kitchen starts."
          : tableLabel
            ? `We'll bring it to table ${tableLabel}.`
            : "The kitchen has your order."}{" "}
        Pay at the counter.
      </p>
      <a href={`/order-status/${order.id}`} className="btn-primary mt-8 min-h-13 w-full max-w-xs text-base" style={{ background: accent, color: textOn(accent) }}>
        Track order
      </a>
      <button type="button" className="btn-secondary mt-3 min-h-13 w-full max-w-xs text-base" onClick={onMore}>
        Order more
      </button>
      {restaurantId && (
        <div className="w-full max-w-xs">
          <SaveLoyaltyCard restaurantId={restaurantId} offer={loyalty} orderId={order.id} accent={accent} />
        </div>
      )}
    </div>
  );
}
