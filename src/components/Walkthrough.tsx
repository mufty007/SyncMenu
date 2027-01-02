import { useEffect, useState } from "react";

interface TourStep {
  target: string;
  title: string;
  body: string;
}

const TOUR_STEPS: TourStep[] = [
  {
    target: '[data-tour="Menus"]',
    title: "Menus",
    body: "Build the menu guests see here: sections, items, prices, and photos. We already made you a starter menu.",
  },
  {
    target: '[data-tour="Public page"]',
    title: "Public page",
    body: "One QR code or NFC tag opens your live menu. Guests can order from it, and you can print the code for the cart.",
  },
  {
    target: '[data-tour="Orders"]',
    title: "Orders",
    body: "Guest tickets land here. Accept them, follow them through the kitchen, and keep the day's history.",
  },
  {
    target: '[data-tour="Loyalty"]',
    title: "Loyalty",
    body: "Turn on a punch card or points. Guests keep the card on their phone, and an NFC tap opens it.",
  },
  {
    target: '[data-tour="Point of sale"]',
    title: "Point of sale",
    body: "Connect Stripe, pair a phone or tablet for the POS app, and give staff their PINs.",
  },
  {
    target: '[data-tour="starter-menu"]',
    title: "Start here",
    body: "Open the starter menu and swap in your real items. Guests see the saved menu on the public page.",
  },
];

const CARD_W = 300;

function findTourTarget(selector: string) {
  const nodes = Array.from(document.querySelectorAll<HTMLElement>(selector));
  return (
    nodes.find((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return false;
      const style = window.getComputedStyle(el);
      if (style.visibility === "hidden" || style.display === "none") return false;
      return rect.bottom > 0 && rect.top < window.innerHeight && rect.right > 0 && rect.left < window.innerWidth;
    }) ??
    nodes[0] ??
    null
  );
}

/** Lightweight spotlight tour over the dashboard. */
export default function Walkthrough({ onClose }: { onClose: () => void }) {
  const [steps, setSteps] = useState<TourStep[]>([]);
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);

  const step = steps[index];

  useEffect(() => {
    function collect() {
      setSteps(TOUR_STEPS.filter((s) => document.querySelector(s.target)));
    }
    collect();
    const t = window.setTimeout(collect, 800);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!step) return;
    function measure() {
      const el = findTourTarget(step.target);
      if (!el) {
        setRect(null);
        return;
      }
      el.scrollIntoView({ block: "nearest" });
      setRect(el.getBoundingClientRect());
    }
    measure();
    window.addEventListener("resize", measure);
    const t = window.setTimeout(measure, 250); // after any scroll settles
    return () => {
      window.removeEventListener("resize", measure);
      window.clearTimeout(t);
    };
  }, [step]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight" && index < steps.length - 1) setIndex(index + 1);
      if (e.key === "ArrowLeft" && index > 0) setIndex(index - 1);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, steps.length, onClose]);

  if (!step || !rect) return null;

  const pad = 6;
  // place the card right of the target when there's room, otherwise below
  const spaceRight = window.innerWidth - rect.right;
  const cardLeft =
    spaceRight > CARD_W + 40
      ? rect.right + 16
      : Math.min(Math.max(16, rect.left), window.innerWidth - CARD_W - 16);
  const cardTop =
    spaceRight > CARD_W + 40
      ? Math.min(Math.max(16, rect.top - 8), window.innerHeight - 220)
      : Math.min(rect.bottom + 14, window.innerHeight - 220);

  return (
    <div className="fixed inset-0 z-[60]">
      {/* spotlight */}
      <div
        className="absolute rounded-xl transition-all duration-300 ease-out"
        style={{
          left: rect.left - pad,
          top: rect.top - pad,
          width: rect.width + pad * 2,
          height: rect.height + pad * 2,
          boxShadow: "0 0 0 9999px rgba(15,19,24,0.6)",
          border: "2px solid #FF6B2C",
        }}
      />
      {/* click-catcher so clicks don't land on the page */}
      <div className="absolute inset-0" onClick={onClose} />

      {/* tooltip card */}
      <div
        className="absolute rounded-2xl bg-white p-5 shadow-2xl transition-all duration-300 ease-out"
        style={{ left: cardLeft, top: cardTop, width: CARD_W }}
        onClick={(e) => e.stopPropagation()}
      >
        <p className="text-xs font-semibold uppercase tracking-wider text-brand">
          {index + 1} / {steps.length}
        </p>
        <h3 className="mt-1 font-semibold">{step.title}</h3>
        <p className="mt-1.5 text-sm leading-relaxed text-smoke">{step.body}</p>
        <div className="mt-4 flex items-center justify-between">
          <button className="btn-ghost px-2 py-1.5 text-xs" onClick={onClose}>
            Skip tour
          </button>
          <div className="flex gap-2">
            {index > 0 && (
              <button
                className="btn-secondary px-3 py-1.5 text-xs"
                onClick={() => setIndex(index - 1)}
              >
                Back
              </button>
            )}
            {index < steps.length - 1 ? (
              <button
                className="btn-primary px-4 py-1.5 text-xs"
                onClick={() => setIndex(index + 1)}
              >
                Next
              </button>
            ) : (
              <button className="btn-primary px-4 py-1.5 text-xs" onClick={onClose}>
                Finish
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
