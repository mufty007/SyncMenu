import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { Search, type LucideIcon } from "lucide-react";

export interface SearchLink {
  to: string;
  label: string;
  group?: string;
  icon?: LucideIcon;
  /** Other words people might type for it. */
  words?: string;
}

/** Jump to any page by typing. Opens with Ctrl K or ⌘K. */
export default function PageSearch({ links, onClose }: { links: SearchLink[]; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  const found = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const match = links.filter((l) => words.every((w) => `${l.label} ${l.group ?? ""} ${l.words ?? ""}`.toLowerCase().includes(w)));
    const first = words[0];
    return first ? match.sort((a, b) => Number(b.label.toLowerCase().startsWith(first)) - Number(a.label.toLowerCase().startsWith(first))) : match;
  }, [links, query]);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    input.current?.focus();
    return () => before?.focus();
  }, []);
  useEffect(() => {
    list.current?.children[at]?.scrollIntoView({ block: "nearest" });
  }, [at]);

  function go(link: SearchLink | undefined) {
    if (!link) return;
    onClose();
    navigate(link.to);
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-center p-4 pt-[12vh]" role="dialog" aria-modal="true" aria-label="Find a page">
      <div className="anim-fade absolute inset-0 bg-ink/40" onClick={onClose} />
      <div className="relative flex h-fit max-h-[70vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
        <div className="flex items-center gap-3 border-b border-mist px-5">
          <Search size={18} className="shrink-0 text-smoke" aria-hidden />
          <input
            ref={input}
            className="h-14 w-full bg-transparent text-base outline-none placeholder:text-smoke/70"
            placeholder="Find a page or setting"
            role="combobox"
            aria-expanded="true"
            aria-controls="page-search-list"
            aria-activedescendant={found[at] ? `page-search-${at}` : undefined}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setAt(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              else if (e.key === "Enter") go(found[at]);
              else if (e.key === "Tab") e.preventDefault();
              else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                if (found.length) setAt((at + (e.key === "ArrowDown" ? 1 : -1) + found.length) % found.length);
              }
            }}
          />
        </div>
        <ul ref={list} id="page-search-list" role="listbox" aria-label="Pages" className="min-h-0 overflow-y-auto p-2">
          {found.map((l, i) => {
            const Icon = l.icon ?? Search;
            return (
              <li
                key={`${l.to}${l.label}`}
                id={`page-search-${i}`}
                role="option"
                aria-selected={i === at}
                className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 text-sm ${i === at ? "bg-cloud" : ""}`}
                onPointerMove={() => setAt(i)}
                onClick={() => go(l)}
              >
                <Icon size={17} className="shrink-0 text-smoke" />
                <span className="font-medium">{l.label}</span>
                {l.group && <span className="ml-auto text-xs text-smoke">{l.group}</span>}
              </li>
            );
          })}
          {!found.length && <li className="px-3 py-6 text-center text-sm text-smoke">No page matches "{query}".</li>}
        </ul>
      </div>
    </div>,
    document.body
  );
}
