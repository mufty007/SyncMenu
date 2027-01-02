import { useState } from "react";
import { Check, Clock, MapPin, Plus } from "lucide-react";
import { formatPrice } from "../../lib/format";

const ITEMS = [
  { id: "pastor", name: "Al pastor taco", note: "Pineapple, onion, cilantro", price: 4.25 },
  { id: "birria", name: "Birria quesadilla", note: "With a cup of consommé", price: 11.5 },
  { id: "elote", name: "Elote", note: "Cotija, lime, chile", price: 5 },
];

type Cart = Record<string, number>;
const START: Cart = { pastor: 2 };
const usd = (n: number) => formatPrice(n, "USD");

/** A guest's phone beside the cart's ticket screen. Ordering on one shows up on the other. */
export default function OrderDemo() {
  const [cart, setCart] = useState<Cart>(START);
  const [sent, setSent] = useState<Cart | null>(null);
  const lines = ITEMS.filter((i) => cart[i.id]);
  const total = lines.reduce((n, i) => n + i.price * cart[i.id], 0);

  return (
    <div className="relative mx-auto w-full max-w-[31rem] pb-32 sm:pb-16">
      <div className="w-[16.5rem] rounded-[2.5rem] bg-ink p-2 shadow-[0_40px_80px_-30px_rgba(120,45,10,0.6)] sm:w-[18.5rem]">
        <div className="overflow-hidden rounded-[2rem] bg-white">
          <div className="bg-brand px-5 pb-4 pt-7 text-ink">
            <p className="text-xl font-semibold tracking-[-0.03em]">Lupe's Tacos</p>
            <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium">
              <MapPin size={13} aria-hidden /> 5th &amp; Main, by the library
            </p>
            <p className="mt-1 flex items-center gap-1.5 text-xs font-medium">
              <Clock size={13} aria-hidden /> Open until 9 PM
            </p>
          </div>
          <ul className="divide-y divide-mist px-4">
            {ITEMS.map((item) => (
              <li key={item.id} className="flex items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium leading-tight">{item.name}</p>
                  <p className="mt-0.5 truncate text-xs text-smoke">{item.note}</p>
                  <p className="mt-1 text-sm font-semibold tabular-nums">{usd(item.price)}</p>
                </div>
                <button
                  type="button"
                  aria-label={`Add ${item.name}`}
                  onClick={() => {
                    setSent(null);
                    setCart((c) => ({ ...(sent ? {} : c), [item.id]: Math.min(9, ((sent ? 0 : c[item.id]) ?? 0) + 1) }));
                  }}
                  className={`flex size-11 shrink-0 items-center justify-center rounded-full text-sm font-semibold transition-[transform,background-color] active:scale-90 ${
                    cart[item.id] && !sent ? "bg-ink text-white" : "bg-cloud text-ink hover:bg-mist"
                  }`}
                >
                  {cart[item.id] && !sent ? cart[item.id] : <Plus size={18} aria-hidden />}
                </button>
              </li>
            ))}
          </ul>
          <div className="p-4 pt-2">
            <button
              type="button"
              disabled={!sent && total === 0}
              onClick={() => {
                if (sent) {
                  setSent(null);
                  setCart(START);
                } else setSent(cart);
              }}
              className={`flex min-h-12 w-full items-center justify-center gap-2 rounded-full text-sm font-semibold text-white transition-colors ${sent ? "bg-[#168a54]" : "bg-ink hover:bg-black"}`}
            >
              {sent ? (
                <>
                  <Check size={16} strokeWidth={3} aria-hidden /> Sent. Order again
                </>
              ) : (
                `Send order · ${usd(total)}`
              )}
            </button>
          </div>
        </div>
      </div>

      <div className="absolute bottom-0 right-0 w-52 sm:bottom-8 sm:w-56" aria-live="polite">
        {sent ? (
          <div className="anim-slide-up overflow-hidden rounded-2xl bg-white text-sm shadow-[0_30px_60px_-24px_rgba(120,45,10,0.6)]">
            <p className="flex justify-between bg-brand px-4 py-2.5 font-semibold text-ink">
              <span>#48 Maya</span>
              <span>New</span>
            </p>
            <ul className="space-y-1.5 px-4 py-3 font-medium">
              {ITEMS.filter((i) => sent[i.id]).map((i) => (
                <li key={i.id}>
                  <span className="tabular-nums">{sent[i.id]}×</span> {i.name}
                </li>
              ))}
            </ul>
            <p className="border-t border-mist px-4 py-2.5 text-xs font-medium text-[#0f7a4a]">On your screen, ready to cook</p>
          </div>
        ) : (
          <div className="rounded-2xl border-2 border-dashed border-ink/25 bg-white/60 px-4 py-5 text-sm font-medium text-ink/80 backdrop-blur-sm">
            Your ticket screen. Send the order and watch it land here.
          </div>
        )}
      </div>
    </div>
  );
}
