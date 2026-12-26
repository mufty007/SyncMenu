/** Where an order is, said the same way on every screen. */
export type Stage =
  | "waiting" // a guest order staff haven't answered
  | "paying" // a guest is on the card page
  | "new" // the kitchen has it, not started
  | "cooking"
  | "ready"
  | "served" // still to pay
  | "done"
  | "canceled";

interface StageItem {
  ready: boolean;
  started: boolean;
}

export function stageOf(status: string, items: StageItem[]): Stage {
  if (status === "awaiting_acceptance") return "waiting";
  if (status === "awaiting_payment") return "paying";
  if (status === "completed") return "done";
  if (status === "canceled" || status === "served") return status;
  const left = items.filter((i) => !i.ready);
  if (status === "ready" || (items.length > 0 && left.length === 0)) return "ready";
  // A second round nobody has started puts the whole ticket back in "new".
  return left.length > 0 && left.every((i) => i.started) ? "cooking" : "new";
}

/** Order lines as the database stores them, ready to pass to stageOf. */
export const stageItems = (items: { kitchen_status: string; started?: boolean; started_at?: string | null }[]) =>
  items
    .filter((i) => !["served", "voided"].includes(i.kitchen_status))
    .map((i) => ({ ready: i.kitchen_status === "ready", started: Boolean(i.started ?? i.started_at) }));

export const STAGE: Record<Stage, { label: string; dot: string; soft: string }> = {
  waiting: { label: "Waiting for staff", dot: "bg-amber", soft: "bg-amber/20 text-[#8a5200]" },
  paying: { label: "Waiting for payment", dot: "bg-amber", soft: "bg-amber/20 text-[#8a5200]" },
  new: { label: "Sent to kitchen", dot: "bg-sea", soft: "bg-sea/10 text-[#2458c4]" },
  cooking: { label: "Cooking", dot: "bg-brand", soft: "bg-brand/10 text-rust" },
  ready: { label: "Ready", dot: "bg-live", soft: "bg-live/12 text-[#0f7a4a]" },
  served: { label: "Served", dot: "bg-smoke/50", soft: "bg-mist/70 text-smoke" },
  done: { label: "Completed", dot: "bg-smoke/50", soft: "bg-mist/70 text-smoke" },
  canceled: { label: "Canceled", dot: "bg-smoke/50", soft: "bg-mist/70 text-smoke" },
};

/** "2 of 3 ready" once part of an order is done. */
export function stageLabel(stage: Stage, items: StageItem[]) {
  const ready = items.filter((i) => i.ready).length;
  return (stage === "new" || stage === "cooking") && ready > 0 ? `${ready} of ${items.length} ready` : STAGE[stage].label;
}
