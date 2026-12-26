import { useEffect, useRef } from "react";
import { playChime } from "../lib/chime";

/** Rings for each new guest order, then every 20 seconds until it's answered. */
export function useWaitingChime(count: number) {
  const before = useRef(0);
  useEffect(() => {
    if (count > before.current) playChime();
    before.current = count;
    if (count === 0) return;
    const t = setInterval(playChime, 20_000);
    return () => clearInterval(t);
  }, [count]);
}
