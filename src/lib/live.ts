import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "./supabase";

/** The database sends these with no details. Each screen then reloads what it shows. */
type LiveEvent = "orders_updated" | "setup_updated";

interface Hub {
  channel: RealtimeChannel;
  listeners: Map<() => void, LiveEvent>;
  watchers: Set<() => void>;
  live: boolean;
  closing?: number;
}

// One channel per restaurant, however many parts of the page are listening.
const hubs = new Map<string, Hub>();

function notify(hub: Hub, event?: LiveEvent) {
  hub.listeners.forEach((e, run) => (!event || e === event) && run());
}

function open(restaurantId: string) {
  const found = hubs.get(restaurantId);
  if (found) {
    clearTimeout(found.closing);
    return found;
  }
  const channel = supabase.channel(`orders:${restaurantId}`);
  const hub: Hub = { channel, listeners: new Map(), watchers: new Set(), live: false };
  hubs.set(restaurantId, hub);
  channel
    .on("broadcast", { event: "orders_updated" }, () => notify(hub, "orders_updated"))
    .on("broadcast", { event: "setup_updated" }, () => notify(hub, "setup_updated"))
    .subscribe((status) => {
      const live = status === "SUBSCRIBED";
      if (live === hub.live) return;
      hub.live = live;
      hub.watchers.forEach((w) => w());
      // Changes made while we were joining or away sent nothing to us.
      if (live) notify(hub);
    });
  return hub;
}

function release(restaurantId: string) {
  const hub = hubs.get(restaurantId);
  if (!hub || hub.listeners.size + hub.watchers.size > 0) return;
  // Wait a moment: moving between pages closes and reopens right away.
  clearTimeout(hub.closing);
  hub.closing = window.setTimeout(() => {
    if (hub.listeners.size + hub.watchers.size > 0) return;
    hubs.delete(restaurantId);
    void supabase.removeChannel(hub.channel);
  }, 1000);
}

/** Calls back shortly after a change. A burst of changes calls back once. */
export function subscribe(restaurantId: string, event: LiveEvent, onUpdate: () => void) {
  const hub = open(restaurantId);
  let timer = 0;
  const run = () => {
    clearTimeout(timer);
    timer = window.setTimeout(onUpdate, 120);
  };
  hub.listeners.set(run, event);
  const wake = () => document.visibilityState === "visible" && run();
  document.addEventListener("visibilitychange", wake);
  window.addEventListener("online", run);
  return () => {
    clearTimeout(timer);
    hub.listeners.delete(run);
    document.removeEventListener("visibilitychange", wake);
    window.removeEventListener("online", run);
    release(restaurantId);
  };
}

/**
 * Keeps something fresh: now, whenever it changes anywhere, and every `every`
 * milliseconds in case a signal was missed.
 */
export function useLive(restaurantId: string | undefined, load: () => unknown, every: number, event: LiveEvent = "orders_updated") {
  useEffect(() => {
    if (!restaurantId) return;
    void load();
    const t = setInterval(() => void load(), every);
    const off = subscribe(restaurantId, event, () => void load());
    return () => {
      clearInterval(t);
      off();
    };
  }, [restaurantId, load, every, event]);
}

/** True while changes arrive instantly. Otherwise screens fall back to checking. */
export function useIsLive(restaurantId: string | undefined) {
  const watch = useCallback(
    (l: () => void) => {
      if (!restaurantId) return () => {};
      const hub = open(restaurantId);
      hub.watchers.add(l);
      return () => {
        hub.watchers.delete(l);
        release(restaurantId);
      };
    },
    [restaurantId]
  );
  return useSyncExternalStore(watch, () => Boolean(restaurantId && hubs.get(restaurantId)?.live));
}

/** Re-renders on a timer, for "5 min" labels. */
export function useNow(every = 15_000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(t);
  }, [every]);
  return now;
}

/** Calls back with ids that weren't there last time. Skips the first load. */
export function useArrivals(ids: string[] | null, onNew: (ids: string[]) => void) {
  const known = useRef<Set<string> | null>(null);
  const cb = useRef(onNew);
  cb.current = onNew;
  const key = ids?.join() ?? null;
  useEffect(() => {
    if (!ids) return;
    const fresh = known.current ? ids.filter((id) => !known.current!.has(id)) : [];
    known.current = new Set(ids);
    if (fresh.length) cb.current(fresh);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
}
