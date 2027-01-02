import { useState } from "react";
import { Check, MapPin, Plus } from "lucide-react";
import { formatPrice } from "../../lib/format";
import { Phone } from "../hub/PagePreview";

const ITEMS = [
  { id: "pastor", name: "Al pastor taco", short: "Al pastor", note: "Onion, cilantro, lime", price: 4.25 },
  { id: "quesadilla", name: "Quesadilla", short: "Quesadilla", note: "With pico de gallo", price: 11.5 },
  { id: "elote", name: "Elote", short: "Elote", note: "Cotija, lime, chile", price: 5 },
];
const WAITING = [
  { n: 47, who: "Ana", lines: ["1× Quesadilla", "2× Elote"], left: "Cooking" },
  { n: 46, who: "Dre", lines: ["3× Al pastor taco"], left: "Ready" },
];

type Cart = Record<string, number>;
const START: Cart = { pastor: 2 };
const usd = (n: number) => formatPrice(n, "USD");

/** A guest's phone in front of the cart's ticket screen. Ordering on one shows up on the other. */
export default function OrderDemo() {
  const [cart, setCart] = useState<Cart>(START);
  const [sent, setSent] = useState<Cart | null>(null);
  const total = ITEMS.reduce((n, i) => n + i.price * (cart[i.id] ?? 0), 0);

  return (
    <div className="relative mx-auto w-full max-w-[34rem]">
      <Phone className="relative z-10 w-[16.5rem] sm:w-[17.5rem]">
        <div className="relative h-36">
          <img src="/demo/tacos.webp" alt="" className="size-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent" />
          <div className="absolute inset-x-4 bottom-3 text-white">
            <p className="text-xl font-semibold leading-tight tracking-[-0.03em]">Lupe's Tacos</p>
            <p className="mt-1 flex items-center gap-1 text-xs font-medium">
              <MapPin size={13} aria-hidden /> 5th &amp; Main · Open until 9 PM
            </p>
          </div>
        </div>
        <ul className="divide-y divide-mist px-3.5">
          {ITEMS.map((item) => (
            <li key={item.id} className="flex items-center gap-3 py-2.5">
              <img src={`/demo/${item.id}.webp`} alt="" className="size-14 rounded-xl object-cover" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold leading-tight">{item.name}</p>
                <p className="truncate text-xs text-smoke">{item.note}</p>
                <p className="mt-0.5 text-sm font-medium tabular-nums">{usd(item.price)}</p>
              </div>
              <button
                type="button"
                aria-label={`Add ${item.name}`}
                onClick={() => {
                  const from = sent ? {} : cart;
                  setSent(null);
                  setCart({ ...from, [item.id]: Math.min(9, ((from as Cart)[item.id] ?? 0) + 1) });
                }}
                className={`flex size-11 shrink-0 items-center justify-center rounded-full text-sm font-semibold transition-[transform,background-color] active:scale-90 ${
                  cart[item.id] && !sent ? "bg-brand text-ink" : "bg-cloud text-ink hover:bg-mist"
                }`}
              >
                {cart[item.id] && !sent ? cart[item.id] : <Plus size={18} aria-hidden />}
              </button>
            </li>
          ))}
        </ul>
        <div className="p-3.5 pt-1.5">
          <button
            type="button"
            onClick={() => {
              if (sent) {
                setSent(null);
                setCart(START);
              } else setSent(cart);
            }}
            className={`flex min-h-12 w-full items-center justify-center gap-2 rounded-full text-sm font-semibold text-white transition-colors ${sent ? "bg-[#157a4b]" : "bg-ink hover:bg-black"}`}
          >
            {sent ? <><Check size={16} strokeWidth={3} aria-hidden /> Sent. Order again</> : `Send order · ${usd(total)}`}
          </button>
        </div>
      </Phone>

      {/* The kitchen tablet, propped up behind the phone */}
      <div className="relative -mt-10 ml-auto w-[88%] rounded-[1.6rem] bg-[#11171c] p-2.5 pt-10 shadow-[0_50px_80px_-40px_rgba(90,35,10,0.8)] sm:absolute sm:left-52 sm:right-0 sm:top-14 sm:mt-0 sm:w-auto sm:pt-2.5">
        <div className="h-[23rem] overflow-hidden rounded-[1.1rem] bg-[#e9ebee] p-3 pt-4 sm:h-[24.5rem] sm:pl-[4.75rem] sm:pt-3">
          <p className="flex items-baseline justify-between px-1 pb-2.5 text-sm font-semibold">
            Kitchen <span className="text-xs font-medium text-smoke tabular-nums">{WAITING.length + (sent ? 1 : 0)} orders</span>
          </p>
          <div className="space-y-2.5" aria-live="polite">
            {sent && (
              <Ticket n={48} who="Maya" state="New" tone="bg-brand text-ink" fresh lines={ITEMS.filter((i) => sent[i.id]).map((i) => `${sent[i.id]}× ${i.name}`)} />
            )}
            {WAITING.map((t) => (
              <Ticket key={t.n} n={t.n} who={t.who} state={t.left} lines={t.lines} tone={t.left === "Ready" ? "bg-[#157a4b] text-white" : "bg-[#ffc861] text-ink"} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function Ticket({ n, who, state, lines, tone, fresh = false }: { n: number; who: string; state: string; lines: string[]; tone: string; fresh?: boolean }) {
  return (
    <div className={`overflow-hidden rounded-xl bg-white text-sm shadow-[0_8px_18px_-12px_rgba(31,41,51,0.5)] ${fresh ? "anim-slide-up" : ""}`}>
      <p className={`flex justify-between px-3 py-1.5 font-semibold ${tone}`}>
        <span>#{n} {who}</span>
        <span className="text-xs leading-5">{state}</span>
      </p>
      <ul className="space-y-0.5 px-3 py-2 font-medium">
        {lines.map((l) => <li key={l}>{l}</li>)}
      </ul>
    </div>
  );
}
