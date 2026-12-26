import { useCallback, useEffect, useState } from "react";
import { addCartLine, lineKey } from "../lib/options";
import type { CartLine, MenuItem, OrderItemOption } from "../lib/types";
import { cents, newId, readStore, writeStore, type PosOrder } from "./api";

export type DraftLine = CartLine & { client_id: string };

/** Items not sent yet. Kept on the device, so a reload or lock loses nothing. */
export interface Draft {
  /** Becomes the order's client_id, so sending twice makes one order. */
  id: string;
  order_id: string | null;
  table_id: string | null;
  guest_label: string;
  guest_count: number;
  lines: DraftLine[];
}

export function newDraft(from: Partial<Draft> = {}): Draft {
  return { id: newId(), order_id: null, table_id: null, guest_label: "", guest_count: 1, lines: [], ...from };
}

export const draftForOrder = (o: PosOrder) =>
  newDraft({ order_id: o.id, table_id: o.table_id, guest_label: o.guest_label ?? "", guest_count: o.guest_count });

export const draftSubtotal = (d: Draft) =>
  d.lines.reduce((n, l) => n + cents(l.unit_price) * l.qty, 0) / 100;

export function addLine(d: Draft, item: MenuItem, options: OrderItemOption[], qty: number, note: string): Draft {
  const before = new Map(d.lines.map((l) => [lineKey(l), l.client_id]));
  const lines = addCartLine(d.lines, item, options, qty, note).map((l) => ({
    ...l,
    qty: Math.min(l.qty, 99),
    client_id: before.get(lineKey(l)) ?? newId(),
  }));
  return { ...d, lines };
}

/** What pos_send_order needs. The server works out prices itself. */
export function sendPayload(d: Draft) {
  return {
    client_id: d.id,
    order_id: d.order_id,
    table_id: d.table_id,
    guest_label: d.guest_label,
    guest_count: d.guest_count,
    items: d.lines.map((l) => ({
      client_id: l.client_id,
      menu_item_id: l.menu_item_id,
      qty: l.qty,
      instructions: l.instructions,
      option_ids: l.options.map((o) => o.choice_id),
    })),
  };
}

export function useDrafts() {
  const [drafts, setDrafts] = useState<Draft[]>(() => readStore<Draft[]>("drafts") ?? []);
  useEffect(() => writeStore("drafts", drafts), [drafts]);

  /** Saves a draft, or drops it once nothing is left to send. */
  const save = useCallback((draft: Draft) => {
    setDrafts((list) => {
      const rest = list.filter((d) => d.id !== draft.id);
      return draft.lines.length > 0 ? [...rest, draft] : rest;
    });
  }, []);
  const drop = useCallback((id: string) => setDrafts((list) => list.filter((d) => d.id !== id)), []);
  return { drafts, save, drop };
}
