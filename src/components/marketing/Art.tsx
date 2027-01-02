import { useState } from "react";
import { Check, MapPin, Nfc, RefreshCw } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { DemoBoard } from "../DemoBoard";

const shadow = "shadow-[0_24px_48px_-28px_rgba(90,35,10,0.65)]";

/** The loyalty card on a phone, next to the sticker guests tap. */
export function LoyaltyArt() {
  return (
    <div aria-hidden className="relative mx-auto flex w-full max-w-md items-end justify-end pt-6">
      <div className="absolute left-0 top-0 z-10 flex size-[6.5rem] sm:bottom-6 sm:top-auto -rotate-12 flex-col items-center justify-center rounded-full bg-ink text-center text-white shadow-[0_22px_40px_-16px_rgba(31,41,51,0.8),inset_0_0_0_5px_rgba(255,255,255,0.14)] sm:size-36">
        <Nfc size={30} />
        <p className="mt-1.5 text-xs font-semibold leading-tight">Tap for<br />your card</p>
      </div>
      <div className="-mb-8 w-64 rounded-t-[2.4rem] bg-[#11171c] p-[7px] pb-0 sm:-mb-10 sm:w-72">
        <div className="overflow-hidden rounded-t-[2rem] bg-white">
          <img src="/demo/pastor.webp" alt="" className="h-24 w-full object-cover" />
          <div className="p-5 pb-9">
            <p className="text-lg font-semibold tracking-[-0.03em]">Lupe's Tacos</p>
            <div className="mt-3 grid grid-cols-5 gap-2">
              {Array.from({ length: 10 }, (_, i) => (
                <span key={i} className={`flex aspect-square items-center justify-center rounded-full ${i < 7 ? "bg-brand text-ink" : "border-2 border-dashed border-ink/20"}`}>
                  {i < 7 && <Check size={15} strokeWidth={3} />}
                </span>
              ))}
            </div>
            <p className="mt-4 text-sm font-semibold">3 more for a free taco</p>
          </div>
        </div>
      </div>
    </div>
  );
}

/** A few blocks of a town, with the cart's pin on the corner. */
export function MapArt() {
  return (
    <div aria-hidden className="relative -mx-7 -mb-7 h-60 overflow-hidden sm:-mx-8 sm:-mb-8">
      <svg viewBox="0 0 360 240" preserveAspectRatio="xMidYMid slice" className="size-full">
        <rect width="360" height="240" fill="#eceff1" />
        <path d="M-10 190 C70 150 120 250 210 210 S330 170 380 200 V260 H-10Z" fill="#bfdcea" />
        <rect x="222" y="18" width="96" height="62" rx="10" fill="#cfe6cf" />
        <g stroke="#fff" strokeLinecap="round" fill="none">
          <path d="M-10 62 L380 24" strokeWidth="13" />
          <path d="M-10 142 L380 104" strokeWidth="18" />
          <path d="M62 -10 L100 250" strokeWidth="11" />
          <path d="M176 -10 L206 250" strokeWidth="18" />
          <path d="M306 -10 L330 250" strokeWidth="11" />
        </g>
        <g fill="#dde2e6">
          <rect x="18" y="82" width="44" height="34" rx="5" /><rect x="104" y="72" width="62" height="40" rx="5" /><rect x="222" y="106" width="0" height="0" />
          <rect x="112" y="6" width="50" height="34" rx="5" /><rect x="226" y="132" width="74" height="28" rx="5" /><rect x="116" y="150" width="62" height="30" rx="5" />
        </g>
      </svg>
      <span className="absolute left-[53%] top-[50%] flex size-12 -translate-x-1/2 -translate-y-full items-center justify-center rounded-full rounded-br-none bg-brand text-ink shadow-[0_12px_20px_-8px_rgba(31,41,51,0.6)]" style={{ rotate: "45deg" }}>
        <MapPin size={22} style={{ rotate: "-45deg" }} />
      </span>
      <div className={`absolute inset-x-5 bottom-5 rounded-2xl bg-white px-4 py-3 ${shadow}`}>
        <p className="font-semibold leading-snug tracking-[-0.02em]">5th &amp; Main, by the library</p>
        <p className="text-sm font-medium text-[#0f7a4a]">Open until 9 PM</p>
      </div>
    </div>
  );
}

