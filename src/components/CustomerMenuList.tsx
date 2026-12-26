import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, Search, X } from "lucide-react";
import { formatPrice } from "../lib/format";
import { hasOptions } from "../lib/options";
import { TAG_ICONS } from "../templates/shared";
import { DIETARY_TAGS, type MenuItem, type MenuSection } from "../lib/types";

type SectionWithItems = MenuSection & { items: MenuItem[] };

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
  onAddItem,
}: {
  sections: SectionWithItems[];
  accent: string;
  currency: string;
  badgeText?: string;
  orderable?: boolean;
  onAddItem?: (item: MenuItem) => void;
}) {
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
      <div className="sticky top-0 z-10 -mx-5 border-b border-mist bg-white/95 px-5 pt-3 backdrop-blur">
        <div className="relative">
          <Search size={17} className="absolute left-4 top-1/2 -translate-y-1/2 text-smoke" />
          <input
            className="input min-h-11 rounded-full border-transparent bg-cloud pl-11 pr-11 text-base"
            placeholder="Search the menu"
            aria-label="Search the menu"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button
              type="button"
              aria-label="Clear search"
              className="absolute right-0 top-0 flex size-11 items-center justify-center text-smoke"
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
                    active ? "border-ink bg-ink text-white" : "border-mist text-smoke"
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
                    on ? "text-ink" : "border-transparent text-smoke"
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
          <p className="py-10 text-center text-sm text-smoke">
            Nothing matches. Try another word or clear the filters.
          </p>
        )}
        {filtered.map((section) => (
          <section key={section.id} id={`sec-${section.id}`} className="scroll-mt-44">
            <h2 className="text-xl font-medium tracking-[-0.03em]">{section.name}</h2>
            <ul className="mt-1 divide-y divide-mist">
              {section.items.map((item) => {
                const canAdd = orderable && onAddItem;
                const tags = DIETARY_TAGS.filter((t) => (item.tags ?? []).includes(t.id)).map((t) => t.label);
                return (
                  <li
                    key={item.id}
                    className={`relative flex items-center gap-4 py-4 ${canAdd ? "cursor-pointer" : ""}`}
                    onClick={canAdd ? () => onAddItem(item) : undefined}
                  >
                    <div className="min-w-0 flex-1">
                      {item.featured && (
                        <p className="mb-1 w-fit rounded-full px-2.5 py-0.5 text-xs font-medium text-ink" style={{ background: `${accent}26` }}>
                          {badgeText}
                        </p>
                      )}
                      <h3 className="font-medium leading-snug">{item.name}</h3>
                      {item.description && (
                        <p className="mt-1 line-clamp-2 text-sm leading-snug text-smoke">{item.description}</p>
                      )}
                      <p className="mt-1.5 text-sm">
                        <span className="font-semibold tabular-nums">{formatPrice(item.price, currency)}</span>
                        {(tags.length > 0 || item.calories != null) && (
                          <span className="text-smoke">
                            {" · "}
                            {[...tags, item.calories != null && `${item.calories} kcal`].filter(Boolean).join(" · ")}
                          </span>
                        )}
                      </p>
                    </div>
                    {(item.image_url || canAdd) && (
                      <div className={`relative shrink-0 ${item.image_url ? "" : "self-center"}`}>
                        {item.image_url && (
                          <img src={item.image_url} alt="" loading="lazy" className="size-24 rounded-2xl object-cover" />
                        )}
                        {canAdd && (
                          <button
                            type="button"
                            className={`flex size-11 items-center justify-center rounded-full border border-mist bg-white shadow-[0_6px_16px_-6px_rgba(31,41,51,0.35)] transition-transform active:scale-90 ${
                              item.image_url ? "absolute -bottom-2 -right-2" : ""
                            }`}
                            onClick={(e) => {
                              e.stopPropagation();
                              onAddItem(item);
                            }}
                          >
                            <Plus size={20} aria-hidden />
                            <span className="sr-only">
                              Add {item.name}
                              {hasOptions(item) ? ", choose options" : ""}
                            </span>
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
