import { useState } from "react";
import { formatPrice } from "../../lib/format";

const usd = (n: number) => formatPrice(n, "USD");
const cents = (n: number) => Math.round(n * 100) / 100;

/** What lands in the owner's Stripe account from one guest card order. */
export default function FeeCalculator({ orderCents, tipCents }: { orderCents: number; tipCents: number }) {
  const [order, setOrder] = useState(18);
  const [tipOn, setTipOn] = useState(true);
  const tip = tipOn ? cents(order * 0.15) : 0;
  const paid = cents(order + tip);
  const stripe = cents(paid * 0.029 + 0.3);
  const ours = (orderCents + (tip > 0 ? tipCents : 0)) / 100;
  const rows: [string, string][] = [
    ["Guest pays", usd(paid)],
    ["Stripe's card fee", `−${usd(stripe)}`],
    ["SyncMenu", `−${usd(ours)}`],
  ];

  return (
    <div className="rounded-[2rem] bg-white p-6 shadow-[0_30px_60px_-40px_rgba(120,45,10,0.5)] sm:p-8">
      <label className="flex items-baseline justify-between gap-4 font-medium" htmlFor="fee-order">
        One order
        <span className="text-2xl tracking-[-0.03em] tabular-nums">{usd(order)}</span>
      </label>
      <input
        id="fee-order"
        type="range"
        min={5}
        max={80}
        value={order}
        onChange={(e) => setOrder(Number(e.target.value))}
        className="mt-3 h-11 w-full cursor-pointer accent-brand"
      />
      <label className="flex min-h-11 w-fit cursor-pointer items-center gap-3 text-sm font-medium">
        <input type="checkbox" className="size-5 accent-brand" checked={tipOn} onChange={(e) => setTipOn(e.target.checked)} />
        Guest adds a 15% tip
      </label>
      <dl className="mt-4 divide-y divide-mist border-t border-mist">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between py-3 text-sm">
            <dt className="text-smoke">{k}</dt>
            <dd className="font-medium tabular-nums">{v}</dd>
          </div>
        ))}
        <div className="flex items-baseline justify-between pt-4">
          <dt className="font-medium">You keep</dt>
          <dd className="text-3xl font-medium tracking-[-0.04em] tabular-nums">{usd(cents(paid - stripe - ours))}</dd>
        </div>
      </dl>
      <p className="mt-4 text-xs leading-relaxed text-smoke">
        Uses Stripe's standard US online rate of 2.9% + 30¢. Your Stripe account may have a different rate. Before tax.
      </p>
    </div>
  );
}