/** A real switch: the photo fades when the item sells out. */
export function SoldOutArt() {
  const [on, setOn] = useState(true);
  return (
    <div className={`overflow-hidden rounded-3xl bg-white ${shadow}`}>
      <div className="relative">
        <img src="/demo/quesadilla.webp" alt="" className={`h-40 w-full object-cover transition-[filter,opacity] duration-300 ${on ? "" : "opacity-45 grayscale"}`} />
        {!on && <span className="absolute left-4 top-4 rounded-full bg-ink px-3.5 py-1.5 text-sm font-semibold text-white">Sold out</span>}
      </div>
      <div className="flex items-center justify-between gap-4 p-4">
        <div>
          <p className="font-semibold">Quesadilla</p>
          <p className="text-sm text-smoke" aria-live="polite">{on ? "6 left" : "Off every screen"}</p>
        </div>
        <button type="button" role="switch" aria-checked={on} aria-label="Quesadilla on sale" onClick={() => setOn(!on)}
          className={`relative h-8 w-14 shrink-0 rounded-full transition-colors duration-200 ${on ? "bg-[#157a4b]" : "bg-smoke/50"}`}>
          <span className={`absolute left-1 top-1 size-6 rounded-full bg-white shadow transition-transform duration-200 ${on ? "translate-x-6" : ""}`} />
        </button>
      </div>
    </div>
  );
}

export function BookingArt() {
  return (
    <div aria-hidden className="flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-white p-5 text-ink sm:ml-auto sm:w-[26rem]">
      <div>
        <p className="text-lg font-semibold tracking-[-0.02em]">Sat, June 14, 5 PM</p>
        <p className="text-sm">Riverside Park · 80 guests</p>
      </div>
      <span className="rounded-full bg-brand px-5 py-2.5 text-sm font-semibold">Accept</span>
    </div>
  );
}

/** A wall-mounted TV above the counter. */
export function TvArt() {
  return (
    <div aria-hidden className="relative flex items-end justify-center overflow-hidden bg-[radial-gradient(90%_80%_at_50%_0%,#5b4a3f_0%,#2a2522_60%,#1c1917_100%)] px-8 pb-12 pt-9 sm:px-12">
      <div className="w-full max-w-md rounded-md bg-black p-[5px] shadow-[0_30px_50px_-14px_rgba(0,0,0,0.8),0_0_70px_-10px_rgba(255,180,120,0.35)] ring-1 ring-white/15">
        <DemoBoard templateId="spotlight" />
      </div>
      <div className="absolute inset-x-0 bottom-0 h-5 bg-[#8a5a3a] shadow-[inset_0_3px_0_#a97450]" />
    </div>
  );
}

