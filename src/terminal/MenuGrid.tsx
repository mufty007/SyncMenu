import { useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import { formatPrice } from "../lib/format";
import { hasOptions } from "../lib/options";
import type { MenuItem } from "../lib/types";
import { readStore, writeStore, type PosMenu } from "./api";
import type { Draft } from "./drafts";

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
    <div className="flex min-h-0 min-w-0 flex-1 flex-col lg:flex-row">
      <nav aria-label="Categories" className="scrollbar-none flex shrink-0 gap-2 overflow-x-auto border-mist bg-white p-3 max-lg:border-b lg:w-44 lg:flex-col lg:overflow-y-auto lg:border-r">
        {menus.length > 1 && (
          <select
            aria-label="Menu"
            className="input min-h-12 w-40 shrink-0 font-medium lg:w-full"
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
        {sections.map((s) => {
          const on = !q && s.id === section?.id;
          return (
            <button
              key={s.id}
              type="button"
              aria-pressed={on}
              onClick={() => {
                setSectionId(s.id);
                setQuery("");
              }}
              className={`min-h-12 shrink-0 rounded-full px-5 text-left text-[15px] font-medium ${on ? "bg-ink text-white" : "text-ink active:bg-mist max-lg:bg-cloud"}`}
            >
              {s.name}
            </button>
          );
        })}
      </nav>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="relative px-3 pt-3">
          <Search size={18} className="pointer-events-none absolute left-6 top-1/2 mt-1.5 -translate-y-1/2 text-smoke" />
          <input className="input min-h-12 rounded-full border-transparent pl-10 pr-12" placeholder="Search the menu" aria-label="Search the menu" value={query} onChange={(e) => setQuery(e.target.value)} />
          {query && (
            <button type="button" className="absolute right-3 top-3 flex h-12 w-12 items-center justify-center text-smoke" aria-label="Clear search" onClick={() => setQuery("")}>
              <X size={18} />
            </button>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          <div className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-3">
            {items.map((i) => {
              const n = inTicket.get(i.id);
              return (
                <button
                  key={i.id}
                  type="button"
                  disabled={disabled || !i.available}
                  onClick={() => onPick(i)}
                  className="relative flex min-h-28 flex-col justify-between gap-2 rounded-3xl bg-white p-4 text-left shadow-[0_1px_2px_rgba(31,41,51,0.05),0_8px_20px_-16px_rgba(31,41,51,0.3)] transition-transform active:scale-[0.97] disabled:opacity-45"
                >
                  <span className={`line-clamp-3 text-[15px] font-semibold leading-snug ${n ? "pr-7" : ""}`}>{i.name}</span>
                  <span className="text-[15px] font-medium text-smoke tabular-nums">
                    {!i.available ? "Sold out" : `${formatPrice(Number(i.price), currency)}${hasOptions(i) ? " +" : ""}`}
                  </span>
                  {n && (
                    <span className="absolute right-2 top-2 flex h-7 min-w-7 items-center justify-center rounded-full bg-brand px-1.5 text-sm font-semibold text-white">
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
    </div>
  );
}
