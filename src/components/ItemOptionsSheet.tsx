import { useEffect, useRef, useState } from "react";
import { Check, Minus, Plus, X } from "lucide-react";
import { formatPrice } from "../lib/format";
import { optionRule } from "../lib/options";
import type { MenuItem, OptionGroup, OrderItemOption } from "../lib/types";

/** Pick sizes and add-ons. Used by guests on their phone and by staff. */
export default function ItemOptionsSheet({
  item,
  currency,
  accent = "#FF6B2C",
  onAdd,
  onClose,
}: {
  item: MenuItem;
  currency: string;
  accent?: string;
  onAdd: (options: OrderItemOption[], qty: number, instructions: string) => void;
  onClose: () => void;
}) {
  const groups = item.option_groups ?? [];
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const [qty, setQty] = useState(1);
  const [instructions, setInstructions] = useState("");
  const [showMissing, setShowMissing] = useState(false);
  const groupRefs = useRef<Record<string, HTMLFieldSetElement | null>>({});
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const count = (g: OptionGroup) => (picked[g.id] ?? []).length;
  const missing = groups.find((g) => count(g) < g.min_choices);

  const options: OrderItemOption[] = groups.flatMap((g) =>
    g.choices
      .filter((c) => (picked[g.id] ?? []).includes(c.id))
      .map((c) => ({
        group_id: g.id,
        choice_id: c.id,
        group: g.name,
        name: c.name,
        price: Number(c.price_delta),
      }))
  );
  const unit = Number(item.price) + options.reduce((n, o) => n + o.price, 0);

  function toggle(g: OptionGroup, choiceId: string) {
    setPicked((prev) => {
      const current = prev[g.id] ?? [];
      let next: string[];
      if (current.includes(choiceId)) {
        // A required single choice behaves like a radio button.
        if (g.max_choices === 1 && g.min_choices === 1) return prev;
        next = current.filter((id) => id !== choiceId);
      } else if (g.max_choices === 1) {
        next = [choiceId];
      } else if (g.max_choices != null && current.length >= g.max_choices) {
        return prev;
      } else {
        next = [...current, choiceId];
      }
      return { ...prev, [g.id]: next };
    });
  }

  function add() {
    if (missing) {
      setShowMissing(true);
      groupRefs.current[missing.id]?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    onAdd(options, qty, instructions.trim());
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Options for ${item.name}`}
        className="flex max-h-[92dvh] w-full max-w-md flex-col anim-slide-up rounded-t-[2rem] bg-white shadow-xl sm:rounded-[2rem]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-mist px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-2xl font-medium tracking-[-0.03em]">{item.name}</h2>
            {item.description && <p className="mt-0.5 text-sm text-smoke">{item.description}</p>}
          </div>
          <button
            ref={closeRef}
            type="button"
            className="btn-ghost -my-2 -mr-2 h-11 w-11 shrink-0 px-0"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-4">
          {groups.map((g) => {
            const single = g.max_choices === 1;
            const full = !single && g.max_choices != null && count(g) >= g.max_choices;
            const isMissing = showMissing && count(g) < g.min_choices;
            return (
              <fieldset
                key={g.id}
                ref={(el) => {
                  groupRefs.current[g.id] = el;
                }}
              >
                <legend className="flex w-full items-baseline justify-between gap-3">
                  <span className="font-semibold">{g.name}</span>
                  <span className={`text-xs ${isMissing ? "font-semibold text-alert" : "text-smoke"}`}>
                    {optionRule(g)}
                  </span>
                </legend>
                <div className="mt-2 space-y-2">
                  {g.choices.map((c) => {
                    const active = (picked[g.id] ?? []).includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        role={single ? "radio" : "checkbox"}
                        aria-checked={active}
                        disabled={full && !active}
                        onClick={() => toggle(g, c.id)}
                        className="flex min-h-13 w-full items-center gap-3 rounded-2xl border border-mist px-4 text-left text-sm transition-colors disabled:opacity-45"
                        style={
                          active
                            ? { borderColor: accent, background: `${accent}14` }
                            : undefined
                        }
                      >
                        <span
                          className={`flex h-5 w-5 shrink-0 items-center justify-center border-2 border-smoke/40 text-white ${
                            single ? "rounded-full" : "rounded-md"
                          }`}
                          style={active ? { background: accent, borderColor: accent } : undefined}
                        >
                          {active && <Check size={12} strokeWidth={3.5} />}
                        </span>
                        <span className="flex-1 font-medium">{c.name}</span>
                        {Number(c.price_delta) > 0 && (
                          <span className="tabular-nums text-smoke">
                            +{formatPrice(Number(c.price_delta), currency)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            );
          })}
          <label className="block text-sm font-medium">
            Special instructions
            <input
              className="input mt-1.5"
              placeholder="No onions…"
              maxLength={300}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
            />
          </label>
        </div>

        <div className="flex items-center gap-3 border-t border-mist px-5 py-4">
          <div className="flex items-center rounded-full bg-cloud">
            <button
              type="button"
              className="btn-ghost h-12 w-11 px-0"
              onClick={() => setQty((n) => Math.max(1, n - 1))}
              disabled={qty <= 1}
              aria-label="Fewer"
            >
              <Minus size={16} />
            </button>
            <span className="w-7 text-center font-semibold tabular-nums" aria-live="polite">
              {qty}
            </span>
            <button
              type="button"
              className="btn-ghost h-12 w-11 px-0"
              onClick={() => setQty((n) => Math.min(99, n + 1))}
              aria-label="More"
            >
              <Plus size={16} />
            </button>
          </div>
          <button
            type="button"
            className="btn-primary min-h-13 flex-1 text-base"
            style={{ background: accent, borderColor: accent, opacity: missing ? 0.6 : 1 }}
            onClick={add}
          >
            {missing ? `Choose ${missing.name}` : `Add · ${formatPrice(unit * qty, currency)}`}
          </button>
        </div>
      </div>
    </div>
  );
}
