import { useMemo, useState } from "react";
import {
  Beef,
  CakeSlice,
  Coffee,
  CupSoda,
  Egg,
  Fish,
  IceCreamCone,
  Pizza,
  Salad,
  Sandwich,
  Search,
  Soup,
  UtensilsCrossed,
  Wine,
  X,
  type LucideIcon,
} from "lucide-react";
import { formatPrice } from "../lib/format";
import { hasOptions } from "../lib/options";
import type { MenuItem } from "../lib/types";
import { readStore, writeStore, type PosMenu } from "./api";
import type { Draft } from "./drafts";

const ICONS: [RegExp, LucideIcon][] = [
  [/coffee|tea|espresso|hot drink/i, Coffee],
  [/wine|beer|cocktail|spirit|\bbar\b/i, Wine],
  [/drink|beverage|juice|soda|smoothie|shake/i, CupSoda],
  [/ice cream|gelato|sundae/i, IceCreamCone],
  [/dessert|cake|sweet|pastr|bake/i, CakeSlice],
  [/salad|vegan|veg|green/i, Salad],
  [/soup|noodle|ramen|curry|rice|bowl/i, Soup],
  [/pizza/i, Pizza],
  [/burger|sandwich|wrap|sub|taco|panini/i, Sandwich],
  [/breakfast|brunch|egg|morning/i, Egg],
  [/fish|sea|sushi/i, Fish],
  [/grill|steak|meat|bbq|kebab|chicken/i, Beef],
];
const iconFor = (name: string) => ICONS.find(([r]) => r.test(name))?.[1] ?? UtensilsCrossed;

export default function MenuGrid({
  menus,
  currency,
  draft,
  disabled,
  onPick,
}: {
  menus: PosMenu[];
  currency: string;
  draft: Draft;
  disabled: boolean;
  onPick: (item: MenuItem) => void;
}) {
  const [menuId, setMenuId] = useState(() => readStore<string>("menu"));
  const menu = menus.find((m) => m.id === menuId) ?? menus.find((m) => m.sections.some((s) => s.items.length)) ?? menus[0];
  const sections = useMemo(() => menu?.sections.filter((s) => s.items.length > 0) ?? [], [menu]);
  const [sectionId, setSectionId] = useState<string | null>(null);
  const section = sections.find((s) => s.id === sectionId) ?? sections[0];
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const items = q
    ? sections.flatMap((s) => s.items).filter((i) => i.name.toLowerCase().includes(q))
    : (section?.items ?? []);
  // Without any photos, short tiles fit more on the screen.
  const photos = items.some((i) => i.image_url);
  const sectionIcon = new Map(sections.map((s) => [s.id, iconFor(s.name)]));

  const inTicket = new Map<string, number>();
  for (const l of draft.lines) inTicket.set(l.menu_item_id, (inTicket.get(l.menu_item_id) ?? 0) + l.qty);

  if (!menu || sections.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
        <p className="text-lg font-semibold">No menu items yet</p>
        <p className="mt-1 text-smoke">Add items under Menus in your dashboard and they'll show up here.</p>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex shrink-0 gap-3 px-3 sm:px-5">
        <div className="relative flex-1">
          <Search size={18} className="pointer-events-none absolute left-5 top-1/2 -translate-y-1/2 text-smoke" />
          <input className="input h-13 rounded-full border-transparent pl-12 pr-12 text-base" placeholder="Search the menu" aria-label="Search the menu" value={query} onChange={(e) => setQuery(e.target.value)} />
          {query && (
            <button type="button" className="absolute right-0.5 top-0.5 flex h-12 w-12 items-center justify-center text-smoke" aria-label="Clear search" onClick={() => setQuery("")}>
              <X size={18} />
            </button>
          )}
        </div>
        {menus.length > 1 && (
          <select
            aria-label="Menu"
            className="input h-13 w-32 shrink-0 rounded-full border-transparent font-medium sm:w-48"
            value={menu.id}
            onChange={(e) => {
              setMenuId(e.target.value);
              writeStore("menu", e.target.value);
              setSectionId(null);
            }}
          >
            {menus.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        )}
      </div>
      <nav aria-label="Categories" className="scrollbar-none flex shrink-0 gap-2 overflow-x-auto px-3 py-4 sm:px-5">
        {sections.map((s) => {
          const on = !q && s.id === section?.id;
          const Icon = sectionIcon.get(s.id)!;
          return (
            <button
              key={s.id}
              type="button"
              aria-pressed={on}
              onClick={() => {
                setSectionId(s.id);
                setQuery("");
              }}
              className={`flex h-13 shrink-0 items-center gap-2.5 rounded-2xl px-5 text-[15px] font-medium transition-colors ${on ? "bg-brand text-white shadow-[0_8px_18px_-8px_rgba(228,80,26,0.6)]" : "bg-white text-smoke active:bg-mist"}`}
            >
              <Icon size={20} strokeWidth={1.8} aria-hidden />
              {s.name}
            </button>
          );
        })}
      </nav>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4 sm:px-5">
        <div className={`grid gap-2 sm:gap-3 lg:gap-4 ${photos ? "grid-cols-2 xl:grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))]" : "grid-cols-2 sm:grid-cols-3 xl:grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))]"}`}>
          {items.map((i) => {
            const n = inTicket.get(i.id);
            const Icon = sectionIcon.get(i.section_id) ?? UtensilsCrossed;
            return (
              <button
                key={i.id}
                type="button"
                disabled={disabled || !i.available}
                onClick={() => onPick(i)}
                className={`relative flex flex-col rounded-3xl bg-white p-2 text-left shadow-[0_1px_2px_rgba(31,41,51,0.05),0_12px_26px_-20px_rgba(31,41,51,0.4)] transition-[transform,box-shadow] active:scale-[0.97] ${n ? "ring-2 ring-brand" : ""} ${disabled ? "opacity-55" : ""}`}
              >
                {photos && (
                  <span className={`block aspect-[4/3] w-full overflow-hidden rounded-[1.125rem] bg-cloud ${i.available ? "" : "opacity-45 grayscale"}`}>
                    {i.image_url ? (
                      <img src={i.image_url} alt="" loading="lazy" className="h-full w-full object-cover" />
                    ) : (
                      <span className="flex h-full items-center justify-center text-smoke/45">
                        <Icon size={34} strokeWidth={1.4} aria-hidden />
                      </span>
                    )}
                  </span>
                )}
                <span className={`flex flex-1 flex-col justify-between gap-2 p-2 ${photos ? "min-h-20" : "min-h-24"}`}>
                  <span className={`line-clamp-2 text-[15px] font-medium leading-snug ${i.available ? "" : "text-smoke"} ${n && !photos ? "pr-7" : ""}`}>{i.name}</span>
                  <span className={`text-[15px] font-semibold tabular-nums ${i.available ? "text-rust" : "text-smoke"}`}>
                    {!i.available ? "Sold out" : `${formatPrice(Number(i.price), currency)}${hasOptions(i) ? " +" : ""}`}
                  </span>
                </span>
                {n && (
                  <span className="absolute right-3 top-3 flex h-8 min-w-8 items-center justify-center rounded-full bg-brand px-2 text-sm font-semibold text-white ring-2 ring-white">
                    {n}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        {items.length === 0 && <p className="py-12 text-center text-smoke">Nothing matches "{query}".</p>}
      </div>
    </div>
  );
}
