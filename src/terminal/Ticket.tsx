import { useState } from "react";
import { Lock, Minus, Plus, Users, X } from "lucide-react";
import PaymentsPanel from "../components/PaymentsPanel";
import { formatPrice } from "../lib/format";
import { orderStatusLabel } from "../lib/orders";
import { optionNames } from "../lib/options";
import type { ServiceStyle } from "../lib/types";
import { isClosed, useOnline, type PosOrder, type PosOrderItem } from "./api";
import type { Draft, DraftLine } from "./drafts";
import { ticketTotals } from "./totals";
import { Sheet } from "./ui";

export interface TicketActions {
  change: (draft: Draft) => void;
  send: () => void;
  pay: () => void;
  serve: (order: PosOrder) => void;
  accept: (order: PosOrder, accept: boolean) => void;
  void: (order: PosOrder, line: PosOrderItem | null, reason: string) => void;
  startNew: () => void;
  refund: (paymentId: string, clientId: string, amount: number) => Promise<{ refund_id: string; status: string }>;
  reload: () => Promise<unknown>;
}

export default function Ticket({
  draft,
  order,
  currency,
  taxBps,
  style,
  isManager,
  tableLabel,
  busy,
  actions,
}: {
  draft: Draft;
  order: PosOrder | null;
  currency: string;
  taxBps: number;
  style: ServiceStyle;
  isManager: boolean;
  tableLabel: string | null;
  busy: boolean;
  actions: TicketActions;
}) {
  const online = useOnline();
  const [note, setNote] = useState<DraftLine | null>(null);
  const [voiding, setVoiding] = useState<PosOrderItem | "all" | null>(null);
  const money = (c: number) => formatPrice(c / 100, currency);
  const t = ticketTotals(order, draft, taxBps);
  const unsent = draft.lines.length > 0;
  const off = busy || !online;
  const closed = Boolean(order && isClosed(order));
  const waiting = order?.status === "awaiting_acceptance";
  const active = order && ["submitted", "in_kitchen", "ready"].includes(order.status);
  // Walk-up tickets pay first. Table tickets stay open until guests pay.
  const payFirst = style === "counter" || (style === "both" && !(draft.table_id || order?.table_id));

  const setLine = (id: string, patch: Partial<DraftLine>) =>
    actions.change({
      ...draft,
      lines: draft.lines.map((l) => (l.client_id === id ? { ...l, ...patch } : l)).filter((l) => l.qty > 0),
    });

  const big = "min-h-14 w-full rounded-2xl text-base font-semibold";
  const payButton = (primary: boolean) => (
    <button key="pay" type="button" disabled={off} className={`${primary ? "btn-primary" : "btn-secondary"} ${big}`} onClick={actions.pay}>
      Pay {money(t.due)}
    </button>
  );
  const sendButton = (primary: boolean, label: string) => (
    <button key="send" type="button" disabled={off} className={`${primary ? "btn-primary" : "btn-secondary"} ${big}`} onClick={actions.send}>
      {label}
    </button>
  );
  const serveButton = (primary: boolean) =>
    order && (
      <button key="serve" type="button" disabled={off} className={`${primary ? "btn-primary" : "btn-secondary"} ${big}`} onClick={() => actions.serve(order)}>
        Mark as served
      </button>
    );

  let buttons;
  if (order && waiting) {
    buttons = [
      <button key="yes" type="button" disabled={off} className={`btn-primary ${big}`} onClick={() => actions.accept(order, true)}>
        Accept and send to kitchen
      </button>,
      <ConfirmButton key="no" label="Decline" confirm="Tap again to decline" disabled={off} className={`btn-secondary ${big}`} onConfirm={() => actions.accept(order, false)} />,
    ];
  } else if (order && isClosed(order)) {
    buttons = [
      <button key="new" type="button" className={`btn-primary ${big}`} onClick={actions.startNew}>
        Start a new order
      </button>,
    ];
  } else if (order?.status === "awaiting_payment") {
    buttons = [<p key="wait" className="py-3 text-center text-sm text-smoke">The guest is paying by card.</p>];
  } else if (unsent) {
    if (t.due === 0) buttons = [sendButton(true, "Send to kitchen")];
    else if (payFirst) buttons = [payButton(true), sendButton(false, "Send now, pay later")];
    else buttons = [sendButton(true, "Send to kitchen"), payButton(false)];
  } else if (order) {
    buttons = t.due > 0 ? [payButton(true), active ? serveButton(false) : null] : [active ? serveButton(true) : null];
  } else {
    buttons = [
      <button key="empty" type="button" disabled className={`btn-primary ${big}`}>
        {payFirst ? "Pay" : "Send to kitchen"}
      </button>,
    ];
  }

  const rounds = [...new Set(order?.items.map((i) => i.round))];

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="border-b border-mist px-4 py-3">
        <div className="flex min-h-12 items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold">
              {tableLabel ? `Table ${tableLabel}` : order ? order.guest_label || `Order #${order.order_number}` : "New order"}
            </h2>
            {order && (
              <p className="truncate text-sm text-smoke">
                {tableLabel || order.guest_label ? `#${order.order_number} · ` : ""}
                {orderStatusLabel(order.status)}
                {tableLabel && order.guest_label ? ` · ${order.guest_label}` : ""}
              </p>
            )}
          </div>
          {!order && tableLabel && (
            <div className="flex shrink-0 items-center" role="group" aria-label="Guests">
              <Users size={16} className="text-smoke" />
              <button type="button" className="btn-ghost h-12 w-10 px-0" aria-label="Fewer guests" disabled={draft.guest_count <= 1} onClick={() => actions.change({ ...draft, guest_count: draft.guest_count - 1 })}>
                <Minus size={16} />
              </button>
              <span className="w-5 text-center font-semibold tabular-nums">{draft.guest_count}</span>
              <button type="button" className="btn-ghost h-12 w-10 px-0" aria-label="More guests" disabled={draft.guest_count >= 50} onClick={() => actions.change({ ...draft, guest_count: draft.guest_count + 1 })}>
                <Plus size={16} />
              </button>
            </div>
          )}
          {order && !isClosed(order) && isManager && !waiting && (
            <button type="button" className="btn-ghost h-12 shrink-0 text-alert" disabled={off} onClick={() => setVoiding("all")}>
              Cancel order
            </button>
          )}
        </div>
        {!order && !tableLabel && (
          <input
            className="input mt-1 min-h-12"
            placeholder="Name for the order (optional)"
            aria-label="Name for the order"
            maxLength={60}
            value={draft.guest_label}
            onChange={(e) => actions.change({ ...draft, guest_label: e.target.value })}
          />
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {order?.notes && <p className="border-b border-mist bg-amber/10 px-4 py-3 text-sm">{order.notes}</p>}
        {rounds.map((round) => (
          <div key={round} className="border-b border-mist bg-cloud/70 px-4 py-2">
            <p className="flex items-center gap-1.5 py-1 text-xs font-medium text-smoke">
              <Lock size={12} />
              {waiting ? "Guest's order" : rounds.length > 1 ? `Sent, round ${round}` : "Sent"}
            </p>
            <ul>
              {order!.items
                .filter((i) => i.round === round)
                .map((i) => (
                  <li key={i.id} className="flex items-start gap-2 py-1.5 text-sm">
                    <span className="w-7 shrink-0 font-semibold tabular-nums">{i.qty}×</span>
                    <span className="min-w-0 flex-1">
                      <span className="font-medium">{i.name}</span>
                      <LineDetail options={optionNames(i.options)} note={i.instructions} />
                    </span>
                    <span className="tabular-nums">{money(i.line_total * 100)}</span>
                    {isManager && !waiting && !isClosed(order!) && (
                      <button type="button" className="-my-2 flex h-12 w-10 items-center justify-center text-smoke" disabled={off} aria-label={`Remove ${i.name}`} onClick={() => setVoiding(i)}>
                        <X size={16} />
                      </button>
                    )}
                  </li>
                ))}
            </ul>
          </div>
        ))}
        {draft.lines.length > 0 && (
          <ul aria-label="Not sent yet">
            {draft.lines.map((l) => (
              <li key={l.client_id} className="border-b border-mist px-4 py-2">
                <div className="flex items-start justify-between gap-2">
                  <button type="button" className="min-h-10 min-w-0 flex-1 text-left" onClick={() => setNote(l)} aria-label={`Add a note to ${l.name}`}>
                    <span className="font-medium">{l.name}</span>
                    <LineDetail options={optionNames(l.options)} note={l.instructions} />
                    {!l.instructions && <span className="block text-xs text-smoke underline">Add a note</span>}
                  </button>
                  <span className="font-medium tabular-nums">{money(Math.round(l.unit_price * 100) * l.qty)}</span>
                </div>
                <div className="-ml-3 flex items-center">
                  <button type="button" className="btn-ghost h-12 w-12 px-0" aria-label={l.qty === 1 ? `Remove ${l.name}` : `Fewer ${l.name}`} onClick={() => setLine(l.client_id, { qty: l.qty - 1 })}>
                    {l.qty === 1 ? <X size={18} /> : <Minus size={18} />}
                  </button>
                  <span className="w-7 text-center font-semibold tabular-nums">{l.qty}</span>
                  <button type="button" className="btn-ghost h-12 w-12 px-0" disabled={l.qty >= 99} aria-label={`More ${l.name}`} onClick={() => setLine(l.client_id, { qty: l.qty + 1 })}>
                    <Plus size={18} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {order && order.payments.length > 0 && (
          <div className="px-4 py-3">
            {Number(order.refund_due) > 0 && (
              <p className="mb-2 rounded-lg bg-amber/10 px-3 py-2 text-sm font-medium">
                {money(Math.round(Number(order.refund_due) * 100))} was paid but isn't owed.{" "}
                {isManager ? "Refund it below." : "Ask a manager to refund it."}
              </p>
            )}
            <PaymentsPanel
              payments={order.payments}
              currency={currency}
              canRefund={isManager}
              disabled={off}
              onRefund={actions.refund}
              onChanged={actions.reload}
            />
          </div>
        )}
        {!unsent && !order && <p className="px-4 py-10 text-center text-smoke">Tap an item to add it.</p>}
      </div>

      <div className="border-t border-mist px-4 pb-4 pt-3">
        <dl className="space-y-1 text-sm">
          <Row label="Subtotal" value={money(t.subtotal)} />
          {t.tax > 0 && <Row label="Tax" value={money(t.tax)} />}
          {t.tip > 0 && <Row label="Tip" value={money(t.tip)} />}
          {t.paid > 0 && !closed && <Row label="Total" value={money(t.total)} />}
          {t.paid > 0 && <Row label="Paid" value={`−${money(t.paid)}`} />}
          <div className="flex items-baseline justify-between pt-1 text-xl font-semibold">
            <dt>{t.paid > 0 && !closed ? "Left to pay" : "Total"}</dt>
            <dd className="tabular-nums">{money(t.paid > 0 && !closed ? t.due : t.total)}</dd>
          </div>
        </dl>
        <div className="mt-3 space-y-2">{buttons}</div>
      </div>

      {note && (
        <NoteSheet
          line={note}
          onClose={() => setNote(null)}
          onSave={(instructions) => {
            setLine(note.client_id, { instructions });
            setNote(null);
          }}
        />
      )}
      {voiding && order && (
        <Sheet title={voiding === "all" ? `Cancel order #${order.order_number}` : `Remove ${voiding.name}`} onClose={() => setVoiding(null)}>
          <p className="text-sm text-smoke">Choose a reason to confirm. This can't be undone.</p>
          <div className="mt-4 space-y-2">
            {["Customer changed their mind", "Entered by mistake", "Problem in the kitchen"].map((reason) => (
              <button
                key={reason}
                type="button"
                className="btn-secondary min-h-14 w-full justify-start"
                onClick={() => {
                  actions.void(order, voiding === "all" ? null : voiding, reason);
                  setVoiding(null);
                }}
              >
                {reason}
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </div>
  );
}

function LineDetail({ options, note }: { options: string; note: string }) {
  return (
    <>
      {options && <span className="block text-sm text-smoke">{options}</span>}
      {note && <span className="block text-sm font-medium text-ember">{note}</span>}
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between text-smoke">
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

function NoteSheet({ line, onSave, onClose }: { line: DraftLine; onSave: (note: string) => void; onClose: () => void }) {
  const [text, setText] = useState(line.instructions);
  return (
    <Sheet title={`Note for ${line.name}`} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSave(text.trim());
        }}
      >
        <input autoFocus className="input min-h-12" maxLength={300} aria-label="Note for the kitchen" placeholder="No onions" value={text} onChange={(e) => setText(e.target.value)} />
        <button type="submit" className="btn-primary mt-4 min-h-14 w-full">
          Save note
        </button>
      </form>
    </Sheet>
  );
}

/** Needs a second tap within 4 seconds. */
export function ConfirmButton({
  label,
  confirm,
  className,
  disabled,
  onConfirm,
}: {
  label: string;
  confirm: string;
  className: string;
  disabled?: boolean;
  onConfirm: () => void;
}) {
  const [armed, setArmed] = useState(false);
  return (
    <button
      type="button"
      disabled={disabled}
      className={`${className} ${armed ? "border-alert text-alert" : ""}`}
      onClick={() => {
        if (armed) {
          setArmed(false);
          onConfirm();
          return;
        }
        setArmed(true);
        window.setTimeout(() => setArmed(false), 4000);
      }}
    >
      {armed ? confirm : label}
    </button>
  );
}
