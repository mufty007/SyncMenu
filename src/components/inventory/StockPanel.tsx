import { useState, type FormEvent } from "react";
import { errorMessage, toast } from "../../lib/feedback";
import type { StockItem } from "../../lib/inventory";
import { supabase } from "../../lib/supabase";
import { Notice, SidePanel } from "../ui";

export type StockAction = "received" | "waste" | "count";

const ACTIONS: { id: StockAction; label: string; ask: string }[] = [
  { id: "received", label: "Delivery", ask: "How many came in?" },
  { id: "waste", label: "Waste", ask: "How many were thrown away?" },
  { id: "count", label: "New count", ask: "How many are there now?" },
];

export default function StockPanel({ item, start, onClose, onSaved }: { item: StockItem; start: StockAction; onClose: () => void; onSaved: () => void }) {
  const [action, setAction] = useState<StockAction>(start);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const n = /^\d{1,6}$/.test(text) ? Number(text) : null;
  const now = item.stock_tracked ? item.stock_qty : 0;
  const after = n === null ? null : action === "count" ? n : action === "waste" ? now - n : now + n;
  const allowed = n !== null && after! >= 0 && (action === "count" || n > 0);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!allowed) return;
    setBusy(true);
    setError(null);
    const { error: err } = await (action === "count"
      ? supabase.rpc("set_item_stock", { p_item_id: item.id, p_tracked: true, p_qty: n })
      : supabase.rpc("adjust_item_stock", { p_item_id: item.id, p_change: action === "waste" ? -n! : n, p_reason: action }));
    setBusy(false);
    if (err) return setError(errorMessage(err));
    toast(action === "received" ? `Added ${n} ${item.name}` : action === "waste" ? `Took off ${n} ${item.name}` : `${item.name}: ${n} in stock`);
    onSaved();
    onClose();
  }

  return (
    <SidePanel
      title={item.name}
      subtitle={item.stock_tracked ? `${item.stock_qty} in stock` : "Not counted yet"}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" form="stock-form" className="btn-primary" disabled={busy || !allowed}>{busy ? "Saving…" : "Save"}</button>
        </>
      }
    >
      <form id="stock-form" className="space-y-6" onSubmit={(e) => void save(e)}>
        {error && <Notice tone="red">{error}</Notice>}
        <div role="group" aria-label="What happened" className="grid grid-cols-3 gap-2">
          {ACTIONS.map((a) => (
            <button
              key={a.id}
              type="button"
              aria-pressed={action === a.id}
              disabled={a.id === "waste" && now === 0}
              className={`choice disabled:opacity-40 ${action === a.id ? "choice-active" : ""}`}
              onClick={() => setAction(a.id)}
            >
              {a.label}
            </button>
          ))}
        </div>
        <div>
          <label className="label" htmlFor="stock-n">{ACTIONS.find((a) => a.id === action)!.ask}</label>
          <input id="stock-n" autoFocus className="input h-16 text-2xl font-semibold tabular-nums" inputMode="numeric" autoComplete="off" value={text} onChange={(e) => setText(e.target.value.trim())} />
        </div>
        {n !== null && (
          <p className="text-sm text-smoke" aria-live="polite">
            {after! < 0 ? `There are only ${now} left.` : after === 0 ? "That leaves none, so it will show as sold out." : `That makes ${after} in stock.`}
          </p>
        )}
      </form>
    </SidePanel>
  );
}
