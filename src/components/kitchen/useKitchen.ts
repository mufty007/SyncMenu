import { useCallback, useRef, useState } from "react";
import { playChime } from "../../lib/chime";
import { stageOf } from "../../lib/kitchen";
import { useArrivals, useLive } from "../../lib/live";

export interface KitchenTicket {
  id: string;
  order_number: number;
  source: string;
  status: string;
  table_label: string | null;
  guest_label: string | null;
  notes: string;
  since: string;
  items: {
    id: string;
    name: string;
    qty: number;
    instructions: string;
    options: string[];
    round: number;
    ready: boolean;
    started: boolean;
  }[];
}

export type KitchenStep = "new" | "cooking" | "ready";

/** What the server is about to do, so a tap shows right away. */
function preview(t: KitchenTicket, itemIds: string[] | null, to: KitchenStep): KitchenTicket {
  const recall = stageOf(t.status, t.items) === "ready";
  const items = t.items.map((i) =>
    (itemIds && !itemIds.includes(i.id)) || (to === "cooking" && !itemIds && i.ready && !recall)
      ? i
      : { ...i, ready: to === "ready", started: to === "new" ? false : true }
  );
  return { ...t, items, status: items.every((i) => i.ready) ? "ready" : "in_kitchen" };
}

/** Tickets and actions for the kitchen screen and the dashboard's Kitchen page. */
export function useKitchen({
  restaurantId,
  every,
  sound,
  fetchTickets,
  setItems,
  serve,
  onError,
}: {
  restaurantId: string | undefined;
  every: number;
  sound: boolean;
  /** These three must keep the same identity between renders. */
  fetchTickets: () => Promise<KitchenTicket[]>;
  setItems: (orderId: string, itemIds: string[] | null, to: KitchenStep) => Promise<unknown>;
  serve: (orderId: string) => Promise<unknown>;
  /** Called with null once things work again. */
  onError: (e: unknown) => void;
}) {
  const [tickets, setTickets] = useState<KitchenTicket[] | null>(null);
  const seq = useRef(0);
  const pending = useRef(0);
  const fail = useRef(onError);
  fail.current = onError;

  const load = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const list = await fetchTickets();
      // A newer request or a tap has overtaken this answer.
      if (mine !== seq.current || pending.current > 0) return;
      setTickets(list);
      fail.current(null);
    } catch (e) {
      fail.current(e);
    }
  }, [fetchTickets]);
  useLive(restaurantId, load, every);
  useArrivals(tickets?.flatMap((t) => t.items.map((i) => i.id)) ?? null, () => sound && playChime());

  const run = async (show: (list: KitchenTicket[]) => KitchenTicket[], save: () => Promise<unknown>) => {
    pending.current++;
    setTickets((list) => list && show(list));
    let problem: unknown = null;
    try {
      await save();
    } catch (e) {
      problem = e;
    }
    pending.current--;
    await load();
    if (problem) fail.current(problem);
  };

  return {
    tickets,
    move: (id: string, itemIds: string[] | null, to: KitchenStep) =>
      void run(
        (list) => list.map((t) => (t.id === id ? preview(t, itemIds, to) : t)),
        () => setItems(id, itemIds, to)
      ),
    handOver: (id: string) => void run((list) => list.filter((t) => t.id !== id), () => serve(id)),
  };
}
