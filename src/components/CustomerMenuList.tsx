import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, Search, X } from "lucide-react";
import { textOn } from "../lib/color";
import { formatPrice } from "../lib/format";
import { hasOptions } from "../lib/options";
import { TAG_ICONS } from "../templates/shared";
import { DIETARY_TAGS, type HubLook, type MenuItem, type MenuSection } from "../lib/types";

type SectionWithItems = MenuSection & { items: MenuItem[] };

/** Colours that change with the page look. Classic and cart share the light set. */
const LIGHT = {
  bar: "border-mist bg-white/95",
  field: "bg-cloud",
  soft: "text-smoke",
  strong: "text-ink",
  chipOn: "border-ink bg-ink text-white",
  chipOff: "border-mist text-smoke",
};
const DARK: typeof LIGHT = {
  bar: "border-white/10 bg-[#141b21]/95",
  field: "bg-white/10 text-white placeholder:text-white/60",
  soft: "text-white/70",
  strong: "text-white",
  chipOn: "border-white bg-white text-ink",
  chipOff: "border-white/25 text-white/80",
};

/**
 * Customer-facing menu list with search, dietary-tag filters, and category
 * tabs that follow the scroll. Shared by the per-menu page (/m/:id) and the hub (/r/:id).
 */
export default function CustomerMenuList({
  sections,
  accent,
  currency,
  badgeText = "Popular",
  orderable = false,
  look = "classic",
  onAddItem,
}: {
  sections: SectionWithItems[];
  accent: string;
  currency: string;
  badgeText?: string;
  orderable?: boolean;
  look?: HubLook;
  onAddItem?: (item: MenuItem) => void;
}) {
  const c = look === "bold" ? DARK : LIGHT;
  const [query, setQuery] = useState("");
  const [activeTags, setActiveTags] = useState<string[]>([]);

  const prepared = useMemo(
    () =>
      sections
        .slice()
        .sort((a, b) => a.sort_order - b.sort_order)
        .map((s) => ({
          ...s,
          items: s.items
            .filter((i) => i.available)
            .sort((a, b) => a.sort_order - b.sort_order),
        }))
        .filter((s) => s.items.length > 0),
    [sections]
  );

  // only offer tags that actually exist somewhere on this menu
  const availableTags = useMemo(() => {
    const present = new Set(prepared.flatMap((s) => s.items.flatMap((i) => i.tags ?? [])));
    return DIETARY_TAGS.filter((t) => present.has(t.id));
  }, [prepared]);

  const q = query.trim().toLowerCase();
  const filtered = prepared
    .map((s) => ({
      ...s,
      items: s.items.filter((i) => {
        const textMatch =
          !q || i.name.toLowerCase().includes(q) || i.description.toLowerCase().includes(q);
        const tagMatch = activeTags.every((t) => (i.tags ?? []).includes(t));
        return textMatch && tagMatch;
      }),
    }))
    .filter((s) => s.items.length > 0);

  function toggleTag(id: string) {
    setActiveTags((tags) => (tags.includes(id) ? tags.filter((t) => t !== id) : [...tags, id]));
  }

  const filtering = q.length > 0 || activeTags.length > 0;

  // Keep the tab for whatever is on screen marked and in view.
  const [current, setCurrent] = useState<string | null>(null);
  const tabs = useRef<HTMLElement>(null);
  const ids = filtered.map((s) => s.id).join();
  useEffect(() => {
    const onScroll = () => {
      let id = ids.split(",")[0];
      for (const s of ids.split(",")) {
        const top = document.getElementById(`sec-${s}`)?.getBoundingClientRect().top;
        if (top != null && top < 220) id = s;
      }
      setCurrent(id);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [ids]);
  useEffect(() => {
    const row = tabs.current;
    const tab = row?.querySelector<HTMLElement>("[aria-current]");
    if (row && tab) row.scrollTo({ left: tab.offsetLeft - 40, behavior: "smooth" });
  }, [current]);

  return (
    <div>
      {/* filter bar */}
      <div className={`sticky top-0 z-10 -mx-5 border-b px-5 pt-3 backdrop-blur ${c.bar} ${look === "cart" ? "rounded-t-[1.6rem]" : ""}`}>
        <div className="relative">
          <Search size={17} className={`absolute left-4 top-1/2 -translate-y-1/2 ${c.soft}`} />
          <input
            className={`input min-h-11 rounded-full border-transparent pl-11 pr-11 text-base ${c.field}`}
            placeholder="Search the menu"
            aria-label="Search the menu"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button
              type="button"
              aria-label="Clear search"
              className={`absolute right-0 top-0 flex size-11 items-center justify-center ${c.soft}`}
              onClick={() => setQuery("")}
            >
              <X size={17} />
            </button>
          )}
        </div>
        {availableTags.length > 0 && (
          <div className="scrollbar-none -mx-5 mt-2.5 flex gap-2 overflow-x-auto px-5">
            {availableTags.map((t) => {
              const active = activeTags.includes(t.id);
              const Icon = TAG_ICONS[t.id];
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleTag(t.id)}
                  className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition-colors ${
                    active ? c.chipOn : c.chipOff
                  }`}
                >
                  {Icon && <Icon size={14} strokeWidth={2.2} />}
                  {t.label}
                </button>
              );
            })}
          </div>
        )}
        {!filtering && filtered.length > 1 ? (
          <nav ref={tabs} aria-label="Categories" className="scrollbar-none relative -mx-5 mt-1 flex gap-6 overflow-x-auto px-5">
            {filtered.map((s) => {
              const on = s.id === current;
              return (
                <a
                  key={s.id}
                  href={`#sec-${s.id}`}
                  aria-current={on ? "true" : undefined}
                  className={`flex min-h-11 shrink-0 items-center border-b-2 text-sm font-medium transition-colors ${
                    on ? c.strong : `border-transparent ${c.soft}`
                  }`}
                  style={on ? { borderColor: accent } : undefined}
                >
                  {s.name}
                </a>
              );
            })}
          </nav>
        ) : (
          <div className="h-3" />
        )}
      </div>

      {/* sections */}
      <div className="space-y-8 pt-6">
        {filtered.length === 0 && (
          <p className={`py-10 text-center text-sm ${c.soft}`}>
            Nothing matches. Try another word or clear the filters.
          </p>
        )}
        {filtered.map((section) => (
          <section key={section.id} id={`sec-${section.id}`} className="scroll-mt-44">
            <h2 className={look === "bold" ? "text-3xl font-semibold tracking-[-0.045em]" : "text-xl font-medium tracking-[-0.03em]"}>{section.name}</h2>
            <ul className={look === "bold" ? "mt-4 space-y-4" : look === "cart" ? "mt-1" : "mt-1 divide-y divide-mist"}>
              {section.items.map((item) => (
                <Row key={item.id} item={item} look={look} accent={accent} currency={currency} badgeText={badgeText}
                  onAdd={orderable ? onAddItem : undefined} />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

function Row({ item, look, accent, currency, badgeText, onAdd }: {
  item: MenuItem;
  look: HubLook;
  accent: string;
  currency: string;
  badgeText: string;
  onAdd?: (item: MenuItem) => void;
}) {
  const soft = look === "bold" ? "text-white/70" : "text-smoke";
  const notes = [
    ...DIETARY_TAGS.filter((t) => (item.tags ?? []).includes(t.id)).map((t) => t.label),
    item.calories != null && `${item.calories} kcal`,
  ].filter(Boolean).join(" · ");
  const price = formatPrice(item.price, currency);
  const tap = onAdd ? () => onAdd(item) : undefined;
  const badge = item.featured && (
    <p
      className="mb-1.5 w-fit rounded-full px-2.5 py-0.5 text-xs font-medium"
      style={look === "classic" ? { background: `${accent}26` } : { background: accent, color: textOn(accent) }}
    >
      {badgeText}
    </p>
  );
  const add = (className: string) =>
    onAdd && (
      <button
        type="button"
        className={`flex size-11 shrink-0 items-center justify-center rounded-full transition-transform active:scale-90 ${className}`}
        style={look === "classic" ? undefined : { background: accent, color: textOn(accent) }}
        onClick={(e) => {
          e.stopPropagation();
          onAdd(item);
        }}
      >
        <Plus size={20} aria-hidden />
        <span className="sr-only">
          Add {item.name}
          {hasOptions(item) ? ", choose options" : ""}
        </span>
      </button>
    );

  if (look === "bold") {
    return (
      <li className={`overflow-hidden rounded-[1.75rem] bg-white/[0.07] ${tap ? "cursor-pointer" : ""}`} onClick={tap}>
        {item.image_url && <img src={item.image_url} alt="" loading="lazy" className="aspect-[16/10] w-full object-cover" />}
        <div className="flex items-end gap-4 p-5">
          <div className="min-w-0 flex-1">
            {badge}
            <h3 className="text-lg font-semibold leading-tight tracking-[-0.02em]">{item.name}</h3>
            {item.description && <p className={`mt-1.5 line-clamp-3 text-sm leading-snug ${soft}`}>{item.description}</p>}
            {notes && <p className={`mt-1.5 text-sm ${soft}`}>{notes}</p>}
            <p className="mt-2 text-lg font-semibold tabular-nums">{price}</p>
          </div>
          {add("")}
        </div>
      </li>
    );
  }

  if (look === "cart") {
    return (
      <li className={`flex items-center gap-3 py-3 ${tap ? "cursor-pointer" : ""}`} onClick={tap}>
        {item.image_url && <img src={item.image_url} alt="" loading="lazy" className="size-14 shrink-0 rounded-full object-cover" />}
        <div className="min-w-0 flex-1">
          {badge}
          <div className="flex items-baseline gap-2">
            <h3 className="min-w-0 font-semibold leading-snug">{item.name}</h3>
            <span aria-hidden className="min-w-4 flex-1 border-b-2 border-dotted border-ink/25" />
            <span className="font-semibold tabular-nums">{price}</span>
          </div>
          {item.description && <p className={`mt-0.5 line-clamp-2 text-sm leading-snug ${soft}`}>{item.description}</p>}
          {notes && <p className={`mt-0.5 text-sm ${soft}`}>{notes}</p>}
        </div>
        {add("")}
      </li>
    );
  }

  return (
    <li className={`relative flex items-center gap-4 py-4 ${tap ? "cursor-pointer" : ""}`} onClick={tap}>
      <div className="min-w-0 flex-1">
        {badge}
        <h3 className="font-medium leading-snug">{item.name}</h3>
        {item.description && <p className={`mt-1 line-clamp-2 text-sm leading-snug ${soft}`}>{item.description}</p>}
        <p className="mt-1.5 text-sm">
          <span className="font-semibold tabular-nums">{price}</span>
          {notes && <span className={soft}> · {notes}</span>}
        </p>
      </div>
      {(item.image_url || onAdd) && (
        <div className="relative shrink-0 self-center">
          {item.image_url && <img src={item.image_url} alt="" loading="lazy" className="size-24 rounded-2xl object-cover" />}
          {add(`border border-mist bg-white shadow-[0_6px_16px_-6px_rgba(31,41,51,0.35)] ${item.image_url ? "absolute -bottom-2 -right-2" : ""}`)}
        </div>
      )}
    </li>
  );
}
