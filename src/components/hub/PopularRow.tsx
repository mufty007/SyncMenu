import { Plus, UtensilsCrossed } from "lucide-react";
import { textOn } from "../../lib/color";
import { formatPrice } from "../../lib/format";
import { hasOptions } from "../../lib/options";
import type { MenuItem } from "../../lib/types";

/** Items the owner marked as popular. Only tappable when guests can order. */
export default function PopularRow({ items, title, accent, currency, dark = false, onAdd }: {
  items: MenuItem[];
  title: string;
  accent: string;
  currency: string;
  dark?: boolean;
  onAdd?: (item: MenuItem) => void;
}) {
  // One card on its own looks like a mistake. It still has its label in the menu below.
  if (items.length < 2) return null;
  const photos = items.some((i) => i.image_url);
  return (
    <section className="pb-6">
      <h2 className="px-5 text-xl font-medium tracking-[-0.03em]">{title}</h2>
      <ul className="scrollbar-none mt-3 flex snap-x scroll-px-5 gap-3 overflow-x-auto px-5 pb-1">
        {items.map((item) => {
          const body = (
            <>
              {photos && (
                <span className="relative block">
                  {item.image_url ? (
                    <img src={item.image_url} alt="" loading="lazy" className="aspect-[4/3] w-full rounded-2xl object-cover" />
                  ) : (
                    <span className="flex aspect-[4/3] w-full items-center justify-center rounded-2xl" style={{ background: `${accent}26` }}>
                      <UtensilsCrossed size={26} aria-hidden />
                    </span>
                  )}
                </span>
              )}
              <span className="flex items-end gap-2 px-1.5 pb-1 pt-2.5">
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 block text-sm font-medium leading-snug">{item.name}</span>
                  <span className="mt-0.5 block text-sm font-semibold tabular-nums">{formatPrice(item.price, currency)}</span>
                </span>
                {onAdd && (
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full" style={{ background: accent, color: textOn(accent) }}>
                    <Plus size={17} aria-hidden />
                  </span>
                )}
              </span>
            </>
          );
          const look = `block w-40 rounded-[1.4rem] p-2 text-left ${dark ? "bg-white/10" : "bg-white text-ink ring-1 ring-ink/[0.07]"}`;
          return (
            <li key={item.id} className="shrink-0 snap-start">
              {onAdd ? (
                <button type="button" className={`${look} transition-transform active:scale-[0.97]`} onClick={() => onAdd(item)}>
                  {body}
                  <span className="sr-only">Add to your order{hasOptions(item) ? ", choose options" : ""}</span>
                </button>
              ) : (
                <div className={look}>{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
