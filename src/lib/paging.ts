import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";

/**
 * Cuts a list into pages. Anything in `resetOn` (a search, a filter) going back
 * to page one keeps people from landing on a page that no longer exists.
 */
export function usePaged<T>(list: T[], size: number, resetOn: string) {
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [resetOn]);
  const pages = Math.max(1, Math.ceil(list.length / size));
  const current = Math.min(page, pages - 1);
  return {
    rows: list.slice(current * size, (current + 1) * size),
    pager: { page: current, size, total: list.length, onPage: setPage },
  };
}

/** A tab kept in the address, so Back, reload and shared links land on it. */
export function useTabParam<T extends string>(ids: readonly T[], key = "tab"): [T, (id: T) => void] {
  const [params, setParams] = useSearchParams();
  const asked = params.get(key) as T | null;
  const value = asked && ids.includes(asked) ? asked : ids[0];
  return [
    value,
    (id) =>
      setParams(
        (now) => {
          const next = new URLSearchParams(now);
          if (id === ids[0]) next.delete(key);
          else next.set(key, id);
          return next;
        },
        { replace: true }
      ),
  ];
}