/** One edit, and everywhere it lands. */
export function CloverArt() {
  return (
    <div aria-hidden className="bg-[#e7f3ec] p-8 sm:px-10">
      <div className={`mx-auto flex max-w-sm items-center gap-3 rounded-2xl bg-white p-3 ${shadow}`}>
        <img src="/demo/quesadilla.webp" alt="" className="size-12 rounded-xl object-cover" />
        <p className="flex-1 font-semibold">Quesadilla</p>
        <p className="text-sm text-smoke line-through">$10.50</p>
        <p className="font-semibold">$11.50</p>
      </div>
      <div className="mx-auto flex h-9 w-9 items-center justify-center text-[#157a4b]"><RefreshCw size={18} /></div>
      <ul className="mx-auto grid max-w-sm grid-cols-2 gap-2 text-sm font-medium">
        {[["Clover", "#43B02A"], ["Uber Eats", "#06C167"], ["DoorDash", "#FF3008"], ["Grubhub", "#F63440"]].map(([name, color]) => (
          <li key={name} className="flex items-center gap-2 rounded-xl bg-white px-3.5 py-2.5">
            <span className="size-2.5 rounded-full" style={{ background: color }} /> {name}
            <Check size={15} strokeWidth={3} className="ml-auto text-[#157a4b]" />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One small picture for each of the three steps. */
export function StepArt({ step }: { step: number }) {
  const tile = "relative flex h-44 items-center justify-center overflow-hidden rounded-3xl sm:w-64";
  if (step === 0) {
    return (
      <div aria-hidden className={`${tile} bg-[#ffe6d6]`}>
        <div className={`w-52 rounded-2xl bg-white p-3 ${shadow}`}>
          <div className="flex items-center gap-3">
            <img src="/demo/pastor.webp" alt="" className="size-14 rounded-xl object-cover" />
            <div>
              <p className="text-sm font-semibold">Al pastor taco</p>
              <p className="text-xs text-smoke">Onion, cilantro, lime</p>
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between rounded-xl border-2 border-brand px-3 py-1.5 text-sm font-semibold">
            <span>$ 4.25<span className="ml-0.5 inline-block h-4 w-0.5 translate-y-0.5 bg-brand" /></span>
            <span className="text-xs font-medium text-smoke">Price</span>
          </div>
        </div>
      </div>
    );
  }
  if (step === 1) {
    return (
      <div aria-hidden className={`${tile} bg-[#dcebe2]`}>
        <img src="/demo/night-tacos.webp" alt="" className="absolute inset-0 size-full object-cover object-bottom opacity-90" />
        <div className="relative -rotate-3 rounded-xl bg-white p-3 pb-2 text-center shadow-[0_18px_30px_-10px_rgba(0,0,0,0.7)]">
          <QRCodeSVG value="https://www.syncmenuapp.com" size={84} />
          <p className="mt-1.5 text-xs font-semibold">Scan to order</p>
        </div>
      </div>
    );
  }
  return (
    <div aria-hidden className={`${tile} bg-[#e4e8ec]`}>
      <div className={`w-48 overflow-hidden rounded-2xl bg-white text-sm ${shadow}`}>
        <p className="flex justify-between bg-brand px-3 py-2 font-semibold"><span>#48 Maya</span><span>New</span></p>
        <p className="px-3 pt-2.5 font-semibold">2× Al pastor taco</p>
        <p className="px-3 text-xs text-smoke">No onion, extra lime</p>
        <p className="m-3 rounded-full bg-[#157a4b] py-2 text-center text-xs font-semibold text-white">Mark ready</p>
      </div>
    </div>
  );
}

const TILES = [
  ["pastor", "Al pastor", "$4.25"], ["quesadilla", "Quesadilla", "$11.50"], ["elote", "Elote", "$5.00"],
  ["cheeseburger", "Torta burger", "$9.75"], ["shake", "Chocolate shake", "$6.00"], ["slider", "Slaw slider", "$7.50"],
] as const;

/** The counter app on a tablet. */
export function CounterArt() {
  return (
    <div aria-hidden className="rounded-[1.8rem] bg-[#11171c] p-3 shadow-[0_50px_80px_-44px_rgba(31,41,51,0.8)]">
      <div className="grid grid-cols-[1fr_10.5rem] overflow-hidden rounded-[1.2rem] bg-[#eceef1] sm:grid-cols-[1fr_15rem]">
        <ul className="grid grid-cols-2 gap-2 p-2.5 sm:grid-cols-3 sm:gap-3 sm:p-4">
          {TILES.map(([img, name, price]) => (
            <li key={img} className="overflow-hidden rounded-xl bg-white">
              <img src={`/demo/${img}.webp`} alt="" loading="lazy" className="aspect-[5/4] w-full object-cover" />
              <p className="truncate px-2.5 pt-2 text-xs font-semibold sm:text-sm">{name}</p>
              <p className="px-2.5 pb-2 text-xs tabular-nums text-smoke sm:text-sm">{price}</p>
            </li>
          ))}
        </ul>
        <div className="flex flex-col bg-white p-3.5 text-xs sm:p-5 sm:text-sm">
          <p className="text-base font-semibold tracking-[-0.02em]">Table 4</p>
          <ul className="mt-3 space-y-2.5">
            {[["2× Al pastor", "$8.50"], ["1× Quesadilla", "$11.50"], ["1× Shake", "$6.00"]].map(([a, b]) => (
              <li key={a} className="flex justify-between gap-2"><span className="font-medium">{a}</span><span className="tabular-nums text-smoke">{b}</span></li>
            ))}
          </ul>
          <p className="mt-auto flex items-baseline justify-between border-t border-mist pt-3 font-semibold">Total <span className="text-lg tabular-nums sm:text-xl">$26.00</span></p>
          <p className="mt-3 rounded-full bg-brand py-2.5 text-center font-semibold">Pay</p>
          <p className="mt-2 rounded-full bg-mist/70 py-2.5 text-center font-semibold">Split</p>
        </div>
      </div>
    </div>
  );
}
